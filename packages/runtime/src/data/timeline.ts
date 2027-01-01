// A record's timeline in the data layer (docs/design/part-07.md 4.5, step T07CS05): the infinite
// query of `comments.list`, and the writes `post`, `edit` and `remove` (`timeline/writes.ts`) with an
// optimistic change of the cached pages that is taken back when the server refuses. `post` carries one `commandId` per
// call and is repeated, with the same `commandId`, only when no HTTP answer came
// (docs/ARCHITECTURE.md 24.12). The cache key is not under `records`: the device copy never stores
// it.
import type { TimelineAccess, TimelineEntry, TimelinePerson, TimelineState } from '@erp/blocks';
import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { useEffect } from 'react';
import type { OwnCache } from './cache.ts';
import { errorCodeOf, toDataError } from './errors.ts';
import { timelineKey } from './keys.ts';
import { later } from './live/later.ts';
import { askFor } from './own.ts';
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

/** When and how often a write without an answer is repeated (the record writes' rule). */
export interface WriteRetry {
  shouldRetry(failureCount: number, error: unknown): boolean;
  delay(failureCount: number): number;
  /** Asked before each send and after its answer: false once somebody else is signed in. */
  maySend(): boolean;
}

/**
 * Repeats `call` by `retry`. Once somebody else is signed in it is given up, as `askFor` does
 * (`own.ts`): not sent, and neither its answer nor its refusal given to who called.
 */
export async function withRetry<T>(retry: WriteRetry, call: () => Promise<T>): Promise<T> {
  const ask = askFor({ mine: retry.maySend });
  for (let failures = 0; ; failures += 1) {
    try {
      return await ask(call);
    } catch (error) {
      if (!retry.maySend() || !retry.shouldRetry(failures, error)) throw error;
      await new Promise<void>((resolve) => setTimeout(resolve, retry.delay(failures)));
    }
  }
}

/** Sends `call` once, unless somebody else is signed in by now. */
export const sendOnce = <T>(retry: WriteRetry, call: () => Promise<T>): Promise<T> =>
  withRetry({ ...retry, shouldRetry: () => false }, call);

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

const writes = later(() => import('./timeline/writes.ts'));

/**
 * The runtime's `timeline` member over the comment procedures of `comments`. The writes are loaded
 * when a record's timeline is read, so they are there at the press; a write that finds them missing
 * waits for them.
 */
export function createTimelineAccess(input: TimelineAccessInput): TimelineAccess {
  const { useTimeline } = input;
  // Whose the writes are is asked right before each send (`retry.maySend`), after a load as well:
  // one that waited while somebody else signed in ends `UNAUTHENTICATED` and sends nothing.
  const { call } = writes(
    (module) => module.createTimelineWrites(input),
    () => true,
  );
  return {
    useTimeline(typeId, recordId, options) {
      const reads = recordId !== null;
      useEffect(() => {
        // A failure is told by the write that needs the code, which also asks for it again.
        if (reads) void writes.load().catch(() => {});
      }, [reads]);
      return useTimeline(typeId, recordId, options);
    },
    post: call('post'),
    edit: call('edit'),
    remove: call('remove'),
  };
}
