// What the route loaders of the pages share (QNAV2.1; the pattern of TNAV2S01 and TNAV2S02).
import type { QueryKey } from '@tanstack/react-query';
import { errorCode, meQuery, queryClient } from './api';

/**
 * The `me` the sign-in check has put in the cache, or none (the app host never fetches it, so a
 * loader that reads it loads nothing there). A loader never fetches `me` itself.
 */
export const cachedMe = () => queryClient.getQueryData(meQuery().queryKey);

/**
 * Runs `prefetch` (a `prefetchQuery` or `prefetchInfiniteQuery`, which never throw), so a fresh
 * answer, or its error, is in the cache before the page shows. An error stays there for the page
 * to draw (its query says `retryOnMount: false`), except `UNAUTHENTICATED`: that query is
 * removed, so the page asks again once the app listens for it and goes to the sign-in page.
 */
export async function loadFresh(queryKey: QueryKey, prefetch: () => Promise<void>): Promise<void> {
  await prefetch();
  if (errorCode(queryClient.getQueryState(queryKey)?.error) === 'UNAUTHENTICATED') {
    queryClient.removeQueries({ queryKey, exact: true });
  }
}
