// Runs with every test file that has a page (`setupFiles` of vitest.config.ts): the messages end
// before the page does. The library that draws them (sonner) takes a dismissed message out 200 ms
// later, by a timer that an unmount does not clear. Where the test was the last one and its page is
// gone by then, React asks for a `window` that is not there: an error of no test, and a red run.
// So the file waits for those timers as long as its page is there. Only files that drew a message pay.
import { afterAll } from 'vitest';

/** Longer than the library's 200 ms: timers end in the order of their time. */
const GONE_MS = 250;
/** The newest message of the files before in this worker (files without isolation share the library). */
const KEPT = Symbol.for('erp.test.newestToast');
const kept = globalThis as { [KEPT]?: unknown };
// The real ones, also where a test left a faked clock.
const wait = globalThis.setTimeout;
const frame = globalThis.requestAnimationFrame;

/** The library puts its style into the page when it is loaded. */
const isLoaded = () =>
  typeof document !== 'undefined' &&
  [...document.querySelectorAll('style')].some((s) => s.textContent?.includes('data-sonner-toast'));

/** Ends the messages and waits until the library has no timer left. */
export async function endToasts(): Promise<void> {
  if (!isLoaded()) return;
  const { toast } = await import('sonner');
  const newest = toast.getHistory().at(-1);
  if (toast.getToasts().length === 0 && newest === kept[KEPT]) return;
  kept[KEPT] = newest;
  // What a test left standing in a page that is still mounted goes as well.
  toast.dismiss();
  await new Promise((resolve) => frame(() => wait(resolve, GONE_MS)));
}

afterAll(endToasts);
