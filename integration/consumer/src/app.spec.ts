import { TestBed } from '@angular/core/testing';
import { App } from './app';

describe('ngx-load-with in a consumer app', () => {
  function textsOf(element: HTMLElement, selector: string): string[] {
    return Array.from(element.querySelectorAll(selector), (node) => node.textContent.trim());
  }

  it('renders loaded, loading and error templates from the packed library', async () => {
    const fixture = TestBed.createComponent(App);
    const element = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();

    expect(textsOf(element, 'h1')).toEqual(['LOADED']);
    expect(textsOf(element, '.todo')).toEqual(['#1 Write docs']);
    expect(textsOf(element, '.error')).toEqual(['Failed (1, false)']);

    fixture.componentInstance.todoId.set(2);
    await fixture.whenStable();

    expect(textsOf(element, '.todo')).toEqual(['Loading todo…']);

    fixture.componentInstance.pendingTodo.next({ id: 2, title: 'Ship it' });
    element.querySelector('button')?.click();
    await fixture.whenStable();

    expect(textsOf(element, '.todo')).toEqual(['#2 Ship it']);
    expect(textsOf(element, '.error')).toEqual(['Failed (2, false)']);
  });
});
