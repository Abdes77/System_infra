// Working sets (T21CS07a, docs/design/part-21.md 2.7, 3.2, 4.3; Q21.42): the download through
// `records.list`, the sealed chunks and manifest, the rule and digest changes, the cap, the changes
// applied later and the wipe, with a fake API and fake-indexeddb.
import type { RecordRow } from '@erp/records/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createWorkingSets,
  DEVICE_DB,
  offlineRowsAad,
  offlineWorksetAad,
  ROWS_STORE,
  type RowsChunkRow,
  unseal,
  WORKSETS_STORE,
  type WorkingSet,
  type WorkingSetApi,
  type WorkingSetPolicy,
  type WorkingSetsOptions,
  type WorkingSetType,
  type WorksetRow,
} from '../../src/index.ts';
import { rawStores } from '../device/fake-idb.ts';

const PROFILE = 'ten:u';
const OTHER = 'ten:other';
const MARKER = 'marker-typed-by-the-user';
const OFF_VALUE = 'value-that-stays-off-the-device';
const BASE = Date.parse('2026-12-01T00:00:00.000Z');

type ListInput = Parameters<WorkingSetApi['records']['list']>[0];

let key: CryptoKey;

const makeKey = (): Promise<CryptoKey> =>
  crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

/** Row `n` of a type: the larger `n`, the newer the change. */
function row(typeId: string, n: number, extra: Partial<RecordRow> = {}): RecordRow {
  return {
    id: `${typeId}-${String(n).padStart(4, '0')}`,
    typeId,
    ownerId: 'u',
    createdAt: new Date(BASE).toISOString(),
    createdBy: 'u',
    updatedAt: new Date(BASE + n * 1000).toISOString(),
    updatedBy: 'u',
    version: 1,
    values: { name: `${MARKER} ${n}`, secret: `${OFF_VALUE} ${n}` },
    ...extra,
  };
}

/** `count` rows, newest first. */
const many = (typeId: string, count: number): RecordRow[] =>
  Array.from({ length: count }, (_, n) => row(typeId, count - n));

/** The row as the device keeps it. */
const kept = (r: RecordRow): RecordRow => ({ ...r, values: { name: r.values.name as string } });

const idsOf = (rows: readonly RecordRow[] | null) => rows?.map((r) => r.id);

/** A `records.list` over `tables` (newest first), paged by an offset cursor. */
function fakeApi(tables: Record<string, RecordRow[]>) {
  const calls: ListInput[] = [];
  const failing = new Set<string>();
  let gate: Promise<void> | null = null;
  const api: WorkingSetApi = {
    records: {
      list: (async (input: ListInput) => {
        calls.push(input);
        await gate;
        const from = Number(input.cursor ?? 0);
        // A failing type fails after its first page: nothing of it may be stored.
        if (failing.has(input.typeId) && from > 0) throw new Error('no network');
        const all = tables[input.typeId] ?? [];
        const to = from + (input.limit ?? 50);
        return {
          rows: structuredClone(all.slice(from, to)),
          nextCursor: to < all.length ? String(to) : null,
        };
      }) as WorkingSetApi['records']['list'],
    },
  };
  return {
    api,
    calls,
    failing,
    /** Holds every answer until the returned function is called. */
    hold(): () => void {
      let release = () => {};
      gate = new Promise((resolve) => {
        release = resolve;
      });
      return () => {
        gate = null;
        release();
      };
    },
  };
}

function sets(api: WorkingSetApi, extra: Partial<WorkingSetsOptions> = {}) {
  return createWorkingSets({ api, profile: PROFILE, deviceKey: key, now: () => BASE, ...extra });
}

const FILTER: WorkingSet['filter'] = {
  v: 1,
  root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
};

const set = (typeId: string, maxRows = 2000, filter: WorkingSet['filter'] = null): WorkingSet => ({
  typeId,
  filter,
  maxRows,
});

const type = (typeId: string, digest = 'd1'): WorkingSetType => ({
  typeId,
  digest,
  offDevice: ['secret'],
});

const policy = (...workingSets: WorkingSet[]): WorkingSetPolicy => ({
  eligible: true,
  workingSets,
});

async function rawChunks(profile = PROFILE, typeId = 't'): Promise<RowsChunkRow[]> {
  return (((await rawStores())[ROWS_STORE] ?? []) as RowsChunkRow[])
    .filter((r) => r.profile === profile && r.typeId === typeId)
    .sort((a, b) => a.chunk - b.chunk);
}

async function rawManifest(profile = PROFILE, typeId = 't'): Promise<WorksetRow | undefined> {
  const all = ((await rawStores())[WORKSETS_STORE] ?? []) as WorksetRow[];
  return all.find((r) => r.profile === profile && r.typeId === typeId);
}

/** Makes every write of a manifest throw, after the transaction has written the chunks. */
function breakManifestWrites(): void {
  const put = IDBObjectStore.prototype.put;
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
    this: IDBObjectStore,
    ...args: Parameters<IDBObjectStore['put']>
  ) {
    if (this.name === WORKSETS_STORE) throw new Error('quota');
    return put.apply(this, args);
  });
}

beforeEach(async () => {
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DEVICE_DB);
    request.onsuccess = resolve;
    request.onerror = reject;
  });
  key = await makeKey();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('working sets: the download', () => {
  it('keeps the newest maxRows rows, sealed in chunks of 100, without off-device values', async () => {
    const server = fakeApi({ t: many('t', 450) });
    const working = sets(server.api);
    const done = await working.syncAll(policy(set('t', 300, FILTER)), [type('t')]);
    expect(done).toEqual({ downloaded: ['t'], deleted: [], failed: [] });

    const query = {
      typeId: 't',
      filter: FILTER,
      sort: [{ field: 'updatedAt', dir: 'desc' }],
      limit: 200,
    };
    expect(server.calls).toEqual([query, { ...query, cursor: '200' }]);
    expect(await working.rows('t')).toEqual(many('t', 450).slice(0, 300).map(kept));
    expect(await working.typeIds()).toEqual(['t']);

    const chunks = await rawChunks();
    expect(chunks.map((c) => c.chunk)).toEqual([0, 1, 2]);
    for (const chunk of chunks) {
      expect(chunk.bytes).toBe(chunk.sealed.iv.length + chunk.sealed.data.length);
      const open = await unseal(key, chunk.sealed, offlineRowsAad(PROFILE, 't', chunk.chunk));
      expect(open).toHaveLength(100);
      expect(JSON.stringify(open)).not.toContain(OFF_VALUE);
      // Bound to its place: it does not open as another chunk, type or profile.
      for (const aad of [
        offlineRowsAad(PROFILE, 't', chunk.chunk + 1),
        offlineRowsAad(PROFILE, 'x', chunk.chunk),
        offlineRowsAad(OTHER, 't', chunk.chunk),
      ]) {
        expect(await unseal(key, chunk.sealed, aad)).toBeNull();
      }
    }
    const stored = await rawManifest();
    if (!stored) throw new Error('no manifest');
    expect(stored.bytes).toBe(stored.sealed.iv.length + stored.sealed.data.length);
    expect(await unseal(key, stored.sealed, offlineWorksetAad(PROFILE, 't'))).toEqual(
      await working.manifest('t'),
    );
    expect(await unseal(key, stored.sealed, offlineWorksetAad(OTHER, 't'))).toBeNull();
    expect(await working.manifest('t')).toMatchObject({
      digest: 'd1',
      downloadedAt: new Date(BASE).toISOString(),
      checkedAt: new Date(BASE).toISOString(),
      chunks: 3,
      maxRows: 300,
      cut: 0,
    });

    const raw = await rawStores();
    const atRest = JSON.stringify([raw[ROWS_STORE], raw[WORKSETS_STORE]]);
    expect(atRest).not.toContain(OFF_VALUE);
    expect(atRest).not.toContain(MARKER);
    expect(atRest).not.toContain('t-0450');
    expect(await working.bytes()).toBe(chunks.reduce((n, c) => n + c.bytes, stored.bytes));
  });

  it('asks without a filter for every record, and keeps an empty set for a type without any', async () => {
    const server = fakeApi({});
    const working = sets(server.api);
    await working.syncAll(policy(set('t')), [type('t')]);
    expect(server.calls[0]).not.toHaveProperty('filter');
    expect(server.calls[0]).not.toHaveProperty('cursor');
    expect(await working.rows('t')).toEqual([]);
    expect(await working.rows('u')).toBeNull();
  });

  it('downloads again only for another digest or rule', async () => {
    const server = fakeApi({ t: many('t', 5) });
    const working = sets(server.api);
    const run = async (s: WorkingSet, digest = 'd1') => {
      server.calls.length = 0;
      const done = await working.syncAll(policy(s), [type('t', digest)]);
      return [server.calls.length, done.downloaded.length];
    };
    expect(await run(set('t', 10))).toEqual([1, 1]);
    expect(await run(set('t', 10))).toEqual([0, 0]);
    expect(await run(set('t', 10), 'd2')).toEqual([1, 1]);
    expect(await run(set('t', 10), 'd2')).toEqual([0, 0]);
    expect(await run(set('t', 10, FILTER), 'd2')).toEqual([1, 1]);
    expect(await run(set('t', 3, FILTER), 'd2')).toEqual([1, 1]);
    // The same rule with its keys in another order is the same rule.
    const reordered = { root: FILTER?.root, v: 1 } as WorkingSet['filter'];
    expect(await run(set('t', 3, reordered), 'd2')).toEqual([0, 0]);
    expect(await working.rows('t')).toHaveLength(3);
  });

  it('downloads again when a field becomes off-device under the same digest', async () => {
    const server = fakeApi({ t: many('t', 3) });
    const working = sets(server.api);
    const open: WorkingSetType = { typeId: 't', digest: 'd1', offDevice: [] };
    await working.syncAll(policy(set('t')), [open]);
    expect((await working.rows('t'))?.[0]?.values).toHaveProperty('secret');

    // A row stored under the older list is not patched, it is downloaded again.
    expect(await working.replaceRows('t', [row('t', 9)], [], type('t'))).toBe(false);
    const done = await working.syncAll(policy(set('t')), [type('t')]);
    expect(done.downloaded).toEqual(['t']);
    expect(await working.rows('t')).toEqual(many('t', 3).map(kept));
    expect((await working.syncAll(policy(set('t')), [type('t')])).downloaded).toEqual([]);
  });

  it('goes on with the other types when a deletion fails', async () => {
    const server = fakeApi({ t: many('t', 3), u: many('u', 3) });
    const working = sets(server.api);
    await working.syncAll(policy(set('t')), [type('t')]);
    const remove = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementationOnce(() => {
      throw new Error('disk');
    });
    const done = await working.syncAll(policy(set('u')), [type('t'), type('u')]);
    remove.mockRestore();
    expect(done).toEqual({ downloaded: ['u'], deleted: [], failed: ['t'] });
    expect(await working.rows('t')).toHaveLength(3);
  });

  it('deletes a type gone from the policy or from the types, and nothing when not eligible', async () => {
    const server = fakeApi({ t: many('t', 150), u: many('u', 5) });
    const working = sets(server.api);
    await working.syncAll(policy(set('t'), set('u')), [type('t'), type('u')]);
    expect(await working.typeIds()).toEqual(['t', 'u']);

    const notEligible = await working.syncAll({ eligible: false, workingSets: [] }, []);
    expect(notEligible.deleted).toEqual([]);
    expect(await working.typeIds()).toEqual(['t', 'u']);

    expect((await working.syncAll(policy(set('u')), [type('t'), type('u')])).deleted).toEqual([
      't',
    ]);
    expect(await rawChunks(PROFILE, 't')).toEqual([]);
    expect(await working.rows('t')).toBeNull();
    expect(await working.rows('u')).toHaveLength(5);

    expect((await working.syncAll(policy(set('u')), [type('t')])).deleted).toEqual(['u']);
    expect(await working.typeIds()).toEqual([]);
    expect(await working.bytes()).toBe(0);
  });

  it('keeps the old rows of a type whose download fails and goes on with the others', async () => {
    const tables = { t: many('t', 250), u: many('u', 5) };
    const server = fakeApi(tables);
    const working = sets(server.api);
    const both = policy(set('t'), set('u'));
    await working.syncAll(both, [type('t'), type('u')]);
    const before = await rawChunks();

    tables.u = many('u', 7);
    server.failing.add('t');
    const done = await working.syncAll(both, [type('t', 'd2'), type('u', 'd2')]);
    expect(done).toEqual({ downloaded: ['u'], deleted: [], failed: ['t'] });
    expect(await rawChunks()).toEqual(before);
    expect((await working.manifest('t'))?.digest).toBe('d1');
    expect(await working.rows('t')).toHaveLength(250);
    expect(await working.rows('u')).toHaveLength(7);
    await expect(working.syncType(set('t'), type('t', 'd2'))).rejects.toThrow('no network');
  });

  it('replaces a type in one transaction: a failed write leaves the old set whole', async () => {
    const tables = { t: many('t', 150) };
    const working = sets(fakeApi(tables).api);
    await working.syncType(set('t'), type('t'));
    const before = await rawStores();

    tables.t = many('t', 40);
    breakManifestWrites();
    await expect(working.syncType(set('t'), type('t', 'd2'))).rejects.toThrow();
    vi.restoreAllMocks();
    expect(await rawStores()).toEqual(before);
    expect(await working.rows('t')).toHaveLength(150);
  });
});

describe('working sets: the cap', () => {
  it('keeps the newest rows that fit and says how many were cut', async () => {
    const all = many('t', 250);
    const server = fakeApi({ t: all, u: many('u', 50) });
    const whole = sets(server.api);
    await whole.syncType(set('t'), type('t'));
    const full = await whole.bytes();

    const capBytes = Math.floor(full * 0.6);
    const working = sets(server.api, { capBytes });
    await working.syncType(set('t'), type('t'));
    const rows = (await working.rows('t')) ?? [];
    expect(rows.length).toBeGreaterThan(100);
    expect(rows.length).toBeLessThan(200);
    expect(rows).toEqual(all.slice(0, rows.length).map(kept));
    expect((await working.manifest('t'))?.cut).toBe(250 - rows.length);
    expect(await working.bytes()).toBeLessThanOrEqual(capBytes);
    // Nothing that fits is left out: no more than a few rows' room stays free.
    expect(await working.bytes()).toBeGreaterThan(capBytes - 3 * (full / 250));

    // The next type gets only what the others left.
    await working.syncType(set('u'), type('u'));
    expect(await working.bytes()).toBeLessThanOrEqual(capBytes);
    expect((await working.rows('u'))?.length ?? 0).toBeLessThan(5);
    expect(await working.rows('t')).toHaveLength(rows.length);
  });

  it('answers null for a type none of whose rows fit', async () => {
    const working = sets(fakeApi({ t: many('t', 5) }).api, { capBytes: 450 });
    await working.syncType(set('t'), type('t'));
    expect(await working.manifest('t')).toMatchObject({ cut: 5, ids: [] });
    expect(await working.rows('t')).toBeNull();
    expect(await working.bytes()).toBeLessThanOrEqual(450);

    const none = sets(fakeApi({ t: many('t', 5) }).api, { capBytes: 10 });
    await none.syncType(set('t'), type('t'));
    expect(await none.typeIds()).toEqual([]);
    expect(await none.bytes()).toBe(0);
  });

  it('holds when a change adds rows: the oldest go', async () => {
    const server = fakeApi({ t: many('t', 150) });
    const first = sets(server.api);
    await first.syncType(set('t'), type('t'));
    const capBytes = (await first.bytes()) + 100;
    const working = sets(server.api, { capBytes });
    const added = [row('t', 1001), row('t', 1002), row('t', 1003)];
    expect(await working.replaceRows('t', added, [], type('t'))).toBe(true);
    const ids = idsOf(await working.rows('t')) ?? [];
    expect(ids.slice(0, 3)).toEqual(['t-1003', 't-1002', 't-1001']);
    expect(ids.length).toBeLessThan(153);
    expect(ids.slice(3)).toEqual(idsOf(many('t', 150))?.slice(0, ids.length - 3));
    expect((await working.manifest('t'))?.cut).toBe(153 - ids.length);
    expect(await working.bytes()).toBeLessThanOrEqual(capBytes);
  });

  it('cuts one large old row, not many newer small ones', async () => {
    const small = many('t', 60);
    const large = row('t', 0, { values: { name: 'x'.repeat(100_000) } });
    const server = fakeApi({ t: [...small, large] });
    const first = sets(server.api);
    await first.syncType(set('t'), type('t'));
    const working = sets(server.api, { capBytes: await first.bytes() });
    const added = Array.from({ length: 40 }, (_, n) => row('t', 940 - n));
    expect(await working.replaceRows('t', added, [], type('t'))).toBe(true);
    expect(idsOf(await working.rows('t'))).toEqual(idsOf([...added, ...small]));
    expect((await working.manifest('t'))?.cut).toBe(1);
  });
});

describe('working sets: later changes', () => {
  it('replaceRows changes one chunk and the manifest together', async () => {
    const all = many('t', 250);
    const working = sets(fakeApi({ t: all }).api);
    await working.syncType(set('t'), type('t'));
    const chunks = await rawChunks();
    const manifest = await rawManifest();

    // Row 120 (newest first) sits in chunk 1.
    const changed = { ...(all[120] as RecordRow), version: 2 };
    changed.values = { name: 'changed', secret: OFF_VALUE };
    breakManifestWrites();
    await expect(working.replaceRows('t', [changed], [], type('t'))).rejects.toThrow();
    vi.restoreAllMocks();
    expect(await rawChunks()).toEqual(chunks);
    expect(await rawManifest()).toEqual(manifest);

    expect(await working.replaceRows('t', [changed], [], type('t'))).toBe(true);
    const after = await rawChunks();
    expect(after[0]).toEqual(chunks[0]);
    expect(after[1]).not.toEqual(chunks[1]);
    expect(after[2]).toEqual(chunks[2]);
    expect(await rawManifest()).not.toEqual(manifest);
    const open = await unseal(key, after[1]?.sealed as never, offlineRowsAad(PROFILE, 't', 1));
    expect(JSON.stringify(open)).not.toContain(OFF_VALUE);
    const rows = await working.rows('t');
    expect(rows).toHaveLength(250);
    expect(rows?.find((r) => r.id === changed.id)).toEqual(kept(changed));
  });

  it('adds new rows in order, drops rows, empties chunks and keeps maxRows', async () => {
    const all = many('t', 200);
    const working = sets(fakeApi({ t: all }).api);
    await working.syncType(set('t', 200), type('t'));

    const newer = row('t', 900);
    const foreign = row('u', 901);
    expect(await working.replaceRows('t', [newer, foreign], [], type('t'))).toBe(true);
    let ids = idsOf(await working.rows('t')) ?? [];
    expect(ids).toHaveLength(200);
    expect(ids[0]).toBe(newer.id);
    expect(ids).not.toContain('t-0001');
    expect(ids).not.toContain(foreign.id);

    // Every row of chunk 0 goes, so does the chunk.
    const first = all.slice(0, 100).map((r) => r.id);
    expect(await working.replaceRows('t', [], [...first, newer.id], type('t'))).toBe(true);
    ids = idsOf(await working.rows('t')) ?? [];
    expect(ids).toEqual(all.slice(100, 199).map((r) => r.id));
    const manifest = await working.manifest('t');
    expect(manifest?.chunks).toBe((await rawChunks()).length);
    expect(manifest?.chunks).toBe(1);

    const bulk = Array.from({ length: 101 }, (_, n) => row('t', 2000 + n));
    expect(await working.replaceRows('t', bulk, [], type('t'))).toBe(true);
    expect(await working.rows('t')).toHaveLength(200);
    expect((await working.manifest('t'))?.chunks).toBe(2);
  });

  it('ignores a changed row older than the version kept', async () => {
    const newer = row('t', 3, { version: 3, values: { name: 'newer' } });
    const working = sets(fakeApi({ t: [newer, row('t', 1)] }).api);
    await working.syncType(set('t'), type('t'));
    const late = row('t', 2, { id: newer.id, version: 2, values: { name: 'older' } });
    expect(await working.replaceRows('t', [late], [], type('t'))).toBe(true);
    expect(await working.rows('t')).toEqual([newer, kept(row('t', 1))]);
    expect((await working.manifest('t'))?.ids[0]).toMatchObject({ id: newer.id, version: 3 });
  });

  it('patches no set of another digest or none at all', async () => {
    const working = sets(fakeApi({ t: many('t', 3) }).api);
    expect(await working.replaceRows('t', [row('t', 9)], [], type('t'))).toBe(false);
    await working.syncType(set('t'), type('t'));
    const before = await rawStores();
    expect(await working.replaceRows('t', [row('t', 9)], [], type('t', 'd2'))).toBe(false);
    expect(await rawStores()).toEqual(before);
  });

  it('stampChecked rewrites only the manifest', async () => {
    const working = sets(fakeApi({ t: many('t', 3) }).api);
    await working.syncType(set('t'), type('t'));
    const chunks = await rawChunks();
    const before = await working.manifest('t');
    const at = new Date(BASE + 60_000).toISOString();
    await working.stampChecked('t', at);
    await working.stampChecked('u', at);
    expect(await working.manifest('t')).toEqual({ ...before, checkedAt: at });
    expect(await rawChunks()).toEqual(chunks);
    expect(await working.typeIds()).toEqual(['t']);
  });

  it('applies a change made during a download to what the download stored', async () => {
    const server = fakeApi({ t: many('t', 3) });
    const working = sets(server.api);
    await working.syncType(set('t'), type('t'));
    const release = server.hold();
    const downloading = working.syncType(set('t'), type('t'));
    const patching = working.replaceRows('t', [row('t', 9)], [], type('t'));
    release();
    await downloading;
    expect(await patching).toBe(true);
    expect(await working.rows('t')).toHaveLength(4);
  });
});

describe('working sets: profiles and the wipe', () => {
  it('leaves the rows of another profile as they are', async () => {
    const server = fakeApi({ t: many('t', 120) });
    const mine = sets(server.api);
    const theirs = sets(server.api, { profile: OTHER });
    await theirs.syncType(set('t'), type('t'));
    const before = [await rawChunks(OTHER), await rawManifest(OTHER)];

    await mine.syncAll(policy(set('t')), [type('t')]);
    expect(await mine.replaceRows('t', [row('t', 999)], [], type('t'))).toBe(true);
    await mine.syncAll(policy(), []);
    await mine.syncType(set('t'), type('t'));
    await mine.wipe();
    expect([await rawChunks(OTHER), await rawManifest(OTHER)]).toEqual(before);
    expect(await mine.typeIds()).toEqual([]);
    expect(await mine.rows('t')).toBeNull();
    expect(await mine.bytes()).toBe(0);
    expect(await theirs.rows('t')).toHaveLength(120);
  });

  it('writes nothing of a download that a wipe overtook', async () => {
    const server = fakeApi({ t: many('t', 250), u: many('u', 3) });
    const working = sets(server.api);
    const release = server.hold();
    const syncing = working.syncAll(policy(set('t'), set('u')), [type('t'), type('u')]);
    await vi.waitFor(() => expect(server.calls).toHaveLength(1));
    await working.wipe();
    release();
    expect(await syncing).toEqual({ downloaded: [], deleted: [], failed: [] });
    expect(server.calls).toHaveLength(1);
    expect(await working.typeIds()).toEqual([]);
    expect(await working.bytes()).toBe(0);
  });

  it('opens nothing under another device key, and downloads again', async () => {
    const server = fakeApi({ t: many('t', 3) });
    await sets(server.api).syncType(set('t'), type('t'));
    const other = sets(server.api, { deviceKey: await makeKey() });
    expect(await other.rows('t')).toBeNull();
    expect(await other.manifest('t')).toBeNull();
    const done = await other.syncAll(policy(set('t')), [type('t')]);
    expect(done.downloaded).toEqual(['t']);
    expect(await other.rows('t')).toHaveLength(3);
  });
});
