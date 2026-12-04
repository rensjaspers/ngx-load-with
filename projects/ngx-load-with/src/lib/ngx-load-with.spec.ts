import { Component, effect, signal, viewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  BehaviorSubject,
  defer,
  EMPTY,
  finalize,
  NEVER,
  Observable,
  of,
  Subject,
  throwError,
} from 'rxjs';
import { LoadingState, LoadSource, NgxLoadWith } from './ngx-load-with';

@Component({
  imports: [NgxLoadWith],
  template: `
    <ng-template
      #loader="ngxLoadWith"
      [ngxLoadWith]="source()"
      [ngxLoadWithArgs]="args()"
      [ngxLoadWithLoadingTemplate]="alternativeTemplates() ? alternativeLoading : loading"
      [ngxLoadWithErrorTemplate]="alternativeTemplates() ? alternativeError : error"
      [ngxLoadWithDebounceTime]="debounceTime()"
      [ngxLoadWithStaleData]="staleData()"
      (loadStart)="events.push('start')"
      (loadSuccess)="events.push('success:' + $event)"
      (loadError)="events.push('error:' + $event.message)"
      (loadFinish)="events.push('finish')"
      (loadingStateChange)="states.push($event)"
      let-value
      let-loading="loading"
    >
      {{ value }}{{ loading ? ' (reloading)' : '' }}
    </ng-template>
    <ng-template #loading>loading</ng-template>
    <ng-template #error let-error let-retry="retry">
      {{ error.message }}
      <button type="button" (click)="retry()">Retry</button>
    </ng-template>
    <ng-template #alternativeLoading>alternative loading</ng-template>
    <ng-template #alternativeError>alternative error</ng-template>
  `,
})
class Host {
  readonly source = signal<LoadSource<string, string>>(of('data'));
  readonly args = signal('first');
  readonly alternativeTemplates = signal(false);
  readonly debounceTime = signal(0);
  readonly staleData = signal(false);
  readonly loader = viewChild.required<NgxLoadWith<string, string>>('loader');
  readonly events: string[] = [];
  readonly states: LoadingState<string>[] = [];
}

@Component({
  imports: [NgxLoadWith],
  template: `
    <p *ngxLoadWith="todos$ as todos">{{ todos[0].title.toUpperCase() }}</p>
    <p *ngxLoadWith="findTodo as todo; args: id(); loadingTemplate: loading">
      #{{ todo.id.toFixed(0) }} {{ todo.title }}
    </p>
    <ng-template #loading><p>loading todo</p></ng-template>
  `,
})
class MicrosyntaxHost {
  readonly todos$ = of([{ id: 1, title: 'write tests' }]);
  readonly id = signal(2);
  readonly pendingTodo = new Subject<{ id: number; title: string }>();
  readonly findTodo = (id: number): Observable<{ id: number; title: string }> => {
    if (id === 2) {
      return of({ id, title: 'ship it' });
    }
    return this.pendingTodo;
  };
}

@Component({
  imports: [NgxLoadWith],
  template: `<p *ngxLoadWith="live$ as live">{{ live }}</p>`,
})
class ListenerFreeHost {
  readonly live$ = new BehaviorSubject('first');
}

@Component({
  imports: [NgxLoadWith],
  template: `<ng-template #loader="ngxLoadWith" [ngxLoadWith]="find" let-value>{{
    value
  }}</ng-template>`,
})
class EffectHost {
  readonly loader = viewChild.required<NgxLoadWith<string>>('loader');
  readonly trigger = signal(0);
  readonly unrelated = signal(0);
  calls = 0;

  readonly find = (): Observable<string> => {
    this.unrelated();
    this.calls++;
    return of(`load ${String(this.calls)}`);
  };

  constructor() {
    effect(() => {
      this.trigger();
      this.loader().load();
    });
  }
}

@Component({
  imports: [NgxLoadWith],
  template: `
    <ng-template
      #loader="ngxLoadWith"
      [ngxLoadWith]="find"
      [ngxLoadWithArgs]="args()"
      (loadFinish)="reloadOnce(loader)"
      let-value
    >
      {{ value }}
    </ng-template>
  `,
})
class ReloadingListenerHost {
  readonly args = signal('first');
  readonly calls: string[] = [];
  reloads = 1;

  readonly find = (args: string): Observable<string> => {
    this.calls.push(args);
    return of(`data ${args}`);
  };

  reloadOnce(loader: NgxLoadWith<string, string>): void {
    if (this.reloads > 0) {
      this.reloads--;
      loader.load();
    }
  }
}

@Component({
  imports: [NgxLoadWith],
  template: `
    <ng-template #loader="ngxLoadWith" [ngxLoadWith]="source" let-value>
      {{ value }}
    </ng-template>
  `,
})
class SetDataEffectHost {
  readonly loader = viewChild.required<NgxLoadWith<string>>('loader');
  readonly source = NEVER;
  readonly value = signal('first');
  readonly marker = signal(0);
  effectRuns = 0;

  constructor() {
    effect(() => {
      const value = this.value();
      this.effectRuns++;
      this.loader().setData(value);
    });
  }
}

@Component({
  imports: [NgxLoadWith],
  template: `
    <ng-template
      [ngxLoadWith]="source"
      (loadSuccess)="lastValue = $event"
      (loadError)="lastError = $event.message"
    >
      loaded
    </ng-template>
    <p>{{ lastValue }} {{ lastError }}</p>
  `,
})
class PlainFieldHost {
  source: Observable<string> = of('from output');
  lastValue = '';
  lastError = '';
}

@Component({
  imports: [NgxLoadWith],
  template: `
    <ng-template
      #loader="ngxLoadWith"
      [ngxLoadWith]="source"
      ngxLoadWithDebounceTime="300"
      ngxLoadWithStaleData
      let-value
    >
      {{ value }}
    </ng-template>
  `,
})
class AttributeHost {
  source: Observable<string> = NEVER;
  readonly loader = viewChild.required<NgxLoadWith<string>>('loader');
}

interface HostOptions {
  source?: LoadSource<string, string>;
  debounceTime?: number;
  staleData?: boolean;
}

describe('NgxLoadWith', () => {
  let fixture: ComponentFixture<Host>;
  let host: Host;

  function textOf(target: ComponentFixture<unknown> = fixture): string {
    const element = target.nativeElement as HTMLElement;
    return element.textContent.replace(/\s+/g, ' ').trim();
  }

  function paragraphsOf(target: ComponentFixture<unknown>): string[] {
    const element = target.nativeElement as HTMLElement;
    return Array.from(element.querySelectorAll('p'), (p) => p.textContent.trim());
  }

  async function render(options: HostOptions = {}): Promise<void> {
    fixture = TestBed.createComponent(Host);
    host = fixture.componentInstance;
    host.source.set(options.source ?? of('data'));
    host.debounceTime.set(options.debounceTime ?? 0);
    host.staleData.set(options.staleData ?? false);
    await fixture.whenStable();
  }

  async function settle(): Promise<void> {
    await fixture.whenStable();
  }

  function clickRetry(): void {
    const button = (fixture.nativeElement as HTMLElement).querySelector('button');
    button?.click();
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('rendering', () => {
    it('renders the loaded data', async () => {
      await render();

      expect(textOf()).toBe('data');
    });

    it('renders the loading template until the source emits', async () => {
      const response = new Subject<string>();
      await render({ source: response });

      expect(textOf()).toBe('loading');

      response.next('data');
      await settle();

      expect(textOf()).toBe('data');
    });

    it('renders nothing while loading or failing when there are no templates', async () => {
      const attributeFixture = TestBed.createComponent(AttributeHost);
      await attributeFixture.whenStable();

      expect(textOf(attributeFixture)).toBe('');

      attributeFixture.componentInstance.loader().setError(new Error('hidden'));
      await attributeFixture.whenStable();

      expect(textOf(attributeFixture)).toBe('');
    });

    it('renders the error template with the error message', async () => {
      await render({ source: throwError(() => new Error('boom')) });

      expect(textOf()).toBe('boom Retry');
    });

    it('wraps a thrown value that is not an Error', async () => {
      await render({ source: throwError(() => 'plain failure') });

      expect(textOf()).toBe('plain failure Retry');
      expect(host.loader().state().error?.cause).toBe('plain failure');
    });

    it('shows the error when the load function throws synchronously', async () => {
      await render({
        source: () => {
          throw new Error('sync failure');
        },
      });

      expect(textOf()).toBe('sync failure Retry');
    });

    it('keeps the same loading view across consecutive loads', async () => {
      await render({ source: NEVER });
      const loadingView = (fixture.nativeElement as HTMLElement).firstChild?.nextSibling;

      host.loader().load();
      host.loader().load();
      await settle();

      expect(textOf()).toBe('loading');
      expect((fixture.nativeElement as HTMLElement).firstChild?.nextSibling).toBe(loadingView);
    });

    it('updates the loaded view in place for every emission', async () => {
      const values = new BehaviorSubject('first');
      await render({ source: values });
      const textNode = (fixture.nativeElement as HTMLElement).childNodes[1];

      values.next('second');
      await settle();

      expect(textOf()).toBe('second');
      expect((fixture.nativeElement as HTMLElement).childNodes[1]).toBe(textNode);
    });

    it('switches loading and error templates when their inputs change', async () => {
      await render({ source: NEVER });
      host.alternativeTemplates.set(true);
      await settle();

      expect(textOf()).toBe('alternative loading');

      host.loader().setError(new Error('boom'));
      await settle();

      expect(textOf()).toBe('alternative error');

      host.alternativeTemplates.set(false);
      await settle();

      expect(textOf()).toBe('boom Retry');
    });

    it('keeps the error view when unrelated options change', async () => {
      await render({ source: throwError(() => new Error('boom')) });
      const errorButton = (fixture.nativeElement as HTMLElement).querySelector('button');

      host.staleData.set(true);
      await settle();

      expect((fixture.nativeElement as HTMLElement).querySelector('button')).toBe(errorButton);
    });

    it('updates data bound with "as" for every emission without output listeners', async () => {
      const liveFixture = TestBed.createComponent(ListenerFreeHost);
      await liveFixture.whenStable();
      const paragraph = (liveFixture.nativeElement as HTMLElement).querySelector('p');

      liveFixture.componentInstance.live$.next('second');
      await liveFixture.whenStable();

      expect(paragraphsOf(liveFixture)).toEqual(['second']);
      expect((liveFixture.nativeElement as HTMLElement).querySelector('p')).toBe(paragraph);
    });

    it('shows the newest error when errors follow each other', async () => {
      await render({ source: NEVER });

      host.loader().setError(new Error('first error'));
      await settle();
      host.loader().setError(new Error('second error'));
      await settle();

      expect(textOf()).toBe('second error Retry');
    });

    it('renders nothing when a first load is cancelled', async () => {
      await render({ source: NEVER });

      host.loader().cancel();
      await settle();

      expect(textOf()).toBe('');
      expect(host.loader().state()).toEqual({ loading: false, loaded: false, error: null });
    });

    it('renders nothing when the source completes without a value', async () => {
      await render({ source: EMPTY });

      expect(textOf()).toBe('');
      expect(host.loader().state()).toEqual({ loading: false, loaded: false, error: null });
      expect(host.events).toEqual(['start', 'finish']);
    });

    it('keeps the loaded data when a reload completes without a value', async () => {
      const sources = [of('first'), EMPTY];
      await render({ source: () => sources.shift() ?? NEVER });

      host.loader().load();
      await settle();

      expect(textOf()).toBe('first');
      expect(host.loader().state()).toEqual({
        loading: false,
        loaded: true,
        error: null,
        data: 'first',
      });
    });

    it('supports the microsyntax with typed context and args', async () => {
      const microFixture = TestBed.createComponent(MicrosyntaxHost);
      await microFixture.whenStable();

      expect(paragraphsOf(microFixture)).toEqual(['WRITE TESTS', '#2 ship it']);

      microFixture.componentInstance.id.set(3);
      await microFixture.whenStable();

      expect(paragraphsOf(microFixture)).toEqual(['WRITE TESTS', 'loading todo']);

      microFixture.componentInstance.pendingTodo.next({ id: 3, title: 'release' });
      await microFixture.whenStable();

      expect(paragraphsOf(microFixture)).toEqual(['WRITE TESTS', '#3 release']);
    });
  });

  describe('reloading', () => {
    it('retries from the error template', async () => {
      let attempts = 0;
      await render({
        source: () =>
          defer(() => {
            attempts++;
            if (attempts === 1) {
              return throwError(() => new Error('boom'));
            }
            return of('recovered');
          }),
      });

      clickRetry();
      await settle();

      expect(textOf()).toBe('recovered');
      expect(attempts).toBe(2);
    });

    it('reloads with the new args and passes them to the load function', async () => {
      const calls: string[] = [];
      await render({
        source: (args) => {
          calls.push(args);
          return of(`data for ${args}`);
        },
      });

      host.args.set('second');
      await settle();

      expect(textOf()).toBe('data for second');
      expect(calls).toEqual(['first', 'second']);
    });

    it('reloads when the source changes', async () => {
      await render();

      host.source.set(of('other data'));
      await settle();

      expect(textOf()).toBe('other data');
    });

    it('does not reload when only presentation inputs change', async () => {
      let calls = 0;
      await render({
        source: () => {
          calls++;
          return of('data');
        },
      });

      host.alternativeTemplates.set(true);
      host.staleData.set(true);
      host.debounceTime.set(100);
      await settle();

      expect(calls).toBe(1);
      expect(textOf()).toBe('data');
    });

    it('unsubscribes from the previous load when reloading', async () => {
      const first = new Subject<string>();
      const sources = [first, of('second')];
      await render({ source: () => sources.shift() ?? NEVER });

      host.loader().load();
      await settle();
      first.next('late first');
      await settle();

      expect(first.observed).toBe(false);
      expect(textOf()).toBe('second');
    });

    it('shows the loading template while reloading without stale data', async () => {
      const second = new Subject<string>();
      const sources = [of('first'), second];
      await render({ source: () => sources.shift() ?? NEVER });

      host.loader().load();
      await settle();

      expect(textOf()).toBe('loading');
    });

    it('keeps showing stale data with a loading flag while reloading', async () => {
      const second = new Subject<string>();
      const sources = [of('first'), second];
      await render({ source: () => sources.shift() ?? NEVER, staleData: true });

      host.loader().load();
      await settle();

      expect(textOf()).toBe('first (reloading)');

      second.next('second');
      await settle();

      expect(textOf()).toBe('second');
    });

    it('accepts debounce time and stale data as plain attributes', async () => {
      const attributeFixture = TestBed.createComponent(AttributeHost);
      await attributeFixture.whenStable();
      const loader = attributeFixture.componentInstance.loader();

      expect(loader.debounceTime()).toBe(300);
      expect(loader.staleData()).toBe(true);
    });
  });

  describe('calls from reactive contexts', () => {
    it('ignores load() before the first load and then loads once', async () => {
      const effectFixture = TestBed.createComponent(EffectHost);
      await effectFixture.whenStable();

      expect(textOf(effectFixture)).toBe('load 1');
      expect(effectFixture.componentInstance.calls).toBe(1);
    });

    it('does not track signals read by load() or the load function', async () => {
      const effectFixture = TestBed.createComponent(EffectHost);
      const effectHost = effectFixture.componentInstance;
      await effectFixture.whenStable();

      effectHost.trigger.set(1);
      await effectFixture.whenStable();
      effectHost.unrelated.set(1);
      await effectFixture.whenStable();

      expect(effectHost.calls).toBe(2);
      expect(textOf(effectFixture)).toBe('load 2');
    });
  });

  describe('listeners that call back into the directive', () => {
    it('reloads from a listener during the first load', async () => {
      const listenerFixture = TestBed.createComponent(ReloadingListenerHost);
      await listenerFixture.whenStable();

      expect(listenerFixture.componentInstance.calls).toEqual(['first', 'first']);
    });

    it('reloads with the new args from a listener during an input-triggered load', async () => {
      const listenerFixture = TestBed.createComponent(ReloadingListenerHost);
      const listenerHost = listenerFixture.componentInstance;
      await listenerFixture.whenStable();

      listenerHost.reloads = 1;
      listenerHost.args.set('second');
      await listenerFixture.whenStable();

      expect(listenerHost.calls).toEqual(['first', 'first', 'second', 'second']);
      expect(textOf(listenerFixture)).toBe('data second');
    });

    it('does not call the load function when a loadStart listener cancels', async () => {
      let calls = 0;
      await render({
        source: () => {
          calls++;
          return NEVER;
        },
      });
      const subscription = host.loader().loadStart.subscribe(() => {
        subscription.unsubscribe();
        host.loader().cancel();
      });

      host.loader().load();

      expect(calls).toBe(1);
      expect(host.events).toEqual(['start', 'start', 'finish']);
      expect(host.loader().state().loading).toBe(false);
    });

    it('does not track signals that state subscribers read when setData() runs in an effect', async () => {
      const effectFixture = TestBed.createComponent(SetDataEffectHost);
      const effectHost = effectFixture.componentInstance;
      await effectFixture.whenStable();
      effectHost.loader().loadingStateChange.subscribe(() => {
        effectHost.marker();
      });
      effectHost.value.set('second');
      await effectFixture.whenStable();
      const runs = effectHost.effectRuns;

      effectHost.marker.set(1);
      await effectFixture.whenStable();

      expect(effectHost.effectRuns).toBe(runs);
      expect(effectHost.loader().state().data).toBe('second');
    });
  });

  describe('state listeners that call back into the directive', () => {
    function onceWhen(matches: (state: LoadingState<string>) => boolean, action: () => void): void {
      let done = false;
      host.loader().loadingStateChange.subscribe((state) => {
        if (!done && matches(state)) {
          done = true;
          action();
        }
      });
    }

    function trackActive(counter: { active: number }): Observable<string> {
      return defer(() => {
        counter.active++;
        return NEVER;
      }).pipe(finalize(() => counter.active--));
    }

    it('keeps a load that a state listener starts after setError', async () => {
      const counter = { active: 0 };
      await render({ source: () => trackActive(counter) });
      onceWhen(
        (state) => Boolean(state.error),
        () => {
          host.loader().load();
        },
      );

      host.loader().setError(new Error('boom'));
      await settle();

      expect(counter.active).toBe(1);
      expect(host.loader().state()).toEqual({ loading: true, loaded: false, error: null });
      expect(textOf()).toBe('loading');
    });

    it('keeps a load that a state listener starts after cancel', async () => {
      const counter = { active: 0 };
      await render({ source: () => trackActive(counter) });
      onceWhen(
        (state) => !state.loading,
        () => {
          host.loader().load();
        },
      );

      host.loader().cancel();

      expect(counter.active).toBe(1);
      expect(host.loader().state().loading).toBe(true);
    });

    it('does not start the source when a state listener cancels a starting load', async () => {
      let calls = 0;
      await render({
        source: () => {
          calls++;
          if (calls === 1) {
            return of('first');
          }
          return NEVER;
        },
      });
      onceWhen(
        (state) => state.loading,
        () => {
          host.loader().cancel();
        },
      );

      host.loader().load();

      expect(calls).toBe(1);
      expect(host.loader().state().loading).toBe(false);
    });

    it('keeps data that a state listener sets while a load starts', async () => {
      let calls = 0;
      await render({
        source: () => {
          calls++;
          return of('from source');
        },
      });
      onceWhen(
        (state) => state.loading,
        () => {
          host.loader().setData('cached');
        },
      );

      host.loader().load();
      await settle();

      expect(calls).toBe(1);
      expect(textOf()).toBe('cached');
    });
  });

  describe('debouncing', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    });

    it('waits for the debounce time before loading', async () => {
      let calls = 0;
      await render({
        debounceTime: 300,
        source: () => {
          calls++;
          return of(`load ${String(calls)}`);
        },
      });

      expect(textOf()).toBe('loading');
      expect(calls).toBe(0);

      vi.advanceTimersByTime(300);
      await settle();

      expect(textOf()).toBe('load 1');
    });

    it('restarts the wait when a new load is requested', async () => {
      const calls: string[] = [];
      await render({
        debounceTime: 300,
        source: (args) => {
          calls.push(args);
          return of(args);
        },
      });

      vi.advanceTimersByTime(200);
      host.args.set('second');
      await settle();
      vi.advanceTimersByTime(200);
      host.args.set('third');
      await settle();
      vi.advanceTimersByTime(300);
      await settle();

      expect(calls).toEqual(['third']);
      expect(textOf()).toBe('third');
    });

    it('cancels a pending debounced load', async () => {
      let calls = 0;
      await render({
        debounceTime: 300,
        source: () => {
          calls++;
          return of('data');
        },
      });

      host.loader().cancel();
      vi.advanceTimersByTime(300);
      await settle();

      expect(calls).toBe(0);
      expect(host.loader().state()).toEqual({ loading: false, loaded: false, error: null });
    });
  });

  describe('imperative API', () => {
    it('clears the error when setData follows a failure', async () => {
      await render({ source: throwError(() => new Error('boom')) });

      host.loader().setData('recovered');
      await settle();

      expect(textOf()).toBe('recovered');
      expect(host.loader().state()).toEqual({
        loading: false,
        loaded: true,
        error: null,
        data: 'recovered',
      });
    });

    it('keeps one active source when a loadFinish listener reloads', async () => {
      let active = 0;
      const tracked = (): Observable<string> =>
        defer(() => {
          active++;
          return NEVER;
        }).pipe(finalize(() => active--));
      await render({ source: tracked });
      const subscription = host.loader().loadFinish.subscribe(() => {
        subscription.unsubscribe();
        host.loader().load();
      });

      host.loader().load();
      host.loader().cancel();
      await settle();

      expect(active).toBe(1);
      expect(host.loader().state().loading).toBe(true);
    });

    it('shows data passed to setData and stops the running load', async () => {
      const response = new Subject<string>();
      await render({ source: response });

      host.loader().setData('manual');
      await settle();

      expect(textOf()).toBe('manual');
      expect(response.observed).toBe(false);
    });

    it('shows an error passed to setError and stops the running load', async () => {
      const response = new Subject<string>();
      await render({ source: response });

      host.loader().setError(new Error('manual error'));
      await settle();

      expect(textOf()).toBe('manual error Retry');
      expect(host.loader().state()).toEqual({
        loading: false,
        loaded: false,
        error: new Error('manual error'),
      });
      expect(response.observed).toBe(false);
    });

    it('cancels the running load and keeps the loaded data', async () => {
      const second = new Subject<string>();
      const sources = [of('first'), second];
      await render({ source: () => sources.shift() ?? NEVER });

      host.loader().load();
      host.loader().cancel();
      await settle();

      expect(second.observed).toBe(false);
      expect(textOf()).toBe('first');
      expect(host.loader().state()).toEqual({
        loading: false,
        loaded: true,
        data: 'first',
        error: null,
      });
    });
  });

  describe('state and outputs', () => {
    it('emits outputs in order for a successful load', async () => {
      await render();

      expect(host.events).toEqual(['start', 'success:data', 'finish']);
    });

    it('emits outputs in order for a failed load', async () => {
      await render({ source: throwError(() => new Error('boom')) });

      expect(host.events).toEqual(['start', 'error:boom', 'finish']);
      expect(host.loader().state()).toEqual({
        loading: false,
        loaded: false,
        error: new Error('boom'),
      });
    });

    it('emits loadFinish when a load is cancelled', async () => {
      await render({ source: NEVER });

      host.loader().cancel();

      expect(host.events).toEqual(['start', 'finish']);
    });

    it('does not emit loadFinish for a load that is replaced', async () => {
      await render({ source: NEVER });

      host.loader().load();

      expect(host.events).toEqual(['start', 'start']);
    });

    it('does not emit loadFinish when a replacing load is cancelled before it starts', async () => {
      await render({ source: NEVER });

      host.debounceTime.set(300);
      await settle();
      host.loader().load();
      host.loader().cancel();

      expect(host.events).toEqual(['start']);
    });

    it('emits loadFinish once per load', async () => {
      await render({ source: NEVER });

      host.loader().cancel();
      host.loader().cancel();
      host.loader().setData('manual');

      expect(host.events).toEqual(['start', 'finish']);
    });

    it('does not emit loadFinish when nothing has started', async () => {
      await render({ source: NEVER, debounceTime: 300 });

      host.loader().cancel();

      expect(host.events).toEqual([]);
    });

    it('emits every loading state change', async () => {
      await render();

      expect(host.states).toEqual([
        { loading: false, loaded: false },
        { loading: true, loaded: false, error: null },
        { loading: false, loaded: true, error: null, data: 'data' },
      ]);
    });

    it('exposes the current state as a signal', async () => {
      const response = new Subject<string>();
      await render({ source: response });

      expect(host.loader().state()).toEqual({ loading: true, loaded: false, error: null });

      response.next('data');

      expect(host.loader().state()).toEqual({
        loading: false,
        loaded: true,
        error: null,
        data: 'data',
      });
    });
  });

  it('lets output listeners update plain fields that the host template shows', async () => {
    const plainFixture = TestBed.createComponent(PlainFieldHost);
    plainFixture.componentInstance.source = throwError(() => new Error('failed'));
    await plainFixture.whenStable();

    expect(paragraphsOf(plainFixture)).toEqual(['failed']);

    const successFixture = TestBed.createComponent(PlainFieldHost);
    await successFixture.whenStable();

    expect(paragraphsOf(successFixture)).toEqual(['from output']);
  });

  describe('cleanup', () => {
    it('unsubscribes from the source when destroyed', async () => {
      const response = new Subject<string>();
      await render({ source: response });

      fixture.destroy();

      expect(response.observed).toBe(false);
    });

    it('does not emit outputs after it is destroyed', async () => {
      const warn = vi.spyOn(console, 'warn');
      await render({ source: NEVER });
      const loader = host.loader();

      fixture.destroy();
      loader.load();
      loader.cancel();
      loader.setData('late');
      loader.setError(new Error('late'));

      expect(host.events).toEqual(['start']);
      expect(warn).not.toHaveBeenCalled();
    });
  });

  it('narrows the template context to the loaded type', () => {
    expect(NgxLoadWith.ngTemplateContextGuard(null as never, {})).toBe(true);
  });
});
