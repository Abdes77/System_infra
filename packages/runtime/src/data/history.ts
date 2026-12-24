// The history of a record in the data layer: the infinite query of `records.history` behind
// `useRecordHistory` of `@erp/blocks`. Read only: a save of the record changes it on the server,
// and its key is under the record type's, so whatever re-reads the type re-reads it.
import type { HistoryEntry, HistoryState } from '@erp/blocks';
import { infiniteQueryOptions } from '@tanstack/react-query';
import { errorCodeOf, toDataError } from './errors.ts';
import { historyKey } from './keys.ts';
import type { RuntimeApi } from './RuntimeDataProvider.tsx';
import { readAfterRefusal } from './timeline.ts';

type HistoryRecords = Pick<RuntimeApi['records'], 'history'>;
type HistoryOutput = Awaited<ReturnType<NonNullable<HistoryRecords['history']>>>;

// The entry of the contract's `records.history` and the `HistoryEntry` of `@erp/blocks` are one
// type: `pnpm typecheck` fails on a drift, an optional member that only one of them has included
// (which being assignable both ways would let through).
type Same<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
/** `T` written out member by member, so that an interface and an inferred type compare alike. */
type Plain<T> = T extends object ? { [K in keyof T]: Plain<T[K]> } : T;
export const HISTORY_ENTRY_MATCHES_CONTRACT: Same<
  Plain<HistoryEntry>,
  Plain<HistoryOutput['entries'][number]>
> = true;

/** Entries of one page. */
export const HISTORY_PAGE = 25;

export const historyOptions = (
  records: HistoryRecords,
  tenantId: string,
  typeId: string,
  id: string,
) =>
  infiniteQueryOptions({
    queryKey: historyKey(tenantId, typeId, id),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, client, queryKey }): Promise<HistoryOutput> =>
      readAfterRefusal({ client, queryKey }, async () => {
        if (!records.history) throw new Error('records.history is not in the client');
        return records.history({
          typeId,
          id,
          limit: HISTORY_PAGE,
          ...(pageParam ? { cursor: pageParam } : {}),
        });
      }),
    getNextPageParam: (last) => last.nextCursor,
  });

/** What a null id gives: nothing is read, and the calls do nothing. */
const NOTHING: HistoryState = Object.freeze({
  entries: [],
  isLoading: false,
  error: null,
  hasMore: false,
  loadMore: () => {},
  refetch: () => {},
}) as HistoryState;

/** Answers that say the user may not read the record now, or that it is gone. */
const UNREADABLE = new Set(['NOT_FOUND', 'FORBIDDEN']);

/**
 * The state a block sees from the infinite query's result; `reading` is false for a null id. The
 * query keeps its pages when a later read is refused: once the record is not the user's to read,
 * the values in them are not shown either (`useRecord` gives no row then).
 */
export function historyState(
  q: {
    isPending: boolean;
    error: unknown;
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
    fetchNextPage(): Promise<unknown>;
    refetch(): Promise<unknown>;
  },
  entries: HistoryEntry[],
  reading: boolean,
): HistoryState {
  if (!reading) return NOTHING;
  const { isFetchingNextPage, fetchNextPage, refetch } = q;
  const unreadable = UNREADABLE.has(errorCodeOf(q.error) ?? '');
  const hasNextPage = q.hasNextPage && !unreadable;
  return {
    entries: unreadable ? [] : entries,
    isLoading: q.isPending,
    error: q.error ? toDataError(q.error) : null,
    hasMore: hasNextPage,
    loadMore: () => {
      if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
    },
    refetch: () => void refetch(),
  };
}
