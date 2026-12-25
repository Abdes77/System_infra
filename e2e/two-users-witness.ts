// The witness of the tests with two people in one browser: what a tab shows and holds at every
// moment, and in every frame it may have painted (two-users.spec.ts says what for).
import { expect, type Page } from '@playwright/test';

/** What the tab is at one moment. */
export interface Seen {
  /** Milliseconds of the tab's clock since the witness started. */
  at: number;
  /** The user menu's text; null while the shell is not drawn. */
  menu: string | null;
  /** Whom the shell's `me` names (by email; staff by role), and the watched runtime's own `me`. */
  shell: string | null;
  runtime: string | null;
  /** The words of the first person in the watched part of the page, and in every cache seen so far. */
  shown: string[];
  held: string[];
}
type Witness = { witness: { now(): Seen; log: Seen[]; painted: Seen[] } };

export const SHELL = { inside: ['[data-slot="user-menu"]'], text: 'body' };
export const CONSOLE = { inside: ['[data-slot="sidebar"]'], text: 'body' };
/** The builder stands in the shell's runtime, and its preview has a runtime of its own. */
export const PREVIEW = {
  inside: ['[data-slot="user-menu"]', '[data-slot="preview-page"] > *'],
  text: '[data-slot="preview-page"]',
};

/**
 * Starts the witness: it notes every state of the tab that differs from the one before, at each
 * change of the page and of the two query caches, so what shows for a moment only is noted too;
 * and, in `painted`, every state at the start of the task after such a change: what a frame shows.
 * A runtime's query client is the nearest one above an element of `inside`; the first is the one
 * whose `me` is noted. What a client holds is watched on after its runtime is gone.
 */
export async function watch(page: Page, words: string[], where: typeof SHELL): Promise<void> {
  await page.evaluate(
    async ({ words, where }) => {
      type Query = { queryKey: unknown[]; state: { data: unknown } };
      type Known = { user?: { email: string }; roleKey?: string };
      type Client = {
        getQueryData(key: string[]): Known | undefined;
        getQueryCache(): { getAll(): Query[]; subscribe(listener: () => void): void };
      };
      type Fiber = { return: Fiber | null; memoizedProps: { client?: Client } | null };
      // The app's own module, as the development server serves it.
      const app = '/src/api.ts';
      const { queryClient } = (await import(app)) as { queryClient: Client };
      const clientAbove = (element: Element | null): Client | null => {
        const key = Object.keys(element ?? {}).find((k) => k.startsWith('__reactFiber$'));
        let fiber = key ? (element as unknown as Record<string, Fiber | null>)[key] : null;
        while (fiber) {
          const client = fiber.memoizedProps?.client;
          if (typeof client?.getQueryCache === 'function') return client;
          fiber = fiber.return;
        }
        return null;
      };
      // The app's `me` names a `user`; the staff console's has the role, another for each of the two.
      const nameOf = (client?: Client | null) => {
        const me = client?.getQueryData(['me']);
        return me?.user?.email ?? me?.roleKey ?? null;
      };
      const wordsIn = (text: string) => words.filter((word) => text.includes(word));
      const started = Date.now();
      const watched = new Set<Client>();
      const log: Seen[] = [];
      const painted: Seen[] = [];
      const now = (): Seen => {
        const clients = where.inside.map((at) => clientAbove(document.querySelector(at)));
        for (const client of clients) {
          if (!client || watched.has(client)) continue;
          watched.add(client);
          client.getQueryCache().subscribe(note);
        }
        const rows = [...watched]
          .flatMap((client) => client.getQueryCache().getAll())
          .filter((q) => q.queryKey[0] !== 'me');
        return {
          at: Date.now() - started,
          menu: document.querySelector('[data-slot="user-menu"]')?.textContent ?? null,
          shell: nameOf(queryClient),
          runtime: nameOf(clients[0]),
          shown: wordsIn(document.querySelector(where.text)?.textContent ?? ''),
          held: wordsIn(JSON.stringify(rows.map((q) => q.state.data ?? null))),
        };
      };
      const last = new Map<Seen[], string>();
      const add = (list: Seen[]) => {
        const seen = now();
        const state = JSON.stringify({ ...seen, at: 0 });
        if (state !== last.get(list)) list.push(seen);
        last.set(list, state);
      };
      // A message is a task of its own, and no clock of a test holds it back.
      const nextTask = new MessageChannel();
      let asked = false;
      nextTask.port1.onmessage = () => {
        asked = false;
        add(painted);
      };
      function note(): void {
        add(log);
        if (asked) return;
        asked = true;
        nextTask.port2.postMessage(null);
      }
      (window as unknown as Witness).witness = { now, log, painted };
      queryClient.getQueryCache().subscribe(note);
      new MutationObserver(note).observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
      });
      note();
    },
    { words, where },
  );
}

export const seenNow = (page: Page): Promise<Seen> =>
  page.evaluate(() => (window as unknown as Witness).witness.now());
/**
 * The states noted since the last call, the one the tab was in at that call first: a state is noted
 * when it differs from the one before, so the last one lasts and belongs to the next call too.
 */
const taken = (page: Page, which: 'log' | 'painted'): Promise<Seen[]> =>
  page.evaluate((which) => {
    const list = (window as unknown as Witness).witness[which];
    const states = [...list];
    list.splice(0, list.length - 1);
    return states;
  }, which);
export const noted = (page: Page) => taken(page, 'log');

/** In no frame since the last call (and in the one then on screen) in which the tab knew `second` was anything of the first person. */
export async function neverPainted(page: Page, second: string, label: string): Promise<void> {
  const frames = await taken(page, 'painted');
  const known = frames.filter((s) => s.runtime === second || s.shell === second);
  expect(known.length, 'frames in which the tab knew the second person').toBeGreaterThan(0);
  expect(known.filter(hasAny)).toEqual([]);
  // Nor one with the first person's name: the shell is the second's in that frame, or not drawn.
  const named = known.filter((s) => s.menu !== null && !s.menu.includes(label));
  expect(named, 'frames under the first person’s name').toEqual([]);
}

/** The window gets the focus back, as TanStack Query hears it. */
export const focusWindow = (page: Page) =>
  page.evaluate(() => {
    window.dispatchEvent(new Event('visibilitychange'));
  });

export const hasAny = (seen: Seen) => seen.shown.length > 0 || seen.held.length > 0;

/** Nothing of the first person on screen or held, now and in every state noted meanwhile. */
export async function nothingOfTheFirst(page: Page): Promise<void> {
  expect([...(await noted(page)), await seenNow(page)].filter(hasAny)).toEqual([]);
}
