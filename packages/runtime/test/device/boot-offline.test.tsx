// The start without a connection (T21CS09d, docs/design/part-21.md 2.5, 2.15; Q21.44): `bootOffline`
// and the option `offline` of `bootDevice`, over a store and a grant on an in-memory IndexedDB
// (fake-indexeddb). Timers are fake except `setImmediate`, which fake-indexeddb schedules with.
import type { RecordRow } from '@erp/records/model';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noteLocalAnswer, queryOf } from '../../src/data/cache.ts';
import { labelsKey, listKey, ME_KEY, recordKey } from '../../src/data/keys.ts';
import {
  BOOT_DEADLINE_MS,
  BOOT_HYDRATE_MS,
  BOOT_OPEN_TIMEOUT_MS,
  type BootDeviceOptions,
  bootDevice,
  bootOffline,
  createRuntimeQueryClient,
  type DeviceMe,
  type DeviceOpenAnswer,
  type DeviceProfileRow,
  type EntryKind,
  enrollDevice,
  forgetGrant,
  importDeviceKey,
  loadGrant,
  OFFLINE_CLOCK_BACK_MS,
  type OfflineBoot,
  type OfflineRuntime,
  openDeviceStore,
  PERSIST_INTERVAL_MS,
  pendingView,
  RuntimeDataProvider,
  saveStamp,
  wipeAllDeviceCopies,
  wrapDeviceKey,
} from '../../src/index.ts';
import { deferred, FakeApiError, fakeApi, meOf, Probe, row, titles } from '../data/helpers.tsx';
import { openRaw, putRaw, rawKey, rawRows } from './fake-idb.ts';

const TENANT = 't1';
const PROFILE = 't1:u1';
const OTHER = 't1:u9';
/** The session of the last `seed`: as on the server, a device key belongs to one store id. */
let STORE_ID = '';
let sessions = 0;
const TASK = 'task';
const DIGEST = 'digest-task-0001';
const BRANDING = { name: 'Acme', logoUrl: null, colors: { primary: '#123456' } };
const V = { permissionsVersion: 1, configVersion: 1 };
const V2 = { permissionsVersion: 2, configVersion: 1 };
const ME: DeviceMe = {
  ...meOf(),
  grants: {
    customize: false,
    manageMembers: false,
    'config.edit.pages': false,
    'config.edit.data': false,
    'config.edit.workflows': false,
    'config.edit.roles': false,
    'config.publish': false,
  },
  features: ['core', 'device.copy'],
};
const CONFIG_KEY = ['config'];
const CONFIG = { pages: ['home'], marker: 'stored-config' };
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);
const UNTIL = NOW + 3 * DAY;

const a = row('a', { title: 'A' });
const b = row('b', { title: 'B' });
const LIST = listKey(TENANT, { typeId: TASK });
const REC_A = recordKey(TENANT, TASK, 'a');
const LABELS = labelsKey(TENANT, TASK, ['a', 'b']);
const REST = listKey(TENANT, { typeId: TASK, limit: 50 });

const listValue = (rows: RecordRow[]) => ({
  pages: [{ rows, nextCursor: null }],
  pageParams: [null],
});

interface Seed {
  /** What the stored `me` is, and the versions it is stored under. */
  me?: DeviceMe | null;
  meVersions?: typeof V;
  configVersions?: typeof V;
  rowVersions?: typeof V;
}

/** What a past visit online left: the copy of one page, its last screen and its index. */
async function seed({
  me = ME,
  meVersions = V,
  configVersions = V,
  rowVersions = V,
}: Seed = {}): Promise<string> {
  const { raw } = rawKey();
  // A session of its own: the page of an earlier test may still be writing, under its own key.
  sessions += 1;
  STORE_ID = `S${sessions}`.padEnd(22, 'A');
  const store = await openDeviceStore(PROFILE, await importDeviceKey(raw));
  await store.setProfile({ storeId: STORE_ID, branding: BRANDING });
  const put = (
    key: QueryKey,
    kind: EntryKind,
    value: unknown,
    versions: typeof V,
    of?: RecordRow[],
  ) =>
    store.put(key, kind, of ? TASK : null, value, {
      ...versions,
      items: (of ?? []).map((r) => ({ t: TASK, i: r.id, v: r.version })),
      digest: of ? DIGEST : null,
    });
  if (me) await put(ME_KEY, 'me', me, meVersions);
  await put(CONFIG_KEY, 'config', CONFIG, configVersions);
  await put(LIST, 'list', listValue([a, b]), rowVersions, [a, b]);
  await put(REC_A, 'record', a, rowVersions, [a]);
  await put(LABELS, 'labels', { a: 'A', b: 'B' }, rowVersions, [a, b]);
  await put(REST, 'list', listValue([a]), rowVersions, [a]);
  const keys = [ME_KEY, CONFIG_KEY, LIST, REC_A, LABELS].map((key) => [...key]);
  await store.writeLastScreen({ path: '/p/home', keys });
  await store.writeIndex();
  return raw;
}

/** Turns offline use on at the device's time; the window ends at `until`. */
async function enrol(raw: string, until = UNTIL): Promise<void> {
  const answer = { deviceId: 'd1', until: new Date(until).toISOString(), maxDays: 3 };
  await enrollDevice({ offline: { enroll: async () => answer } }, 'Phone', ME, raw);
}

/** A past visit with offline use, five minutes ago. */
async function enrolled(seeded?: Seed): Promise<string> {
  const raw = await seed(seeded);
  await enrol(raw);
  vi.setSystemTime(Date.now() + 5 * MINUTE);
  return raw;
}

const seenAt = async () => (await loadGrant(PROFILE))?.stamp.seenAt;
const iso = (ms: number) => new Date(ms).toISOString();

function answer(raw: string, over: Partial<DeviceOpenAnswer> = {}): DeviceOpenAnswer {
  return {
    mode: 'device',
    storeId: STORE_ID,
    key: raw,
    fresh: false,
    me: ME,
    types: [{ typeId: TASK, digest: DIGEST, offDevice: [] }],
    same: [{ typeId: TASK, ids: ['a', 'b'] }],
    changed: [],
    checkedAt: iso(Date.now()),
    ...over,
  } as DeviceOpenAnswer;
}

function browserSays(online: boolean): void {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
}

/** The boot, or a failed test. */
async function started(booting: Promise<unknown> = bootOffline(Date.now())): Promise<OfflineBoot> {
  const boot = (await booting) as OfflineBoot | null;
  if (!boot) throw new Error('no boot');
  return boot;
}

async function turns(n = 20): Promise<void> {
  for (let k = 0; k < n; k++) await new Promise<void>((resolve) => setImmediate(resolve));
}

/** Real turns until `cond` holds (bounded by real time). */
async function until(cond: () => boolean): Promise<void> {
  const end = performance.now() + 5000;
  while (!cond() && performance.now() < end) await turns(1);
  expect(cond()).toBe(true);
}

const rowsOf = (client: QueryClient, key: QueryKey = LIST) =>
  (client.getQueryData(key) as { pages: { rows: RecordRow[] }[] } | undefined)?.pages[0]?.rows.map(
    (r) => r.values.title,
  );

let idle: (() => void)[];
let mounted: { root: Root; host: HTMLElement } | null;

beforeEach(async () => {
  await wipeAllDeviceCopies();
  await forgetGrant(PROFILE);
  await forgetGrant(OTHER);
  idle = [];
  mounted = null;
  vi.stubGlobal('requestIdleCallback', (run: () => void) => idle.push(run));
  vi.stubGlobal('cancelIdleCallback', () => undefined);
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  vi.setSystemTime(NOW);
});

afterEach(async () => {
  if (mounted) {
    const { root, host } = mounted;
    await act(async () => root.unmount());
    host.remove();
  }
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await turns();
});

describe('bootDevice with the option offline', () => {
  const offline = () => bootOffline(Date.now());

  it('starts from the copy without calling open when the browser says offline', async () => {
    await enrolled();
    browserSays(false);
    const open = vi.fn();
    const boot = await started(bootDevice({ open, offline }));
    expect(open).not.toHaveBeenCalled();
    expect(boot.offline).toBe(true);
    // The last re-check: here, the enrolment.
    expect(boot.checkedAt).toBe(iso(NOW));
    expect(boot.me).toEqual(ME);
    expect(boot.config).toEqual(CONFIG);
    expect(boot.branding).toEqual(BRANDING);
    // Nothing in it reads as an answer of the server.
    expect(boot.answer).toMatchObject({ storeId: STORE_ID, key: null, types: [], same: [] });
    expect(await seenAt()).toBe(iso(NOW + 5 * MINUTE));
  });

  it('starts from the copy when open gives no answer within its limit', async () => {
    await enrolled();
    const at = Date.now();
    const open = vi.fn(() => new Promise<DeviceOpenAnswer>(() => undefined));
    let boot: unknown;
    void bootDevice({ open, offline }).then((value) => {
      boot = value;
    });
    await until(() => open.mock.calls.length > 0);
    await vi.advanceTimersByTimeAsync(BOOT_OPEN_TIMEOUT_MS - 1);
    await turns();
    expect(boot).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    await until(() => boot !== undefined);
    expect(boot).toMatchObject({ offline: true, checkedAt: iso(NOW) });
    expect(Date.now() - at).toBeLessThanOrEqual(BOOT_DEADLINE_MS);
    expect(await seenAt()).toBe(iso(at + BOOT_OPEN_TIMEOUT_MS));
  });

  it('starts from the copy on a network error', async () => {
    await enrolled();
    const open = async () => {
      throw new TypeError('Failed to fetch');
    };
    expect((await started(bootDevice({ open, offline }))).offline).toBe(true);
  });

  it.each([
    [
      'a 503 answer',
      Object.assign(new Error('x'), { code: 'SERVICE_UNAVAILABLE', status: 503 }),
      1,
    ],
    ['a 502 of a proxy, without a code', Object.assign(new Error('x'), { status: 502 }), 1],
    ['TENANT_LOCKED', new FakeApiError('TENANT_LOCKED'), 1],
    ['UNAUTHENTICATED (wiped)', new FakeApiError('UNAUTHENTICATED'), 0],
    ['FORBIDDEN (wiped)', new FakeApiError('FORBIDDEN'), 0],
  ])('starts as today when the server answered: %s', async (_name, error, profiles) => {
    await enrolled();
    const start = vi.fn(offline);
    const open = async () => {
      throw error;
    };
    expect(await bootDevice({ open, offline: start })).toBeNull();
    expect(start).not.toHaveBeenCalled();
    expect((await rawRows()).profiles).toHaveLength(profiles);
  });

  it('asks the server when it can, and always without the option', async () => {
    const raw = await enrolled();
    const start = vi.fn(offline);
    const open = vi.fn(async () => answer(raw));
    const boot = await bootDevice({ open, offline: start });
    expect(boot?.offline).toBeUndefined();
    expect(start).not.toHaveBeenCalled();
    browserSays(false);
    expect((await bootDevice({ open }))?.offline).toBeUndefined();
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('asks device.open when the browser says offline and no grant opens the copy', async () => {
    // As of a virtual machine whose browser says offline although the server answers.
    const raw = await seed();
    browserSays(false);
    const start = vi.fn(offline);
    const open = vi.fn(async () => answer(raw));
    const boot = await started(bootDevice({ open, offline: start }));
    expect(start).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ storeId: STORE_ID }));
    expect(boot.offline).toBeUndefined();
    expect(boot.config).toEqual(CONFIG);
  });

  it('keeps the copy, and tries no second offline start, when that device.open gets no answer', async () => {
    await seed();
    const before = await rawRows();
    browserSays(false);
    const start = vi.fn(offline);
    const open = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await bootDevice({ open, offline: start })).toBeNull();
    expect(open).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);
    expect(await rawRows()).toEqual(before);
  });

  it.each(['FORBIDDEN', 'UNAUTHENTICATED'])(
    'wipes the copy when that device.open is refused with %s',
    async (code) => {
      await seed();
      browserSays(false);
      const open = async () => {
        throw new FakeApiError(code);
      };
      expect(await bootDevice({ open, offline })).toBeNull();
      expect((await rawRows()).profiles).toHaveLength(0);
      expect((await rawRows()).entries).toHaveLength(0);
    },
  );

  it('shows and keeps nothing of the copy when that device.open names another user', async () => {
    const raw = await seed();
    browserSays(false);
    const me: DeviceMe = { ...ME, user: { ...ME.user, id: 'u9' } };
    const open = async () => answer(raw, { me, fresh: true, types: [], same: [] });
    const boot = await started(bootDevice({ open, offline }));
    expect(boot.me.user.id).toBe('u9');
    expect(boot.config).toBeNull();
    const client = createRuntimeQueryClient();
    boot.hydrate(client);
    expect(rowsOf(client)).toBeUndefined();
    const { profiles, entries } = await rawRows();
    const ofFirst = (r: unknown) => (r as { profile: string }).profile === PROFILE;
    expect([...profiles, ...entries].filter(ofFirst)).toEqual([]);
  });

  it('gives null at the deadline when the offline start hangs, and when it fails', async () => {
    await enrolled();
    browserSays(false);
    const open = vi.fn();
    const hangs = vi.fn(() => new Promise<null>(() => undefined));
    let boot: unknown;
    void bootDevice({ open, offline: hangs }).then((value) => {
      boot = value;
    });
    await until(() => hangs.mock.calls.length > 0);
    await vi.advanceTimersByTimeAsync(BOOT_DEADLINE_MS);
    await until(() => boot !== undefined);
    expect(boot).toBeNull();
    const fails = async () => {
      throw new Error('no');
    };
    expect(await bootDevice({ open, offline: fails })).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });
});

describe('bootOffline gives null', () => {
  /** No start at `now`, and the copy stays as it was. */
  async function refuses(now = Date.now()): Promise<void> {
    const before = await rawRows();
    expect(await bootOffline(now)).toBeNull();
    expect(await rawRows()).toEqual(before);
  }

  it('once the window has ended', async () => {
    await enrolled();
    const stamp = await seenAt();
    const decrypt = vi.spyOn(crypto.subtle, 'decrypt');
    await refuses(UNTIL);
    // Only the stamp was opened, nothing of the copy; a closed window does not raise `seenAt`.
    expect(decrypt).toHaveBeenCalledTimes(1);
    expect(await seenAt()).toBe(stamp);
    expect(await bootOffline(UNTIL - 1)).not.toBeNull();
  });

  it('with the clock set back more than 10 minutes behind the last start', async () => {
    await enrolled();
    const last = NOW + 2 * DAY;
    vi.setSystemTime(last);
    expect(await bootOffline(last)).not.toBeNull();
    // Inside the window by `until`, but behind what this device has seen.
    vi.setSystemTime(last - OFFLINE_CLOCK_BACK_MS - 1);
    await refuses();
    vi.setSystemTime(last - OFFLINE_CLOCK_BACK_MS);
    expect(await bootOffline(Date.now())).not.toBeNull();
  });

  it('without a profile, without a grant and for a time that is none', async () => {
    expect(await bootOffline(Date.now())).toBeNull();
    const raw = await seed();
    await refuses();
    await enrol(raw);
    await refuses(Number.NaN);
    expect(await bootOffline(Date.now())).not.toBeNull();
  });

  it('when the stamp or the wrap does not open', async () => {
    await enrolled();
    const change = async (edit: (grant: { stamp: unknown; wrap: unknown }) => void) => {
      const db = await openRaw();
      const store = db.transaction(['offline'], 'readwrite').objectStore('offline');
      await new Promise<void>((resolve, reject) => {
        const read = store.get(PROFILE);
        read.onsuccess = () => {
          const grant = read.result;
          edit(grant);
          const write = store.put(grant);
          write.onsuccess = () => resolve();
          write.onerror = () => reject(write.error);
        };
      });
      db.close();
    };
    let wrap: unknown;
    await change((grant) => {
      wrap = grant.wrap;
      grant.wrap = grant.stamp;
    });
    await refuses();
    await change((grant) => {
      grant.wrap = null;
    });
    await refuses();
    await change((grant) => {
      grant.stamp = wrap;
      grant.wrap = wrap;
    });
    await refuses();
  });

  it('when the wrap holds another key than the copy, and the copy is kept', async () => {
    const raw = await enrolled();
    await wrapDeviceKey(PROFILE, rawKey().raw);
    await refuses();
    await wrapDeviceKey(PROFILE, raw);
    expect(await bootOffline(Date.now())).not.toBeNull();
  });

  it('when the most recent profile has no grant, whatever another profile has', async () => {
    await enrolled();
    const [profile] = (await rawRows()).profiles as DeviceProfileRow[];
    await putRaw('profiles', [{ ...profile, profile: OTHER, usedAt: iso(NOW + DAY) }]);
    await refuses();
  });

  it.each<[string, Seed]>([
    ['no stored me', { me: null }],
    ['a me stored under other versions than its own', { meVersions: V2 }],
    ['the me of somebody else', { me: { ...ME, user: { ...ME.user, id: 'u2' } } }],
    ['a me without device.copy', { me: { ...ME, features: ['core'] } }],
    [
      'the me of a support session',
      { me: { ...ME, support: { by: 'x' } as unknown as DeviceMe['support'] } },
    ],
  ])('with %s', async (_name, seeded) => {
    await enrolled(seeded);
    await refuses();
  });

  it('for a profile of another format, which only an online start wipes', async () => {
    await enrolled();
    const [profile] = (await rawRows()).profiles as DeviceProfileRow[];
    await putRaw('profiles', [{ ...profile, format: 99 }]);
    await refuses();
  });

  it('when the database fails', async () => {
    await enrolled();
    vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => {
      throw new Error('no');
    });
    expect(await bootOffline(Date.now())).toBeNull();
  });
});

describe('what an offline boot shows', () => {
  it('sets me and the last screen as read now, and nothing else', async () => {
    await enrolled();
    const boot = await started();
    const client = createRuntimeQueryClient();
    boot.hydrate(client);
    for (const run of idle) run();
    await turns();
    expect(rowsOf(client)).toEqual(['A', 'B']);
    expect(client.getQueryData(REC_A)).toEqual(a);
    expect(client.getQueryData(LABELS)).toEqual({ a: 'A', b: 'B' });
    expect(client.getQueryData(REST)).toBeUndefined();
    for (const key of [ME_KEY, LIST, REC_A, LABELS]) {
      expect(client.getQueryState(key)?.dataUpdatedAt).toBe(Date.now());
    }
    // A loader that takes what is fresh asks nobody.
    const queryFn = vi.fn();
    expect(await client.fetchQuery({ queryKey: ME_KEY, queryFn, staleTime: 1000 })).toEqual(ME);
    expect(queryFn).not.toHaveBeenCalled();
  });

  it('gives the configuration only under both versions of me', async () => {
    await enrolled();
    expect((await started()).config).toEqual(CONFIG);
    for (const configVersions of [V2, { permissionsVersion: 1, configVersion: 2 }]) {
      await wipeAllDeviceCopies();
      await enrolled({ configVersions });
      const boot = await started();
      expect(boot.config).toBeNull();
      expect(boot.me).toEqual(ME);
    }
  });

  it('shows no row of other versions than those of me and of the last re-check', async () => {
    await enrolled({ rowVersions: V2 });
    const client = createRuntimeQueryClient();
    (await started()).hydrate(client);
    expect(client.getQueryData(ME_KEY)).toEqual(ME);
    expect(rowsOf(client)).toBeUndefined();

    await wipeAllDeviceCopies();
    // Rows of the last re-check's versions, but not of the stored `me`'s.
    await enrolled({ rowVersions: V2 });
    const grant = { state: 'active' as const, reason: null, until: iso(UNTIL), maxDays: 3 };
    await saveStamp(PROFILE, { grant, ...V2, checkedAt: iso(Date.now()) }, Date.now());
    const later = createRuntimeQueryClient();
    (await started()).hydrate(later);
    expect(rowsOf(later)).toBeUndefined();
    // Not shown, but not deleted either: the server has not spoken.
    await turns(100);
    expect((await rawRows()).entries).toHaveLength(6);

    await wipeAllDeviceCopies();
    await enrolled();
    await saveStamp(PROFILE, { grant, ...V2, checkedAt: iso(Date.now()) }, Date.now());
    const last = createRuntimeQueryClient();
    (await started()).hydrate(last);
    expect(rowsOf(last)).toBeUndefined();
  });

  it('shows nothing when the window closed, or the clock went back, before hydrate', async () => {
    await enrolled();
    const at = Date.now();
    for (const later of [at - OFFLINE_CLOCK_BACK_MS - 1, UNTIL]) {
      vi.setSystemTime(at);
      const boot = await started();
      vi.setSystemTime(later);
      const client = createRuntimeQueryClient();
      boot.hydrate(client);
      expect(client.getQueryCache().getAll()).toEqual([]);
    }
  });

  it('gives a client made later only me, and none once me changed or the copy was wiped', async () => {
    await enrolled();
    const boot = await started();
    vi.setSystemTime(Date.now() + BOOT_HYDRATE_MS + 1);
    const later = createRuntimeQueryClient();
    boot.hydrate(later);
    expect(later.getQueryData(ME_KEY)).toEqual(ME);
    expect(rowsOf(later)).toBeUndefined();
    await boot.follow({ ...ME, ...V2 });
    const changed = createRuntimeQueryClient();
    boot.hydrate(changed);
    expect(changed.getQueryCache().getAll()).toEqual([]);
    expect(boot.wiped).toBe(false);
    await boot.wipe();
    expect(boot.wiped).toBe(true);
    expect((await rawRows()).entries).toEqual([]);
  });

  it('leaves a me and rows the client already holds', async () => {
    await enrolled();
    const client = createRuntimeQueryClient();
    const named = { ...ME, user: { ...ME.user, name: 'New name' } };
    client.setQueryData(ME_KEY, named);
    client.setQueryData(LIST, listValue([b]));
    (await started()).hydrate(client);
    expect(client.getQueryData(ME_KEY)).toEqual(named);
    expect(rowsOf(client)).toEqual(['B']);
    expect(client.getQueryData(REC_A)).toEqual(a);
  });

  it('sets nothing over the me of somebody else or a newer one', async () => {
    await enrolled();
    const boot = await started();
    for (const me of [
      { ...ME, user: { ...ME.user, id: 'u2' } },
      { ...ME, ...V2 },
    ]) {
      const client = createRuntimeQueryClient();
      client.setQueryData(ME_KEY, me);
      boot.hydrate(client);
      expect(client.getQueryData(ME_KEY)).toEqual(me);
      expect(rowsOf(client)).toBeUndefined();
    }
  });
});

describe('on screen', () => {
  /** Offline use of this device, as far as the reads ask it; its stores answer nothing. */
  function fakeOffline() {
    const listeners = new Set<() => void>();
    const states = new Set<(state: 'online' | 'offline') => void>();
    const fake = { isOpen: true, state: 'offline' as 'online' | 'offline' };
    const pending = pendingView([]);
    const runtime = {
      connection: {
        state: () => fake.state,
        subscribe: (listener: (state: 'online' | 'offline') => void) => {
          states.add(listener);
          return () => void states.delete(listener);
        },
        reportFailure: () => undefined,
        reportAnswer: () => undefined,
        stop: () => undefined,
      },
      pending: () => pending,
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
      source: {
        open: () => fake.isOpen,
        stored: async () => undefined,
        workingSet: async () => null,
        labelFieldId: () => 'title',
        type: () => null,
        scope: () => ({ user: { id: 'u1' }, now: iso(Date.now()) }),
      },
    } as OfflineRuntime;
    return Object.assign(fake, {
      runtime,
      closeWindow() {
        fake.isOpen = false;
        for (const listener of [...listeners]) listener();
      },
    });
  }

  async function mount(node: ReactNode): Promise<void> {
    const host = document.createElement('div');
    document.body.append(host);
    mounted = { root: createRoot(host), host };
    await act(async () => mounted?.root.render(node));
    await act(async () => void (await vi.advanceTimersByTimeAsync(1)));
  }

  const settle = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      await turns();
    });

  /** The page of an offline boot, with a server that does not answer yet. */
  async function offlinePage() {
    const raw = await enrolled();
    const boot = await started();
    const fake = fakeApi([a]);
    for (const fn of [fake.me, fake.list, fake.get]) {
      fn.mockImplementation(async () => {
        throw new TypeError('Failed to fetch');
      });
    }
    const use = fakeOffline();
    const client = createRuntimeQueryClient();
    await mount(
      <RuntimeDataProvider
        api={fake.api}
        queryClient={client}
        device={boot}
        offline={use.runtime}
        fallback={<p>loading me</p>}
      >
        <Probe />
      </RuntimeDataProvider>,
    );
    return { raw, boot, fake, use, client };
  }

  it('draws the last screen, and hides it when the window closes', async () => {
    const { fake, use } = await offlinePage();
    expect(titles()).toEqual(['A', 'B']);
    expect(fake.me).not.toHaveBeenCalled();
    expect(fake.list).not.toHaveBeenCalled();
    await act(async () => use.closeWindow());
    await settle();
    expect(titles()).toEqual([]);
  });

  it('writes no record answer into the copy before the server confirmed it', async () => {
    const { client } = await offlinePage();
    const before = (await rawRows()).entries.length;
    const queryKey = listKey(TENANT, { typeId: TASK, limit: 5 });
    await client.fetchQuery({ queryKey, queryFn: async () => listValue([a]) });
    await act(async () => void (await vi.advanceTimersByTimeAsync(PERSIST_INTERVAL_MS + 1)));
    await settle();
    expect((await rawRows()).entries).toHaveLength(before);
  });

  it('is replaced by the boot of a later online answer: changed, dropped and unasked rows', async () => {
    const { raw, fake, use, client } = await offlinePage();
    expect(rowsOf(client)).toEqual(['A', 'B']);
    expect(client.getQueryData(REC_A)).toBeDefined();

    use.state = 'online';
    const listed = deferred<{ rows: RecordRow[]; nextCursor: null }>();
    fake.list.mockImplementation(() => listed.promise);
    // `a` changed; `b` came back neither same nor changed: gone, or not the user's any more.
    const a2 = row('a', { title: 'A2' }, 2);
    const me = { ...ME, user: { ...ME.user, name: 'New name' } };
    const open: BootDeviceOptions['open'] = async () =>
      answer(raw, { me, same: [], changed: [a2] });
    const online = await bootDevice({ open, offline: () => bootOffline(Date.now()) });
    expect(online?.offline).toBeUndefined();
    await act(async () => online?.hydrate(client));
    await settle();
    expect(client.getQueryData(ME_KEY)).toEqual(me);
    expect(titles()).toEqual(['A2']);
    expect(client.getQueryData(REC_A)).toEqual(a2);
    expect(client.getQueryData(LABELS)).toBeUndefined();
    // What is on screen is read again at once.
    expect(fake.list).toHaveBeenCalledTimes(1);
    // The window has no say any more over what the server confirmed.
    await act(async () => use.closeWindow());
    await settle();
    expect(titles()).toEqual(['A2']);
    await act(async () =>
      listed.resolve({ rows: [a2, row('c', { title: 'C' })], nextCursor: null }),
    );
    await settle();
    expect(titles()).toEqual(['A2', 'C']);
  });

  it('goes with what the stores of this device answered since; answers of the server stay', async () => {
    const { raw, use, client } = await offlinePage();
    client.setQueryData(REST, listValue([b]));
    const query = queryOf(client, REST);
    if (query) noteLocalAnswer(query, undefined, true);
    const asked = listKey(TENANT, { typeId: TASK, limit: 5 });
    await client.fetchQuery({ queryKey: asked, queryFn: async () => listValue([a]) });
    use.state = 'online';
    const online = await bootDevice({ open: async () => answer(raw) });
    await act(async () => online?.hydrate(client));
    expect(client.getQueryData(REST)).toBeUndefined();
    expect(rowsOf(client, asked)).toEqual(['A']);
    // Drawn already: its rows are on screen, so nobody waits for the deadline.
    await online?.drawn();
    expect(titles()).toEqual(['A', 'B']);
  });

  it('leaves nothing of it for another user whom the online answer names', async () => {
    const { raw, fake, use, client } = await offlinePage();
    use.state = 'online';
    fake.list.mockImplementation(() => new Promise(() => undefined));
    const me = { ...ME, user: { ...ME.user, id: 'u2' } };
    const online = await bootDevice({
      open: async () => answer(raw, { me, storeId: 'BBBBBBBBBBBBBBBBBBBBBB', fresh: true }),
    });
    await act(async () => online?.hydrate(client));
    expect(rowsOf(client)).toBeUndefined();
    expect(client.getQueryData(REC_A)).toBeUndefined();
    await settle();
    expect(titles()).toEqual([]);
    expect(client.getQueryData(ME_KEY)).toEqual(me);
  });
});
