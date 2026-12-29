// A record's timeline in the data layer (docs/design/part-07.md 4.5, step T07CS05): the infinite
// query of `comments.list`, and the writes `post`, `edit` and `remove` with an optimistic change of
// the cached pages that is taken back when the server refuses. `post` carries one `commandId` per
// call and is repeated, with the same `commandId`, only when no HTTP answer came
// (docs/ARCHITECTURE.md 24.12). The cache key is not under `records`: the device copy never stores
// it.
import type {
  TimelineAccess,
  TimelineEntry,
  TimelinePerson,
  TimelinePost,
  TimelineState,
} from '@erp/blocks';
import { newId } from '@erp/db/id';
import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import type { OwnCache } from './cache.ts';
import { errorCodeOf, RuntimeDataError, toDataError } from './errors.ts';
import { timelineKey, timelinePrefix, timelineRecordKey } from './keys.ts';
import type { RuntimeApi } from './RuntimeDataProvider.tsx';

/** The comment procedures the timeline calls. */
export type CommentsApi = NonNullable<RuntimeApi['comments']>;
type ListOutput = Awaited<ReturnType<CommentsApi['list']>>;

// The entry of the contract's `comments.list` and the `TimelineEntry` of `@erp/blocks` without
// its `pending` member are the same type both ways: `pnpm typecheck` fails on a drift.
type ContractEntry = ListOutput['entries'][number];
type WithoutPending<T> = T extends unknown ? Omit<T, 'pending'> : never;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export const TIMELINE_ENTRY_MATCHES_CONTRACT: Same<
  WithoutPending<TimelineEntry>,
  ContractEntry
> = true;

/** One cached page: the entries in the server's order, and the cursor of the next page. */
export interface TimelinePage {
  entries: TimelineEntry[];
  nextCursor: string | null;
}
export type TimelineData = InfiniteData<TimelinePage, string | undefined>;

/** Entries of a page when the block names none, and the bounds of its `pageSize`. */
export const TIMELINE_PAGE_DEFAULT = 25;
export const TIMELINE_PAGE_MIN = 5;
export const TIMELINE_PAGE_MAX = 50;

/** The page size a call asks for: `limit` rounded and held within 5 to 50, default 25. */
export function timelineLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return TIMELINE_PAGE_DEFAULT;
  return Math.min(TIMELINE_PAGE_MAX, Math.max(TIMELINE_PAGE_MIN, Math.round(limit)));
}

/** Answers that say the user may not read the record now, or that it is gone (as `history.ts`). */
const UNREADABLE = new Set(['NOT_FOUND', 'FORBIDDEN']);
const isRefusal = (error: unknown) => UNREADABLE.has(errorCodeOf(error) ?? '');

/**
 * Reads a page of the comments or the history. The pages leave the cache with a refusal
 * (`followRefusals`), and the refusal stands until a read succeeds: a read that fails otherwise
 * afterwards (the server is away for a moment) does not say that the user may read the record
 * again, so it fails with the refusal, and the block goes on saying that.
 */
export async function readAfterRefusal<T>(
  { client, queryKey }: { client: QueryClient; queryKey: QueryKey },
  read: () => Promise<T>,
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    const before = client.getQueryState(queryKey)?.error;
    throw isRefusal(before) && !isRefusal(error) ? before : error;
  }
}

export const timelineOptions = (
  comments: CommentsApi,
  tenantId: string,
  typeId: string,
  recordId: string | null,
  limit: number,
) =>
  infiniteQueryOptions({
    queryKey: timelineKey(tenantId, typeId, recordId, limit),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, client, queryKey }): Promise<TimelinePage> => {
      const page = await readAfterRefusal({ client, queryKey }, () =>
        comments.list({
          typeId,
          recordId: recordId ?? '',
          limit,
          ...(pageParam ? { cursor: pageParam } : {}),
        }),
      );
      return { entries: page.entries, nextCursor: page.nextCursor };
    },
    getNextPageParam: (last: TimelinePage) => last.nextCursor ?? undefined,
  });

/**
 * The state a block sees from the infinite query's result. A refusal takes the pages out of the
 * cache (`followRefusals`): once the record is not the user's to read, its comments are not shown
 * here either. After any other failure they stay.
 */
export function timelineState(
  q: {
    status: 'pending' | 'success' | 'error';
    data: TimelineData | undefined;
    error: unknown;
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
    fetchNextPage(): void;
    refetch(): Promise<unknown>;
  },
  entries: TimelineEntry[],
  reading: boolean,
): TimelineState {
  const { isFetchingNextPage, fetchNextPage, refetch } = q;
  const unreadable = reading && isRefusal(q.error);
  const hasNextPage = q.hasNextPage && !unreadable;
  return {
    status: reading ? q.status : 'success',
    entries: unreadable ? [] : entries,
    error: reading && q.error ? toDataError(q.error) : null,
    hasMore: reading && hasNextPage,
    loadMore: () => {
      if (reading && hasNextPage && !isFetchingNextPage) fetchNextPage();
    },
    refetch: () => {
      if (reading) void refetch();
    },
  };
}

/** A refused write as a block sees it; a `VALIDATION` refusal names its first issue's code. */
export function toTimelineError(error: unknown): RuntimeDataError {
  const failure = toDataError(error);
  if (failure.code !== 'VALIDATION' || failure.reason) return failure;
  const issues = (error as { data?: { issues?: unknown } } | null)?.data?.issues;
  const first = Array.isArray(issues) ? (issues[0] as { code?: unknown } | undefined) : undefined;
  const reason = typeof first?.code === 'string' ? first.code : undefined;
  if (!reason) return failure;
  return new RuntimeDataError(failure.code, failure.message, failure.current, {
    ...(failure.fields ? { fields: failure.fields } : {}),
    reason,
  });
}

/** When and how often a write without an answer is repeated (the record writes' rule). */
export interface WriteRetry {
  shouldRetry(failureCount: number, error: unknown): boolean;
  delay(failureCount: number): number;
  /** Asked right before each send: false once somebody else is signed in. */
  maySend(): boolean;
}

/** Repeats `call` by `retry`; one that may not be sent any more ends in its last error. */
export async function withRetry<T>(retry: WriteRetry, call: () => Promise<T>): Promise<T> {
  let last: unknown = new RuntimeDataError('UNAUTHENTICATED', 'Somebody else is signed in');
  for (let failures = 0; ; failures += 1) {
    if (!retry.maySend()) throw last;
    try {
      return await call();
    } catch (error) {
      if (!retry.shouldRetry(failures, error)) throw error;
      last = error;
      await new Promise<void>((resolve) => setTimeout(resolve, retry.delay(failures)));
    }
  }
}

/** Sends `call` once, unless somebody else is signed in by now. */
export const sendOnce = <T>(retry: WriteRetry, call: () => Promise<T>): Promise<T> =>
  withRetry({ ...retry, shouldRetry: () => false }, call);

type Saved = [QueryKey, TimelineData | undefined][];

/** The cached timelines under `prefix` that hold an entry `id`, as they are now. */
function holding(client: OwnCache, prefix: QueryKey, id: string): Saved {
  return client
    .getQueriesData<TimelineData>({ queryKey: prefix })
    .filter(([, data]) => data?.pages.some((p) => p.entries.some((e) => e.id === id)));
}

/** Puts what was saved back, but nothing that left the cache meanwhile (a refusal, a new role). */
function restore(client: OwnCache, saved: Saved): void {
  for (const [key, data] of saved) {
    if (client.getQueryData(key) !== undefined) client.setQueryData(key, data);
  }
}

/** Changes every cached page under `prefix` (or only the timelines `keys`). */
function mapPages(
  client: OwnCache,
  prefix: QueryKey,
  fn: (entries: TimelineEntry[], index: number, all: TimelineEntry[]) => TimelineEntry[],
  keys?: readonly QueryKey[],
): void {
  const change = (data: TimelineData | undefined): TimelineData | undefined => {
    if (!data) return data;
    const all = data.pages.flatMap((p) => p.entries);
    return { ...data, pages: data.pages.map((p, i) => ({ ...p, entries: fn(p.entries, i, all) })) };
  };
  if (keys) for (const key of keys) client.setQueryData<TimelineData>(key, change);
  else client.setQueriesData<TimelineData>({ queryKey: prefix }, change);
}

const replaceEntry = (client: OwnCache, prefix: QueryKey, id: string, entry: TimelineEntry): void =>
  mapPages(client, prefix, (entries) => entries.map((e) => (e.id === id ? entry : e)));

/** Invalidates the timelines `saved` names, or every timeline under `prefix` when none. */
function settle(client: OwnCache, prefix: QueryKey, saved: Saved): void {
  if (saved.length === 0) {
    void client.invalidateQueries({ queryKey: prefix });
    return;
  }
  for (const [key] of saved) void client.invalidateQueries({ queryKey: key, exact: true });
}

export interface TimelineAccessInput {
  comments: CommentsApi;
  /** The cache of the user the writes are of. */
  client: OwnCache;
  tenantId: string;
  /** The signed-in member: the author of a pending comment. */
  me: TimelinePerson;
  retry: WriteRetry;
  useTimeline: TimelineAccess['useTimeline'];
}

/** The runtime's `timeline` member over the comment procedures of `comments`. */
export function createTimelineAccess({
  comments,
  client,
  tenantId,
  me,
  retry,
  useTimeline,
}: TimelineAccessInput): TimelineAccess {
  return {
    useTimeline,

    post: async (input: TimelinePost) => {
      const prefix = timelineRecordKey(tenantId, input.typeId, input.recordId);
      await client.cancelQueries({ queryKey: prefix });
      const tempId = newId();
      const commandId = newId();
      const pending: TimelineEntry = {
        k: 'comment',
        id: tempId,
        at: new Date().toISOString(),
        author: { id: me.id, name: me.name },
        body: input.body,
        mentions: [],
        parentId: input.parentId ?? null,
        editedAt: null,
        deleted: false,
        mine: true,
        pending: true,
      };
      mapPages(client, prefix, (entries, index) => (index === 0 ? [pending, ...entries] : entries));
      try {
        const { entry } = await withRetry(retry, () =>
          comments.create({
            typeId: input.typeId,
            recordId: input.recordId,
            body: input.body,
            ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
            commandId,
          }),
        );
        replaceEntry(client, prefix, tempId, entry);
        return entry;
      } catch (error) {
        mapPages(client, prefix, (entries) => entries.filter((e) => e.id !== tempId));
        throw toTimelineError(error);
      } finally {
        void client.invalidateQueries({ queryKey: prefix });
      }
    },

    edit: async (id: string, body: string) => {
      const prefix = timelinePrefix(tenantId);
      const saved = holding(client, prefix, id);
      await Promise.all(saved.map(([key]) => client.cancelQueries({ queryKey: key, exact: true })));
      const before = holding(client, prefix, id);
      const editedAt = new Date().toISOString();
      mapPages(
        client,
        prefix,
        (entries) =>
          entries.map((e) =>
            e.id === id && e.k === 'comment' ? { ...e, body, editedAt, pending: true } : e,
          ),
        before.map(([key]) => key),
      );
      try {
        const { entry } = await sendOnce(retry, () => comments.edit({ id, body }));
        replaceEntry(client, prefix, id, entry);
        return entry;
      } catch (error) {
        restore(client, before);
        throw toTimelineError(error);
      } finally {
        settle(client, prefix, before);
      }
    },

    remove: async (id: string) => {
      const prefix = timelinePrefix(tenantId);
      const saved = holding(client, prefix, id);
      await Promise.all(saved.map(([key]) => client.cancelQueries({ queryKey: key, exact: true })));
      const before = holding(client, prefix, id);
      // A comment with a reply keeps its place, without body or mentions, as the server shows it.
      mapPages(
        client,
        prefix,
        (entries, _index, all) => {
          const replied = all.some((e) => e.k === 'comment' && e.parentId === id);
          if (!replied) return entries.filter((e) => e.id !== id);
          return entries.map((e) =>
            e.id === id && e.k === 'comment'
              ? { ...e, body: '', mentions: [], deleted: true, pending: true }
              : e,
          );
        },
        before.map(([key]) => key),
      );
      try {
        await sendOnce(retry, () => comments.remove({ id }));
      } catch (error) {
        restore(client, before);
        throw toTimelineError(error);
      } finally {
        settle(client, prefix, before);
      }
    },
  };
}
