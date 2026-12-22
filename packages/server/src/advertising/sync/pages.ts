// The one loop over a platform's lists with pages (Q41.1110, design part 41). It knows no door and
// no table: the caller gives `read` (one page) and `take` (what to do with it).
import type { Paged } from '../wire.ts';

export const PAGES_PER_RUN = 200;
export const PAGES_PER_LIST = 5_000;
/** How long to wait before asking again for a cursor the platform was not ready for. */
export const NOT_READY_WAIT_MS = 5_000;

export interface PagesResult {
  /**
   * `complete`: the list reached its end (`nextCursor: null`); only then may a caller say that
   * something is gone. `again`: go on later from `cursor`. `too_large`: the list has more pages
   * than are read; the caller raises the alarm.
   */
  state: 'complete' | 'again' | 'too_large';
  /** Where a later run goes on; null when complete. */
  cursor: string | null;
  /** Pages of this list read so far, earlier runs included: given back with `cursor`. */
  pages: number;
  /** How long a later run waits first. */
  afterMs: number;
}

/**
 * Reads the pages of one list from `cursor` (null: the start, then with `pages` 0). `take` gets the
 * items of a page, also of an empty one, and the cursor after that page (null: it was the last), so
 * that both can be stored in one change. When `read` or `take` throws, the error passes through and
 * the cursor stored by the last `take` stays the right one. A page whose next cursor is the one it
 * was asked with is not ready: it is not taken, because it will be read again; it counts as a page,
 * so a list that never gets ready ends `too_large`. `more` answers false when the time of the run
 * is up; it is asked after each page, so every run gets at least one page further.
 */
export async function readPages<T>(input: {
  cursor: string | null;
  pages: number;
  read(cursor: string | null): Promise<Paged<T>>;
  take(items: T[], cursor: string | null): Promise<void>;
  more(): boolean;
}): Promise<PagesResult> {
  let { cursor, pages } = input;
  const end = (state: PagesResult['state'], afterMs = 0): PagesResult => ({
    state,
    cursor,
    pages,
    afterMs,
  });
  for (let inRun = 1; ; inRun++) {
    if (pages >= PAGES_PER_LIST) return end('too_large');
    const page = await input.read(cursor);
    pages += 1;
    if (page.nextCursor !== null && page.nextCursor === cursor) {
      return pages >= PAGES_PER_LIST ? end('too_large') : end('again', NOT_READY_WAIT_MS);
    }
    await input.take(page.items, page.nextCursor);
    cursor = page.nextCursor;
    if (cursor === null) return end('complete');
    if (pages >= PAGES_PER_LIST) return end('too_large');
    if (inRun >= PAGES_PER_RUN || !input.more()) return end('again');
  }
}
