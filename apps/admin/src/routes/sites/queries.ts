// The queries of `/sites` (`sites.*` of the staff API), and what the server said when it refused
// something. Every key begins with `SITES_KEY`.
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { api, errorCode, issuesOf } from '../../api';
import { conflictReason } from '../../views/page-parts';
import type { SiteFilters } from './words';

export const SITES_KEY = ['sites'];

export const sitesQuery = ({ status, flagged, address, tenant }: SiteFilters) =>
  infiniteQueryOptions({
    queryKey: [...SITES_KEY, 'list', { status, flagged, address, tenant }],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.staff.sites.list({
        ...(status ? { status } : {}),
        ...(flagged ? { flagged: true } : {}),
        ...(address ? { address } : {}),
        ...(tenant ? { tenantId: tenant } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

/** Another staff member may turn the switch: it is read again this often. */
export const SWITCH_REFRESH_MS = 60_000;

export const switchQuery = () =>
  queryOptions({
    queryKey: [...SITES_KEY, 'switch'],
    queryFn: () => api.staff.sites.getSwitch(),
    refetchInterval: SWITCH_REFRESH_MS,
  });

/**
 * Why the server refused, and so that it changed nothing: a code, and the field it is about. Null
 * when it gave no such answer: then nobody knows here whether the change was made.
 */
export function refusalOf(error: unknown): { field: string | null; code: string } | null {
  const code = errorCode(error);
  if (code === 'CONFLICT') return { field: null, code: conflictReason(error) ?? 'unknown' };
  if (code === 'VALIDATION') {
    const [issue] = issuesOf(error);
    return issue ? { field: issue.path, code: issue.code } : { field: null, code: 'unknown' };
  }
  if (code === 'FORBIDDEN' || code === 'NOT_FOUND') {
    return { field: null, code: code.toLowerCase() };
  }
  return null;
}
