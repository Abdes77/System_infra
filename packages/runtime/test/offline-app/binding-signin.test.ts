// A sign-in that is too old or too weak (TUI01S14b): `records.*` answers `SIGNIN_REQUIRED`. The
// change stays in its place, the app is asked once, nothing is wiped, and the sending goes on with
// a better sign-in of the same person. One tab on fake-indexeddb, a fake server.
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME_KEY } from '../../src/data/keys.ts';
import { beginRest, endRest } from '../../src/data/live/resting.ts';
import {
  type Connection,
  type ConnectionState,
  DEVICE_DB,
  idbQueueStorage,
} from '../../src/index.ts';
import {
  type OfflineApi,
  type OfflineBinding,
  SESSION_FRESH_MS,
  startOffline,
} from '../../src/offline-app/binding.ts';
import '../device/fake-idb.ts';
import { FakeChannel, FakeLocks, idle, watchCrypto } from '../tabs-fakes.ts';

watchCrypto();

const A = { tenantId: 'ten', userId: 'user-a' };
const TYPE = 'deal';

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
const realTimeout = globalThis.setTimeout;

async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 2_000; i += 1) {
    if (check()) return;
    if (i < 500) await turn();
    else await new Promise<void>((resolve) => realTimeout(resolve, 2));
  }
  throw new Error(`never: ${what}`);
}

/** Everything that goes on without the clock has happened. */
const quiet = idle;

/** Who the cookie of the browser stands for, and when that person signed in. */
let session: { userId: string; since: number };
/** What `records.*` is refused with while it is set; `me.get` only for a missing second factor. */
let wants: 'fresh' | 'second-factor' | null;
/** `me.get` is refused too, as the server does for a session without its second factor. */
let meRefused: boolean;
/** Called when the server took a change; and what its answer to a change waits for. */
let onTaken: (() => void) | null;
let answersAfter: Promise<void> | null;
/** The `records.create` calls that reached the server, and those it took. */
let tried: string[];
let taken: { id: string; commandId: string }[];
let meAsked: number;
let state: ConnectionState;
let states: Set<(state: ConnectionState) => void>;
let key: CryptoKey;
let binding: OfflineBinding;
const onAuth = vi.fn();
const onRefresh = vi.fn();
const onRefused = vi.fn();
const onSignin = vi.fn();

const refusal = (reason: string) =>
  Object.assign(new Error('sign in'), {
    code: 'SIGNIN_REQUIRED',
    status: 403,
    defined: true,
    data: { reason },
  });

function api(): OfflineApi {
  const create = async (input: { id: string; commandId: string }) => {
    tried.push(input.id);
    await answersAfter;
    if (wants) throw refusal(wants);
    taken.push({ id: input.id, commandId: input.commandId });
    onTaken?.();
    return { id: input.id, typeId: TYPE, version: 1, values: {}, createdBy: session.userId };
  };
  return {
    records: { create, update: create, remove: create, get: create },
    me: {
      get: async () => {
        meAsked += 1;
        if (meRefused) throw refusal('second-factor');
        return {
          tenant: { id: A.tenantId },
          user: { id: session.userId },
          support: null,
          signIn: { authenticatedAt: new Date(session.since).toISOString() },
        };
      },
    },
  } as unknown as OfflineApi;
}

function set(next: ConnectionState): void {
  state = next;
  for (const listener of [...states]) listener(next);
}

const connection = (): Connection => ({
  state: () => state,
  subscribe(listener) {
    states.add(listener);
    return () => void states.delete(listener);
  },
  reportFailure: () => undefined,
  reportAnswer: () => undefined,
  stop: () => undefined,
});

async function start(): Promise<OfflineBinding> {
  const client = new QueryClient();
  client.setQueryData(ME_KEY, { tenant: { id: A.tenantId }, user: { id: A.userId } });
  return startOffline({
    api: api(),
    client: () => client,
    connection: connection(),
    profile: A,
    offlineKey: key,
    onAuth,
    onRefresh,
    onRefused,
    onSignin,
  });
}

const stored = () => idbQueueStorage({ profile: 'ten:user-a', key }).load();
const states_ = async () => (await stored()).map((item) => [item.recordId, item.state]);
const change = (recordId: string) => ({
  kind: 'create' as const,
  typeId: TYPE,
  recordId,
  values: { a: '1' },
});

/** Three changes made without a connection, on a binding the server confirmed before. */
async function threeWaiting(): Promise<string[]> {
  binding = await start();
  await until(() => meAsked > 0, 'the session was confirmed');
  await quiet();
  vi.setSystemTime(Date.now() + SESSION_FRESH_MS);
  set('offline');
  for (const id of ['r1', 'r2', 'r3']) await binding.writes?.submit(change(id));
  return (await stored()).map((item) => item.commandId);
}

/** The connection comes back and the first change is refused. */
async function refused(reason: 'fresh' | 'second-factor'): Promise<string[]> {
  const ids = await threeWaiting();
  wants = reason;
  set('online');
  await until(() => tried.length > 0, 'the first change was tried');
  await quiet();
  return ids;
}

/** A better sign-in is there and the app has read its `me`, as offline.ts tells the binding. */
function signsIn(): void {
  wants = null;
  meRefused = false;
  session = { ...session, since: session.since + 60_000 };
  binding.sawRights(1);
}

/** Everything that can go on by itself: the clock, the connection, the app reading `me`. */
async function disturb(): Promise<void> {
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  set('offline');
  set('online');
  binding.sawRights(1);
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  await quiet();
}

async function allSent(commandIds: string[]): Promise<void> {
  await until(() => binding.queue.items().length === 0, 'the queue was sent');
  expect(taken).toEqual(['r1', 'r2', 'r3'].map((id, i) => ({ id, commandId: commandIds[i] })));
}

const WAITING = [
  ['r1', 'pending'],
  ['r2', 'pending'],
  ['r3', 'pending'],
];

beforeEach(async () => {
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DEVICE_DB);
    request.onsuccess = resolve;
    request.onerror = reject;
  });
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    now: Date.UTC(2026, 11, 22, 9, 0, 0),
  });
  key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
  session = { userId: A.userId, since: Date.now() - 60 * 60_000 };
  wants = null;
  meRefused = false;
  onTaken = null;
  answersAfter = null;
  tried = [];
  taken = [];
  meAsked = 0;
  state = 'online';
  states = new Set();
  for (const mock of [onAuth, onRefresh, onRefused, onSignin]) mock.mockReset();
});

afterEach(async () => {
  await endRest(async () => true);
  await binding.stop();
  await quiet();
  vi.useRealTimers();
});

describe('a queued change refused for the sign-in', () => {
  it.each(['fresh', 'second-factor'] as const)(
    '%s: asked once, the order kept, all three sent once after the sign-in',
    async (reason) => {
      const ids = await refused(reason);
      meRefused = reason === 'second-factor';
      expect(onSignin.mock.calls).toEqual([[reason]]);
      expect(await states_()).toEqual(WAITING);
      expect((await stored())[0]).toMatchObject({
        commandId: ids[0],
        attempts: 0,
        problem: { code: 'SIGNIN_REQUIRED', reason, message: 'offlineQueue:reasons.signIn' },
      });
      await disturb();
      // The same sign-in is not tried again, and the person is not asked again.
      expect(tried).toEqual(['r1']);
      expect(onSignin).toHaveBeenCalledTimes(1);
      // No session ended: nothing on the device is wiped or given up.
      expect(onAuth).not.toHaveBeenCalled();
      expect(onRefused).not.toHaveBeenCalled();
      expect(await states_()).toEqual(WAITING);
      signsIn();
      await allSent(ids);
      expect(tried).toEqual(['r1', 'r1', 'r2', 'r3']);
      expect(onSignin).toHaveBeenCalledTimes(1);
    },
  );

  it('second-factor: goes on when `me` is answered again, the sign-in keeping its time', async () => {
    const ids = await refused('second-factor');
    meRefused = true;
    await disturb();
    wants = null;
    meRefused = false;
    binding.sawRights(1);
    await allSent(ids);
  });

  it('a change made while it waits is queued at once, behind the others', async () => {
    await refused('fresh');
    expect(await binding.writes?.submit(change('r4'))).toMatchObject({ kind: 'queued' });
    await quiet();
    expect(tried).toEqual(['r1']);
    expect(await states_()).toEqual([...WAITING, ['r4', 'pending']]);
    expect(onSignin).toHaveBeenCalledTimes(1);
  });

  it('the window closed: everything stays, until "send again" or the next sign-in', async () => {
    const ids = await refused('fresh');
    await disturb();
    expect(await states_()).toEqual(WAITING);
    // "Send again" tries the sign-in there is now once more, and asks once more.
    await binding.queue.retry(1);
    await until(() => tried.length === 2, 'tried again');
    await quiet();
    expect(onSignin).toHaveBeenCalledTimes(2);
    expect(await states_()).toEqual(WAITING);
    signsIn();
    await allSent(ids);
  });

  it('another person signs in: nothing is sent, and the queue stays for its owner', async () => {
    const ids = await refused('fresh');
    session = { ...session, userId: 'user-b' };
    signsIn();
    await disturb();
    expect(tried).toEqual(['r1']);
    expect(await states_()).toEqual(WAITING);
    session = { userId: A.userId, since: session.since + 60_000 };
    binding.sawRights(1);
    await allSent(ids);
  });

  it('a second refusal after a fresh sign-in: held again, and not tried a third time', async () => {
    await refused('fresh');
    signsIn();
    wants = 'fresh';
    await until(() => tried.length === 2, 'tried with the new sign-in');
    await quiet();
    await disturb();
    expect(tried).toEqual(['r1', 'r1']);
    expect(await states_()).toEqual(WAITING);
    // A new run: the app is told, and its window does not open again by itself (sign-in-again).
    expect(onSignin).toHaveBeenCalledTimes(2);
  });

  it('a restart of the app in between keeps the order and sends after the sign-in', async () => {
    const ids = await refused('fresh');
    await binding.stop();
    tried = [];
    binding = await start();
    await until(() => tried.length === 1, 'the start tries once');
    await quiet();
    await disturb();
    expect(tried).toEqual(['r1']);
    expect(await states_()).toEqual(WAITING);
    expect(onSignin).toHaveBeenCalledTimes(2);
    signsIn();
    await allSent(ids);
  });

  it('a start on a session without its second factor leads there once and wipes nothing', async () => {
    const ids = await threeWaiting();
    await binding.stop();
    meRefused = true;
    set('online');
    binding = await start();
    await until(() => onSignin.mock.calls.length === 1, 'asked');
    await quiet();
    const asked = meAsked;
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    await quiet();
    // No timer asks or sends.
    expect([meAsked, tried]).toEqual([asked, []]);
    await disturb();
    expect(onSignin.mock.calls).toEqual([['second-factor']]);
    expect(onRefused).not.toHaveBeenCalled();
    expect(await states_()).toEqual(WAITING);
    signsIn();
    await allSent(ids);
  });

  it('while a tab rests between two factors the queue sends nothing and asks nothing', async () => {
    const ids = await refused('fresh');
    beginRest();
    const asked = meAsked;
    wants = null;
    await disturb();
    expect([meAsked, tried]).toEqual([asked, ['r1']]);
    session = { ...session, since: session.since + 60_000 };
    await endRest(async () => true);
    await allSent(ids);
  });

  // The server refuses every call of a session without its second factor, `me.get` too: here the
  // question before the second send is the first to hear it (review).
  it('the session loses its second factor in the middle of a run: the rest waits, asked once', async () => {
    const ids = await threeWaiting();
    onTaken = () => {
      onTaken = null;
      vi.setSystemTime(Date.now() + SESSION_FRESH_MS);
      wants = 'second-factor';
      meRefused = true;
    };
    set('online');
    await until(() => onSignin.mock.calls.length > 0, 'asked');
    await quiet();
    await disturb();
    expect(tried).toEqual(['r1']);
    expect(onSignin.mock.calls).toEqual([['second-factor']]);
    expect([onAuth.mock.calls, onRefused.mock.calls]).toEqual([[], []]);
    expect(await stored()).toMatchObject([
      { recordId: 'r2', commandId: ids[1], state: 'pending', attempts: 0 },
      { recordId: 'r3', commandId: ids[2], state: 'pending', problem: null },
    ]);
    expect((await stored())[0]?.problem).toMatchObject({
      code: 'SIGNIN_REQUIRED',
      reason: 'second-factor',
    });
    signsIn();
    await allSent(ids);
    expect(tried).toEqual(['r1', 'r2', 'r3']);
  });

  it('a refusal that comes while the tab rests asks nobody; the change is sent after the rest', async () => {
    const ids = await threeWaiting();
    wants = 'fresh';
    let answer = () => {};
    answersAfter = new Promise<void>((resolve) => {
      answer = resolve;
    });
    set('online');
    await until(() => tried.length > 0, 'the first change was tried');
    // Another tab begins a sign-in before the answer is there: it is of the sign-in before.
    beginRest();
    answersAfter = null;
    answer();
    await quiet();
    const asked = meAsked;
    await disturb();
    expect(onSignin).not.toHaveBeenCalled();
    expect([meAsked, tried]).toEqual([asked, ['r1']]);
    expect(await states_()).toEqual(WAITING);
    wants = null;
    session = { ...session, since: session.since + 60_000 };
    await endRest(async () => true);
    await allSent(ids);
    expect(onSignin).not.toHaveBeenCalled();
  });

  // The window opens in the tab that sends. The person may sign in again in another one, and only
  // that tab's page reads `me` then (review).
  it('a sign-in heard in a tab that does not send: the sender is told, and all are sent once', async () => {
    const locks = new FakeLocks();
    const asked = { a: vi.fn(), b: vi.fn() };
    const open = async (id: 'a' | 'b') => {
      const client = new QueryClient();
      client.setQueryData(ME_KEY, { tenant: { id: A.tenantId }, user: { id: A.userId } });
      locks.current = id;
      return startOffline({
        api: api(),
        client: () => client,
        connection: connection(),
        profile: A,
        offlineKey: key,
        locks,
        channel: new FakeChannel('erp.offline.ten:user-a'),
        onAuth,
        onRefresh,
        onRefused,
        onSignin: asked[id],
      });
    };
    /** The messages between the tabs arrive, and what they lead to is done. */
    const told = async () => {
      for (let i = 0; i < 20; i += 1) {
        await vi.advanceTimersByTimeAsync(5);
        await quiet();
      }
    };
    binding = await open('a');
    await told();
    const other = await open('b');
    try {
      await told();
      vi.setSystemTime(Date.now() + SESSION_FRESH_MS);
      set('offline');
      for (const id of ['r1', 'r2', 'r3']) {
        const submitted = other.writes?.submit(change(id));
        await told();
        expect(await submitted).toMatchObject({ kind: 'queued' });
      }
      const ids = (await stored()).map((item) => item.commandId);
      wants = 'fresh';
      set('online');
      await told();
      // The tab that sends asks, once; the other one reads why the change waits.
      expect([asked.a.mock.calls, asked.b.mock.calls]).toEqual([[['fresh']], []]);
      expect(other.queue.items()[0]).toMatchObject({ problem: { code: 'SIGNIN_REQUIRED' } });
      // Its page reads `me` with the sign-in that was refused: nothing is tried.
      other.sawRights(1);
      await told();
      expect(tried).toEqual(['r1']);
      // The person signs in there, and that page alone reads `me` anew.
      wants = null;
      session = { ...session, since: session.since + 60_000 };
      other.sawRights(1);
      await told();
      await allSent(ids);
      expect(tried).toEqual(['r1', 'r1', 'r2', 'r3']);
      expect([asked.a.mock.calls.length, asked.b.mock.calls.length]).toEqual([1, 0]);
      // Nothing waits any more: the page's next reading tells nobody.
      const before = meAsked;
      other.sawRights(1);
      await told();
      expect(meAsked).toBe(before);
    } finally {
      await other.stop();
    }
  });
});
