// What is on its way on a page of a browser test: its requests, and the timers that have not run yet.
// A scan (scan.ts) asks it, so that it need not wait for what is not coming.
import { setTimeout as pause } from 'node:timers/promises';
import type { Page } from '@playwright/test';

/** The timers of a page that have not run yet: when each is due. */
export interface Watched {
  __due?: Map<unknown, number>;
}

/** Runs in the page: notes from now on when each timer is due. */
function noteTimers(): void {
  const page = window as Watched;
  if (page.__due) return;
  const due = new Map<unknown, number>();
  page.__due = due;
  const { setTimeout: set, clearTimeout: clear } = window;
  window.setTimeout = ((run: unknown, ms?: number, ...args: unknown[]) => {
    const id = set(
      (...given: unknown[]) => {
        due.delete(id);
        if (typeof run === 'function') return run(...given);
        // A text is run as the browser runs it.
        set(run as string, 0);
      },
      ms,
      ...args,
    );
    due.set(id, performance.now() + (Number(ms) || 0));
    return id;
  }) as typeof window.setTimeout;
  window.clearTimeout = (id) => {
    due.delete(id);
    clear(id);
  };
}

export interface OnTheWay {
  onTheWay: ReadonlySet<unknown>;
  /** Whether all that began on the open document is known: `watch` was called before this time. */
  known: boolean;
  /** Resolves when no request is on its way any more, and after `ms` at the latest. */
  answered(ms: number): Promise<void>;
}

const pages = new WeakMap<Page, Omit<OnTheWay, 'known'>>();

/**
 * What is on its way on the page, noted from the first call on: its requests, and its timers
 * (`__due`), also those of every document it opens later. What had begun before the first call is
 * not known, so a test calls it before the page opens (the sign-ins of helpers.ts do).
 */
export async function watch(page: Page): Promise<OnTheWay> {
  const seen = pages.get(page);
  if (seen) return { ...seen, known: true };
  const onTheWay = new Set<unknown>();
  let told = (): void => {};
  page.on('request', (request) => onTheWay.add(request));
  const ended = (request: unknown): void => {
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
  pages.set(page, { onTheWay, answered });
  await page.addInitScript(noteTimers);
  await page.evaluate(noteTimers);
  return { onTheWay, answered, known: false };
}
