// Enqueue, merging and limits of the offline queue (T21AS02, docs/design/part-21.md 2.11, Q21.2,
// Q21.3). Every case builds its items through `memoryQueueStorage(initial)` and counts the writes.
import type { ValuesPatch } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import {
  createOfflineQueue,
  memoryQueueStorage,
  OFFLINE_QUEUE_TEXT,
  QUEUE_MAX_BYTES,
  QUEUE_MAX_ITEMS,
  type QueueChange,
  QueueFullError,
  type QueueItem,
  QueueRecordGoneError,
  type QueueState,
  type QueueStorage,
  queueItemBytes,
  RuntimeDataError,
} from '../../src/index.ts';

const T0 = Date.UTC(2026, 11, 10, 9, 0, 0);
const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);

function item(seq: number, extra: Partial<QueueItem> = {}): QueueItem {
  return {
    seq,
    commandId: `old${seq}`,
    kind: 'update',
    typeId: 'deal',
    recordId: 'r',
    base: 4,
    after: null,
    values: { a: 'x', b: 'y' },
    madeAt: new Date(T0).toISOString(),
    tenantId: 'ten',
    userId: 'u',
    state: 'pending',
    attempts: 0,
    nextAttemptAt: null,
    problem: null,
    ...extra,
  };
}

/** A storage that counts its calls and can be told to reject the next write. */
function counted(initial: readonly QueueItem[]) {
  const inner = memoryQueueStorage(initial);
  const calls = { write: 0, nextSeq: 0, failNext: false };
  const storage: QueueStorage = {
    load: () => inner.load(),
    bytes: () => inner.bytes(),
    async nextSeq() {
      calls.nextSeq += 1;
      return inner.nextSeq();
    },
    async write(put, remove) {
      calls.write += 1;
      if (calls.failNext) {
        calls.failNext = false;
        throw new Error('disk full');
      }
      return inner.write(put, remove);
    },
  };
  return { storage, calls };
}

async function open(initial: readonly QueueItem[] = []) {
  const { storage, calls } = counted(initial);
  let n = 0;
  const queue = await createOfflineQueue({
    storage,
    profile: { tenantId: 'ten', userId: 'u' },
    newId: () => `new${++n}`,
    now: () => NOW,
  });
  return { queue, storage, calls };
}

/**
 * Opens the queue on `prior`. A `sending` item is put into the storage after the queue opened
 * (the first load turns a cut-off `sending` item back into `pending`, Q21.5) and read with
 * `reload()`; writes and seqs are counted from there.
 */
async function openWith(prior: readonly QueueItem[]) {
  if (!prior.some((i) => i.state === 'sending')) return open(prior);
  const opened = await open();
  await opened.storage.write(structuredClone([...prior]), []);
  await opened.queue.reload();
  opened.calls.write = 0;
  opened.calls.nextSeq = 0;
  return opened;
}

// ---------------------------------------------------------------------------------------------
// The table: latest command × new change × latest state.

type Latest = 'none' | 'create' | 'update' | 'remove';
type StateCase = { name: string; state: QueueState; attempts: number };

const STATES: StateCase[] = [
  { name: 'pending', state: 'pending', attempts: 0 },
  { name: 'held', state: 'held', attempts: 0 },
  { name: 'sending', state: 'sending', attempts: 0 },
  { name: 'conflict', state: 'conflict', attempts: 0 },
  { name: 'refused', state: 'refused', attempts: 0 },
  { name: 'old', state: 'old', attempts: 0 },
  { name: 'pending, attempts 1', state: 'pending', attempts: 1 },
];

const CHANGES: Record<QueueChange['kind'], QueueChange> = {
  create: { kind: 'create', typeId: 'deal', recordId: 'r', values: { a: 'n' } },
  update: {
    kind: 'update',
    typeId: 'deal',
    recordId: 'r',
    base: 7,
    values: { a: 'z', b: null, c: 'w' },
  },
  remove: { kind: 'remove', typeId: 'deal', recordId: 'r', base: 7 },
};

/** An item of another record, in the case's state: it must never be touched. */
function bystander(s: StateCase): QueueItem {
  return item(1, { recordId: 'other', state: s.state, attempts: s.attempts, values: { a: 'o' } });
}

function latestItem(latest: Exclude<Latest, 'none'>, s: StateCase): QueueItem {
  const common = { state: s.state, attempts: s.attempts, commandId: 'c2' };
  if (latest === 'create') return item(2, { ...common, kind: 'create', base: null });
  if (latest === 'update') return item(2, { ...common, kind: 'update', base: 4 });
  return item(2, { ...common, kind: 'remove', base: 4, values: null });
}

/** A new item as the queue makes it: the next seq, the first id, made now, after the latest. */
function fresh(change: QueueChange, after: number | null, state: QueueState, seq = 3): QueueItem {
  return item(seq, {
    commandId: 'new1',
    kind: change.kind,
    base: change.kind === 'create' ? null : change.base,
    after,
    values: change.kind === 'remove' ? null : change.values,
    madeAt: new Date(NOW).toISOString(),
    state,
  });
}

type Expect =
  | { throws: 'TypeError' | 'QueueRecordGoneError' }
  | { items: (prior: QueueItem[], s: StateCase) => QueueItem[]; answer: number | null };

/** What the queue holds afterwards when the latest command can take the change (design 2.11). */
const WHEN_MERGEABLE: Record<Latest, Record<QueueChange['kind'], Expect>> = {
  none: {
    create: { items: (p) => [...p, fresh(CHANGES.create, null, 'pending', 2)], answer: 2 },
    update: { items: (p) => [...p, fresh(CHANGES.update, null, 'pending', 2)], answer: 2 },
    remove: { items: (p) => [...p, fresh(CHANGES.remove, null, 'pending', 2)], answer: 2 },
  },
  create: {
    create: { throws: 'TypeError' },
    // the create's values take the patch: `a` changed, `b` cleared, `c` added. The cleared field
    // stays as `null`: the store gives a field the create does not name its default
    update: {
      items: ([b, l]) => [b, { ...l, values: { a: 'z', b: null, c: 'w' } }] as QueueItem[],
      answer: 2,
    },
    // both disappear: nothing is sent
    remove: { items: ([b]) => [b] as QueueItem[], answer: null },
  },
  update: {
    create: { throws: 'TypeError' },
    // patches merged, the later value wins, `null` kept, the first base kept
    update: {
      items: ([b, l]) => [b, { ...l, values: { a: 'z', b: null, c: 'w' } }] as QueueItem[],
      answer: 2,
    },
    // the update becomes a remove with the update's base
    remove: {
      items: ([b, l]) => [b, { ...l, kind: 'remove', base: 4, values: null }] as QueueItem[],
      answer: 2,
    },
  },
  remove: {
    create: { throws: 'TypeError' },
    update: { throws: 'QueueRecordGoneError' },
    remove: { throws: 'QueueRecordGoneError' },
  },
};

/** The state a new item queued after a latest command in state `s` gets. */
function afterState(s: StateCase): QueueState {
  return ['conflict', 'refused', 'old'].includes(s.state) ? 'held' : 'pending';
}

/** What the queue holds afterwards when the latest command cannot take it: a new item after it. */
const WHEN_NOT: Record<Latest, Record<QueueChange['kind'], Expect>> = {
  none: WHEN_MERGEABLE.none,
  create: {
    create: { throws: 'TypeError' },
    update: { items: (p, s) => [...p, fresh(CHANGES.update, 2, afterState(s))], answer: 3 },
    remove: { items: (p, s) => [...p, fresh(CHANGES.remove, 2, afterState(s))], answer: 3 },
  },
  update: {
    create: { throws: 'TypeError' },
    update: { items: (p, s) => [...p, fresh(CHANGES.update, 2, afterState(s))], answer: 3 },
    remove: { items: (p, s) => [...p, fresh(CHANGES.remove, 2, afterState(s))], answer: 3 },
  },
  remove: WHEN_MERGEABLE.remove,
};

const LATEST: Latest[] = ['none', 'create', 'update', 'remove'];
const KINDS: QueueChange['kind'][] = ['create', 'update', 'remove'];
const CASES = LATEST.flatMap((latest) =>
  KINDS.flatMap((kind) => STATES.map((s) => ({ latest, kind, s }))),
);

describe('enqueue: every latest command × change × state (design 2.11)', () => {
  it('covers 4 × 3 × 7 cases', () => {
    expect(CASES).toHaveLength(84);
  });

  it.each(CASES)('latest $latest, change $kind, state $s.name', async ({ latest, kind, s }) => {
    const prior = latest === 'none' ? [bystander(s)] : [bystander(s), latestItem(latest, s)];
    const { queue, storage, calls } = await openWith(prior);
    const mergeable = (s.state === 'pending' || s.state === 'held') && s.attempts === 0;
    const expected = (mergeable ? WHEN_MERGEABLE : WHEN_NOT)[latest][kind];
    const run = queue.enqueue(CHANGES[kind]);

    if ('throws' in expected) {
      const error = await run.catch((e: unknown) => e);
      if (expected.throws === 'TypeError') expect(error).toBeInstanceOf(TypeError);
      else {
        expect(error).toBeInstanceOf(QueueRecordGoneError);
        expect(error).toMatchObject({
          code: 'QUEUE_RECORD_GONE',
          message: 'QUEUE_RECORD_GONE',
          textKey: OFFLINE_QUEUE_TEXT.recordGone,
        });
      }
      expect(calls.write).toBe(0);
      expect(calls.nextSeq).toBe(0);
      expect(await storage.load()).toEqual(prior);
      expect(queue.items()).toEqual(prior);
      return;
    }

    const answer = await run;
    const want = expected.items(structuredClone(prior), s);
    expect(calls.write).toBe(1);
    expect(await storage.load()).toEqual(want);
    expect(queue.items()).toEqual(want);
    if (expected.answer === null) expect(answer).toBeNull();
    else expect(answer).toEqual(want.find((i) => i.seq === expected.answer));
  });
});

// ---------------------------------------------------------------------------------------------

describe('enqueue: what a merge keeps and what a new item carries', () => {
  it('a merged held item keeps its seq, command id, madeAt, after, state and problem', async () => {
    const problem = { code: 'HELD', message: OFFLINE_QUEUE_TEXT.dependsOnRefused };
    const held = item(2, { state: 'held', after: 1, commandId: 'c2', problem });
    const { queue } = await open([item(1, { state: 'conflict', commandId: 'c1' }), held]);
    const answer = await queue.enqueue(CHANGES.update);
    expect(answer).toEqual({ ...held, values: { a: 'z', b: null, c: 'w' } });
  });

  it('a new item takes its ids, time and profile from the queue', async () => {
    const { queue } = await open();
    const answer = await queue.enqueue(CHANGES.create);
    expect(answer).toEqual({
      seq: 1,
      commandId: 'new1',
      kind: 'create',
      typeId: 'deal',
      recordId: 'r',
      base: null,
      after: null,
      values: { a: 'n' },
      madeAt: '2026-12-18T12:00:00.000Z',
      tenantId: 'ten',
      userId: 'u',
      state: 'pending',
      attempts: 0,
      nextAttemptAt: null,
      problem: null,
    });
  });

  it('ten edits of one record offline are one command; created and removed is none', async () => {
    const { queue, calls } = await open();
    await queue.enqueue({ kind: 'create', typeId: 'deal', recordId: 'r', values: { n: '0' } });
    for (let i = 1; i <= 10; i += 1) {
      await queue.enqueue({
        kind: 'update',
        typeId: 'deal',
        recordId: 'r',
        base: 1,
        values: { n: `${i}` },
      });
    }
    expect(queue.items()).toHaveLength(1);
    expect(queue.items()[0]?.values).toEqual({ n: '10' });
    expect(
      await queue.enqueue({ kind: 'remove', typeId: 'deal', recordId: 'r', base: 1 }),
    ).toBeNull();
    expect(queue.items()).toEqual([]);
    expect(calls.write).toBe(12);
  });

  it('a field cleared in an unsent create stays named, however it is edited after', async () => {
    const { queue } = await open();
    const edit = (values: ValuesPatch) =>
      queue.enqueue({ kind: 'update', typeId: 'deal', recordId: 'r', base: 1, values });
    await queue.enqueue({
      kind: 'create',
      typeId: 'deal',
      recordId: 'r',
      values: { a: '1', b: null },
    });
    expect(queue.items()[0]?.values).toEqual({ a: '1', b: null });
    await edit({ a: null });
    await edit({ c: '3' });
    expect(queue.items()).toHaveLength(1);
    expect(queue.items()[0]?.values).toEqual({ a: null, b: null, c: '3' });
    await edit({ b: '2' });
    expect(queue.items()[0]?.values).toEqual({ a: null, b: '2', c: '3' });
  });

  it('records of another type with the same id are other records', async () => {
    const { queue } = await open([item(1, { typeId: 'contact', kind: 'remove', values: null })]);
    const answer = await queue.enqueue(CHANGES.update);
    expect(answer).toMatchObject({ seq: 2, typeId: 'deal', after: null });
  });
});

describe('enqueue: no merge that would point forward', () => {
  it('a patch naming a later queued create is its own item, after the latest', async () => {
    const prior = [
      item(1, { kind: 'create', recordId: 'r', base: null, values: { a: 'x' } }),
      item(2, { kind: 'create', recordId: 'r2', base: null, values: { a: 'y' } }),
    ];
    const { queue, storage, calls } = await open(prior);
    const answer = await queue.enqueue({
      kind: 'update',
      typeId: 'deal',
      recordId: 'r',
      base: 1,
      values: { link: 'r2' },
    });
    expect(answer).toMatchObject({ seq: 3, after: 1, state: 'pending', values: { link: 'r2' } });
    expect(await storage.load()).toEqual([...prior, answer]);
    expect(calls.write).toBe(1);
  });

  it('a list value naming a later queued create is its own item too', async () => {
    const prior = [
      item(1, { kind: 'update', recordId: 'r' }),
      item(2, { kind: 'create', recordId: 'r2', base: null }),
    ];
    const { queue } = await open(prior);
    const answer = await queue.enqueue({
      kind: 'update',
      typeId: 'deal',
      recordId: 'r',
      base: 4,
      values: { links: ['q', 'r2'] },
    });
    expect(answer).toMatchObject({ seq: 3, after: 1, kind: 'update' });
    expect(queue.items()).toHaveLength(3);
  });

  it('a patch naming an earlier queued create merges', async () => {
    const prior = [
      item(1, { kind: 'create', recordId: 'r2', base: null }),
      item(2, { kind: 'update', recordId: 'r' }),
    ];
    const { queue } = await open(prior);
    const answer = await queue.enqueue({
      kind: 'update',
      typeId: 'deal',
      recordId: 'r',
      base: 4,
      values: { link: 'r2' },
    });
    expect(answer).toMatchObject({ seq: 2, values: { a: 'x', b: 'y', link: 'r2' } });
    expect(queue.items()).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------------------------

describe('enqueue: limits (design 2.11, Q21.3)', () => {
  const full = () =>
    Array.from({ length: QUEUE_MAX_ITEMS }, (_, i) =>
      item(i + 1, { recordId: `r${i + 1}`, values: { a: 'x' } }),
    );

  it(`${QUEUE_MAX_ITEMS} items then a new record: QueueFullError, nothing written`, async () => {
    const prior = full();
    const { queue, storage, calls } = await open(prior);
    const error = await queue.enqueue(CHANGES.create).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(QueueFullError);
    expect(error).toBeInstanceOf(RuntimeDataError);
    expect(error).toMatchObject({
      code: 'QUEUE_FULL',
      message: 'QUEUE_FULL',
      textKey: OFFLINE_QUEUE_TEXT.full,
      count: QUEUE_MAX_ITEMS,
    });
    expect(calls.write).toBe(0);
    expect(calls.nextSeq).toBe(0);
    expect(await storage.load()).toEqual(prior);
  });

  it(`a change queued after a sending item at ${QUEUE_MAX_ITEMS} is refused too`, async () => {
    const prior = full();
    prior[QUEUE_MAX_ITEMS - 1] = {
      ...(prior[QUEUE_MAX_ITEMS - 1] as QueueItem),
      recordId: 'r',
      state: 'sending',
    };
    const { queue, calls } = await openWith(prior);
    await expect(queue.enqueue(CHANGES.update)).rejects.toBeInstanceOf(QueueFullError);
    expect(calls.write).toBe(0);
  });

  it(`a merge at ${QUEUE_MAX_ITEMS} items succeeds`, async () => {
    const prior = full();
    prior[QUEUE_MAX_ITEMS - 1] = { ...(prior[QUEUE_MAX_ITEMS - 1] as QueueItem), recordId: 'r' };
    const { queue, storage, calls } = await open(prior);
    const answer = await queue.enqueue(CHANGES.update);
    expect(answer).toMatchObject({ seq: QUEUE_MAX_ITEMS, values: { a: 'z', b: null, c: 'w' } });
    expect(calls.write).toBe(1);
    expect(await storage.load()).toHaveLength(QUEUE_MAX_ITEMS);
  });

  it('a new item that would pass the byte limit: QueueFullError, nothing written', async () => {
    const big = item(1, { recordId: 'big', values: { text: 'x'.repeat(QUEUE_MAX_BYTES - 2000) } });
    const { queue, storage, calls } = await open([big]);
    expect(await storage.bytes()).toBeLessThan(QUEUE_MAX_BYTES);
    const error = await queue
      .enqueue({
        kind: 'create',
        typeId: 'deal',
        recordId: 'r',
        values: { note: 'y'.repeat(3000) },
      })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(QueueFullError);
    expect(error).toMatchObject({ count: 1 });
    expect(calls.write).toBe(0);
    expect(calls.nextSeq).toBe(0);
    // a small one still fits
    await expect(queue.enqueue(CHANGES.create)).resolves.toMatchObject({ seq: 2 });
  });

  it('a merge that would pass the byte limit is refused; one that shrinks the item is not', async () => {
    const values = { text: 'x'.repeat(QUEUE_MAX_BYTES - 1000) };
    const prior = [item(1, { values })];
    const { queue, storage, calls } = await open(prior);
    await expect(
      queue.enqueue({
        kind: 'update',
        typeId: 'deal',
        recordId: 'r',
        base: 4,
        values: { more: 'y'.repeat(2000) },
      }),
    ).rejects.toBeInstanceOf(QueueFullError);
    expect(calls.write).toBe(0);
    expect(await storage.load()).toEqual(prior);
    // the replaced item's bytes are taken off: a near-full update merged into a remove fits
    await expect(queue.enqueue(CHANGES.remove)).resolves.toMatchObject({ seq: 1, kind: 'remove' });
    expect(await storage.bytes()).toBe(queueItemBytes(queue.items()[0] as QueueItem));
  });
});

// ---------------------------------------------------------------------------------------------

describe('enqueue: storage first, one at a time', () => {
  it('two unawaited enqueues to one record end in one merged item', async () => {
    const { queue, storage, calls } = await open();
    const [a, b] = await Promise.all([
      queue.enqueue(CHANGES.create),
      queue.enqueue(CHANGES.update),
    ]);
    expect(a).toMatchObject({ seq: 1, values: { a: 'n' } });
    expect(b).toMatchObject({ seq: 1, kind: 'create', values: { a: 'z', c: 'w' } });
    expect(await storage.load()).toEqual([b]);
    expect(calls.write).toBe(2);
  });

  it('a rejected write leaves items() unchanged and rejects the call; the next call works', async () => {
    const prior = [item(1)];
    const { queue, storage, calls } = await open(prior);
    calls.failNext = true;
    await expect(queue.enqueue(CHANGES.update)).rejects.toThrow('disk full');
    expect(queue.items()).toEqual(prior);
    expect(await storage.load()).toEqual(prior);
    await expect(queue.enqueue(CHANGES.update)).resolves.toMatchObject({ seq: 1 });
  });

  it('an item another writer put into the storage is seen by the next enqueue', async () => {
    const { queue, storage } = await open();
    const seq = await storage.nextSeq();
    const theirs = item(seq, { commandId: 'other-tab' });
    await storage.write([theirs], []);
    expect(queue.items()).toEqual([]);
    const answer = await queue.enqueue(CHANGES.update);
    expect(answer).toEqual({ ...theirs, values: { a: 'z', b: null, c: 'w' } });
    expect(queue.items()).toEqual([answer]);
  });

  it('reload() reads the storage again and writes nothing', async () => {
    const { queue, storage, calls } = await open();
    await storage.write([item(1)], []);
    const writes = calls.write;
    await queue.reload();
    expect(queue.items()).toEqual([item(1)]);
    expect(calls.write).toBe(writes);
  });

  it('items() answers copies', async () => {
    const { queue } = await open([item(1)]);
    const copy = queue.items()[0] as QueueItem;
    copy.state = 'old';
    (copy.values as Record<string, string>).a = 'changed';
    expect(queue.items()).toEqual([item(1)]);
  });
});
