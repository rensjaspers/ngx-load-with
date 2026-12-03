# NgxLoadWith

Load data from an Observable in your Angular template, with loading and error states handled for you.

[![Build status](https://img.shields.io/github/actions/workflow/status/rensjaspers/ngx-load-with/ci.yml?branch=main)](https://github.com/rensjaspers/ngx-load-with/actions/workflows/ci.yml)
[![NPM version](https://img.shields.io/npm/v/ngx-load-with.svg)](https://www.npmjs.com/package/ngx-load-with)
[![NPM downloads](https://img.shields.io/npm/dt/ngx-load-with.svg)](https://www.npmjs.com/package/ngx-load-with)
[![MIT license](https://img.shields.io/github/license/rensjaspers/ngx-load-with)](https://github.com/rensjaspers/ngx-load-with/blob/main/LICENSE)
[![Minzipped size](https://img.shields.io/bundlephobia/minzip/ngx-load-with)](https://bundlephobia.com/result?p=ngx-load-with)
[![Codecov](https://img.shields.io/codecov/c/github/rensjaspers/ngx-load-with)](https://app.codecov.io/gh/rensjaspers/ngx-load-with)

```html
<ul *ngxLoadWith="todos$ as todos; loadingTemplate: loading; errorTemplate: error">
  @for (todo of todos; track todo.id) {
  <li>{{ todo.title }}</li>
  }
</ul>
<ng-template #loading>Loading…</ng-template>
<ng-template #error let-error let-retry="retry">
  {{ error.message }} <button type="button" (click)="retry()">Retry</button>
</ng-template>
```

- **Loading, error and loaded templates** without `@if` chains or `async` pipes.
- **Reloads when its inputs change**: pass a function and an argument, and it loads again when the argument changes. Previous requests are cancelled.
- **Debounce, retry, reload, cancel** and **stale data while reloading**.
- **Signals**: the loading state is available as a signal; inputs and outputs are signal-based.
- **Zoneless and `OnPush` ready**, **typed templates**, and no dependencies besides Angular and RxJS.
- **No leaks**: subscriptions end when the view is destroyed.

## Contents

- [Installation](#installation)
- [Usage](#usage)
  - [Loading and error templates](#loading-and-error-templates)
  - [Loading based on arguments](#loading-based-on-arguments)
  - [Searching with a debounce](#searching-with-a-debounce)
  - [Reloading](#reloading)
  - [Showing stale data while reloading](#showing-stale-data-while-reloading)
  - [Reading the loading state](#reading-the-loading-state)
  - [Listening to events](#listening-to-events)
  - [Setting data or errors yourself](#setting-data-or-errors-yourself)
- [Microsyntax or `ng-template`](#microsyntax-or-ng-template)
- [API](#api)
- [Behaviour details](#behaviour-details)
- [Migrating from version 4](#migrating-from-version-4)
- [Contributing](#contributing)

## Installation

```bash
npm install ngx-load-with
```

| ngx-load-with | Angular  |
| ------------- | -------- |
| 5.x           | 21, 22   |
| 4.x           | 16 to 20 |
| 1.x           | 15       |

Import the directive into a component:

```ts
import { Component } from '@angular/core';
import { NgxLoadWith } from 'ngx-load-with';

@Component({
  selector: 'app-todos',
  imports: [NgxLoadWith],
  templateUrl: './todos.html',
})
export class Todos {}
```

## Usage

### Loading and error templates

```html
<ul *ngxLoadWith="todos$ as todos; loadingTemplate: loading; errorTemplate: error">
  @for (todo of todos; track todo.id) {
  <li>{{ todo.title }}</li>
  }
</ul>
<ng-template #loading>Loading…</ng-template>
<ng-template #error let-error let-retry="retry">
  {{ error.message }} <button type="button" (click)="retry()">Retry</button>
</ng-template>
```

```ts
export class Todos {
  readonly todos$ = inject(HttpClient).get<Todo[]>('api/todos');
}
```

Both templates are optional. Without a loading template nothing is shown while loading; without an error template nothing is shown on failure.

### Loading based on arguments

Pass a function instead of an Observable, and an argument with `args`. The function is called with that argument, and again whenever the argument changes. A request that is still running is cancelled.

```html
<article *ngxLoadWith="getTodo as todo; args: id()">
  <h1>{{ todo.title }}</h1>
</article>
```

```ts
export class TodoPage {
  readonly id = input.required<number>();

  readonly getTodo = (id: number) => this.http.get<Todo>(`api/todos/${id}`);

  private readonly http = inject(HttpClient);
}
```

The template is type checked: `todo` is a `Todo`, and `args` must match the function's parameter.

### Searching with a debounce

```html
<input type="search" [value]="query()" (input)="query.set($any($event.target).value)" />

<ul *ngxLoadWith="findTodos as todos; args: query(); debounceTime: 300">
  @for (todo of todos; track todo.id) {
  <li>{{ todo.title }}</li>
  }
</ul>
```

```ts
export class TodoSearch {
  readonly query = signal('');

  readonly findTodos = (query: string) =>
    this.http.get<Todo[]>('api/todos', { params: { q: query } });

  private readonly http = inject(HttpClient);
}
```

The directive waits 300 ms after the last change before it loads.

### Reloading

Get a reference to the directive with `#name="ngxLoadWith"` and call `load()`. This needs the [`ng-template` form](#microsyntax-or-ng-template).

```html
<button type="button" (click)="todosLoader.load()">Reload</button>

<ng-template #todosLoader="ngxLoadWith" [ngxLoadWith]="todos$" let-todos>
  <ul>
    @for (todo of todos; track todo.id) {
    <li>{{ todo.title }}</li>
    }
  </ul>
</ng-template>
```

### Showing stale data while reloading

With `staleData`, the previous data stays on screen while new data loads. The `loading` context variable tells you a reload is running.

```html
<button type="button" (click)="todosLoader.load()">Reload</button>

<ng-template
  #todosLoader="ngxLoadWith"
  [ngxLoadWith]="todos$"
  ngxLoadWithStaleData
  let-todos
  let-loading="loading"
>
  @if (loading) {
  <p>Refreshing…</p>
  }
  <ul>
    @for (todo of todos; track todo.id) {
    <li>{{ todo.title }}</li>
    }
  </ul>
</ng-template>
```

### Reading the loading state

`state` is a signal with the current [`LoadingState`](#types):

```html
<ng-template #todosLoader="ngxLoadWith" [ngxLoadWith]="todos$" let-todos>…</ng-template>

<button type="button" [disabled]="todosLoader.state().loading" (click)="todosLoader.load()">
  Reload
</button>
```

### Listening to events

```html
<ng-template
  [ngxLoadWith]="todos$"
  (loadStart)="onLoadStart()"
  (loadSuccess)="onTodos($event)"
  (loadError)="onError($event)"
  (loadFinish)="onLoadFinish()"
  let-todos
>
  …
</ng-template>
```

### Setting data or errors yourself

`setData()` and `setError()` stop the running load and show the given data or error. Use them, for example, to show a saved item without loading it again:

```ts
export class TodoPage {
  private readonly todoLoader = viewChild.required<NgxLoadWith<Todo, number>>('todoLoader');

  save(todo: Todo): void {
    this.http.put<Todo>(`api/todos/${todo.id}`, todo).subscribe((saved) => {
      this.todoLoader().setData(saved);
    });
  }
}
```

## Microsyntax or `ng-template`

The short `*ngxLoadWith` form covers most cases:

```html
<div *ngxLoadWith="getTodo as todo; args: id(); loadingTemplate: loading">…</div>
```

Microsyntax keys map to inputs: `args` → `ngxLoadWithArgs`, `loadingTemplate` → `ngxLoadWithLoadingTemplate`, and so on.

Use the `ng-template` form when you need a reference to the directive (to call `load()` or read `state()`) or want to listen to its outputs:

```html
<ng-template
  #loader="ngxLoadWith"
  [ngxLoadWith]="getTodo"
  [ngxLoadWithArgs]="id()"
  (loadError)="onError($event)"
  let-todo
>
  …
</ng-template>
```

## API

### Inputs

| Input                        | Microsyntax key   | Type                                            | Default     |
| ---------------------------- | ----------------- | ----------------------------------------------- | ----------- |
| `ngxLoadWith` (required)     | –                 | `Observable<T>` or `(args: A) => Observable<T>` |             |
| `ngxLoadWithArgs`            | `args`            | `A`                                             | `undefined` |
| `ngxLoadWithLoadingTemplate` | `loadingTemplate` | `TemplateRef<unknown>`                          | none        |
| `ngxLoadWithErrorTemplate`   | `errorTemplate`   | `TemplateRef<ErrorTemplateContext>`             | none        |
| `ngxLoadWithDebounceTime`    | `debounceTime`    | `number` (ms); attribute strings are converted  | `0`         |
| `ngxLoadWithStaleData`       | `staleData`       | `boolean`; the bare attribute means `true`      | `false`     |

Changing `ngxLoadWith` or `ngxLoadWithArgs` starts a new load. Both are compared by identity: keep the function and the argument as stable references (a signal, a field, or an object literal in the template, which Angular only re-creates when its contents change). The other inputs only change how the current state is shown.

### Outputs

| Output               | Payload           | Emits                                                                                                                                                                                                                                                       |
| -------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `loadStart`          | –                 | Right before the source is subscribed to, after any debounce.                                                                                                                                                                                               |
| `loadSuccess`        | `T`               | For every value the source emits.                                                                                                                                                                                                                           |
| `loadError`          | `Error`           | When the source fails.                                                                                                                                                                                                                                      |
| `loadFinish`         | –                 | When a started load completes, fails, or is stopped with `cancel()`, `setData()` or `setError()`. Not when it is replaced by a new load (including one a `loadingStateChange` listener starts in response to the stop), and not when the view is destroyed. |
| `loadingStateChange` | `LoadingState<T>` | On every state change, starting with the current state.                                                                                                                                                                                                     |

### Properties and methods

| Member          | Description                                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `state`         | `Signal<LoadingState<T>>` with the current state.                                                                                    |
| `load()`        | Loads again. A load that is still running is cancelled first. Calls before the first load has started are ignored.                   |
| `cancel()`      | Cancels the running or pending load and sets `loading` to `false`. Previously loaded data stays; if there is none, nothing is shown. |
| `setData(data)` | Cancels the running load and shows `data` as if the source had emitted it.                                                           |
| `setError(err)` | Cancels the running load and shows `err` as if the source had failed.                                                                |

### Template context

| Variable                                            | Type      | Description                                      |
| --------------------------------------------------- | --------- | ------------------------------------------------ |
| `let-data` / `as data` (`$implicit`, `ngxLoadWith`) | `T`       | The loaded data.                                 |
| `let-loading="loading"`                             | `boolean` | `true` while reloading with `staleData` enabled. |

The error template gets `$implicit` (the `Error`) and `retry` (a function that loads again).

### Types

```ts
interface LoadingState<T = unknown> {
  readonly loading: boolean;
  readonly loaded: boolean;
  readonly error?: Error | null;
  readonly data?: T;
}

interface LoadedTemplateContext<T = unknown> {
  $implicit: T;
  ngxLoadWith: T;
  loading: boolean;
}

interface ErrorTemplateContext {
  $implicit: Error;
  retry: () => void;
}

type LoadFn<T, A = unknown> = (args: A) => Observable<T>;
type LoadSource<T, A = unknown> = Observable<T> | LoadFn<T, A>;
```

## Behaviour details

- **Long-lived Observables** are supported: every emission updates the loaded template in place, without re-creating it.
- **Errors**: if the source fails with a value that is not an `Error` (for example a string), it is wrapped in an `Error` with the original value as `cause`. A load function that throws instead of returning an Observable is treated as a failed load.
- **Cancellation**: a new load, `cancel()`, `setData()`, `setError()` and destroying the view all unsubscribe from the running source.
- **Empty sources**: a source that completes without a value ends the load. Previously loaded data stays; if there is none, nothing is shown.
- **Debounce** applies to every load, including the first one and `load()` calls.
- **Listeners that call back**: when a `loadingStateChange` listener synchronously calls `load()`, `cancel()`, `setData()` or `setError()`, listeners subscribed after it may receive the resulting states out of order. `state()` is always current.
- **Signals**: `load()`, `cancel()`, `setData()` and `setError()` do not track signals, so calling them from an `effect()` does not create dependencies.
- **Change detection**: the directive marks its view for check when the state changes, so it works with `OnPush` components and zoneless apps.

## Migrating from version 4

Version 5 requires Angular 21 or 22 and uses signal inputs and outputs.

1. **Rename the import**: `NgxLoadWithDirective` is now `NgxLoadWith`.
2. **Remove `NgxLoadWithModule`**: import `NgxLoadWith` in the component's or NgModule's `imports` instead.
3. **Reading inputs from code**: inputs are signals now. If you read them from a directive reference, call them: `loader.staleData()` instead of `loader.staleData`. Templates that bind inputs need no change.
4. **Outputs** are `OutputRef`s instead of `EventEmitter`s. Template listeners and `.subscribe(callback)` keep working. Code that used them as RxJS Observables (`.pipe()`, `async` pipe) must wrap them with `outputToObservable()` from `@angular/core/rxjs-interop`, or read the new `state` signal. Do not call `.emit()` on the directive's outputs from outside.
5. **Typed arguments**: the load function and `args` share a type parameter. With `strictTemplates`, `args: id$ | async` (which can be `null`) no longer fits a function that takes a `number`; make the parameter accept `null` or pass a signal.
6. **Behaviour fixes** that may show up in tests:
   - `cancel()` sets `loading` to `false`; before anything has loaded, the loading template is removed.
   - A source that completes without a value no longer leaves the directive loading.
   - `setError()` sets `loading` to `false`.
   - Without a debounce, loading starts synchronously instead of on the next macrotask.
   - Errors that are not an `Error` are wrapped (see [Behaviour details](#behaviour-details)).
   - `loadFinish` no longer emits when a load is replaced by a new one or the view is destroyed.

## Contributing

Contributions are welcome. See [CONTRIBUTING](https://github.com/rensjaspers/ngx-load-with/blob/main/CONTRIBUTING.md).

## License

MIT. See [LICENSE](https://github.com/rensjaspers/ngx-load-with/blob/main/LICENSE).

## Credits

Developed by [Rens Jaspers](https://github.com/rensjaspers). Inspired by [ngx-observe](https://github.com/nilsmehlhorn/ngx-observe) and [react-async](https://www.npmjs.com/package/react-async).
