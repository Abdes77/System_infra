// The queue on IndexedDB (T21CS03a, docs/design/part-21.md 3.2, 4.1, 4.3; Q21.36): the cases of
// `test/offline/storage.test.ts` against `idbQueueStorage`, the engine on it across a reload,
// sealing, atomic writes, two tabs, other profiles, rows no reader knows and T13A's format wipe.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createOfflineQueue,
  DEVICE_DB,
  DEVICE_FORMAT,
  idbQueueStorage,
  offlineQueueAad,
  openDeviceStore,
  QUEUE_FORMAT,
  QUEUE_READERS,
  QUEUE_STORE,
  type QueueItem,
  type QueueRow,
  type QueueStorage,
  seal,
  unseal,
} from '../../src/index.ts';
import { openRaw, putRaw, rawRows, rawStores } from '../device/fake-idb.ts';

const PROFILE = 'ten:u';
const OTHER = 'ten:other';
const MARKER = 'marker-typed-by-the-user';

const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

let key: CryptoKey;

const makeKey = (): Promise<CryptoKey> =>
  crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

const storage = (profile = PROFILE): QueueStorage => idbQueueStorage({ profile, key });

function item(seq: number, extra: Partial<QueueItem> = {}): QueueItem {
  return {
    seq,
    commandId: `c${seq}`,
    kind: 'update',
    typeId: 't',
    recordId: 'r',
    base: 1,
    after: null,
    values: { a: 'x' },
    madeAt: new Date(0).toISOString(),
    tenantId: 'ten',
    userId: 'u',
    state: 'pending',
    attempts: 0,
    nextAttemptAt: null,
    problem: null,
    ...extra,
  };
}

/** The raw rows of the store `queue`, the counter rows included. */
async function rawQueue(): Promise<QueueRow[]> {
  return ((await rawStores())[QUEUE_STORE] ?? []) as QueueRow[];
}

/** Writes raw rows into `queue`, as another build or a copy of the disk would. */
async function putQueueRows(rows: QueueRow[]): Promise<void> {
  const db = await openRaw();
  try {
    const tx = db.transaction([QUEUE_STORE], 'readwrite');
    for (const row of rows) await done(tx.objectStore(QUEUE_STORE).put(row));
  } finally {
    db.close();
  }
}

async function rawRow(profile: string, seq: number): Promise<QueueRow> {
  const row = (await rawQueue()).find((r) => r.profile === profile && r.seq === seq);
  if (!row) throw new Error(`no row ${seq}`);
  return row;
}

const seqs = async (s: QueueStorage) => (await s.load()).map((i) => i.seq);

beforeEach(async () => {
  await done(indexedDB.deleteDatabase(DEVICE_DB));
  key = await makeKey();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('idbQueueStorage: the cases of the memory storage', () => {
  it('loads copies in seq order', async () => {
    const s = storage();
    await s.write([item(3), item(1)], []);
    const a = await s.load();
    expect(a).toEqual([item(1), item(3)]);
    const first = a[0] as QueueItem;
    first.state = 'held';
    (first.values as Record<string, string>).a = 'changed';
    const b = (await s.load())[0] as QueueItem;
    expect(b.state).toBe('pending');
    expect(b.values).toEqual({ a: 'x' });
  });

  it('writes the items as they were at the call', async () => {
    const s = storage();
    const mine = item(1);
    const writing = s.write([mine], []);
    mine.state = 'held';
    (mine.values as Record<string, string>).a = 'changed';
    await writing;
    expect(await s.load()).toEqual([item(1)]);
  });

  it('puts and removes in one write', async () => {
    const s = storage();
    await s.write([item(1), item(2)], []);
    await s.write([item(2, { state: 'held' }), item(5)], [1]);
    const all = await s.load();
    expect(all.map((i) => [i.seq, i.state])).toEqual([
      [2, 'held'],
      [5, 'pending'],
    ]);
  });

  it('rejects a seq in both lists, a seq below 1 and a broken item, and changes nothing', async () => {
    const s = storage();
    await s.write([item(1)], []);
    const before = await rawQueue();
    const broken = item(2, { base: undefined as unknown as number });
    for (const [put, remove] of [
      [[item(1, { state: 'held' }), item(2)], [1]],
      [[item(2), item(0)], []],
      [[item(2)], [0]],
      [[item(3), broken], [1]],
    ] as [QueueItem[], number[]][]) {
      await expect(s.write(put, remove)).rejects.toBeInstanceOf(TypeError);
    }
    expect(await rawQueue()).toEqual(before);
    expect((await s.load()).map((i) => [i.seq, i.state])).toEqual([[1, 'pending']]);
  });

  it('nextSeq grows and never repeats', async () => {
    const s = storage();
    expect(await s.nextSeq()).toBe(1);
    expect(await s.nextSeq()).toBe(2);
    await s.write([item(2)], []);
    await s.write([], [2]);
    expect(await s.nextSeq()).toBe(3);
    const t = storage(OTHER);
    await t.write([item(7), item(4)], []);
    expect(await t.nextSeq()).toBe(8);
    await t.write([], [7, 8]);
    expect(await t.nextSeq()).toBe(9);
    // A number that was only written, never asked for, is not given out again either.
    await t.write([item(20)], []);
    await t.write([], [20]);
    expect(await t.nextSeq()).toBe(21);
    // Nor is the number of a stored row, should the counter be behind it.
    await putQueueRows([{ ...(await rawRow(PROFILE, 0)), last: 0 } as unknown as QueueRow]);
    await s.write([item(3)], []);
    await putQueueRows([{ ...(await rawRow(PROFILE, 0)), last: 0 } as unknown as QueueRow]);
    expect(await s.nextSeq()).toBe(4);
  });

  it('counts the bytes of the sealed rows of the profile', async () => {
    const s = storage();
    const size = async (seq: number) =>
      new TextEncoder().encode(JSON.stringify(await rawRow(PROFILE, seq))).length;
    expect(await s.bytes()).toBe(0);
    await s.write([item(1)], []);
    await storage(OTHER).write([item(1)], []);
    const one = await s.bytes();
    expect(one).toBe(await size(1));
    await s.write([item(2, { values: { a: 'é' } })], []);
    const two = await s.bytes();
    expect(two).toBe(one + (await size(2)));
    await s.write([], [1]);
    expect(await s.bytes()).toBeLessThan(two);
    expect(await s.bytes()).toBe(await size(2));
  });

  it('refuses an empty profile name', () => {
    expect(() => idbQueueStorage({ profile: '', key })).toThrow(TypeError);
  });
});

describe('idbQueueStorage: the engine across a reload', () => {
  const open = () => {
    let id = 0;
    return createOfflineQueue({
      storage: storage(),
      profile: { tenantId: 'ten', userId: 'u' },
      newId: () => `cmd-${Date.now()}-${++id}`,
      now: () => Date.parse('2026-12-21T10:00:00.000Z'),
    });
  };

  it('keeps the same items and states, and nothing typed is readable at rest', async () => {
    const queue = await open();
    await queue.enqueue({
      kind: 'create',
      typeId: 'type-a',
      recordId: 'record-one',
      values: { name: MARKER },
    });
    const update = await queue.enqueue({
      kind: 'update',
      typeId: 'type-a',
      recordId: 'record-two',
      base: 1,
      values: { name: `${MARKER}-2` },
    });
    await queue.markSending(update?.seq as number);
    await queue.settle(update?.seq as number, {
      kind: 'conflict',
      problem: {
        code: 'CONFLICT',
        message: `${MARKER}-problem`,
        fields: ['name'],
        current: {
          id: 'record-two',
          typeId: 'type-a',
          ownerId: null,
          createdAt: '2026-12-01T00:00:00.000Z',
          createdBy: null,
          updatedAt: '2026-12-01T00:00:00.000Z',
          updatedBy: null,
          version: 2,
          values: { name: `${MARKER}-theirs` },
        },
      },
    });
    await queue.enqueue({
      kind: 'update',
      typeId: 'type-a',
      recordId: 'record-two',
      base: 2,
      values: { name: `${MARKER}-3` },
    });
    await queue.enqueue({ kind: 'remove', typeId: 'type-a', recordId: 'record-three', base: 4 });
    const before = queue.items();
    expect(before.map((i) => i.state)).toEqual(['pending', 'conflict', 'held', 'pending']);

    const again = await open();
    expect(again.items()).toEqual(before);

    const raw = JSON.stringify(await rawQueue());
    for (const typed of [MARKER, 'record-one', 'record-two', 'type-a', 'CONFLICT']) {
      expect(raw).not.toContain(typed);
    }
    expect(JSON.stringify(await rawStores())).not.toContain(MARKER);
  });
});

describe('idbQueueStorage: atomic writes and two tabs', () => {
  it.each(['a put that throws', 'a transaction that aborts'])(
    'leaves the store as before when IndexedDB refuses a write: %s',
    async (how) => {
      const s = storage();
      await s.write([item(1), item(2)], []);
      const before = await rawQueue();
      const original = IDBObjectStore.prototype.put;
      let calls = 0;
      const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
        this: IDBObjectStore,
        value: unknown,
      ) {
        calls += 1;
        if (calls < 2) return original.call(this, value);
        if (how === 'a put that throws') throw new DOMException('full', 'QuotaExceededError');
        const request = original.call(this, value);
        this.transaction.abort();
        return request;
      });
      await expect(s.write([item(2, { state: 'held' }), item(3)], [1])).rejects.toBeTruthy();
      expect(calls).toBe(2);
      spy.mockRestore();
      expect(await rawQueue()).toEqual(before);
      expect(await s.load()).toEqual([item(1), item(2)]);
      expect(await s.nextSeq()).toBe(3);
    },
  );

  it('gives two tabs of one profile different numbers', async () => {
    const mine = storage();
    // A second copy of the modules has its own connection, as another tab has.
    vi.resetModules();
    const otherTab = await import('../../src/offline-app/idb-queue.ts');
    const theirs = otherTab.idbQueueStorage({ profile: PROFILE, key });
    const numbers = await Promise.all(
      Array.from({ length: 10 }, () => [mine.nextSeq(), theirs.nextSeq()]).flat(),
    );
    expect([...numbers].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, n) => n + 1));
  });
});

describe('idbQueueStorage: rows it does not take', () => {
  // One name sorts before `PROFILE` and one after it (and starts with it): both ends of the range.
  it.each([OTHER, `${PROFILE}2`])(
    'never reads, writes or removes the rows of %s',
    async (other) => {
      const theirs = storage(other);
      await theirs.write([item(1, { userId: 'other' }), item(2, { userId: 'other' })], []);
      const rowsOfTheirs = async () => (await rawQueue()).filter((r) => r.profile === other);
      const before = await rowsOfTheirs();
      const mine = storage();
      expect(await mine.load()).toEqual([]);
      expect(await mine.bytes()).toBe(0);
      expect(await mine.nextSeq()).toBe(1);
      await mine.write([item(1)], [2]);
      await mine.write([], [1]);
      expect(await rowsOfTheirs()).toEqual(before);
      expect(await seqs(theirs)).toEqual([1, 2]);
    },
  );

  it('keeps and does not return a row of an unknown format', async () => {
    const s = storage();
    await s.write([item(1), item(5)], []);
    const later = { ...(await rawRow(PROFILE, 5)), format: QUEUE_FORMAT + 1 };
    await putQueueRows([later]);
    expect(await seqs(s)).toEqual([1]);
    await s.write([item(1, { state: 'held' })], []);
    await s.write([], [1]);
    expect(await s.load()).toEqual([]);
    expect(await rawRow(PROFILE, 5)).toEqual(later);
    expect(await s.nextSeq()).toBe(6);
  });

  it('opens a row only at its own profile and seq and under its own key', async () => {
    const s = storage();
    await s.write([item(1)], []);
    const row = await rawRow(PROFILE, 1);
    await putQueueRows([
      { ...row, seq: 2 },
      { ...row, profile: OTHER },
    ]);
    expect(await seqs(s)).toEqual([1]);
    expect(await seqs(storage(OTHER))).toEqual([]);
    const wrongKey = idbQueueStorage({ profile: PROFILE, key: await makeKey() });
    expect(await wrongKey.load()).toEqual([]);
    // None of them was removed.
    expect((await rawQueue()).filter((r) => r.seq > 0)).toHaveLength(3);
    expect(await unseal(key, row.sealed, offlineQueueAad(PROFILE, 1))).toEqual(item(1));
  });

  it('stays readable when T13A wipes a profile of another DEVICE_FORMAT', async () => {
    const store = await openDeviceStore(PROFILE);
    await store.setProfile({ storeId: 's', branding: null });
    const s = storage();
    await s.write([item(1), item(2)], []);
    const [profile] = (await rawRows()).profiles as Record<string, unknown>[];
    await putRaw('profiles', [{ ...profile, format: DEVICE_FORMAT + 1 }]);
    await openDeviceStore(PROFILE);
    expect((await rawRows()).profiles).toEqual([]);
    expect(await s.load()).toEqual([item(1), item(2)]);
    expect(await s.nextSeq()).toBe(3);
  });
});

describe('QUEUE_READERS', () => {
  it('has a reader for every format up to the current one', () => {
    for (let format = 1; format <= QUEUE_FORMAT; format++) {
      expect(typeof QUEUE_READERS[format]).toBe('function');
    }
  });

  it('reads a row of format 1 as written here by hand', async () => {
    // The stored shape of format 1, frozen: a later build must still open it.
    const stored = {
      seq: 4,
      commandId: 'c4',
      kind: 'remove',
      typeId: 't',
      recordId: 'r',
      base: 3,
      after: 2,
      values: null,
      madeAt: '2026-12-01T10:00:00.000Z',
      tenantId: 'ten',
      userId: 'u',
      state: 'refused',
      attempts: 2,
      nextAttemptAt: '2026-12-01T10:05:00.000Z',
      problem: {
        code: 'VALIDATION',
        message: 'no',
        reason: 'r',
        issues: [
          { path: 'a', code: 'required' },
          { path: '', code: 'rule_failed', ruleId: 'r1' },
        ],
        current: null,
        waitReason: 'w',
      },
    };
    await storage().write([], [1]);
    await putQueueRows([
      {
        profile: PROFILE,
        seq: 4,
        format: 1,
        sealed: await seal(key, stored, `erp-offline-queue-v1|${PROFILE}|4`),
      },
    ]);
    expect(await storage().load()).toEqual([stored]);
  });

  it('refuses a value with a missing or wrong field', () => {
    const read = QUEUE_READERS[1] as (opened: unknown) => QueueItem | null;
    expect(read(item(1))).toEqual(item(1));
    for (const field of Object.keys(item(1))) {
      const without: Record<string, unknown> = { ...item(1) };
      delete without[field];
      expect(read(without), `without ${field}`).toBeNull();
      expect(read({ ...item(1), [field]: true }), `${field}: true`).toBeNull();
    }
    for (const wrong of [
      null,
      'item',
      [],
      { ...item(1), kind: 'toString' },
      { ...item(1), state: 'constructor' },
      { ...item(1), kind: 'remove' },
      { ...item(1), values: null },
      { ...item(1), madeAt: 'soon' },
      { ...item(1), problem: { code: 'X' } },
      { ...item(1), problem: { code: 'X', message: 'm', fields: [1] } },
      { ...item(1), problem: { code: 'X', message: 'm', issues: [{}] } },
      {
        ...item(1),
        problem: { code: 'X', message: 'm', issues: [{ path: '', code: 'c', ruleId: 7 }] },
      },
      { ...item(1), problem: { code: 'X', message: 'm', current: { id: 'r' } } },
    ]) {
      expect(read(wrong), JSON.stringify(wrong)).toBeNull();
    }
  });
});
