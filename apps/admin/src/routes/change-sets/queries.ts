// The queries of the change sets (`changeSets.*` of the staff API).
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { api, PAGE_SIZE } from '../../api';

export const CHANGE_SETS_KEY = ['change-sets'];
/** The change set that was just made, so that its page can say so. */
export const MADE_KEY = ['change-set-made'];

export const changeSetsQuery = () =>
  infiniteQueryOptions({
    queryKey: [...CHANGE_SETS_KEY, 'list'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.changeSets.list({ limit: PAGE_SIZE, ...(pageParam ? { cursor: pageParam } : {}) }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

export const changeSetQuery = (changeSetId: string) =>
  queryOptions({
    queryKey: [...CHANGE_SETS_KEY, 'get', changeSetId],
    queryFn: () => api.changeSets.get({ changeSetId }),
  });
