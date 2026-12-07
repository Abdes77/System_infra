// The in-memory cache. One QueryClient per provider, no persistence plug-in, no `localStorage`,
// no IndexedDB: the cache dies with the page. `clearRuntimeCache()` empties it when it could
// show the wrong user's data (sign-out, tenant switch, a new `permissionsVersion`).
import { type Query, QueryClient } from '@tanstack/react-query';
import { ME_KEY } from './keys.ts';

/** Refresh period of visible data and of `me.get`. */
export const POLL_MS = 30_000;

/** A client for the runtime: polls and refetches on focus, only while a query has observers. */
export function createRuntimeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        refetchInterval: POLL_MS,
        refetchOnWindowFocus: true,
        refetchIntervalInBackground: false,
        staleTime: 0,
        retry: false,
      },
      mutations: { retry: false },
    },
  });
}

const live = new Set<QueryClient>();

/** Registers a client so `clearRuntimeCache()` reaches it; returns the way to unregister. */
export function registerRuntimeClient(client: QueryClient): () => void {
  live.add(client);
  return () => {
    live.delete(client);
  };
}

const isMe = (q: Query): boolean => q.queryKey[0] === ME_KEY[0];

/**
 * Empties the record data of one client: unobserved queries are removed, observed ones are reset
 * (their data is dropped and they fetch again at once, so a block shows "loading" and then the
 * new user's rows). `keepMe` leaves the `me` query alone, for a clear that `me` itself caused.
 */
export function clearClient(client: QueryClient, keepMe: boolean): void {
  const predicate = (q: Query): boolean => !(keepMe && isMe(q));
  client.removeQueries({ type: 'inactive', predicate });
  void client.resetQueries({ type: 'active', predicate });
}

/** Empties every runtime cache: call it on sign-out. */
export function clearRuntimeCache(): void {
  for (const client of live) clearClient(client, false);
}
