// The store of one device profile (T13AS04, docs/design/part-13.md 2.4, 2.9, 2.12, section 3,
// 4.1; Q13.7, Q13.10, Q13.13), over an in-memory IndexedDB (fake-indexeddb).
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDb, req, transact } from '../../src/device/idb.ts';
import {
  DEVICE_DB,
  DEVICE_DB_VERSION,
  DEVICE_ENTRY_MAX_BYTES,
  DEVICE_FORMAT,
  DEVICE_INDEX_AAD,
  DEVICE_INDEX_MAX,
  DEVICE_INDEX_TYPES_MAX,
  type DeviceEntryRow,
  type DeviceProfileRow,
  type DeviceStore,
  type EntryKind,
  type IndexItem,
  importDeviceKey,
  listDeviceProfiles,
  openDeviceStore,
  unseal,
  wipeAllDeviceCopies,
} from '../../src/index.ts';
import { openRaw, putRaw, rawKey, rawRows } from './fake-idb.ts';

const PROFILE = '0190f400-0000-7000-8000-00000000000a:0190f400-0000-7000-8000-00000000000b';
const OTHER = '0190f400-0000-7000-8000-00000000000a:0190f400-0000-7000-8000-00000000000c';
const STORE_ID = 'AAAAAAAAAAAAAAAAAAAAAA';
const BRANDING = { name: 'Acme', logoUrl: null, colors: { primary: '#123456' } };
const V = { permissionsVersion: 3, configVersion: 7 };

let key: CryptoKey;
let store: DeviceStore;

async function newKey(): Promise<CryptoKey> {
  return importDeviceKey(rawKey().raw);
}

async function fresh(name = PROFILE, withKey = key): Promise<DeviceStore> {
  const s = await openDeviceStore(name, withKey);
  await s.setProfile({ storeId: STORE_ID, branding: BRANDING });
  return s;
}

const item = (t: string, i: string, v = 1): IndexItem => ({ t, i, v });
const versions = (items: IndexItem[] = [], digest: string | null = null) => ({
  ...V,
  items,
  digest,
});
/** A list entry of `type` holding `ids`. */
const putList = (s: DeviceStore, type: string, ids: string[], tag = 'list', v = 1) =>
  s.put(
    ['list', type, tag],
    'list',
    type,
    ids.map((id) => ({ id })),
    versions(ids.map((id) => item(type, id, v))),
  );

async function entryRows(): Promise<DeviceEntryRow[]> {
  return (await rawRows()).entries as DeviceEntryRow[];
}

beforeEach(async () => {
  await wipeAllDeviceCopies();
  key = await newKey();
  store = await fresh();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('the database', () => {
  it('is erp-device version 2 with the six stores, key paths and the byUse index', async () => {
    const db = await openRaw();
    try {
      expect(db.name).toBe(DEVICE_DB);
      expect(db.version).toBe(DEVICE_DB_VERSION);
      expect(db.version).toBe(2);
      const stores = ['entries', 'offline', 'profiles', 'queue', 'rows', 'worksets'];
      expect([...db.objectStoreNames].sort()).toEqual(stores);
      const tx = db.transaction(['profiles', 'entries'], 'readonly');
      expect(tx.objectStore('profiles').keyPath).toBe('profile');
      const entries = tx.objectStore('entries');
      expect(entries.keyPath).toEqual(['profile', 'key']);
      expect(entries.index('byUse').keyPath).toEqual(['profile', 'usedAt']);
    } finally {
      db.close();
    }
  });

  it('rejects a transaction with the error of the request that failed', async () => {
    const db = await openDb('erp-device-test-transact', 1, (d) => {
      d.createObjectStore('rows', { keyPath: 'id' });
    });
    try {
      const add = () =>
        transact(db, ['rows'], 'readwrite', (tx) => req(tx.objectStore('rows').add({ id: 1 })));
      await add();
      const error = await add().then(
        () => 'no error',
        (e: unknown) => e,
      );
      expect((error as DOMException | null)?.name).toBe('ConstraintError');
      // The transaction was aborted: nothing of it stays.
      const rows = await transact(db, ['rows'], 'readonly', (tx) =>
        req(tx.objectStore('rows').getAll()),
      );
      expect(rows).toEqual([{ id: 1 }]);
    } finally {
      db.close();
    }
  });

  it('writes the profile row with exactly the fields of the layout', async () => {
    const row = (await store.profile()) as DeviceProfileRow;
    expect(Object.keys(row).sort()).toEqual(
      [
        'profile',
        'storeId',
        'format',
        'createdAt',
        'usedAt',
        'bytes',
        'index',
        'lastScreen',
        'branding',
      ].sort(),
    );
    expect(row).toMatchObject({
      profile: PROFILE,
      storeId: STORE_ID,
      format: DEVICE_FORMAT,
      bytes: 0,
      index: null,
      lastScreen: null,
      branding: BRANDING,
    });
    expect(new Date(row.createdAt).toISOString()).toBe(row.createdAt);
    expect(await listDeviceProfiles()).toEqual([row]);
  });

  it('sets the branding and keeps the entries for the same store id', async () => {
    await putList(store, 'type-a', ['r1']);
    await store.setBranding(null);
    expect((await store.profile())?.branding).toBeNull();
    await store.setProfile({ storeId: STORE_ID, branding: BRANDING });
    expect((await store.profile())?.branding).toEqual(BRANDING);
    expect(await store.load()).toHaveLength(1);
  });

  it('empties the entries when the store id changes', async () => {
    await putList(store, 'type-a', ['r1']);
    await store.setProfile({ storeId: 'BBBBBBBBBBBBBBBBBBBBBB', branding: null });
    expect(await entryRows()).toEqual([]);
    expect(await store.load()).toEqual([]);
    expect(await store.profile()).toMatchObject({
      storeId: 'BBBBBBBBBBBBBBBBBBBBBB',
      bytes: 0,
      branding: null,
    });
  });

  it('needs a key to seal or unseal', async () => {
    const keyless = await openDeviceStore(PROFILE);
    await expect(keyless.load()).rejects.toThrow(/no device key/);
    await expect(putList(keyless, 'type-a', ['r1'])).rejects.toThrow(/no device key/);
    await expect(keyless.writeIndex()).rejects.toThrow(/no device key/);
    keyless.setKey(key);
    expect(await putList(keyless, 'type-a', ['r1'])).toBe(true);
  });

  it('writes nothing without a profile row', async () => {
    const bare = await openDeviceStore(OTHER, key);
    expect(await putList(bare, 'type-a', ['r1'])).toBe(false);
    expect(await bare.writeIndex()).toEqual([]);
    expect((await entryRows()).filter((r) => r.profile === OTHER)).toEqual([]);
  });
});

describe('put and load', () => {
  it('round-trips an entry of each kind', async () => {
    const cases: { kind: EntryKind; queryKey: unknown[]; typeId: string | null; value: unknown }[] =
      [
        { kind: 'me', queryKey: ['me'], typeId: null, value: { userId: 'u', features: ['x'] } },
        { kind: 'config', queryKey: ['config'], typeId: null, value: { pages: [{ id: 'p' }] } },
        {
          kind: 'list',
          queryKey: ['list', 'type-a', { filter: { status: 'open' } }],
          typeId: 'type-a',
          value: { rows: [{ id: 'r1' }], nextCursor: null },
        },
        {
          kind: 'record',
          queryKey: ['record', 'type-a', 'r2'],
          typeId: 'type-a',
          value: { id: 'r2', version: 4 },
        },
        { kind: 'labels', queryKey: ['labels', 'en'], typeId: null, value: { save: 'Save' } },
      ];
    for (const [n, c] of cases.entries()) {
      const items = c.typeId ? [item(c.typeId, `r${n}`, n)] : [];
      expect(await store.put(c.queryKey, c.kind, c.typeId, c.value, versions(items, 'd'))).toBe(
        true,
      );
    }
    const loaded = await (await openDeviceStore(PROFILE, key)).load();
    expect(loaded).toHaveLength(cases.length);
    for (const [n, c] of cases.entries()) {
      const entry = loaded.find((e) => JSON.stringify(e.queryKey) === JSON.stringify(c.queryKey));
      expect(entry).toMatchObject({
        kind: c.kind,
        typeId: c.typeId,
        value: c.value,
        items: c.typeId ? [item(c.typeId, `r${n}`, n)] : [],
        digest: 'd',
        ...V,
      });
      expect(entry?.storedAt).toBe(entry?.usedAt);
    }
    // Newest use first.
    expect(loaded.map((e) => e.kind)).toEqual(['labels', 'record', 'list', 'config', 'me']);
  });

  it('replaces the entry of the same query key and keeps the bytes in step', async () => {
    await store.put(['record', 'type-a', 'r1'], 'record', 'type-a', { title: 'one' }, versions());
    await store.put(['record', 'type-a', 'r1'], 'record', 'type-a', { title: 'two' }, versions());
    // An equal key with members in another order is the same query key.
    await store.put(['list', { b: 1, a: 2 }], 'list', 'type-a', 'first', versions());
    await store.put(['list', { a: 2, b: 1 }], 'list', 'type-a', 'second', versions());
    const rows = await entryRows();
    expect(rows).toHaveLength(2);
    const loaded = await (await openDeviceStore(PROFILE, key)).load();
    expect(loaded.map((e) => e.value).sort()).toEqual(['second', { title: 'two' }].sort());
    const sum = rows.reduce((total, row) => total + row.bytes, 0);
    expect((await store.profile())?.bytes).toBe(sum);
    expect(sum).toBeGreaterThan(0);
  });

  it('refuses an entry above 1 MB sealed and removes the older entry of that key', async () => {
    const queryKey = ['record', 'type-a', 'big'];
    // 700,000 characters seal to about 0.93 MB of base64url: stored.
    expect(await store.put(queryKey, 'record', 'type-a', 'x'.repeat(700_000), versions())).toBe(
      true,
    );
    const [row] = await entryRows();
    expect(row?.bytes).toBeLessThanOrEqual(DEVICE_ENTRY_MAX_BYTES);
    expect((await store.profile())?.bytes).toBe(row?.bytes);
    // 800,000 characters are below 1 MB as text but above it sealed: refused.
    expect(await store.put(queryKey, 'record', 'type-a', 'x'.repeat(800_000), versions())).toBe(
      false,
    );
    expect(await entryRows()).toEqual([]);
    expect((await store.profile())?.bytes).toBe(0);
    expect(await store.load()).toEqual([]);
  });

  it('refuses index items that are not { t, i, v }', async () => {
    await expect(
      store.put(['x'], 'list', 't', [], {
        ...V,
        digest: null,
        items: [{ t: 't', i: 'i' }] as never,
      }),
    ).rejects.toThrow(TypeError);
    await expect(
      store.put(['x'], 'list', 't', [], { ...V, digest: null, items: [item('t', 'i', -1)] }),
    ).rejects.toThrow(TypeError);
  });

  it('deletes an entry sealed under another key when it loads', async () => {
    await putList(store, 'type-a', ['r1']);
    await putList(store, 'type-b', ['r2']);
    const next = await openDeviceStore(PROFILE, await newKey());
    expect(await next.load()).toEqual([]);
    expect(await entryRows()).toEqual([]);
    expect((await next.profile())?.bytes).toBe(0);
  });

  it('forgets what it learnt under the old key when the key changes', async () => {
    await putList(store, 'type-a', ['r1']);
    store.setKey(await newKey());
    expect(await store.writeIndex()).toEqual([]);
    expect(await entryRows()).toEqual([]);
  });

  it('deletes an entry moved to another handle or profile', async () => {
    await putList(store, 'type-a', ['r1']);
    const [row] = await entryRows();
    await putRaw('entries', [
      { ...row, key: 'ZZZZZZZZZZZZZZZZZZZZZZ' },
      { ...row, profile: OTHER },
    ]);
    await putRaw('profiles', [
      { ...((await store.profile()) as DeviceProfileRow), profile: OTHER },
    ]);
    const loaded = await (await openDeviceStore(PROFILE, key)).load();
    expect(loaded).toHaveLength(1);
    expect(await (await openDeviceStore(OTHER, key)).load()).toEqual([]);
    expect((await entryRows()).map((r) => [r.profile, r.key])).toEqual([[PROFILE, row?.key]]);
  });

  it('load("lastScreen") unseals only the last screen’s entries, load("rest") the others', async () => {
    await putList(store, 'type-a', ['r1'], 'one');
    await putList(store, 'type-a', ['r2'], 'two');
    await store.put(['record', 'type-b', 'r3'], 'record', 'type-b', { id: 'r3' }, versions());
    await store.put(['me'], 'me', null, { userId: 'u' }, versions());
    await store.writeLastScreen({
      path: '/p/home',
      keys: [
        ['record', 'type-b', 'r3'],
        ['list', 'type-a', 'two'],
        ['never', 'stored'],
      ],
    });
    const later = await openDeviceStore(PROFILE, key);
    const decrypt = vi.spyOn(crypto.subtle, 'decrypt');
    const first = await later.load('lastScreen');
    expect(first.map((e) => e.queryKey)).toEqual([
      ['record', 'type-b', 'r3'],
      ['list', 'type-a', 'two'],
    ]);
    // The last screen itself and its two entries: nothing else was unsealed.
    expect(decrypt).toHaveBeenCalledTimes(3);
    const rest = await later.load('rest');
    expect(rest.map((e) => e.queryKey)).toEqual([['me'], ['list', 'type-a', 'one']]);
    expect(await later.lastScreen()).toEqual({
      path: '/p/home',
      keys: [
        ['record', 'type-b', 'r3'],
        ['list', 'type-a', 'two'],
        ['never', 'stored'],
      ],
    });
  });

  it('adds an entry stored after its last screen was written to that screen', async () => {
    await putList(store, 'type-a', ['r1'], 'before');
    // The page settles before its answers are stored: two of its keys have no entry yet.
    await store.writeLastScreen({
      path: '/p/home',
      keys: [
        ['list', 'type-a', 'after'],
        ['list', 'type-a', 'before'],
        ['record', 'type-b', 'r3'],
      ],
    });
    await putList(store, 'type-a', ['r2'], 'after');
    await store.put(['record', 'type-b', 'r3'], 'record', 'type-b', { id: 'r3' }, versions());
    await putList(store, 'type-a', ['r4'], 'elsewhere');
    const later = await openDeviceStore(PROFILE, key);
    const decrypt = vi.spyOn(crypto.subtle, 'decrypt');
    expect((await later.load('lastScreen')).map((e) => e.queryKey)).toEqual([
      ['list', 'type-a', 'after'],
      ['list', 'type-a', 'before'],
      ['record', 'type-b', 'r3'],
    ]);
    expect(decrypt).toHaveBeenCalledTimes(4);
    expect((await later.load('rest')).map((e) => e.queryKey)).toEqual([
      ['list', 'type-a', 'elsewhere'],
    ]);
    // A dropped entry that is stored again has a new handle: the screen follows it.
    await later.drop([['record', 'type-b', 'r3']]);
    await later.put(['record', 'type-b', 'r3'], 'record', 'type-b', { id: 'r3' }, versions());
    const last = await openDeviceStore(PROFILE, key);
    expect(await last.load('lastScreen')).toHaveLength(3);
    expect(await last.lastScreen()).toMatchObject({ path: '/p/home' });
  });

  it('answers no last screen when none was written or it does not open', async () => {
    expect(await store.lastScreen()).toBeNull();
    expect(await store.load('lastScreen')).toEqual([]);
    await store.writeLastScreen({ path: '/p/a', keys: [] });
    const other = await openDeviceStore(PROFILE, await newKey());
    expect(await other.lastScreen()).toBeNull();
    expect((await store.profile())?.lastScreen).toBeNull();
  });
});

describe('operations called without waiting for the one before', () => {
  it('keep one row for a query key stored twice at once, with the later value', async () => {
    const queryKey = ['record', 'type-a', 'r1'];
    // The first seals for longer than the second.
    const results = await Promise.all([
      store.put(queryKey, 'record', 'type-a', 'a'.repeat(50_000), versions()),
      store.put(queryKey, 'record', 'type-a', 'second', versions()),
    ]);
    expect(results).toEqual([true, true]);
    const rows = await entryRows();
    expect(rows).toHaveLength(1);
    expect((await store.profile())?.bytes).toBe(rows[0]?.bytes);
    const loaded = await (await openDeviceStore(PROFILE, key)).load();
    expect(loaded.map((e) => e.value)).toEqual(['second']);
  });

  it('run in the order they were called', async () => {
    const put = store.put(['a'], 'record', 'type-a', 'a'.repeat(50_000), versions());
    const drop = store.drop([['a']]);
    const putB = putList(store, 'type-b', ['r1']);
    const dropType = store.dropType('type-b');
    const putC = store.put(['c'], 'record', 'type-c', 'c', { ...versions(), configVersion: 1 });
    const dropVersions = store.dropVersions(V);
    const putD = store.put(['d'], 'record', 'type-d', 'd', versions());
    const screen = store.writeLastScreen({ path: '/p/d', keys: [['d']] });
    const touch = store.touch([['d']]);
    expect(await Promise.all([put, drop, putB, dropType, putC, dropVersions, putD])).toEqual([
      true,
      undefined,
      true,
      undefined,
      true,
      undefined,
      true,
    ]);
    await Promise.all([screen, touch]);
    const rows = await entryRows();
    expect(rows.map((r) => r.typeId)).toEqual(['type-d']);
    expect((rows[0]?.usedAt ?? '') > (rows[0]?.storedAt ?? 'none')).toBe(true);
    expect((await store.profile())?.bytes).toBe(rows[0]?.bytes);
    const later = await openDeviceStore(PROFILE, key);
    expect((await later.load('lastScreen')).map((e) => e.queryKey)).toEqual([['d']]);
  });

  it('go on after one that failed, and a wipe called before a put wins', async () => {
    const bad = store.put(['x'], 'list', 't', [], { ...V, digest: null, items: [{}] as never });
    const good = store.put(['y'], 'record', 't', 'y', versions());
    await expect(bad).rejects.toThrow(TypeError);
    expect(await good).toBe(true);
    const wipe = store.wipe();
    const late = store.put(['z'], 'record', 't', 'z', versions());
    await wipe;
    expect(await late).toBe(false);
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });

  it('change the key in their turn', async () => {
    const other = await newKey();
    const before = store.put(['a'], 'record', 't', 'a', versions());
    store.setKey(other);
    const after = store.put(['b'], 'record', 't', 'b', versions());
    expect(await Promise.all([before, after])).toEqual([true, true]);
    // The entry sealed under the old key did not open when the second put learnt the keys.
    expect(await entryRows()).toHaveLength(1);
    const loaded = await (await openDeviceStore(PROFILE, other)).load();
    expect(loaded.map((e) => e.queryKey)).toEqual([['b']]);
  });
});

describe('drops and wipes', () => {
  it('drop removes the entries of the given query keys', async () => {
    await putList(store, 'type-a', ['r1'], 'one');
    await putList(store, 'type-a', ['r2'], 'two');
    await putList(store, 'type-a', ['r3'], 'three');
    const later = await openDeviceStore(PROFILE, key);
    await later.drop([
      ['list', 'type-a', 'one'],
      ['list', 'type-a', 'three'],
      ['list', 'type-a', 'none'],
    ]);
    expect((await later.load()).map((e) => e.queryKey)).toEqual([['list', 'type-a', 'two']]);
    const rows = await entryRows();
    expect((await later.profile())?.bytes).toBe(rows[0]?.bytes);
  });

  it('dropType removes the entries of one type', async () => {
    await putList(store, 'type-a', ['r1']);
    await putList(store, 'type-b', ['r2']);
    await store.put(['me'], 'me', null, {}, versions());
    await store.dropType('type-a');
    expect((await store.load()).map((e) => e.typeId)).toEqual([null, 'type-b']);
    const rows = await entryRows();
    expect((await store.profile())?.bytes).toBe(rows.reduce((t, r) => t + r.bytes, 0));
  });

  it('dropVersions removes the entries stored under other versions', async () => {
    await store.put(['a'], 'list', 't', 'a', { ...versions(), permissionsVersion: 2 });
    await store.put(['b'], 'list', 't', 'b', { ...versions(), configVersion: 6 });
    await store.put(['c'], 'list', 't', 'c', versions());
    await store.dropVersions(V);
    expect((await store.load()).map((e) => e.queryKey)).toEqual([['c']]);
  });

  it('wipe removes this profile’s row and every entry, and nothing of another profile', async () => {
    const other = await fresh(OTHER);
    await putList(other, 'type-a', ['r9']);
    await putList(store, 'type-a', ['r1']);
    await store.wipe();
    expect(await store.profile()).toBeNull();
    expect(await store.load()).toEqual([]);
    expect((await listDeviceProfiles()).map((p) => p.profile)).toEqual([OTHER]);
    expect((await entryRows()).map((r) => r.profile)).toEqual([OTHER]);
  });

  it('dropOtherProfiles keeps only this profile', async () => {
    const other = await fresh(OTHER);
    await putList(other, 'type-a', ['r9']);
    await putList(store, 'type-a', ['r1']);
    // Entries whose profile row is gone go too.
    await putRaw('entries', [{ ...(await entryRows())[0], profile: 'orphan:x', key: 'k' }]);
    await store.dropOtherProfiles();
    expect((await listDeviceProfiles()).map((p) => p.profile)).toEqual([PROFILE]);
    expect((await entryRows()).map((r) => r.profile)).toEqual([PROFILE]);
  });

  it('wipeAllDeviceCopies removes every profile and entry', async () => {
    const other = await fresh(OTHER);
    await putList(other, 'type-a', ['r9']);
    await putList(store, 'type-a', ['r1']);
    await wipeAllDeviceCopies();
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
    expect(await listDeviceProfiles()).toEqual([]);
  });

  it('wipes a stored profile of another format when it opens', async () => {
    await putList(store, 'type-a', ['r1']);
    const row = (await store.profile()) as DeviceProfileRow;
    await putRaw('profiles', [{ ...row, format: DEVICE_FORMAT + 1 }]);
    const reopened = await openDeviceStore(PROFILE, key);
    expect(await reopened.profile()).toBeNull();
    expect(await entryRows()).toEqual([]);
  });
});

describe('evict', () => {
  it('removes the least recently used entries first, down to the cap', async () => {
    const value = 'v'.repeat(2000);
    for (const name of ['a', 'b', 'c', 'd']) {
      await store.put([name], 'record', 't', value, versions([item('t', name)]));
    }
    await store.touch([['a']]);
    const rows = await entryRows();
    const size = rows[0]?.bytes ?? 0;
    expect(rows.every((r) => r.bytes === size)).toBe(true);
    await store.evict(size * 2 + 10);
    const kept = (await store.load()).map((e) => e.queryKey);
    // b and c were used longest ago: gone; a was touched, d is the newest.
    expect(kept).toEqual([['a'], ['d']]);
    expect((await store.profile())?.bytes).toBe(size * 2);
    await store.evict();
    expect(await store.load()).toHaveLength(2);
  });

  it('touch moves the use time of an entry and its profile', async () => {
    await store.put(['a'], 'record', 't', 1, versions());
    await store.put(['b'], 'record', 't', 2, versions());
    const before = (await store.load()).find((e) => e.queryKey[0] === 'a')?.usedAt ?? '';
    await store.touch([['a']]);
    const after = await store.load();
    expect(after[0]?.queryKey).toEqual(['a']);
    expect((after[0]?.usedAt ?? '') > before).toBe(true);
    expect((await store.profile())?.usedAt).toBe(after[0]?.usedAt);
  });
});

describe('writeIndex', () => {
  async function sealedIndex(): Promise<unknown> {
    const row = (await store.profile()) as DeviceProfileRow;
    return unseal(key, row.index as never, DEVICE_INDEX_AAD);
  }

  it('lists the last screen’s ids first, then by last use, and seals { v: 1, items }', async () => {
    await putList(store, 'type-a', ['old-1', 'old-2'], 'old');
    await putList(store, 'type-a', ['mid-1'], 'mid');
    await putList(store, 'type-b', ['new-1'], 'new');
    await store.writeLastScreen({ path: '/p/x', keys: [['list', 'type-a', 'old']] });
    const items = await store.writeIndex();
    expect(items).toEqual([
      item('type-a', 'old-1'),
      item('type-a', 'old-2'),
      item('type-b', 'new-1'),
      item('type-a', 'mid-1'),
    ]);
    expect(await sealedIndex()).toEqual({ v: 1, items });
  });

  it('lists an id held at two versions once, at the lower', async () => {
    await store.put(
      ['record', 'type-a', 'r1'],
      'record',
      'type-a',
      {},
      versions([item('type-a', 'r1', 3)]),
    );
    await putList(store, 'type-a', ['r1', 'r2'], 'all', 2);
    await store.put(
      ['record', 'type-a', 'r2'],
      'record',
      'type-a',
      {},
      versions([item('type-a', 'r2', 5)]),
    );
    const items = await store.writeIndex();
    expect(items).toHaveLength(2);
    expect(items).toEqual(
      expect.arrayContaining([item('type-a', 'r1', 2), item('type-a', 'r2', 2)]),
    );
    expect((await store.load()).length).toBe(3);
  });

  it('stops at 1,000 items and deletes the entries that did not fit', async () => {
    const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, k) => `${prefix}${k}`);
    await putList(store, 'type-a', ids('w', 400), 'oldest');
    await putList(store, 'type-a', ids('x', 300), 'older');
    await putList(store, 'type-a', ids('y', 300), 'newer');
    // Two ids it shares with older lists: it fits, and they are counted once.
    await putList(store, 'type-a', ['x1', 'y1'], 'overlap');
    await putList(store, 'type-a', ids('z', 300), 'newest');
    const items = await store.writeIndex();
    expect(items.length).toBeLessThanOrEqual(DEVICE_INDEX_MAX);
    expect(items).toHaveLength(900);
    expect(items.some((i) => i.i.startsWith('w'))).toBe(false);
    const kept = (await store.load()).map((e) => e.queryKey[2]);
    expect(kept.sort()).toEqual(['newer', 'newest', 'older', 'overlap']);
    expect((await sealedIndex()) as { items: IndexItem[] }).toEqual({ v: 1, items });
  });

  it('stops at 20 types and deletes the entries that did not fit', async () => {
    for (let n = 0; n <= DEVICE_INDEX_TYPES_MAX; n++) {
      await putList(store, `type-${n}`, [`r${n}`]);
    }
    await store.put(['me'], 'me', null, {}, versions());
    const items = await store.writeIndex();
    expect(items).toHaveLength(DEVICE_INDEX_TYPES_MAX);
    expect(new Set(items.map((i) => i.t)).size).toBe(DEVICE_INDEX_TYPES_MAX);
    // type-0 was used longest ago: it did not fit.
    expect(items.some((i) => i.t === 'type-0')).toBe(false);
    const loaded = await store.load();
    expect(loaded.some((e) => e.typeId === 'type-0')).toBe(false);
    expect(loaded).toHaveLength(DEVICE_INDEX_TYPES_MAX + 1);
  });

  it('writes an empty index when nothing is stored', async () => {
    expect(await store.writeIndex()).toEqual([]);
    expect(await sealedIndex()).toEqual({ v: 1, items: [] });
  });
});

describe('nothing readable at rest', () => {
  it('keeps no marker, record id or query key readable in the raw rows', async () => {
    const markers = ['MARKER-alpha-7f3', 'MARKER-beta-91c', 'MARKER-gamma-2d0', 'MARKER-path-55e'];
    const ids = ['rec-4f1e9a', 'rec-77b2c0', 'rec-c90d13'];
    const queryKeys: unknown[][] = [
      ['record', 'type-a', ids[0]],
      ['list', 'type-a', { filter: { title: markers[2] } }],
      ['me'],
    ];
    await store.put(
      queryKeys[0] as unknown[],
      'record',
      'type-a',
      {
        id: ids[0],
        title: markers[0],
      },
      versions([item('type-a', ids[0] as string, 4)], 'digest-1'),
    );
    await store.put(
      queryKeys[1] as unknown[],
      'list',
      'type-a',
      { rows: [{ id: ids[1], note: markers[1] }, { id: ids[2] }] },
      versions([item('type-a', ids[1] as string), item('type-a', ids[2] as string)]),
    );
    await store.put(queryKeys[2] as unknown[], 'me', null, { name: markers[1] }, versions());
    await store.writeLastScreen({ path: `/p/${markers[3]}/${ids[0]}`, keys: queryKeys });
    await store.writeIndex();
    await store.touch([queryKeys[0] as unknown[]]);

    const raw = await rawRows();
    expect(raw.profiles).toHaveLength(1);
    expect(raw.entries).toHaveLength(3);
    const text = JSON.stringify(raw);
    // `kind` and `typeId` are readable by design; ids, values, filters and paths are not.
    for (const secret of [...markers, ...ids, 'digest-1', 'filter', '/p/']) {
      expect(text).not.toContain(secret);
    }
    for (const queryKey of queryKeys) expect(text).not.toContain(JSON.stringify(queryKey));
    for (const row of raw.entries as DeviceEntryRow[]) {
      expect(row.key).toMatch(/^[A-Za-z0-9_-]{22}$/);
      expect(Object.keys(row).sort()).toEqual(
        [
          'profile',
          'key',
          'kind',
          'typeId',
          'sealed',
          'bytes',
          'storedAt',
          'usedAt',
          'permissionsVersion',
          'configVersion',
        ].sort(),
      );
    }
  });
});

describe('the device code', () => {
  it('uses no localStorage, sessionStorage or console', () => {
    const dir = 'packages/runtime/src/device/';
    const names = readdirSync(dir);
    // Every file of the folder is read, also those later steps add (persist.ts, boot.ts).
    expect(names).toEqual(
      expect.arrayContaining(['crypto.ts', 'format.ts', 'idb.ts', 'index.ts', 'store.ts']),
    );
    for (const name of names) {
      const code = readFileSync(dir + name, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      expect(code, name).not.toMatch(/localStorage|sessionStorage|console/);
    }
  });
});
