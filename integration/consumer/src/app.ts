import { Component, signal } from '@angular/core';
import { NgxLoadWith } from 'ngx-load-with';
import { Observable, of, Subject, throwError } from 'rxjs';

interface Todo {
  id: number;
  title: string;
}

@Component({
  selector: 'app-root',
  imports: [NgxLoadWith],
  template: `
    <h1 *ngxLoadWith="title$ as title">{{ title.toUpperCase() }}</h1>

    <p
      class="todo"
      *ngxLoadWith="findTodo as todo; args: todoId(); loadingTemplate: loading; debounceTime: 0"
    >
      #{{ todo.id.toFixed(0) }} {{ todo.title }}
    </p>
    <ng-template #loading><p class="todo">Loading todo…</p></ng-template>

    <button type="button" (click)="failingLoader.load()">Reload</button>
    <ng-template
      #failingLoader="ngxLoadWith"
      [ngxLoadWith]="failing$"
      [ngxLoadWithErrorTemplate]="error"
      (loadError)="countError()"
      let-value
    >
      {{ value }}
    </ng-template>
    <ng-template #error let-error>
      <p class="error">{{ error.message }} ({{ errors() }}, {{ failingLoader.state().loading }})</p>
    </ng-template>
  `,
})
export class App {
  readonly title$ = of('loaded');
  readonly todoId = signal(1);
  readonly errors = signal(0);
  readonly pendingTodo = new Subject<Todo>();
  readonly failing$ = throwError(() => new Error('Failed'));

  countError(): void {
    this.errors.update((count) => count + 1);
  }

  readonly findTodo = (id: number): Observable<Todo> => {
    if (id === 1) {
      return of({ id, title: 'Write docs' });
    }
    return this.pendingTodo;
  };
}
