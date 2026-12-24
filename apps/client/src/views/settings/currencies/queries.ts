// The reads of the currencies page, in the app's query client (where the page's `loadData` puts
// them). The money context is read here too: it names the base currencies without `money.entities`.
import type { QueryClient } from '@tanstack/react-query';
import { api } from '../../../api';
import { loadFresh } from '../../../page-data';

const ROOT = 'money-settings';
export const LIST_KEY = [ROOT, 'currencies'] as const;
export const CONTEXT_KEY = [ROOT, 'context'] as const;
export const TABLE_KEY = [ROOT, 'table'] as const;
export const RATES_KEY = [ROOT, 'rates'] as const;

export const listQuery = () => ({
  queryKey: LIST_KEY,
  queryFn: () => api.money.currencies.list(),
});
export const contextQuery = () => ({ queryKey: CONTEXT_KEY, queryFn: () => api.money.context() });
export const tableQuery = () => ({ queryKey: TABLE_KEY, queryFn: () => api.money.rates.table() });

/** The currencies a filter names; an empty string is any. */
export type RateFilter = { base: string; quote: string };
export const NO_FILTER: RateFilter = { base: '', quote: '' };

export const ratesQuery = ({ base, quote }: RateFilter) => ({
  queryKey: [...RATES_KEY, base, quote] as const,
  queryFn: ({ pageParam }: { pageParam: string | null }) =>
    api.money.rates.list({
      ...(base ? { base } : {}),
      ...(quote ? { quote } : {}),
      ...(pageParam ? { cursor: pageParam } : {}),
    }),
  initialPageParam: null as string | null,
  getNextPageParam: (last: { nextCursor: string | null }) => last.nextCursor,
});

export async function loadAll(client: QueryClient): Promise<void> {
  await Promise.all([
    loadFresh(LIST_KEY, () => client.prefetchQuery(listQuery())),
    loadFresh(CONTEXT_KEY, () => client.prefetchQuery(contextQuery())),
    loadFresh(TABLE_KEY, () => client.prefetchQuery(tableQuery())),
    loadFresh(ratesQuery(NO_FILTER).queryKey, () =>
      client.prefetchInfiniteQuery(ratesQuery(NO_FILTER)),
    ),
  ]);
}
