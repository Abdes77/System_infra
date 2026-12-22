// Who sends when the session changes under a running binding (T21CS09e, docs/design/part-21.md
// 2.17): the tabs of a browser share one session, so a sign-in in another tab changes it while the
// connection stays up and this page's own `me` still names its user. Nothing of the queue may go out
// under that session, and nothing of it may be lost. One tab on fake-indexeddb, a fake server.
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME_KEY } from '../../src/data/keys.ts';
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

const A = { tenantId: 'ten', userId: 'user-a' };
const TYPE = 'deal';

interface Session {
  tenantId: string;
  userId: string;
  support?: object | null;
}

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

async function quiet(): Promise<void> {
  for (let i = 0; i < 80; i += 1) await turn();
  await new Promise<void>((resolve) => realTimeout(resolve, 10));
  for (let i = 0; i < 80; i += 1) await turn();
}

/** Who the cookie of the browser stands for. */
let session: Session;
/** The `records.*` calls, each with the user it went out under. */
let calls: { kind: string; id: string; under: string }[];
let onMe: (answer: () => unknown) => unknown;
let onRecord: () => unknown;
let state: ConnectionState;
let states: Set<(state: ConnectionState) => void>;
let key: CryptoKey;
let binding: OfflineBinding;
const onAuth = vi.fn();
const onRefresh = vi.fn();

function api(): OfflineApi {
  const record = (kind: string) => async (input: { id: string }) => {
    calls.push({ kind, id: input.id, under: session.userId });
    await onRecord();
    return { id: input.id, typeId: TYPE, version: 2, values: {}, createdBy: session.userId };
  };
  return {
    records: {
      create: record('create'),
      update: record('update'),
      remove: record('remove'),
      get: record('get'),
    },
    me: {
      get: async () =>
        onMe(() => ({
          tenant: { id: session.tenantId },
          user: { id: session.userId },
          support: session.support ?? null,
        })),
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

/** The binding of A, confirmed by the server, then left alone for a while. */
async function open(): Promise<void> {
  const client = new QueryClient();
  client.setQueryData(ME_KEY, { tenant: { id: A.tenantId }, user: { id: A.userId } });
  let asked = 0;
  onMe = (answer) => {
    asked += 1;
    return answer();
  };
  binding = await startOffline({
    api: api(),
    client: () => client,
    connection: connection(),
    profile: A,
    offlineKey: key,
    onAuth,
    onRefresh,
  });
  await until(() => asked > 0, 'the session was confirmed');
  await quiet();
  vi.setSystemTime(Date.now() + SESSION_FRESH_MS);
}

const create = (recordId: string) =>
  binding.writes?.submit({ kind: 'create', typeId: TYPE, recordId, values: { a: '1' } });
const stored = async () => {
  const items = await idbQueueStorage({ profile: 'ten:user-a', key }).load();
  return items.map((item) => [item.recordId, item.state]);
};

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
  session = { ...A };
  calls = [];
  onRecord = () => undefined;
  state = 'online';
  states = new Set();
  onAuth.mockReset();
  onRefresh.mockReset();
});

afterEach(async () => {
  await binding.stop();
  await quiet();
  vi.useRealTimers();
});

describe('a sign-in in another tab while the connection stays up', () => {
  it.each<[string, Session]>([
    ['another user', { ...A, userId: 'user-b' }],
    ['another tenant', { ...A, tenantId: 'other' }],
    ['a support session of the same user', { ...A, support: { staffId: 's' } }],
  ])('sends nothing under %s and keeps the queue for its user', async (_name, other) => {
    await open();
    session = other;
    expect(await create('r1')).toMatchObject({ kind: 'queued' });
    expect(await create('r2')).toMatchObject({ kind: 'queued' });
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    await quiet();
    expect(calls).toEqual([]);
    expect(await stored()).toEqual([
      ['r1', 'pending'],
      ['r2', 'pending'],
    ]);
    // It is no end of this page's session: whoever signed in is not sent to the sign-in page.
    expect(onAuth).not.toHaveBeenCalled();
    // Its own user is back.
    session = { ...A };
    set('offline');
    set('online');
    await until(() => binding.queue.items().length === 0, 'the queue was sent');
    expect(calls.map((call) => [call.id, call.under])).toEqual([
      ['r1', A.userId],
      ['r2', A.userId],
    ]);
  });

  it('sends nothing more of a queue the sign-in overtakes halfway', async () => {
    await open();
    set('offline');
    await create('r1');
    await create('r2');
    onRecord = () => {
      // While `r1` is on its way; it takes longer than a confirmation lasts.
      session = { ...A, userId: 'user-b' };
      vi.setSystemTime(Date.now() + SESSION_FRESH_MS);
    };
    set('online');
    await until(() => binding.queue.items().length === 1, 'the first was sent');
    await quiet();
    expect(calls).toEqual([{ kind: 'create', id: 'r1', under: A.userId }]);
    expect(await stored()).toEqual([['r2', 'pending']]);
  });
});

describe('the question before a send', () => {
  it('that ends with nothing sends nothing, also when it answers after the binding stopped', async () => {
    await open();
    let late: (value: unknown) => void = () => undefined;
    onMe = (answer) => new Promise((resolve) => (late = () => resolve(answer())));
    const submitted = create('r1');
    await until(() => binding.queue.items()[0]?.state === 'sending', 'the send began');
    await quiet();
    expect(calls).toEqual([]);
    const ended = binding.stop();
    late(undefined);
    await ended;
    await quiet();
    expect(await submitted).toMatchObject({ kind: 'queued' });
    expect(calls).toEqual([]);
  });

  it('says that the session ended or the build is too old, as a send would', async () => {
    await open();
    onMe = () => {
      throw Object.assign(new Error('x'), { code: 'UNAUTHENTICATED', status: 401 });
    };
    expect(await create('r1')).toMatchObject({ kind: 'queued' });
    expect(onAuth).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([]);
    expect(await stored()).toEqual([['r1', 'pending']]);
  });

  it('that is refused for another reason says nothing against the change; it is asked again', async () => {
    await open();
    onMe = () => {
      throw Object.assign(new Error('x'), { code: 'FORBIDDEN', status: 403 });
    };
    expect(await create('r1')).toMatchObject({ kind: 'queued' });
    expect(await stored()).toEqual([['r1', 'pending']]);
    expect(onAuth).not.toHaveBeenCalled();
    onMe = (answer) => answer();
    await vi.advanceTimersByTimeAsync(10_000);
    await until(() => binding.queue.items().length === 0, 'asked again and sent');
    expect(calls).toEqual([{ kind: 'create', id: 'r1', under: A.userId }]);
  });
});
