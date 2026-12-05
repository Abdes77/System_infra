// Sample test of the `browser` project: a DOM is available.
import { expect, it } from 'vitest';

it('runs in a DOM environment', () => {
  const el = document.createElement('div');
  el.textContent = 'hello';
  document.body.append(el);
  expect(document.body.textContent).toBe('hello');
});
