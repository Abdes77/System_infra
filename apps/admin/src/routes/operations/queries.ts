// The queries of `/operations` (`jobs.overview` and `jobs.failures` of the staff API). The overview
// refreshes every 10 seconds; the list of failures is read again after a Retry or a Discard.
import type { JobFailureState } from '@erp/api-contract-admin';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { api } from '../../api';

export const OVERVIEW_REFRESH_MS = 10_000;
export const FAILURES_PAGE = 25;

export const overviewQuery = () =>
  queryOptions({
    queryKey: ['operations', 'overview'],
    queryFn: () => api.jobs.overview(),
    refetchInterval: OVERVIEW_REFRESH_MS,
  });

/** The failed jobs of one state (every state when `state` is null), newest first, by cursor. */
export const failuresQuery = (state: JobFailureState | null) =>
  infiniteQueryOptions({
    queryKey: ['operations', 'failures', state],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.jobs.failures({
        ...(state ? { state } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
        limit: FAILURES_PAGE,
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
