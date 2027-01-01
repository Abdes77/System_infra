// Who sends when the session changes under a running binding (T21CS09e, docs/design/part-21.md
// 2.17): the tabs of a browser share one session, so a sign-in in another tab changes it while the
// connection stays up and this page's own `me` still names its user. Nothing of the queue may go out
// under that session, and nothing of it may be lost. One tab on fake-indexeddb, a fake server.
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
import { idle, watchCrypto } from '../tabs-fakes.ts';

watchCrypto();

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

/** Everything that goes on without the clock has happened. */
const quiet = idle;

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
const onRefused = vi.fn();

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
    onRefused,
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
  onRefused.mockReset();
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

describe('between the two factors of a sign-in', () => {
  const refuse = () => {
    throw Object.assign(new Error('x'), { code: 'UNAUTHENTICATED', status: 401 });
  };

  it('asks nothing, sends nothing and keeps what is saved; afterwards it is sent', async () => {
    await open();
    beginRest();
    let asked = 0;
    onMe = () => {
      asked += 1;
      return refuse();
    };
    expect(await create('r1')).toMatchObject({ kind: 'queued' });
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    set('offline');
    set('online');
    await quiet();
    expect(asked).toBe(0);
    expect(calls).toEqual([]);
    expect(await stored()).toEqual([['r1', 'pending']]);
    expect(onAuth).not.toHaveBeenCalled();
    onMe = (answer) => answer();
    await endRest(async () => true);
    await until(() => binding.queue.items().length === 0, 'sent after the rest');
    expect(calls).toEqual([{ kind: 'create', id: 'r1', under: A.userId }]);
    expect(onAuth).not.toHaveBeenCalled();
  });

  it.each(['the question before it', 'the change itself'])(
    'a send it overtakes is no end of the session: %s is refused',
    async (which) => {
      await open();
      const overtaken = () => {
        beginRest();
        return refuse();
      };
      if (which === 'the change itself') onRecord = overtaken;
      else onMe = overtaken;
      expect(await create('r1')).toMatchObject({ kind: 'queued' });
      await quiet();
      expect(onAuth).not.toHaveBeenCalled();
      expect(await stored()).toEqual([['r1', 'pending']]);
      onRecord = () => undefined;
      onMe = (answer) => answer();
      await endRest(async () => true);
      await until(() => binding.queue.items().length === 0, 'sent after the rest');
      expect(onAuth).not.toHaveBeenCalled();
    },
  );

  it('sends nothing for somebody else who signed in, nor for nobody', async () => {
    await open();
    beginRest();
    await create('r1');
    await endRest(async () => false);
    await quiet();
    expect(calls).toEqual([]);
    beginRest();
    session = { ...A, userId: 'user-b' };
    await endRest(async () => true);
    await vi.advanceTimersByTimeAsync(60_000);
    await quiet();
    expect(calls).toEqual([]);
    expect(await stored()).toEqual([['r1', 'pending']]);
    expect(onAuth).not.toHaveBeenCalled();
  });
});

// What main's tracks T12F, TS6A and TS7A answer for the whole workspace (T21CMERGE1).
describe('an answer that is about the workspace, not about the change', () => {
  const answered = (code: string, status?: number) =>
    Object.assign(new Error(code), {
      code,
      ...(status ? { status, defined: true } : {}),
      data: { retryAfterSeconds: 30 },
    });
  const refuses = (error: unknown) => () => {
    throw error;
  };
  const change = (kind: 'create' | 'update' | 'remove') =>
    binding.writes?.submit(
      kind === 'create'
        ? { kind, typeId: TYPE, recordId: 'r1', values: { a: '1' } }
        : kind === 'update'
          ? { kind, typeId: TYPE, recordId: 'r1', base: 1, values: { a: '1' } }
          : { kind, typeId: TYPE, recordId: 'r1', base: 1 },
    );
  const KINDS = ['create', 'update', 'remove'] as const;

  it.each(KINDS)(
    'a %s refused for the network waits, untried, until me.get answers again',
    async (kind) => {
      await open();
      onRecord = refuses(answered('NETWORK_NOT_ALLOWED', 403));
      expect(await change(kind)).toMatchObject({ kind: 'queued' });
      expect(binding.queue.items()).toMatchObject([
        { recordId: 'r1', state: 'pending', attempts: 0, problem: null },
      ]);
      expect(calls).toHaveLength(1);
      // No sign-in page and no reload: the session lasts.
      expect(onAuth).not.toHaveBeenCalled();
      expect(onRefresh).not.toHaveBeenCalled();
      // The next question who the user is gets the same answer, and the app hears it.
      onMe = refuses(answered('NETWORK_NOT_ALLOWED', 403));
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      await quiet();
      expect(onRefused).toHaveBeenCalled();
      expect(calls).toHaveLength(1);
      expect(await stored()).toEqual([['r1', 'pending']]);
      onMe = (answer) => answer();
      onRecord = () => undefined;
      await vi.advanceTimersByTimeAsync(3 * 60_000);
      await until(() => binding.queue.items().length === 0, 'sent from an allowed network');
      expect(calls.map((call) => call.kind)).toEqual([kind, kind]);
    },
  );

  it.each(
    KINDS.flatMap((kind) => [
      [kind, 'TENANT_MOVING', 503] as const,
      [kind, 'SERVICE_UNAVAILABLE', 503] as const,
      // By the code alone, whatever became of the status.
      [kind, 'TENANT_MOVING', undefined] as const,
    ]),
  )('a %s answered %s (%s) is tried again until it is taken', async (kind, code, status) => {
    await open();
    onRecord = refuses(answered(code, status));
    expect(await change(kind)).toMatchObject({ kind: 'queued' });
    for (let i = 0; i < 6; i += 1) {
      await vi.advanceTimersByTimeAsync(3 * 60_000);
      await quiet();
    }
    expect(calls.length).toBeGreaterThan(3);
    expect(binding.queue.items()).toMatchObject([
      { recordId: 'r1', state: 'pending', problem: null },
    ]);
    expect(onAuth).not.toHaveBeenCalled();
    expect(onRefused).not.toHaveBeenCalled();
    onRecord = () => undefined;
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    await until(() => binding.queue.items().length === 0, 'taken once the workspace is back');
  });

  it.each([
    ['NETWORK_NOT_ALLOWED', 403],
    ['TENANT_MOVING', 503],
    ['SERVICE_UNAVAILABLE', 503],
  ])(
    'the question before a send answered %s keeps the change, which goes later',
    async (code, status) => {
      await open();
      onMe = refuses(answered(code, status));
      expect(await create('r1')).toMatchObject({ kind: 'queued' });
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      await quiet();
      expect(calls).toEqual([]);
      expect(binding.queue.items()).toMatchObject([{ state: 'pending', problem: null }]);
      expect(onRefused.mock.calls.length > 0).toBe(code === 'NETWORK_NOT_ALLOWED');
      onMe = (answer) => answer();
      await vi.advanceTimersByTimeAsync(3 * 60_000);
      await until(() => binding.queue.items().length === 0, 'sent later');
      expect(calls).toEqual([{ kind: 'create', id: 'r1', under: A.userId }]);
    },
  );
});
