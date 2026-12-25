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
// `bootWithoutCopy` is the start of a browser that holds no copy yet. The one start that shows the
// copy without that answer is the option `offline` (boot-offline.ts; docs/design/part-21.md 2.15):
// asked for only when the browser says offline or `device.open` gave no answer. The code of a
// running boot (live.ts, with persist.ts) is not part of the first load: it is fetched once a
// profile exists, while `device.open` is on its way, and a boot is handed out only once it is there.
import type { TenantContract } from '@erp/api-contract';
import type { ContractRouterClient } from '@orpc/contract';
import type { QueryClient } from '@tanstack/react-query';
import { errorCodeOf } from '../data/errors.ts';
import { wipeOnFormat, wipeOnRefusal, wipeOtherProfiles } from '../offline-app/wipe.ts';
import { importDeviceKey, unseal } from './crypto.ts';
import {
  type Branding,
  DEVICE_FORMAT,
  DEVICE_INDEX_AAD,
  type DeviceProfileRow,
  type IndexItem,
  type Sealed,
} from './format.ts';
import type { PersistRules } from './persist.ts';
import {
  type DeviceStore,
  type LoadedEntry,
  listDeviceProfiles,
  openDeviceStore,
  wipeAllDeviceCopies,
} from './store.ts';

type LiveModule = typeof import('./live.ts');
let liveLoading: Promise<LiveModule | null> | null = null;

/**
 * Loads the code of a running boot (live.ts: `hydrate`, writing with persist.ts, `follow`,
 * `wipe`) once; it stays out of the shell's first load (K6) and is fetched while `device.open` is
 * on its way. Resolves to null when it cannot be loaded (then the start is today's); the next call
 * tries again.
 */
function loadLive(): Promise<LiveModule | null> {
  liveLoading ??= import('./live.ts').then(
    (module) => module,
    () => {
      liveLoading = null;
      return null;
    },
  );
  return liveLoading;
}

/** The boot of `parts`, once the code of a running boot is loaded; null when it cannot be. */
export async function makeBoot(parts: BootParts): Promise<DeviceBoot | null> {
  const live = await loadLive();
  return live ? live.makeBoot(parts) : null;
}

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
/** A page has settled when no query has been fetching for this long (design 2.12). */
export const LAST_SCREEN_SETTLE_MS = 1000;
/** The feature without which nothing is written. */
export const DEVICE_FEATURE = 'device.copy';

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
  /**
   * The start without a connection (`bootOffline`; docs/design/part-21.md 2.15): used when the
   * browser says offline (`open` is not called when it gives a boot; when it gives null, `open` is
   * asked all the same) and when `open` gave no answer within its limit. Without it such a start is
   * today's.
   */
  offline?: () => Promise<OfflineBoot | null>;
}

/** A start from the device copy, after `device.open` confirmed it (but see `offline`). */
export interface DeviceBoot {
  /**
   * True for a start the server did not confirm (`OfflineBoot`): `me`, the configuration and the
   * rows are what this device stored, `hydrate` shows only the last screen and only while the
   * offline window is open, and `answer` holds no key, no types and no checked id.
   */
  readonly offline?: true;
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
  /**
   * Starts writing `client`'s answers by `rules(client)` (`persistQueries`); returns the function
   * that stops it.
   */
  persist(client: QueryClient): () => void;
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
   * Applies a new `me` answer while the app runs (design 2.9): of another user or tenant, without
   * `device.copy`, or in a support session, the profile is wiped and nothing is written any more;
   * with other features the stored configuration is dropped; under a new `permissionsVersion` or
   * `configVersion` the entries stored under the old ones are dropped and the index is written
   * again. From then on only clients whose `me` carries the new versions write. Never rejects.
   */
  follow(me: DeviceMe): Promise<void>;
  /** True once the profile was wiped (`wipe`, or by `follow`): nothing is written any more. */
  readonly wiped: boolean;
  /** Stops every `attach` and deletes the profile and its entries. */
  wipe(): Promise<void>;
}

/** A start without a connection: never to be treated as confirmed by the server. */
export type OfflineBoot = DeviceBoot & {
  readonly offline: true;
  /** When the server last re-checked this device's copy (UTC ISO). */
  readonly checkedAt: string;
};

const TIMED_OUT = Symbol('timed out');

/** Codes after which the copy is kept for the next start: nothing was said against it. */
const SERVER_CODES = new Set([
  'INTERNAL_SERVER_ERROR',
  'NOT_IMPLEMENTED',
  'BAD_GATEWAY',
  'SERVICE_UNAVAILABLE',
  'GATEWAY_TIMEOUT',
  // The workspace's database is being moved or restored (docs/design/part-30.md 2.4).
  'TENANT_MOVING',
]);

/**
 * True when a failed `device.open` leaves the profile for the next start: a network error (no
 * API code), a 5xx answer (`TENANT_MOVING` and `SERVICE_UNAVAILABLE` are two), a rate limit (429), or
 * `TENANT_LOCKED`. Any other refusal (`UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`,
 * `NETWORK_NOT_ALLOWED`, `VALIDATION` such as `index_too_large`, …) wipes it. The app's re-check of
 * the tenant's mode while it is open follows the same rule.
 */
export function keepsProfile(error: unknown): boolean {
  if (error === TIMED_OUT) return true;
  const { code, status } = (error ?? {}) as { code?: unknown; status?: unknown };
  if (typeof status === 'number' && (status >= 500 || status === 429)) return true;
  if (typeof code !== 'string') return true;
  return code === 'TENANT_LOCKED' || SERVER_CODES.has(code);
}

/**
 * The codes by which the server refuses the user or the tenant: no member any more, a closed tenant
 * or no device copy in it, a sign-in that is not complete, a network the workspace does not allow
 * (its list is there so that its data is not read from elsewhere). One more such code is one entry
 * here.
 */
const USER_REFUSALS: ReadonlySet<unknown> = new Set([
  'FORBIDDEN',
  'NOT_FOUND',
  'SIGNIN_REQUIRED',
  'NETWORK_NOT_ALLOWED',
]);

/**
 * True when a failed `device.open` is the server's own refusal of the user: only then the working
 * sets and the `wrap` go too (`wipeOnRefusal`; docs/design/part-21.md 2.16). The server's refusals
 * carry `defined`; the page of a filter or a proxy, which the API client names by its status, does
 * not. `REFRESH_REQUIRED` and `VALIDATION` say nothing against the user. `UNAUTHENTICATED` has a wipe
 * of its own (`wipeOnUnauthenticated`). The app's re-check of the tenant's mode asks this too.
 */
export function refusesUser(error: unknown): boolean {
  const { code, defined } = (error ?? {}) as { code?: unknown; defined?: unknown };
  return defined === true && USER_REFUSALS.has(code);
}

/** True when a failed `device.open` got no answer at all: a time-out or a network error. */
const gaveNoAnswer = (error: unknown): boolean =>
  error === TIMED_OUT ||
  (errorCodeOf(error) === undefined &&
    typeof (error as { status?: unknown } | null)?.status !== 'number');

const browserOffline = (): boolean =>
  typeof navigator !== 'undefined' && navigator.onLine === false;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(TIMED_OUT), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

export function isAnswer(value: unknown): value is DeviceOpenAnswer {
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

export const idOf = (typeId: string, id: string) => JSON.stringify([typeId, id]);

export const versionsOf = (me: DeviceMe) => ({
  permissionsVersion: me.permissionsVersion,
  configVersion: me.configVersion,
});

export type Versions = ReturnType<typeof versionsOf>;

export const sameVersions = (a: Versions, b: Versions) =>
  a.permissionsVersion === b.permissionsVersion && a.configVersion === b.configVersion;

/** False for a `me` under which nothing is kept: without `device.copy`, or a support session. */
export const keepsCopy = (me: DeviceMe) =>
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
export interface BootParts {
  answer: DeviceOpenAnswer & { storeId: string };
  store: DeviceStore;
  branding: Branding | null;
  config: unknown | null;
  /** The confirmed-or-not entries of the last screen, in its order. */
  screen: LoadedEntry[];
  /** The index the answer was given for. */
  sent: Map<string, number>;
  /** False when there is nothing more to restore (a new or emptied profile). */
  rest: boolean;
  /**
   * Set for a start without a connection: `screen` is shown although nothing re-checked it, only
   * while `open()` says that the offline window is open.
   */
  offline?: { open(): boolean };
}

/** An answer of `device.open` in mode `device`. */
type OpenedAnswer = BootParts['answer'] & { key: string };

/** The one profile of the address: the most recently used of `rows`. */
export const latestProfile = (rows: readonly DeviceProfileRow[]): DeviceProfileRow | undefined =>
  [...rows].sort((a, b) => (a.usedAt < b.usedAt ? 1 : a.usedAt > b.usedAt ? -1 : 0))[0];

/**
 * Starts from the device copy: null for today's start (no profile, a time-out, an error, mode
 * `memory`, or anything past `deadlineMs`). With `offline`, the start without a connection takes the
 * place of a request the browser cannot make, or that got no answer, within the same deadline.
 */
export async function bootDevice({
  open,
  timeoutMs = BOOT_OPEN_TIMEOUT_MS,
  deadlineMs = BOOT_DEADLINE_MS,
  offline,
}: BootDeviceOptions): Promise<DeviceBoot | null> {
  if (typeof indexedDB === 'undefined' || typeof crypto === 'undefined' || !crypto.subtle) {
    return null;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), deadlineMs);
  });
  const work = startFromCopy(open, timeoutMs, offline).catch(() => null);
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

async function startFromCopy(
  open: BootDeviceOptions['open'],
  timeoutMs: number,
  offline: BootDeviceOptions['offline'],
): Promise<DeviceBoot | null> {
  const rows = await listDeviceProfiles();
  if (rows.length === 0) return null;
  // A profile exists: the code of a running boot is fetched while `device.open` is on its way.
  void loadLive();
  // One profile per address: the most recently used one is kept.
  const row = latestProfile(rows);
  if (!row) return null;
  const store = await openDeviceStore(row.profile);
  if (rows.length > 1) await store.dropOtherProfiles();
  if (row.format !== DEVICE_FORMAT) {
    await store.wipe();
    await wipeOnFormat(row.profile);
    return null;
  }
  // The browser may say offline although the server answers (a virtual machine, some VPNs): only a
  // start that the offline grant opens takes the place of `device.open`. Without one it is asked as
  // ever, and a request that really cannot be made fails at once.
  let mayStartOffline = offline;
  if (offline && browserOffline()) {
    const boot = await offline();
    if (boot) return boot;
    mayStartOffline = undefined;
  }

  let answer: unknown;
  try {
    answer = await withTimeout(open({ storeId: row.storeId, index: row.index }), timeoutMs);
  } catch (error) {
    if (!keepsProfile(error)) {
      // What the copy opened with goes too (docs/design/part-21.md 2.16): no `offline.check` is
      // answered for a user the server refuses, so nothing else would ever take it away. It goes
      // first: after a wipe that failed or was interrupted the profile row is still there, and the
      // next start asks again.
      if (refusesUser(error)) await wipeOnRefusal(row.profile);
      await store.wipe();
    } else if (mayStartOffline && gaveNoAnswer(error)) return mayStartOffline();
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
  // In the background: nothing of another profile is ever read by this start.
  void wipeOtherProfiles(profile, Date.now()).catch(() => undefined);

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
 * address is this one from now on; a row it already has under another store id is wiped (the
 * entries of another session), one under the same store id keeps its entries, which are shown to
 * nobody before the next start re-checked them.
 */
async function startProfile(answer: OpenedAnswer): Promise<DeviceBoot | null> {
  const me = answer.me;
  void loadLive();
  const store = await openDeviceStore(
    `${me.tenant.id}:${me.user.id}`,
    await importDeviceKey(answer.key),
  );
  const row = await store.profile();
  // Entries of another session (design 2.9): wiped first, so that they go when IndexedDB fails too.
  if (row && row.storeId !== answer.storeId) await store.wipe();
  const branding = row?.branding ?? null;
  await store.setProfile({ storeId: answer.storeId, branding });
  await store.dropOtherProfiles();
  await wipeOtherProfiles(store.name, Date.now());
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

export const underVersions = (entry: LoadedEntry, me: DeviceMe) =>
  entry.permissionsVersion === me.permissionsVersion && entry.configVersion === me.configVersion;

/**
 * The stored configuration, when it was stored under both versions of `me` and the stored `me`
 * names the same features: the resolved configuration also drops pages by feature, and a change
 * of features moves neither version.
 */
export function storedConfig(entries: LoadedEntry[], me: DeviceMe): unknown | null {
  const config = entries.find((e) => e.kind === 'config' && underVersions(e, me));
  const storedMe = entries.find((e) => e.kind === 'me' && underVersions(e, me));
  if (!config || !storedMe) return null;
  const features = (storedMe.value as { features?: unknown } | null)?.features;
  if (!Array.isArray(features) || !features.every((f) => typeof f === 'string')) return null;
  return sameFeatures(features, me.features) ? config.value : null;
}
