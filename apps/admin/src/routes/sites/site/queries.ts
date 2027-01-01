// The queries of the page of one website, and the way to a new sign-in and back. Reading the website
// or a version leaves a row in the company's own log: neither is read again by itself.

import { queryOptions } from '@tanstack/react-query';
import type { useRouter } from '@tanstack/react-router';
import { api, meQuery, queryClient, signOut } from '../../../api';
import { knownStaffId } from '../../../staff-session';
import { SITES_KEY } from '../queries';

export interface SiteName {
  tenantId: string;
  siteId: string;
}

export const siteQuery = ({ tenantId, siteId }: SiteName) =>
  queryOptions({
    queryKey: [...SITES_KEY, 'one', tenantId, siteId],
    queryFn: () => api.staff.sites.get({ tenantId, siteId }),
    refetchOnReconnect: false,
  });

/** What is read is what the person looks at: it stays as it is until something is refused. */
export const lookQuery = ({ tenantId, siteId }: SiteName, versionId: string, opening: number) =>
  queryOptions({
    queryKey: [...SITES_KEY, 'look', tenantId, siteId, versionId, opening],
    queryFn: () => api.staff.sites.look({ tenantId, siteId, versionId }),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    refetchOnReconnect: false,
  });

/**
 * Signs out and, once the same person has signed in again in this page, goes back to `back`. The
 * sign-in lands on the list of customers; from there the way leads on. Somebody else stays there.
 */
export async function signInAgain(router: ReturnType<typeof useRouter>, back: string) {
  const mine = knownStaffId();
  const stop = router.subscribe('onResolved', ({ toLocation }) => {
    if (toLocation.pathname !== '/tenants') return;
    stop();
    void queryClient
      .fetchQuery(meQuery())
      .then((me) => {
        if (me.staffId === mine) router.history.replace(back);
      })
      .catch(() => {});
  });
  // A sign-out that did not arrive leaves the session: the sign-in page then leads straight back.
  await signOut().catch(() => {});
  await router.navigate({ to: '/login' });
}
