// Starting from the device copy (docs/design/part-13.md 2.5, 2.9 to 2.12, 4.1; Q13.9, Q13.10,
// Q13.12). `bootDevice` reads the stored profile, sends its sealed index to `device.open` and
// answers a `DeviceBoot`, or null for today's start, within one overall deadline whatever
// IndexedDB or Web Crypto do. Nothing stored is unsealed for showing before `device.open`
// answered: the boot exists only after that answer, and `hydrate` puts into a query client only
// rows whose id came back `same` at the version the index carried, or the rows that came back
// `changed`, each marked with the time it was stored so that a visible query is read again at
// once. `attach` starts writing the copy and records the last screen. A boot shows the copy only
// at the start: `BOOT_HYDRATE_MS` after the answer, `hydrate` puts nothing into a client any more.
// `follow` applies the wipe rules of design 2.9 that a `me` answer brings while the app runs.
// `bootWithoutCopy` is the start of a browser that holds no copy yet.
import type { TenantContract } from '@erp/api-contract';
import type { RecordRow } from '@erp/records/model';
import type { ContractRouterClient } from '@orpc/contract';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { ME_KEY } from '../data/keys.ts';
import { importDeviceKey, unseal } from './crypto.ts';
import {
  type Branding,
  DEVICE_FORMAT,
  DEVICE_INDEX_AAD,
  type IndexItem,
  type Sealed,
} from './format.ts';
import { type PersistRules, persistQueries } from './persist.ts';
import {
  type DeviceStore,
  type LoadedEntry,
  listDeviceProfiles,
  openDeviceStore,
  wipeAllDeviceCopies,
} from './store.ts';

/** The limit of the `device.open` request (design 2.11). */
export const BOOT_OPEN_TIMEOUT_MS = 2000;
/** The limit of the whole start from the copy: past it the start is today's. */
export const BOOT_DEADLINE_MS = 2500;
/**
 * How long after the answer of `device.open` a boot still shows the copy. The answer confirmed
 * the rows at that moment only: a client made later (the provider mounted again, perhaps after
 * another sign-in) gets nothing of it and starts as today. As long as the cache's own refresh
 * period (`POLL_MS`).
 */
export const BOOT_HYDRATE_MS = 30_000;
/** How long the confirmed `me` a boot hydrates counts as fresh (the runtime's poll period). */
const ME_FRESH_MS = 30_000;
/** A page has settled when no query has been fetching for this long (design 2.12). */
export const LAST_SCREEN_SETTLE_MS = 1000;
/** Without `requestIdleCallback`, the other entries are restored after this long. */
const IDLE_FALLBACK_MS = 300;
/** The app's configuration query (apps/client `configQuery`); the last screen always names it. */
const CONFIG_KEY = ['config'] as const;
/** The feature without which nothing is written. */
const DEVICE_FEATURE = 'device.copy';

type DeviceOpen = ContractRouterClient<TenantContract>['device']['open'];
/** The answer of `device.open`. */
export type DeviceOpenAnswer = Awaited<ReturnType<DeviceOpen>>;
/** The `me` of that answer: exactly what `me.get` answers. */
export type DeviceMe = DeviceOpenAnswer['me'];

export interface BootDeviceOptions {
  /** `api.device.open`. */
  open(input: { storeId: string | null; index: Sealed | null }): Promise<DeviceOpenAnswer>;
  /** The limit of `open`; on a time-out the profile is kept for the next start. */
  timeoutMs?: number;
  /** The limit of everything `bootDevice` does. */
  deadlineMs?: number;
}

/** A start from the device copy, after `device.open` confirmed it. */
export interface DeviceBoot {
  /** The answer's `me`. */
  me: DeviceMe;
  /**
   * The stored `['config']` answer, only when it was stored under the `permissionsVersion` and
   * `configVersion` of `me` and the stored `me.features` equal the answer's; otherwise null.
   */
  config: unknown | null;
  /** The public branding of the profile. */
  branding: Branding | null;
  /** The whole answer of `device.open` (its `types`, `checkedAt`). */
  answer: DeviceOpenAnswer;
  /** The store of the profile, its key set. */
  store: DeviceStore;
  /** The rules `persistQueries` writes `client`'s answers by (for a client the app owns). */
  rules(client: QueryClient): PersistRules;
  /**
   * Sets `ME_KEY` and the confirmed rows of the last screen into `client` now, the other entries
   * when the browser is idle. Once per client, and only within `BOOT_HYDRATE_MS` of the answer:
   * later it sets nothing at all.
   */
  hydrate(client: QueryClient): void;
  /** Starts writing `client`'s answers and the last screen; returns the function that stops both. */
  attach(client: QueryClient): () => void;
  /**
   * Resolves once the first screen from the copy is drawn: a component reads a key `hydrate` set
   * from the last screen. At once when `hydrate` set no such key; at the latest `BOOT_DEADLINE_MS`
   * after `hydrate` (or after this call, before any `hydrate`). The app's background re-reads wait
   * for it, so that nothing is asked before the stored rows are on screen. Never rejects.
   */
  drawn(): Promise<void>;
  /**
   * Applies a new `me` answer of the profile's user while the app runs (design 2.9): without
   * `device.copy`, or in a support session, the profile is wiped and nothing is written any more;
   * under a new `permissionsVersion` or `configVersion` the entries stored under the old ones are
   * dropped and the index is written again. From then on only clients whose `me` carries the new
   * versions write. A `me` of another user or tenant changes nothing (the next start decides).
   * Never rejects.
   */
  follow(me: DeviceMe): Promise<void>;
  /** Stops every `attach` and deletes the profile and its entries. */
  wipe(): Promise<void>;
}

const TIMED_OUT = Symbol('timed out');

/** Codes after which the copy is kept for the next start: nothing was said against it. */
const SERVER_CODES = new Set([
  'INTERNAL_SERVER_ERROR',
  'NOT_IMPLEMENTED',
  'BAD_GATEWAY',
  'SERVICE_UNAVAILABLE',
  'GATEWAY_TIMEOUT',
]);

/**
 * True when a failed `device.open` leaves the profile for the next start: a network error (no
 * API code), a 5xx answer, or `TENANT_LOCKED`. Any other refusal (`UNAUTHENTICATED`, `FORBIDDEN`,
 * `NOT_FOUND`, `VALIDATION` such as `index_too_large`, …) wipes it. The app's re-check of the
 * tenant's mode while it is open follows the same rule.
 */
export function keepsProfile(error: unknown): boolean {
  if (error === TIMED_OUT) return true;
  const { code, status } = (error ?? {}) as { code?: unknown; status?: unknown };
  if (typeof status === 'number' && status >= 500) return true;
  if (typeof code !== 'string') return true;
  return code === 'TENANT_LOCKED' || SERVER_CODES.has(code);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(TIMED_OUT), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

function isAnswer(value: unknown): value is DeviceOpenAnswer {
  if (typeof value !== 'object' || value === null) return false;
  const a = value as Partial<DeviceOpenAnswer>;
  return (
    (a.mode === 'device' || a.mode === 'memory') &&
    typeof a.me?.tenant?.id === 'string' &&
    typeof a.me.user?.id === 'string' &&
    Array.isArray(a.me.features) &&
    Array.isArray(a.types) &&
    Array.isArray(a.same) &&
    Array.isArray(a.changed)
  );
}

const idOf = (typeId: string, id: string) => JSON.stringify([typeId, id]);

const versionsOf = (me: DeviceMe) => ({
  permissionsVersion: me.permissionsVersion,
  configVersion: me.configVersion,
});

type Versions = ReturnType<typeof versionsOf>;

const sameVersions = (a: Versions, b: Versions) =>
  a.permissionsVersion === b.permissionsVersion && a.configVersion === b.configVersion;

/** False for a `me` under which nothing is kept: without `device.copy`, or a support session. */
const keepsCopy = (me: DeviceMe) =>
  Array.isArray(me.features) && me.features.includes(DEVICE_FEATURE) && me.support == null;

const sameFeatures = (a: readonly string[], b: readonly string[]) =>
  JSON.stringify([...new Set(a)].sort()) === JSON.stringify([...new Set(b)].sort());

function isItem(item: unknown): item is IndexItem {
  if (typeof item !== 'object' || item === null) return false;
  const { t, i, v } = item as Record<string, unknown>;
  return typeof t === 'string' && typeof i === 'string' && Number.isInteger(v);
}

/** The version the sealed index carried for each (type, id); empty when there is none. */
async function sentVersions(key: CryptoKey, index: Sealed | null): Promise<Map<string, number>> {
  const sent = new Map<string, number>();
  if (!index) return sent;
  const opened = (await unseal(key, index, DEVICE_INDEX_AAD)) as { items?: unknown } | null;
  const items = Array.isArray(opened?.items) ? opened.items : [];
  for (const item of items) if (isItem(item)) sent.set(idOf(item.t, item.i), item.v);
  return sent;
}

/** What a boot is made of. */
interface BootParts {
  answer: DeviceOpenAnswer & { storeId: string; key: string };
  store: DeviceStore;
  branding: Branding | null;
  config: unknown | null;
  /** The confirmed-or-not entries of the last screen, in its order. */
  screen: LoadedEntry[];
  /** The index the answer was given for. */
  sent: Map<string, number>;
  /** False when there is nothing more to restore (a new or emptied profile). */
  rest: boolean;
}

/**
 * Starts from the device copy: null for today's start (no profile, a time-out, an error, mode
 * `memory`, or anything past `deadlineMs`).
 */
export async function bootDevice({
  open,
  timeoutMs = BOOT_OPEN_TIMEOUT_MS,
  deadlineMs = BOOT_DEADLINE_MS,
}: BootDeviceOptions): Promise<DeviceBoot | null> {
  if (typeof indexedDB === 'undefined' || typeof crypto === 'undefined' || !crypto.subtle) {
    return null;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), deadlineMs);
  });
  const work = startFromCopy(open, timeoutMs).catch(() => null);
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

async function startFromCopy(
  open: BootDeviceOptions['open'],
  timeoutMs: number,
): Promise<DeviceBoot | null> {
  const rows = await listDeviceProfiles();
  if (rows.length === 0) return null;
  // One profile per address: the most recently used one is kept.
  const row = [...rows].sort((a, b) => (a.usedAt < b.usedAt ? 1 : a.usedAt > b.usedAt ? -1 : 0))[0];
  if (!row) return null;
  const store = await openDeviceStore(row.profile);
  if (rows.length > 1) await store.dropOtherProfiles();
  if (row.format !== DEVICE_FORMAT) {
    await store.wipe();
    return null;
  }

  let answer: unknown;
  try {
    answer = await withTimeout(open({ storeId: row.storeId, index: row.index }), timeoutMs);
  } catch (error) {
    if (!keepsProfile(error)) await store.wipe();
    return null;
  }
  if (!isAnswer(answer)) return null;
  if (answer.mode === 'memory') {
    await wipeAllDeviceCopies();
    return null;
  }
  const { key: rawKey, storeId } = answer;
  if (!rawKey || !storeId) return null;
  const confirmed = { ...answer, key: rawKey, storeId };
  const me = answer.me;

  const profile = `${me.tenant.id}:${me.user.id}`;
  if (profile !== row.profile) {
    // Another user or tenant: that profile goes, this one starts empty.
    await store.wipe();
    return startProfile(confirmed);
  }

  const key = await importDeviceKey(rawKey);
  store.setKey(key);
  if (answer.fresh || storeId !== row.storeId) {
    await store.wipe();
    await store.setProfile({ storeId, branding: row.branding });
    return makeBoot(emptyParts(confirmed, store, row.branding));
  }

  const sent = await sentVersions(key, row.index);
  // Entries stored under other versions are shown to nobody (design 2.9).
  await store.dropVersions(versionsOf(me));
  await store.setProfile({ storeId, branding: row.branding });
  const screen = await store.load('lastScreen');
  return makeBoot({
    answer: confirmed,
    store,
    branding: row.branding,
    config: storedConfig(screen, me),
    screen,
    sent,
    rest: true,
  });
}

/**
 * The boot of the profile of `answer`'s user with nothing to hydrate. The one profile of the
 * address is this one from now on; a row it already has under another store id is emptied
 * (`setProfile`), one under the same store id keeps its entries, which are shown to nobody before
 * the next start re-checked them.
 */
async function startProfile(answer: BootParts['answer']): Promise<DeviceBoot> {
  const me = answer.me;
  const store = await openDeviceStore(
    `${me.tenant.id}:${me.user.id}`,
    await importDeviceKey(answer.key),
  );
  const branding = (await store.profile())?.branding ?? null;
  await store.setProfile({ storeId: answer.storeId, branding });
  await store.dropOtherProfiles();
  return makeBoot(emptyParts(answer, store, branding));
}

/**
 * The start of a browser that holds no copy to show (design 2.11, "Without a profile"): the boot
 * of the profile `<tenant id>:<user id>` of `answer`, which the caller got from
 * `open({ storeId: null, index: null })` once `me` listed `device.copy`. Nothing is hydrated;
 * `attach` starts writing, and `store` and `rules` serve the app's own client. Null for today's
 * way of working: in mode `memory` (every copy is wiped), and when IndexedDB or Web Crypto are
 * missing or fail. It never throws; the caller runs it in the background and sets its own limit.
 */
export async function bootWithoutCopy(answer: DeviceOpenAnswer): Promise<DeviceBoot | null> {
  if (typeof indexedDB === 'undefined' || typeof crypto === 'undefined' || !crypto.subtle) {
    return null;
  }
  try {
    if (!isAnswer(answer)) return null;
    if (answer.mode === 'memory') {
      await wipeAllDeviceCopies();
      return null;
    }
    const { key, storeId } = answer;
    if (!key || !storeId) return null;
    return await startProfile({ ...answer, key, storeId });
  } catch {
    return null;
  }
}

function emptyParts(
  answer: BootParts['answer'],
  store: DeviceStore,
  branding: Branding | null,
): BootParts {
  return { answer, store, branding, config: null, screen: [], sent: new Map(), rest: false };
}

const underVersions = (entry: LoadedEntry, me: DeviceMe) =>
  entry.permissionsVersion === me.permissionsVersion && entry.configVersion === me.configVersion;

/**
 * The stored configuration, when it was stored under both versions of `me` and the stored `me`
 * names the same features: the resolved configuration also drops pages by feature, and a change
 * of features moves neither version.
 */
function storedConfig(entries: LoadedEntry[], me: DeviceMe): unknown | null {
  const config = entries.find((e) => e.kind === 'config' && underVersions(e, me));
  const storedMe = entries.find((e) => e.kind === 'me' && underVersions(e, me));
  if (!config || !storedMe) return null;
  const features = (storedMe.value as { features?: unknown } | null)?.features;
  if (!Array.isArray(features) || !features.every((f) => typeof f === 'string')) return null;
  return sameFeatures(features, me.features) ? config.value : null;
}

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

const currentPath = (): string | null =>
  typeof location === 'undefined' ? null : location.pathname + location.search;

function makeBoot(parts: BootParts): DeviceBoot {
  const { answer, store, sent } = parts;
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
   * that came back `changed` takes the returned row; every other row goes.
   */
  const checked = (entry: LoadedEntry): unknown | undefined => {
    const typeId = entry.typeId;
    if (typeId === null || !underVersions(entry, me)) return undefined;
    if (!isRecordsKey(entry.queryKey, typeId) || entry.queryKey[3] !== entry.kind) return undefined;
    const type = types.get(typeId);
    if (!type || type.digest !== entry.digest) return undefined;
    const held = new Map<string, number>();
    for (const item of entry.items) if (item.t === typeId) held.set(item.i, item.v);
    const kept = (id: string, version: number | undefined) =>
      version !== undefined &&
      held.get(id) === version &&
      same.has(idOf(typeId, id)) &&
      sent.get(idOf(typeId, id)) === version;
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
      const data = checked(entry);
      if (data === undefined) {
        gone.push(entry.queryKey);
        continue;
      }
      // Marked with the time it was stored, so a visible query is read again at once; a time
      // ahead of this clock (it was set back since) counts as now.
      const storedAt = Date.parse(entry.storedAt);
      const updatedAt = Number.isFinite(storedAt) ? Math.min(storedAt, Date.now()) : 0;
      client.setQueryData(entry.queryKey, data, { updatedAt });
      const hash = client
        .getQueryCache()
        .find({ queryKey: entry.queryKey, exact: true })?.queryHash;
      if (hash) set.add(hash);
    }
    // An entry that shows nothing would only be sent and dropped again at the next start.
    if (gone.length > 0) void store.drop(gone).catch(() => undefined);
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

  const wipe = async () => {
    wiped = true;
    screen = [];
    for (const stop of [...stops]) stop();
    await store.wipe();
  };

  const follow = (next: DeviceMe): Promise<void> => {
    if (wiped || typeof next !== 'object' || next === null) return Promise.resolve();
    // Another user or tenant: that is the next start's to decide; nothing of theirs is written.
    if (next.tenant?.id !== me.tenant.id || next.user?.id !== me.user.id) return Promise.resolve();
    if (!keepsCopy(next)) return wipe().catch(() => undefined);
    const versions = versionsOf(next);
    if (sameVersions(versions, followed)) return following;
    followed = versions;
    following = following
      .then(async () => {
        if (wiped) return;
        await store.dropVersions(versions);
        await store.writeIndex();
      })
      .catch(() => undefined);
    return following;
  };

  return {
    me,
    config: parts.config,
    branding: parts.branding,
    answer,
    store,
    rules,
    follow,
    wipe,

    hydrate(client) {
      if (wiped || hydrated.has(client)) return;
      hydrated.add(client);
      // Confirmed for the start only: a client made later would be shown rows (and a `me`) that
      // nothing has checked since, perhaps to another user of this tenant.
      if (expired()) {
        screen = [];
        drawnDone();
        return;
      }
      // The `me` of the answer counts as fresh for `ME_FRESH_MS` from the moment it was confirmed
      // (a client made later does not get that time again): it is read again at the client's
      // next poll, not by each component that mounts before the first screen is drawn.
      client.setQueryData(ME_KEY, me, { updatedAt: confirmedAt });
      client.setQueryDefaults(ME_KEY, { staleTime: ME_FRESH_MS });
      watchDrawn(client, apply(client, screen));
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
      const stopWriting = persistQueries(client, store, rules(client));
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
