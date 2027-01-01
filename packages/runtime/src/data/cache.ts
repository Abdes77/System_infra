// The in-memory cache. One QueryClient per provider, no persistence plug-in, no `localStorage`,
// no IndexedDB: the cache dies with the page. `clearRuntimeCache()` empties it when it could
// show the wrong user's data (sign-out, a new `permissionsVersion`); when `me` names another user
// or tenant, `followOwner` empties it in that same tick. What the server refuses leaves it in the
// tick of the refusal, with what was read about the same thing (`followRefusals`).
// A client with offline use (docs/design/part-21.md 2.13, 2.14; `serveOffline`) also knows which of
// its queries hold what this device answered, so that nothing of it is shown once the offline
// window has closed and the device copy never stores it as an answer of the server.
import {
  hashKey,
  onlineManager,
  type Query,
  QueryClient,
  type QueryFilters,
  type QueryKey,
  type SetDataOptions,
} from '@tanstack/react-query';
import type { Connection } from '../offline/connection.ts';
import type { OfflineRuntime } from '../offline-app/runtime.ts';
import { errorCodeOf, isInvalidCursor, isOutsideFailure } from './errors.ts';
import {
  calculationPrefix,
  computedPrefix,
  IMPORT_JOBS_KEY,
  ME_KEY,
  sameSubject,
  typeKey,
} from './keys.ts';
import { restReads } from './live/rest.ts';

/** Refresh period of visible data and of `me.get`. */
export const POLL_MS = 30_000;
/** How long the tax codes of a company and day are fresh: a pack changes rarely. */
export const TAX_CODES_STALE_MS = 300_000;
/** Period of `me.get` while the change feed runs (docs/design/part-06.md 4.1 "Browser"). */
export const FEED_ME_POLL_MS = 300_000;
/** Period of the lists the feed does not name (the inbox, the meetings, a module's views) with it. */
export const NEWEST_FEED_MS = 60_000;
/** How long after an own write the totals of its type are asked with `fresh: true`. */
export const FRESH_MS = 5_000;

type QueryDefaults = NonNullable<ReturnType<QueryClient['getDefaultOptions']>['queries']>;
type IntervalOption = QueryDefaults['refetchInterval'];
type FocusOption = QueryDefaults['refetchOnWindowFocus'];

/**
 * Clients whose defaults ask `feedPolling` before polling or re-reading on focus; `false` for one that
 * asks on no clock (`RuntimeQueryClientOptions.poll`).
 */
const gated = new WeakMap<QueryClient, false | undefined>();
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
 * With it every query rests between the two factors of a sign-in (`live/rest.ts`).
 * `pollEvery` has the last word on every period: none with `poll: false`, none while offline.
 * Queries mounted from then on get the switch, so the provider calls it before anything is mounted.
 */
export function gateFeedPolling(client: QueryClient, poll?: false): void {
  if (gated.has(client)) return;
  gated.set(client, poll);
  restReads(client);
  const defaults = client.getDefaultOptions();
  const queries: QueryDefaults = defaults.queries ?? {};
  const interval: IntervalOption = queries.refetchInterval;
  const focus: FocusOption = queries.refetchOnWindowFocus;
  client.setDefaultOptions({
    ...defaults,
    queries: {
      ...queries,
      refetchInterval: (query) => {
        const every = feedOn.has(client)
          ? fromStoredTotals(query) && POLL_MS
          : typeof interval === 'function'
            ? interval(query)
            : interval;
        return every && pollEvery(client, every);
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
  /** Whose client it is, for a client that is read into before `me` is in it. */
  owner?: Me;
  /**
   * `false`: nothing is asked again on a clock, neither by the defaults nor by the reads that bring
   * a period of their own (`pollEvery`). Reads on focus and after a refusal stay.
   */
  poll?: false;
}

/**
 * A client for the runtime: polls every 30 seconds (unless `poll` is `false`) and refetches on
 * focus, only while a query has observers; neither while the change feed runs (`feed`, or
 * `setFeedPolling` later).
 */
export function createRuntimeQueryClient(options: RuntimeQueryClientOptions = {}): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        // Not in a hidden window: `refetchIntervalInBackground` is off by itself.
        refetchInterval: POLL_MS,
        refetchOnWindowFocus: true,
        staleTime: 0,
        retry: false,
      },
      // Never held back for want of a connection: a held write would be sent when the connection
      // returns, by then perhaps under the session of another user. It fails at once instead.
      // (What offline use keeps on purpose is in its own queue, sealed and bound to its user.)
      mutations: { retry: false, networkMode: 'always' },
    },
  });
  gateFeedPolling(client, options.poll);
  followOwner(client, options);
  followRefusals(client);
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

/**
 * The poll period `interval`, or no polling: for a client made with `poll: false`, and while `client`
 * has offline use and no connection.
 */
export const pollEvery = (client: QueryClient, interval: number): number | false =>
  gated.get(client) ?? (offlineOf(client)?.connection.state() === 'offline' ? false : interval);

/**
 * Gives `client` offline use (design 2.14), or takes it away (`undefined`): its queries run
 * whatever the browser says of the network, so that their query functions can answer from this
 * device; they do not poll while the connection is `offline` (`gateFeedPolling`, which must have
 * been called before), and they are read again when it returns. Safe to call on every render.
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
  client.setDefaultOptions({
    ...before,
    queries: {
      ...before.queries,
      networkMode: 'always',
      // TanStack Query turns this off by itself for `networkMode: 'always'`.
      refetchOnReconnect: before.queries?.refetchOnReconnect ?? true,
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
/** True when `error` says that the user may not have what was asked. */
export const refuses = (error: unknown): boolean =>
  REFUSALS.has(errorCodeOf(error) ?? '') && !isInvalidCursor(error) && !isOutsideFailure(error);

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

/** True when the server refused `query` within the last `ms`. */
export const refusedWithin = (query: Query, ms: number): boolean =>
  refused.has(query) && Date.now() - query.state.errorUpdatedAt < ms;

/** The server answered `query` with an error: after a refusal nothing kept may answer for it. */
export function noteServerError(query: Query, error: unknown): void {
  if (refuses(error)) refused.add(query);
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

// ---------- what the server refused ----------

/** Queries whose last refusal, or `null` for a record, was followed up already (`followUp`). */
const followed = new WeakSet<Query>();
/**
 * Queries on screen that may hold what a related refusal took away, until the server answered them
 * since: with the fetch that was under way at the refusal, whose answer may be from before it.
 */
const doubted = new WeakMap<Query, Promise<unknown> | undefined>();
/** True while a related refusal left `query` in doubt: nothing kept may answer its read. */
export const isDoubted = (query: Query): boolean => doubted.has(query);
/** Queries that lost their data here, with the last failure of their read. */
const lost = new WeakMap<Query, Error>();
/** Clients `followRefusals` watches, and how often it took names of people from them. */
const watched = new WeakMap<QueryClient, { count: number; listeners: Set<() => void> }>();

/** How often the names of people left `client` for a refusal: another number is a new state. */
export const namesForgotten = (client: QueryClient): number => watched.get(client)?.count ?? 0;

/** Calls `listener` when names of people left `client` for a refusal; answers the way to stop. */
export function onNamesForgotten(client: QueryClient, listener: () => void): () => void {
  const listeners = watched.get(client)?.listeners;
  listeners?.add(listener);
  return () => void listeners?.delete(listener);
}

/** Takes the data out of `query`, whose read failed with `error`. */
function drop(query: Query, error: Error): void {
  lost.set(query, error);
  if (query.state.data !== undefined) query.setState({ data: undefined });
}

/**
 * Watches the answers of `client` from now on, whoever reads (a hook, a prefetch, a view's own
 * query), with offline use and without. An answer that says the user may not have what was asked
 * (`REFUSALS`) takes the query's data in that same tick: nothing shows it beside the refusal, and
 * no failure after it can bring it back, for it is not there. A failure that refuses nothing (no
 * network, a fault of the server) leaves the data as it is, unless something related was refused
 * and the server has not said since what is left (`followUp`). A cursor the server does not take
 * refuses no row: the list starts over (`startsOver`).
 * `me` is left alone: its refusal is the app's matter. Safe to call again.
 */
export function followRefusals(client: QueryClient): void {
  if (watched.has(client)) return;
  watched.set(client, { count: 0, listeners: new Set() });
  client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || isMe(event.query)) return;
    const { query, action } = event;
    if (action.type === 'fetch') {
      // TanStack Query calls a read without data `pending`: a refused one that is repeated would
      // change between the refusal and "loading" at every poll.
      const error = lost.get(query);
      if (error && query.state.data === undefined) query.setState({ status: 'error', error });
    } else if (action.type === 'error') {
      if (refuses(action.error)) {
        refused.add(query);
        drop(query, action.error);
        // A refused filter says nothing of the other reads.
        if (errorCodeOf(action.error) !== 'VALIDATION') followUp(client, query);
      } else if (isInvalidCursor(action.error) && startsOver(client, query)) {
        // Read anew from the first page: no failure to show, unless that fails too.
        query.setState({ status: 'success', error: null });
      } else if (doubted.has(query) || lost.has(query)) drop(query, action.error);
    } else if (action.type === 'success') answered(client, query, action);
    else if (action.type === 'setState' && query.state.status === 'pending') {
      // Reset (`clearClient`): as if it was never read.
      lost.delete(query);
      doubted.delete(query);
    }
  });
}

/** `query` took an answer, or (`manual`) a value put there by this browser. */
function answered(
  client: QueryClient,
  query: Query,
  { data, manual }: { data: unknown; manual?: boolean },
): void {
  lost.delete(query);
  // A record that is not there (any more) is answered with `null`, not with an error.
  const gone = data === null && query.queryKey[3] === 'record';
  if (manual) {
    // Removed here: the lists were put right with it.
    if (gone) followed.add(query);
    return;
  }
  if (!answeredByServer(query)) return;
  if (!startingOver.has(query)) cursorRefused.delete(query);
  const early = doubted.get(query);
  const onePage = query.state.fetchMeta?.fetchMore !== undefined;
  if (doubted.has(query) && (onePage || early === query.promise)) {
    // Asked before the refusal, or one more page, which says nothing of the pages before it: asked
    // once more, when this fetch is over.
    doubted.set(query, undefined);
    queueMicrotask(() => {
      if (query.isActive()) void query.fetch().catch(() => undefined);
      else client.getQueryCache().remove(query);
    });
  } else doubted.delete(query);
  if (gone) followUp(client, query);
  else followed.delete(query);
}

/**
 * What else was read about the subject of `query` (`sameSubject`), once per refusal: off screen it
 * is forgotten, on screen it is read again now, so that the server says of each what is left of it.
 * Until it does, their data stays on screen; it goes when that read fails.
 */
function followUp(client: QueryClient, query: Query): void {
  if (followed.has(query)) return;
  followed.add(query);
  const isRelated = sameSubject(query.queryKey);
  if (!isRelated) return;
  const cache = client.getQueryCache();
  let names = false;
  for (const other of cache.getAll()) {
    if (other === query || refused.has(other) || !isRelated(other.queryKey)) continue;
    if (other.isActive()) {
      doubted.set(other, other.state.fetchStatus === 'idle' ? undefined : other.promise);
      continue;
    }
    if (other.state.data === undefined) continue;
    // Emptied first: `useNames` still holds the query it showed before (`placeholderData`).
    other.setState({ data: undefined });
    cache.remove(other);
    names ||= other.queryKey[0] === 'people';
  }
  void client.invalidateQueries(
    {
      type: 'active',
      predicate: (other) => other !== query && !refused.has(other) && isRelated(other.queryKey),
    },
    // A read under way is waited for (`doubted`): it may be refused itself, as in a burst of them.
    { cancelRefetch: false },
  );
  const watch = watched.get(client);
  if (!names || !watch) return;
  watch.count += 1;
  for (const listener of [...watch.listeners]) listener();
}

// ---------- a list whose cursor the server does not take ----------

/** Lists that are read anew from their first page after `invalid_cursor` (`startsOver`). */
const startingOver = new WeakSet<Query>();
/** Lists that started over and got `invalid_cursor` again, until the server answers them. */
const cursorRefused = new WeakSet<Query>();

/**
 * "Load more" of `query` was answered `invalid_cursor`: once, its pages are read again, each with
 * the cursor of the new page before it, and then the page that was asked for. The rows on screen
 * stay until the new ones replace them, so none is there twice. False when it does not start over:
 * a second `invalid_cursor` in a row is an error like any other.
 */
function startsOver(client: QueryClient, query: Query): boolean {
  if (query.state.data === undefined) return false;
  // Also when a page read again by the new start itself was refused.
  if (startingOver.has(query) || cursorRefused.has(query)) {
    cursorRefused.add(query);
    return false;
  }
  if (!query.state.fetchMeta?.fetchMore) return false;
  startingOver.add(query);
  // The list left the screen, or the cache of this user, meanwhile.
  const wanted = () => queryOf(client, query.queryKey) === query && query.isActive();
  const read = async () => {
    try {
      if (!wanted()) return;
      // Another read of the whole list that takes the place of this one answers here as well.
      await query.fetch();
      if (wanted()) await query.fetch(undefined, { meta: { fetchMore: { direction: 'forward' } } });
    } catch {
      // The query holds its failure.
    } finally {
      startingOver.delete(query);
    }
  };
  // When this fetch is over.
  queueMicrotask(() => void read());
  return true;
}

/** Asks for the next page of the list `key` with `fetchNextPage`, unless it is starting over. */
export function nextPage(
  client: QueryClient,
  key: QueryKey,
  fetchNextPage: () => Promise<unknown>,
): void {
  const query = queryOf(client, key);
  if (!query || !startingOver.has(query)) void fetchNextPage();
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

/**
 * Reads the type's lists, records, totals and what is computed from them again after an own write
 * (`readAfterWrite`), unless somebody else is signed in by now.
 */
export function rereadType(
  client: QueryClient,
  cache: OwnCache,
  tenantId: string,
  typeId: string,
): void {
  if (cache.mine()) readAfterWrite(client, tenantId, typeId);
}

/** True within `FRESH_MS` after an own write settled on the type. */
export function isFresh(client: QueryClient, tenantId: string, typeId: string): boolean {
  const until = freshUntil.get(client)?.get(freshKey(tenantId, typeId));
  return until !== undefined && Date.now() < until;
}

/**
 * After a write settled on the type: its totals are asked fresh, its rows are read again, and so
 * are the computed values of every type, because a formula may read records of another one, and the
 * figures of invoices.
 */
export function readAfterWrite(client: QueryClient, tenantId: string, typeId: string): void {
  markFresh(client, tenantId, typeId);
  void client.invalidateQueries({ queryKey: typeKey(tenantId, typeId) });
  void client.invalidateQueries({ queryKey: computedPrefix(tenantId) });
  // The figures of an invoice on screen are made of records.
  void client.invalidateQueries({ queryKey: calculationPrefix(tenantId) });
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

// ---------- whose cache it is ----------

/** What `me.get` says of who is signed in. */
export interface Me {
  tenant: { id: string };
  user: { id: string };
}

/** One user's time with a client; the next user's is a new object. */
interface Tenure {
  owner: Me | null;
  /** 0 for the first user of the client, one more for each after. */
  count: number;
  /** How the client is emptied for the next (`followOwner`). */
  forget: (client: QueryClient) => void;
}

const tenures = new WeakMap<QueryClient, Tenure>();
const tenureListeners = new WeakMap<QueryClient, Set<() => void>>();

/** True when both name the same user of the same tenant. */
export const sameOwner = (a: Me, b: Me): boolean =>
  a.user.id === b.user.id && a.tenant.id === b.tenant.id;

const ownerIn = (data: unknown): Me | null => {
  const me = data as { tenant?: { id?: unknown }; user?: { id?: unknown } } | undefined;
  return typeof me?.tenant?.id === 'string' && typeof me.user?.id === 'string' ? (me as Me) : null;
};

/** How many users `client` had before the one it holds data for. */
export const tenureOf = (client: QueryClient): number => tenures.get(client)?.count ?? 0;

/** The user `client` holds data for; null until its `me` is known. */
export const ownerOf = (client: QueryClient): Me | null => tenures.get(client)?.owner ?? null;

/** Calls `listener` in the tick in which `client` gets an owner; answers the way to stop it. */
export function onOwner(client: QueryClient, listener: () => void): () => void {
  const listeners = tenureListeners.get(client);
  listeners?.add(listener);
  return () => void listeners?.delete(listener);
}

const otherUserListeners = new Set<(now: Me) => void>();

/** Every client that is followed, also one whose page is gone: work begun with it may go on. */
const withOwner = new Set<WeakRef<QueryClient>>();

/** The clients no page listens for any more are left to `now` as well; one of nobody is left alone. */
function leaveAllTo(now: Me): void {
  for (const ref of [...withOwner]) {
    const client = ref.deref();
    if (client && ownerOf(client)) leaveTo(client, now);
    if (!client) withOwner.delete(ref);
  }
}

/**
 * Calls `listener` in the tick in which ANY client of the page learns from its `me` that somebody
 * else is signed in than before, after that client was emptied; answers the way to stop it. `now`
 * tells who, nothing more: a preview as other roles has other roles in its `me`. A page has more
 * than one client, and each reads `me` itself: whoever owns the others (the shell) has them left to
 * `now` (`leaveTo`), so that all change at one moment.
 */
export function onOtherUser(listener: (now: Me) => void): () => void {
  otherUserListeners.add(listener);
  return () => void otherUserListeners.delete(listener);
}

/** Removes everything but `me`: what is on screen is drawn anew and reads again. */
function forgetAll(client: QueryClient): void {
  const cache = client.getQueryCache();
  for (const query of cache.getAll()) if (!isMe(query)) cache.remove(query);
}

/**
 * Watches the `me` of `client` from now on. In the tick in which it names another user or tenant
 * than before (somebody else signed in in another tab), everything but that `me` leaves the client:
 * every answer, also of a read that is on screen or under way (it is dropped when it comes), and
 * every write that waits. The keys carry no user, so nothing else would tell the two apart. The
 * provider hears it in the same tick (`onOwner`) and draws everything anew for the new user.
 * Call it before anything else listens to the cache; safe to call again. `owner` is who the client
 * is for before its `me` is read. `forget` empties the client in the caller's own way.
 */
export function followOwner(
  client: QueryClient,
  { owner, forget = forgetAll }: { owner?: Me; forget?: (client: QueryClient) => void } = {},
): void {
  if (tenures.has(client)) return;
  tenures.set(client, { owner: owner ?? ownerIn(client.getQueryData(ME_KEY)), count: 0, forget });
  const listeners = new Set<() => void>();
  tenureListeners.set(client, listeners);
  withOwner.add(new WeakRef(client));
  client.getQueryCache().subscribe(({ type, query }) => {
    if (type !== 'updated' || !isMe(query)) return;
    const now = ownerIn(query.state.data);
    const { owner: before, count } = tenures.get(client) as Tenure;
    if (!now || (before && sameOwner(before, now))) return;
    tenures.set(client, { owner: now, count: before ? count + 1 : count, forget });
    if (before) empty(client, forget);
    for (const listener of [...listeners]) listener();
    if (!before) return;
    for (const listener of [...otherUserListeners]) listener(now);
    leaveAllTo(now);
  });
}

const leftListeners = new Set<(client: QueryClient) => void>();

/**
 * Calls `listener` when a client is emptied for another user, before anything is drawn for them: for
 * what is kept beside its cache (typed text). For the life of the page.
 */
export function onClientLeft(listener: (client: QueryClient) => void): void {
  leftListeners.add(listener);
}

function empty(client: QueryClient, forget: (client: QueryClient) => void): void {
  forget(client);
  for (const listener of leftListeners) {
    try {
      listener(client);
    } catch (error) {
      // One that fails must not keep the page from going to the next user.
      console.warn('a listener of a client left for another user failed', error);
    }
  }
  client.getMutationCache().clear();
  freshUntil.delete(client);
  emptied.delete(client);
}

/**
 * Empties `client`, its `me` included, because another client of the page learned that `now` is
 * signed in (`onOtherUser`): whoever draws from it draws anew, and it reads `me` itself. An answer to
 * a `me` asked before is dropped when it comes. Nothing happens to a client that is `now`'s already.
 */
export function leaveTo(client: QueryClient, now: Me): void {
  const tenure = tenures.get(client);
  if (!tenure || (tenure.owner && sameOwner(tenure.owner, now))) return;
  tenures.set(client, { ...tenure, owner: now, count: tenure.count + 1 });
  empty(client, tenure.forget);
  client.removeQueries({ queryKey: ME_KEY, type: 'inactive' });
  void client.resetQueries({ queryKey: ME_KEY, type: 'active' });
  for (const listener of [...(tenureListeners.get(client) ?? [])]) listener();
}

/** How many sessions ended in this tab. */
let sessionsEnded = 0;

/**
 * The session ended in this tab, by signing out or by a refusal: what was begun in it is given up
 * (`ownCache`), for whoever signs in next may be somebody else, and no `me` names them before their
 * own page opens. Only when the page goes to the sign-in page: a screen that stays open would find
 * its own work given up.
 */
export function endOwnWork(): void {
  sessionsEnded += 1;
}

/** The part of a query client that a change of records reads and writes. */
export type RecordCache = Pick<
  QueryClient,
  | 'cancelQueries'
  | 'getQueriesData'
  | 'getQueryData'
  | 'invalidateQueries'
  | 'setQueriesData'
  | 'setQueryData'
>;

/** A `RecordCache` for the work of one user (`ownCache`). */
export type OwnCache = RecordCache & {
  /** False once `client` belongs to another user, or the session ended in this tab. */
  mine(): boolean;
};

/**
 * `client` for the user it has now. Once it is another user's (or the session ended), this finds
 * nothing in it and puts nothing into it: an answer, a rollback or a server's row that comes late is
 * the earlier user's.
 *
 * Call it once it is known whose the client is: its `me` was read, or it was made with an `owner`. Work
 * begun before that belongs to nobody yet and becomes the first owner's, so a page must begin none for
 * a person before its `me` is there. The apps draw no page before it (shell-before-me.test.tsx of
 * the client); the runtime's own provider takes this cache at its start and relies on that.
 */
export function ownCache(client: QueryClient): OwnCache {
  const tenure = tenureOf(client);
  const session = sessionsEnded;
  const mine = () => tenureOf(client) === tenure && sessionsEnded === session;
  return {
    mine,
    cancelQueries: async (...args) => {
      if (mine()) await client.cancelQueries(...args);
    },
    invalidateQueries: async (...args) => {
      if (mine()) await client.invalidateQueries(...args);
    },
    getQueryData: (key: QueryKey) => (mine() ? client.getQueryData(key) : undefined),
    getQueriesData: (filters: QueryFilters) => (mine() ? client.getQueriesData(filters) : []),
    setQueryData: (key: QueryKey, updater: never, options?: SetDataOptions) =>
      mine() ? client.setQueryData(key, updater, options) : undefined,
    setQueriesData: (filters: QueryFilters, updater: never, options?: SetDataOptions) =>
      mine() ? client.setQueriesData(filters, updater, options) : [],
  } as OwnCache;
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

/** Calls `changed` with the type of every entry of this tenant and user that changed or went. */
export const watchImportJobs = (
  client: QueryClient,
  tenantId: string,
  userId: string,
  changed: (typeId: string) => void,
): (() => void) =>
  client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' && event.type !== 'removed') return;
    const [root, tenant, user, typeId] = event.query.queryKey;
    if (root !== IMPORT_JOBS_KEY || tenant !== tenantId || user !== userId) return;
    if (typeof typeId === 'string') changed(typeId);
  });
