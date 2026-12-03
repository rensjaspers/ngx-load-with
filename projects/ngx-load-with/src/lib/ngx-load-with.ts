import {
  ChangeDetectorRef,
  computed,
  DestroyRef,
  Directive,
  EmbeddedViewRef,
  inject,
  input,
  numberAttribute,
  booleanAttribute,
  output,
  Signal,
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
  defer,
  finalize,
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
  timer,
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
  readonly phase: 'loading' | 'error';
  readonly template: TemplateRef<unknown> | undefined;
  readonly error?: Error;
}

type StateUpdate<T> = Partial<LoadingState<T>>;

const INITIAL_STATE: LoadingState<never> = { loading: false, loaded: false };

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

  /** Argument passed to the `ngxLoadWith` function. Changing it reloads. */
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

  /** Emits when a load ends: completed, failed, cancelled or replaced by a new load. */
  readonly loadFinish = output();

  private readonly templateRef = inject<TemplateRef<LoadedTemplateContext<T>>>(TemplateRef);
  private readonly viewContainer = inject(ViewContainerRef);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);

  private readonly loadRequests = new Subject<void>();
  private readonly stopRequests = new Subject<void>();
  private readonly stateOverrides = new Subject<StateUpdate<T>>();

  private readonly loadCall = computed(() => this.createLoadCall(this.source(), this.args()));

  private readonly renderOptions = computed<RenderOptions>(() => ({
    loadingTemplate: this.loadingTemplate(),
    errorTemplate: this.errorTemplate(),
    staleData: this.staleData(),
  }));

  private readonly state$ = merge(
    this.stateOverrides,
    merge(toObservable(this.loadCall), this.loadRequests.pipe(map(() => this.loadCall()))).pipe(
      switchMap((call) => this.runLoad(call)),
    ),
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

  /** Loads again. A load that is still running is cancelled first. */
  load(): void {
    this.loadRequests.next();
  }

  /** Cancels the running load, if any, and stops loading. */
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
    this.stopRequests.next();
    this.stateOverrides.next(update);
  }

  private createLoadCall(source: LoadSource<T, A>, args: A): () => Observable<T> {
    if (isObservable(source)) {
      return () => source;
    }
    return () => source(args);
  }

  private runLoad(call: () => Observable<T>): Observable<StateUpdate<T>> {
    return this.waitForDebounce().pipe(
      switchMap(() => this.fetch(call)),
      startWith({ loading: true, error: null }),
      takeUntil(this.stopRequests),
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
    return this.startLoad(call).pipe(
      map((data) => this.handleData(data)),
      catchError((error: unknown) => of(this.handleError(error))),
      finalize(() => {
        this.emitLoadFinish();
      }),
    );
  }

  private startLoad(call: () => Observable<T>): Observable<T> {
    return defer(() => {
      this.loadStart.emit();
      return call();
    });
  }

  private handleData(data: T): StateUpdate<T> {
    this.loadSuccess.emit(data);
    return { loading: false, loaded: true, data };
  }

  private handleError(thrown: unknown): StateUpdate<T> {
    const error = this.toError(thrown);
    this.loadError.emit(error);
    return { loading: false, error };
  }

  private toError(thrown: unknown): Error {
    if (thrown instanceof Error) {
      return thrown;
    }
    return new Error(String(thrown), { cause: thrown });
  }

  private emitLoadFinish(): void {
    if (!this.destroyRef.destroyed) {
      this.loadFinish.emit();
    }
  }

  private render(state: LoadingState<T>, options: RenderOptions): void {
    if (state.error) {
      this.renderError(state.error, options.errorTemplate);
    } else if (state.loaded && (!state.loading || options.staleData)) {
      this.renderLoaded(state);
    } else {
      this.renderLoading(options.loadingTemplate);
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

  private renderLoading(template: TemplateRef<unknown> | undefined): void {
    const placeholder: Placeholder = { phase: 'loading', template };
    if (this.isShowingPlaceholder(placeholder)) {
      return;
    }
    this.showPlaceholder(placeholder, template, {});
  }

  private renderError(error: Error, template: TemplateRef<ErrorTemplateContext> | undefined): void {
    const placeholder: Placeholder = { phase: 'error', template, error };
    if (this.isShowingPlaceholder(placeholder)) {
      return;
    }
    this.showPlaceholder(placeholder, template, {
      $implicit: error,
      retry: () => {
        this.load();
      },
    });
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

  private showPlaceholder<C>(
    placeholder: Placeholder,
    template: TemplateRef<C> | undefined,
    context: C,
  ): void {
    this.clear();
    this.placeholder = placeholder;
    if (template) {
      this.viewContainer.createEmbeddedView(template, context);
    }
  }

  private clear(): void {
    this.viewContainer.clear();
    this.loadedView = undefined;
    this.placeholder = undefined;
  }
}
