// The loaded pages of an inbox list (TUI17, spec QU17.3): the list of leads and a lead's messages.
// Three cache entries under one key: `newest`, the page that is polled; `pages`, every row loaded,
// into which each newest page is merged by id; `older`, the loader of further pages. All are in the
// query cache, so new rights drop them.
import type { RecordRow } from '@erp/records/model';
import {
  focusManager,
  type QueryClient,
  type QueryKey,
  skipToken,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { AHEAD } from '../ahead.ts';
import { asked, type Refusal } from '../live/attempts.ts';
import { orForget, QUIET, useFeedChange, useNewestPage } from '../live/newest-page.ts';

/** How many pages one opening or one press reads while they hold no row. */
const EMPTY_PAGES_MAX = 3;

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

/** Whether `item` stands below `other` in that order. */
const isBelow = <T extends Item>(item: T, other: T, { at, ties }: Order<T>): boolean => {
  if (at(item) !== at(other)) return at(item) < at(other);
  return ties === 'asc' ? item.row.id > other.row.id : item.row.id < other.row.id;
};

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
  order: Order<T>,
): Pages<T> {
  const { at } = order;
  if (!old || page.nextCursor === null) return start(page);
  const last = page.items.at(-1);
  // The members' rights left nothing of the page: it says nothing about the rows below it.
  if (!last) return old;
  const fresh = new Map(page.items.map((i) => [i.row.id, at(i)]));
  if (!old.items.some((i) => fresh.get(i.row.id) === at(i))) return start(page);
  const kept = old.items.filter((i) => !fresh.has(i.row.id) && isBelow(i, last, order));
  // With nothing below it the page's own cursor holds, whatever became of the old one.
  if (kept.length === 0) return { ...old, items: page.items, cursor: page.nextCursor };
  return { ...old, items: [...page.items, ...kept] };
}

/** `items` with `item` in its place; one below all of them is left to the page it belongs to. */
export function withItem<T extends Item>(items: T[], item: T, order: Order<T>): T[] {
  const others = items.filter((i) => i.row.id !== item.row.id);
  const next = others.findIndex((i) => isBelow(i, item, order));
  if (next === -1) return others.length === 0 ? [item] : others;
  return [...others.slice(0, next), item, ...others.slice(next)];
}

/** Ends the read of the newest page that is under way: it may know nothing of the member's write. */
async function dropRead(client: QueryClient, key: QueryKey): Promise<boolean> {
  const queryKey = [...key, 'newest'];
  if (client.isFetching({ queryKey }) === 0) return false;
  await client.cancelQueries({ queryKey });
  return true;
}

/**
 * Changes the loaded rows of a list after a write, on screen at once; `change` gives back the same
 * array when nothing changes. A read under way is made anew.
 */
export async function changePages<T extends Item>(
  client: QueryClient,
  key: QueryKey,
  change: (items: T[]) => T[],
): Promise<void> {
  const again = await dropRead(client, key);
  for (const queryKey of [
    [...key, 'pages'],
    [...key, 'newest'],
  ]) {
    const data = client.getQueryData<Page<T>>(queryKey);
    const items = data && change(data.items);
    if (!data || items === data.items) continue;
    // As old as it was: the list read last still decides what is unread.
    const updatedAt = client.getQueryState(queryKey)?.dataUpdatedAt;
    client.setQueryData(queryKey, { ...data, items }, { updatedAt });
  }
  if (again) void client.refetchQueries({ queryKey: [...key, 'newest'], type: 'active' });
}

/** Puts a newest page that was read beside the polling into the loaded rows, if there are any. */
export async function takeNewest<T extends Item>(
  client: QueryClient,
  key: QueryKey,
  page: Page<T>,
  order: Order<T>,
): Promise<void> {
  const again = await dropRead(client, key);
  const before = client.getQueryData<Pages<T>>([...key, 'pages']);
  if (before) {
    client.setQueryData<Pages<T>>([...key, 'pages'], mergeNewest(before, page, order));
    client.setQueryData<Page<T>>([...key, 'newest'], page);
  } else if (again) {
    void client.refetchQueries({ queryKey: [...key, 'newest'], type: 'active' });
  }
}

interface ReadInput<T extends Item> extends Order<T> {
  key: QueryKey;
  read(cursor: string | undefined): Promise<Page<T>>;
  /** Called after a newest page was merged into rows loaded before. */
  onNewest?(page: Page<T>, before: Pages<T>): void;
}
interface PagesInput<T extends Item> extends ReadInput<T> {
  tenantId: string;
  typeIds: readonly (string | undefined)[];
  /** Whether an item is still on its way. */
  underWay?(item: T): boolean;
}

interface PagesState<T> {
  status: 'pending' | 'success' | 'error';
  items: T[];
  error: Refusal | null;
  /** Pages read for `items`; 0 before the first. */
  count: number;
  hasMore: boolean;
  loadingMore: boolean;
  loadMore(): void;
  /** Reads the newest page again, and what failed of the older ones. */
  refetch(): void;
}

const NONE: never[] = [];

/** The failures of reading every page again, with how many rows were asked for. */
const failedAgain = new WeakMap<object, number>();

/** For an entry that is only filled from outside: nothing here fetches it. */
const FILLED = { queryFn: skipToken, enabled: false, ...QUIET } as const;

/** The entries of one list. */
const entriesOf = (key: QueryKey) => ({
  newestKey: [...key, 'newest'],
  pagesKey: [...key, 'pages'],
  olderKey: [...key, 'older'],
});

/**
 * Reads the newest page and puts it into the loaded rows: with none loaded, further ones too while
 * the pages hold no row.
 */
async function readNewest<T extends Item>(
  client: QueryClient,
  { key, read, onNewest, ...order }: ReadInput<T>,
  signal: AbortSignal,
): Promise<Page<T>> {
  const { newestKey, pagesKey } = entriesOf(key);
  const loaded = (): Pages<T> | undefined => client.getQueryData<Pages<T>>(pagesKey);
  return orForget(client, [newestKey, pagesKey], signal, async () => {
    let page = await asked(() => read(undefined));
    for (let n = 1; n < EMPTY_PAGES_MAX && !signal.aborted; n += 1) {
      const cursor = page.nextCursor;
      if (loaded() || page.items.length > 0 || cursor === null) break;
      page = await asked(() => read(cursor));
    }
    // An aborted read may be of the rights before: nothing of it is kept.
    if (!signal.aborted) {
      const before = loaded();
      client.setQueryData<Pages<T>>(pagesKey, mergeNewest(before, page, order));
      if (before) onNewest?.(page, before);
    }
    return page;
  });
}

/**
 * Reads the newest page of a list ahead of its first drawing, unless an answer is younger than
 * `staleTime`. Never rejects. It ends at once when rows are loaded: those are drawn meanwhile.
 */
export async function readPagesAhead<T extends Item>(
  client: QueryClient,
  input: ReadInput<T>,
  staleTime: number,
): Promise<void> {
  const { newestKey, pagesKey } = entriesOf(input.key);
  const read = client.prefetchQuery({
    queryKey: newestKey,
    queryFn: ({ signal }) => readNewest(client, input, signal),
    staleTime,
    ...AHEAD,
  });
  if (client.getQueryData(pagesKey) === undefined) await read;
}

/** The rows of one list: the newest page polled, the others read once. */
export function usePages<T extends Item>(input: PagesInput<T>): PagesState<T> {
  const { tenantId, key, typeIds, underWay } = input;
  const client = useQueryClient();
  const { newestKey, pagesKey, olderKey } = entriesOf(key);
  const loaded = (): Pages<T> | undefined => client.getQueryData<Pages<T>>(pagesKey);
  const put = (pages: Pages<T>): void => void client.setQueryData<Pages<T>>(pagesKey, pages);
  const read = (cursor?: string): Promise<Page<T>> => asked(() => input.read(cursor));
  const checked = <R>(signal: AbortSignal, run: () => Promise<R>): Promise<R> =>
    orForget(client, [newestKey, pagesKey], signal, run);

  const newest = useNewestPage<Page<T>>({
    tenantId,
    queryKey: newestKey,
    typeIds,
    underWay: (page) =>
      underWay ? page.items.flatMap((i) => (underWay(i) ? [i.row.id] : [])) : NONE,
    read: (signal) => readNewest(client, input, signal),
  });
  // Read here, so that the component is drawn again when new rights drop the page: its rows leave
  // the cache with it, and an entry nobody fetches tells nobody.
  const { data: top, error: topError } = newest;
  const pages = useQuery<Pages<T>>({ queryKey: pagesKey, ...FILLED }).data;
  const older = useQuery<null>({ queryKey: olderKey, ...FILLED });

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
  const again =
    (rows: number) =>
    async (signal: AbortSignal): Promise<void> => {
      try {
        await readAgain(signal, rows);
      } catch (error) {
        failedAgain.set(error as Refusal, rows);
        throw error;
      }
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
        return again((loaded()?.items.length ?? 0) + 1)(signal);
      }
    }
  };
  /** One of the two at a time; its state is that of the entry `older`. */
  const load = (run: (signal: AbortSignal) => Promise<void>): void => {
    client
      .fetchQuery({
        queryKey: olderKey,
        queryFn: async ({ signal }) => {
          await checked(signal, () => run(signal));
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
      if (rows <= (top?.items.length ?? 0)) return;
      // An older page on its way belongs to the rows of before: it is asked for with the others.
      const more = client.isFetching({ queryKey: olderKey });
      void client.cancelQueries({ queryKey: olderKey }).then(() => load(again(rows + more)));
    },
  );

  const error = (topError ?? older.error) as Refusal | null;
  const hasMore = pages !== undefined && pages.cursor !== null;
  const loadingMore = older.isFetching;
  return {
    status: pages ? 'success' : error ? 'error' : 'pending',
    items: pages?.items ?? NONE,
    error,
    count: pages?.count ?? 0,
    hasMore,
    loadingMore,
    loadMore: () => {
      if (hasMore && !loadingMore) load(readOlder);
    },
    refetch: () => {
      if (!focusManager.isFocused()) return;
      void newest.refetch({ cancelRefetch: false });
      if (!older.error || loadingMore) return;
      // The newest page does not end this error, and `loadMore` only that of a further page.
      const rows = failedAgain.get(older.error);
      if (rows === undefined && hasMore) load(readOlder);
      else load(again(Math.max(rows ?? 0, pages?.items.length ?? 0)));
    },
  };
}
