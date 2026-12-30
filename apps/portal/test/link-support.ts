// What the tests of the page behind a public link share: two tokens and the listeners of the window.
import { vi } from 'vitest';

export const TOKEN_A = `${'aB3_-'.repeat(8)}xyz`;
export const TOKEN_B = `${'Zz9-_'.repeat(8)}abc`;

/**
 * From now on: what a freshly loaded app listens to when its address changes. The function it answers
 * takes that off the window, as a page that is left does; else the module of the test before would
 * take the next link.
 */
export function keepListeners(): () => void {
  const added: Parameters<typeof window.addEventListener>[] = [];
  const add = window.addEventListener.bind(window);
  const spy = vi.spyOn(window, 'addEventListener').mockImplementation(((
    ...call: Parameters<typeof window.addEventListener>
  ) => {
    if (call[0] === 'popstate' || call[0] === 'hashchange') added.push(call);
    add(...call);
  }) as typeof window.addEventListener);
  return () => {
    spy.mockRestore();
    for (const [name, listener, options] of added)
      window.removeEventListener(name, listener, options);
  };
}

/**
 * Another link opened in the same tab: only what stands behind the `#` changes, and nothing is loaded.
 * A browser says `popstate` and then `hashchange`; jsdom says only the second by itself.
 */
export async function openInTab(hash: string, popstate = true): Promise<void> {
  const changed = new Promise((done) =>
    window.addEventListener('hashchange', done, { once: true }),
  );
  window.location.hash = hash;
  if (popstate) window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
  await changed;
}
