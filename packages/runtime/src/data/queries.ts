// The query options of the four reads, shared by the hooks of `RuntimeDataProvider` and by the
// prefetch of a page: both must use the same keys and functions, or a prefetched answer would
// not be the one a block finds in the cache.
import type { RecordsQuery, TotalsQuery } from '@erp/blocks';
import type { RecordRow } from '@erp/records/model';
import { infiniteQueryOptions, type QueryClient, queryOptions } from '@tanstack/react-query';
import { isFresh } from './cache.ts';
import { listKey, moneyContextKey, moneyRatesKey, recordKey, totalsKey } from './keys.ts';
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
export const totalsOptions = (
  api: RuntimeApi,
  tenantId: string,
  asked: TotalsQuery,
  features?: readonly string[],
) => {
  const query = withConvertRule(asked, features);
  return queryOptions({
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
        ...(query.convert ? { convert: query.convert } : {}),
        ...(context?.client && isFresh(context.client, tenantId, query.typeId)
          ? { fresh: true }
          : {}),
      }),
  });
};

/** The feature that lets a total be converted to one currency (design part 14, 4.4). */
export const CURRENCIES_FEATURE = 'money.currencies';

/**
 * The query that is sent: `convert` stays only for a tenant with the feature `money.currencies`;
 * `features` left out means the caller knows no features and `convert` is dropped as well.
 */
export function withConvertRule(query: TotalsQuery, features?: readonly string[]): TotalsQuery {
  if (!query.convert || features?.includes(CURRENCIES_FEATURE)) return query;
  const { convert: _dropped, ...rest } = query;
  return rest;
}

/** Fresh for five minutes; changes of `money.*` made in this browser invalidate it. */
export const MONEY_CONTEXT_STALE_MS = 5 * 60_000;
/** Fresh for one hour (reference rates change once a working day). */
export const MONEY_RATES_STALE_MS = 60 * 60_000;

export const moneyContextOptions = (api: RuntimeApi, tenantId: string) =>
  queryOptions({
    queryKey: moneyContextKey(tenantId),
    staleTime: MONEY_CONTEXT_STALE_MS,
    // The reads of money change rarely and by own writes; no polling.
    refetchInterval: false,
    queryFn: async () => {
      if (!api.money) throw new Error('The client has no money.context');
      return api.money.context();
    },
  });

export const moneyRatesOptions = (api: RuntimeApi, tenantId: string) =>
  queryOptions({
    queryKey: moneyRatesKey(tenantId),
    staleTime: MONEY_RATES_STALE_MS,
    refetchInterval: false,
    queryFn: async () => {
      if (!api.money?.rates) throw new Error('The client has no money.rates.table');
      return api.money.rates.table();
    },
  });
