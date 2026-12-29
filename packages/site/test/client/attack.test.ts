// The browser script and a page an attacker had a hand in (TWS7S11, attack 9): two elements with one
// id, ids that are names of the document, and values that are markup or an address.
import { afterEach, expect, it, vi } from 'vitest';
import { start } from '../../src/client/index.ts';

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it('makes nothing of what it reads: no element, no attribute, no address', () => {
  const error = vi.spyOn(console, 'error');
  const evil = '&lt;img src=x onerror=zq7&gt;';
  document.body.innerHTML = `
    <div id="s-location" data-module="constructor"></div>
    <div id="s-location" data-module="${evil}"></div>
    <section id="s-menu" data-module="menu"><a href="#">a section that says it is a menu</a></section>
    <details id="s-menu" data-module="menu"><summary>${evil}</summary>
      <a id="bad" href="javascript:void zq7#x">${evil}</a><a id="none" href="https://#">a</a></details>
    <details data-module="menu ${evil}"><summary>a</summary></details>
    <p id="text">a</p>`;
  const before = document.documentElement.outerHTML;
  const here = window.location.href;
  start(document);
  start(document);
  document.addEventListener('click', (event) => event.preventDefault(), { capture: true });
  for (const id of ['bad', 'none', 'text']) {
    const target = document.getElementById(id) as HTMLElement;
    for (const event of [
      new MouseEvent('click', { bubbles: true, cancelable: true }),
      new Event('pointerup', { bubbles: true }),
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }),
    ]) {
      expect(() => target.dispatchEvent(event)).not.toThrow();
    }
  }
  expect(document.documentElement.outerHTML).toBe(before);
  expect(window.location.href).toBe(here);
  expect(error).not.toHaveBeenCalled();
});

it('closes each of two menus of one id by itself', () => {
  document.body.innerHTML = ['a', 'b']
    .map(
      (name) =>
        `<details id="s-x" data-module="menu"><summary>${name}</summary><i class="${name}"></i></details>`,
    )
    .join('');
  start(document);
  const [first, second] = [...document.querySelectorAll('details')] as HTMLDetailsElement[];
  if (first === undefined || second === undefined) throw new Error('no menus');
  first.open = true;
  second.open = true;
  document.querySelector('.b')?.dispatchEvent(new Event('pointerup', { bubbles: true }));
  expect([first.open, second.open]).toEqual([false, true]);
});
