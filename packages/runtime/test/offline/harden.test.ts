// The engine read end to end against design 2.10 to 2.14 and 4.1 (T21AS08): the profile rule,
// failure paths of `storage.write`, another tab's writes, times, the bounds of the back-off and
// the purity of `src/offline`. Each case builds its items through `memoryQueueStorage(initial)`
// and runs the queue on a fake clock.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createOfflineQueue,
  memoryQueueStorage,
  OFFLINE_QUEUE_TEXT,
  type OfflineQueue,
  QUEUE_SEND_AFTER_DAYS,
  type QueueItem,
  QueueRecordGoneError,
  type QueueStorage,
} from '../../src/index.ts';

const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
const RECENT = new Date(NOW - DAY).toISOString();
/** An ISO string in UTC, as `Date.prototype.toISOString` writes it. */
const UTC_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const SRC = join(import.meta.dirname, '../../src/offline');

function item(seq: number, extra: Partial<QueueItem> = {}): QueueItem {
  return {
    seq,
    commandId: `c${seq}`,
    kind: 'update',
    typeId: 'deal',
    recordId: 'r',
    base: 4,
    after: null,
    values: { a: 'x' },
    madeAt: RECENT,
    tenantId: 'ten',
    userId: 'u',
    state: 'pending',
    attempts: 0,
    nextAttemptAt: null,
    problem: null,
    ...extra,
  };
}

function row(id: string, version: number) {
  return {
    id,
    typeId: 'deal',
    ownerId: 'u',
    createdAt: RECENT,
    createdBy: 'u',
    updatedAt: RECENT,
    updatedBy: 'u',
    version,
    values: { a: 'theirs' },
  };
}

/** A storage that counts its writes and can make its next ones fail. */
function failing(initial: readonly QueueItem[] = []) {
  const inner = memoryQueueStorage(initial);
  const state = { fail: 0, writes: 0 };
  const storage: QueueStorage = {
    load: () => inner.load(),
    bytes: () => inner.bytes(),
    nextSeq: () => inner.nextSeq(),
    async write(put, remove) {
      if (state.fail > 0) {
        state.fail -= 1;
        throw new Error('disk full');
      }
      state.writes += 1;
      return inner.write(put, remove);
    },
  };
  return { storage, state };
}

async function open(
  storage: QueueStorage,
  opts: { tenantId?: string; userId?: string; random?: () => number; now?: () => number } = {},
) {
  const clock = { now: NOW };
  let n = 0;
  const queue = await createOfflineQueue({
    storage,
    profile: { tenantId: opts.tenantId ?? 'ten', userId: opts.userId ?? 'u' },
    newId: () => `${opts.userId ?? 'u'}-new${++n}`,
    now: opts.now ?? (() => clock.now),
    random: opts.random ?? (() => 0.5),
  });
  let heard = 0;
  queue.subscribe(() => {
    heard += 1;
  });
  return { queue, clock, heard: () => heard };
}

afterEach(() => {
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------------------------

describe('one profile per queue (design 2.16, 2.17)', () => {
  const ours = item(1);
  const otherUser = item(2, { userId: 'u2', recordId: 'x', state: 'sending' });
  const otherTenant = item(3, { tenantId: 'ten2', recordId: 'y', kind: 'create', base: null });

  it('items of another profile are never shown, counted, sent, written or removed', async () => {
    const { storage, state } = failing([ours, otherUser, otherTenant]);
    const { queue } = await open(storage);
    // The restart turned none of the other profile's `sending` items back.
    expect(state.writes).toBe(0);
    expect(queue.items()).toEqual([ours]);
    expect(queue.counts()).toEqual({ waiting: 1, attention: 0 });
    expect([...queue.pending().keys()]).toEqual(['deal']);
    expect(queue.pending().get('deal')?.patches.has('x')).toBe(false);
    expect(queue.next(NOW, { ignoreBackoff: true })?.seq).toBe(1);
    await queue.settle(1, { kind: 'applied', row: null });
    expect(queue.next(NOW, { ignoreBackoff: true })).toBeNull();
    // A record the other profile holds is a new record for this one.
    const created = await queue.enqueue({
      kind: 'create',
      typeId: 'deal',
      recordId: 'y',
      values: { a: 'mine' },
    });
    expect(created).toMatchObject({ tenantId: 'ten', userId: 'u', after: null });
    await queue.discard(2);
    await queue.discard(3);
    await queue.reload();
    const stored = await storage.load();
    expect(stored.filter((i) => i.seq === 2 || i.seq === 3)).toEqual([otherUser, otherTenant]);
    expect(queue.items().map((i) => i.recordId)).toEqual(['y']);
  });

  it('markSending, retry and resolveConflict never reach another profile’s item', async () => {
    const theirs = item(1, {
      userId: 'u2',
      state: 'conflict',
      problem: { code: 'CONFLICT', message: 'm', current: row('r', 7) },
    });
    const refused = item(2, { userId: 'u2', recordId: 's', state: 'refused' });
    const pending = item(3, { userId: 'u2', recordId: 't' });
    const { storage, state } = failing([theirs, refused, pending]);
    const { queue } = await open(storage);
    expect(await queue.markSending(3)).toBeNull();
    await expect(queue.retry(2)).rejects.toThrow(TypeError);
    await expect(queue.resolveConflict(1, { a: 'mine' })).rejects.toThrow(TypeError);
    expect(state.writes).toBe(0);
    expect(await storage.load()).toEqual([theirs, refused, pending]);
  });

  it('every item the queue makes carries its tenantId and userId', async () => {
    const { storage } = failing();
    const { queue } = await open(storage, { tenantId: 't9', userId: 'u9' });
    await queue.enqueue({ kind: 'create', typeId: 'deal', recordId: 'a', values: { a: '1' } });
    await queue.enqueue({ kind: 'update', typeId: 'deal', recordId: 'a', base: 1, values: {} });
    const sending = await queue.markSending(1);
    await queue.enqueue({ kind: 'update', typeId: 'deal', recordId: 'a', base: 1, values: {} });
    await queue.settle(sending?.seq ?? 0, {
      kind: 'conflict',
      problem: { code: 'CONFLICT', message: 'm', current: row('a', 3) },
    });
    for (const i of await storage.load()) expect(i).toMatchObject({ tenantId: 't9', userId: 'u9' });
  });

  it('two queues of two profiles on one storage each see and send only their own', async () => {
    const { storage } = failing();
    const a = await open(storage, { userId: 'ua' });
    const b = await open(storage, { userId: 'ub' });
    await a.queue.enqueue({ kind: 'create', typeId: 'deal', recordId: 'r', values: { a: 'A' } });
    await b.queue.enqueue({ kind: 'create', typeId: 'deal', recordId: 'r', values: { a: 'B' } });
    await a.queue.reload();
    expect(a.queue.items().map((i) => i.userId)).toEqual(['ua']);
    expect(b.queue.items().map((i) => i.userId)).toEqual(['ub']);
    expect(a.queue.next(NOW)?.values).toEqual({ a: 'A' });
    expect(b.queue.next(NOW)?.values).toEqual({ a: 'B' });
    expect(new Set((await storage.load()).map((i) => i.seq)).size).toBe(2);
  });

  it('two queues of two profiles in one page share nothing', async () => {
    const a = await open(memoryQueueStorage(), { userId: 'ua' });
    const b = await open(memoryQueueStorage(), { tenantId: 'other', userId: 'ub' });
    await a.queue.enqueue({ kind: 'create', typeId: 'deal', recordId: 'r', values: { a: 'A' } });
    await a.queue.markSending(1);
    expect(b.queue.items()).toEqual([]);
    expect(b.queue.counts()).toEqual({ waiting: 0, attention: 0 });
    expect(b.heard()).toBe(0);
    const theirs = await b.queue.enqueue({
      kind: 'create',
      typeId: 'deal',
      recordId: 'r',
      values: { a: 'B' },
    });
    // Its own numbering, its own ids, its own memory.
    expect(theirs).toMatchObject({ seq: 1, commandId: 'ub-new1', state: 'pending' });
    expect(a.queue.items()).toMatchObject([{ seq: 1, state: 'sending', userId: 'ua' }]);
    expect(a.heard()).toBe(2);
    expect(b.heard()).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------

describe('a write that rejects leaves memory and storage as they were', () => {
  const conflict = item(1, {
    state: 'conflict',
    problem: { code: 'CONFLICT', message: 'm', current: row('r', 7) },
  });
  const cases: [string, QueueItem[], (q: OfflineQueue) => Promise<unknown>][] = [
    [
      'enqueue of a new record',
      [item(1)],
      (q) => q.enqueue({ kind: 'create', typeId: 'deal', recordId: 'n', values: { a: '1' } }),
    ],
    [
      'enqueue that merges',
      [item(1)],
      (q) => q.enqueue({ kind: 'update', typeId: 'deal', recordId: 'r', base: 4, values: {} }),
    ],
    [
      'enqueue of a remove that cancels a create',
      [item(1, { kind: 'create', base: null })],
      (q) => q.enqueue({ kind: 'remove', typeId: 'deal', recordId: 'r', base: 1 }),
    ],
    ['markSending', [item(1)], (q) => q.markSending(1)],
    ['settle applied', [item(1)], (q) => q.settle(1, { kind: 'applied', row: row('r', 5) })],
    ['settle retry', [item(1)], (q) => q.settle(1, { kind: 'retry' })],
    [
      'settle refused',
      [item(1), item(2, { after: 1 })],
      (q) => q.settle(1, { kind: 'refused', problem: { code: 'FORBIDDEN', message: 'm' } }),
    ],
    ['resolveConflict', [conflict], (q) => q.resolveConflict(1, { a: 'mine' })],
    ['discard', [item(1), item(2, { after: 1 })], (q) => q.discard(1)],
    [
      'retry',
      [item(1, { state: 'refused', problem: { code: 'FORBIDDEN', message: 'm' } })],
      (q) => q.retry(1),
    ],
  ];

  it.each(cases)('%s', async (_name, initial, run) => {
    const { storage, state } = failing(initial);
    const { queue, heard } = await open(storage);
    const items = queue.items();
    const stored = await storage.load();
    const bytes = await storage.bytes();
    state.fail = 1;
    await expect(run(queue)).rejects.toThrow('disk full');
    expect(queue.items()).toEqual(items);
    expect(await storage.load()).toEqual(stored);
    expect(await storage.bytes()).toBe(bytes);
    expect(heard()).toBe(0);
    // The queue still works: the same call goes through once the storage takes it.
    await run(queue);
    expect(state.writes).toBe(1);
    expect(heard()).toBe(1);
  });

  it('the first load: a failed restart write opens no queue and changes nothing', async () => {
    const prior = [item(1, { state: 'sending' })];
    const { storage, state } = failing(prior);
    state.fail = 1;
    await expect(open(storage)).rejects.toThrow('disk full');
    expect(await storage.load()).toEqual(prior);
    const { queue } = await open(storage);
    expect(queue.items()).toEqual([{ ...prior[0], state: 'pending', attempts: 1 }]);
  });
});

describe('another tab’s write is seen at the next operation (storage first)', () => {
  async function twoTabs() {
    const { storage, state } = failing();
    const mine = await open(storage);
    const theirs = await open(storage);
    await theirs.queue.enqueue({ kind: 'create', typeId: 'deal', recordId: 'r', values: {} });
    expect(mine.queue.items()).toEqual([]);
    return { mine, theirs, state };
  }

  it.each([
    ['settle of an item that is gone', (q: OfflineQueue) => q.settle(9, { kind: 'retry' })],
    ['discard of an item that is gone', (q: OfflineQueue) => q.discard(9)],
    ['markSending of an item that is gone', (q: OfflineQueue) => q.markSending(9)],
    ['reload', (q: OfflineQueue) => q.reload()],
  ])('%s: memory follows the storage, the listeners hear it once', async (_name, run) => {
    const { mine, state } = await twoTabs();
    const writes = state.writes;
    await run(mine.queue);
    expect(state.writes).toBe(writes);
    expect(mine.queue.items().map((i) => i.recordId)).toEqual(['r']);
    expect(mine.heard()).toBe(1);
    await mine.queue.reload();
    expect(mine.heard()).toBe(1);
  });

  it('a refused call: memory still follows the storage it read (T21AS08 review)', async () => {
    const { storage, state } = failing([
      item(1, { state: 'refused', problem: { code: 'FORBIDDEN', message: 'm' } }),
    ]);
    const mine = await open(storage);
    const theirs = await open(storage);
    // Another tab sends the refused item again and then removes a record.
    await theirs.queue.retry(1);
    await theirs.queue.enqueue({ kind: 'remove', typeId: 'deal', recordId: 'g', base: 2 });
    expect(mine.queue.items().map((i) => i.state)).toEqual(['refused']);
    const writes = state.writes;
    await expect(mine.queue.retry(1)).rejects.toThrow(TypeError);
    expect(mine.queue.items().map((i) => [i.recordId, i.state])).toEqual([
      ['r', 'pending'],
      ['g', 'pending'],
    ]);
    expect(mine.heard()).toBe(1);
    await theirs.queue.discard(1);
    await expect(
      mine.queue.enqueue({ kind: 'update', typeId: 'deal', recordId: 'g', base: 2, values: {} }),
    ).rejects.toThrow(QueueRecordGoneError);
    expect(mine.queue.items().map((i) => i.recordId)).toEqual(['g']);
    expect(mine.heard()).toBe(2);
    expect(state.writes).toBe(writes + 1);
  });

  it('markSending of an item another tab marked: null, and next() moves past it', async () => {
    const { mine, theirs } = await twoTabs();
    await theirs.queue.enqueue({ kind: 'create', typeId: 'deal', recordId: 's', values: {} });
    await mine.queue.reload();
    await theirs.queue.markSending(1);
    expect(mine.queue.next(NOW)?.seq).toBe(1);
    expect(await mine.queue.markSending(1)).toBeNull();
    expect(mine.queue.next(NOW)?.seq).toBe(2);
  });

  it('a throwing listener does not break the queue: calls resolve and memory is current', async () => {
    const { storage } = failing();
    const { queue, heard } = await open(storage);
    queue.subscribe(() => {
      throw new Error('a view failed');
    });
    await expect(
      queue.enqueue({ kind: 'create', typeId: 'deal', recordId: 'r', values: {} }),
    ).resolves.toMatchObject({ seq: 1 });
    await expect(queue.markSending(1)).resolves.toMatchObject({ state: 'sending' });
    await expect(queue.settle(1, { kind: 'applied', row: null })).resolves.toBeUndefined();
    expect(queue.items()).toEqual([]);
    expect(heard()).toBe(3);
  });
});

// ---------------------------------------------------------------------------------------------

describe('times (design 4.1: ISO strings in UTC)', () => {
  it('every time the engine stores is an ISO string in UTC', async () => {
    const { storage } = failing([
      item(1, { state: 'refused', problem: { code: 'FORBIDDEN', message: 'm' } }),
      item(2, { recordId: 'o', madeAt: new Date(NOW - 20 * DAY).toISOString() }),
      item(3, {
        recordId: 'k',
        state: 'conflict',
        problem: { code: 'CONFLICT', message: 'm', current: row('k', 9) },
      }),
    ]);
    const { queue } = await open(storage);
    await queue.enqueue({ kind: 'create', typeId: 'deal', recordId: 'n', values: {} });
    await queue.enqueue({ kind: 'create', typeId: 'deal', recordId: 'w', values: {} });
    await queue.settle(4, { kind: 'retry' });
    await queue.settle(5, { kind: 'wait', problem: { code: 'RATE_LIMITED', message: 'm' } });
    await queue.retry(1);
    await queue.retry(2);
    await queue.resolveConflict(3, { a: 'mine' });
    const times = (await storage.load()).flatMap((i) => [i.madeAt, i.nextAttemptAt]);
    expect(times.filter((t) => t !== null)).toHaveLength(7);
    for (const t of times) {
      if (t === null) continue;
      expect(t).toMatch(UTC_ISO);
      expect(new Date(t).toISOString()).toBe(t);
    }
  });

  it('madeAt ages by now(), never by the system clock', async () => {
    // The system clock says a year later; the queue's own clock says otherwise.
    vi.spyOn(Date, 'now').mockReturnValue(NOW + 365 * DAY);
    const { storage } = failing([item(1)]);
    const { queue, clock } = await open(storage);
    expect(queue.items()[0]?.state).toBe('pending');
    expect(queue.next(NOW)?.seq).toBe(1);
    const made = await queue.enqueue({ kind: 'create', typeId: 'deal', recordId: 'n', values: {} });
    expect(made?.madeAt).toBe(new Date(NOW).toISOString());
    clock.now = Date.parse(RECENT) + QUEUE_SEND_AFTER_DAYS * DAY + 1;
    expect(queue.items()[0]).toMatchObject({ state: 'old', problem: { code: 'OLD' } });
    expect(queue.counts()).toEqual({ waiting: 1, attention: 1 });
  });
});

describe('bounds of the back-off (design 2.12)', () => {
  const randoms: [string, () => number][] = [
    ['0', () => 0],
    ['0.999999', () => 0.999999],
    ['1', () => 1],
    ['5', () => 5],
    ['-3', () => -3],
    ['NaN', () => Number.NaN],
    ['Infinity', () => Number.POSITIVE_INFINITY],
  ];

  it.each(randoms)(
    'random() = %s: never beyond 120 s × 1.1, never under 5 s × 0.9',
    async (_n, random) => {
      for (const attempts of [-1, 0, 1, 2, 3, 4, 5, 40]) {
        const { storage } = failing([item(1, { attempts })]);
        const { queue } = await open(storage, { random });
        await queue.settle(1, { kind: 'retry' });
        const stored = (await storage.load())[0] as QueueItem;
        const delay = Date.parse(stored.nextAttemptAt as string) - NOW;
        expect(delay).toBeLessThanOrEqual(132_000);
        expect(delay).toBeGreaterThanOrEqual(4_500);
      }
    },
  );

  it('the steps stay 5, 15, 30, 60 and 120 s with the middle of the ±10 %', async () => {
    const delays: number[] = [];
    for (const attempts of [0, 1, 2, 3, 4, 9]) {
      const { storage } = failing([item(1, { attempts })]);
      const { queue } = await open(storage);
      await queue.settle(1, { kind: 'retry' });
      delays.push(Date.parse((await storage.load())[0]?.nextAttemptAt as string) - NOW);
    }
    expect(delays).toEqual([5_000, 15_000, 30_000, 60_000, 120_000, 120_000]);
  });
});

// ---------------------------------------------------------------------------------------------

describe('src/offline is pure (design 4.1)', () => {
  const files = readdirSync(SRC);
  const sources = files.map((f) => [f, readFileSync(join(SRC, f), 'utf8')] as const);
  /** The source without its comments, so a comment may name what the code must not use. */
  const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

  it('has no .tsx file', () => {
    expect(files.filter((f) => !f.endsWith('.ts'))).toEqual([]);
  });

  it.each(sources)(
    '%s touches no storage, network, React, query client, API or catalog',
    (_f, text) => {
      expect(text).not.toMatch(
        /indexedDB|IDBDatabase|XMLHttpRequest|fetch\(|from 'react'|@tanstack|@erp\/api-contract|localStorage|sessionStorage|locales\/|\.json'/,
      );
    },
  );

  it.each(sources)(
    '%s reads no system clock and keeps no module-level mutable state',
    (_f, text) => {
      const body = code(text);
      expect(body).not.toMatch(/Date\.now\(|new Date\(\s*\)|performance\.now/);
      expect(body).not.toMatch(/^(let|var)\s/m);
      expect(body).not.toMatch(/^export\s+(let|var)\s/m);
    },
  );

  it('the exported catalog keys cannot be changed by a caller', () => {
    expect(Object.isFrozen(OFFLINE_QUEUE_TEXT)).toBe(true);
  });
});
