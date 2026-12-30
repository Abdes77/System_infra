// The binding of the offline queue (T21CS06a, docs/design/part-21.md 2.9, 2.10, 2.12, 2.17, 4.3;
// Q21.38; case T21C 13): tabs of one profile on one fake IndexedDB, over the fake lock manager and
// channels of tabs-fakes.ts, against the fake server of the queue's reference model, which
// remembers command ids and logs one entry per write as the audit does. Every tab gets its own
// `CryptoKey` object of the same key, so what a tab sealed (and so wrote) is known by the key.
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { followOwner, isFresh, leaveTo } from '../../src/data/cache.ts';
import {
  calculationKey,
  computedKey,
  ME_KEY,
  plansKey,
  recordKey,
  typeKey,
} from '../../src/data/keys.ts';
import { openDeviceStore, wipeAllDeviceCopies } from '../../src/device/store.ts';
import {
  type Connection,
  type ConnectionState,
  createOfflineQueue,
  DEVICE_DB,
  enrollDevice,
  forgetGrant,
  idbQueueStorage,
  importDeviceKey,
  loadStartOffline,
  QUEUE_MAX_ITEMS,
  QueueFullError,
  type QueueItem,
  QueueRecordGoneError,
  REPLAY_TIMEOUT_MS,
  toDataError,
} from '../../src/index.ts';
import {
  type OfflineApi,
  type OfflineBinding,
  type StartOfflineOptions,
  startOffline,
} from '../../src/offline-app/binding.ts';
import { rawKey } from '../device/fake-idb.ts';
import { FakeServer, TYPE_ID } from '../offline/model/server.ts';
import { cryptoTurn, FakeChannel, FakeLocks, idle, watchCrypto } from '../tabs-fakes.ts';

const A = { tenantId: 'ten', userId: 'user-a' };
const B = { tenantId: 'ten', userId: 'user-b' };
const NAME = 'erp.offline.ten:user-a';
const NOW = Date.UTC(2026, 11, 22, 9, 0, 0);

watchCrypto();

// ---------- time ----------

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * Lets IndexedDB, Web Crypto and the fakes work until `check` holds. The fake clock goes on by one
 * millisecond per turn, so a message arrives a turn after it was posted; it stands while Web Crypto
 * works, which takes real time, so a busy machine changes nothing of what the clock says.
 */
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 3_000; i += 1) {
    if (check()) return;
    await cryptoTurn();
    await vi.advanceTimersByTimeAsync(1);
  }
  throw new Error(`never: ${what}`);
}

/** What `promise` came to, while time goes on by itself. */
async function ended<T>(promise: Promise<T>): Promise<T> {
  let over = false;
  const mark = () => {
    over = true;
  };
  promise.then(mark, mark);
  await until(() => over, 'the promise settled');
  return promise;
}

/** Everything that is going to happen now has happened. */
async function quiet(): Promise<void> {
  for (let i = 0; i < 80; i += 1) {
    await cryptoTurn();
    await vi.advanceTimersByTimeAsync(1);
  }
  await idle();
}

// ---------- the server ----------

interface Call {
  tab: string;
  kind: 'create' | 'update' | 'remove' | 'get';
  input: Record<string, unknown>;
}

type Answer = () => unknown;

let server: FakeServer;
let calls: Call[];
/** How often each tab asked `me.get`. */
let asks: string[];
/** Who the server says is signed in (one cookie for all tabs). */
let session: { tenantId: string; userId: string };
/** Stands between a call and the server: may hold it, fail it, or lose its answer. */
let onCall: (call: Call, answer: Answer, signal?: AbortSignal) => unknown;
let onMe: (answer: Answer) => unknown;

const writes = () => calls.filter((call) => call.kind !== 'get');
/** The records' share of the calls, by tab. */
const senders = () => [...new Set(writes().map((call) => call.tab))];

function apiOf(tab: string): OfflineApi {
  const call =
    (kind: Call['kind'], answer: (input: never) => unknown) =>
    async (input: never, options?: { signal?: AbortSignal }) => {
      const made: Call = { tab, kind, input: structuredClone(input) };
      calls.push(made);
      await turn();
      return onCall(made, () => answer(input), options?.signal);
    };
  type Input = { id: string; commandId: string; expectedVersion: number; values: never };
  return {
    records: {
      create: call('create', (i: Input) => server.create(session.userId, i)),
      update: call('update', (i: Input) => server.update(session.userId, i.id, i)),
      remove: call('remove', (i: Input) => {
        server.remove(session.userId, i.id, i);
        return { id: i.id };
      }),
      get: call('get', (i: Input) => server.get(i.id)),
    },
    me: {
      get: async () => {
        asks.push(tab);
        await turn();
        return onMe(() => ({ tenant: { id: session.tenantId }, user: { id: session.userId } }));
      },
    },
  } as unknown as OfflineApi;
}

const apiError = (code: string, status: number, data?: unknown) =>
  Object.assign(new Error(`${code} message`), { code, status, data });

/** A gate a call waits at. */
function gate() {
  let open = () => {};
  const passed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { passed, open: () => open() };
}

// ---------- the tabs ----------

function fakeConnection(state: ConnectionState = 'online') {
  const listeners = new Set<(state: ConnectionState) => void>();
  let current = state;
  const set = (next: ConnectionState) => {
    if (next === current) return;
    current = next;
    for (const listener of [...listeners]) listener(next);
  };
  const connection: Connection = {
    state: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    reportFailure(error) {
      const { code, name } = error as { code?: unknown; name?: string };
      if (typeof code !== 'string' && (error instanceof TypeError || name === 'TimeoutError')) {
        set('offline');
      }
    },
    reportAnswer: () => {},
    stop: () => {},
  };
  return { ...connection, set };
}

let raw: Uint8Array<ArrayBuffer>;
let locks: FakeLocks;
let tabs: OfflineBinding[];
/** The names of the tabs that sealed something, in order. */
let sealed: string[];
const keys = new Map<CryptoKey, string>();

const keyOf = (): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

async function openTab(id: string, over: Partial<StartOfflineOptions> = {}) {
  const connection = fakeConnection();
  const client = new QueryClient();
  const onAuth = vi.fn();
  const onRefresh = vi.fn();
  const offlineKey = await keyOf();
  keys.set(offlineKey, id);
  locks.current = id;
  const binding = await ended(
    startOffline({
      api: apiOf(id),
      client: () => client,
      connection,
      profile: A,
      offlineKey,
      locks,
      channel: new FakeChannel(NAME),
      onAuth,
      onRefresh,
      ...over,
    }),
  );
  tabs.push(binding);
  const submit = (change: Parameters<NonNullable<OfflineBinding['writes']>['submit']>[0]) =>
    (binding.writes as NonNullable<OfflineBinding['writes']>).submit(change);
  return { id, binding, connection, client, onAuth, onRefresh, submit };
}

const create = (recordId: string, values: Record<string, string | null> = { a: '1' }) =>
  ({ kind: 'create', typeId: TYPE_ID, recordId, values }) as const;
const update = (recordId: string, base: number, values: Record<string, string | null>) =>
  ({ kind: 'update', typeId: TYPE_ID, recordId, base, values }) as const;
const remove = (recordId: string, base: number) =>
  ({ kind: 'remove', typeId: TYPE_ID, recordId, base }) as const;

/** The queue as it is stored, read outside every tab. */
const storedItems = async (): Promise<QueueItem[]> =>
  ended(idbQueueStorage({ profile: 'ten:user-a', key: await keyOf() }).load());

/** Puts changes into the stored queue before any tab starts. */
async function seed(...changes: Parameters<OfflineBinding['queue']['enqueue']>[0][]) {
  const storage = idbQueueStorage({ profile: 'ten:user-a', key: await keyOf() });
  const queue = await ended(
    createOfflineQueue({ storage, profile: A, newId: () => crypto.randomUUID(), now: Date.now }),
  );
  for (const change of changes) await ended(queue.enqueue(change));
}

beforeEach(async () => {
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DEVICE_DB);
    request.onsuccess = resolve;
    request.onerror = reject;
  });
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    now: NOW,
  });
  raw = crypto.getRandomValues(new Uint8Array(32));
  locks = new FakeLocks();
  FakeChannel.open.clear();
  tabs = [];
  keys.clear();
  sealed = [];
  const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
  vi.spyOn(crypto.subtle, 'encrypt').mockImplementation((algorithm, key, data) => {
    const tab = keys.get(key);
    if (tab) sealed.push(tab);
    return encrypt(algorithm, key, data);
  });
  server = new FakeServer(() => Date.now());
  calls = [];
  asks = [];
  session = { ...A };
  onCall = (_call, answer) => answer();
  onMe = (answer) => answer();
});

afterEach(async () => {
  for (const tab of tabs) await ended(tab.stop());
  await quiet();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------------------------

describe('the channel of these tests', () => {
  it('delivers in the order of posting, also what was posted during a tick of the clock', async () => {
    const [from, to] = [new FakeChannel('order'), new FakeChannel('order')];
    const heard: unknown[] = [];
    to.addEventListener('message', (event) => heard.push(event.data));
    setTimeout(() => from.postMessage('first'), 1);
    await vi.advanceTimersByTimeAsync(1);
    from.postMessage('second');
    await vi.advanceTimersByTimeAsync(1);
    expect(heard).toEqual(['first', 'second']);
    from.close();
    to.close();
  });
});

describe('one writer and one sender per profile', () => {
  it('only the tab with the lock writes and sends; payloads carry commandId and the base', async () => {
    const a = await openTab('a');
    const b = await openTab('b');
    expect(locks.holds(NAME)).toBe(true);
    const made = await ended(b.submit(create('r1')));
    expect(made).toMatchObject({ kind: 'applied', row: { id: 'r1', version: 1 } });
    const changed = await ended(b.submit(update('r1', 1, { b: '2' })));
    expect(changed).toMatchObject({ kind: 'applied', row: { version: 2 } });
    expect(await ended(a.submit(update('r1', 2, { c: '3' })))).toMatchObject({ kind: 'applied' });
    expect(await ended(b.submit(remove('r1', 3)))).toEqual({ kind: 'applied', row: null });

    expect(new Set(sealed)).toEqual(new Set(['a']));
    expect(senders()).toEqual(['a']);
    expect(new Set(asks)).toEqual(new Set(['a']));
    const id = expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f-]{27}$/);
    expect(writes().map((call) => [call.kind, call.input])).toEqual([
      ['create', { typeId: TYPE_ID, id: 'r1', values: { a: '1' }, commandId: id }],
      [
        'update',
        { typeId: TYPE_ID, id: 'r1', expectedVersion: 1, values: { b: '2' }, commandId: id },
      ],
      [
        'update',
        { typeId: TYPE_ID, id: 'r1', expectedVersion: 2, values: { c: '3' }, commandId: id },
      ],
      ['remove', { typeId: TYPE_ID, id: 'r1', expectedVersion: 3, commandId: id }],
    ]);
    expect(new Set(writes().map((call) => call.input.commandId)).size).toBe(4);
    expect(await storedItems()).toEqual([]);
    expect(b.binding.queue.items()).toEqual([]);
  });

  it('keeps and sends every change the other tab makes while an item is marked, sent and settled', async () => {
    server.create(A.userId, { id: 'r1', values: { a: '0' } });
    const a = await openTab('a');
    const b = await openTab('b');
    const answers: Promise<unknown>[] = [];
    // One change from each tab at every state the first item goes through.
    const seen = new Set<string>();
    let n = 0;
    const stop = a.binding.queue.subscribe(() => {
      const first = a.binding.queue.items()[0];
      const state = first ? `${first.seq} ${first.state}` : 'none';
      if (seen.has(state) || seen.size >= 6) return;
      seen.add(state);
      n += 1;
      answers.push(b.submit(update('r1', 1, { [`b${n}`]: 'x' })));
      answers.push(b.submit(create(`from-b${n}`)));
      answers.push(a.submit(create(`from-a${n}`)));
    });
    answers.push(a.submit(update('r1', 1, { a: 'first' })));
    await until(() => seen.size >= 3, 'the first item was pending, sending and gone');
    stop();
    const all = await ended(Promise.all(answers));
    await until(() => a.binding.queue.items().length === 0, 'the queue is empty');
    expect(n).toBeGreaterThanOrEqual(3);
    expect(all.every((answer) => (answer as { kind: string }).kind === 'applied')).toBe(true);
    expect(server.get('r1')?.values.a).toBe('first');
    for (let i = 1; i <= n; i += 1) {
      expect(server.get('r1')?.values[`b${i}`], `b${i}`).toBe('x');
      expect(server.get(`from-a${i}`), `from-a${i}`).not.toBeNull();
      expect(server.get(`from-b${i}`), `from-b${i}`).not.toBeNull();
    }
    expect(senders()).toEqual(['a']);
    expect(new Set(sealed)).toEqual(new Set(['a']));
    expect([...server.applications.values()].every((times) => times === 1)).toBe(true);
  });

  it('hands over when the holder closes in the middle of a send; nothing is lost or doubled', async () => {
    const a = await openTab('a');
    const b = await openTab('b');
    const hang = gate();
    onCall = async (call, answer) => {
      const row = answer();
      // The server took A's create, but its answer never comes.
      if (call.tab === 'a') await hang.passed;
      return row;
    };
    const mine = a.submit(create('r1'));
    const theirs = b.submit(create('r2'));
    await until(() => a.binding.queue.items()[0]?.state === 'sending', 'r1 is being sent');
    await until(() => b.binding.queue.items().length === 2, 'both wait');
    const stopping = a.binding.stop();
    // Asked while nobody holds the lock.
    const later = b.submit(update('r2', 1, { b: '2' }));
    await ended(stopping);
    expect(await ended(mine)).toMatchObject({ kind: 'queued', item: { recordId: 'r1' } });
    await ended(theirs);
    await ended(later);
    await until(() => b.binding.queue.items().length === 0, 'b sent all of it');
    hang.open();
    await quiet();

    expect(locks.granted.map((g) => g.tab)).toEqual(['a', 'b']);
    const first = writes().filter((call) => call.input.id === 'r1');
    expect(first.map((call) => call.tab)).toEqual(['a', 'b']);
    expect(first[0]?.input.commandId).toBe(first[1]?.input.commandId);
    expect(server.get('r2')?.values).toEqual({ a: '1', b: '2' });
    expect([...server.applications.values()].every((times) => times === 1)).toBe(true);
    // B asked the server who is signed in before it sent anything.
    expect(asks).toEqual(['a', 'b']);
    // A wrote nothing after it stopped.
    expect(sealed.lastIndexOf('a')).toBeLessThan(sealed.indexOf('b'));
  });

  it('a stopped tab refuses changes, writes nothing more and frees the lock', async () => {
    const a = await openTab('a');
    const hang = gate();
    onCall = async (_call, answer) => {
      await hang.passed;
      return answer();
    };
    const pending = a.submit(create('r1'));
    await until(() => writes().length === 1, 'the send is under way');
    await ended(a.binding.stop());
    await quiet();
    expect(locks.holds(NAME)).toBe(false);
    expect(await ended(pending)).toMatchObject({ kind: 'queued' });
    expect(a.connection.state()).toBe('online');
    hang.open();
    await quiet();
    expect((await storedItems()).map((i) => [i.recordId, i.state])).toEqual([['r1', 'sending']]);
    expect(a.client.getQueryData(recordKey('ten', TYPE_ID, 'r1'))).toBeUndefined();
    await expect(a.submit(create('r2'))).rejects.toMatchObject({ code: 'OFFLINE' });
    expect(a.binding.writes?.active()).toBe(false);
  });

  it('a request is carried out once, however often it is asked', async () => {
    await openTab('a');
    const other = new FakeChannel(NAME);
    const heard: Record<string, unknown>[] = [];
    other.addEventListener('message', (event) => heard.push(event.data));
    await until(() => locks.holds(NAME), 'a holds the lock');
    const request = crypto.randomUUID();
    const ask = { ...A, kind: 'ask', request, op: { op: 'submit', change: create('r1') } };
    other.postMessage(ask);
    await until(() => heard.some((m) => m.kind === 'answer'), 'the first answer');
    other.postMessage(ask);
    await until(() => heard.filter((m) => m.kind === 'answer').length === 2, 'the same answer');
    expect(writes()).toHaveLength(1);
    expect(writes()[0]?.input.commandId).toBe(request);
    other.close();
  });

  it('asks again while nobody answers, and makes the change itself once it holds the lock', async () => {
    let free = () => {};
    // A tab that holds the lock and says nothing.
    void locks.request(NAME, {}, () => new Promise<void>((resolve) => (free = resolve)));
    const silent = new FakeChannel(NAME);
    const heard: { kind: string; request?: string }[] = [];
    silent.addEventListener('message', (event) => heard.push(event.data));
    const b = await openTab('b');
    const change = b.submit(create('r1'));
    const requests = () => heard.filter((m) => m.kind === 'ask').map((m) => m.request);
    await until(() => requests().length === 1, 'asked');
    await vi.advanceTimersByTimeAsync(REPLAY_TIMEOUT_MS + 6_000);
    await until(() => requests().length === 2, 'asked again');
    expect(new Set(requests()).size).toBe(1);
    expect(sealed).toEqual([]);
    free();
    expect(await ended(change)).toMatchObject({ kind: 'applied', row: { id: 'r1' } });
    expect(writes().map((call) => call.input.commandId)).toEqual([requests()[0]]);
    silent.close();
  });

  it('ignores malformed messages and those of another tenant or user', async () => {
    const a = await openTab('a');
    const b = await openTab('b');
    const intruder = new FakeChannel(NAME);
    const ask = { kind: 'ask', request: 'q', op: { op: 'submit', change: create('evil') } };
    const foreign = { ...server.create('x', { id: 'x1', values: { a: 'foreign' } }) };
    const landed = { kind: 'update', typeId: TYPE_ID, recordId: 'x1', row: foreign };
    b.client.setQueryData(recordKey('ten', TYPE_ID, 'x1'), 'as it was');
    for (const message of [
      null,
      'text',
      ask,
      { ...ask, ...B },
      { ...ask, tenantId: 'other', userId: A.userId },
      { ...ask, ...A, op: { op: 'submit', change: { kind: 'create', typeId: TYPE_ID } } },
      { ...ask, ...A, op: { op: 'settle', seq: 1 } },
      { ...ask, ...A, op: { op: 'submit', change: { ...update('x', 1, {}), base: 'one' } } },
      { ...B, kind: 'landed', landed },
      { ...A, kind: 'landed', landed: { ...landed, recordId: 'x2' } },
      { ...A, kind: 'wrote', types: 'all', gone: [] },
      { ...A, kind: 'wrote', types: [TYPE_ID], gone: ['1'] },
      { ...A, kind: 'answer', request: 'q', answer: { kind: 'applied', row: { id: 'x' } } },
      { ...A, kind: 'nonsense', request: 'q' },
    ]) {
      intruder.postMessage(message);
    }
    await quiet();
    expect(writes()).toEqual([]);
    expect(a.binding.queue.items()).toEqual([]);
    expect(b.client.getQueryData(recordKey('ten', TYPE_ID, 'x1'))).toBe('as it was');
    intruder.close();
  });

  it('without a lock manager the tab is alone: it writes and sends itself', async () => {
    const alone = fakeConnection();
    const binding = await ended(
      startOffline({
        api: apiOf('solo'),
        client: () => undefined,
        connection: alone,
        profile: A,
        offlineKey: await keyOf(),
        onAuth: () => {},
        onRefresh: () => {},
      }),
    );
    tabs.push(binding);
    const answer = await ended(
      (binding.writes as NonNullable<OfflineBinding['writes']>).submit(create('r1')),
    );
    expect(answer).toMatchObject({ kind: 'applied' });
    expect(server.live()).toHaveLength(1);
  });

  it('the queue handed out has its changes made by the writer; nobody else marks or settles', async () => {
    onCall = () => {
      throw apiError('FORBIDDEN', 403);
    };
    await seed(create('r1'), create('r2'));
    const a = await openTab('a');
    const b = await openTab('b');
    await until(() => a.binding.queue.counts().attention === 2, 'both were refused');
    await until(() => b.binding.queue.counts().attention === 2, 'b follows');
    const [one, two] = b.binding.queue.items() as [QueueItem, QueueItem];
    onCall = (_call, answer) => answer();
    await ended(b.binding.queue.discard(one.seq));
    expect(await ended(b.binding.queue.retry(two.seq))).toMatchObject({ recordId: 'r2' });
    await until(() => a.binding.queue.items().length === 0, 'the retried one was sent');
    expect(server.ids()).toEqual(['r2']);
    expect(new Set(sealed)).toEqual(new Set(['a']));
    await expect(a.binding.queue.markSending(1)).rejects.toBeInstanceOf(TypeError);
    await expect(a.binding.queue.settle(1, { kind: 'retry' })).rejects.toBeInstanceOf(TypeError);
  });
});

describe('who sends: only the profile the server confirmed', () => {
  it.each([
    ['another user', B],
    ['another tenant', { ...A, tenantId: 'other' }],
  ])('sends nothing while me.get answers %s, whatever the seeded me says', async (_name, who) => {
    await seed(create('r1'));
    session = { ...who };
    const client = new QueryClient();
    client.setQueryData(ME_KEY, { tenant: { id: A.tenantId }, user: { id: A.userId } });
    const a = await openTab('a', { client: () => client });
    await until(() => asks.length === 1, 'the server was asked');
    await quiet();
    expect(await ended(a.submit(create('r2')))).toMatchObject({ kind: 'queued' });
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    await quiet();
    expect(calls).toEqual([]);
    expect(await storedItems()).toHaveLength(2);
    expect(a.onAuth).not.toHaveBeenCalled();
    // The same user signed in to the same tenant again; the connection returns.
    session = { ...A };
    a.connection.set('offline');
    a.connection.set('online');
    await until(() => a.binding.queue.items().length === 0, 'the queue was sent');
    expect(server.ids()).toEqual(['r1', 'r2']);
  });

  it('puts no row into a client that is the next user’s and reads its me anew', async () => {
    await seed(create('r1'));
    const client = new QueryClient();
    const me = { tenant: { id: A.tenantId }, user: { id: A.userId } };
    client.setQueryData(ME_KEY, me);
    followOwner(client);
    let answered = () => {};
    const gate = new Promise<void>((resolve) => {
      answered = resolve;
    });
    onCall = async (_call, answer) => {
      await gate;
      return answer();
    };
    const a = await openTab('a', { client: () => client });
    await until(() => calls.length === 1, 'the change was sent');
    // Another client of the page learned it first: this one's `me` is gone until it is answered.
    leaveTo(client, { ...me, user: { id: B.userId } });
    const key = [...typeKey(A.tenantId, TYPE_ID), 'list', {}];
    client.setQueryData(key, { pages: [{ rows: [], nextCursor: null }], pageParams: [null] });
    const puts: unknown[] = [];
    client.getQueryCache().subscribe(({ type, query }) => {
      if (type === 'updated' && query.state.data) puts.push(JSON.stringify(query.state.data));
    });
    answered();
    await until(() => a.binding.queue.items().length === 0, 'the queue was sent');
    await quiet();
    expect(client.getQueryCache().getAll()).toHaveLength(1);
    expect(puts.filter((state) => String(state).includes('r1'))).toEqual([]);
  });

  it('asks again after every return of the connection and sends nothing before the answer', async () => {
    const a = await openTab('a');
    await until(() => asks.length === 1, 'asked at the start');
    a.connection.set('offline');
    expect(await ended(a.submit(create('r1')))).toMatchObject({
      kind: 'queued',
      item: { recordId: 'r1' },
    });
    const held = gate();
    onMe = async (answer) => {
      await held.passed;
      return answer();
    };
    a.connection.set('online');
    await until(() => asks.length === 2, 'asked again');
    await quiet();
    expect(calls).toEqual([]);
    // Gone and back meanwhile: the answer under way is of before, so it is asked once more.
    a.connection.set('offline');
    a.connection.set('online');
    held.open();
    await until(() => a.binding.queue.items().length === 0, 'sent');
    expect(asks).toHaveLength(3);
    expect(server.ids()).toEqual(['r1']);
  });

  it('stops when the runtime sees somebody else signed in, and keeps the queue', async () => {
    const a = await openTab('a');
    await ended(a.submit(create('r1')));
    a.client.setQueryData(ME_KEY, { tenant: { id: A.tenantId }, user: { id: B.userId } });
    session = { ...B };
    expect(await ended(a.submit(create('r2')))).toMatchObject({ kind: 'queued' });
    await quiet();
    expect(server.ids()).toEqual(['r1']);
    expect((await storedItems()).map((i) => [i.recordId, i.state, i.attempts])).toEqual([
      ['r2', 'pending', 0],
    ]);
    expect(a.onAuth).not.toHaveBeenCalled();
  });

  it('puts no row into the cache of somebody who signed in during the send', async () => {
    const a = await openTab('a');
    const b = await openTab('b');
    const held = gate();
    onCall = async (_call, answer) => {
      const row = answer();
      await held.passed;
      return row;
    };
    const answer = a.submit(create('r1'));
    await until(() => writes().length === 1, 'the send is under way');
    a.client.setQueryData(ME_KEY, { tenant: { id: A.tenantId }, user: { id: B.userId } });
    held.open();
    expect(await ended(answer)).toMatchObject({ kind: 'applied' });
    await quiet();
    expect(a.client.getQueryData(recordKey('ten', TYPE_ID, 'r1'))).toBeUndefined();
    expect(b.client.getQueryData(recordKey('ten', TYPE_ID, 'r1'))).toMatchObject({ id: 'r1' });
  });

  it('asks me.get again later after a server error', async () => {
    let failures = 1;
    onMe = (answer) => {
      if (failures-- > 0) throw apiError('INTERNAL_SERVER_ERROR', 500);
      return answer();
    };
    await seed(create('r1'));
    const a = await openTab('a');
    await until(() => asks.length === 1, 'asked');
    await quiet();
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(6_000);
    await until(() => a.binding.queue.items().length === 0, 'sent');
  });

  it('a me.get without an answer for 20 seconds counts as no connection; its return asks again', async () => {
    onMe = () => new Promise(() => {});
    await seed(create('r1'));
    const a = await openTab('a');
    await until(() => asks.length === 1, 'asked');
    await vi.advanceTimersByTimeAsync(REPLAY_TIMEOUT_MS + 100);
    await until(() => a.connection.state() === 'offline', 'the connection is offline');
    onMe = (answer) => answer();
    a.connection.set('online');
    await until(() => a.binding.queue.items().length === 0, 'sent');
    expect(server.ids()).toEqual(['r1']);
  });

  it('a me.get of before the connection returned that fails late does not end the connection', async () => {
    const lost = gate();
    onMe = async () => {
      await lost.passed;
      throw new TypeError('Failed to fetch');
    };
    await seed(create('r1'));
    const a = await openTab('a');
    await until(() => asks.length === 1, 'asked');
    a.connection.set('offline');
    a.connection.set('online');
    onMe = (answer) => answer();
    lost.open();
    await until(() => a.binding.queue.items().length === 0, 'asked again and sent');
    expect(a.connection.state()).toBe('online');
    expect(asks).toHaveLength(2);
  });

  it('auth: keeps the queue, calls onAuth and goes on once the user signed in again', async () => {
    const a = await openTab('a');
    onCall = () => {
      throw apiError('UNAUTHENTICATED', 401);
    };
    // The session ends after the confirmation at the start.
    await until(() => asks.length === 1, 'confirmed');
    await quiet();
    onMe = () => {
      throw apiError('UNAUTHENTICATED', 401);
    };
    expect(await ended(a.submit(create('r1')))).toMatchObject({ kind: 'queued' });
    expect(a.onAuth).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    await quiet();
    expect(writes()).toHaveLength(1);
    expect((await storedItems()).map((i) => [i.recordId, i.state])).toEqual([['r1', 'pending']]);
    // `me.get` that says so leads there as well.
    await ended(a.submit(create('r2')));
    expect(a.onAuth).toHaveBeenCalledTimes(2);
    // Signed in again, seen by a tab that starts.
    onCall = (_call, answer) => answer();
    onMe = (answer) => answer();
    await openTab('b');
    await until(() => a.binding.queue.items().length === 0, 'the kept queue was sent');
    expect(server.ids()).toEqual(['r1', 'r2']);
  });

  it('refresh: keeps the queue, calls onRefresh and sends nothing more from this page', async () => {
    const a = await openTab('a');
    onCall = () => {
      throw apiError('REFRESH_REQUIRED', 426);
    };
    expect(await ended(a.submit(create('r1')))).toMatchObject({ kind: 'queued' });
    expect(a.onRefresh).toHaveBeenCalledTimes(1);
    expect(a.onAuth).not.toHaveBeenCalled();
    a.connection.set('offline');
    a.connection.set('online');
    expect(await ended(a.submit(create('r2')))).toMatchObject({ kind: 'queued' });
    await quiet();
    expect(writes()).toHaveLength(1);
    expect(await storedItems()).toHaveLength(2);
  });
});

describe('what a send comes to', () => {
  it('T21C 13: a create whose answer is lost is sent again with its command id; one record, one audit entry', async () => {
    const a = await openTab('a');
    let lost = 1;
    onCall = (_call, answer) => {
      const row = answer();
      if (lost-- > 0) throw new TypeError('Failed to fetch');
      return row;
    };
    expect(await ended(a.submit(create('r1')))).toMatchObject({
      kind: 'queued',
      item: { recordId: 'r1' },
    });
    expect(a.connection.state()).toBe('offline');
    expect(a.binding.pending().get(TYPE_ID)?.created.has('r1')).toBe(true);
    a.connection.set('online');
    await until(() => a.binding.queue.items().length === 0, 'sent again');
    expect(writes()).toHaveLength(2);
    expect(writes()[0]?.input).toEqual(writes()[1]?.input);
    expect(server.live()).toHaveLength(1);
    expect(server.log).toHaveLength(1);
  });

  it('an applied row is in the runtime client of every tab before its item leaves the queue', async () => {
    server.create(A.userId, { id: 'r1', values: { a: '0' } });
    server.create(A.userId, { id: 'r2', values: { a: '0' } });
    const a = await openTab('a');
    const b = await openTab('b');
    const key = recordKey('ten', TYPE_ID, 'r1');
    const list = ['records', 'ten', TYPE_ID, 'list', {}];
    for (const { client } of [a, b]) {
      client.setQueryData(key, server.get('r1'));
      client.setQueryData(list, {
        pages: [{ rows: server.live(), nextCursor: null }],
        pageParams: [undefined],
      });
    }
    const gone: (string | undefined)[] = [];
    for (const { binding, client } of [a, b]) {
      binding.subscribe(() => {
        if (binding.pending().size > 0) return;
        const row = client.getQueryData<{ values: Record<string, string> }>(key);
        gone.push(row?.values.a);
      });
    }
    // Nobody waits for it: put into the queue, then sent by the replay alone.
    await ended(b.binding.queue.enqueue(update('r1', 1, { a: 'new' })));
    await until(() => gone.length === 2, 'both tabs saw it leave');
    expect(gone).toEqual(['new', 'new']);
    await until(() => b.client.getQueryState(list)?.isInvalidated === true, 'b re-reads the type');
    expect(a.client.getQueryState(list)?.isInvalidated).toBe(true);
    expect(isFresh(a.client, 'ten', TYPE_ID)).toBe(true);
    await ended(b.submit(remove('r2', 1)));
    for (const { client } of [a, b]) {
      const data = client.getQueryData<{ pages: { rows: { id: string }[] }[] }>(list);
      expect(data?.pages[0]?.rows.map((row) => row.id)).toEqual(['r1']);
      expect(client.getQueryData(recordKey('ten', TYPE_ID, 'r2'))).toBeNull();
    }
  });

  it('computed values of every type are read again in every tab once a waiting change landed', async () => {
    server.create(A.userId, { id: 'r1', values: { a: '0' } });
    const a = await openTab('a');
    const b = await openTab('b');
    const own = computedKey('ten', TYPE_ID, ['r1']);
    const other = computedKey('ten', 'another-type', ['x']);
    const plans = plansKey('ten', 1);
    for (const { client } of [a, b]) {
      for (const key of [own, other]) client.setQueryData(key, {});
      client.setQueryData(plans, { types: {} });
    }
    const old = (client: QueryClient, key: readonly unknown[]) =>
      client.getQueryState(key)?.isInvalidated;
    for (const tab of [a, b]) tab.connection.set('offline');
    await ended(b.submit(update('r1', 1, { a: 'new' })));
    // Nothing landed yet, so nothing on the server changed.
    for (const { client } of [a, b]) expect(old(client, own)).toBe(false);
    for (const tab of [a, b]) tab.connection.set('online');
    await until(() => old(b.client, own) === true, 'b reads the computed values again');
    for (const { client } of [a, b]) {
      expect([own, other, plans].map((key) => old(client, key))).toEqual([true, true, false]);
    }
  });

  it('the figures of an invoice are read again in every tab once a waiting change landed', async () => {
    server.create(A.userId, { id: 'r1', values: { a: '0' } });
    const a = await openTab('a');
    const b = await openTab('b');
    const figures = calculationKey('ten', 'inv');
    const elsewhere = calculationKey('other', 'inv');
    for (const { client } of [a, b]) {
      for (const key of [figures, elsewhere]) client.setQueryData(key, { total: 1 });
    }
    const old = (client: QueryClient, key: readonly unknown[]) =>
      client.getQueryState(key)?.isInvalidated;
    for (const tab of [a, b]) tab.connection.set('offline');
    await ended(b.submit(update('r1', 1, { a: 'new' })));
    // Nothing landed yet: the figures are still those of the server.
    for (const { client } of [a, b]) expect(old(client, figures)).toBe(false);
    for (const tab of [a, b]) tab.connection.set('online');
    await until(() => old(b.client, figures) === true, 'b reads the figures again');
    for (const { client } of [a, b]) {
      expect([figures, elsewhere].map((key) => old(client, key))).toEqual([true, false]);
    }
  });

  it('a field cleared offline is sent as `null`, so the store gives it no default', async () => {
    server.defaults = { b: 'default', c: 'default' };
    const a = await openTab('a');
    const b = await openTab('b');
    for (const tab of [a, b]) tab.connection.set('offline');
    await ended(a.submit(create('r1', { a: '1', b: null })));
    // The other tab's changes reach the queue through this one.
    await ended(b.submit(create('r2', { a: '1', b: '2', c: '3' })));
    await ended(b.submit(update('r2', 1, { c: null })));
    a.connection.set('online');
    await until(() => server.live().length === 2, 'both creates landed');
    expect(writes().map((call) => call.input.values)).toEqual([
      { a: '1', b: null },
      { a: '1', b: '2', c: null },
    ]);
    expect(server.get('r1')?.values).toEqual({ a: '1', c: 'default' });
    expect(server.get('r2')?.values).toEqual({ a: '1', b: '2' });
    await until(() => a.binding.queue.items().length === 0, 'the queue is empty');
  });

  it('a refused rule keeps its `ruleId`: for whoever waits in another tab, and in the queue', async () => {
    const issues = [{ path: '', code: 'rule_failed', ruleId: 'rule-1' }];
    onCall = () => {
      throw apiError('VALIDATION', 400, { issues });
    };
    const a = await openTab('a');
    const b = await openTab('b');
    const refused = await ended(b.submit(create('r1')).catch((error: unknown) => error));
    expect(toDataError(refused)).toMatchObject({ code: 'VALIDATION', issues });
    // One that was made offline stays, with what the server said.
    a.connection.set('offline');
    await ended(a.submit(create('r2')));
    a.connection.set('online');
    await until(() => a.binding.queue.items()[0]?.state === 'refused', 'r2 is refused');
    expect((await storedItems()).map((i) => i.problem?.issues)).toEqual([issues]);
  });

  it('another tab keeps an item the storage lost until the writer says so, or a new writer comes', async () => {
    // A writer the test plays: it holds the lock and speaks for itself.
    let free = () => {};
    void locks.request(
      NAME,
      {},
      () =>
        new Promise<void>((resolve) => {
          free = resolve;
        }),
    );
    const voice = new FakeChannel(NAME);
    server.create(A.userId, { id: 'r1', values: { a: 'new' } });
    await seed(update('r1', 1, { a: 'new' }), update('r2', 1, { a: 'x' }));
    const b = await openTab('b');
    const key = recordKey('ten', TYPE_ID, 'r1');
    const held = () => b.binding.queue.items().map((i) => i.recordId);
    expect(held()).toEqual(['r1', 'r2']);
    const storage = idbQueueStorage({ profile: 'ten:user-a', key: await keyOf() });
    await ended(storage.write([], [1, 2]));
    // The storage is ahead of the messages.
    await ended(b.binding.queue.reload());
    expect(held()).toEqual(['r1', 'r2']);
    let atLeaving: unknown;
    const stop = b.binding.subscribe(() => {
      atLeaving = b.client.getQueryData(key);
    });
    const landed = {
      kind: 'update',
      typeId: TYPE_ID,
      recordId: 'r1',
      row: server.get('r1'),
    };
    voice.postMessage({ ...A, kind: 'landed', landed });
    voice.postMessage({ ...A, kind: 'wrote', types: [TYPE_ID], gone: [1] });
    await until(() => held().length === 1, 'r1 is gone');
    expect(atLeaving).toEqual(server.get('r1'));
    stop();
    // The writer closed before it told of r2.
    voice.postMessage({ ...A, kind: 'holder' });
    await until(() => held().length === 0, 'r2 is gone');
    voice.close();
    free();
  });

  it('a tab that starts while the writer removes an item does not keep it', async () => {
    // A writer the test plays: it holds the lock and speaks for itself.
    let free = () => {};
    void locks.request(NAME, {}, () => new Promise<void>((resolve) => (free = resolve)));
    const voice = new FakeChannel(NAME);
    await seed(update('r1', 1, { a: 'x' }));
    // The last read of the start has the item and is still opening it when the item goes.
    const held = gate();
    let reads = 0;
    const decrypt = crypto.subtle.decrypt.bind(crypto.subtle);
    vi.spyOn(crypto.subtle, 'decrypt').mockImplementation(async (algorithm, key, data) => {
      if (keys.get(key) === 'b') {
        reads += 1;
        if (reads === 2) await held.passed;
      }
      return decrypt(algorithm, key, data);
    });
    const opening = openTab('b');
    await until(() => reads === 2, 'the last read of the start is under way');
    const storage = idbQueueStorage({ profile: 'ten:user-a', key: await keyOf() });
    await ended(storage.write([], [1]));
    voice.postMessage({ ...A, kind: 'wrote', types: [TYPE_ID], gone: [1] });
    await quiet();
    held.open();
    const b = await opening;
    await quiet();
    expect(b.binding.queue.items()).toEqual([]);
    expect(b.binding.pending().size).toBe(0);
    voice.close();
    free();
  });

  it('id_taken: applied when this user made the record, refused when somebody else did', async () => {
    const a = await openTab('a');
    server.create(A.userId, { id: 'mine', values: { a: 'old' } });
    server.create(B.userId, { id: 'theirs', values: { a: 'old' } });
    expect(await ended(a.submit(create('mine')))).toEqual({ kind: 'applied', row: null });
    const refused = await ended(a.submit(create('theirs')).catch((error: unknown) => error));
    expect(toDataError(refused)).toMatchObject({
      code: 'VALIDATION',
      issues: [{ path: 'id', code: 'id_taken' }],
    });
    expect(calls.filter((call) => call.kind === 'get').map((call) => call.input)).toEqual([
      { typeId: TYPE_ID, id: 'mine' },
      { typeId: TYPE_ID, id: 'theirs' },
    ]);
    expect(await storedItems()).toEqual([]);
  });

  it('a refused or clashing new change is taken back and rejects with the error of the server', async () => {
    server.create(B.userId, { id: 'r1', values: { a: '0' } });
    server.update(B.userId, 'r1', { expectedVersion: 1, values: { a: 'colleague' } });
    const a = await openTab('a');
    const b = await openTab('b');
    for (const tab of [a, b]) {
      const error = await ended(tab.submit(update('r1', 1, { a: 'mine' })).catch((e) => e));
      expect(error).toMatchObject({ code: 'CONFLICT', status: 409 });
      expect(toDataError(error)).toMatchObject({
        fields: ['a'],
        current: { id: 'r1', version: 2, values: { a: 'colleague' } },
      });
      expect(tab.binding.queue.items()).toEqual([]);
    }
    expect(await storedItems()).toEqual([]);
  });

  it('a conflict whose current is no record row is refused, not tried for ever', async () => {
    server.create(B.userId, { id: 'r1', values: { a: '0' } });
    const a = await openTab('a');
    onCall = () => {
      throw apiError('CONFLICT', 409, { current: { id: 7 }, reason: 'odd' });
    };
    await ended(a.binding.queue.enqueue(update('r1', 1, { a: 'x' })));
    await until(() => a.binding.queue.counts().attention === 1, 'it needs attention');
    expect(a.binding.queue.items()[0]).toMatchObject({
      state: 'refused',
      problem: { code: 'CONFLICT', reason: 'odd' },
    });
  });

  it('a change merged into an earlier item answers queued and the item needs attention', async () => {
    server.create(B.userId, { id: 'r1', values: { a: '0' } });
    server.update(B.userId, 'r1', { expectedVersion: 1, values: { a: 'colleague' } });
    const a = await openTab('a');
    await until(() => asks.length === 1, 'asked');
    a.connection.set('offline');
    await ended(a.submit(update('r1', 1, { a: 'mine' })));
    const held = gate();
    onMe = async (answer) => {
      await held.passed;
      return answer();
    };
    a.connection.set('online');
    const second = a.submit(update('r1', 1, { b: 'more' }));
    await until(() => a.binding.queue.items()[0]?.values?.b === 'more', 'merged');
    held.open();
    expect(await ended(second)).toMatchObject({
      kind: 'queued',
      item: { state: 'conflict', values: { a: 'mine', b: 'more' } },
    });
    expect(a.binding.queue.counts()).toEqual({ waiting: 0, attention: 1 });
  });

  it('a new item another change merged into is kept when it is refused: neither change is lost', async () => {
    server.create(B.userId, { id: 'r1', values: { a: '0' } });
    server.update(B.userId, 'r1', { expectedVersion: 1, values: { a: 'colleague' } });
    const held = gate();
    onMe = async (answer) => {
      await held.passed;
      return answer();
    };
    const a = await openTab('a');
    const b = await openTab('b');
    const first = a.submit(update('r1', 1, { a: 'mine' }));
    await until(() => a.binding.queue.items().length === 1, 'queued');
    const second = b.submit(update('r1', 1, { b: 'more' }));
    await until(() => a.binding.queue.items()[0]?.values?.b === 'more', 'merged');
    held.open();
    for (const answer of [first, second]) {
      expect(await ended(answer)).toMatchObject({ kind: 'queued', item: { state: 'conflict' } });
    }
    expect((await storedItems())[0]?.values).toEqual({ a: 'mine', b: 'more' });
  });

  it('a refused create takes a later change of its record along, and says so to whoever waits', async () => {
    const a = await openTab('a');
    const held = gate();
    onCall = async () => {
      await held.passed;
      throw apiError('FORBIDDEN', 403);
    };
    const first = a.submit(create('r1')).catch((error: unknown) => error);
    await until(() => writes().length === 1, 'the create is under way');
    const second = a.submit(update('r1', 1, { b: '2' })).catch((error: unknown) => error);
    await until(() => a.binding.queue.items().length === 2, 'the update waits behind it');
    held.open();
    expect(await ended(first)).toMatchObject({ code: 'FORBIDDEN' });
    expect(await ended(second)).toMatchObject({ code: 'FORBIDDEN' });
    expect(await storedItems()).toEqual([]);
  });

  it('a refused create stays when a later change of its record was already answered queued', async () => {
    const a = await openTab('a');
    const held = gate();
    onCall = async () => {
      await held.passed;
      throw apiError('FORBIDDEN', 403);
    };
    const first = a.submit(create('r1'));
    await until(() => writes().length === 1, 'the create is under way');
    const second = a.submit(update('r1', 1, { b: '2' }));
    await until(() => a.binding.queue.items().length === 2, 'the update waits behind it');
    // The connection goes for a moment: only the send under way is still waited for.
    a.connection.set('offline');
    expect(await ended(second)).toMatchObject({ kind: 'queued', item: { kind: 'update' } });
    a.connection.set('online');
    held.open();
    expect(await ended(first)).toMatchObject({ kind: 'queued', item: { state: 'refused' } });
    expect((await storedItems()).map((i) => [i.kind, i.state, i.values])).toEqual([
      ['create', 'refused', { a: '1' }],
      ['update', 'held', { b: '2' }],
    ]);
  });

  it('a refused create stays when two changes wait behind it as one command', async () => {
    const a = await openTab('a');
    const held = gate();
    onCall = async () => {
      await held.passed;
      throw apiError('FORBIDDEN', 403);
    };
    const answers = [a.submit(create('r1'))];
    await until(() => writes().length === 1, 'the create is under way');
    answers.push(a.submit(update('r1', 1, { b: '2' })));
    await until(() => a.binding.queue.items().length === 2, 'the update waits behind it');
    answers.push(a.submit(update('r1', 1, { c: '3' })));
    await until(() => a.binding.queue.items()[1]?.values?.c === '3', 'merged');
    held.open();
    const states = (await ended(Promise.all(answers))).map(
      (answer) => answer.kind === 'queued' && answer.item?.state,
    );
    expect(states).toEqual(['refused', 'held', 'held']);
    expect((await storedItems()).map((i) => i.values)).toEqual([{ a: '1' }, { b: '2', c: '3' }]);
  });

  it('answers queued when no answer came for 20 seconds, and the send is repeated', async () => {
    const a = await openTab('a');
    await until(() => asks.length === 1, 'asked');
    let aborted = 0;
    onCall = (_call, _answer, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          aborted += 1;
          reject(signal.reason);
        });
      });
    let answer: unknown;
    void a.submit(create('r1')).then((value) => {
      answer = value;
    });
    await until(() => writes().length === 1, 'the send is under way');
    await vi.advanceTimersByTimeAsync(REPLAY_TIMEOUT_MS - 1_000);
    await quiet();
    expect(answer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1_000);
    await until(() => answer !== undefined, 'the submit answered');
    expect(answer).toMatchObject({ kind: 'queued', item: { recordId: 'r1' } });
    await until(() => aborted === 1, 'the send was aborted');
    expect(a.binding.pending().get(TYPE_ID)?.created.has('r1')).toBe(true);
    onCall = (_call, reply) => reply();
    a.connection.set('offline');
    a.connection.set('online');
    await until(() => a.binding.queue.items().length === 0, 'sent');
    expect(writes()[0]?.input.commandId).toBe(writes()[1]?.input.commandId);
  });

  it('offline: answers queued at once, null for a remove that cancels a create', async () => {
    const a = await openTab('a');
    const b = await openTab('b');
    a.connection.set('offline');
    const queued = await ended(b.submit(create('r1')));
    expect(queued).toMatchObject({ kind: 'queued', item: { recordId: 'r1', state: 'pending' } });
    // The change is on screen in the tab that made it, before the answer.
    const view = b.binding.pending();
    expect(view.get(TYPE_ID)?.created.has('r1')).toBe(true);
    expect(b.binding.pending()).toBe(view);
    expect(await ended(b.submit(remove('r1', 1)))).toEqual({ kind: 'queued', item: null });
    expect(b.binding.pending().size).toBe(0);
    expect(calls).toEqual([]);
  });

  it('a full queue and a removed record reject with the errors of the queue, in every tab', async () => {
    const a = await openTab('a');
    const b = await openTab('b');
    a.connection.set('offline');
    await ended(b.submit(remove('r1', 1)));
    for (const tab of [a, b]) {
      const gone = await ended(tab.submit(update('r1', 1, { a: 'x' })).catch((e) => e));
      expect(gone).toBeInstanceOf(QueueRecordGoneError);
    }
    const storage = idbQueueStorage({ profile: 'ten:user-a', key: await keyOf() });
    const [one] = await ended(storage.load());
    const many = Array.from({ length: QUEUE_MAX_ITEMS }, (_, i) => ({
      ...(one as QueueItem),
      seq: i + 1,
      recordId: `x${i}`,
    }));
    await ended(storage.write(many, []));
    for (const tab of [a, b]) {
      const full = await ended(tab.submit(create('r9')).catch((error: unknown) => error));
      expect(full).toBeInstanceOf(QueueFullError);
      expect((full as QueueFullError).count).toBe(QUEUE_MAX_ITEMS);
    }
  });
});

describe('what the runtime reads of the binding', () => {
  const me = {
    user: { id: A.userId },
    tenant: { id: A.tenantId },
    permissionsVersion: 3,
    configVersion: 5,
  };
  const enrol = (key: string, hours: number) =>
    ended(
      enrollDevice(
        {
          offline: {
            enroll: async () => ({
              deviceId: 'dev',
              until: new Date(Date.now() + hours * 3_600_000).toISOString(),
              maxDays: 3,
            }),
          },
        } as unknown as Parameters<typeof enrollDevice>[0],
        'test',
        me,
        key,
      ),
    );

  it('without a grant nothing is written through it and nothing stored is shown', async () => {
    const a = await openTab('a');
    expect(a.binding.writes?.active()).toBe(false);
    expect(a.binding.source.open()).toBe(false);
    expect(await ended(a.binding.source.stored(['x']))).toBeUndefined();
  });

  it('opens the source for the window of the grant and tells when time ends it', async () => {
    const { raw: deviceKey } = rawKey();
    const grant = await enrol(deviceKey, 2);
    const type = { id: TYPE_ID, key: 'deal', labelFieldId: 'a', fields: [] } as never;
    const a = await openTab('a', { offlineKey: grant.key, recordTypes: () => [type] });
    const { source, writes: via } = a.binding;
    expect([via?.active(), source.open()]).toEqual([true, true]);
    expect([source.type(TYPE_ID), source.labelFieldId(TYPE_ID)]).toEqual([type, 'a']);
    expect([source.type('no'), source.labelFieldId('no')]).toEqual([null, null]);
    expect(source.scope()).toMatchObject({ user: { id: A.userId } });
    expect(await source.workingSet(TYPE_ID)).toBeNull();

    const store = await ended(openDeviceStore('ten:user-a', await importDeviceKey(deviceKey)));
    await ended(store.setProfile({ storeId: 's', branding: null }));
    const versions = { permissionsVersion: 3, configVersion: 5, items: [], digest: null };
    await ended(store.put(['now'], 'record', TYPE_ID, 'kept', versions));
    await ended(
      store.put(['old'], 'record', TYPE_ID, 'old', { ...versions, permissionsVersion: 2 }),
    );
    await ended(store.put(['config'], 'record', TYPE_ID, 'old', { ...versions, configVersion: 4 }));
    expect(await ended(source.stored(['now']))).toBe('kept');
    expect(await ended(source.stored(['old']))).toBeUndefined();
    expect(await ended(source.stored(['config']))).toBeUndefined();

    const told = vi.fn();
    a.binding.subscribe(told);
    await vi.advanceTimersByTimeAsync(2 * 3_600_000 + 1_000);
    await until(() => told.mock.calls.length === 1, 'the end of the window was told');
    expect(source.open()).toBe(false);
    expect(await ended(source.stored(['now']))).toBeUndefined();
    // The grant itself stays: what the user changes still goes into the queue.
    expect(via?.active()).toBe(true);
    await ended(forgetGrant('ten:user-a'));
    a.connection.set('weak');
    await until(() => via?.active() === false, 'the forgotten grant was seen');
    await ended(wipeAllDeviceCopies());
  });

  it('is loaded on demand', async () => {
    expect(await loadStartOffline()).toBe(startOffline);
  });
});
