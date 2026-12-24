// The in-memory cache. One QueryClient per provider, no persistence plug-in, no `localStorage`,
// no IndexedDB: the cache dies with the page. `clearRuntimeCache()` empties it when it could
// show the wrong user's data (sign-out, tenant switch, a new `permissionsVersion`).
// A client with offline use (docs/design/part-21.md 2.13, 2.14; `serveOffline`) also knows which of
// its queries hold what this device answered, so that nothing of it is shown once the offline
// window has closed and the device copy never stores it as an answer of the server.
import {
  hashKey,
  onlineManager,
  type Query,
  QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import type { Connection } from '../offline/connection.ts';
import type { OfflineRuntime } from '../offline-app/runtime.ts';
import { errorCodeOf } from './errors.ts';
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
 * A total whose last answer came from stored totals (it has `computedAt`). The feed announces a
 * save before the upkeep added it to the stored totals, and announces nothing when the upkeep did:
 * the re-read may answer the old number, and no later signal would correct it.
 */
const fromStoredTotals = (query: Query): boolean =>
  query.queryKey[0] === 'records' &&
  query.queryKey[3] === 'totals' &&
  (query.state.data as { computedAt?: string } | undefined)?.computedAt !== undefined;

/**
 * Puts the polling switch into `client`'s defaults: its `refetchInterval` and
 * `refetchOnWindowFocus` stay what they were and become `false` while the feed runs, except that
 * a total from stored totals is then asked every `POLL_MS`, until an answer is not from them.
 * Queries mounted from then on get the switch, so the provider calls it before anything is mounted.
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
        if (feedOn.has(client)) return fromStoredTotals(query) ? POLL_MS : false;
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

// ---------- offline use ----------

/** The clients with offline use, and the defaults they had before it. */
const served = new WeakMap<
  QueryClient,
  { offline: OfflineRuntime; before: ReturnType<QueryClient['getDefaultOptions']>; stop(): void }
>();

/** Offline runtimes taken away from their client: a read begun before that asks them no more. */
const ended = new WeakSet<OfflineRuntime>();

/** True when offline use through `offline` ended (`serveOffline` without it). */
export const hasEnded = (offline: OfflineRuntime): boolean => ended.has(offline);

/** The offline runtime `client` reads through, if any (`serveOffline`). */
export const offlineOf = (client: QueryClient): OfflineRuntime | undefined =>
  served.get(client)?.offline;

/** The poll period `interval`, or no polling while `client` has offline use and no connection. */
export const pollEvery = (client: QueryClient, interval: number): number | false =>
  offlineOf(client)?.connection.state() === 'offline' ? false : interval;

/**
 * Gives `client` offline use (design 2.14), or takes it away (`undefined`): its queries run
 * whatever the browser says of the network, so that their query functions can answer from this
 * device; they do not poll while the connection is `offline`, and they are read again when it
 * returns. Safe to call on every render. Call `gateFeedPolling` before it.
 */
export function serveOffline(client: QueryClient, offline: OfflineRuntime | undefined): void {
  const held = served.get(client);
  if (offline) ended.delete(offline);
  if (held && offline) {
    held.offline = offline;
    return;
  }
  if (held) {
    held.stop();
    ended.add(held.offline);
    served.delete(client);
    client.setDefaultOptions(held.before);
    emptyWithoutOffline(client);
  }
  if (!offline) return;
  const before = client.getDefaultOptions();
  const interval: IntervalOption = before.queries?.refetchInterval;
  client.setDefaultOptions({
    ...before,
    queries: {
      ...before.queries,
      networkMode: 'always',
      // TanStack Query turns this off by itself for `networkMode: 'always'`.
      refetchOnReconnect: before.queries?.refetchOnReconnect ?? true,
      refetchInterval: (query) => {
        if (offlineOf(client)?.connection.state() === 'offline') return false;
        return typeof interval === 'function' ? interval(query) : interval;
      },
    },
  });
  const stop = client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    if (!event.action.manual) answeredByServer(event.query);
  });
  served.set(client, { offline, before, stop });
}

/** Queries on screen that `emptyWithoutOffline` emptied, until `rereadEmptied` reads them. */
const emptied = new WeakMap<QueryClient, Set<Query>>();

/**
 * Offline use ended: what this device answered, and what the server refused, may not be shown any
 * more, and no window is asked for it from now on. Such queries lose their data before anything
 * renders again; those on screen are read from the server by `rereadEmptied`.
 */
function emptyWithoutOffline(client: QueryClient): void {
  const marked = client
    .getQueryCache()
    .getAll()
    .filter((query) => deviceHeld.has(query) || refused.has(query));
  const again = new Set<Query>();
  for (const query of marked) {
    deviceHeld.delete(query);
    refused.delete(query);
    if (query.getObserversCount() === 0) {
      client.getQueryCache().remove(query);
    } else {
      query.reset();
      again.add(query);
    }
  }
  if (again.size > 0) emptied.set(client, again);
}

/** Reads the emptied queries again: call it once they have the options without offline use. */
export function rereadEmptied(client: QueryClient): void {
  const queries = emptied.get(client);
  if (!queries) return;
  emptied.delete(client);
  void client.refetchQueries({ type: 'active', predicate: (query) => queries.has(query) });
}

/** Stops and starts the polling of `client`'s mounted queries as `connection` changes. */
export const followPolling = (client: QueryClient, connection: Connection): (() => void) =>
  connection.subscribe(() => retime(client));

/**
 * Makes TanStack Query's `onlineManager` follow `connection` (`online` and `weak` are online) in
 * place of the browser's events, which say "online" on a dead Wi-Fi. Returns the way back to them.
 */
export function followConnection(connection: Connection): () => void {
  onlineManager.setEventListener((setOnline) => {
    setOnline(connection.state() !== 'offline');
    return connection.subscribe((state) => setOnline(state !== 'offline'));
  });
  return () => {
    // What TanStack Query does by itself.
    onlineManager.setEventListener((setOnline) => {
      if (typeof window === 'undefined') return undefined;
      const online = () => setOnline(true);
      const offline = () => setOnline(false);
      window.addEventListener('online', online);
      window.addEventListener('offline', offline);
      return () => {
        window.removeEventListener('online', online);
        window.removeEventListener('offline', offline);
      };
    });
    onlineManager.setOnline(true);
  };
}

/** Fetches (by their promise) of which some answer did not come from the server. */
const localFetches = new WeakSet<Promise<unknown>>();
/** Queries that hold what this device answered (its stores), not the server. */
const deviceHeld = new WeakSet<Query>();
/** Queries whose last answer of the server was a refusal. */
const refused = new WeakSet<Query>();
/** Answers that say the user may not have (or no longer has) what the query asks for. */
const REFUSALS = new Set([
  'UNAUTHENTICATED',
  'SIGNIN_REQUIRED',
  'FORBIDDEN',
  'NETWORK_NOT_ALLOWED',
  'NOT_FOUND',
  'VALIDATION',
  'TENANT_LOCKED',
]);

/** The query of `key` in `client`'s cache. */
export const queryOf = (client: QueryClient, key: QueryKey): Query | undefined =>
  client.getQueryCache().get(hashKey(key));

/** The fetch `fetch` was answered from the cache, or (`device`) from this device's stores. */
export function noteLocalAnswer(
  query: Query,
  fetch: Promise<unknown> | undefined,
  device: boolean,
): void {
  if (fetch) localFetches.add(fetch);
  if (device) deviceHeld.add(query);
}

/** The server answered `query` with an error: after a refusal nothing kept may answer for it. */
export function noteServerError(query: Query, error: unknown): void {
  if (REFUSALS.has(errorCodeOf(error) ?? '')) refused.add(query);
}

/** True when the server refused `query` and has not answered it since. */
export const wasRefused = (query: Query): boolean => refused.has(query);

/**
 * Asked while a success of a fetch of `query` is notified: true when all the query holds now
 * is the server's answer.
 */
export function answeredByServer(query: Query): boolean {
  if (query.promise && localFetches.has(query.promise)) return false;
  // One more page of a list says nothing of the pages before it.
  if (query.state.fetchMeta?.fetchMore) return !deviceHeld.has(query);
  deviceHeld.delete(query);
  refused.delete(query);
  return true;
}

/**
 * True when the data `query` holds may not be shown: the server refused it, or it came from this
 * device and the offline window has closed.
 */
export const isWithheld = (query: Query, offline: OfflineRuntime): boolean =>
  refused.has(query) || (deviceHeld.has(query) && !offline.source.open());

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
