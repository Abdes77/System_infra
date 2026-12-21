// The query options of the four reads, shared by the hooks of `RuntimeDataProvider` and by the
// prefetch of a page: both must use the same keys and functions, or a prefetched answer would
// not be the one a block finds in the cache.
import type { RecordsQuery, TotalsQuery } from '@erp/blocks';
import type { RecordRow } from '@erp/records/model';
import { infiniteQueryOptions, type QueryClient, queryOptions } from '@tanstack/react-query';
import { isFresh } from './cache.ts';
import { listKey, recordKey, totalsKey } from './keys.ts';
import type { ListPage } from './optimistic.ts';
import type { RuntimeApi } from './RuntimeDataProvider.tsx';

export const listOptions = (api: RuntimeApi, tenantId: string, query: RecordsQuery) =>
  infiniteQueryOptions({
    queryKey: listKey(tenantId, query),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }): Promise<ListPage> =>
      api.records.list({
        typeId: query.typeId,
        ...(query.filter ? { filter: query.filter } : {}),
        ...(query.sort ? { sort: query.sort } : {}),
        ...(query.limit !== undefined ? { limit: query.limit } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      }) as Promise<ListPage>,
    getNextPageParam: (last: ListPage) => last.nextCursor ?? undefined,
  });

export const recordOptions = (api: RuntimeApi, tenantId: string, typeId: string, id: string) =>
  queryOptions({
    queryKey: recordKey(tenantId, typeId, id),
    queryFn: async (): Promise<RecordRow | null> =>
      (await api.records.get({ typeId, id })) as RecordRow | null,
  });

/**
 * Within 5 seconds after an own write settled on the type (`markFresh`) the total is asked with
 * `fresh: true`, so the server computes it anew instead of answering from its memory; the key
 * stays the same.
 */
export const totalsOptions = (api: RuntimeApi, tenantId: string, query: TotalsQuery) =>
  queryOptions({
    queryKey: totalsKey(tenantId, query),
    // A caller outside React Query (a test, a prefetch helper) may call this without the
    // context; with no client there is no own-write window, so the server's memory may answer.
    queryFn: (context?: { client?: QueryClient }) =>
      api.records.totals({
        typeId: query.typeId,
        ...(query.filter ? { filter: query.filter } : {}),
        ...(query.groupBy ? { groupBy: query.groupBy } : {}),
        ...(query.thenBy ? { thenBy: query.thenBy } : {}),
        measures: query.measures,
        ...(context?.client && isFresh(context.client, tenantId, query.typeId)
          ? { fresh: true }
          : {}),
      }),
  });
