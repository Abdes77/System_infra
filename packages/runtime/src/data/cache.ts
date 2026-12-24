// The in-memory cache. One QueryClient per provider, no persistence plug-in, no `localStorage`,
// no IndexedDB: the cache dies with the page. `clearRuntimeCache()` empties it when it could
// show the wrong user's data (sign-out, tenant switch, a new `permissionsVersion`).
import { type Query, QueryClient } from '@tanstack/react-query';
import { ME_KEY } from './keys.ts';

/** Refresh period of visible data and of `me.get`. */
export const POLL_MS = 30_000;
/** Period of `me.get` while the change feed runs (docs/design/part-06.md 4.1 "Browser"). */
export const FEED_ME_POLL_MS = 300_000;
/** How long after an own write the totals of its type are asked with `fresh: true`. */
export const FRESH_MS = 5_000;

type QueryDefaults = NonNullable<ReturnType<QueryClient['getDefaultOptions']>['queries']>;
type IntervalOption = QueryDefaults['refetchInterval'];
type FocusOption = QueryDefaults['refetchOnWindowFocus'];

/** Clients whose defaults ask `feedPolling` before polling or re-reading on focus. */
const gated = new WeakSet<QueryClient>();
/** Clients of a tenant whose change feed runs: no 30-second polling, no re-read on focus. */
const feedOn = new WeakSet<QueryClient>();

/** True while the change feed runs for `client` (`setFeedPolling`). */
export const feedPolling = (client: QueryClient): boolean => feedOn.has(client);

/**
 * Puts the polling switch into `client`'s defaults: its `refetchInterval` and
 * `refetchOnWindowFocus` stay what they were and become `false` while the feed runs. Queries
 * mounted from then on get the switch, so the provider calls it before anything is mounted.
 */
export function gateFeedPolling(client: QueryClient): void {
  if (gated.has(client)) return;
  gated.add(client);
  const defaults = client.getDefaultOptions();
  const queries: QueryDefaults = defaults.queries ?? {};
  const interval: IntervalOption = queries.refetchInterval;
  const focus: FocusOption = queries.refetchOnWindowFocus;
  client.setDefaultOptions({
    ...defaults,
    queries: {
      ...queries,
      refetchInterval: (query) => {
        if (feedOn.has(client)) return false;
        return typeof interval === 'function' ? interval(query) : interval;
      },
      refetchOnWindowFocus: (query) => {
        if (feedOn.has(client)) return false;
        return (typeof focus === 'function' ? focus(query) : focus) ?? true;
      },
    },
  });
}

/** Makes every mounted query take the switch now, not at its next answer. */
function retime(client: QueryClient): void {
  for (const query of client.getQueryCache().getAll()) {
    for (const observer of query.observers) observer.setOptions(observer.options);
  }
}

/**
 * Turns the 30-second polling and the re-reads on focus of `client` off (`on`) or back on, for
 * the queries mounted before as well; returns the way back to the state before the call.
 */
export function setFeedPolling(client: QueryClient, on: boolean): () => void {
  gateFeedPolling(client);
  const before = feedOn.has(client);
  const apply = (value: boolean): void => {
    if (feedOn.has(client) === value) return;
    if (value) feedOn.add(client);
    else feedOn.delete(client);
    retime(client);
  };
  apply(on);
  return () => apply(before);
}

export interface RuntimeQueryClientOptions {
  /** The tenant is known to have the change feed: no polling from the start. */
  feed?: boolean;
}

/**
 * A client for the runtime: polls every 30 seconds and refetches on focus, only while a query has
 * observers; neither while the change feed runs (`feed`, or `setFeedPolling` later).
 */
export function createRuntimeQueryClient(options: RuntimeQueryClientOptions = {}): QueryClient {
  const client = new QueryClient({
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
  gateFeedPolling(client);
  if (options.feed) feedOn.add(client);
  return client;
}

// ---------- the own-write window ----------

/** Per client: `tenant id` NUL `type id` → until when its totals are asked fresh. */
const freshUntil = new WeakMap<QueryClient, Map<string, number>>();
const freshKey = (tenantId: string, typeId: string): string => `${tenantId}\u0000${typeId}`;

/** Marks the type fresh for `FRESH_MS`: its totals are computed anew, not taken from memory. */
export function markFresh(client: QueryClient, tenantId: string, typeId: string): void {
  let marks = freshUntil.get(client);
  if (!marks) {
    marks = new Map();
    freshUntil.set(client, marks);
  }
  const now = Date.now();
  for (const [key, until] of marks) if (until <= now) marks.delete(key);
  marks.set(freshKey(tenantId, typeId), now + FRESH_MS);
}

/** True within `FRESH_MS` after an own write settled on the type. */
export function isFresh(client: QueryClient, tenantId: string, typeId: string): boolean {
  const until = freshUntil.get(client)?.get(freshKey(tenantId, typeId));
  return until !== undefined && Date.now() < until;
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

/** One entry per call of `onRuntimeCacheCleared`: a function given twice is held twice. */
const cleared = new Set<{ listener: () => void }>();

/**
 * Calls `listener` each time `clearRuntimeCache()` has run, for what is kept beside the query
 * clients (typed text) and must go with them; returns the way to take it back. Not called by
 * `clearClient`, which also runs on a new `permissionsVersion`: what was typed survives that.
 */
export function onRuntimeCacheCleared(listener: () => void): () => void {
  const entry = { listener };
  cleared.add(entry);
  return () => {
    cleared.delete(entry);
  };
}

/** Empties every runtime cache: call it on sign-out. */
export function clearRuntimeCache(): void {
  for (const client of live) clearClient(client, false);
  // Over a copy: a listener that takes itself back and registers anew is not called again now.
  for (const entry of [...cleared]) {
    if (!cleared.has(entry)) continue;
    try {
      entry.listener();
    } catch (error) {
      // One that fails must not keep the others from emptying what they hold.
      console.warn('a listener of the emptied runtime cache failed', error);
    }
  }
}
