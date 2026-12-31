// Whose queue is sent (T21CS12a, docs/design/part-21.md 2.17, 5.2 cases T21C 5 and T21C 6; Q21.51),
// at unit level: user A's queue on a browser whose session became somebody else's. Nothing of it may
// go out, whatever this page believes about the session, and all of it stays for A. The attacks: a
// `me` of A put into the page by a real start without a connection, B's own offline use beside A's
// queue, and a tab of A that goes on after the sign-in. The same against the real server:
// packages/server/test/offline/replay.test.ts.
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ME_KEY } from '../../src/data/keys.ts';
import { bootOffline } from '../../src/device/boot-offline.ts';
import type { QueueChange } from '../../src/index.ts';
import {
  type OfflineApi,
  type OfflineBinding,
  startOffline,
} from '../../src/offline-app/binding.ts';
import { FakeChannel, FakeLocks, fakeConnection, idle, watchCrypto } from '../tabs-fakes.ts';
import {
  ended,
  enrol,
  freshBrowser,
  meOf,
  nameOf,
  openCopy,
  type Profile,
  queueUp,
  row,
  storedItems,
  TYPE,
  until,
  VERSIONS,
} from './support.ts';

watchCrypto();

const A: Profile = { tenantId: 'ten', userId: 'user-a' };
const CHANGES: QueueChange[] = [
  { kind: 'create', typeId: TYPE, recordId: 'r1', values: { name: 'made by A' } },
  { kind: 'update', typeId: TYPE, recordId: 'r2', base: 1, values: { name: 'changed by A' } },
  { kind: 'remove', typeId: TYPE, recordId: 'r3', base: 1 },
];

/** Who the browser's cookie stands for. */
let session: Profile;
/** Every `records.*` call with the user and the tenant it went out under. */
let sent: string[];
let asked: number;
let opened: OfflineBinding[];

const api = (): OfflineApi => {
  const record = (kind: string) => async (input: { id: string }) => {
    sent.push(`${kind} ${input.id} as ${nameOf(session)}`);
    return kind === 'remove' ? { id: input.id } : row(input.id, {}, 2);
  };
  const records = {
    create: record('create'),
    update: record('update'),
    remove: record('remove'),
    get: record('get'),
  };
  const get = async () => {
    asked += 1;
    return meOf(session);
  };
  return { records, me: { get } } as unknown as OfflineApi;
};

/** The page's cache; what it holds of A does not go by itself while a test runs. */
const newClient = () =>
  new QueryClient({ defaultOptions: { queries: { gcTime: Number.POSITIVE_INFINITY } } });

/** One tab with offline use for `who`, whose page holds `client`. */
async function openTab(
  who: Profile,
  offlineKey: CryptoKey,
  client = newClient(),
  state: 'online' | 'offline' = 'online',
) {
  const connection = fakeConnection(state);
  const onAuth = vi.fn();
  const binding = await startOffline({
    api: api(),
    client: () => client,
    connection,
    profile: who,
    offlineKey,
    locks: new FakeLocks(),
    channel: new FakeChannel(`erp.offline.${nameOf(who)}`),
    onAuth,
    onRefresh: () => {},
  });
  opened.push(binding);
  const submit = (binding.writes as NonNullable<OfflineBinding['writes']>).submit;
  return { binding, connection, onAuth, submit: (change: QueueChange) => ended(submit(change)) };
}

/** Long enough for every retry of a send or of the question who the session is. */
async function tenMinutes(): Promise<void> {
  await idle();
  for (let i = 0; i < 20; i += 1) {
    await vi.advanceTimersByTimeAsync(30_000);
    await idle();
  }
}

/** What waits in A's stored queue, untouched: no attempt was made. */
const WAITING = [
  ['create', 'r1', 'pending', 0],
  ['update', 'r2', 'pending', 0],
  ['remove', 'r3', 'pending', 0],
];
const waiting = async (key: CryptoKey) =>
  (await storedItems(A, key)).map((i) => [i.kind, i.recordId, i.state, i.attempts]);

beforeEach(async () => {
  await freshBrowser();
  FakeChannel.open.clear();
  session = { ...A };
  sent = [];
  asked = 0;
  opened = [];
});

afterEach(async () => {
  for (const binding of opened) await binding.stop();
  await idle();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.each<[string, Profile]>([
  ['T21C 5: another user of the same tenant', { tenantId: 'ten', userId: 'user-b' }],
  ['T21C 6: the same user in another tenant', { tenantId: 'other', userId: 'user-a' }],
])('%s', (title, other) => {
  it(`${title}: nothing of A's queue is sent and it stays; A sends it once`, async () => {
    const { key } = await enrol(A);
    await queueUp(A, key, ...CHANGES);
    session = { ...other };
    const { connection, binding, onAuth } = await openTab(A, key);
    await until(() => asked > 0, 'the server was asked who the session is');
    await tenMinutes();
    connection.set('offline');
    connection.set('online');
    await tenMinutes();
    expect(sent).toEqual([]);
    expect(await waiting(key)).toEqual(WAITING);
    // The other session is a good one: nobody is sent to the sign-in page.
    expect(onAuth).not.toHaveBeenCalled();

    session = { ...A };
    connection.set('offline');
    connection.set('online');
    await until(() => binding.queue.items().length === 0, 'A sent it');
    const as = `as ${nameOf(A)}`;
    expect(sent).toEqual([`create r1 ${as}`, `update r2 ${as}`, `remove r3 ${as}`]);
  });

  it(`${title}: a me of A, put into the page by a start without a connection, confirms nothing`, async () => {
    const { key, deviceKey } = await enrol(A);
    await queueUp(A, key, ...CHANGES);
    const store = await openCopy(A, deviceKey);
    const plain = { ...VERSIONS, items: [], digest: null };
    await store.put([...ME_KEY], 'me', null, meOf(A), plain);
    await store.writeLastScreen({ path: '/', keys: [[...ME_KEY]] });
    await store.writeIndex();
    const boot = await bootOffline(Date.now());
    const client = newClient();
    boot?.hydrate(client);
    expect(client.getQueryData(ME_KEY)).toMatchObject({ user: { id: A.userId } });

    // The connection returns; meanwhile somebody signed in in another tab.
    session = { ...other };
    const { connection } = await openTab(A, key, client, 'offline');
    connection.set('online');
    await until(() => asked > 0, 'the server was asked who the session is');
    await tenMinutes();
    expect(client.getQueryData(ME_KEY)).toMatchObject({ user: { id: A.userId } });
    expect(sent).toEqual([]);
    expect(await waiting(key)).toEqual(WAITING);
  });

  it(`${title}: their own offline use on this browser neither sees nor sends A's queue`, async () => {
    const { key } = await enrol(A);
    await queueUp(A, key, ...CHANGES);
    session = { ...other };
    const theirs = await enrol(other);
    const mine: QueueChange = { kind: 'create', typeId: TYPE, recordId: 'own', values: {} };
    await queueUp(other, theirs.key, mine);
    const { binding } = await openTab(other, theirs.key);
    expect(binding.queue.items().map((i) => i.recordId)).toEqual(['own']);
    await until(() => binding.queue.items().length === 0, 'their own change was sent');
    await tenMinutes();
    expect(sent).toEqual([`create own as ${nameOf(other)}`]);
    expect(await waiting(key)).toEqual(WAITING);
    // Not even with A's key in hand: every item is bound to its profile.
    expect(await storedItems(other, key)).toEqual([]);
  });

  it(`${title}: a tab of A that stays open sends nothing after the sign-in in another tab`, async () => {
    const { key } = await enrol(A);
    const client = newClient();
    client.setQueryData(ME_KEY, meOf(A));
    const { connection, submit } = await openTab(A, key, client);
    const [first, ...later] = CHANGES as [QueueChange, ...QueueChange[]];
    expect(await submit(first)).toMatchObject({ kind: 'applied' });
    // The cookie changes; the connection stays up and this page's `me` still names A.
    session = { ...other };
    await vi.advanceTimersByTimeAsync(5_000);
    for (const change of later) {
      expect(await submit(change)).toMatchObject({ kind: 'queued' });
    }
    await tenMinutes();
    connection.set('offline');
    connection.set('online');
    await tenMinutes();
    expect(sent).toEqual([`create r1 as ${nameOf(A)}`]);
    expect(await waiting(key)).toEqual(WAITING.slice(1));
  });
});
