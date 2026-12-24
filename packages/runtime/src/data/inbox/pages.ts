// The loaded pages of an inbox list (TUI17, spec QU17.3): the list of leads and a lead's messages.
// Three cache entries under one key: `newest`, the page that is polled; `pages`, every row loaded,
// into which each newest page is merged by id; `older`, the loader of further pages. All are in the
// query cache, so new rights drop them.
import type { RecordRow } from '@erp/records/model';
import { focusManager, type QueryKey, useQuery, useQueryClient } from '@tanstack/react-query';
import { asked, type Refusal } from '../live/attempts.ts';
import { QUIET, useFeedChange, useNewestPage } from '../live/newest-page.ts';

/** How many pages one opening or one press reads while they hold no row. */
export const EMPTY_PAGES_MAX = 3;

type Item = { row: RecordRow };
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
/** Every row loaded, newest first, and where the page after them starts. */
export interface Pages<T> {
  items: T[];
  cursor: string | null;
  /** How many pages were read for them. */
  count: number;
}

/** The server's order: by time, newest first, then by id. */
export interface Order<T> {
  /** The time an item stands at, in the stored form, whose text order is time order; '' without. */
  at(item: T): string;
  /** Equal times: the smaller id first (`records.list`), or the larger one. */
  ties: 'asc' | 'desc';
}

const start = <T>(page: Page<T>): Pages<T> => ({
  items: page.items,
  cursor: page.nextCursor,
  count: 1,
});

function append<T extends Item>(old: Pages<T>, page: Page<T>): Pages<T> {
  const ids = new Set(old.items.map((i) => i.row.id));
  return {
    items: [...old.items, ...page.items.filter((i) => !ids.has(i.row.id))],
    cursor: page.nextCursor,
    count: old.count + 1,
  };
}

/**
 * Puts a new newest page into the loaded rows. A row older than the page's last one was pushed off
 * its end and is kept; a row missing inside its range is gone. The page starts the list again when
 * it holds everything, or when it shares no row that still stands where it stood: rows nobody
 * read may lie between.
 */
export function mergeNewest<T extends Item>(
  old: Pages<T> | undefined,
  page: Page<T>,
  { at, ties }: Order<T>,
): Pages<T> {
  if (!old || page.nextCursor === null) return start(page);
  const last = page.items.at(-1);
  // The members' rights left nothing of the page: it says nothing about the rows below it.
  if (!last) return old;
  const fresh = new Map(page.items.map((i) => [i.row.id, at(i)]));
  if (!old.items.some((i) => fresh.get(i.row.id) === at(i))) return start(page);
  const older = (i: T): boolean =>
    at(i) === at(last)
      ? ties === 'asc'
        ? i.row.id > last.row.id
        : i.row.id < last.row.id
      : at(i) < at(last);
  const kept = old.items.filter((i) => !fresh.has(i.row.id) && older(i));
  // With nothing below it the page's own cursor holds, whatever became of the old one.
  if (kept.length === 0) return { ...old, items: page.items, cursor: page.nextCursor };
  return { ...old, items: [...page.items, ...kept] };
}

export interface PagesInput<T extends Item> extends Order<T> {
  tenantId: string;
  key: QueryKey;
  read(cursor: string | undefined): Promise<Page<T>>;
  typeIds: readonly (string | undefined)[];
  /** Whether an item is still on its way. */
  underWay?(item: T): boolean;
  /** Called after a newest page was merged into rows loaded before. */
  onNewest?(page: Page<T>, before: Pages<T>): void;
}

export interface PagesState<T> {
  status: 'pending' | 'success' | 'error';
  items: T[];
  error: Refusal | null;
  /** Pages read for `items`; 0 before the first. */
  count: number;
  hasMore: boolean;
  loadingMore: boolean;
  loadMore(): void;
  refetch(): void;
}

const NONE: never[] = [];

/** The refusals that take away what is shown. */
export const takesAway = (error: Refusal | null): boolean =>
  error?.code === 'NOT_FOUND' || error?.code === 'FORBIDDEN';

/** The rows of one list: the newest page polled, the others read once. */
export function usePages<T extends Item>(input: PagesInput<T>): PagesState<T> {
  const { tenantId, key, typeIds, underWay, onNewest } = input;
  const client = useQueryClient();
  const pagesKey = [...key, 'pages'];
  const loaded = (): Pages<T> | undefined => client.getQueryData<Pages<T>>(pagesKey);
  const put = (pages: Pages<T>): void => void client.setQueryData<Pages<T>>(pagesKey, pages);
  const read = (cursor?: string): Promise<Page<T>> => asked(() => input.read(cursor));

  const newest = useNewestPage<Page<T>>({
    tenantId,
    queryKey: [...key, 'newest'],
    typeIds,
    underWay: (page) =>
      underWay ? page.items.flatMap((i) => (underWay(i) ? [i.row.id] : [])) : NONE,
    async read(signal) {
      let page = await read();
      for (let n = 1; n < EMPTY_PAGES_MAX && !signal.aborted; n += 1) {
        if (loaded() || page.items.length > 0 || page.nextCursor === null) break;
        page = await read(page.nextCursor);
      }
      // An aborted read may be of the rights before: nothing of it is kept.
      if (!signal.aborted) {
        const before = loaded();
        put(mergeNewest(before, page, input));
        if (before) onNewest?.(page, before);
      }
      return page;
    },
  });
  // Read here, so that the component is drawn again when new rights drop the page: its rows leave
  // the cache with it, and an entry nobody fetches tells nobody.
  const { data: top, error: topError } = newest;
  const pages = useQuery<Pages<T>>({ queryKey: pagesKey, enabled: false, ...QUIET }).data;
  const older = useQuery({ queryKey: [...key, 'older'], enabled: false, ...QUIET });

  /** Reads every page again from the top, down to `rows` rows; until then all stays as it is. */
  const readAgain = async (signal: AbortSignal, rows: number): Promise<void> => {
    let next = start(await read());
    while (next.items.length < rows && next.cursor !== null && !signal.aborted) {
      next = append(next, await read(next.cursor));
    }
    // What came at the top meanwhile.
    const now = await read();
    if (!signal.aborted) put(mergeNewest(next, now, input));
  };
  const readOlder = async (signal: AbortSignal): Promise<void> => {
    for (let n = 0; n < EMPTY_PAGES_MAX && !signal.aborted; n += 1) {
      const from = loaded()?.cursor;
      if (!from) return;
      try {
        const page = await read(from);
        const now = loaded();
        // The list may have started again meanwhile: its cursor is another one.
        if (signal.aborted || now?.cursor !== from) continue;
        put(append(now, page));
        if (page.items.length > 0) return;
      } catch (error) {
        if ((error as Refusal).refusal !== 'invalid_cursor') throw error;
        return readAgain(signal, (loaded()?.items.length ?? 0) + 1);
      }
    }
  };
  /** One of the two at a time; its state is that of the entry `older`. */
  const load = (run: (signal: AbortSignal) => Promise<void>): void => {
    client
      .fetchQuery({
        queryKey: [...key, 'older'],
        queryFn: async ({ signal }) => {
          await run(signal);
          return null;
        },
      })
      .catch(() => {});
  };

  // Everything may have changed: the feed reads the newest page again, this the older rows.
  useFeedChange(
    tenantId,
    (answer) => answer.all || answer.reset,
    () => {
      const rows = loaded()?.items.length ?? 0;
      if (rows > (top?.items.length ?? 0)) load((signal) => readAgain(signal, rows));
    },
  );

  const error = (topError ?? older.error) as Refusal | null;
  const gone = takesAway(topError as Refusal | null);
  const shown = gone ? undefined : pages;
  const hasMore = shown !== undefined && shown.cursor !== null;
  const loadingMore = older.isFetching;
  return {
    status: shown ? 'success' : topError ? 'error' : 'pending',
    items: shown?.items ?? NONE,
    error,
    count: shown?.count ?? 0,
    hasMore,
    loadingMore,
    loadMore: () => {
      if (hasMore && !loadingMore) load(readOlder);
    },
    refetch: () => {
      if (focusManager.isFocused()) void newest.refetch({ cancelRefetch: false });
    },
  };
}
