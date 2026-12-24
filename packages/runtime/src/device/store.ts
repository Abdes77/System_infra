// The store of one device profile (docs/design/part-13.md 2.4, 2.9, 2.12, section 3, 4.1): its
// row in `profiles` and its rows in `entries` of the IndexedDB database `erp-device`. Every entry
// is sealed with the page's in-memory key under an opaque random handle; the query key, the index
// items, the type digest and the value are only inside the sealed payload `{ k, items, d, value }`.
// The store keeps in memory which handle holds which query key, learnt from what it sealed or
// unsealed, and runs its operations one after another in the order they were called, because each
// writes by that memory. Nothing here logs and nothing is written outside IndexedDB.
//
// One session per store. The device key belongs to the session its `storeId` names, and the same
// user may sign in again in another tab while an older page is still open: the profile's name stays,
// its store id and key change. A store therefore writes, and deletes what its key does not open,
// only while the profile still is of its own session; an older page leaves the newer copy alone.
import { hashKey } from '@tanstack/react-query';
import { DEVICE_ENTRY_AAD, seal, toBase64url, unseal } from './crypto.ts';
import {
  type Branding,
  DEVICE_CAP_BYTES,
  DEVICE_DB,
  DEVICE_DB_VERSION,
  DEVICE_ENTRY_MAX_BYTES,
  DEVICE_FORMAT,
  DEVICE_INDEX_AAD,
  DEVICE_INDEX_MAX,
  DEVICE_INDEX_TYPES_MAX,
  type DeviceEntryRow,
  type DeviceProfileRow,
  type EntryKind,
  type IndexItem,
  OFFLINE_STORE,
  QUEUE_STORE,
  ROWS_STORE,
  type Sealed,
  WORKSETS_STORE,
} from './format.ts';
import { openDb, req, transact, walk, walkKeys } from './idb.ts';

const PROFILES = 'profiles';
const ENTRIES = 'entries';
const BY_USE = 'byUse';
const HANDLE_BYTES = 16;
const SCREEN_AAD = 'erp-device-last-screen-v1';

/** A stored entry, unsealed. */
export interface LoadedEntry {
  queryKey: unknown[];
  kind: EntryKind;
  typeId: string | null;
  value: unknown;
  items: IndexItem[];
  digest: string | null;
  storedAt: string;
  usedAt: string;
  permissionsVersion: number;
  configVersion: number;
}

/** What `put` stores beside the value. */
export interface EntryVersions {
  permissionsVersion: number;
  configVersion: number;
  items: IndexItem[];
  digest: string | null;
}

/** The page the user saw last: its path and the query keys it used. */
export interface LastScreen {
  path: string;
  keys: unknown[][];
}

/** The device copy of one profile (`<tenant id>:<user id>`). */
export interface DeviceStore {
  readonly name: string;
  /** The key that seals and unseals; the methods that need one throw without it. */
  setKey(key: CryptoKey): void;
  profile(): Promise<DeviceProfileRow | null>;
  /** Creates or replaces the profile row; a new `storeId` empties the entries. */
  setProfile(p: { storeId: string; branding: Branding | null }): Promise<void>;
  setBranding(branding: Branding | null): Promise<void>;
  /** Unseals the entries (all, the last screen's, or the others); one that does not open is deleted. */
  load(part?: 'lastScreen' | 'rest'): Promise<LoadedEntry[]>;
  /** Unseals the entry stored under `queryKey`, or null; its versions are the caller's to check. */
  read(queryKey: readonly unknown[]): Promise<LoadedEntry | null>;
  /** Stores `value` under `queryKey`; false (and the older entry removed) when it is too large. */
  put(
    queryKey: readonly unknown[],
    kind: EntryKind,
    typeId: string | null,
    value: unknown,
    versions: EntryVersions,
  ): Promise<boolean>;
  drop(queryKeys: readonly (readonly unknown[])[]): Promise<void>;
  dropType(typeId: string): Promise<void>;
  /** Deletes the entries stored under other versions than `keep`. */
  dropVersions(keep: { permissionsVersion: number; configVersion: number }): Promise<void>;
  touch(queryKeys: readonly (readonly unknown[])[]): Promise<void>;
  /** Deletes every other profile and its entries: one profile per address is kept. */
  dropOtherProfiles(): Promise<void>;
  wipe(): Promise<void>;
  /** Deletes the least recently used entries until the profile holds at most `capBytes`. */
  evict(capBytes?: number): Promise<void>;
  writeIndex(): Promise<IndexItem[]>;
  writeLastScreen(screen: LastScreen): Promise<void>;
  lastScreen(): Promise<LastScreen | null>;
}

let connection: Promise<IDBDatabase> | null = null;

function upgrade(db: IDBDatabase, oldVersion: number): void {
  if (oldVersion < 1) {
    db.createObjectStore(PROFILES, { keyPath: 'profile' });
    const entries = db.createObjectStore(ENTRIES, { keyPath: ['profile', 'key'] });
    entries.createIndex(BY_USE, ['profile', 'usedAt']);
  }
  // Part 21 (docs/design/part-21.md 3.2): four stores beside T13A's, whose rows stay as they are.
  if (oldVersion < 2) {
    db.createObjectStore(OFFLINE_STORE, { keyPath: 'profile' });
    db.createObjectStore(QUEUE_STORE, { keyPath: ['profile', 'seq'] });
    db.createObjectStore(WORKSETS_STORE, { keyPath: ['profile', 'typeId'] });
    db.createObjectStore(ROWS_STORE, { keyPath: ['profile', 'typeId', 'chunk'] });
  }
}

/**
 * The page's one connection to `erp-device`, opened on first use. The offline modules
 * (`src/offline-app`) use it too: a page never opens a second one.
 */
export function deviceDatabase(): Promise<IDBDatabase> {
  return database();
}

/** The page's one connection to `erp-device`, opened on first use. */
function database(): Promise<IDBDatabase> {
  if (!connection) {
    const opening = openDb(DEVICE_DB, DEVICE_DB_VERSION, upgrade).then(
      (db) => {
        // A newer version opened in another tab (part 21), or the browser closed it: let go.
        db.onversionchange = () => {
          db.close();
          if (connection === opening) connection = null;
        };
        db.onclose = () => {
          if (connection === opening) connection = null;
        };
        return db;
      },
      (error: unknown) => {
        if (connection === opening) connection = null;
        throw error;
      },
    );
    connection = opening;
  }
  return connection;
}

/** Every row of `profile` in `entries` or in the index `byUse`: `[profile]` up to `[profile, []]`. */
export function rangeOf(profile: string): IDBKeyRange {
  return IDBKeyRange.bound([profile], [profile, []]);
}

let lastStamp = 0;
/** Now, UTC; strictly later than the last stamp of this page so that the use order is exact. */
function stamp(): string {
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  return new Date(lastStamp).toISOString();
}

function newHandle(): string {
  return toBase64url(crypto.getRandomValues(new Uint8Array(HANDLE_BYTES)));
}

function rowBytes(row: DeviceEntryRow): number {
  return new TextEncoder().encode(JSON.stringify(row)).length;
}

function entryContext(profile: string, handle: string): string {
  return `${DEVICE_ENTRY_AAD}|${profile}|${handle}`;
}

function isItem(item: unknown): item is IndexItem {
  if (typeof item !== 'object' || item === null) return false;
  const { t, i, v } = item as Record<string, unknown>;
  return (
    typeof t === 'string' && typeof i === 'string' && Number.isInteger(v) && (v as number) >= 0
  );
}

function isQueryKey(key: unknown): key is unknown[] {
  return Array.isArray(key);
}

/** The items as the index holds them: exactly `{ t, i, v }`; anything else is a caller's error. */
function cleanItems(items: readonly unknown[]): IndexItem[] {
  return items.map((item) => {
    if (!isItem(item)) throw new TypeError('DeviceStore.put: an index item is not { t, i, v }.');
    return { t: item.t, i: item.i, v: item.v };
  });
}

interface Payload {
  k: unknown[];
  items: IndexItem[];
  d: string | null;
  value: unknown;
}

function asPayload(value: unknown): Payload | null {
  if (typeof value !== 'object' || value === null) return null;
  const { k, items, d } = value as Record<string, unknown>;
  if (!isQueryKey(k) || !Array.isArray(items) || !items.every(isItem)) return null;
  if (d !== null && typeof d !== 'string') return null;
  return value as Payload;
}

interface ScreenPayload extends LastScreen {
  handles: string[];
}

function asScreen(value: unknown): ScreenPayload | null {
  if (typeof value !== 'object' || value === null) return null;
  const { path, keys, handles } = value as Record<string, unknown>;
  if (typeof path !== 'string' || !Array.isArray(keys) || !keys.every(isQueryKey)) return null;
  if (!Array.isArray(handles) || !handles.every((h) => typeof h === 'string')) return null;
  return { path, keys, handles };
}

/** What the store learnt of an entry it sealed or unsealed. */
interface Known {
  hash: string;
  items: IndexItem[];
  storedAt: string;
}

/** Every profile row of the database. */
export async function listDeviceProfiles(): Promise<DeviceProfileRow[]> {
  const db = await database();
  return transact(db, [PROFILES], 'readonly', (tx) =>
    req<DeviceProfileRow[]>(tx.objectStore(PROFILES).getAll()),
  );
}

/**
 * True when the device holds an offline grant of `profile` (without one: of anybody), whether or not
 * it still opens: what tells the app to load the code of offline use (`src/offline-app`), which
 * reads the grant itself.
 */
export async function hasOfflineGrant(profile?: string): Promise<boolean> {
  const db = await database();
  return transact(
    db,
    [OFFLINE_STORE],
    'readonly',
    async (tx) => (await req(tx.objectStore(OFFLINE_STORE).count(profile))) > 0,
  );
}

/**
 * Deletes the whole database: the wipe of last resort when IndexedDB refuses or fails the
 * transaction of a wipe, so that every trigger of design 2.9 still empties the copy. The page's
 * connection is closed first; another tab's closes on `versionchange`.
 */
async function deleteDatabase(): Promise<void> {
  const open = connection;
  connection = null;
  (await open?.catch(() => null))?.close();
  await req(indexedDB.deleteDatabase(DEVICE_DB));
}

/**
 * One wipe over `stores`, in one transaction. When IndexedDB refuses or fails it, the whole
 * database goes instead, the queue of unsent changes included: privacy before keeping work.
 */
export async function wipeStores(
  stores: string[],
  work: (tx: IDBTransaction) => Promise<unknown>,
): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  await database()
    .then((db) => transact(db, stores, 'readwrite', work))
    .catch(deleteDatabase);
}

/** Deletes every row of `stores`. */
export async function clearStores(tx: IDBTransaction, stores: string[]): Promise<void> {
  for (const store of stores) await req(tx.objectStore(store).clear());
}

/** T13A's two stores: the profiles and their entries. */
export const COPY_STORES = [PROFILES, ENTRIES];

/**
 * Deletes every profile and every entry of the database (tenant mode `memory`). What ends a
 * session empties more: `wipeOnSignOut` and `wipeOnUnauthenticated` (offline-app/wipe.ts).
 */
export function wipeAllDeviceCopies(): Promise<void> {
  return wipeStores(COPY_STORES, (tx) => clearStores(tx, COPY_STORES));
}

/** How `openDeviceStore` opens a store. */
export interface OpenStoreOptions {
  /** The session `key` is of; default: the stored profile's, as it is now. */
  storeId?: string;
  /** For a key nobody confirmed: what it does not open is left out, never deleted. */
  keepUnopened?: boolean;
}

function profileRow(db: IDBDatabase, name: string): Promise<DeviceProfileRow | null> {
  return transact(db, [PROFILES], 'readonly', async (tx) => {
    const row = await req<DeviceProfileRow | undefined>(tx.objectStore(PROFILES).get(name));
    return row ?? null;
  });
}

/**
 * The store of `profile` (`<tenant id>:<user id>`). A stored profile of another format than
 * `DEVICE_FORMAT` is wiped first.
 */
export async function openDeviceStore(
  profile: string,
  key?: CryptoKey,
  options: OpenStoreOptions = {},
): Promise<DeviceStore> {
  if (typeof profile !== 'string' || profile === '') {
    throw new TypeError('openDeviceStore: the profile name is empty.');
  }
  const db = await database();
  const row = await profileRow(db, profile);
  const store = createStore(db, profile, key ?? null, {
    storeId: row?.storeId ?? null,
    ...options,
  });
  if (row && row.format !== DEVICE_FORMAT) await store.wipe();
  return store;
}

function createStore(
  db: IDBDatabase,
  name: string,
  initialKey: CryptoKey | null,
  { storeId, keepUnopened = false }: { storeId: string | null; keepUnopened?: boolean },
): DeviceStore {
  let key = initialKey;
  /** The session this store is of; null until the profile exists. */
  let session = storeId;
  /** False for the profile of a later (or earlier) session: nothing of it is this store's. */
  const ours = (row: DeviceProfileRow): boolean => session === null || row.storeId === session;
  const known = new Map<string, Known>();
  const byHash = new Map<string, string>();
  /** The hashes of the last screen's query keys, as this page last wrote or read it. */
  let screenHashes = new Set<string>();

  // One operation at a time, in the order of the calls. Each reads what the store learnt and
  // writes by it, with awaits (sealing) in between: two that overlap would write two rows for one
  // query key, and a `drop` would miss the `put` called just before it.
  let tail: Promise<unknown> = Promise.resolve();
  const inTurn =
    <A extends unknown[], T>(op: (...args: A) => Promise<T>) =>
    (...args: A): Promise<T> => {
      const run = tail.then(() => op(...args));
      tail = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    };

  const needKey = (): CryptoKey => {
    if (!key) throw new Error('DeviceStore: no device key is set.');
    return key;
  };
  const forget = (handle: string) => {
    const entry = known.get(handle);
    if (entry && byHash.get(entry.hash) === handle) byHash.delete(entry.hash);
    known.delete(handle);
  };
  const forgetAll = () => {
    known.clear();
    byHash.clear();
    screenHashes = new Set();
  };
  /** A wipe or drop that IndexedDB fails deletes the whole database instead (design 2.9). */
  const orDeleteAll = (work: Promise<unknown>): Promise<void> =>
    work.then(
      () => undefined,
      () => {
        forgetAll();
        return deleteDatabase();
      },
    );

  /**
   * Runs `work` over both stores and adds `delta` (what it returns) to the profile's bytes; does
   * nothing to the profile of another session.
   */
  const change = (
    work: (entries: IDBObjectStore) => Promise<{ delta: number; used?: string }>,
  ): Promise<void> =>
    transact(db, [PROFILES, ENTRIES], 'readwrite', async (tx) => {
      const profiles = tx.objectStore(PROFILES);
      const row = await req<DeviceProfileRow | undefined>(profiles.get(name));
      if (row && !ours(row)) return;
      const { delta, used } = await work(tx.objectStore(ENTRIES));
      if (!row || (delta === 0 && !used)) return;
      row.bytes = Math.max(0, row.bytes + delta);
      if (used) row.usedAt = used;
      await req(profiles.put(row));
    });

  /** Deletes the rows of `handles`; with `ivs`, only a row still sealed with that IV. */
  const deleteRows = async (handles: string[], ivs?: Map<string, string>) => {
    if (handles.length === 0) return;
    await change(async (entries) => {
      let delta = 0;
      for (const handle of handles) {
        const row = await req<DeviceEntryRow | undefined>(entries.get([name, handle]));
        if (!row || (ivs && ivs.get(handle) !== row.sealed.iv)) continue;
        await req(entries.delete([name, handle]));
        delta -= row.bytes;
      }
      return { delta };
    });
    for (const handle of handles) forget(handle);
  };

  /** Deletes every row of this profile `matches` says yes to. */
  const deleteWhere = async (matches: (row: DeviceEntryRow) => boolean) => {
    const gone: string[] = [];
    await change(async (entries) => {
      let delta = 0;
      await walk(entries.openCursor(rangeOf(name)), (cursor) => {
        const row = cursor.value as DeviceEntryRow;
        if (matches(row)) {
          cursor.delete();
          delta -= row.bytes;
          gone.push(row.key);
        }
        return true;
      });
      return { delta };
    });
    for (const handle of gone) forget(handle);
  };

  const getRows = (handles: string[]): Promise<DeviceEntryRow[]> =>
    transact(db, [ENTRIES], 'readonly', async (tx) => {
      const entries = tx.objectStore(ENTRIES);
      const rows: DeviceEntryRow[] = [];
      for (const handle of handles) {
        const row = await req<DeviceEntryRow | undefined>(entries.get([name, handle]));
        if (row) rows.push(row);
      }
      return rows;
    });

  const allRows = (): Promise<DeviceEntryRow[]> =>
    transact(db, [ENTRIES], 'readonly', (tx) =>
      req<DeviceEntryRow[]>(tx.objectStore(ENTRIES).getAll(rangeOf(name))),
    );

  /**
   * Unseals `rows`, learns their query keys and deletes the rows that do not open, do not parse,
   * or hold a query key a newer row holds too.
   */
  const openRows = async (rows: DeviceEntryRow[]): Promise<LoadedEntry[]> => {
    const sealedWith = needKey();
    const bad = new Map<string, string>();
    const opened = new Map<string, LoadedEntry>();
    for (const row of rows) {
      const payload = asPayload(await unseal(sealedWith, row.sealed, entryContext(name, row.key)));
      if (!payload) {
        bad.set(row.key, row.sealed.iv);
        forget(row.key);
        continue;
      }
      const hash = hashKey(payload.k);
      const other = byHash.get(hash);
      if (other && other !== row.key) {
        const older = known.get(other);
        if (older && older.storedAt > row.storedAt) {
          bad.set(row.key, row.sealed.iv);
          continue;
        }
        bad.set(other, '');
        opened.delete(other);
        known.delete(other);
      }
      known.set(row.key, { hash, items: payload.items, storedAt: row.storedAt });
      byHash.set(hash, row.key);
      opened.set(row.key, {
        queryKey: payload.k,
        kind: row.kind,
        typeId: row.typeId,
        value: payload.value,
        items: payload.items,
        digest: payload.d,
        storedAt: row.storedAt,
        usedAt: row.usedAt,
        permissionsVersion: row.permissionsVersion,
        configVersion: row.configVersion,
      });
    }
    if (bad.size > 0 && !keepUnopened) {
      // A duplicate's IV is not at hand (''): it is deleted whatever it holds now.
      const handles = [...bad.keys()];
      const ivs = new Map([...bad].filter(([, iv]) => iv !== ''));
      const checked = handles.filter((h) => ivs.has(h));
      const unchecked = handles.filter((h) => !ivs.has(h));
      await deleteRows(checked, ivs);
      await deleteRows(unchecked);
    }
    return [...opened.values()];
  };

  /** Learns the query key of every stored entry not known yet and forgets the deleted ones. */
  const learnAll = async () => {
    needKey();
    const keys = await transact(db, [ENTRIES], 'readonly', (tx) =>
      req(tx.objectStore(ENTRIES).getAllKeys(rangeOf(name))),
    );
    const present = new Set(keys.map((k) => String((k as unknown[])[1])));
    for (const handle of [...known.keys()]) if (!present.has(handle)) forget(handle);
    const missing = [...present].filter((handle) => !known.has(handle));
    if (missing.length > 0) await openRows(await getRows(missing));
  };

  const handlesOf = (queryKeys: readonly (readonly unknown[])[]): string[] => {
    const handles: string[] = [];
    for (const queryKey of queryKeys) {
      const handle = byHash.get(hashKey(queryKey));
      if (handle && !handles.includes(handle)) handles.push(handle);
    }
    return handles;
  };

  const readProfile = (): Promise<DeviceProfileRow | null> => profileRow(db, name);

  /** Updates the profile row, if there is one of this session. */
  const updateProfile = (edit: (row: DeviceProfileRow) => void): Promise<void> =>
    transact(db, [PROFILES], 'readwrite', async (tx) => {
      const profiles = tx.objectStore(PROFILES);
      const row = await req<DeviceProfileRow | undefined>(profiles.get(name));
      if (!row || !ours(row)) return;
      edit(row);
      await req(profiles.put(row));
    });

  const screenContext = `${SCREEN_AAD}|${name}`;

  /** The sealed last screen, or null; one that does not open is removed. */
  const readScreen = async (): Promise<ScreenPayload | null> => {
    const sealedWith = needKey();
    const row = await readProfile();
    if (!row?.lastScreen) {
      screenHashes = new Set();
      return null;
    }
    const sealed: Sealed = row.lastScreen;
    const screen = asScreen(await unseal(sealedWith, sealed, screenContext));
    if (!screen && !keepUnopened) {
      await updateProfile((p) => {
        if (p.lastScreen?.iv === sealed.iv) p.lastScreen = null;
      });
    }
    screenHashes = new Set((screen?.keys ?? []).map((k) => hashKey(k)));
    return screen;
  };

  /** Seals the last screen with the handles its query keys have now. */
  const sealScreen = async (screen: LastScreen) => {
    const sealWith = needKey();
    const payload: ScreenPayload = {
      path: screen.path,
      keys: screen.keys,
      handles: handlesOf(screen.keys),
    };
    const sealed = await seal(sealWith, payload, screenContext);
    await updateProfile((row) => {
      row.lastScreen = sealed;
    });
    screenHashes = new Set(screen.keys.map((k) => hashKey(k)));
  };

  const byUseNewestFirst = (entries: LoadedEntry[]): LoadedEntry[] =>
    entries.sort((a, b) => (a.usedAt < b.usedAt ? 1 : a.usedAt > b.usedAt ? -1 : 0));

  const ops: Omit<DeviceStore, 'name' | 'setKey' | 'profile'> = {
    async setProfile({ storeId, branding }) {
      const at = stamp();
      let emptied = false;
      await transact(db, [PROFILES, ENTRIES], 'readwrite', async (tx) => {
        const profiles = tx.objectStore(PROFILES);
        const row = await req<DeviceProfileRow | undefined>(profiles.get(name));
        if (row && row.storeId === storeId && row.format === DEVICE_FORMAT) {
          await req(profiles.put({ ...row, branding, usedAt: at }));
          return;
        }
        await req(tx.objectStore(ENTRIES).delete(rangeOf(name)));
        emptied = true;
        const fresh: DeviceProfileRow = {
          profile: name,
          storeId,
          format: DEVICE_FORMAT,
          createdAt: at,
          usedAt: at,
          bytes: 0,
          index: null,
          lastScreen: null,
          branding,
        };
        await req(profiles.put(fresh));
      });
      session = storeId;
      if (emptied) forgetAll();
    },

    setBranding(branding) {
      return updateProfile((row) => {
        row.branding = branding;
      });
    },

    async load(part) {
      needKey();
      if (part === undefined) return byUseNewestFirst(await openRows(await allRows()));
      const screen = await readScreen();
      const handles = screen?.handles ?? [];
      if (part === 'lastScreen') {
        const entries = await openRows(await getRows(handles));
        const order = new Map(handles.map((h, n) => [h, n]));
        const handleOf = (e: LoadedEntry) => byHash.get(hashKey(e.queryKey)) ?? '';
        return entries.sort(
          (a, b) => (order.get(handleOf(a)) ?? 0) - (order.get(handleOf(b)) ?? 0),
        );
      }
      const skip = new Set(handles);
      const rows = (await allRows()).filter((row) => !skip.has(row.key));
      return byUseNewestFirst(await openRows(rows));
    },

    async read(queryKey) {
      await learnAll();
      const [entry] = await openRows(await getRows(handlesOf([queryKey])));
      return entry ?? null;
    },

    async put(queryKey, kind, typeId, value, versions) {
      const sealWith = needKey();
      const items = cleanItems(versions.items);
      await learnAll();
      const hash = hashKey(queryKey);
      const stored = byHash.get(hash);
      const handle = stored ?? newHandle();
      const at = stamp();
      const payload: Payload = { k: [...queryKey], items, d: versions.digest, value };
      const row: DeviceEntryRow = {
        profile: name,
        key: handle,
        kind,
        typeId,
        sealed: await seal(sealWith, payload, entryContext(name, handle)),
        bytes: 0,
        storedAt: at,
        usedAt: at,
        permissionsVersion: versions.permissionsVersion,
        configVersion: versions.configVersion,
      };
      row.bytes = rowBytes(row);
      const fits = row.bytes <= DEVICE_ENTRY_MAX_BYTES;
      let wrote = false;
      await transact(db, [PROFILES, ENTRIES], 'readwrite', async (tx) => {
        const profiles = tx.objectStore(PROFILES);
        const entries = tx.objectStore(ENTRIES);
        const profile = await req<DeviceProfileRow | undefined>(profiles.get(name));
        // No profile row (none set, or wiped meanwhile), or a later session's: nothing is written.
        if (!profile || !ours(profile)) return;
        const old = await req<DeviceEntryRow | undefined>(entries.get([name, handle]));
        let delta = -(old?.bytes ?? 0);
        if (fits) {
          await req(entries.put(row));
          delta += row.bytes;
          wrote = true;
        } else if (old) {
          await req(entries.delete([name, handle]));
        }
        profile.bytes = Math.max(0, profile.bytes + delta);
        profile.usedAt = at;
        await req(profiles.put(profile));
      });
      if (wrote) {
        forget(handle);
        known.set(handle, { hash, items, storedAt: at });
        byHash.set(hash, handle);
      } else {
        forget(handle);
      }
      // The last screen is written when its page has settled, which may be before its answers
      // are stored: an entry of it that got its handle only now is added to the sealed screen,
      // so that `load('lastScreen')` finds it at the next start.
      if (wrote && !stored && screenHashes.has(hash)) {
        const screen = await readScreen();
        if (screen) await sealScreen({ path: screen.path, keys: screen.keys });
      }
      return wrote;
    },

    async drop(queryKeys) {
      await learnAll();
      await deleteRows(handlesOf(queryKeys));
    },

    dropType(typeId) {
      return deleteWhere((row) => row.typeId === typeId);
    },

    dropVersions(keep) {
      return orDeleteAll(
        deleteWhere(
          (row) =>
            row.permissionsVersion !== keep.permissionsVersion ||
            row.configVersion !== keep.configVersion,
        ),
      );
    },

    async touch(queryKeys) {
      await learnAll();
      const handles = handlesOf(queryKeys);
      if (handles.length === 0) return;
      const at = stamp();
      await change(async (entries) => {
        for (const handle of handles) {
          const row = await req<DeviceEntryRow | undefined>(entries.get([name, handle]));
          if (!row) continue;
          await req(entries.put({ ...row, usedAt: at }));
        }
        return { delta: 0, used: at };
      });
    },

    async dropOtherProfiles() {
      await orDeleteAll(
        transact(db, [PROFILES, ENTRIES], 'readwrite', async (tx) => {
          const profiles = tx.objectStore(PROFILES);
          const entries = tx.objectStore(ENTRIES);
          const names = new Set((await req(profiles.getAllKeys())).map(String));
          for (const k of await req(entries.getAllKeys())) names.add(String((k as unknown[])[0]));
          names.delete(name);
          for (const other of names) {
            await req(profiles.delete(other));
            await req(entries.delete(rangeOf(other)));
          }
        }),
      );
    },

    async wipe() {
      await orDeleteAll(
        transact(db, [PROFILES, ENTRIES], 'readwrite', async (tx) => {
          await req(tx.objectStore(PROFILES).delete(name));
          await req(tx.objectStore(ENTRIES).delete(rangeOf(name)));
        }),
      );
      forgetAll();
    },

    async evict(capBytes = DEVICE_CAP_BYTES) {
      const gone: string[] = [];
      await transact(db, [PROFILES, ENTRIES], 'readwrite', async (tx) => {
        const profiles = tx.objectStore(PROFILES);
        const profile = await req<DeviceProfileRow | undefined>(profiles.get(name));
        if (!profile || !ours(profile) || profile.bytes <= capBytes) return;
        let total = profile.bytes;
        const index = tx.objectStore(ENTRIES).index(BY_USE);
        await walk(index.openCursor(rangeOf(name)), (cursor) => {
          if (total <= capBytes) return false;
          const row = cursor.value as DeviceEntryRow;
          cursor.delete();
          total -= row.bytes;
          gone.push(row.key);
          return true;
        });
        profile.bytes = Math.max(0, total);
        await req(profiles.put(profile));
      });
      for (const handle of gone) forget(handle);
    },

    async writeIndex() {
      const sealWith = needKey();
      const profile = await readProfile();
      if (!profile || !ours(profile)) return [];
      await learnAll();
      const screen = await readScreen();
      // The last screen's entries first, then by last use, newest first.
      const order: string[] = screen ? handlesOf(screen.keys) : [];
      for (const handle of screen?.handles ?? []) {
        if (known.has(handle) && !order.includes(handle)) order.push(handle);
      }
      const byUse: string[] = [];
      await transact(db, [ENTRIES], 'readonly', (tx) =>
        walkKeys(
          tx.objectStore(ENTRIES).index(BY_USE).openKeyCursor(rangeOf(name), 'prev'),
          (_k, p) => byUse.push(String((p as unknown[])[1])),
        ),
      );
      const placed = new Set(order);
      for (const handle of byUse) {
        if (known.has(handle) && !placed.has(handle)) {
          order.push(handle);
          placed.add(handle);
        }
      }
      // Entries are taken whole while the index stays within its budget; one id held at two
      // versions is listed once, at the lower.
      const chosen = new Map<string, IndexItem>();
      const types = new Set<string>();
      const left: string[] = [];
      for (const handle of order) {
        const items = known.get(handle)?.items ?? [];
        const newIds = new Set<string>();
        const newTypes = new Set<string>();
        for (const item of items) {
          const id = JSON.stringify([item.t, item.i]);
          if (!chosen.has(id)) newIds.add(id);
          if (!types.has(item.t)) newTypes.add(item.t);
        }
        if (
          chosen.size + newIds.size > DEVICE_INDEX_MAX ||
          types.size + newTypes.size > DEVICE_INDEX_TYPES_MAX
        ) {
          left.push(handle);
          continue;
        }
        for (const item of items) {
          const id = JSON.stringify([item.t, item.i]);
          const held = chosen.get(id);
          if (!held || item.v < held.v) chosen.set(id, { t: item.t, i: item.i, v: item.v });
          types.add(item.t);
        }
      }
      await deleteRows(left);
      const items = [...chosen.values()];
      const index = await seal(sealWith, { v: 1, items }, DEVICE_INDEX_AAD);
      await updateProfile((row) => {
        row.index = index;
      });
      return items;
    },

    async writeLastScreen(screen) {
      needKey();
      await learnAll();
      await sealScreen({ path: screen.path, keys: screen.keys.map((k) => [...k]) });
    },

    async lastScreen() {
      const screen = await readScreen();
      return screen ? { path: screen.path, keys: screen.keys } : null;
    },
  };

  return {
    name,

    setKey(next) {
      // In its turn, like every operation: what was called before it still runs under the old key.
      tail = tail.then(() => {
        key = next;
        // What was learnt under another key is learnt again: an entry that does not open is deleted.
        forgetAll();
      });
    },

    profile: readProfile,
    setProfile: inTurn(ops.setProfile),
    setBranding: inTurn(ops.setBranding),
    load: inTurn(ops.load),
    read: inTurn(ops.read),
    put: inTurn(ops.put),
    drop: inTurn(ops.drop),
    dropType: inTurn(ops.dropType),
    dropVersions: inTurn(ops.dropVersions),
    touch: inTurn(ops.touch),
    dropOtherProfiles: inTurn(ops.dropOtherProfiles),
    wipe: inTurn(ops.wipe),
    evict: inTurn(ops.evict),
    writeIndex: inTurn(ops.writeIndex),
    writeLastScreen: inTurn(ops.writeLastScreen),
    lastScreen: inTurn(ops.lastScreen),
  };
}
