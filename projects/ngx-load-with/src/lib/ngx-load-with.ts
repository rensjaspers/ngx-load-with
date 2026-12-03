import {
  ChangeDetectorRef,
  computed,
  Directive,
  EmbeddedViewRef,
  inject,
  input,
  numberAttribute,
  booleanAttribute,
  output,
  Signal,
  untracked,
  TemplateRef,
  ViewContainerRef,
} from '@angular/core';
import {
  outputFromObservable,
  takeUntilDestroyed,
  toObservable,
  toSignal,
} from '@angular/core/rxjs-interop';
import {
  catchError,
  combineLatest,
  concat,
  concatMap,
  defaultIfEmpty,
  isObservable,
  map,
  merge,
  Observable,
  of,
  scan,
  shareReplay,
  startWith,
  Subject,
  switchMap,
  takeUntil,
  tap,
  timer,
  withLatestFrom,
} from 'rxjs';

/**
 * Snapshot of the loading process, exposed through {@link NgxLoadWith.state}
 * and the `loadingStateChange` output.
 */
export interface LoadingState<T = unknown> {
  readonly loading: boolean;
  readonly loaded: boolean;
  readonly error?: Error | null;
  readonly data?: T;
}

/** Context of the main template, rendered once data has loaded. */
export interface LoadedTemplateContext<T = unknown> {
  $implicit: T;
  ngxLoadWith: T;
  loading: boolean;
}

/** Context of the error template. */
export interface ErrorTemplateContext {
  $implicit: Error;
  retry: () => void;
}

/** A function that receives `ngxLoadWithArgs` and returns the Observable to load. */
export type LoadFn<T, A = unknown> = (args: A) => Observable<T>;

/** What `ngxLoadWith` accepts: an Observable, or a function that returns one. */
export type LoadSource<T, A = unknown> = Observable<T> | LoadFn<T, A>;

interface RenderOptions {
  readonly loadingTemplate: TemplateRef<unknown> | undefined;
  readonly errorTemplate: TemplateRef<ErrorTemplateContext> | undefined;
  readonly staleData: boolean;
}

interface Placeholder {
  readonly phase: 'idle' | 'loading' | 'error';
  readonly template: TemplateRef<unknown> | undefined;
  readonly error?: Error;
}

type StateUpdate<T> = Partial<LoadingState<T>>;

const INITIAL_STATE: LoadingState<never> = { loading: false, loaded: false };
const LOADING_UPDATE: Partial<LoadingState<never>> = { loading: true, error: null };

/**
 * Structural directive that subscribes to an Observable (or a function that
 * returns one) and renders a loading, error or loaded template for each phase.
 *
 * ```html
 * <ul *ngxLoadWith="todos$ as todos; loadingTemplate: loading; errorTemplate: error">
 *   @for (todo of todos; track todo.id) { <li>{{ todo.title }}</li> }
 * </ul>
 * ```
 */
@Directive({
  selector: '[ngxLoadWith]',
  exportAs: 'ngxLoadWith',
})
export class NgxLoadWith<T = unknown, A = unknown> {
  /**
   * The Observable to load, or a function returning it. A function receives
   * `ngxLoadWithArgs`; changing either input reloads.
   */
  readonly source = input.required<LoadSource<T, A>>({ alias: 'ngxLoadWith' });

  /**
   * Argument passed to the `ngxLoadWith` function. A new value reloads; values
   * are compared by identity, so pass a stable object reference.
   */
  readonly args = input<A>(undefined as A, { alias: 'ngxLoadWithArgs' });

  /** Template shown while loading. */
  readonly loadingTemplate = input<TemplateRef<unknown>>(undefined, {
    alias: 'ngxLoadWithLoadingTemplate',
  });

  /** Template shown when loading fails. Gets the error and a `retry` function. */
  readonly errorTemplate = input<TemplateRef<ErrorTemplateContext>>(undefined, {
    alias: 'ngxLoadWithErrorTemplate',
  });

  /** Milliseconds to wait before loading; a new request within that time restarts the wait. */
  readonly debounceTime = input(0, {
    alias: 'ngxLoadWithDebounceTime',
    transform: numberAttribute,
  });

  /** Keep showing the previously loaded data while reloading. */
  readonly staleData = input(false, {
    alias: 'ngxLoadWithStaleData',
    transform: booleanAttribute,
  });

  /** Emits right before the source is subscribed to, after any debounce. */
  readonly loadStart = output();

  /** Emits every value the source emits. */
  readonly loadSuccess = output<T>();

  /** Emits when the source errors. Values that are not an `Error` are wrapped in one. */
  readonly loadError = output<Error>();

  /**
   * Emits when a started load ends: the source completed or failed, or the load was
   * stopped with `cancel()`, `setData()` or `setError()`.
   */
  readonly loadFinish = output();

  private readonly templateRef = inject<TemplateRef<LoadedTemplateContext<T>>>(TemplateRef);
  private readonly viewContainer = inject(ViewContainerRef);
  private readonly changeDetector = inject(ChangeDetectorRef);

  private readonly loadRequests = new Subject<void>();
  private readonly stateOverrides = new Subject<StateUpdate<T>>();

  private readonly loadCall = computed(() => this.createLoadCall(this.source(), this.args()));
  private readonly loadCall$ = toObservable(this.loadCall);

  private readonly renderOptions = computed<RenderOptions>(() => ({
    loadingTemplate: this.loadingTemplate(),
    errorTemplate: this.errorTemplate(),
    staleData: this.staleData(),
  }));

  // Subscription order matters. state$ subscribes to stateOverrides before any load's
  // takeUntil does, so an override updates the state before it stops the running load, and a
  // load that a state listener starts in response is not stopped (Subject notifies a snapshot).
  // In the inner merge, withLatestFrom must see a new call before the input branch starts it,
  // so a listener that calls load() during that load gets the new args.
  private readonly state$ = merge(
    this.stateOverrides,
    merge(
      this.loadRequests.pipe(
        withLatestFrom(this.loadCall$),
        map(([, call]) => call),
      ),
      this.loadCall$,
    ).pipe(switchMap((call) => this.runLoad(call))),
  ).pipe(
    scan((state: LoadingState<T>, update) => ({ ...state, ...update }), INITIAL_STATE),
    startWith(INITIAL_STATE),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /** Emits the current {@link LoadingState} whenever it changes. */
  readonly loadingStateChange = outputFromObservable(this.state$);

  /** The current {@link LoadingState} as a signal. */
  readonly state: Signal<LoadingState<T>> = toSignal(this.state$, { requireSync: true });

  private loadedView?: EmbeddedViewRef<LoadedTemplateContext<T>>;
  private placeholder?: Placeholder;

  constructor() {
    combineLatest([this.state$, toObservable(this.renderOptions)])
      .pipe(takeUntilDestroyed())
      .subscribe(([state, options]) => {
        this.render(state, options);
      });
  }

  static ngTemplateContextGuard<T, A>(
    _directive: NgxLoadWith<T, A>,
    _context: unknown,
  ): _context is LoadedTemplateContext<T> {
    return true;
  }

  /**
   * Loads again. A load that is still running is cancelled first. Calls made before
   * the first load has started are ignored.
   */
  load(): void {
    untracked(() => {
      this.loadRequests.next();
    });
  }

  /** Cancels the running or pending load and stops loading. */
  cancel(): void {
    this.overrideState({ loading: false });
  }

  /** Cancels the running load and shows `data` as if the source had emitted it. */
  setData(data: T): void {
    this.overrideState({ loading: false, loaded: true, data, error: null });
  }

  /** Cancels the running load and shows `error` as if the source had failed with it. */
  setError(error: Error): void {
    this.overrideState({ loading: false, error });
  }

  private overrideState(update: StateUpdate<T>): void {
    untracked(() => {
      this.stateOverrides.next(update);
    });
  }

  private createLoadCall(source: LoadSource<T, A>, args: A): () => Observable<T> {
    if (isObservable(source)) {
      return () => source;
    }
    return () => source(args);
  }

  private runLoad(call: () => Observable<T>): Observable<StateUpdate<T>> {
    return this.prepareLoad().pipe(
      concatMap((ready) => {
        if (ready) {
          return this.fetch(call);
        }
        return of(LOADING_UPDATE);
      }),
    );
  }

  private prepareLoad(): Observable<boolean> {
    return concat(of(false), this.waitForDebounce().pipe(map(() => true))).pipe(
      takeUntil(this.stateOverrides),
    );
  }

  private waitForDebounce(): Observable<unknown> {
    const debounceTime = this.debounceTime();
    if (debounceTime > 0) {
      return timer(debounceTime);
    }
    return of(undefined);
  }

  private fetch(call: () => Observable<T>): Observable<StateUpdate<T>> {
    return this.loadData(call).pipe(
      catchError((thrown: unknown) => this.handleError(thrown)),
      defaultIfEmpty<StateUpdate<T>, StateUpdate<T>>({ loading: false }),
      takeUntil(this.stateOverrides),
      tap({
        complete: () => {
          this.loadFinish.emit();
        },
      }),
    );
  }

  private loadData(call: () => Observable<T>): Observable<StateUpdate<T>> {
    return this.startLoad(call).pipe(
      tap((data) => {
        this.loadSuccess.emit(data);
      }),
      map((data): StateUpdate<T> => ({ loading: false, loaded: true, data })),
    );
  }

  private startLoad(call: () => Observable<T>): Observable<T> {
    return of(undefined).pipe(
      tap(() => {
        this.loadStart.emit();
      }),
      switchMap(() => call()),
    );
  }

  private handleError(thrown: unknown): Observable<StateUpdate<T>> {
    const error = this.normalizeError(thrown);
    return of<StateUpdate<T>>({ loading: false, error }).pipe(
      tap(() => {
        this.loadError.emit(error);
      }),
    );
  }

  private normalizeError(thrown: unknown): Error {
    if (thrown instanceof Error) {
      return thrown;
    }
    return new Error(String(thrown), { cause: thrown });
  }

  private render(state: LoadingState<T>, options: RenderOptions): void {
    if (state.error) {
      this.renderError(state.error, options.errorTemplate);
    } else if (state.loaded && (!state.loading || options.staleData)) {
      this.renderLoaded(state);
    } else {
      this.renderPending(state.loading, options.loadingTemplate);
    }
    this.changeDetector.markForCheck();
  }

  private renderLoaded(state: LoadingState<T>): void {
    const data = state.data as T;
    const context = { $implicit: data, ngxLoadWith: data, loading: state.loading };
    if (this.loadedView) {
      Object.assign(this.loadedView.context, context);
      return;
    }
    this.clear();
    this.loadedView = this.viewContainer.createEmbeddedView(this.templateRef, context);
  }

  private renderPending(loading: boolean, template: TemplateRef<unknown> | undefined): void {
    if (loading) {
      this.showPlaceholder({ phase: 'loading', template }, template, {});
      return;
    }
    this.showPlaceholder({ phase: 'idle', template: undefined }, undefined, {});
  }

  private renderError(error: Error, template: TemplateRef<ErrorTemplateContext> | undefined): void {
    const retry = (): void => {
      this.load();
    };
    this.showPlaceholder({ phase: 'error', template, error }, template, {
      $implicit: error,
      retry,
    });
  }

  private showPlaceholder<C>(
    placeholder: Placeholder,
    template: TemplateRef<C> | undefined,
    context: C,
  ): void {
    if (this.isShowingPlaceholder(placeholder)) {
      return;
    }
    this.clear();
    this.placeholder = placeholder;
    if (template) {
      this.viewContainer.createEmbeddedView(template, context);
    }
  }

  private isShowingPlaceholder(placeholder: Placeholder): boolean {
    const shown = this.placeholder;
    if (!shown) {
      return false;
    }
    return (
      shown.phase === placeholder.phase &&
      shown.template === placeholder.template &&
      shown.error === placeholder.error
    );
  }

  private clear(): void {
    this.viewContainer.clear();
    this.loadedView = undefined;
    this.placeholder = undefined;
  }
}
