// The replayer (T21AS05, docs/design/part-21.md 2.10, 2.12, 4.1, Q21.8): a real queue on
// `memoryQueueStorage`, a real connection, a fake `send` and `verifyCreate` whose answers each
// case gives, and a fake clock (`vi.useFakeTimers`, `now` = `Date.now`).
import type { RecordRow } from '@erp/records/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type Connection,
  createConnection,
  createOfflineQueue,
  createReplayer,
  memoryQueueStorage,
  OFFLINE_QUEUE_TEXT,
  type OfflineQueue,
  type QueueItem,
  type Replayer,
  type SendOutcome,
} from '../../src/index.ts';

const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);

interface FakeWindow extends EventTarget {
  navigator: { onLine: boolean };
  document: EventTarget & { visibilityState: DocumentVisibilityState };
}

function fakeWindow(onLine = true): FakeWindow {
  const document = Object.assign(new EventTarget(), {
    visibilityState: 'visible' as DocumentVisibilityState,
  });
  return Object.assign(new EventTarget(), { navigator: { onLine }, document });
}

/** A call whose answer the case gives later. */
interface Open<T> {
  item: QueueItem;
  signal: AbortSignal | undefined;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

function controlled<T>() {
  const calls: Open<T>[] = [];
  let inFlight = 0;
  let most = 0;
  const fn = vi.fn(
    (item: QueueItem, signal?: AbortSignal) =>
      new Promise<T>((resolve, reject) => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        const done = () => {
          inFlight -= 1;
        };
        calls.push({
          item: structuredClone(item),
          signal,
          resolve: (v) => {
            done();
            resolve(v);
          },
          reject: (e) => {
            done();
            reject(e);
          },
        });
      }),
  );
  return {
    fn,
    calls,
    /** The most calls that were open at the same time. */
    most: () => most,
    last: () => {
      const call = calls[calls.length - 1];
      if (!call) throw new Error('nothing was called');
      return call;
    },
  };
}

function rowFor(item: QueueItem, version: number): RecordRow {
  return {
    id: item.recordId,
    typeId: item.typeId,
    ownerId: null,
    createdAt: new Date(NOW).toISOString(),
    createdBy: 'u',
    updatedAt: new Date(NOW).toISOString(),
    updatedBy: 'u',
    version,
    values: {},
  };
}

/** An API answer as oRPC delivers it. */
const orpc = (code: string, status: number, data?: unknown) =>
  Object.assign(new Error(`${code} message`), { code, status, defined: true, data });
const idTaken = () => orpc('VALIDATION', 400, { issues: [{ path: 'id', code: 'id_taken' }] });

const flush = async () => {
  for (let i = 0; i < 50; i += 1) await Promise.resolve();
};

interface Rig {
  queue: OfflineQueue;
  connection: Connection;
  replayer: Replayer;
  send: ReturnType<typeof controlled<RecordRow | null>>;
  verify: ReturnType<typeof controlled<boolean>>;
  probe: ReturnType<typeof vi.fn<() => Promise<boolean>>>;
  win: FakeWindow;
  applied: { item: QueueItem; row: RecordRow | null }[];
  settled: { seq: number; outcome: SendOutcome }[];
  onAuth: ReturnType<typeof vi.fn>;
  onRefresh: ReturnType<typeof vi.fn>;
  stored: (seq: number) => QueueItem | undefined;
}

let rig: Rig | undefined;

async function makeRig(opts: { onLine?: boolean; probe?: () => Promise<boolean> } = {}) {
  let id = 0;
  const queue = await createOfflineQueue({
    storage: memoryQueueStorage(),
    profile: { tenantId: 'ten', userId: 'u' },
    newId: () => `cmd${++id}`,
    now: Date.now,
    random: () => 0.5,
  });
  const win = fakeWindow(opts.onLine ?? true);
  const probe = vi.fn(opts.probe ?? (async () => false));
  const connection = createConnection({ probe, now: Date.now, events: win as unknown as Window });
  const send = controlled<RecordRow | null>();
  const verify = controlled<boolean>();
  const applied: Rig['applied'] = [];
  const settled: Rig['settled'] = [];
  const onAuth = vi.fn();
  const onRefresh = vi.fn();
  const replayer = createReplayer({
    queue,
    send: send.fn,
    verifyCreate: (item) => verify.fn(item),
    connection,
    now: Date.now,
    onApplied: (item, row) => applied.push({ item, row }),
    onSettled: (item, outcome) => settled.push({ seq: item.seq, outcome }),
    onAuth,
    onRefresh,
  });
  rig = {
    queue,
    connection,
    replayer,
    send,
    verify,
    probe,
    win,
    applied,
    settled,
    onAuth,
    onRefresh,
    stored: (seq) => queue.items().find((i) => i.seq === seq),
  };
  return rig;
}

const create = (recordId: string, values: Record<string, string> = { a: recordId }) =>
  ({ kind: 'create', typeId: 'deal', recordId, values }) as const;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  rig?.replayer.stop();
  rig?.connection.stop();
  rig = undefined;
  vi.useRealTimers();
});

describe('sending the queue', () => {
  it('sends one command at a time, in order, and reports each applied one', async () => {
    const r = await makeRig();
    for (const id of ['r1', 'r2', 'r3']) await r.queue.enqueue(create(id));
    r.replayer.start();
    await flush();
    expect(r.send.fn).toHaveBeenCalledTimes(1);
    expect(r.send.last().item).toMatchObject({ seq: 1, recordId: 'r1', state: 'sending' });
    expect(r.send.last().signal).toBeInstanceOf(AbortSignal);
    expect(r.stored(1)?.state).toBe('sending');
    for (let n = 1; n <= 3; n += 1) {
      const call = r.send.last();
      call.resolve(rowFor(call.item, 1));
      await flush();
    }
    expect(r.send.calls.map((c) => c.item.recordId)).toEqual(['r1', 'r2', 'r3']);
    expect(r.send.most()).toBe(1);
    expect(r.queue.items()).toEqual([]);
    expect(r.applied.map((a) => [a.item.seq, a.row?.id])).toEqual([
      [1, 'r1'],
      [2, 'r2'],
      [3, 'r3'],
    ]);
    expect(r.settled.map((s) => [s.seq, s.outcome.kind])).toEqual([
      [1, 'applied'],
      [2, 'applied'],
      [3, 'applied'],
    ]);
  });

  it('sends exactly the item markSending answered: a change enqueued just before is in it', async () => {
    const r = await makeRig();
    await r.queue.enqueue(create('r1', { a: 'first' }));
    const merging = r.queue.enqueue({
      kind: 'update',
      typeId: 'deal',
      recordId: 'r1',
      base: 1,
      values: { b: 'later' },
    });
    // `next` still sees the item without the change; `markSending` runs after the merge.
    r.replayer.start();
    await merging;
    await flush();
    expect(r.send.fn).toHaveBeenCalledTimes(1);
    expect(r.send.last().item.values).toEqual({ a: 'first', b: 'later' });
    expect(r.queue.items()).toHaveLength(1);
  });

  it('wakes on a queue change and on kick(), never sending two at once', async () => {
    const r = await makeRig();
    r.replayer.start();
    await flush();
    expect(r.send.fn).not.toHaveBeenCalled();
    await r.queue.enqueue(create('r1'));
    await flush();
    expect(r.send.fn).toHaveBeenCalledTimes(1);
    // More changes and kicks while it is open: still one send at a time.
    await r.queue.enqueue(create('r2'));
    r.replayer.kick();
    r.replayer.kick();
    r.replayer.start();
    await flush();
    expect(r.send.fn).toHaveBeenCalledTimes(1);
    r.send.last().resolve(null);
    await flush();
    expect(r.send.fn).toHaveBeenCalledTimes(2);
    expect(r.send.most()).toBe(1);
  });

  it('sleeps until the end of a back-off and sends again then', async () => {
    const r = await makeRig();
    await r.queue.enqueue(create('r1'));
    r.replayer.start();
    await flush();
    r.send.last().reject(orpc('SERVICE_UNAVAILABLE', 503));
    await flush();
    expect(r.connection.state()).toBe('online');
    expect(r.stored(1)).toMatchObject({ state: 'pending', attempts: 1 });
    expect(r.stored(1)?.nextAttemptAt).toBe(new Date(NOW + 5_000).toISOString());
    expect(r.settled).toEqual([{ seq: 1, outcome: { kind: 'retry' } }]);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(r.send.fn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(r.send.fn).toHaveBeenCalledTimes(2);
    expect(r.send.last().item.commandId).toBe(r.send.calls[0]?.item.commandId);
  });

  it('reports the time of an answer to the connection', async () => {
    const r = await makeRig();
    for (const id of ['r1', 'r2', 'r3']) await r.queue.enqueue(create(id));
    r.replayer.start();
    for (let n = 0; n < 3; n += 1) {
      await flush();
      await vi.advanceTimersByTimeAsync(6_000);
      r.send.last().resolve(null);
    }
    await flush();
    expect(r.connection.state()).toBe('weak');
  });
});

describe('the time-out', () => {
  it('after 20 s without an answer: aborted, retry, offline, and the late answer ignored', async () => {
    const r = await makeRig();
    await r.queue.enqueue(create('r1'));
    await r.queue.enqueue(create('r2'));
    r.replayer.start();
    await flush();
    const first = r.send.last();
    await vi.advanceTimersByTimeAsync(19_999);
    expect(first.signal?.aborted).toBe(false);
    expect(r.settled).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(first.signal?.aborted).toBe(true);
    expect(first.signal?.reason).toMatchObject({ name: 'TimeoutError' });
    expect(r.connection.state()).toBe('offline');
    expect(r.settled).toEqual([{ seq: 1, outcome: { kind: 'retry' } }]);
    expect(r.stored(1)).toMatchObject({ state: 'pending', attempts: 1 });
    first.resolve(rowFor(first.item, 1));
    await flush();
    expect(r.applied).toEqual([]);
    expect(r.settled).toHaveLength(1);
    expect(r.stored(1)).toMatchObject({ state: 'pending', attempts: 1 });
    expect(r.connection.state()).toBe('offline');
    expect(r.send.fn).toHaveBeenCalledTimes(1);
  });
});

describe('the connection', () => {
  it('sends nothing while offline, and at once when the probe finds it back', async () => {
    let up = false;
    const r = await makeRig({ onLine: false, probe: async () => up });
    await r.queue.enqueue(create('r1'));
    r.replayer.start();
    r.replayer.kick();
    await vi.advanceTimersByTimeAsync(45_000);
    expect(r.probe).toHaveBeenCalledTimes(3);
    expect(r.send.fn).not.toHaveBeenCalled();
    up = true;
    await vi.advanceTimersByTimeAsync(15_000);
    await flush();
    expect(r.connection.state()).toBe('online');
    expect(r.send.fn).toHaveBeenCalledTimes(1);
  });

  it('after a back-off, the return of the connection sends at once', async () => {
    const r = await makeRig({ probe: async () => true });
    await r.queue.enqueue(create('r1'));
    r.replayer.start();
    await flush();
    r.send.last().reject(new TypeError('Failed to fetch'));
    await flush();
    expect(r.connection.state()).toBe('offline');
    expect(r.stored(1)?.nextAttemptAt).toBe(new Date(NOW + 5_000).toISOString());
    await vi.advanceTimersByTimeAsync(1_000);
    expect(r.send.fn).toHaveBeenCalledTimes(1);
    // Still in its back-off (4 s left), the connection returns: sent at once.
    r.win.dispatchEvent(new Event('online'));
    await flush();
    expect(r.connection.state()).toBe('online');
    expect(r.send.fn).toHaveBeenCalledTimes(2);
    expect(Date.now()).toBe(NOW + 1_000);
  });
});

describe('a wait answer', () => {
  it('pauses the whole replay until the item may be tried again', async () => {
    const r = await makeRig();
    await r.queue.enqueue(create('r1'));
    await r.queue.enqueue(create('r2'));
    r.replayer.start();
    await flush();
    r.send.last().reject(orpc('TENANT_READ_ONLY', 403));
    await flush();
    expect(r.stored(1)).toMatchObject({ state: 'pending', problem: { code: 'TENANT_READ_ONLY' } });
    expect(r.settled.map((s) => s.outcome.kind)).toEqual(['wait']);
    // r2 is sendable, but the workspace would give it the same answer.
    await r.queue.enqueue(create('r3'));
    await vi.advanceTimersByTimeAsync(59_999);
    expect(r.send.fn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(r.send.fn).toHaveBeenCalledTimes(2);
    expect(r.send.last().item.recordId).toBe('r1');
  });

  it('kick() resumes it early', async () => {
    const r = await makeRig();
    await r.queue.enqueue(create('r1'));
    await r.queue.enqueue(create('r2'));
    r.replayer.start();
    await flush();
    r.send.last().reject(orpc('RATE_LIMITED', 429));
    await flush();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(r.send.fn).toHaveBeenCalledTimes(1);
    r.replayer.kick();
    await flush();
    expect(r.send.fn).toHaveBeenCalledTimes(2);
    // The waiting item keeps its own pause; the next one goes first.
    expect(r.send.last().item.recordId).toBe('r2');
  });
});

describe('sign-in and a new build', () => {
  it.each([
    ['UNAUTHENTICATED', 401, 'auth'],
    ['REFRESH_REQUIRED', 409, 'refresh'],
  ] as const)(
    '%s: the item goes back, the replay stops and calls back',
    async (code, status, kind) => {
      const r = await makeRig();
      await r.queue.enqueue(create('r1'));
      await r.queue.enqueue(create('r2'));
      r.replayer.start();
      await flush();
      r.send.last().reject(orpc(code, status));
      await flush();
      expect(r.stored(1)).toMatchObject({ state: 'pending', attempts: 0, nextAttemptAt: null });
      expect(r.settled).toEqual([{ seq: 1, outcome: { kind } }]);
      expect(r.onAuth).toHaveBeenCalledTimes(kind === 'auth' ? 1 : 0);
      expect(r.onRefresh).toHaveBeenCalledTimes(kind === 'refresh' ? 1 : 0);
      // Stopped: kicks, queue changes and time send nothing.
      r.replayer.kick();
      await r.queue.enqueue(create('r3'));
      await vi.advanceTimersByTimeAsync(300_000);
      expect(r.send.fn).toHaveBeenCalledTimes(1);
      r.replayer.start();
      await flush();
      expect(r.send.fn).toHaveBeenCalledTimes(2);
      expect(r.send.last().item.recordId).toBe('r1');
    },
  );
});

describe('verifying a create whose id is taken', () => {
  async function toVerify() {
    const r = await makeRig();
    await r.queue.enqueue(create('r1'));
    r.replayer.start();
    await flush();
    r.send.last().reject(idTaken());
    await flush();
    expect(r.verify.fn).toHaveBeenCalledTimes(1);
    expect(r.verify.last().item).toMatchObject({ seq: 1, recordId: 'r1' });
    // The item stays `sending` meanwhile; a change made now is queued after it.
    expect(r.stored(1)?.state).toBe('sending');
    expect(r.settled).toEqual([]);
    const later = await r.queue.enqueue({
      kind: 'update',
      typeId: 'deal',
      recordId: 'r1',
      base: 1,
      values: { b: 'x' },
    });
    expect(later).toMatchObject({ seq: 2, after: 1, state: 'pending' });
    expect(r.stored(1)?.values).toEqual({ a: 'r1' });
    await flush();
    expect(r.send.fn).toHaveBeenCalledTimes(1);
    return r;
  }

  it('true: applied without a row, and the change after it is sent next', async () => {
    const r = await toVerify();
    r.verify.last().resolve(true);
    await flush();
    expect(r.stored(1)).toBeUndefined();
    expect(r.applied.map((a) => [a.item.seq, a.row])).toEqual([[1, null]]);
    expect(r.settled).toEqual([{ seq: 1, outcome: { kind: 'applied', row: null } }]);
    expect(r.send.fn).toHaveBeenCalledTimes(2);
    expect(r.send.last().item).toMatchObject({ seq: 2, base: 1, after: null });
  });

  it('false: refused with id_taken, and the change after it is held', async () => {
    const r = await toVerify();
    r.verify.last().resolve(false);
    await flush();
    const problem = { code: 'id_taken', message: OFFLINE_QUEUE_TEXT.idTaken };
    expect(r.stored(1)).toMatchObject({ state: 'refused', problem });
    expect(r.stored(2)?.state).toBe('held');
    expect(r.settled).toEqual([{ seq: 1, outcome: { kind: 'refused', problem } }]);
    expect(r.applied).toEqual([]);
    expect(r.send.fn).toHaveBeenCalledTimes(1);
  });

  it('a throw: retry, with the change still after it', async () => {
    const r = await toVerify();
    r.verify.last().reject(orpc('INTERNAL_SERVER_ERROR', 500));
    await flush();
    expect(r.stored(1)).toMatchObject({ state: 'pending', attempts: 1 });
    expect(r.stored(1)?.nextAttemptAt).toBe(new Date(NOW + 5_000).toISOString());
    expect(r.stored(2)).toMatchObject({ after: 1 });
    expect(r.settled).toEqual([{ seq: 1, outcome: { kind: 'retry' } }]);
    expect(r.applied).toEqual([]);
  });
});

describe('stop()', () => {
  it('during a send: that answer is still settled, nothing else is sent', async () => {
    const r = await makeRig();
    await r.queue.enqueue(create('r1'));
    await r.queue.enqueue(create('r2'));
    r.replayer.start();
    await flush();
    r.replayer.stop();
    r.send.last().resolve(rowFor(r.send.last().item, 1));
    await flush();
    expect(r.stored(1)).toBeUndefined();
    expect(r.applied).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(r.send.fn).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stop() and start() during a send never put two in flight', async () => {
    const r = await makeRig();
    await r.queue.enqueue(create('r1'));
    await r.queue.enqueue(create('r2'));
    r.replayer.start();
    await flush();
    r.replayer.stop();
    r.replayer.start();
    await flush();
    expect(r.send.fn).toHaveBeenCalledTimes(1);
    r.send.last().resolve(null);
    await flush();
    expect(r.send.fn).toHaveBeenCalledTimes(2);
    expect(r.send.most()).toBe(1);
  });

  it('while marking: the item goes back to pending unsent', async () => {
    const r = await makeRig();
    await r.queue.enqueue(create('r1'));
    r.replayer.start();
    r.replayer.stop();
    await flush();
    expect(r.send.fn).not.toHaveBeenCalled();
    expect(r.stored(1)).toMatchObject({ state: 'pending', attempts: 0, nextAttemptAt: null });
  });
});
