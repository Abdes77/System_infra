// The queries of `/text-tests`: the tests of the kind `text` (`experiments.list`, page by page) and
// the groups of mail texts with their words in use (`experiments.texts.groups`, asked anew whenever
// the form opens). Without `experiments.read` nothing is asked.
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { api, errorCode, meQuery, queryClient } from '../../api';

export const textTestsQuery = () =>
  infiniteQueryOptions({
    queryKey: ['experiments', 'list', 'text'],
    queryFn: ({ pageParam }) =>
      api.experiments.list(pageParam ? { kind: 'text', cursor: pageParam } : { kind: 'text' }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });

export const textGroupsQuery = () =>
  queryOptions({
    queryKey: ['experiments', 'texts', 'groups'],
    queryFn: () => api.experiments.texts.groups(),
    gcTime: 0,
  });

/**
 * The route loader: the first page is there before the page shows. An error stays in the cache,
 * where the page draws it; after `UNAUTHENTICATED` the query is removed, as `loadFresh` of the
 * router does it.
 */
export async function loadTextTests(): Promise<void> {
  const me = await queryClient.ensureQueryData(meQuery()).catch(() => null);
  if (!me?.permissions.includes('experiments.read')) return;
  const options = textTestsQuery();
  try {
    await queryClient.fetchInfiniteQuery(options);
  } catch (error) {
    if (errorCode(error) === 'UNAUTHENTICATED') {
      queryClient.removeQueries({ queryKey: options.queryKey, exact: true });
    }
  }
}
