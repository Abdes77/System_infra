// What is on its way on a page of a browser test: its requests, and the timers that have not run yet.
// A scan (scan.ts) asks it, so that it need not wait for what is not coming.
import { setTimeout as pause } from 'node:timers/promises';
import type { Page } from '@playwright/test';

/** What a page notes of itself. */
export interface Watched {
  /** The timers that have not run yet: when each is due. */
  __due?: Map<unknown, number>;
  /**
   * When a timer last ran, or a `fetch` last began or was answered. What it does may show, or begin
   * the next thing, only in a later task.
   */
  __stirred?: number;
  /** Whether the noting began with the document, so that no timer or request is missed. */
  __whole?: boolean;
}

/** Runs in the page: notes from now on what `Watched` says. */
function note(whole: boolean): void {
  const page = window as Watched;
  if (page.__due) return;
  const due = new Map<unknown, number>();
  page.__due = due;
  page.__whole = whole;
  // A clock in the test's hands (`page.clock`) that came after these notes sets a timer of its own
  // while it is asked the time, through the `setTimeout` below: asked again there, it never answers.
  let asking = false;
  let last = 0;
  const now = (): number => {
    if (asking) return last;
    asking = true;
    try {
      last = performance.now();
    } finally {
      asking = false;
    }
    return last;
  };
  const stir = (): void => {
    page.__stirred = now();
  };
  const ask = window.fetch;
  window.fetch = (...args) => {
    stir();
    return ask(...args).finally(stir);
  };
  const { setTimeout: set, clearTimeout: clear } = window;
  window.setTimeout = ((run: unknown, ms?: number, ...args: unknown[]) => {
    const id = set(
      (...given: unknown[]) => {
        due.delete(id);
        try {
          if (typeof run === 'function') return run(...given);
          // A text is run as the browser runs it.
          set(run as string, 0);
        } finally {
          stir();
        }
      },
      ms,
      ...args,
    );
    due.set(id, now() + (Number(ms) || 0));
    return id;
  }) as typeof window.setTimeout;
  window.clearTimeout = (id) => {
    due.delete(id);
    clear(id);
  };
}

export interface OnTheWay {
  onTheWay: ReadonlySet<unknown>;
  /** How many requests have begun or ended since the first call. */
  steps(): number;
  /** Resolves when no request is on its way any more, and after `ms` at the latest. */
  answered(ms: number): Promise<void>;
}

const pages = new WeakMap<Page, OnTheWay>();

/**
 * What is on its way on the page, noted from the first call on: its requests, and its timers
 * (`Watched`), also those of every document it opens later. What had begun on the open document
 * before the first call is not known (`__whole` is false), so a test calls it before the page opens
 * (the sign-ins of helpers.ts do).
 */
export async function watch(page: Page): Promise<OnTheWay> {
  const seen = pages.get(page);
  if (seen) return seen;
  const onTheWay = new Set<unknown>();
  let count = 0;
  let told = (): void => {};
  page.on('request', (request) => {
    count += 1;
    onTheWay.add(request);
  });
  const ended = (request: unknown): void => {
    count += 1;
    onTheWay.delete(request);
    if (onTheWay.size === 0) told();
  };
  page.on('requestfinished', ended);
  page.on('requestfailed', ended);
  const answered = async (ms: number): Promise<void> => {
    if (onTheWay.size === 0 || ms <= 0) return;
    const none = new Promise<void>((resolve) => {
      told = resolve;
    });
    await Promise.race([none, pause(ms)]);
  };
  const noted = { onTheWay, steps: () => count, answered };
  pages.set(page, noted);
  await page.addInitScript(note, true);
  await page.evaluate(note, false);
  return noted;
}
