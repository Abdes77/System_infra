// The code of a running boot (docs/design/part-13.md 2.5, 2.9 to 2.12, 4.1): `makeBoot` turns
// what boot.ts confirmed into a `DeviceBoot` (`hydrate`, `drawn`, writing with persist.ts,
// `attach`, `follow`, `wipe`). It is loaded only once a profile exists, while `device.open` is on
// its way (boot.ts `loadLive`), so that it stays out of the shell's first load (K6; T13AS10).
// A start without a connection (`parts.offline`, docs/design/part-21.md 2.15) is the same boot, whose
// last screen nothing re-checked: its rows count as answers of this device, so a closed window
// hides them and the next boot the server confirmed replaces them all.
import type { RecordRow } from '@erp/records/model';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { isWithheld, noteLocalAnswer, queryOf, wasRefused } from '../data/cache.ts';
import { ME_KEY } from '../data/keys.ts';
import type { OfflineRuntime } from '../offline-app/runtime.ts';
import {
  BOOT_DEADLINE_MS,
  BOOT_HYDRATE_MS,
  type BootParts,
  DEVICE_FEATURE,
  type DeviceBoot,
  type DeviceMe,
  idOf,
  keepsCopy,
  LAST_SCREEN_SETTLE_MS,
  sameVersions,
  underVersions,
  type Versions,
  versionsOf,
} from './boot.ts';
import { type PersistRules, persistQueries } from './persist.ts';
import type { LoadedEntry } from './store.ts';

/** How long the confirmed `me` a boot hydrates counts as fresh (the runtime's poll period). */
const ME_FRESH_MS = 30_000;
/** Without `requestIdleCallback`, the other entries are restored after this long. */
const IDLE_FALLBACK_MS = 300;
/** The app's configuration query (apps/client `configQuery`); the last screen always names it. */
const CONFIG_KEY = ['config'] as const;

interface StoredRow {
  id: string;
  version: number;
  [k: string]: unknown;
}

function isRow(value: unknown): value is StoredRow {
  if (typeof value !== 'object' || value === null) return false;
  const { id, version } = value as Record<string, unknown>;
  return typeof id === 'string' && Number.isInteger(version);
}

/** Runs `run` when the browser is idle; returns the way to cancel it. */
function whenIdle(run: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const handle = requestIdleCallback(run, { timeout: 2000 });
    return () => cancelIdleCallback(handle);
  }
  const timer = setTimeout(run, IDLE_FALLBACK_MS);
  return () => clearTimeout(timer);
}

/** The features of a `me`, as one comparable text. */
const featuresOf = (me: DeviceMe): string =>
  JSON.stringify(Array.isArray(me.features) ? [...new Set(me.features)].sort() : []);

const currentPath = (): string | null =>
  typeof location === 'undefined' ? null : location.pathname + location.search;

/** Offline use whose window is closed: `isWithheld` by it names every query this device answered. */
const CLOSED = { source: { open: () => false } } as OfflineRuntime;

/**
 * Takes every query out of `client` whose data this device answered, or that the server refused.
 * The components that read one keep nothing of it (no placeholder either). Returns the function
 * that gives them the query `client` holds then, which is read from the server at once.
 */
function takeDeviceAnswers(client: QueryClient): () => void {
  const cache = client.getQueryCache();
  const taken = cache.getAll().filter((query) => isWithheld(query, CLOSED));
  const observers = taken.flatMap((query) => query.observers);
  for (const query of taken) {
    query.reset();
    cache.remove(query);
  }
  return () => {
    for (const observer of observers) observer.setOptions(observer.options);
  };
}

export function makeBoot(parts: BootParts): DeviceBoot {
  const { answer, store, sent, offline } = parts;
  const me = answer.me;
  const types = new Map(answer.types.map((t) => [t.typeId, t]));
  const same = new Set<string>();
  for (const group of answer.same) for (const id of group.ids) same.add(idOf(group.typeId, id));
  const changed = new Map<string, RecordRow>();
  for (const r of answer.changed) changed.set(idOf(r.typeId, r.id), r as RecordRow);
  const hydrated = new WeakSet<QueryClient>();
  const stops = new Set<() => void>();
  let wiped = false;
  /** The versions of the last `me` followed: only clients under them write. */
  let followed: Versions = versionsOf(me);
  /** The features of the last `me` followed, sorted. */
  let features = featuresOf(me);
  /** The drops of old versions, one after another. */
  let following: Promise<void> = Promise.resolve();
  /** The unsealed entries of the last screen, held only while they may still be shown. */
  let screen = parts.screen;
  const confirmedAt = Date.now();
  /** True once the answer is too old to show anything by (or the clock was set back). */
  const expired = () => {
    const age = Date.now() - confirmedAt;
    return age < 0 || age > BOOT_HYDRATE_MS;
  };

  /** The `me` `client` holds now, when it is this profile's user in this tenant. */
  const currentMe = (client: QueryClient): DeviceMe | null => {
    const held = client.getQueryData(ME_KEY) as DeviceMe | undefined;
    if (!held || held.tenant?.id !== me.tenant.id || held.user?.id !== me.user.id) return null;
    return held;
  };

  /**
   * Whether an offline start may put anything into `client` now: only inside the window, only while
   * no `me` followed since says otherwise, and never over a `me` of somebody else or of other
   * versions, which can only be the server's newer word.
   */
  const mayShow = (client: QueryClient): boolean => {
    if (!offline?.open()) return false;
    if (!sameVersions(versionsOf(me), followed) || featuresOf(me) !== features) return false;
    if (client.getQueryData(ME_KEY) === undefined) return true;
    const held = currentMe(client);
    return held !== null && sameVersions(versionsOf(held), versionsOf(me));
  };

  /** True for a key of a list, record or labels of this tenant and the entry's type. */
  const isRecordsKey = (key: QueryKey, typeId: string | null) =>
    key.length === 5 &&
    key[0] === 'records' &&
    key[1] === me.tenant.id &&
    (typeId === null || key[2] === typeId) &&
    (key[3] === 'list' || key[3] === 'record' || key[3] === 'labels');

  /**
   * What `entry` shows once checked, or undefined when it shows nothing: a row is kept only when
   * its id came back `same` and its own entry holds it at the version the index carried; an id
   * that came back `changed` takes the returned row; every other row goes. An offline start has no
   * answer to check by: a row is shown as it was stored.
   */
  const checked = (entry: LoadedEntry): unknown | undefined => {
    const typeId = entry.typeId;
    if (typeId === null || !underVersions(entry, me)) return undefined;
    if (!isRecordsKey(entry.queryKey, typeId) || entry.queryKey[3] !== entry.kind) return undefined;
    if (!offline) {
      const type = types.get(typeId);
      if (!type || type.digest !== entry.digest) return undefined;
    }
    const held = new Map<string, number>();
    for (const item of entry.items) if (item.t === typeId) held.set(item.i, item.v);
    // An id that came back changed is shown only as the returned row (a label of it is not).
    const kept = (id: string, version: number | undefined) =>
      version !== undefined &&
      held.get(id) === version &&
      (offline !== undefined ||
        (same.has(idOf(typeId, id)) &&
          !changed.has(idOf(typeId, id)) &&
          sent.get(idOf(typeId, id)) === version));
    const take = (row: unknown): unknown | undefined => {
      if (!isRow(row)) return undefined;
      const fresh = changed.get(idOf(typeId, row.id));
      if (fresh) return fresh;
      return kept(row.id, row.version) ? row : undefined;
    };
    switch (entry.kind) {
      case 'record': {
        const value = entry.value;
        if (!isRow(value) || value.id !== entry.queryKey[4]) return undefined;
        return take(value);
      }
      case 'list': {
        const { pages, pageParams } = (entry.value ?? {}) as {
          pages?: unknown;
          pageParams?: unknown;
        };
        if (!Array.isArray(pages) || !Array.isArray(pageParams) || pages.length !== 1) {
          return undefined;
        }
        const page = pages[0] as { rows?: unknown } | null;
        if (typeof page !== 'object' || page === null || !Array.isArray(page.rows)) {
          return undefined;
        }
        const rows: unknown[] = [];
        for (const row of page.rows) {
          const shown = take(row);
          if (shown !== undefined) rows.push(shown);
        }
        return { pages: [{ ...page, rows }], pageParams: [pageParams[0]] };
      }
      case 'labels': {
        const value = entry.value;
        if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
        const labels: Record<string, string> = {};
        for (const [id, label] of Object.entries(value as Record<string, unknown>)) {
          if (typeof label === 'string' && kept(id, held.get(id))) labels[id] = label;
        }
        return Object.keys(labels).length === 0 ? undefined : labels;
      }
      default:
        return undefined;
    }
  };

  /**
   * Sets the confirmed part of each entry into `client`, keys that hold data left alone; returns
   * the hashes of the keys it set.
   */
  const apply = (client: QueryClient, entries: LoadedEntry[]): Set<string> => {
    const set = new Set<string>();
    const gone: unknown[][] = [];
    for (const entry of entries) {
      // `me` comes from the answer; the configuration is the app's (`config`).
      if (entry.kind === 'me' || entry.kind === 'config') continue;
      if (client.getQueryState(entry.queryKey)?.data !== undefined) continue;
      // The server refused it since this device was confirmed: its word is the newer one.
      const known = queryOf(client, entry.queryKey);
      if (known && wasRefused(known)) continue;
      const data = checked(entry);
      if (data === undefined) {
        gone.push(entry.queryKey);
        continue;
      }
      // Marked with the time it was stored, so a visible query is read again at once; a time
      // ahead of this clock (it was set back since) counts as now. Without a connection there is
      // nothing to read it again from: it counts as read now.
      const storedAt = offline ? Date.now() : Date.parse(entry.storedAt);
      const updatedAt = Number.isFinite(storedAt) ? Math.min(storedAt, Date.now()) : 0;
      client.setQueryData(entry.queryKey, data, { updatedAt });
      const query = client.getQueryCache().find({ queryKey: entry.queryKey, exact: true });
      if (!query) continue;
      set.add(query.queryHash);
      if (offline) noteLocalAnswer(query, undefined, true);
    }
    // An entry that shows nothing would only be sent and dropped again at the next start. An
    // offline start deletes nothing: the server has not spoken.
    if (!offline && gone.length > 0) void store.drop(gone).catch(() => undefined);
    return set;
  };

  let drawnDone: () => void = () => undefined;
  const drawnOnce = new Promise<void>((resolve) => {
    drawnDone = resolve;
  });
  let drawnTimer: ReturnType<typeof setTimeout> | null = null;
  /** Resolves `drawn` at the latest `BOOT_DEADLINE_MS` from now (once). */
  const drawnAtLatest = () => {
    if (drawnTimer === null) drawnTimer = setTimeout(drawnDone, BOOT_DEADLINE_MS);
  };
  /** Resolves `drawn` when a component of `client` reads one of `keys`. */
  const watchDrawn = (client: QueryClient, keys: Set<string>) => {
    if (keys.size === 0) {
      drawnDone();
      return;
    }
    drawnAtLatest();
    const unsubscribe = client.getQueryCache().subscribe((event) => {
      if (event.type !== 'observerAdded' || !keys.has(event.query.queryHash)) return;
      unsubscribe();
      drawnDone();
    });
    void drawnOnce.then(unsubscribe);
  };

  /** Sets `me`; an offline start leaves one the client already holds (`mayShow`) as it is. */
  const setMe = (client: QueryClient, updatedAt: number) => {
    if (offline && client.getQueryData(ME_KEY) !== undefined) return;
    client.setQueryData(ME_KEY, me, { updatedAt });
    client.setQueryDefaults(ME_KEY, { staleTime: ME_FRESH_MS });
  };

  const rules = (client: QueryClient): PersistRules => ({
    preview: false,
    versions: () => {
      const now = currentMe(client);
      if (!now) return null;
      // A client whose `me` is behind (or ahead of) the followed one writes nothing: its entries
      // would outlive the drop of the old versions.
      const versions = versionsOf(now);
      return sameVersions(versions, followed) ? versions : null;
    },
    type: (typeId) => {
      const type = types.get(typeId);
      return type ? { digest: type.digest, offDevice: type.offDevice } : null;
    },
    enabled: () => !wiped && (currentMe(client)?.features.includes(DEVICE_FEATURE) ?? false),
  });

  /** Writes the last screen once a page has settled (no query fetching for one second). */
  const followScreen = (client: QueryClient): (() => void) => {
    const cache = client.getQueryCache();
    let written: string | null = null;
    let seen = currentPath();
    let timer: ReturnType<typeof setTimeout> | null = null;

    const write = () => {
      timer = null;
      const path = currentPath();
      if (wiped || path === null || path === written || client.isFetching() > 0) return;
      const now = currentMe(client);
      // Like the answers themselves: nothing is written once the feature went away.
      if (!now?.features?.includes(DEVICE_FEATURE)) return;
      if (!sameVersions(versionsOf(now), followed)) return;
      const keys: unknown[][] = [[...ME_KEY], [...CONFIG_KEY]];
      for (const query of cache.findAll({ type: 'active' })) {
        if (isRecordsKey(query.queryKey, null)) keys.push([...query.queryKey]);
      }
      written = path;
      void store
        .writeLastScreen({ path, keys })
        .then(() => store.touch(keys))
        .catch(() => undefined);
    };
    const arm = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      const path = currentPath();
      if (wiped || path === null || path === written) return;
      timer = setTimeout(write, LAST_SCREEN_SETTLE_MS);
    };
    // A change of address without a request (every query of the page already fresh) is noticed
    // here; a request restarts the second.
    const watch = setInterval(() => {
      const path = currentPath();
      if (path !== seen) {
        seen = path;
        arm();
      }
    }, LAST_SCREEN_SETTLE_MS);
    const unsubscribe = cache.subscribe(arm);
    arm();
    return () => {
      unsubscribe();
      clearInterval(watch);
      if (timer !== null) clearTimeout(timer);
      timer = null;
    };
  };

  /** Writes `client`'s answers by `rules(client)`; returns the function that stops it. */
  const persist = (client: QueryClient): (() => void) =>
    persistQueries(client, store, rules(client));

  const wipe = async () => {
    wiped = true;
    screen = [];
    for (const stop of [...stops]) stop();
    await store.wipe();
  };

  /** Runs `work` after the drops before it, unless the profile was wiped meanwhile. */
  const inOrder = (work: () => Promise<unknown>): Promise<void> => {
    following = following
      .then(async () => {
        if (!wiped) await work();
      })
      .catch(() => undefined);
    return following;
  };

  const follow = (next: DeviceMe): Promise<void> => {
    if (wiped || typeof next !== 'object' || next === null) return Promise.resolve();
    // Another user or tenant in this page (another tab signed in as someone else): one profile
    // per address, and it is not this one any more (design 2.9). Without `device.copy`, or in a
    // support session, nothing is kept either.
    if (next.tenant?.id !== me.tenant.id || next.user?.id !== me.user.id || !keepsCopy(next)) {
      return wipe().catch(() => undefined);
    }
    // Other features: the stored configuration was resolved under the old ones (it drops pages
    // by feature) and neither version moved, so the next start must not reuse it.
    const now = featuresOf(next);
    if (now !== features) {
      features = now;
      void inOrder(() => store.drop([CONFIG_KEY]));
    }
    const versions = versionsOf(next);
    if (sameVersions(versions, followed)) return following;
    followed = versions;
    return inOrder(async () => {
      await store.dropVersions(versions);
      await store.writeIndex();
    });
  };

  return {
    get wiped() {
      return wiped;
    },
    me,
    config: parts.config,
    branding: parts.branding,
    answer,
    store,
    rules,
    persist,
    follow,
    wipe,

    hydrate(client) {
      if (wiped || hydrated.has(client)) return;
      hydrated.add(client);
      if (offline && !mayShow(client)) {
        drawnDone();
        return;
      }
      // Confirmed for the start only: a client made later would be shown rows (and a `me`) that
      // nothing has checked since, perhaps to another user of this tenant.
      if (expired()) {
        screen = [];
        // Without a connection a later client has nobody else to ask who the user is; its reads ask
        // this device themselves.
        if (offline) setMe(client, Date.now());
        drawnDone();
        return;
      }
      // What an offline start showed goes first: only what this answer confirmed comes back.
      const reread = offline ? null : takeDeviceAnswers(client);
      // The `me` of the answer counts as fresh for `ME_FRESH_MS` from the moment it was confirmed
      // (a client made later does not get that time again): it is read again at the client's
      // next poll, not by each component that mounts before the first screen is drawn.
      setMe(client, offline ? Date.now() : confirmedAt);
      watchDrawn(client, apply(client, screen));
      reread?.();
      if (!parts.rest) return;
      whenIdle(() => {
        if (wiped || expired()) return;
        store
          .load('rest')
          .then((rest) => {
            const now = currentMe(client);
            if (wiped || expired() || !now) return;
            if (now.permissionsVersion !== me.permissionsVersion) return;
            if (now.configVersion !== me.configVersion) return;
            apply(client, rest);
          })
          .catch(() => undefined);
      });
    },

    drawn() {
      drawnAtLatest();
      return drawnOnce;
    },

    attach(client) {
      if (wiped) return () => {};
      const stopWriting = persist(client);
      const stopScreen = followScreen(client);
      const stop = () => {
        if (!stops.delete(stop)) return;
        stopWriting();
        stopScreen();
      };
      stops.add(stop);
      return stop;
    },
  };
}
