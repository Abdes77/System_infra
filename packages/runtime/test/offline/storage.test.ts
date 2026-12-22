// The queue vocabulary and the in-memory storage (T21AS01, docs/design/part-21.md 4.1, 2.11).
import { describe, expect, it } from 'vitest';
import {
  memoryQueueStorage,
  QUEUE_MAX_BYTES,
  QUEUE_MAX_ITEMS,
  QUEUE_SEND_AFTER_DAYS,
  type QueueItem,
  queueItemBytes,
} from '../../src/index.ts';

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

describe('memoryQueueStorage', () => {
  it('has the design constants', () => {
    expect(QUEUE_MAX_ITEMS).toBe(1000);
    expect(QUEUE_MAX_BYTES).toBe(5 * 1024 * 1024);
    expect(QUEUE_SEND_AFTER_DAYS).toBe(13);
  });

  it('loads copies in seq order', async () => {
    const s = memoryQueueStorage([item(3), item(1)]);
    const a = await s.load();
    expect(a.map((i) => i.seq)).toEqual([1, 3]);
    const first = a[0] as QueueItem;
    first.state = 'held';
    (first.values as Record<string, string>).a = 'changed';
    const b = (await s.load())[0] as QueueItem;
    expect(b.state).toBe('pending');
    expect(b.values).toEqual({ a: 'x' });
  });

  it('puts and removes in one write', async () => {
    const s = memoryQueueStorage([item(1), item(2)]);
    await s.write([item(2, { state: 'held' }), item(5)], [1]);
    const all = await s.load();
    expect(all.map((i) => [i.seq, i.state])).toEqual([
      [2, 'held'],
      [5, 'pending'],
    ]);
  });

  it('rejects a seq in both lists and changes nothing', async () => {
    const s = memoryQueueStorage([item(1)]);
    await expect(s.write([item(1, { state: 'held' }), item(2)], [1])).rejects.toBeInstanceOf(
      TypeError,
    );
    const all = await s.load();
    expect(all.map((i) => [i.seq, i.state])).toEqual([[1, 'pending']]);
  });

  it('nextSeq grows and never repeats', async () => {
    const s = memoryQueueStorage();
    expect(await s.nextSeq()).toBe(1);
    expect(await s.nextSeq()).toBe(2);
    await s.write([item(2)], []);
    await s.write([], [2]);
    expect(await s.nextSeq()).toBe(3);
    const t = memoryQueueStorage([item(7), item(4)]);
    expect(await t.nextSeq()).toBe(8);
    await t.write([], [7, 8]);
    expect(await t.nextSeq()).toBe(9);
  });

  it('counts bytes', async () => {
    const s = memoryQueueStorage();
    expect(await s.bytes()).toBe(0);
    await s.write([item(1)], []);
    const one = await s.bytes();
    expect(one).toBe(queueItemBytes(item(1)));
    await s.write([item(2, { values: { a: 'é' } })], []);
    const two = await s.bytes();
    expect(two).toBe(one + queueItemBytes(item(2, { values: { a: 'é' } })));
    await s.write([], [1]);
    expect(await s.bytes()).toBeLessThan(two);
  });
});
