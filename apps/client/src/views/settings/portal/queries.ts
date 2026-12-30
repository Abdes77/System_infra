// The reads of the portal's settings page, in the app's query client (where the page's `loadData`
// puts them).
import type { PortalUserRow } from '@erp/api-contract';
import { infiniteQueryOptions } from '@tanstack/react-query';
import { api } from '../../../api';

export const PORTAL_KEY = ['portal-settings'] as const;
/** Every question of the list of people begins with it. */
export const PEOPLE_KEY = ['portal-people'] as const;
export const PEOPLE_PAGE = 50;

export type PortalRead = Awaited<ReturnType<typeof api.portalSettings.get>>;
export type { PortalUserRow };
export type PortalUserStatus = PortalUserRow['status'];

export const settingsQuery = () => ({
  queryKey: PORTAL_KEY,
  queryFn: () => api.portalSettings.get(),
  // Without a connection each read fails at once, and its part of the page says so. Held back, it
  // would keep the page from opening at all.
  networkMode: 'always' as const,
});

/** What the list is asked for: an empty member asks for everybody. */
export type Question = { search: string; status: PortalUserStatus | '' };
export const EVERYBODY: Question = { search: '', status: '' };

/** Each question is an entry of its own, so an answer never stands under another question. */
export const peopleQuery = ({ search, status }: Question) =>
  infiniteQueryOptions({
    queryKey: [...PEOPLE_KEY, { search, status }],
    queryFn: ({ pageParam }) =>
      api.portalUsers.list({
        limit: PEOPLE_PAGE,
        ...(pageParam ? { cursor: pageParam } : {}),
        ...(search ? { search } : {}),
        ...(status ? { status } : {}),
      }),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    staleTime: 0,
    networkMode: 'always',
  });
