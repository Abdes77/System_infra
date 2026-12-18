// Order, outcomes, rebasing and old items of the offline queue (T21AS03, docs/design/part-21.md
// 2.11, 2.12, Q21.4, Q21.5). Every case builds its items through `memoryQueueStorage(initial)`,
// runs the queue on a fake clock and a fixed `random`, and counts the writes.
import { describe, expect, it } from 'vitest';
import {
  createOfflineQueue,
  memoryQueueStorage,
  OFFLINE_QUEUE_TEXT,
  QUEUE_SEND_AFTER_DAYS,
  type QueueItem,
  type QueueProblem,
  type QueueStorage,
  type SendOutcome,
} from '../../src/index.ts';

const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);
const DAY = 24 * 60 * 60 * 1000;
/** A day ago: well inside the 13 days. */
const RECENT = new Date(NOW - DAY).toISOString();
/** A minute past the 13 days. */
const STALE = new Date(NOW - QUEUE_SEND_AFTER_DAYS * DAY - 60_000).toISOString();
const OLD_PROBLEM: QueueProblem = { code: 'OLD', message: OFFLINE_QUEUE_TEXT.old };
const DEPENDS: QueueProblem = {
  code: 'DEPENDS_ON_REFUSED',
  message: OFFLINE_QUEUE_TEXT.dependsOnRefused,
  waitReason: 'depends_on_refused',
};

function item(seq: number, extra: Partial<QueueItem> = {}): QueueItem {
  return {
    seq,
    commandId: `c${seq}`,
    kind: 'update',
    typeId: 'deal',
    recordId: 'r',
    base: 4,
    after: null,
    values: { a: 'x', b: 'y' },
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

function create(seq: number, recordId: string, extra: Partial<QueueItem> = {}): QueueItem {
  return item(seq, { kind: 'create', recordId, base: null, values: { a: 'n' }, ...extra });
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

/** A storage that counts its writes. */
function counted(initial: readonly QueueItem[]) {
  const inner = memoryQueueStorage(initial);
  const calls = { write: 0 };
  const storage: QueueStorage = {
    load: () => inner.load(),
    bytes: () => inner.bytes(),
    nextSeq: () => inner.nextSeq(),
    async write(put, remove) {
      calls.write += 1;
      return inner.write(put, remove);
    },
  };
  return { storage, calls };
}

async function open(initial: readonly QueueItem[] = [], opts: { random?: () => number } = {}) {
  const { storage, calls } = counted(initial);
  const clock = { now: NOW };
  let n = 0;
  const queue = await createOfflineQueue({
    storage,
    profile: { tenantId: 'ten', userId: 'u' },
    newId: () => `new${++n}`,
    now: () => clock.now,
    random: opts.random ?? (() => 0.5),
  });
  let heard = 0;
  queue.subscribe(() => {
    heard += 1;
  });
  return { queue, storage, calls, clock, heard: () => heard };
}

const at = (ms: number) => new Date(NOW + ms).toISOString();

// ---------------------------------------------------------------------------------------------

describe('next: which command goes out (Q21.4)', () => {
  it('answers the lowest seq that is pending, whatever order the storage held', async () => {
    const { queue, calls } = await open([
      item(3, { recordId: 'c' }),
      item(1, { recordId: 'a', state: 'conflict' }),
      item(2, { recordId: 'b' }),
    ]);
    expect(queue.next(NOW)?.seq).toBe(2);
    expect(calls.write).toBe(0);
  });

  it('skips an item queued after another command, and a held one', async () => {
    const { queue } = await open([
      item(1, { state: 'sending' }),
      item(2, { after: 1 }),
      item(3, { recordId: 'q', state: 'held', problem: DEPENDS }),
      item(4, { recordId: 's' }),
    ]);
    // the first load turned the cut-off send back into pending: it goes first again
    expect(queue.next(NOW)?.seq).toBe(1);
    await queue.markSending(1);
    expect(queue.next(NOW)?.seq).toBe(4);
  });

  it('skips an item in back-off until its time has come', async () => {
    const { queue } = await open([
      item(1, { nextAttemptAt: at(5_000), attempts: 1 }),
      item(2, { recordId: 's', nextAttemptAt: at(1_000) }),
    ]);
    expect(queue.next(NOW)).toBeNull();
    expect(queue.next(NOW + 1_000)?.seq).toBe(2);
    expect(queue.next(NOW + 5_000)?.seq).toBe(1);
  });

  it('a create or update naming an earlier queued create waits for it', async () => {
    const { queue } = await open([
      create(1, 'r1', { state: 'refused', problem: { code: 'VALIDATION', message: 'x' } }),
      create(2, 'r2', { values: { link: 'r1' } }),
      item(3, { recordId: 'r3', values: { links: ['z', 'r1'] } }),
      create(4, 'r4', { values: { link: 'r9' } }),
    ]);
    expect(queue.next(NOW)?.seq).toBe(4);
  });

  it('a create naming a later queued create does not wait for it', async () => {
    const { queue } = await open([create(1, 'r1', { values: { link: 'r2' } }), create(2, 'r2')]);
    expect(queue.next(NOW)?.seq).toBe(1);
  });

  it('skips an old item', async () => {
    const { queue } = await open([item(1, { madeAt: STALE }), item(2, { recordId: 's' })]);
    expect(queue.next(NOW)?.seq).toBe(2);
    // the same item a minute younger is sent
    expect(queue.next(NOW - 2 * 60_000)?.seq).toBe(1);
  });

  it('ignoreBackoff takes a retry in back-off, never one waiting after a `wait`', async () => {
    const waited: QueueProblem = { code: 'RATE_LIMITED', message: 'slow down' };
    const { queue } = await open([
      item(1, { nextAttemptAt: at(60_000), problem: waited }),
      item(2, { recordId: 's', nextAttemptAt: at(120_000), attempts: 5 }),
    ]);
    expect(queue.next(NOW)).toBeNull();
    expect(queue.next(NOW, { ignoreBackoff: true })?.seq).toBe(2);
  });

  it('answers a copy', async () => {
    const { queue } = await open([item(1)]);
    const got = queue.next(NOW) as QueueItem;
    got.state = 'old';
    expect(queue.next(NOW)?.state).toBe('pending');
  });
});

// ---------------------------------------------------------------------------------------------

describe('markSending', () => {
  it('marks the item sending in one write and answers it as stored', async () => {
    const { queue, storage, calls, heard } = await open([item(1)]);
    const sent = await queue.markSending(1);
    expect(sent).toEqual(item(1, { state: 'sending' }));
    expect(await storage.load()).toEqual([sent]);
    expect(calls.write).toBe(1);
    expect(heard()).toBe(1);
  });

  it('answers the item with a change another tab merged into it', async () => {
    const { queue, storage } = await open([item(1)]);
    await storage.write([item(1, { values: { a: 'x', b: 'y', c: 'tab' } })], []);
    expect(await queue.markSending(1)).toMatchObject({ values: { a: 'x', b: 'y', c: 'tab' } });
  });

  it('an enqueue started before markSending is in the item it answers', async () => {
    const { queue } = await open([item(1)]);
    const merged = queue.enqueue({
      kind: 'update',
      typeId: 'deal',
      recordId: 'r',
      base: 4,
      values: { c: 'late' },
    });
    const sent = await queue.markSending(1);
    await merged;
    expect(sent).toMatchObject({ state: 'sending', values: { a: 'x', b: 'y', c: 'late' } });
  });

  it('answers null and writes nothing for a gone, held, old or sending item', async () => {
    const { queue, calls, heard } = await open([
      item(2, { recordId: 'h', state: 'held' }),
      item(3, { recordId: 'o', madeAt: STALE }),
    ]);
    await queue.enqueue({ kind: 'create', typeId: 'deal', recordId: 's', values: {} });
    await queue.markSending(4);
    const writes = calls.write;
    const changes = heard();
    expect(await queue.markSending(1)).toBeNull();
    expect(await queue.markSending(2)).toBeNull();
    expect(await queue.markSending(3)).toBeNull();
    expect(await queue.markSending(4)).toBeNull();
    expect(calls.write).toBe(writes);
    expect(heard()).toBe(changes);
  });
});

// ---------------------------------------------------------------------------------------------

describe('settle: what each answer does (design 2.12, Q21.5)', () => {
  async function sending(items: QueueItem[], opts: { random?: () => number } = {}) {
    const opened = await open(items, opts);
    await opened.queue.markSending(1);
    opened.calls.write = 0;
    return opened;
  }

  it.each([
    [1, 5_000],
    [2, 15_000],
    [3, 30_000],
    [4, 60_000],
    [5, 120_000],
    [9, 120_000],
  ])('retry: attempt %i waits %i ms with a middle random', async (attempt, ms) => {
    const { queue, storage, calls } = await sending([item(1, { attempts: attempt - 1 })]);
    await queue.settle(1, { kind: 'retry' });
    expect(await storage.load()).toEqual([
      item(1, { attempts: attempt, nextAttemptAt: at(ms), state: 'pending' }),
    ]);
    expect(calls.write).toBe(1);
  });

  it.each([
    [0, 0.9],
    [0.999999, 1.1],
  ])('retry: random %f gives the ±10 %% bound', async (r, factor) => {
    for (const [attempts, ms] of [
      [0, 5_000],
      [3, 60_000],
      [6, 120_000],
    ] as const) {
      const { queue } = await sending([item(1, { attempts })], { random: () => r });
      await queue.settle(1, { kind: 'retry' });
      const waited = Date.parse(queue.items()[0]?.nextAttemptAt as string) - NOW;
      expect(Math.abs(waited - ms * factor)).toBeLessThanOrEqual(1);
      expect(waited).toBeGreaterThanOrEqual(ms * 0.9);
      expect(waited).toBeLessThanOrEqual(ms * 1.1);
    }
  });

  it('retry clears the problem of an earlier wait', async () => {
    const { queue } = await sending([item(1, { problem: { code: 'RATE_LIMITED', message: 'm' } })]);
    await queue.settle(1, { kind: 'retry' });
    expect(queue.items()[0]?.problem).toBeNull();
  });

  it('wait: pending for 60 s with the problem, no attempt counted', async () => {
    const problem: QueueProblem = { code: 'TENANT_READ_ONLY', message: 'read only' };
    const { queue, storage, calls } = await sending([item(1, { attempts: 2 })]);
    await queue.settle(1, { kind: 'wait', problem });
    expect(await storage.load()).toEqual([
      item(1, { attempts: 2, nextAttemptAt: at(60_000), problem }),
    ]);
    expect(calls.write).toBe(1);
  });

  it('applied removes the item', async () => {
    const { queue, storage, calls } = await sending([item(1), item(2, { recordId: 's' })]);
    await queue.settle(1, { kind: 'applied', row: row('r', 5) });
    expect(await storage.load()).toEqual([item(2, { recordId: 's' })]);
    expect(calls.write).toBe(1);
  });

  it('conflict: kept with current and fields; later items of the record held', async () => {
    const problem: QueueProblem = {
      code: 'CONFLICT',
      message: 'clash',
      fields: ['a'],
      current: row('r', 7),
    };
    const { queue, storage, calls } = await sending([
      item(1),
      item(2, { after: 1, base: 4 }),
      item(3, { recordId: 's' }),
    ]);
    await queue.settle(1, { kind: 'conflict', problem });
    expect(await storage.load()).toEqual([
      item(1, { state: 'conflict', problem }),
      item(2, { after: 1, state: 'held' }),
      item(3, { recordId: 's' }),
    ]);
    expect(calls.write).toBe(1);
    expect(queue.next(NOW)?.seq).toBe(3);
  });

  it('refused: kept with reason and issues; what depends on a refused create is held', async () => {
    const problem: QueueProblem = {
      code: 'VALIDATION',
      message: 'invalid',
      issues: [{ path: 'a', code: 'required' }],
    };
    const { queue, storage, calls } = await sending([
      create(1, 'r1'),
      item(2, { recordId: 'r1', after: 1, base: 1 }),
      create(3, 'r3', { values: { link: 'r1' } }),
      item(4, { recordId: 'r4', values: { links: ['r1'] } }),
      item(5, { recordId: 'r5', values: { a: 'r9' } }),
    ]);
    await queue.settle(1, { kind: 'refused', problem });
    expect(await storage.load()).toEqual([
      create(1, 'r1', { state: 'refused', problem }),
      item(2, { recordId: 'r1', after: 1, base: 1, state: 'held' }),
      create(3, 'r3', { values: { link: 'r1' }, state: 'held', problem: DEPENDS }),
      item(4, { recordId: 'r4', values: { links: ['r1'] }, state: 'held', problem: DEPENDS }),
      item(5, { recordId: 'r5', values: { a: 'r9' } }),
    ]);
    expect(calls.write).toBe(1);
  });

  it('refused with reason referenced (a remove) keeps the reason', async () => {
    const problem: QueueProblem = { code: 'CONFLICT', message: 'used', reason: 'referenced' };
    const { queue } = await sending([item(1, { kind: 'remove', values: null })]);
    await queue.settle(1, { kind: 'refused', problem });
    expect(queue.items()[0]).toMatchObject({ state: 'refused', problem });
  });

  it('verify counts an attempt: the create may have landed', async () => {
    const { queue, storage } = await sending([create(1, 'r1')]);
    await queue.settle(1, { kind: 'verify' });
    expect(await storage.load()).toEqual([create(1, 'r1', { attempts: 1 })]);
    // nothing merges into it any more
    const later = await queue.enqueue({
      kind: 'update',
      typeId: 'deal',
      recordId: 'r1',
      base: 1,
      values: { a: 'later' },
    });
    expect(later).toMatchObject({ seq: 2, after: 1 });
  });

  it.each(['auth', 'refresh'] as const)('%s: pending again, no attempt counted', async (kind) => {
    const { queue, storage, calls } = await sending([
      item(1, { attempts: 1, nextAttemptAt: at(-1) }),
    ]);
    await queue.settle(1, { kind });
    expect(await storage.load()).toEqual([item(1, { attempts: 1, nextAttemptAt: null })]);
    expect(calls.write).toBe(1);
  });

  it('an outcome for a gone or settled item writes nothing', async () => {
    const problem: QueueProblem = { code: 'CONFLICT', message: 'c', current: row('r', 2) };
    const { queue, calls, heard } = await open([item(1, { state: 'conflict', problem })]);
    await queue.settle(1, { kind: 'applied', row: row('r', 9) });
    await queue.settle(7, { kind: 'retry' });
    expect(calls.write).toBe(0);
    expect(heard()).toBe(0);
    expect(queue.items()).toEqual([item(1, { state: 'conflict', problem })]);
  });
});

// ---------------------------------------------------------------------------------------------

describe('rebasing: the version a later command is sent with (Q21.4, records.md §6.9, §6.14)', () => {
  async function applyFirst(first: QueueItem, later: QueueItem, outcome: SendOutcome) {
    const { queue, storage } = await open([first, later]);
    await queue.markSending(1);
    await queue.settle(1, outcome);
    return { queue, stored: await storage.load() };
  }

  it('after a create: the created version', async () => {
    const { stored, queue } = await applyFirst(create(1, 'r'), item(2, { after: 1, base: 1 }), {
      kind: 'applied',
      row: row('r', 1),
    });
    expect(stored).toEqual([item(2, { base: 1 })]);
    expect(queue.next(NOW)?.seq).toBe(2);
  });

  it('after a create applied without a row (verified): base 1', async () => {
    const { stored } = await applyFirst(create(1, 'r'), item(2, { after: 1, base: 0 }), {
      kind: 'applied',
      row: null,
    });
    expect(stored).toEqual([item(2, { base: 1 })]);
  });

  it('after a repeated create answered with a row a colleague changed since: still base 1', async () => {
    const { stored } = await applyFirst(create(1, 'r'), item(2, { after: 1, base: 1 }), {
      kind: 'applied',
      row: row('r', 3),
    });
    expect(stored).toEqual([item(2, { base: 1 })]);
  });

  it('after an update whose answer is base + 1: the answered version', async () => {
    const { stored } = await applyFirst(item(1, { base: 4 }), item(2, { after: 1, base: 4 }), {
      kind: 'applied',
      row: row('r', 5),
    });
    expect(stored).toEqual([item(2, { base: 5 })]);
  });

  it('after an update answered with a higher version: the base the user saw is kept', async () => {
    const { stored } = await applyFirst(item(1, { base: 4 }), item(2, { after: 1, base: 4 }), {
      kind: 'applied',
      row: row('r', 7),
    });
    expect(stored).toEqual([item(2, { base: 4 })]);
  });

  it('after an update applied without a row: the base is kept', async () => {
    const { stored } = await applyFirst(item(1, { base: 4 }), item(2, { after: 1, base: 4 }), {
      kind: 'applied',
      row: null,
    });
    expect(stored).toEqual([item(2, { base: 4 })]);
  });

  it('only the items right after it leave their wait; the next one waits behind its own', async () => {
    const { queue, storage } = await open([
      item(1, { base: 4 }),
      item(2, { after: 1, base: 4, attempts: 1 }),
      item(3, { after: 2, base: 4, values: { link: 'q' } }),
      item(4, { recordId: 's', base: 4 }),
    ]);
    await queue.markSending(1);
    await queue.settle(1, { kind: 'applied', row: row('r', 5) });
    // Item 3 was made on version 4 too and only the user's own write came since: it moves with
    // item 2, so the chain never clashes with its own writes. Another record is not touched.
    expect(await storage.load()).toEqual([
      item(2, { base: 5, attempts: 1 }),
      item(3, { after: 2, base: 5, values: { link: 'q' } }),
      item(4, { recordId: 's', base: 4 }),
    ]);
    await queue.markSending(2);
    await queue.settle(2, { kind: 'applied', row: row('r', 6) });
    expect(await storage.load()).toEqual([
      item(3, { base: 6, values: { link: 'q' } }),
      item(4, { recordId: 's', base: 4 }),
    ]);
  });

  it('after a resolved conflict: a later item made on an older version keeps its base', async () => {
    // The user saw version 4; a colleague wrote 5 to 8; the conflict of item 1 was resolved on 8.
    const problem: QueueProblem = { code: 'CONFLICT', message: 'c', current: row('r', 8) };
    const { queue, storage } = await open([
      item(1, { state: 'conflict', problem, attempts: 1 }),
      item(2, { after: 1, state: 'held', base: 4, values: { d: 'w' } }),
    ]);
    await queue.resolveConflict(1, { a: 'mine', b: 'mine' });
    await queue.markSending(1);
    await queue.settle(1, { kind: 'applied', row: row('r', 9) });
    // 9 is 8 + 1, but item 2 never saw 5 to 8: base 9 would hide the colleague's clash.
    expect(await storage.load()).toEqual([item(2, { base: 4, values: { d: 'w' } })]);
  });

  it('a later item made on a newer version than the applied base keeps it', async () => {
    const { stored } = await applyFirst(item(1, { base: 4 }), item(2, { after: 1, base: 6 }), {
      kind: 'applied',
      row: row('r', 5),
    });
    expect(stored).toEqual([item(2, { base: 6 })]);
  });

  it('after a create: a later item of the record made on the unsent row gets base 1 too', async () => {
    const { queue, storage } = await open([
      create(1, 'r'),
      item(2, { after: 1, base: 0, attempts: 1 }),
      item(3, { after: 2, base: 0, values: { link: 'q' } }),
    ]);
    await queue.markSending(1);
    await queue.settle(1, { kind: 'applied', row: row('r', 1) });
    expect(await storage.load()).toEqual([
      item(2, { base: 1, attempts: 1 }),
      item(3, { after: 2, base: 1, values: { link: 'q' } }),
    ]);
    await queue.markSending(2);
    await queue.settle(2, { kind: 'applied', row: row('r', 2) });
    expect(await storage.load()).toEqual([item(3, { base: 2, values: { link: 'q' } })]);
  });

  it('a later item made more than 13 days ago is stored old when it is rebased', async () => {
    const { stored, queue } = await applyFirst(
      item(1, { base: 4 }),
      item(2, { after: 1, base: 4, madeAt: STALE }),
      { kind: 'applied', row: row('r', 5) },
    );
    expect(stored).toEqual([
      item(2, { base: 5, madeAt: STALE, state: 'old', problem: OLD_PROBLEM }),
    ]);
    expect(queue.next(NOW)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------

describe('discard', () => {
  const refused: QueueProblem = { code: 'VALIDATION', message: 'no' };

  it('of an update: the item after it takes its base and after', async () => {
    const { queue, storage, calls, heard } = await open([
      item(1, { base: 2, attempts: 1 }),
      item(2, { after: 1, base: 3, state: 'refused', problem: refused }),
      item(3, { after: 2, base: 6, state: 'held' }),
    ]);
    await queue.discard(2);
    expect(await storage.load()).toEqual([
      item(1, { base: 2, attempts: 1 }),
      item(3, { after: 1, base: 3 }),
    ]);
    expect(calls.write).toBe(1);
    expect(heard()).toBe(1);
  });

  it('of the first update: the next one is first, with its base, and held behind nothing', async () => {
    const { queue, storage } = await open([
      item(1, { base: 4, state: 'refused', problem: refused }),
      item(2, { after: 1, base: 9, state: 'held' }),
    ]);
    await queue.discard(1);
    expect(await storage.load()).toEqual([item(2, { base: 4 })]);
    expect(queue.next(NOW)?.seq).toBe(2);
  });

  it('of an update behind a conflict: the item after it stays held', async () => {
    const conflict: QueueProblem = { code: 'CONFLICT', message: 'c', current: row('r', 6) };
    const { queue, storage } = await open([
      item(1, { state: 'conflict', problem: conflict }),
      item(2, { after: 1, base: 4, state: 'held', attempts: 1 }),
      item(3, { after: 2, base: 5, state: 'held', values: { l: 'q' } }),
    ]);
    await queue.discard(2);
    expect(await storage.load()).toEqual([
      item(1, { state: 'conflict', problem: conflict }),
      item(3, { after: 1, base: 4, state: 'held', values: { l: 'q' } }),
    ]);
  });

  it('of a resolved update: an item made on an older version keeps its own base', async () => {
    // The user saw version 4; item 1 was resolved on a colleague's version 8, then refused.
    const { queue, storage } = await open([
      item(1, { base: 8, commandId: 'new1', state: 'refused', problem: refused }),
      item(2, { after: 1, base: 4, state: 'held', values: { d: 'w' } }),
    ]);
    await queue.discard(1);
    // Base 8 would hide the colleague's writes 5 to 8 from item 2's fields.
    expect(await storage.load()).toEqual([item(2, { base: 4, values: { d: 'w' } })]);
  });

  it('of a create: later items of the record go, what names it is held', async () => {
    const { queue, storage, calls } = await open([
      create(1, 'r1', { state: 'refused', problem: refused }),
      item(2, { recordId: 'r1', after: 1, base: 1, state: 'held' }),
      item(3, { recordId: 'r1', after: 2, base: 1, state: 'held', values: { l: 'z' } }),
      create(4, 'r4', { values: { link: 'r1' }, state: 'held', problem: DEPENDS }),
      item(5, { recordId: 'r5', values: { links: ['r1'] } }),
      item(6, { recordId: 'r6' }),
      item(7, { typeId: 'contact', recordId: 'r1', base: 2 }),
    ]);
    await queue.discard(1);
    expect(await storage.load()).toEqual([
      create(4, 'r4', { values: { link: 'r1' }, state: 'held', problem: DEPENDS }),
      item(5, { recordId: 'r5', values: { links: ['r1'] }, state: 'held', problem: DEPENDS }),
      item(6, { recordId: 'r6' }),
      item(7, { typeId: 'contact', recordId: 'r1', base: 2 }),
    ]);
    expect(calls.write).toBe(1);
  });

  it('of a sending item: TypeError, nothing written', async () => {
    const { queue, storage, calls, heard } = await open([item(1)]);
    await queue.markSending(1);
    calls.write = 0;
    await expect(queue.discard(1)).rejects.toBeInstanceOf(TypeError);
    expect(calls.write).toBe(0);
    expect(heard()).toBe(1);
    expect(await storage.load()).toEqual([item(1, { state: 'sending' })]);
  });

  it('of a gone item: nothing written', async () => {
    const { queue, calls, heard } = await open([item(1)]);
    await queue.discard(5);
    expect(calls.write).toBe(0);
    expect(heard()).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------

describe('resolveConflict (design 2.12, Q21.5)', () => {
  const current = row('r', 9);
  const withFields: QueueProblem = { code: 'CONFLICT', message: 'c', fields: ['a', 'b'], current };
  const noFields: QueueProblem = { code: 'CONFLICT', message: 'c', current };
  const conflicted = (problem: QueueProblem, extra: Partial<QueueItem> = {}) =>
    item(1, {
      values: { a: 'x', b: 'y', c: 'z' },
      state: 'conflict',
      problem,
      attempts: 2,
      madeAt: STALE,
      ...extra,
    });

  it('sends the fields kept as mine as a new command on the current version', async () => {
    const { queue, storage, calls, heard } = await open([
      conflicted(withFields),
      item(2, { after: 1, state: 'held', base: 4, values: { d: 'w' } }),
    ]);
    const answer = await queue.resolveConflict(1, { a: 'mine', b: 'theirs' });
    // `c` is not named and the clash names only `a` and `b`: no clash on it, so it is mine
    const resolved = item(1, {
      commandId: 'new1',
      base: 9,
      values: { a: 'x', c: 'z' },
      madeAt: new Date(NOW).toISOString(),
    });
    expect(answer).toEqual(resolved);
    expect(await storage.load()).toEqual([
      resolved,
      item(2, { after: 1, base: 4, values: { d: 'w' } }),
    ]);
    expect(calls.write).toBe(1);
    expect(heard()).toBe(1);
    expect(queue.next(NOW)?.seq).toBe(1);
  });

  it('without fields, an unnamed field counts as theirs', async () => {
    const { queue } = await open([conflicted(noFields)]);
    const answer = await queue.resolveConflict(1, { a: 'mine' });
    expect(answer).toMatchObject({ base: 9, values: { a: 'x' }, state: 'pending' });
  });

  it('with fields that contain it, an unnamed field counts as theirs', async () => {
    const { queue } = await open([conflicted(withFields)]);
    const answer = await queue.resolveConflict(1, { b: 'mine' });
    expect(answer?.values).toEqual({ b: 'y', c: 'z' });
  });

  it('theirs on every field discards the item; the next one takes its base', async () => {
    const { queue, storage, calls } = await open([
      conflicted(noFields, { base: 4 }),
      item(2, { after: 1, state: 'held', base: 6, values: { d: 'w' } }),
    ]);
    const answer = await queue.resolveConflict(1, { a: 'theirs', b: 'theirs', c: 'theirs' });
    expect(answer).toBeNull();
    expect(await storage.load()).toEqual([item(2, { base: 4, values: { d: 'w' } })]);
    expect(calls.write).toBe(1);
  });

  it('a remove: any mine sends the remove again on the current version, else it goes', async () => {
    const remove = (problem: QueueProblem) =>
      item(1, { kind: 'remove', values: null, state: 'conflict', problem, attempts: 1 });
    const kept = await open([remove(noFields)]);
    expect(await kept.queue.resolveConflict(1, { a: 'mine', b: 'theirs' })).toEqual(
      item(1, {
        kind: 'remove',
        values: null,
        commandId: 'new1',
        base: 9,
        madeAt: new Date(NOW).toISOString(),
      }),
    );
    const dropped = await open([remove(noFields)]);
    expect(await dropped.queue.resolveConflict(1, { a: 'theirs' })).toBeNull();
    expect(await dropped.storage.load()).toEqual([]);
    expect(dropped.calls.write).toBe(1);
  });

  it('refuses an item that is no conflict, or one without the current row', async () => {
    const { queue, calls, heard } = await open([
      item(1),
      item(2, { recordId: 's', state: 'conflict', problem: { code: 'CONFLICT', message: 'c' } }),
    ]);
    await expect(queue.resolveConflict(1, { a: 'mine' })).rejects.toBeInstanceOf(TypeError);
    await expect(queue.resolveConflict(2, { a: 'mine' })).rejects.toBeInstanceOf(TypeError);
    await expect(queue.resolveConflict(3, {})).rejects.toBeInstanceOf(TypeError);
    expect(calls.write).toBe(0);
    expect(heard()).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------

describe('retry', () => {
  const refused: QueueProblem = { code: 'VALIDATION', message: 'no' };

  // T21AS07: `attempts` is kept (it was reset to 0): an earlier send without an answer may have
  // landed, so nothing may merge into the item (see "no change merges into a refused item ...").
  it('a refused item: pending with the same command id, attempts kept; its dependants released', async () => {
    const { queue, storage, calls, heard } = await open([
      create(1, 'r1', { state: 'refused', problem: refused, attempts: 3 }),
      item(2, { recordId: 'r1', after: 1, base: 1, state: 'held' }),
      create(3, 'r3', { values: { link: 'r1' }, state: 'held', problem: DEPENDS }),
      create(4, 'r4', { state: 'refused', problem: refused }),
      create(5, 'r5', { values: { links: ['r1', 'r4'] }, state: 'held', problem: DEPENDS }),
    ]);
    const answer = await queue.retry(1);
    expect(answer).toEqual(create(1, 'r1', { attempts: 3 }));
    expect(await storage.load()).toEqual([
      create(1, 'r1', { attempts: 3 }),
      item(2, { recordId: 'r1', after: 1, base: 1 }),
      create(3, 'r3', { values: { link: 'r1' } }),
      create(4, 'r4', { state: 'refused', problem: refused }),
      // still names a create that stays refused
      create(5, 'r5', { values: { links: ['r1', 'r4'] }, state: 'held', problem: DEPENDS }),
    ]);
    expect(calls.write).toBe(1);
    expect(heard()).toBe(1);
    expect(queue.next(NOW)?.seq).toBe(1);
  });

  it('an old item: a new command id, made now, attempts kept; later items released', async () => {
    const { queue, storage, calls } = await open([
      item(1, { madeAt: STALE, attempts: 2, nextAttemptAt: at(-DAY) }),
      item(2, { after: 1, base: 4, values: { c: 'z' } }),
    ]);
    expect(queue.items()).toEqual([
      item(1, {
        madeAt: STALE,
        attempts: 2,
        nextAttemptAt: at(-DAY),
        state: 'old',
        problem: OLD_PROBLEM,
      }),
      item(2, { after: 1, base: 4, values: { c: 'z' }, state: 'held' }),
    ]);
    const answer = await queue.retry(1);
    const again = item(1, { commandId: 'new1', madeAt: new Date(NOW).toISOString(), attempts: 2 });
    expect(answer).toEqual(again);
    expect(await storage.load()).toEqual([
      again,
      item(2, { after: 1, base: 4, values: { c: 'z' } }),
    ]);
    expect(queue.items()[1]?.state).toBe('pending');
    expect(calls.write).toBe(1);
  });

  it('an item stored old is sent again too', async () => {
    const { queue } = await open([item(1, { state: 'old', problem: OLD_PROBLEM, madeAt: STALE })]);
    expect(await queue.retry(1)).toMatchObject({ state: 'pending', commandId: 'new1' });
  });

  it('refuses a pending, held, sending or conflict item and a gone one', async () => {
    const conflict: QueueProblem = { code: 'CONFLICT', message: 'c', current: row('s', 2) };
    const { queue, calls, heard } = await open([
      item(1),
      item(2, { recordId: 'h', state: 'held' }),
      item(3, { recordId: 's', state: 'conflict', problem: conflict }),
    ]);
    await queue.markSending(1);
    calls.write = 0;
    for (const seq of [1, 2, 3, 4]) {
      await expect(queue.retry(seq)).rejects.toBeInstanceOf(TypeError);
    }
    expect(calls.write).toBe(0);
    expect(heard()).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------

describe('old items (Q21.5, design 2.11)', () => {
  it('a pending or held item past 13 days shows as old with its problem; others stay', async () => {
    const conflict: QueueProblem = { code: 'CONFLICT', message: 'c', current: row('c', 2) };
    const { queue, storage, calls } = await open([
      item(1, { madeAt: STALE }),
      item(2, { recordId: 'h', state: 'held', madeAt: STALE }),
      item(3, { recordId: 'c', state: 'conflict', problem: conflict, madeAt: STALE }),
      item(4, { recordId: 'f' }),
    ]);
    expect(queue.items().map((i) => [i.seq, i.state, i.problem])).toEqual([
      [1, 'old', OLD_PROBLEM],
      [2, 'old', OLD_PROBLEM],
      [3, 'conflict', conflict],
      [4, 'pending', null],
    ]);
    expect(queue.counts()).toEqual({ waiting: 1, attention: 3 });
    // derived, not written
    expect(calls.write).toBe(0);
    expect((await storage.load())[0]?.state).toBe('pending');
  });

  it('turns old as the clock passes the 13 days', async () => {
    const { queue, clock } = await open([item(1)]);
    expect(queue.items()[0]?.state).toBe('pending');
    clock.now = NOW + 12 * DAY;
    expect(queue.items()[0]?.state).toBe('pending');
    clock.now = NOW + 12 * DAY + 2 * 60_000;
    expect(queue.items()[0]?.state).toBe('old');
    expect(queue.next(clock.now)).toBeNull();
  });

  it('no change merges into an old item: it is queued after it, held', async () => {
    const { queue, storage, calls } = await open([item(1, { madeAt: STALE })]);
    const answer = await queue.enqueue({
      kind: 'update',
      typeId: 'deal',
      recordId: 'r',
      base: 4,
      values: { a: 'late' },
    });
    expect(answer).toMatchObject({ seq: 2, after: 1, state: 'held', values: { a: 'late' } });
    expect(queue.items().map((i) => i.state)).toEqual(['old', 'held']);
    expect(calls.write).toBe(1);
    expect((await storage.load())[0]).toEqual(item(1, { madeAt: STALE }));
  });

  it('later items of an old record are held, and stay so', async () => {
    const { queue } = await open([
      item(1, { madeAt: STALE }),
      item(2, { after: 1, base: 4, attempts: 1 }),
      item(3, { after: 2, base: 4, values: { l: 'x' } }),
    ]);
    expect(queue.items().map((i) => i.state)).toEqual(['old', 'held', 'held']);
    expect(queue.counts()).toEqual({ waiting: 2, attention: 1 });
  });

  it('discarding an old item lets the next one of its record go first', async () => {
    const { queue } = await open([
      item(1, { madeAt: STALE, base: 2 }),
      item(2, { after: 1, base: 4, attempts: 1 }),
    ]);
    await queue.discard(1);
    expect(queue.items()).toEqual([item(2, { base: 2, attempts: 1 })]);
    expect(queue.next(NOW)?.seq).toBe(2);
  });
});

// ---------------------------------------------------------------------------------------------

describe('restart (design 4.1)', () => {
  it('the first load turns every sending item pending with an attempt, in one write', async () => {
    const { queue, storage, calls } = await open([
      item(1, { state: 'sending' }),
      item(2, { recordId: 's', state: 'sending', attempts: 2 }),
      item(3, { recordId: 't' }),
    ]);
    const want = [
      item(1, { attempts: 1 }),
      item(2, { recordId: 's', attempts: 3 }),
      item(3, { recordId: 't' }),
    ];
    expect(calls.write).toBe(1);
    expect(await storage.load()).toEqual(want);
    expect(queue.items()).toEqual(want);
    // an attempted command takes no later change
    const later = await queue.enqueue({
      kind: 'update',
      typeId: 'deal',
      recordId: 'r',
      base: 4,
      values: { a: 'z' },
    });
    expect(later).toMatchObject({ seq: 4, after: 1, state: 'pending' });
  });

  it('writes nothing when nothing was sending', async () => {
    const { calls } = await open([item(1), item(2, { recordId: 's', state: 'conflict' })]);
    expect(calls.write).toBe(0);
  });

  it('reload leaves another tab’s sending item alone and writes nothing', async () => {
    const { queue, storage, calls, heard } = await open([item(1)]);
    await storage.write([item(1, { state: 'sending' })], []);
    calls.write = 0;
    await queue.reload();
    expect(queue.items()).toEqual([item(1, { state: 'sending' })]);
    expect(calls.write).toBe(0);
    expect(heard()).toBe(1);
    await queue.reload();
    expect(heard()).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------

describe('counts and subscribe', () => {
  it('attention counts conflict, refused and old; waiting every other item', async () => {
    const problem: QueueProblem = { code: 'X', message: 'x', current: row('r', 1) };
    const { queue } = await open([
      item(1, { state: 'conflict', problem }),
      item(2, { after: 1, state: 'held' }),
      item(3, { recordId: 'b', state: 'refused', problem }),
      item(4, { recordId: 'c', madeAt: STALE }),
      item(5, { recordId: 'd' }),
      item(6, { recordId: 'e', state: 'held', problem: DEPENDS }),
    ]);
    await queue.markSending(5);
    expect(queue.counts()).toEqual({ waiting: 3, attention: 3 });
    await queue.discard(1);
    expect(queue.counts()).toEqual({ waiting: 3, attention: 2 });
  });

  it('a listener hears each change once; a throwing one does not stop the others', async () => {
    const { queue } = await open([item(1)]);
    const heard: string[] = [];
    queue.subscribe(() => {
      throw new Error('broken view');
    });
    const stop = queue.subscribe(() => heard.push('b'));
    await queue.markSending(1);
    await queue.settle(1, { kind: 'retry' });
    expect(heard).toEqual(['b', 'b']);
    stop();
    await queue.enqueue({ kind: 'create', typeId: 'deal', recordId: 'n', values: {} });
    expect(heard).toEqual(['b', 'b']);
  });

  it('the same listener added twice is two subscriptions', async () => {
    const { queue } = await open([item(1)]);
    let n = 0;
    const listener = () => {
      n += 1;
    };
    const stopA = queue.subscribe(listener);
    queue.subscribe(listener);
    await queue.markSending(1);
    expect(n).toBe(2);
    stopA();
    await queue.settle(1, { kind: 'retry' });
    expect(n).toBe(3);
  });

  it('a listener hears a change after it is in items()', async () => {
    const { queue } = await open([item(1)]);
    const seen: string[] = [];
    queue.subscribe(() => seen.push(queue.items()[0]?.state ?? 'none'));
    await queue.markSending(1);
    await queue.settle(1, { kind: 'applied', row: row('r', 5) });
    expect(seen).toEqual(['sending', 'none']);
  });
});

// ---------------------------------------------------------------------------------------------
// Repairs the reference model found (T21AS07, model.test.ts); each failed before its repair.

describe('repairs found by the reference model (T21AS07)', () => {
  const refused: QueueProblem = { code: 'FORBIDDEN', message: 'no' };
  const OLD_DEPENDS: QueueProblem = { ...OLD_PROBLEM, waitReason: 'depends_on_refused' };

  it('discarding a create holds an old item that names it; send again keeps it held', async () => {
    // Seed 786: the old dependant was left alone, sent again, and reached the server naming a
    // record that will never exist.
    const { queue, storage } = await open([
      create(1, 'r1', { state: 'refused', problem: refused }),
      create(2, 'r2', { values: { link: 'r1' }, madeAt: STALE }),
    ]);
    await queue.discard(1);
    expect(await storage.load()).toEqual([
      create(2, 'r2', { values: { link: 'r1' }, madeAt: STALE, state: 'held', problem: DEPENDS }),
    ]);
    expect(queue.items()).toEqual([
      create(2, 'r2', {
        values: { link: 'r1' },
        madeAt: STALE,
        state: 'old',
        problem: OLD_DEPENDS,
      }),
    ]);
    const again = await queue.retry(2);
    expect(again).toEqual(
      create(2, 'r2', {
        values: { link: 'r1' },
        commandId: 'new1',
        madeAt: new Date(NOW).toISOString(),
        state: 'held',
        problem: DEPENDS,
      }),
    );
    expect(queue.next(NOW, { ignoreBackoff: true })).toBeNull();
  });

  it('an item held for a refused create keeps the reason when it turns old', async () => {
    // Seed 506: the reason was replaced by "old", and send again released the item.
    const { queue } = await open([
      create(1, 'r1', { state: 'refused', problem: refused }),
      create(2, 'r2', { values: { link: 'r1' }, state: 'held', problem: DEPENDS, madeAt: STALE }),
    ]);
    expect(queue.items()[1]).toMatchObject({ state: 'old', problem: OLD_DEPENDS });
    expect(await queue.retry(2)).toMatchObject({
      state: 'held',
      problem: DEPENDS,
      commandId: 'new1',
    });
    await queue.discard(1);
    expect(queue.items()).toEqual([
      create(2, 'r2', {
        values: { link: 'r1' },
        commandId: 'new1',
        madeAt: new Date(NOW).toISOString(),
        state: 'held',
        problem: DEPENDS,
      }),
    ]);
    expect(queue.next(NOW)).toBeNull();
  });

  it('sending the create again releases an old dependant: sent again, it waits for the create', async () => {
    const { queue, storage } = await open([
      create(1, 'r1', { state: 'refused', problem: refused }),
      create(2, 'r2', { values: { link: 'r1' }, state: 'held', problem: DEPENDS, madeAt: STALE }),
    ]);
    await queue.retry(1);
    expect((await storage.load())[1]).toMatchObject({ state: 'pending', problem: null });
    expect(queue.items()[1]).toMatchObject({ state: 'old', problem: OLD_PROBLEM });
    expect(await queue.retry(2)).toMatchObject({ state: 'pending', problem: null });
    expect(queue.next(NOW)?.seq).toBe(1);
    await queue.markSending(1);
    await queue.settle(1, { kind: 'applied', row: row('r1', 1) });
    expect(queue.next(NOW)?.seq).toBe(2);
  });

  it('no change merges into a refused item sent again after a send without an answer', async () => {
    // Seed 1043: the create had landed under an earlier command id, was refused under a new one
    // and sent again with attempts 0; an update merged into it, the server answered `id_taken`,
    // the create was verified as applied, and the update was lost.
    const { queue, storage } = await open([
      create(1, 'r1', { state: 'refused', problem: refused, attempts: 1 }),
    ]);
    await queue.retry(1);
    const answer = await queue.enqueue({
      kind: 'update',
      typeId: 'deal',
      recordId: 'r1',
      base: 0,
      values: { b: 'z' },
    });
    expect(answer).toMatchObject({ seq: 2, after: 1, kind: 'update', values: { b: 'z' } });
    expect(await storage.load()).toEqual([
      create(1, 'r1', { attempts: 1 }),
      item(2, {
        commandId: 'new1',
        recordId: 'r1',
        base: 0,
        after: 1,
        values: { b: 'z' },
        madeAt: new Date(NOW).toISOString(),
      }),
    ]);
  });
});
