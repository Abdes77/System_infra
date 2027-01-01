// `erp-device` version 2 (T21CS02, docs/design/part-21.md 3.2; Q21.33): a database T13A's version 1
// left, written here with plain IndexedDB calls exactly as T13A's upgrade made it and holding a
// profile and entries sealed with `seal`, opens at version 2 with every row as it was, every entry
// still loads through `openDeviceStore`, and the four new stores exist with their key paths.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEVICE_DB,
  DEVICE_DB_VERSION,
  DEVICE_ENTRY_AAD,
  DEVICE_FORMAT,
  DEVICE_INDEX_AAD,
  type DeviceEntryRow,
  type DeviceProfileRow,
  type EntryKind,
  importDeviceKey,
  listDeviceProfiles,
  OFFLINE_STORE,
  openDeviceStore,
  QUEUE_STORE,
  ROWS_STORE,
  seal,
  unseal,
  WORKSETS_STORE,
} from '../../src/index.ts';
import { openRaw, rawKey, rawStores } from '../device/fake-idb.ts';

const PROFILE = '0190f400-0000-7000-8000-00000000000a:0190f400-0000-7000-8000-00000000000b';
const OTHER = '0190f400-0000-7000-8000-00000000000a:0190f400-0000-7000-8000-00000000000c';
const STORED = '2026-12-01T10:00:00.000Z';

const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** Deletes `erp-device`; the store's own connection closes on `versionchange`. */
async function deleteAll(): Promise<void> {
  await done(indexedDB.deleteDatabase(DEVICE_DB));
}

/** Creates `erp-device` at version 1 as T13A's `upgrade` did, with plain IndexedDB calls. */
function createVersion1(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DEVICE_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('profiles', { keyPath: 'profile' });
      const entries = db.createObjectStore('entries', { keyPath: ['profile', 'key'] });
      entries.createIndex('byUse', ['profile', 'usedAt']);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

interface Stored {
  queryKey: unknown[];
  kind: EntryKind;
  typeId: string | null;
  value: unknown;
}

const ENTRIES: Stored[] = [
  { queryKey: ['me'], kind: 'me', typeId: null, value: { user: { id: 'u' } } },
  {
    queryKey: ['records', 'list', 'deal', { page: 1 }],
    kind: 'list',
    typeId: 'deal',
    value: { rows: [{ id: 'r1', values: { name: 'Big deal' } }] },
  },
  {
    queryKey: ['records', 'get', 'deal', 'r1'],
    kind: 'record',
    typeId: 'deal',
    value: { id: 'r1', values: { name: 'Big deal' } },
  },
];

/** Writes a profile and its entries the way T13A's store wrote them. */
async function stageVersion1(raw: string): Promise<void> {
  const key = await importDeviceKey(raw);
  const db = await createVersion1();
  try {
    const rows: DeviceEntryRow[] = [];
    for (const [n, entry] of ENTRIES.entries()) {
      const handle = `handle${n}AAAAAAAAAAAAAAAA`.slice(0, 22);
      const at = new Date(Date.parse(STORED) + n * 1000).toISOString();
      const row: DeviceEntryRow = {
        profile: PROFILE,
        key: handle,
        kind: entry.kind,
        typeId: entry.typeId,
        sealed: await seal(
          key,
          {
            k: entry.queryKey,
            items: [{ t: 'deal', i: 'r1', v: 3 }],
            d: 'digest',
            value: entry.value,
          },
          `${DEVICE_ENTRY_AAD}|${PROFILE}|${handle}`,
        ),
        bytes: 0,
        storedAt: at,
        usedAt: at,
        permissionsVersion: 7,
        configVersion: 11,
      };
      row.bytes = new TextEncoder().encode(JSON.stringify(row)).length;
      rows.push(row);
    }
    const profiles: DeviceProfileRow[] = [
      {
        profile: PROFILE,
        storeId: 'AAAAAAAAAAAAAAAAAAAAAA',
        format: DEVICE_FORMAT,
        createdAt: STORED,
        usedAt: STORED,
        bytes: rows.reduce((sum, row) => sum + row.bytes, 0),
        index: await seal(key, { v: 1, items: [{ t: 'deal', i: 'r1', v: 3 }] }, DEVICE_INDEX_AAD),
        lastScreen: await seal(
          key,
          { path: '/deals', keys: [ENTRIES[1]?.queryKey], handles: [rows[1]?.key] },
          `erp-device-last-screen-v1|${PROFILE}`,
        ),
        branding: { name: 'Acme', logoUrl: null, colors: { primary: '#123456' } },
      },
      {
        profile: OTHER,
        storeId: 'BBBBBBBBBBBBBBBBBBBBBB',
        format: DEVICE_FORMAT,
        createdAt: STORED,
        usedAt: STORED,
        bytes: 0,
        index: null,
        lastScreen: null,
        branding: null,
      },
    ];
    const tx = db.transaction(['profiles', 'entries'], 'readwrite');
    for (const profile of profiles) await done(tx.objectStore('profiles').put(profile));
    for (const row of rows) await done(tx.objectStore('entries').put(row));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

beforeEach(async () => {
  await deleteAll();
});

describe('erp-device version 2', () => {
  it('upgrades a version-1 database with every row unchanged and every entry loadable', async () => {
    const { raw } = rawKey();
    await stageVersion1(raw);
    const before = await rawStores();
    expect(Object.keys(before).sort()).toEqual(['entries', 'profiles']);
    expect(before.entries).toHaveLength(ENTRIES.length);
    expect(before.profiles).toHaveLength(2);

    // The store's first use opens the database at version 2: the upgrade runs.
    const key = await importDeviceKey(raw);
    const store = await openDeviceStore(PROFILE, key);
    const after = await rawStores();
    expect(after.profiles).toEqual(before.profiles);
    expect(after.entries).toEqual(before.entries);
    for (const name of [OFFLINE_STORE, QUEUE_STORE, WORKSETS_STORE, ROWS_STORE]) {
      expect(after[name]).toEqual([]);
    }

    // Every entry loads, the last screen's first.
    const loaded = await store.load();
    expect(loaded.map((e) => e.queryKey)).toEqual(
      expect.arrayContaining(ENTRIES.map((e) => e.queryKey)),
    );
    expect(loaded).toHaveLength(ENTRIES.length);
    for (const entry of ENTRIES) {
      const got = loaded.find((e) => JSON.stringify(e.queryKey) === JSON.stringify(entry.queryKey));
      expect(got).toMatchObject({
        kind: entry.kind,
        typeId: entry.typeId,
        value: entry.value,
        items: [{ t: 'deal', i: 'r1', v: 3 }],
        digest: 'digest',
        permissionsVersion: 7,
        configVersion: 11,
      });
    }
    expect(await store.lastScreen()).toEqual({ path: '/deals', keys: [ENTRIES[1]?.queryKey] });
    const screen = await store.load('lastScreen');
    expect(screen.map((e) => e.queryKey)).toEqual([ENTRIES[1]?.queryKey]);
    const profile = await store.profile();
    expect(profile?.branding?.name).toBe('Acme');
    const index = profile?.index ? await unseal(key, profile.index, DEVICE_INDEX_AAD) : null;
    expect(index).toEqual({ v: 1, items: [{ t: 'deal', i: 'r1', v: 3 }] });
    expect((await listDeviceProfiles()).map((p) => p.profile).sort()).toEqual(
      [PROFILE, OTHER].sort(),
    );

    // Loading wrote nothing: the rows are still T13A's.
    const loadedRows = await rawStores();
    expect(loadedRows.profiles).toEqual(before.profiles);
    expect(loadedRows.entries).toEqual(before.entries);
  });

  it('an upgrade another tab held up leaves no connection behind', async () => {
    // A tab at version 1 that does not let go in time (it is in the middle of a transaction).
    const old = await createVersion1();
    await expect(listDeviceProfiles()).rejects.toThrow('held open');
    old.close();
    // The next use opens version 2.
    expect(await listDeviceProfiles()).toEqual([]);
    // Only the page's one connection is open, and it lets go: the delete is not held up.
    await deleteAll();
    expect(await rawStores()).toEqual({});
  });

  it('has the six stores with their key paths, upgraded or new', async () => {
    const check = async () => {
      const db = await openRaw();
      try {
        expect(db.version).toBe(DEVICE_DB_VERSION);
        expect(DEVICE_DB_VERSION).toBe(2);
        expect([...db.objectStoreNames].sort()).toEqual(
          ['entries', 'offline', 'profiles', 'queue', 'rows', 'worksets'].sort(),
        );
        const tx = db.transaction([...db.objectStoreNames], 'readonly');
        expect(tx.objectStore('profiles').keyPath).toBe('profile');
        expect(tx.objectStore('entries').keyPath).toEqual(['profile', 'key']);
        expect(tx.objectStore('entries').index('byUse').keyPath).toEqual(['profile', 'usedAt']);
        expect(tx.objectStore(OFFLINE_STORE).keyPath).toBe('profile');
        expect(tx.objectStore(QUEUE_STORE).keyPath).toEqual(['profile', 'seq']);
        expect(tx.objectStore(WORKSETS_STORE).keyPath).toEqual(['profile', 'typeId']);
        expect(tx.objectStore(ROWS_STORE).keyPath).toEqual(['profile', 'typeId', 'chunk']);
        for (const name of [OFFLINE_STORE, QUEUE_STORE, WORKSETS_STORE, ROWS_STORE]) {
          expect(tx.objectStore(name).indexNames).toHaveLength(0);
        }
      } finally {
        db.close();
      }
    };
    // From version 1 (an empty one).
    (await createVersion1()).close();
    await openDeviceStore(PROFILE);
    await check();
    // From nothing.
    await deleteAll();
    await openDeviceStore(PROFILE);
    await check();
  });
});
