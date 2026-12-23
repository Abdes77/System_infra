// How the working sets stay fresh and the window is renewed (T21CS08a, docs/design/part-21.md 2.5,
// 2.6, 2.8; Q21.43): the start re-check and first download, the change feed, the timers, the data
// saver and the end, through `startOffline` against a fake server, on fake-indexeddb and a fake
// clock. The feed is the runtime's own answer handler (`createFeedAnswers`).
import type { RecordRow } from '@erp/records/model';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFeedAnswers, type FeedAnswer } from '../../src/data/feed.ts';
import { ME_KEY } from '../../src/data/keys.ts';
import {
  type Connection,
  type ConnectionState,
  createWorkingSets,
  DEVICE_DB,
  enrollDevice,
  forgetGrant,
  loadGrant,
  type OfflineCheckAnswer,
  unwrapDeviceKey,
  type WorkingSet,
  type WorkingSetApi,
  type WorkingSetPolicy,
  type WorkingSets,
  type WorkingSetType,
} from '../../src/index.ts';
import {
  type OfflineApi,
  type OfflineBinding,
  type StartOfflineOptions,
  startOffline,
} from '../../src/offline-app/binding.ts';
import {
  WORKSET_DOWNLOAD_MS,
  WORKSET_RECHECK_MS,
  WORKSET_RESYNC_MIN_MS,
} from '../../src/offline-app/workset.ts';
import { rawKey, rawStores } from '../device/fake-idb.ts';

const USER = '0193b0aa-0000-7000-8000-000000000001';
const PROFILE = { tenantId: 'ten', userId: USER };
const NAME = `ten:${USER}`;
const OTHER = 'ten:other';
const NOW = Date.UTC(2026, 11, 22, 9, 0, 0);
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const OFF_VALUE = 'value-that-stays-off-the-device';

// ---------- time ----------

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
/** Taken before the clock is faked. */
const realTimeout = globalThis.setTimeout;

/** Lets IndexedDB and Web Crypto (real time) work until `check` holds; the fake clock stands. */
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 4_000; i += 1) {
    if (check()) return;
    if (i < 1_000) await turn();
    else await new Promise<void>((resolve) => realTimeout(resolve, 2));
  }
  throw new Error(`never: ${what}`);
}

async function ended<T>(promise: Promise<T>): Promise<T> {
  let over = false;
  const mark = () => {
    over = true;
  };
  promise.then(mark, mark);
  await until(() => over, 'the promise settled');
  return promise;
}

/** A call the server just took has reached its gate, and hangs there when it is shut. */
async function atGate(): Promise<void> {
  for (let i = 0; i < 3; i += 1) await turn();
}

/** Everything that is going to happen now has happened: no call and no key work for a while. */
async function quiet(): Promise<void> {
  let before = -1;
  for (let still = 0; still < 200; ) {
    await turn();
    const work = server.checks.length + server.lists.length + cryptoCalls;
    still = work === before && server.waiting === 0 && cryptoRunning === 0 ? still + 1 : 0;
    before = work;
  }
}

async function pass(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await quiet();
}

let cryptoCalls = 0;
/** Web Crypto works outside the event loop, in real time. */
let cryptoRunning = 0;

// ---------- the server ----------

type CheckInput = Parameters<NonNullable<OfflineApi['offline']>['check']>[0];

function row(typeId: string, n: number, extra: Partial<RecordRow> = {}): RecordRow {
  return {
    id: `${typeId}-${String(n).padStart(4, '0')}`,
    typeId,
    ownerId: USER,
    createdAt: new Date(NOW - DAY).toISOString(),
    createdBy: USER,
    updatedAt: new Date(NOW - DAY + n * 1000).toISOString(),
    updatedBy: USER,
    version: 1,
    values: { name: `row ${n}`, secret: OFF_VALUE },
    ...extra,
  };
}

function makeServer() {
  const state = {
    rows: new Map<string, RecordRow>(),
    types: ['t', 'x'].map(
      (typeId): WorkingSetType => ({ typeId, digest: 'd1', offDevice: ['secret'] }),
    ),
    grant: 'active' as OfflineCheckAnswer['grant']['state'],
    checks: [] as CheckInput[],
    /** The type each first page of a download asked for. */
    lists: [] as string[],
    policies: 0,
    running: 0,
    /** The most checks under way at once. */
    most: 0,
    waiting: 0,
    failCheck: null as unknown,
    failList: null as unknown,
    /** Held calls wait for it. */
    gate: null as Promise<void> | null,
    listGate: null as Promise<void> | null,
    put(...rows: RecordRow[]) {
      for (const r of rows) state.rows.set(r.id, r);
    },
    change(id: string, extra: Partial<RecordRow> = {}) {
      const old = state.rows.get(id) as RecordRow;
      const updatedAt = new Date(NOW + state.rows.size).toISOString();
      state.rows.set(id, { ...old, version: old.version + 1, updatedAt, ...extra });
    },
    async check(input: CheckInput): Promise<OfflineCheckAnswer> {
      state.checks.push(structuredClone(input));
      state.running += 1;
      state.most = Math.max(state.most, state.running);
      state.waiting += 1;
      await turn();
      await state.gate;
      state.waiting -= 1;
      state.running -= 1;
      if (state.failCheck) throw state.failCheck;
      const active = state.grant === 'active';
      const answer: OfflineCheckAnswer = {
        grant: {
          state: state.grant,
          reason: state.grant === 'revoked' ? 'admin' : null,
          until: active ? new Date(Date.now() + 3 * DAY).toISOString() : null,
          maxDays: 3,
        },
        permissionsVersion: 7,
        configVersion: 8,
        types: active ? structuredClone(state.types) : [],
        same: [],
        changed: [],
        checkedAt: new Date(Date.now()).toISOString(),
      };
      if (!active) return answer;
      for (const { typeId, id, version } of input.items) {
        const now = state.rows.get(id);
        if (!now || !state.types.some((t) => t.typeId === typeId)) continue;
        if (now.version === version) answer.same.push({ typeId, ids: [id] });
        else answer.changed.push(structuredClone(now));
      }
      return answer;
    },
    list: (async (input: { typeId: string; limit?: number; cursor?: string }) => {
      if (!input.cursor) state.lists.push(input.typeId);
      state.waiting += 1;
      await turn();
      await state.listGate;
      state.waiting -= 1;
      if (state.failList) throw state.failList;
      const all = [...state.rows.values()]
        .filter((r) => r.typeId === input.typeId)
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
      const from = Number(input.cursor ?? 0);
      const to = from + (input.limit ?? 50);
      return {
        rows: structuredClone(all.slice(from, to)),
        nextCursor: to < all.length ? `${to}` : null,
      };
    }) as unknown as WorkingSetApi['records']['list'],
  };
  return state;
}

let server: ReturnType<typeof makeServer>;
let policy: WorkingSetPolicy;

const MINE: WorkingSet['filter'] = {
  v: 1,
  root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
};

const set = (typeId: string, maxRows = 2000, filter: WorkingSet['filter'] = null): WorkingSet => ({
  typeId,
  filter,
  maxRows,
});

// ---------- the device ----------

let sets: WorkingSets;
let offlineKey: CryptoKey;
let client: QueryClient;
let opened: OfflineBinding[];

function fakeConnection() {
  const listeners = new Set<(state: ConnectionState) => void>();
  let current: ConnectionState = 'online';
  const connection: Connection = {
    state: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    reportFailure: () => {},
    reportAnswer: () => {},
    stop: () => {},
  };
  return {
    ...connection,
    set(next: ConnectionState) {
      current = next;
      for (const listener of [...listeners]) listener(next);
    },
  };
}

const withFeed = (features: string[] = ['changes.feed'], userId = USER) =>
  client.setQueryData(ME_KEY, { tenant: { id: 'ten' }, user: { id: userId }, features });

async function start(over: Partial<StartOfflineOptions> = {}) {
  const connection = fakeConnection();
  const onGrant = vi.fn();
  const api = {
    records: {},
    me: { get: async () => ({ tenant: { id: 'ten' }, user: { id: USER } }) },
    offline: { check: server.check },
  } as unknown as OfflineApi;
  const binding = await ended(
    startOffline({
      api,
      client: () => client,
      connection,
      profile: PROFILE,
      offlineKey,
      recordTypes: () => ['t', 'x'].map((id) => ({ id, key: id, fields: [] }) as never),
      workingSets: sets,
      policy: async () => {
        server.policies += 1;
        return policy;
      },
      onGrant,
      onAuth: () => {},
      onRefresh: () => {},
      ...over,
    }),
  );
  opened.push(binding);
  return { binding, connection, onGrant };
}

/** Started, with what the start does behind it; the counts begin anew. */
async function started(over: Partial<StartOfflineOptions> = {}) {
  const tab = await start(over);
  await quiet();
  forget();
  return tab;
}

function forget(): void {
  server.checks.length = 0;
  server.lists.length = 0;
}

function feed(answer: Partial<FeedAnswer>, tenantId = 'ten'): void {
  const answers = createFeedAnswers({ client, tenantId, onVersions: () => {} });
  answers.handle({
    cursor: 'c',
    reset: false,
    all: false,
    types: [],
    subjects: [],
    permissionsVersion: 7,
    configVersion: 8,
    pollSeconds: 15,
    ...answer,
  });
  answers.stop();
}

const named = (typeId: string, ids: string[], partial = false) => ({ typeId, ids, partial });

const idsOf = async (typeId = 't') => (await ended(sets.rows(typeId)))?.map((r) => r.id);
const windowEnd = async () => (await ended(loadGrant(NAME)))?.stamp.until;
const at = (ms: number) => new Date(NOW + ms).toISOString();

/** The browser's word on the connection's cost. */
function connectionInfo(info: { saveData?: boolean; effectiveType?: string } | undefined): void {
  Object.defineProperty(globalThis.navigator, 'connection', { configurable: true, value: info });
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
  cryptoCalls = 0;
  cryptoRunning = 0;
  for (const name of ['encrypt', 'decrypt', 'digest', 'importKey']) {
    const method = name as 'encrypt';
    const real = crypto.subtle[method].bind(crypto.subtle);
    vi.spyOn(crypto.subtle, method).mockImplementation((...args) => {
      cryptoCalls += 1;
      cryptoRunning += 1;
      const over = () => {
        cryptoRunning -= 1;
      };
      const run = real(...args);
      run.then(over, over);
      return run;
    });
  }
  server = makeServer();
  policy = { eligible: true, workingSets: [set('t')] };
  // The runtime keeps `me` on screen; here nothing does.
  client = new QueryClient({ defaultOptions: { queries: { gcTime: Number.POSITIVE_INFINITY } } });
  opened = [];
  const enroll = async () => ({ deviceId: 'dev', until: at(DAY), maxDays: 3 });
  const me = { user: { id: USER }, tenant: { id: 'ten' }, permissionsVersion: 3, configVersion: 5 };
  const grant = await ended(enrollDevice({ offline: { enroll } }, 'test', me, rawKey().raw));
  offlineKey = grant.key;
  sets = await setsOf(NAME);
});

async function setsOf(profile: string): Promise<WorkingSets> {
  const deviceKey = (await ended(unwrapDeviceKey(NAME))) as CryptoKey;
  const api: WorkingSetApi = { records: { list: server.list } };
  return createWorkingSets({ api, profile, deviceKey, now: Date.now });
}

afterEach(async () => {
  for (const binding of opened) await ended(binding.stop());
  await quiet();
  connectionInfo(undefined);
  client.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Rows 1 to `count` of `t` on the server and on the device, with the type as it is now. */
async function stored(count: number): Promise<void> {
  server.put(...Array.from({ length: count }, (_, n) => row('t', n + 1)));
  await ended(sets.syncAll(policy, server.types));
  forget();
}

// ---------------------------------------------------------------------------------------------

describe('the start', () => {
  it('re-checks every row in slices of 500, one at a time, then downloads what the policy asks', async () => {
    await stored(1_200);
    policy = { eligible: true, workingSets: [set('t'), set('x')] };
    server.put(row('x', 1));
    const { binding } = await begun();
    expect(server.checks.map((c) => c.items.length)).toEqual([500, 500, 200]);
    expect(server.checks.every((c) => c.deviceId === 'dev')).toBe(true);
    expect(new Set(server.checks.flatMap((c) => c.items.map((i) => i.id))).size).toBe(1_200);
    expect(server.most).toBe(1);
    // `t` is as it was; only the new set is downloaded.
    expect(server.lists).toEqual(['x']);
    expect(await idsOf('t')).toHaveLength(1_200);
    expect(await windowEnd()).toBe(at(3 * DAY));
    // Served to the runtime's reads while the window is open.
    expect(await ended(binding.source.workingSet('x'))).toEqual([
      { ...row('x', 1), values: { name: 'row 1' } },
    ]);
    expect(await ended(binding.source.workingSet('none'))).toBeNull();
    vi.setSystemTime(NOW + 3 * DAY);
    expect(await ended(binding.source.workingSet('x'))).toBeNull();
  });

  /** The start with its calls still counted. */
  async function begun() {
    const tab = await start();
    await quiet();
    return tab;
  }

  it('with nothing stored one call without items renews the window', async () => {
    policy = { eligible: true, workingSets: [] };
    await begun();
    expect(server.checks).toEqual([{ deviceId: 'dev', items: [] }]);
    expect(server.lists).toEqual([]);
    expect((await ended(loadGrant(NAME)))?.stamp).toMatchObject({
      until: at(3 * DAY),
      checkedAt: at(0),
      permissionsVersion: 7,
      configVersion: 8,
    });
  });

  it('replaces changed rows, drops what the server does not give back, touches no other profile', async () => {
    const others = await setsOf(OTHER);
    await stored(5);
    await ended(others.syncAll(policy, server.types));
    const before = await ended(others.rows('t'));
    server.change('t-0002', { values: { name: 'new', secret: OFF_VALUE } });
    server.rows.delete('t-0004');
    const { binding } = await begun();
    expect(await idsOf()).toEqual(['t-0002', 't-0005', 't-0003', 't-0001']);
    const [first] = (await ended(sets.rows('t'))) ?? [];
    expect(first).toMatchObject({ version: 2, values: { name: 'new' } });
    expect(first?.values).not.toHaveProperty('secret');
    expect(await ended(others.rows('t'))).toEqual(before);

    // A row the user may no longer read leaves the store also when nothing else changed.
    server.rows.delete('t-0005');
    await ended(binding.recheckAll());
    expect(await idsOf()).toEqual(['t-0002', 't-0003', 't-0001']);
    expect((await ended(sets.manifest('t')))?.ids).toHaveLength(3);
  });

  it('downloads a type again whose digest changed; without a download its old rows are gone', async () => {
    await stored(3);
    server.types = server.types.map((t) => ({ ...t, digest: 'd2' }));
    server.failList = new Error('no network');
    const { binding } = await begun();
    // The old rows may hold a field that is hidden now.
    expect(await ended(sets.manifest('t'))).toBeNull();
    server.failList = null;
    await ended(binding.syncNow());
    expect(await ended(sets.manifest('t'))).toMatchObject({ digest: 'd2' });
    expect(await idsOf()).toHaveLength(3);

    // A type the user no longer reads is deleted.
    server.types = [];
    await ended(binding.recheckAll());
    expect(await ended(sets.typeIds())).toEqual([]);
  });

  it('downloads a set again that is a day old', async () => {
    await stored(2);
    server.put(row('t', 9));
    vi.setSystemTime(NOW + DAY);
    await begun();
    expect(server.lists).toEqual(['t']);
    expect(await idsOf()).toEqual(['t-0009', 't-0002', 't-0001']);
  });

  it('a revoked grant reaches onGrant, stops everything and renews nothing', async () => {
    await stored(700);
    server.grant = 'revoked';
    policy = { eligible: true, workingSets: [set('t'), set('x')] };
    const { onGrant, binding } = await start();
    await quiet();
    expect(onGrant.mock.calls).toEqual([
      [{ state: 'revoked', reason: 'admin', until: null, maxDays: 3 }],
    ]);
    expect(server.checks).toHaveLength(1);
    feed({ types: [named('t', ['t-0001'], true)] });
    await pass(DAY + MINUTE);
    expect([server.checks.length, server.lists.length]).toEqual([1, 0]);
    expect(await windowEnd()).toBe(at(DAY));

    // A new enrolment: `syncNow` renews and downloads.
    server.grant = 'active';
    const done = await ended(binding.syncNow());
    expect([done.downloaded.sort(), done.failed]).toEqual([['t', 'x'], []]);
    expect(await windowEnd()).toBe(new Date(Date.now() + 3 * DAY).toISOString());
  });

  it('syncNow after an enrolment downloads at once', async () => {
    policy = { eligible: false, workingSets: [] };
    const { binding } = await started();
    policy = { eligible: true, workingSets: [set('t')] };
    server.put(row('t', 1));
    expect(await ended(binding.syncNow())).toEqual({ downloaded: ['t'], deleted: [], failed: [] });
    expect(server.checks).toHaveLength(1);
    expect(await idsOf()).toEqual(['t-0001']);
  });

  it('a failed check renews nothing, keeps the rows and is made up when the connection returns', async () => {
    await stored(3);
    server.failCheck = new Error('no network');
    const { connection, binding } = await start();
    await quiet();
    expect(server.lists).toEqual([]);
    expect(await windowEnd()).toBe(at(DAY));
    expect(await idsOf()).toHaveLength(3);
    await expect(ended(binding.recheckAll())).rejects.toThrow('no network');

    connection.set('offline');
    server.failCheck = null;
    forget();
    await pass(WORKSET_RECHECK_MS);
    expect(server.checks).toEqual([]);
    connection.set('online');
    await quiet();
    expect(server.checks).toHaveLength(1);
    expect(await windowEnd()).toBe(new Date(Date.now() + 3 * DAY).toISOString());
  });

  it('a check without an answer for a minute has failed, and the next one is asked', async () => {
    await stored(1);
    server.gate = new Promise(() => {});
    const { binding } = await start();
    await until(() => server.running === 1, 'the check is under way');
    await atGate();
    const next = binding.recheckAll();
    server.gate = null;
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect((await ended(next)).grant?.state).toBe('active');
    expect(server.checks).toHaveLength(2);
    server.waiting = 0;
  });

  it('a download without an answer for a minute has failed, and the next one runs', async () => {
    server.put(row('t', 1));
    server.listGate = new Promise(() => {});
    const { binding } = await start();
    await until(() => server.lists.length === 1, 't is being downloaded');
    await atGate();
    const next = binding.syncNow();
    server.listGate = null;
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(await ended(next)).toEqual({ downloaded: ['t'], deleted: [], failed: [] });
    expect(await idsOf()).toEqual(['t-0001']);

    // `stop()` does not wait for one, and leaves no timer of it.
    server.listGate = new Promise(() => {});
    server.types = server.types.map((t) => ({ ...t, digest: 'd2' }));
    const last = binding.syncNow();
    last.catch(() => {});
    await until(() => server.lists.length === 3, 't is downloaded again');
    await atGate();
    await ended(binding.stop());
    await ended(last.catch(() => {}));
    expect(vi.getTimerCount()).toBe(0);
    server.waiting = 0;
  });

  it('a policy that is not answered has failed, and the next one is asked', async () => {
    server.put(row('t', 1));
    let answers = false;
    const { binding } = await start({
      policy: () => {
        server.policies += 1;
        return answers ? Promise.resolve(policy) : new Promise(() => {});
      },
    });
    await until(() => server.policies === 1, 'the policy was asked');
    const next = binding.syncNow();
    answers = true;
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect((await ended(next)).downloaded).toEqual(['t']);
  });

  it('a device whose grant went during the check downloads nothing', async () => {
    let open = () => {};
    server.gate = new Promise((resolve) => {
      open = resolve;
    });
    const { onGrant } = await start();
    await until(() => server.running === 1, 'the check is under way');
    await ended(forgetGrant(NAME));
    open();
    await quiet();
    expect([server.policies, server.lists.length]).toEqual([0, 0]);
    expect(onGrant).not.toHaveBeenCalled();
  });

  it('asks nothing while the page knows that somebody else is signed in', async () => {
    await stored(2);
    withFeed(['changes.feed'], 'other');
    const { binding } = await start();
    await quiet();
    feed({ all: true });
    await quiet();
    await expect(ended(binding.recheckAll())).rejects.toMatchObject({ code: 'OFFLINE' });
    expect([server.checks.length, server.lists.length, server.policies]).toEqual([0, 0, 0]);
  });
});

describe('the change feed', () => {
  it('checks the listed ids: known by version, unknown ones kept only when the filter holds', async () => {
    policy = { eligible: true, workingSets: [set('t', 4, MINE)] };
    await stored(4);
    withFeed();
    await started();
    const before = await windowEnd();
    await pass(MINUTE);
    server.change('t-0003');
    server.rows.delete('t-0002');
    server.put(row('t', 50), row('t', 51, { ownerId: 'somebody' }), row('t', 52), row('x', 1));
    const ids = ['t-0003', 't-0002', 't-0050', 't-0051', 't-0052', 't-0099'];
    feed({ types: [named('t', ids), named('x', ['x-0001'])] });
    await quiet();
    const item = (id: string, version: number) => ({ typeId: 't', id, version });
    expect(server.checks).toEqual([
      {
        deviceId: 'dev',
        items: [
          ...ids.slice(0, 2).map((id) => item(id, 1)),
          ...ids.slice(2).map((id) => item(id, 0)),
        ],
      },
    ]);
    expect(server.lists).toEqual([]);
    // The four newest: 0001 went for the row limit, 0002 because the server did not give it back.
    expect(await idsOf()).toEqual(['t-0003', 't-0052', 't-0050', 't-0004']);
    // Only the full re-check renews the window.
    expect(await windowEnd()).toBe(before);

    // Of another tenant's feed nothing is heard.
    forget();
    feed({ types: [named('t', ['t-0004'])] }, 'another');
    await quiet();
    expect(server.checks).toEqual([]);
  });

  it.each([
    ['partial', { types: [named('t', [], true)] }],
    ['all', { all: true }],
    ['reset', { reset: true }],
  ])('%s downloads the type again, at most once in five minutes', async (_name, answer) => {
    await stored(2);
    withFeed();
    await started();
    await pass(WORKSET_RESYNC_MIN_MS);
    forget();
    server.put(row('t', 9));
    feed(answer);
    await quiet();
    expect(server.lists).toEqual(['t']);
    expect(await idsOf()).toEqual(['t-0009', 't-0002', 't-0001']);

    // Heard twice more within the five minutes: one download, at the mark.
    server.put(row('t', 10));
    await pass(MINUTE);
    feed(answer);
    await pass(MINUTE);
    feed(answer);
    await pass(WORKSET_RESYNC_MIN_MS - 2 * MINUTE - 1_000);
    expect(server.lists).toEqual(['t']);
    await pass(1_000);
    expect(server.lists).toEqual(['t', 't']);
    expect(await idsOf()).toEqual(['t-0010', 't-0009', 't-0002', 't-0001']);
    await pass(2 * WORKSET_RESYNC_MIN_MS);
    expect(server.lists).toHaveLength(2);
  });

  it('a download at the mark knows the off-device fields of then', async () => {
    await stored(2);
    withFeed();
    await started();
    feed({ types: [named('t', [], true)] });
    await quiet();
    expect(server.lists).toEqual([]);
    server.types = server.types.map((t) => ({ ...t, offDevice: ['name', 'secret'] }));
    await pass(WORKSET_RESYNC_MIN_MS);
    expect((await ended(sets.rows('t')))?.map((r) => r.values)).toEqual([{}, {}]);
  });

  it('what a failed check of the feed missed comes with the next download', async () => {
    await stored(1);
    withFeed();
    const { connection } = await started();
    await pass(MINUTE);
    server.put(row('t', 9));
    server.failCheck = new Error('no network');
    feed({ types: [named('t', ['t-0009'])] });
    await quiet();
    server.failCheck = null;
    connection.set('online');
    await quiet();
    expect(await idsOf()).toEqual(['t-0009', 't-0001']);
  });

  it('a row that changes during the first download is on the device after it', async () => {
    server.put(row('t', 1), row('t', 2));
    withFeed();
    let open = () => {};
    server.listGate = new Promise((resolve) => {
      open = resolve;
    });
    await start();
    await until(() => server.lists.length === 1, 't is being downloaded');
    const old = structuredClone(server.rows);
    server.change('t-0001');
    server.put(row('t', 9));
    const after = server.rows;
    feed({ types: [named('t', ['t-0001', 't-0009'])] });
    await until(() => server.checks.length === 2, 'the feed asked');
    await turn();
    // The page was read before the changes.
    server.rows = old;
    open();
    server.listGate = null;
    await quiet();
    server.rows = after;
    const rows = await ended(sets.rows('t'));
    expect(rows?.map((r) => [r.id, r.version])).toEqual([
      ['t-0001', 2],
      ['t-0009', 1],
      ['t-0002', 1],
    ]);
  });

  /** `change` happens while `t` is downloaded and is told by the feed; the page was read before. */
  async function duringDownload(ids: string[], change: () => void): Promise<void> {
    await until(() => server.lists.length === 1, 't is being downloaded');
    await atGate();
    const old = structuredClone(server.rows);
    const asked = server.checks.length;
    change();
    const after = server.rows;
    feed({ types: [named('t', ids)] });
    await until(() => server.checks.length === asked + 1 && server.running === 0, 'the feed asked');
    server.rows = old;
    openList();
    server.listGate = null;
    await quiet();
    server.rows = after;
  }
  let openList = () => {};
  function holdList(): void {
    server.listGate = new Promise((resolve) => {
      openList = resolve;
    });
  }

  it('a row that changes while a set of a changed type is downloaded again is on the device', async () => {
    await stored(2);
    withFeed();
    const { binding } = await started();
    server.types = server.types.map((t) => ({ ...t, digest: 'd2' }));
    holdList();
    const checked = binding.recheckAll();
    await duringDownload(['t-0001', 't-0009'], () => {
      server.change('t-0001');
      server.put(row('t', 9));
    });
    await ended(checked);
    expect((await ended(sets.rows('t')))?.map((r) => [r.id, r.version])).toEqual([
      ['t-0001', 2],
      ['t-0009', 1],
      ['t-0002', 1],
    ]);
  });

  it('a row that leaves the filter during the first download is not kept as it was', async () => {
    policy = { eligible: true, workingSets: [set('t', 2000, MINE)] };
    server.put(row('t', 1), row('t', 2));
    withFeed();
    holdList();
    await start();
    await duringDownload(['t-0001'], () => server.change('t-0001', { ownerId: 'somebody' }));
    expect(await idsOf()).toEqual(['t-0002']);
  });

  it('offline.device re-checks at once, also during a download, which then stores nothing', async () => {
    policy = { eligible: true, workingSets: [set('t'), set('x')] };
    await stored(2);
    server.put(row('x', 1));
    await ended(sets.remove('x'));
    withFeed();
    let open = () => {};
    server.listGate = new Promise((resolve) => {
      open = resolve;
    });
    const { onGrant } = await start();
    await until(() => server.lists.length === 1, 'x is being downloaded');
    forget();
    server.grant = 'revoked';
    feed({ subjects: ['offline.device'] });
    await until(() => onGrant.mock.calls.length === 1, 'the revocation was heard');
    expect(server.checks).toHaveLength(1);
    open();
    server.listGate = null;
    await quiet();
    expect(await ended(sets.typeIds())).toEqual(['t']);
    expect(server.lists).toEqual([]);
  });
});

describe('the device’s own changes', () => {
  it('what the server took is on the device a second later, a removed record is not', async () => {
    server.put(row('t', 1), row('t', 2));
    policy = { eligible: true, workingSets: [set('t', 2000, MINE)] };
    await ended(sets.syncAll(policy, server.types));
    withFeed();
    const answered = async (input: { id: string; typeId: string }) => {
      const now = server.rows.get(input.id);
      server.put({ ...(now ?? row(input.typeId, 9)), id: input.id, version: 2 });
      return structuredClone(server.rows.get(input.id));
    };
    const { binding } = await started({
      api: {
        records: {
          create: answered,
          update: answered,
          remove: async ({ id }: { id: string }) => void server.rows.delete(id),
        },
        me: { get: async () => ({ tenant: { id: 'ten' }, user: { id: USER } }) },
        offline: { check: server.check },
      } as unknown as OfflineApi,
    });
    const change = { typeId: 't', base: 1, values: { name: 'mine' } };
    for (const submitted of [
      { ...change, kind: 'update' as const, recordId: 't-0001' },
      { ...change, kind: 'create' as const, recordId: 't-new' },
      { kind: 'remove' as const, typeId: 't', recordId: 't-0002', base: 1 },
    ]) {
      const done = binding.writes?.submit(submitted);
      await quiet();
      expect(await done).toMatchObject({ kind: 'applied' });
    }
    const before = server.checks.length;
    await pass(1000);
    // One question for all three.
    expect(server.checks.slice(before).map((c) => c.items.length)).toEqual([3]);
    const kept = (await ended(sets.rows('t'))) ?? [];
    expect(kept.map((r) => [r.id, r.version]).sort()).toEqual([
      ['t-0001', 2],
      ['t-new', 2],
    ]);
    expect(server.lists).toEqual([]);
  });
});

describe('the clock', () => {
  it('without the feed everything is re-checked every 30 minutes, with it not', async () => {
    await stored(2);
    await started();
    await pass(WORKSET_RECHECK_MS - 1);
    expect(server.checks).toHaveLength(0);
    await pass(1);
    expect(server.checks.map((c) => c.items.length)).toEqual([2]);
    expect(await windowEnd()).toBe(new Date(Date.now() + 3 * DAY).toISOString());
    await pass(WORKSET_RECHECK_MS);
    expect(server.checks).toHaveLength(2);
    withFeed();
    await pass(2 * WORKSET_RECHECK_MS);
    expect(server.checks).toHaveLength(2);
    expect(server.lists).toEqual([]);
  });

  it('each return of the connection re-checks everything, also when nothing is owed', async () => {
    await stored(2);
    withFeed();
    const { connection } = await started();
    connection.set('weak');
    connection.set('online');
    await quiet();
    expect(server.checks).toEqual([]);
    connection.set('offline');
    await pass(MINUTE);
    server.rows.delete('t-0002');
    connection.set('online');
    await quiet();
    expect(server.checks.map((c) => c.items.length)).toEqual([2]);
    expect(await idsOf()).toEqual(['t-0001']);
    // On a data saver only the grant is asked: a revocation is heard at the first answer there too.
    connectionInfo({ saveData: true });
    connection.set('offline');
    connection.set('weak');
    await quiet();
    expect(server.checks.map((c) => c.items.length)).toEqual([2, 0]);
    expect(server.lists).toEqual([]);
  });

  it('every 24 hours: a re-check, then a full download', async () => {
    await stored(2);
    withFeed();
    await started();
    await pass(WORKSET_DOWNLOAD_MS - 1);
    expect([server.checks.length, server.lists.length]).toEqual([0, 0]);
    server.put(row('t', 9));
    await pass(1);
    expect([server.checks.length, server.lists]).toEqual([1, ['t']]);
    expect(await idsOf()).toHaveLength(3);
    await pass(WORKSET_DOWNLOAD_MS);
    expect([server.checks.length, server.lists]).toEqual([2, ['t', 't']]);
  });

  it.each([{ saveData: true }, { effectiveType: '2g' }, { effectiveType: 'slow-2g' }])(
    'on %o the start and the daily download wait for syncNow; the feed still runs',
    async (info) => {
      connectionInfo(info);
      await stored(1);
      withFeed();
      const { binding } = await start();
      await quiet();
      expect(server.checks).toEqual([]);
      server.change('t-0001');
      feed({ types: [named('t', ['t-0001'])] });
      await quiet();
      expect(server.checks).toHaveLength(1);
      expect((await ended(sets.rows('t')))?.[0]?.version).toBe(2);
      await pass(WORKSET_DOWNLOAD_MS);
      expect([server.checks.length, server.lists.length]).toEqual([1, 0]);

      expect(await ended(binding.syncNow())).toMatchObject({ downloaded: ['t'] });
      expect([server.checks.length, server.lists.length]).toEqual([2, 1]);
      // Done: nothing is owed any more.
      await pass(WORKSET_RECHECK_MS);
      expect(server.checks).toHaveLength(2);
    },
  );

  it('stop() leaves no timer and no listener, and what was under way writes nothing', async () => {
    await stored(2);
    withFeed();
    const { binding, connection } = await started();
    feed({ types: [named('t', [], true)] });
    await quiet();
    expect(vi.getTimerCount()).toBeGreaterThan(2);
    let open = () => {};
    server.gate = new Promise((resolve) => {
      open = resolve;
    });
    server.change('t-0001');
    const under = binding.recheckAll();
    under.catch(() => {});
    await until(() => server.running === 1, 'the check is under way');
    await ended(binding.stop());
    const before = JSON.stringify(await ended(rawStores()));
    open();
    server.gate = null;
    await expect(ended(under)).rejects.toMatchObject({ code: 'OFFLINE' });
    expect(vi.getTimerCount()).toBe(0);
    forget();
    feed({ all: true });
    connection.set('online');
    await pass(WORKSET_DOWNLOAD_MS);
    expect([server.checks.length, server.lists.length]).toEqual([0, 0]);
    expect(JSON.stringify(await ended(rawStores()))).toBe(before);
  });
});
