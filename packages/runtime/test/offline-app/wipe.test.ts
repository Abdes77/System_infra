// The wipe rules of offline use (T21CS10a, docs/design/part-21.md 2.16; Q21.45; cases T21C 7 and
// T21C 10): one test per row of the table, titled by its trigger, each reading all six stores raw.
// Every profile starts with a copy (T13A's entries), two working sets, a grant with its `wrap` and a
// queue. What the server answers reaches its wipe through the binding (`startOffline`), another
// user's sign-in and a new format through the start (`bootDevice`). On fake-indexeddb, with a fake
// server and a fake clock.
import type { RecordRow } from '@erp/records/model';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFeedAnswers, type FeedAnswer } from '../../src/data/feed.ts';
import { ME_KEY } from '../../src/data/keys.ts';
import { bootOffline } from '../../src/device/boot-offline.ts';
import {
  bootDevice,
  bootWithoutCopy,
  type Connection,
  type ConnectionState,
  createOfflineQueue,
  createWorkingSets,
  DEVICE_DB,
  type DeviceOpenAnswer,
  enrollDevice,
  idbQueueStorage,
  importDeviceKey,
  loadGrant,
  type OfflineCheckAnswer,
  OTHER_QUEUE_KEEP_MS,
  openDeviceStore,
  saveStamp,
  unwrapDeviceKey,
  type WorkingSetPolicy,
  type WorkingSets,
  windowOpen,
  wipeOnPermissions,
  wipeOnRefusal,
  wipeOnSignOut,
  wipeOnUnauthenticated,
  wipeOtherProfiles,
  wrapDeviceKey,
} from '../../src/index.ts';
import {
  type OfflineApi,
  type OfflineBinding,
  type StartOfflineOptions,
  startOffline,
} from '../../src/offline-app/binding.ts';
import { putRaw, rawKey, rawStores } from '../device/fake-idb.ts';
import { FakeChannel, FakeLocks, idle, watchCrypto } from '../tabs-fakes.ts';

watchCrypto();

const A = { tenantId: 'ten', userId: 'user-a' };
const B = { tenantId: 'ten', userId: 'user-b' };
const NAME = 'ten:user-a';
const OTHER = 'ten:user-b';
const TYPE = 'deal';
const NOW = Date.UTC(2026, 11, 22, 9, 0, 0);
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** In every seeded value: at rest it is nowhere readable. */
const MARKER = 'marker-value';

// ---------- time ----------

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
/** Taken before the clock is faked. */
const realTimeout = globalThis.setTimeout;
const pause = (ms: number) => new Promise<void>((resolve) => realTimeout(resolve, ms));

/** Lets IndexedDB and Web Crypto (real time) work until `check` holds. */
async function until(check: () => boolean | Promise<boolean>, what: string): Promise<void> {
  for (let i = 0; i < 1_500; i += 1) {
    if (await check()) return;
    if (i < 300) await turn();
    else await pause(2);
    await vi.advanceTimersByTimeAsync(1);
  }
  throw new Error(`never: ${what}`);
}

/** Everything that is going to happen now has happened. */
async function quiet(): Promise<void> {
  for (let round = 0; round < 3; round += 1) {
    await idle();
    await vi.advanceTimersByTimeAsync(5);
  }
}

/** `ms` go by, and what each second's timers begin has ended before the next one. */
async function pass(ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 1_000) {
    await vi.advanceTimersByTimeAsync(1_000);
    await idle();
  }
}

// ---------- the server ----------

/** An answer of the API client; `defined` as our server's own refusals carry it. */
const apiError = (code: string, status: number, defined = true) =>
  Object.assign(new Error(code), { code, status, defined });

function row(n: number): RecordRow {
  return {
    id: `r-${n}`,
    typeId: TYPE,
    ownerId: A.userId,
    createdAt: new Date(NOW - DAY).toISOString(),
    createdBy: A.userId,
    updatedAt: new Date(NOW - DAY + n).toISOString(),
    updatedBy: A.userId,
    version: 1,
    values: { name: `${MARKER} ${n}` },
  };
}

type Grant = OfflineCheckAnswer['grant'];
type Session = { tenantId: string; userId: string };

const grantOf = (state: Grant['state'], reason: Grant['reason'] = null): Grant => ({
  state,
  reason,
  until: state === 'active' ? new Date(Date.now() + 3 * DAY).toISOString() : null,
  maxDays: 3,
});

/** Who the cookie of the browser stands for. */
let session: Session;
/** What `offline.check` answers A; anybody else's session gets `unknown`. */
let grant: () => Grant;
let failCheck: unknown;
let permissionsVersion: number;
let rows: RecordRow[];
/** The commands the server got, by record and user. */
let sent: string[];
let checks: number;
let lists: number;
/** Runs in the middle of a call. */
let onSend: () => unknown;
let onList: () => unknown;
let policy: WorkingSetPolicy;

const list = async () => {
  lists += 1;
  const page = { rows: structuredClone(rows), nextCursor: null };
  await onList();
  return page;
};

function api(): OfflineApi {
  const record = (kind: string) => async (input: { id: string }) => {
    sent.push(`${kind} ${input.id} ${session.userId}`);
    await onSend();
    return { ...row(1), id: input.id, version: 2 };
  };
  return {
    records: {
      create: record('create'),
      update: record('update'),
      remove: record('remove'),
      get: record('get'),
    },
    me: {
      get: async () => ({
        tenant: { id: session.tenantId },
        user: { id: session.userId },
        support: null,
        permissionsVersion,
      }),
    },
    offline: {
      check: async ({ items }: { items: { id: string; version: number }[] }) => {
        checks += 1;
        await turn();
        if (failCheck) throw failCheck;
        const own = session.userId === A.userId && session.tenantId === A.tenantId;
        const answered = own ? grant() : grantOf('unknown');
        const active = answered.state === 'active';
        return {
          grant: answered,
          permissionsVersion,
          configVersion: 1,
          types: active ? [{ typeId: TYPE, digest: 'd1', offDevice: [] }] : [],
          same: active ? [{ typeId: TYPE, ids: items.map((item) => item.id) }] : [],
          changed: [],
          checkedAt: new Date().toISOString(),
        };
      },
    },
  } as unknown as OfflineApi;
}

// ---------- the device ----------

let opened: OfflineBinding[];
let locks: FakeLocks;
let deviceKeys: Map<string, string>;

/** What the device holds of `profile`: how many rows of each kind, and whether there is a `wrap`. */
async function held(profile = NAME) {
  const stores = await rawStores();
  type Raw = { profile: string; seq?: number; wrap?: unknown };
  const of = (store: string) =>
    ((stores[store] ?? []) as Raw[]).filter((r) => r.profile === profile);
  return {
    copy: of('profiles').length + of('entries').length,
    sets: of('worksets').length + of('rows').length,
    wrap: of('offline').some((r) => r.wrap !== null),
    queue: of('queue').filter((r) => r.seq !== 0).length,
    grant: of('offline').length,
  };
}

const FULL = { copy: 2, sets: 2, wrap: true, queue: 2, grant: 1 };
const NOTHING = { copy: 0, sets: 0, wrap: false, queue: 0, grant: 0 };
/** What ends the session or offline use leaves this while the queue waits. */
const WAITING = { copy: 0, sets: 0, wrap: false, queue: 2, grant: 1 };

/** No row of any store, the queue's counters included. */
async function expectNoRow(): Promise<void> {
  const stores = await rawStores();
  expect(Object.keys(stores)).toHaveLength(6);
  expect(Object.values(stores).flat()).toEqual([]);
}

async function setsOf(name = NAME): Promise<WorkingSets> {
  const deviceKey = (await unwrapDeviceKey(name)) as CryptoKey;
  return createWorkingSets({
    api: { records: { list: list as never } },
    profile: name,
    deviceKey,
    now: Date.now,
  });
}

/** Everything a profile can have on the device, with `changes` creates in its queue. */
async function seed(who: Session, changes = 2): Promise<void> {
  const name = `${who.tenantId}:${who.userId}`;
  const { raw } = rawKey();
  deviceKeys.set(name, raw);
  const me = {
    user: { id: who.userId },
    tenant: { id: who.tenantId },
    permissionsVersion: 1,
    configVersion: 1,
  };
  const until = new Date(Date.now() + 3 * DAY).toISOString();
  const enroll = async () => ({ deviceId: `dev-${who.userId}`, until, maxDays: 3 });
  const { key } = await enrollDevice({ offline: { enroll } }, 'test', me, raw);
  await seedCopy(name);
  const sets = await setsOf(name);
  const types = [{ typeId: TYPE, digest: 'd1', offDevice: [] }];
  const confirm = async () => {};
  await sets.syncAll(policy, types, { permissionsVersion: 1, confirm });
  const storage = idbQueueStorage({ profile: name, key });
  const newId = () => crypto.randomUUID();
  const queue = await createOfflineQueue({ storage, profile: who, newId, now: Date.now });
  for (let n = 1; n <= changes; n += 1) {
    const values = { name: MARKER };
    await queue.enqueue({ kind: 'create', typeId: TYPE, recordId: `new-${n}`, values });
  }
  lists = 0;
}

/** T13A's copy: the profile's row and one entry. */
async function seedCopy(name: string): Promise<void> {
  const store = await openDeviceStore(name, await importDeviceKey(deviceKeys.get(name) as string));
  await store.setProfile({ storeId: 'AAAAAAAAAAAAAAAAAAAAAA', branding: null });
  const versions = { permissionsVersion: 1, configVersion: 1, items: [], digest: null };
  await store.put(['config'], 'config', null, { text: MARKER }, versions);
}

function fakeConnection(state: ConnectionState) {
  const listeners = new Set<(state: ConnectionState) => void>();
  let current = state;
  const connection: Connection = {
    state: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    reportFailure: () => {},
    reportAnswer: () => {},
    stop: () => {},
  };
  const set = (next: ConnectionState) => {
    current = next;
    for (const listener of [...listeners]) listener(next);
  };
  return { ...connection, set };
}

let client: QueryClient;

/** A's binding, as the app starts it: no `onGrant`, so the rules are the binding's own. */
async function start(state: ConnectionState = 'online', over: Partial<StartOfflineOptions> = {}) {
  const connection = fakeConnection(state);
  const deviceKey = await unwrapDeviceKey(NAME);
  const key = (await loadGrant(NAME))?.key as CryptoKey;
  const onAuth = vi.fn();
  const binding = await startOffline({
    api: api(),
    client: () => client,
    connection,
    profile: A,
    offlineKey: key,
    ...(deviceKey ? { workingSets: await setsOf() } : {}),
    policy: async () => policy,
    locks,
    channel: new FakeChannel(`erp.offline.${NAME}`),
    onAuth,
    onRefresh: () => {},
    ...over,
  });
  opened.push(binding);
  return { binding, connection, onAuth };
}

/** The feed says that a device of this user was revoked. */
function feed(over: Partial<FeedAnswer> = { subjects: ['offline.device'] }): void {
  const answers = createFeedAnswers({ client, tenantId: 'ten', onVersions: () => {} });
  answers.handle({
    cursor: 'c',
    reset: false,
    all: false,
    types: [],
    subjects: [],
    permissionsVersion,
    configVersion: 1,
    pollSeconds: 15,
    ...over,
  });
  answers.stop();
}

/** The answer of `device.open` for `who`. */
function openAnswer(who: Session): DeviceOpenAnswer {
  return {
    mode: 'device',
    storeId: 'BBBBBBBBBBBBBBBBBBBBBB',
    key: rawKey().raw,
    fresh: true,
    me: {
      tenant: { id: who.tenantId },
      user: { id: who.userId },
      features: ['device.copy'],
      permissionsVersion: 1,
      configVersion: 1,
      support: null,
    },
    types: [],
    same: [],
    changed: [],
    checkedAt: new Date().toISOString(),
  } as unknown as DeviceOpenAnswer;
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
  session = { ...A };
  grant = () => grantOf('active');
  failCheck = null;
  permissionsVersion = 1;
  rows = [row(1), row(2)];
  sent = [];
  checks = 0;
  lists = 0;
  onSend = () => undefined;
  onList = () => undefined;
  policy = { eligible: true, workingSets: [{ typeId: TYPE, filter: null, maxRows: 100 }] };
  opened = [];
  locks = new FakeLocks();
  FakeChannel.open.clear();
  deviceKeys = new Map();
  client = new QueryClient({ defaultOptions: { queries: { gcTime: Number.POSITIVE_INFINITY } } });
  client.setQueryData(ME_KEY, {
    tenant: { id: A.tenantId },
    user: { id: A.userId },
    features: ['changes.feed'],
  });
});

afterEach(async () => {
  for (const binding of opened) void binding.stop();
  await quiet();
  client.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------------------------

describe('sign-out', () => {
  it('empties every store of the address, whoever the rows are of', async () => {
    await seed(A);
    await seed(B);
    expect(await held()).toEqual(FULL);
    expect(await held(OTHER)).toEqual(FULL);
    await wipeOnSignOut();
    await expectNoRow();
  });

  it('leaves nothing for what still ran: an enrolment, a wrap, the binding of another tab', async () => {
    await seed(A);
    const tab = await start('offline');
    const other = await start('offline');
    let answer = (_: unknown): void => {};
    const enroll = () => new Promise<never>((resolve) => (answer = resolve as typeof answer));
    const me = { user: { id: B.userId }, tenant: { id: B.tenantId }, permissionsVersion: 1 };
    const enrolment = enrollDevice(
      { offline: { enroll } },
      'late',
      { ...me, configVersion: 1 },
      rawKey().raw,
    );
    const enrolled = expect(enrolment).rejects.toThrow('forgotten');
    const wrapped = wrapDeviceKey(NAME, rawKey().raw);
    const ended = tab.binding.stop(true);
    await ended;
    await wipeOnSignOut();
    answer({ deviceId: 'late', until: new Date(NOW + DAY).toISOString(), maxDays: 1 });
    await enrolled;
    expect(await wrapped).toBe(false);
    await quiet();
    await expect(
      other.binding.queue.enqueue({ kind: 'remove', typeId: TYPE, recordId: 'r-1', base: 1 }),
    ).rejects.toThrow();
    expect(other.binding.queue.items()).toEqual([]);
    expect(other.binding.writes?.active()).toBe(false);
    await expectNoRow();
  });
});

describe('UNAUTHENTICATED', () => {
  it('T21C 10: wipes copy, working sets and wrap; keeps the queue sealed and sends it once, for the same user only', async () => {
    await seed(A);
    await seed(B);
    const tab = await start('offline');
    void tab.binding.stop();
    await wipeOnUnauthenticated();
    await quiet();
    expect(await held()).toEqual(WAITING);
    expect(await held(OTHER)).toEqual(WAITING);
    const queued = (await rawStores()).queue as object[];
    expect(JSON.stringify(queued)).not.toMatch(/marker|new-1|deal/);

    // Somebody else has signed in: nothing is sent.
    session = { ...B };
    const theirs = await start();
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    await quiet();
    expect(sent).toEqual([]);
    expect(await held()).toEqual(WAITING);
    await theirs.binding.stop();

    session = { ...A };
    await wrapDeviceKey(NAME, rawKey().raw);
    const { binding } = await start();
    await until(async () => (await held()).queue === 0, 'the queue was sent');
    await quiet();
    expect(sent).toEqual(['create new-1 user-a', 'create new-2 user-a']);
    expect(binding.queue.items()).toEqual([]);
    expect((await held()).grant).toBe(1);
  });

  it('an answer that a check got from a refused session wipes nothing itself', async () => {
    await seed(A, 0);
    failCheck = apiError('UNAUTHENTICATED', 401);
    await start();
    await quiet();
    expect(checks).toBeGreaterThan(0);
    expect(await held()).toEqual({ ...FULL, queue: 0 });
  });
});

describe('offline.check: revoked by an admin', () => {
  const revoked = () => grantOf('revoked', 'admin');

  it('T21C 7: answered while online, nothing of the profile is left in any store and nothing was sent', async () => {
    await seed(A);
    // The first send ended in a 503: both changes wait while the connection is up.
    onSend = () => {
      throw apiError('SERVICE_UNAVAILABLE', 503);
    };
    const { binding } = await start();
    await until(() => sent.length === 1, 'one send failed');
    await quiet();
    expect((await held()).queue).toBe(2);
    onSend = () => undefined;
    sent.length = 0;
    grant = revoked;
    feed();
    await until(async () => (await held()).grant === 0, 'the revocation was applied');
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    await quiet();
    expect(sent).toEqual([]);
    await expectNoRow();
    expect(binding.queue.items()).toEqual([]);
    expect(binding.source.open()).toBe(false);
    expect(binding.writes?.active()).toBe(false);
  });

  it('heard when the connection returns: the grant is asked before the first change goes out', async () => {
    await seed(A);
    await seed(B);
    const { connection } = await start('offline');
    grant = revoked;
    connection.set('online');
    await until(async () => (await held()).grant === 0, 'the revocation was applied');
    await quiet();
    expect(sent).toEqual([]);
    expect(await held()).toEqual(NOTHING);
    // Another profile is not the revoked device's.
    expect(await held(OTHER)).toEqual(FULL);
  });

  it('not told by a feed: a change that waited is sent only on a fresh word about the grant', async () => {
    await seed(A);
    client.setQueryData(ME_KEY, { tenant: { id: 'ten' }, user: { id: A.userId }, features: [] });
    onSend = () => {
      throw apiError('SERVICE_UNAVAILABLE', 503);
    };
    await start();
    await until(() => sent.length === 1, 'the first send failed');
    await pass(MINUTE);
    expect(sent.length).toBeGreaterThanOrEqual(3);
    onSend = () => undefined;
    sent.length = 0;
    // Revoked now; the next re-check by itself is up to half an hour away.
    grant = revoked;
    await pass(5 * MINUTE);
    expect((await held()).grant).toBe(0);
    await quiet();
    expect(sent).toEqual([]);
    await expectNoRow();
  });

  it('while the grant cannot be asked nothing is sent', async () => {
    await seed(A);
    failCheck = apiError('SERVICE_UNAVAILABLE', 503);
    await start();
    await vi.advanceTimersByTimeAsync(MINUTE);
    await quiet();
    expect(sent).toEqual([]);
    failCheck = null;
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    await until(() => sent.length === 2, 'sent once the grant was answered');
  });

  it('heard by a tab that does not write: the writing tab stops and empties too', async () => {
    await seed(A);
    onSend = () => {
      throw apiError('SERVICE_UNAVAILABLE', 503);
    };
    const writer = await start();
    await until(() => sent.length === 1, 'the writer tried');
    await quiet();
    // From here on only the other tab hears the server.
    const other = await start('online', {
      api: {
        ...api(),
        offline: {
          check: async (i: never) => ({ ...(await api().offline?.check(i)), grant: revoked() }),
        },
      } as never,
    });
    onSend = () => undefined;
    sent.length = 0;
    await until(() => writer.binding.writes?.active() === false, 'the writer heard');
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    await quiet();
    expect(sent).toEqual([]);
    expect([writer, other].map((tab) => tab.binding.queue.items())).toEqual([[], []]);
    await expectNoRow();
  });
});

describe('offline.check: the end of offline use that keeps the work', () => {
  it.each<[string, () => Grant, unknown]>([
    ['revoked by the user', () => grantOf('revoked', 'user'), null],
    ['revoked by the settings', () => grantOf('revoked', 'settings'), null],
    ['not_eligible', () => grantOf('not_eligible', 'role' as never), null],
    ['unknown', () => grantOf('unknown'), null],
    ['NOT_FOUND: the feature is gone', () => grantOf('active'), apiError('NOT_FOUND', 404)],
  ])(
    '%s: the copy, the working sets and the wrap go at once, the queue is sent, then it goes too',
    async (_name, answer, error) => {
      await seed(A);
      await seed(B);
      const { connection, binding } = await start('offline');
      grant = answer;
      failCheck = error;
      let go = (): void => {};
      onSend = () =>
        sent.length === 2 ? new Promise<void>((resolve) => (go = resolve)) : undefined;
      connection.set('online');
      await until(() => sent.length === 2, 'the last change is on its way');
      await until(async () => (await held()).copy === 0, 'the rest is gone');
      expect(await held()).toEqual({ ...WAITING, queue: 1 });
      go();
      await until(async () => (await held()).grant === 0, 'the grant is gone');
      await quiet();
      expect(sent).toEqual(['create new-1 user-a', 'create new-2 user-a']);
      expect(await held()).toEqual(NOTHING);
      expect(binding.writes?.active()).toBe(false);
      expect(await held(OTHER)).toEqual(FULL);
      // Nothing of it comes back.
      await vi.advanceTimersByTimeAsync(DAY + MINUTE);
      await quiet();
      expect(await held()).toEqual(NOTHING);
    },
  );

  it('with an empty queue everything goes at once', async () => {
    await seed(A, 0);
    grant = () => grantOf('unknown');
    await start();
    await until(async () => (await held()).grant === 0, 'the grant is gone');
    await quiet();
    expect(await held()).toEqual(NOTHING);
  });

  it('a change that needs the user keeps the queue and the grant, until it is discarded', async () => {
    await seed(A);
    onSend = () => {
      if (sent.length === 1) throw apiError('FORBIDDEN', 403);
    };
    grant = () => grantOf('unknown');
    const { binding } = await start();
    await until(() => sent.length === 2, 'both were sent');
    await quiet();
    expect(await held()).toEqual({ ...WAITING, queue: 1 });
    const [left] = binding.queue.items();
    expect(left?.state).toBe('refused');
    await binding.queue.discard(left?.seq ?? 0);
    await until(async () => (await held()).grant === 0, 'the grant is gone');
    expect(await held()).toEqual(NOTHING);
  });
});

describe('after the end, while a change still needs the user', () => {
  it('an active answer that was on its way when the end was heard opens nothing', async () => {
    await seed(A, 1);
    onSend = () => {
      throw apiError('FORBIDDEN', 403);
    };
    const calls = api();
    let release: (() => void) | null = null;
    let gate = Promise.resolve();
    const get = async () => {
      await gate;
      return calls.me.get();
    };
    const { binding } = await start('online', { api: { ...calls, me: { get: get as never } } });
    await until(() => binding.queue.items()[0]?.state === 'refused', 'the change was refused');
    await quiet();
    gate = new Promise((resolve) => (release = resolve));
    const before = checks;
    const late = binding.recheckAll().catch((error: unknown) => error);
    await until(() => checks > before, 'the server answered active');
    // Another tab heard since that offline use is over.
    const tab = new FakeChannel(`erp.offline.${NAME}`);
    tab.postMessage({ ...A, kind: 'over', all: false });
    await until(async () => (await held()).copy === 0, 'the copy is gone');
    (release as (() => void) | null)?.();
    expect(await late).toMatchObject({ code: 'OFFLINE' });
    await quiet();
    expect(binding.source.open()).toBe(false);
    const { stamp } = (await loadGrant(NAME)) as NonNullable<Awaited<ReturnType<typeof loadGrant>>>;
    expect(windowOpen(stamp, Date.now())).toBe(false);
    expect((await held()).queue).toBe(1);
  });

  /** Offline use is over (`not_eligible`); a refused change keeps the grant. */
  async function over() {
    await seed(A, 1);
    onSend = () => {
      throw apiError('FORBIDDEN', 403);
    };
    grant = () => grantOf('not_eligible', 'role' as never);
    const { binding } = await start();
    await until(() => binding.queue.items()[0]?.state === 'refused', 'the change was refused');
    await until(async () => (await held()).copy === 0, 'the rest is gone');
    await quiet();
    return binding;
  }

  it('a wrap that device.open brings back opens the copy to nobody', async () => {
    const binding = await over();
    // The user signs in again: `device.open` hands out the key, a copy is written.
    expect(await wrapDeviceKey(NAME, deviceKeys.get(NAME) as string)).toBe(true);
    await seedCopy(NAME);
    const { stamp } = (await loadGrant(NAME)) as NonNullable<Awaited<ReturnType<typeof loadGrant>>>;
    expect(windowOpen(stamp, Date.now())).toBe(false);
    expect(await bootOffline(Date.now())).toBeNull();
    expect(binding.source.open()).toBe(false);
    expect(await binding.source.stored(['config'])).toBeUndefined();
    // Allowed again, the next re-check opens the window.
    grant = () => grantOf('active');
    await binding.recheckAll();
    expect(binding.source.open()).toBe(true);
    expect(await binding.source.stored(['config'])).toEqual({ text: MARKER });
  });
});

describe('a new permissionsVersion', () => {
  /** A set that says under which rights its rows were read. */
  const under = async () => (await (await setsOf()).manifest(TYPE))?.permissionsVersion;

  it('in an answer of offline.check: the working sets go and are downloaded again, the rest stays', async () => {
    await seed(A);
    onSend = () => {
      throw apiError('SERVICE_UNAVAILABLE', 503);
    };
    permissionsVersion = 2;
    rows = [row(1)];
    let atDownload: unknown;
    onList = async () => {
      atDownload ??= await held();
    };
    await start();
    await until(async () => (await under()) === 2, 'downloaded again');
    await quiet();
    expect(atDownload).toEqual({ ...FULL, sets: 0 });
    expect(await held()).toEqual(FULL);
    expect((await (await setsOf()).rows(TYPE))?.map((r) => r.id)).toEqual(['r-1']);
    expect((await loadGrant(NAME))?.stamp.permissionsVersion).toBe(2);
    expect(lists).toBe(1);
  });

  it('in the me the binding asks before a send, and in the app’s own', async () => {
    await seed(A, 0);
    const { binding } = await start();
    await until(() => checks > 0, 'the start re-checked');
    await quiet();
    expect(lists).toBe(0);
    permissionsVersion = 2;
    await vi.advanceTimersByTimeAsync(2_000);
    await binding.writes?.submit({
      kind: 'create',
      typeId: TYPE,
      recordId: 'x',
      values: { name: 'x' },
    });
    await until(async () => (await under()) === 2, 'downloaded again after a send');
    await quiet();
    expect(lists).toBe(1);
    permissionsVersion = 3;
    binding.sawRights(3);
    await until(async () => (await under()) === 3, 'downloaded again after the app’s me');
    await quiet();
    expect(lists).toBe(2);
    binding.sawRights(3);
    feed({});
    await quiet();
    expect(lists).toBe(2);
  });

  it('while a download runs: its rows, read under the old rights, are not kept', async () => {
    await seed(A, 0);
    await wipeOnPermissions(NAME);
    rows = [row(1), row(2)];
    onList = () => {
      if (lists === 1) {
        permissionsVersion = 2;
        rows = [row(2)];
      }
    };
    await start();
    await until(async () => (await under()) === 2, 'downloaded under the new rights');
    await quiet();
    expect((await (await setsOf()).rows(TYPE))?.map((r) => r.id)).toEqual(['r-2']);
  });
});

describe('another user signs in on this browser', () => {
  const boot = () => bootDevice({ open: async () => openAnswer(B) });

  it('the copy, the working sets and the wrap of the first go; the queue and the grant stay 14 days', async () => {
    await seed(A);
    expect((await boot())?.me.user.id).toBe(B.userId);
    expect(await held()).toEqual(WAITING);
    // Of the profile that signed in nothing goes.
    await seed(B);
    vi.setSystemTime(NOW + OTHER_QUEUE_KEEP_MS - MINUTE);
    await boot();
    await quiet();
    expect(await held()).toEqual(WAITING);
    vi.setSystemTime(NOW + OTHER_QUEUE_KEEP_MS);
    await boot();
    await quiet();
    expect(await held()).toEqual(NOTHING);
    expect(await held(OTHER)).toEqual({ ...FULL, copy: 1 });
  });

  it('counts from the last re-check, and by a start without a copy too', async () => {
    await seed(A);
    vi.setSystemTime(NOW + 10 * DAY);
    const checkedAt = new Date(NOW + 10 * DAY).toISOString();
    const answer = { grant: grantOf('active'), permissionsVersion: 1, configVersion: 1, checkedAt };
    await saveStamp(NAME, answer, Date.now());
    vi.setSystemTime(NOW + 20 * DAY);
    expect(await bootWithoutCopy(openAnswer(B))).not.toBeNull();
    expect(await held()).toEqual(WAITING);
    await wipeOtherProfiles(OTHER, NOW + 24 * DAY);
    expect(await held()).toEqual(NOTHING);
  });

  it('a queue whose key is gone could never be sent: it goes at once', async () => {
    await seed(A);
    const stores = await rawStores();
    await wipeOnSignOut();
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open(DEVICE_DB);
      request.onsuccess = () => resolve(request.result);
    });
    const tx = db.transaction(['queue'], 'readwrite');
    for (const item of stores.queue ?? []) tx.objectStore('queue').put(item);
    await new Promise((resolve) => {
      tx.oncomplete = resolve;
    });
    db.close();
    expect((await held()).queue).toBe(2);
    await wipeOtherProfiles(OTHER, NOW);
    await expectNoRow();
  });
});

describe('the window ended without a connection', () => {
  it('everything is kept and nothing is shown', async () => {
    await seed(A);
    const { binding } = await start('offline');
    expect(binding.source.open()).toBe(true);
    expect(await binding.source.workingSet(TYPE)).toHaveLength(2);
    vi.setSystemTime(NOW + 3 * DAY);
    expect(binding.source.open()).toBe(false);
    expect(await binding.source.workingSet(TYPE)).toBeNull();
    expect(await binding.source.stored(['config'])).toBeUndefined();
    expect(await held()).toEqual(FULL);
  });
});

describe('a new DEVICE_FORMAT', () => {
  it('the copy, the working sets and the wrap go; the queue is kept and still opens', async () => {
    await seed(A);
    const [profile] = (await rawStores()).profiles as object[];
    await putRaw('profiles', [{ ...profile, format: 0 }]);
    const open = vi.fn();
    expect(await bootDevice({ open })).toBeNull();
    expect(open).not.toHaveBeenCalled();
    expect(await held()).toEqual(WAITING);
    const key = (await loadGrant(NAME))?.key as CryptoKey;
    const items = await idbQueueStorage({ profile: NAME, key }).load();
    expect(items.map((item) => item.recordId)).toEqual(['new-1', 'new-2']);
  });
});

describe('device.open refused by the server', () => {
  // The user is no member any more (`FORBIDDEN` on every procedure), the tenant is closed
  // (`NOT_FOUND`), asks for a second factor first (`SIGNIN_REQUIRED`) or does not allow the network
  // the device is in (`NETWORK_NOT_ALLOWED`): T13A wipes its copy, `offline.check` and `me.get` are
  // refused as well, so no answer about the grant ever comes. What the copy opened with goes with it
  // (T21CSECURITY review).
  it.each<[string, number]>([
    ['FORBIDDEN', 403],
    ['NOT_FOUND', 404],
    ['SIGNIN_REQUIRED', 403],
    ['NETWORK_NOT_ALLOWED', 403],
  ])(
    '%s: the working sets and the wrap go with the copy; the queue and the grant stay',
    async (code, status) => {
      // A's profile is the one of the address: the most recently used.
      await seed(B);
      await seed(A);
      const open = async () => {
        throw apiError(code, status);
      };
      expect(await bootDevice({ open })).toBeNull();
      expect(await held()).toEqual(WAITING);
      const key = (await loadGrant(NAME))?.key as CryptoKey;
      const items = await idbQueueStorage({ profile: NAME, key }).load();
      expect(items.map((item) => item.recordId)).toEqual(['new-1', 'new-2']);
      expect(await unwrapDeviceKey(NAME)).toBeNull();
      expect(await bootOffline(Date.now())).toBeNull();
      // Of the profile the server was asked about only: another one's is for its own rule.
      expect(await held(OTHER)).toMatchObject({ sets: 2, wrap: true, queue: 2, grant: 1 });
    },
  );

  // The browser says offline, wrongly, and the grant opens nothing any more (its window is over):
  // `device.open` is asked all the same, and a refusal of it wipes as much as any other.
  it.each<[string, number]>([
    ['FORBIDDEN', 403],
    ['NOT_FOUND', 404],
    ['SIGNIN_REQUIRED', 403],
    ['NETWORK_NOT_ALLOWED', 403],
  ])('%s with a browser that says offline: all of that goes too', async (code, status) => {
    await seed(A);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    vi.setSystemTime(NOW + 3 * DAY + MINUTE);
    const offline = vi.fn(() => bootOffline(Date.now()));
    const open = vi.fn(async () => {
      throw apiError(code, status);
    });
    expect(await bootDevice({ open, offline })).toBeNull();
    expect(offline).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
    expect(await held()).toEqual(WAITING);
    expect(await unwrapDeviceKey(NAME)).toBeNull();
  });

  // T13A's rule wipes its copy, a cache; the server said nothing against the user, whose grant is
  // still active (T21CREPAIR1 review, F1).
  it.each([
    ['REFRESH_REQUIRED: the build is too old', apiError('REFRESH_REQUIRED', 409)],
    ['VALIDATION: the index is too large', apiError('VALIDATION', 422)],
    // The API client names an answer that is not our server's by its status.
    ['a 403 page of something in between', apiError('FORBIDDEN', 403, false)],
    ['a 404 page of something in between', apiError('NOT_FOUND', 404, false)],
    ['a 408 page of something in between', apiError('TIMEOUT', 408, false)],
  ])('%s: the copy goes, the working sets and the wrap stay', async (_name, error) => {
    await seed(A);
    const open = async () => {
      throw error;
    };
    expect(await bootDevice({ open })).toBeNull();
    expect(await held()).toEqual({ ...FULL, copy: 0 });
  });

  it.each([
    ['a network error', new TypeError('Failed to fetch')],
    ['a 503 answer', apiError('SERVICE_UNAVAILABLE', 503)],
    ['RATE_LIMITED', apiError('RATE_LIMITED', 429)],
    ['TENANT_BUSY', apiError('TENANT_BUSY', 429)],
    ['a 429 page of something in between', apiError('TOO_MANY_REQUESTS', 429, false)],
    ['TENANT_LOCKED', apiError('TENANT_LOCKED', 402)],
    ['TENANT_MOVING', apiError('TENANT_MOVING', 503)],
    ['TENANT_MOVING without its status', Object.assign(new Error('x'), { code: 'TENANT_MOVING' })],
  ])('%s is no refusal: everything stays', async (_name, error) => {
    await seed(A);
    const open = async () => {
      throw error;
    };
    expect(await bootDevice({ open })).toBeNull();
    expect(await held()).toEqual(FULL);
  });

  it('a time-out is no refusal: everything stays', async () => {
    await seed(A);
    let ended = false;
    const boot = bootDevice({ open: () => new Promise(() => {}), timeoutMs: 1_000 });
    void boot.then(() => {
      ended = true;
    });
    await idle();
    await vi.advanceTimersByTimeAsync(1_000);
    await until(() => ended, 'the start ended');
    expect(await boot).toBeNull();
    expect(await held()).toEqual(FULL);
  });

  it('interrupted after its first transaction, the wipe is found again at the next start', async () => {
    await seed(A);
    const open = vi.fn(async () => {
      throw apiError('FORBIDDEN', 403);
    });
    // The page is closed: no later transaction, and no last resort.
    const real = IDBDatabase.prototype.transaction;
    let wipes = 0;
    vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
      this: IDBDatabase,
      ...args: Parameters<typeof real>
    ) {
      if (args[1] === 'readwrite' && ++wipes > 1) throw new DOMException('no', 'AbortError');
      return real.apply(this, args);
    });
    vi.spyOn(indexedDB, 'deleteDatabase').mockImplementation(() => {
      throw new DOMException('no', 'UnknownError');
    });
    expect(await bootDevice({ open })).toBeNull();
    vi.restoreAllMocks();
    // What opens without the server went first; the profile row makes the next start ask again.
    expect(await held()).toEqual({ ...WAITING, copy: FULL.copy });
    open.mockClear();
    open.mockRejectedValue(apiError('FORBIDDEN', 403));
    expect(await bootDevice({ open })).toBeNull();
    expect(open).toHaveBeenCalledTimes(1);
    expect(await held()).toEqual(WAITING);
  });

  it('for every profile of the address: each keeps its queue and its grant, nothing else', async () => {
    await seed(A);
    await seed(B);
    await wipeOnRefusal();
    for (const [name, who] of [
      [NAME, A],
      [OTHER, B],
    ] as const) {
      // T13A's copies are its own rule's.
      expect(await held(name)).toEqual({ ...WAITING, copy: 2 });
      const grant = await loadGrant(name);
      expect(grant?.deviceId).toBe(`dev-${who.userId}`);
      const key = grant?.key as CryptoKey;
      const items = await idbQueueStorage({ profile: name, key }).load();
      expect(items.map((item) => item.recordId)).toEqual(['new-1', 'new-2']);
    }
  });
});

describe('an answer under the session of somebody who signed in in another tab', () => {
  it.each<[string, unknown]>([
    ['unknown', null],
    ['NOT_FOUND', apiError('NOT_FOUND', 404)],
  ])('%s: the stores of this profile stay as they are', async (_name, error) => {
    await seed(A);
    const { binding } = await start('offline');
    const before = await rawStores();
    session = { ...B };
    failCheck = error;
    await expect(binding.recheckAll()).rejects.toThrow();
    await quiet();
    expect(checks).toBeGreaterThan(0);
    expect(await rawStores()).toEqual(before);
    expect(binding.queue.items()).toHaveLength(2);
  });

  it('a download stores nothing, and a policy deletes nothing', async () => {
    await seed(A, 0);
    const { binding } = await start('offline');
    await wipeOnPermissions(NAME);
    onList = () => {
      session = { ...B };
    };
    await binding.syncNow().catch(() => undefined);
    expect(lists).toBe(1);
    await quiet();
    expect((await held()).sets).toBe(0);

    // Back, with the set stored; then the policy is read under B, whose own has no set.
    session = { ...A };
    onList = () => undefined;
    expect((await binding.syncNow()).downloaded).toEqual([TYPE]);
    const theirs = async (): Promise<WorkingSetPolicy> => {
      session = { ...B };
      return { eligible: true, workingSets: [] };
    };
    await binding.stop();
    const again = await start('offline', { policy: theirs });
    await expect(again.binding.syncNow()).rejects.toThrow();
    expect((await held()).sets).toBe(2);
  });

  it('a re-check that was answered before the sign-in renews and stores nothing', async () => {
    await seed(A, 0);
    const { binding } = await start('offline');
    const before = await rawStores();
    grant = () => {
      session = { ...B };
      return grantOf('active');
    };
    await expect(binding.recheckAll()).rejects.toThrow();
    expect(await rawStores()).toEqual(before);
  });
});

describe('a rate limit', () => {
  it.each(['RATE_LIMITED', 'TENANT_BUSY'])('%s on offline.check wipes nothing', async (code) => {
    await seed(A);
    failCheck = apiError(code, 429);
    const { binding } = await start();
    await vi.advanceTimersByTimeAsync(MINUTE);
    await expect(binding.recheckAll()).rejects.toThrow(code);
    await quiet();
    expect(checks).toBeGreaterThan(1);
    expect(await held()).toEqual(FULL);
    expect(sent).toEqual([]);
  });

  it.each(['RATE_LIMITED', 'TENANT_BUSY'])('%s on device.open wipes nothing', async (code) => {
    await seed(A);
    const open = async () => {
      throw apiError(code, 429);
    };
    expect(await bootDevice({ open })).toBeNull();
    expect(await held()).toEqual(FULL);
  });
});

describe('when IndexedDB fails the wipe', () => {
  it('revoked by an admin: no unsent change is shown, and a later start shows nothing', async () => {
    await seed(A);
    const { binding } = await start('offline');
    expect(binding.queue.items()).toHaveLength(2);
    const real = IDBDatabase.prototype.transaction;
    // Only what touches the copy fails: the grant can still be written.
    vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
      this: IDBDatabase,
      ...args: Parameters<typeof real>
    ) {
      if (args[1] === 'readwrite' && [args[0]].flat().includes('entries')) {
        throw new DOMException('closing', 'InvalidStateError');
      }
      return real.apply(this, args);
    });
    const refused = vi.spyOn(indexedDB, 'deleteDatabase').mockImplementation(() => {
      throw new DOMException('no', 'UnknownError');
    });
    grant = () => grantOf('revoked', 'admin');
    await binding.recheckAll();
    await until(() => refused.mock.calls.length > 0, 'the last resort failed');
    await quiet();
    expect((await held()).queue).toBe(2);
    expect(binding.queue.items()).toEqual([]);
    // The page is closed before a later try.
    await binding.stop();
    const { stamp } = (await loadGrant(NAME)) as NonNullable<Awaited<ReturnType<typeof loadGrant>>>;
    expect(windowOpen(stamp, Date.now())).toBe(false);
    expect(sent).toEqual([]);
  });

  it.each<[string, () => Grant]>([
    ['revoked by an admin', () => grantOf('revoked', 'admin')],
    ['unknown', () => grantOf('unknown')],
  ])(
    '%s, and the last resort fails too: nothing is shown, and it is wiped again',
    async (_name, answer) => {
      await seed(A, 0);
      const { binding } = await start('offline');
      expect(binding.source.open()).toBe(true);
      expect(await binding.source.workingSet(TYPE)).toHaveLength(2);
      const told = vi.fn();
      binding.subscribe(told);
      const real = IDBDatabase.prototype.transaction;
      vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
        this: IDBDatabase,
        ...args: Parameters<typeof real>
      ) {
        if (args[1] === 'readwrite') throw new DOMException('closing', 'InvalidStateError');
        return real.apply(this, args);
      });
      const refused = vi.spyOn(indexedDB, 'deleteDatabase').mockImplementation(() => {
        throw new DOMException('no', 'UnknownError');
      });
      grant = answer;
      await expect(binding.recheckAll()).resolves.toMatchObject({
        grant: { state: grant().state },
      });
      await until(() => refused.mock.calls.length > 0, 'the last resort failed');
      // Still on the device, and shown to nobody.
      expect((await held()).sets).toBe(2);
      expect(told).toHaveBeenCalled();
      expect(binding.source.open()).toBe(false);
      expect(await binding.source.workingSet(TYPE)).toBeNull();
      vi.restoreAllMocks();
      await vi.advanceTimersByTimeAsync(MINUTE);
      await until(async () => (await held()).sets === 0, 'wiped by a later try');
      await quiet();
      expect(await held()).toEqual(NOTHING);
    },
  );

  it.each<[string, () => Promise<void>]>([
    ['sign-out', wipeOnSignOut],
    ['UNAUTHENTICATED', wipeOnUnauthenticated],
    ['a new permissionsVersion', () => wipeOnPermissions(NAME)],
    ['another user', () => wipeOtherProfiles(OTHER, NOW)],
  ])('%s: the whole database goes, the queue too', async (_name, wipe) => {
    await seed(A);
    const real = IDBDatabase.prototype.transaction;
    const refused = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
      this: IDBDatabase,
      ...args: Parameters<typeof real>
    ) {
      if (args[1] === 'readwrite') throw new DOMException('closing', 'InvalidStateError');
      return real.apply(this, args);
    });
    await wipe();
    refused.mockRestore();
    expect(await rawStores()).toEqual({});
  });
});
