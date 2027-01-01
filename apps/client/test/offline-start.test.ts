// Offline use in the client app (T21CS09e, docs/design/part-21.md 2.14, 2.15, 2.17, 4.3; Q21.39,
// Q21.44): the start without a connection, the page's one connection, and the binding of a profile
// with a grant. The API client is a fake that runs the app's own interceptors (`@orpc/client` is
// replaced); IndexedDB is in memory (fake-indexeddb). The binding is the real one, wrapped so that
// a test sees when its code is loaded. Each test loads the app's modules afresh.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import {
  BOOT_DEADLINE_MS,
  BOOT_OPEN_TIMEOUT_MS,
  bootDevice,
  bootOffline,
  CONNECTION_PROBE_MS,
  createRuntimeQueryClient,
  createWorkingSets,
  enrollDevice,
  forgetGrant,
  idbQueueStorage,
  importDeviceKey,
  loadGrant,
  type OfflineBinding,
  openDeviceStore,
  unwrapDeviceKey,
  wipeAllDeviceCopies,
} from '@erp/runtime';
import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { listKey, recordKey } from '../../../packages/runtime/src/data/keys.ts';
import { offlineRowsAad } from '../../../packages/runtime/src/device/format.ts';
import { rawKey, rawRows, rawStores } from '../../../packages/runtime/test/device/fake-idb.ts';
import { cryptoTurn, idle, watchCrypto } from '../../../packages/runtime/test/tabs-fakes.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
watchCrypto();

type Call = (input?: unknown, options?: { signal?: AbortSignal }) => Promise<unknown>;
type Interceptor = (options: {
  next: () => Promise<unknown>;
  signal?: AbortSignal | undefined;
}) => Promise<unknown>;

const fake = vi.hoisted(() => {
  const fn = () => vi.fn<Call>();
  return {
    bindingLoads: 0,
    /** What the start of a binding waits for. */
    startsAfter: null as Promise<void> | null,
    bindings: [] as unknown[],
    api: {
      me: { get: fn() },
      config: { resolved: fn() },
      branding: { get: fn() },
      device: { open: fn() },
      tenants: { mine: fn() },
      offline: { policy: fn(), check: fn() },
      records: { create: fn(), update: fn(), remove: fn(), get: fn(), list: fn() },
    } as Record<string, Record<string, ReturnType<typeof fn>>>,
  };
});

vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    constructor(readonly options: { interceptors: Interceptor[] }) {}
  },
}));
vi.mock('@orpc/client', () => ({
  createORPCClient: ({ options }: { options: { interceptors: Interceptor[] } }) => {
    const [intercept] = options.interceptors;
    const wrapped = (call: Call): Call => {
      return async (input, given) => {
        const next = () => call(input, given);
        return intercept ? intercept({ next, signal: given?.signal }) : next();
      };
    };
    return Object.fromEntries(
      Object.entries(fake.api).map(([group, calls]) => [
        group,
        Object.fromEntries(Object.entries(calls).map(([name, call]) => [name, wrapped(call)])),
      ]),
    );
  },
}));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => false,
}));
type BindingModule = typeof import('../../../packages/runtime/src/offline-app/binding.ts');
/** The real binding, counted when its code is loaded; made anew for each test's modules. */
async function watchedBinding(original: () => Promise<BindingModule>) {
  const real = await original();
  fake.bindingLoads += 1;
  return {
    ...real,
    async startOffline(options: Parameters<BindingModule['startOffline']>[0]) {
      await fake.startsAfter;
      const binding = await real.startOffline(options);
      vi.spyOn(binding, 'recheckAll');
      vi.spyOn(binding, 'stop');
      fake.bindings.push(binding);
      return binding;
    },
  };
}

const TENANT = 't1';
const PROFILE = 't1:u1';
const STORE_ID = 'AAAAAAAAAAAAAAAAAAAAAA';
const TASK = 'task';
const DIGEST = 'digest-task-0001';
const NOW = Date.UTC(2026, 11, 22, 9, 0, 0);
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const V = { permissionsVersion: 1, configVersion: 1 };
const BRANDING = { name: 'Stored Acme', logoUrl: null, colors: {} };
const resolved = (version: number) => ({
  version,
  config: { recordTypes: [], navigation: [], pages: [], roles: [], heldRoleIds: [], grants: {} },
});
const meOf = (over: Record<string, unknown> = {}) => ({
  user: { id: 'u1', email: 'a@b.c', name: 'A' },
  tenant: { id: TENANT, name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: {},
  features: ['core', 'device.copy'],
  ...V,
  billingAlert: null,
  locked: false,
  support: null,
  ...over,
});
const ME = meOf();
const OTHER = meOf({ user: { id: 'u2', email: 'b@b.c', name: 'B' } });
const row = (id: string, title: string, version = 1) => ({
  id,
  typeId: TASK,
  values: { title },
  version,
  ownerId: 'u1',
  createdBy: 'u1',
  updatedBy: 'u1',
  createdAt: new Date(NOW).toISOString(),
  updatedAt: new Date(NOW).toISOString(),
});
const LIST = listKey(TENANT, { typeId: TASK });
const page = (...rows: unknown[]) => ({ pages: [{ rows, nextCursor: null }], pageParams: [null] });

const answer = (key: string, over: Record<string, unknown> = {}) => ({
  mode: 'device',
  storeId: STORE_ID,
  key,
  fresh: false,
  me: ME,
  types: [{ typeId: TASK, digest: DIGEST, offDevice: [] }],
  same: [],
  changed: [],
  checkedAt: new Date().toISOString(),
  ...over,
});
const networkError = () => new TypeError('Failed to fetch');
/** An answer of the API client; `defined` as our server's own refusals carry it. */
const apiError = (code: string, status: number, defined = true) =>
  Object.assign(new Error(code), { code, status, defined });

/** What a past visit online left of `t1:u1`: `me`, the configuration, the branding and a list. */
async function seedCopy(): Promise<string> {
  const { raw } = rawKey();
  const store = await openDeviceStore(PROFILE, await importDeviceKey(raw));
  await store.setProfile({ storeId: STORE_ID, branding: BRANDING });
  const plain = { ...V, items: [], digest: null };
  await store.put(['me'], 'me', null, ME, plain);
  await store.put(['config'], 'config', null, resolved(1), plain);
  await store.put(LIST, 'list', TASK, page(row('a', 'A'), row('b', 'B')), {
    ...V,
    items: ['a', 'b'].map((i) => ({ t: TASK, i, v: 1 })),
    digest: DIGEST,
  });
  await store.writeLastScreen({ path: '/', keys: [['me'], ['config'], [...LIST]] });
  await store.writeIndex();
  return raw;
}

/** Turns offline use on for the profile, as the device page of a later step will. */
async function enrol(raw: string): Promise<void> {
  const until = new Date(Date.now() + 3 * DAY).toISOString();
  const enroll = async () => ({ deviceId: 'd1', until, maxDays: 3 });
  await enrollDevice({ offline: { enroll } }, 'Phone', ME, raw);
}

async function enrolled(): Promise<string> {
  const raw = await seedCopy();
  await enrol(raw);
  return raw;
}

/** What a start loads one after another: the offline start, offline use, the binding, live.ts. */
const LOADS_IN_A_ROW = 4;

/** Lets IndexedDB, Web Crypto and imports work until `check` holds; the fake clock stands. */
async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 2_000; i += 1) {
    if (check()) return;
    if (i < 500) await cryptoTurn();
    else await vi.dynamicImportSettled();
  }
  throw new Error(`never: ${what}`);
}

/**
 * Everything that is going to happen without the clock has happened: no Web Crypto call is under
 * way and no code is being loaded. Both take real time, more of it on a busy machine.
 */
async function quiet(): Promise<void> {
  for (let i = 0; i < LOADS_IN_A_ROW; i += 1) {
    await idle();
    await vi.dynamicImportSettled();
  }
  await idle();
}

async function pass(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await quiet();
}

async function loadApp() {
  const [device, app, offline, offlineView, pageData] = await Promise.all([
    import('../src/device.ts'),
    import('../src/api.ts'),
    import('../src/offline.ts'),
    import('../src/offline-view.ts'),
    import('../src/page-data.ts'),
  ]);
  return { ...device, ...app, ...offline, ...offlineView, ...pageData };
}

/** `startDevice`, whatever limits of time it runs into. */
async function start(app: Awaited<ReturnType<typeof loadApp>>, ms = 0): Promise<void> {
  let done = false;
  void app.startDevice().then(() => {
    done = true;
  });
  await quiet();
  if (ms > 0) await vi.advanceTimersByTimeAsync(ms);
  await until(() => done, 'the start ended');
  await quiet();
}

/**
 * What `offline.check` answers an active device. The user reads the type here as in the answer of
 * `device.open`: the re-check takes away the rows of a type it does not name.
 */
const active = async (input: unknown) => ({
  grant: {
    state: 'active',
    reason: null,
    until: new Date(Date.now() + 3 * DAY).toISOString(),
    maxDays: 3,
  },
  ...V,
  types: [{ typeId: TASK, digest: DIGEST, offDevice: [] }],
  same: [{ typeId: TASK, ids: (input as { items: { id: string }[] }).items.map((i) => i.id) }],
  changed: [],
  checkedAt: new Date().toISOString(),
});

let health: ReturnType<typeof vi.fn<() => Promise<Response>>>;
/** The calls of `GET /api/health`. */
const probes = () => health.mock.calls.length;
const lastBinding = () => fake.bindings.at(-1) as OfflineBinding;
/** The binding of a start with a grant is there: `startDevice` waits for it for a limited time. */
const bound = () => until(() => fake.bindings.length > 0, 'the binding started');
/** The last binding was told to re-check everything `times` times. */
const rechecked = (times: number) =>
  until(
    () =>
      fake.bindings.length > 0 && vi.mocked(lastBinding().recheckAll).mock.calls.length >= times,
    `re-checked ${times} times`,
  );
const call = (path: string) => {
  const [group = '', name = ''] = path.split('.');
  return fake.api[group]?.[name] as ReturnType<typeof vi.fn<Call>>;
};
const browserSays = (online: boolean) =>
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
const opened = (times: number) =>
  until(() => call('device.open').mock.calls.length >= times, `device.open asked ${times} times`);
const seenAt = async () => (await loadGrant(PROFILE))?.stamp.seenAt;

let i18n: Awaited<ReturnType<typeof initI18n>>;
beforeAll(async () => {
  // Before the clock is faked: i18next waits for a timer.
  const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
  i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
});

beforeEach(async () => {
  vi.resetModules();
  vi.doMock('../../../packages/runtime/src/offline-app/binding.ts', watchedBinding);
  await wipeAllDeviceCopies();
  await forgetGrant(PROFILE);
  fake.bindingLoads = 0;
  fake.startsAfter = null;
  fake.bindings = [];
  for (const group of Object.values(fake.api))
    for (const fn of Object.values(group)) fn.mockReset();
  call('me.get').mockResolvedValue(ME);
  call('config.resolved').mockResolvedValue(resolved(2));
  call('branding.get').mockResolvedValue({ name: 'Fresh Acme', logoUrl: null });
  call('offline.policy').mockResolvedValue({ eligible: true, workingSets: [] });
  call('offline.check').mockImplementation(active);
  health = vi.fn(async () => Response.json({ ok: true }));
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => (url === '/api/health' ? health() : Response.json({}))),
  );
  window.history.replaceState(null, '', '/');
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  vi.setSystemTime(NOW);
});

/** Takes away what a test drew. */
let unmount: (() => void) | null = null;

afterEach(async () => {
  await act(async () => unmount?.());
  unmount = null;
  for (const binding of fake.bindings as OfflineBinding[]) await binding.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  onlineManager.setOnline(true);
  await quiet();
});

describe('the connection of the page', () => {
  it('is one: it probes /api/health while offline, whatever starts, and onlineManager follows it', async () => {
    await enrolled();
    browserSays(false);
    health.mockRejectedValue(networkError());
    call('device.open').mockImplementation(() => new Promise(() => undefined));
    const app = await loadApp();
    await start(app);
    expect(onlineManager.isOnline()).toBe(false);
    expect(probes()).toBe(0);
    await app.startOfflineApp(ME, null);
    await app.startOfflineApp(ME, null);
    await pass(CONNECTION_PROBE_MS);
    expect(probes()).toBe(1);
    await pass(CONNECTION_PROBE_MS);
    expect(probes()).toBe(2);
    expect(fetch).toHaveBeenCalledWith(
      '/api/health',
      expect.objectContaining({ cache: 'no-store' }),
    );
    // A page of a captive portal is no answer of the server.
    health.mockImplementation(async () => new Response('<html>', { status: 200 }));
    await pass(CONNECTION_PROBE_MS);
    expect(onlineManager.isOnline()).toBe(false);
    health.mockImplementation(async () => Response.json({ ok: true }));
    await pass(CONNECTION_PROBE_MS);
    expect(onlineManager.isOnline()).toBe(true);
    const all = probes();
    // Shorter than `device.open` is given: its silence would mean `offline` again.
    await pass(CONNECTION_PROBE_MS - 1);
    expect(probes()).toBe(all);
  });

  it('stays offline after a failure it heard, whoever starts without a copy then', async () => {
    const raw = await seedCopy();
    call('device.open').mockResolvedValue(answer(raw));
    const app = await loadApp();
    await start(app);
    expect(onlineManager.isOnline()).toBe(true);
    call('me.get').mockRejectedValueOnce(networkError());
    await app.api.me.get().catch(() => undefined);
    await app.startOfflineApp(ME, undefined);
    await app.startOfflineApp(ME, raw);
    expect(onlineManager.isOnline()).toBe(false);
  });

  it('hears the answers and the failures of the API client, not a request the app gave up', async () => {
    const raw = await seedCopy();
    call('device.open').mockResolvedValue(answer(raw));
    const app = await loadApp();
    await start(app);
    const me = call('me.get');
    const abort = new AbortController();
    abort.abort();
    me.mockRejectedValueOnce(new DOMException('gone', 'AbortError'));
    await app.api.me.get(undefined, { signal: abort.signal }).catch(() => undefined);
    me.mockRejectedValueOnce(apiError('FORBIDDEN', 403));
    await app.api.me.get().catch(() => undefined);
    expect(onlineManager.isOnline()).toBe(true);
    me.mockRejectedValueOnce(networkError());
    await app.api.me.get().catch(() => undefined);
    expect(onlineManager.isOnline()).toBe(false);
    await app.api.me.get();
    expect(onlineManager.isOnline()).toBe(true);
    me.mockRejectedValueOnce(new DOMException('late', 'TimeoutError'));
    const late = new AbortController();
    late.abort(new DOMException('late', 'TimeoutError'));
    await app.api.me.get(undefined, { signal: late.signal }).catch(() => undefined);
    expect(onlineManager.isOnline()).toBe(false);
  });
});

describe('the binding', () => {
  it('is not loaded without a grant', async () => {
    const raw = await seedCopy();
    call('device.open').mockResolvedValue(answer(raw));
    const app = await loadApp();
    await start(app);
    expect(app.currentDeviceBoot()).not.toBeNull();
    expect(fake.bindingLoads).toBe(0);
    expect(call('offline.policy')).not.toHaveBeenCalled();
    expect(app.isAway()).toBe(false);
  });

  it('starts with a grant: the key is wrapped, the device re-checked, the policy read', async () => {
    await enrolled();
    // Another session since: `device.open` hands out its key and starts the copy anew.
    const { raw } = rawKey();
    call('device.open').mockResolvedValue(
      answer(raw, { storeId: 'BBBBBBBBBBBBBBBBBBBBBB', fresh: true }),
    );
    const wrap = (await loadGrant(PROFILE))?.wrap;
    const app = await loadApp();
    await start(app);
    await rechecked(1);
    expect(fake.bindingLoads).toBe(1);
    expect(fake.bindings).toHaveLength(1);
    expect((await loadGrant(PROFILE))?.wrap).not.toEqual(wrap);
    expect(lastBinding().recheckAll).toHaveBeenCalledTimes(1);
    await until(() => call('offline.policy').mock.calls.length > 0, 'the policy was read');
    expect(call('offline.check')).toHaveBeenCalledWith(
      { deviceId: 'd1', items: [] },
      expect.anything(),
    );
    // The answer of the re-check of the tenant's mode counts as any other.
    await app.recheckDeviceMode();
    expect(call('device.open')).toHaveBeenCalledTimes(2);
    await rechecked(2);
    await quiet();
    expect(fake.bindings).toHaveLength(1);
    // The same `storeId` as the profile's, so its key is wrapped again and the device re-checked.
    expect(lastBinding().recheckAll).toHaveBeenCalledTimes(2);
  });

  it('raises the clock guard once a minute, and not past the end of the window', async () => {
    const raw = await enrolled();
    call('device.open').mockResolvedValue(answer(raw));
    const app = await loadApp();
    await start(app);
    await rechecked(1);
    await quiet();
    call('offline.check').mockRejectedValue(networkError());
    const began = Date.now();
    expect(await seenAt()).toBe(new Date(began).toISOString());
    await pass(MINUTE - 1);
    expect(await seenAt()).toBe(new Date(began).toISOString());
    await pass(1);
    expect(await seenAt()).toBe(new Date(began + MINUTE).toISOString());
    await pass(MINUTE);
    expect(await seenAt()).toBe(new Date(began + 2 * MINUTE).toISOString());
    // A clock that runs far ahead must not close the window for good once it is set right.
    vi.setSystemTime(began + 30 * DAY);
    await pass(MINUTE);
    expect(await seenAt()).toBe(new Date(began + 2 * MINUTE).toISOString());
  });

  it('puts an applied row into the runtime client of its user, and into nobody else’s', async () => {
    const raw = await enrolled();
    call('device.open').mockResolvedValue(answer(raw));
    call('records.update').mockImplementation(async () => row('a', 'Mine', 2));
    const app = await loadApp();
    await start(app);
    await bound();
    const client = createRuntimeQueryClient();
    const key = recordKey(TENANT, TASK, 'a');
    client.setQueryData(key, row('a', 'A'));
    const release = app.holdRuntimeClient(client, ME);
    const change = { kind: 'update', typeId: TASK, recordId: 'a', base: 1 } as const;
    await lastBinding().writes?.submit({ ...change, values: { title: 'Mine' } });
    expect(client.getQueryData(key)).toMatchObject({ version: 2, values: { title: 'Mine' } });
    // The app's own client holds no records.
    expect(app.queryClient.getQueryData(key)).toBeUndefined();
    release();
    const others = createRuntimeQueryClient();
    app.holdRuntimeClient(others, OTHER);
    call('records.update').mockImplementation(async () => row('a', 'Again', 3));
    await lastBinding().writes?.submit({ ...change, base: 2, values: { title: 'Again' } });
    expect(others.getQueryCache().getAll()).toEqual([]);
  });

  it('ends when somebody else signs in, and their client waits until it has', async () => {
    const raw = await enrolled();
    call('device.open').mockResolvedValue(answer(raw));
    const app = await loadApp();
    await start(app);
    await bound();
    const { stop } = lastBinding();
    let ended = () => {};
    vi.mocked(stop).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          ended = resolve;
        }),
    );
    app.queryClient.setQueryData(['me'], OTHER as never);
    // Their own configuration, read under their session.
    app.queryClient.setQueryData(['config'], resolved(2) as never);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(app.offlineEnding(OTHER)).not.toBeNull();
    expect(app.offlineEnding(ME)).toBeNull();
    // The page loader makes no client for them either.
    let loaded = false;
    void app.loadRuntimePage({ get: () => undefined } as never, '/p/x').then(() => {
      loaded = true;
    });
    await quiet();
    expect(loaded).toBe(false);
    expect(app.heldRuntimeClient(OTHER)).toBeUndefined();
    ended();
    await until(() => loaded, 'the page loaded');
    expect(app.offlineEnding(OTHER)).toBeNull();
    expect(app.heldRuntimeClient(OTHER)).toBeDefined();
  });

  it('leaves nobody else the configuration of its user, with or without a grant', async () => {
    const raw = await seedCopy();
    call('device.open').mockResolvedValue(answer(raw));
    const app = await loadApp();
    await start(app);
    const renamed = meOf({ user: { ...ME.user, name: 'New name' } });
    app.queryClient.setQueryData(['me'], renamed as never);
    expect(app.queryClient.getQueryData(['config'])).toEqual(resolved(1));
    app.queryClient.setQueryData(['me'], OTHER as never);
    expect(app.queryClient.getQueryData(['config'])).toBeUndefined();
  });

  it.each(['signed-out', 'unauthenticated'] as const)('ends with the event %s', async (event) => {
    const raw = await enrolled();
    call('device.open').mockResolvedValue(answer(raw));
    const app = await loadApp();
    await start(app);
    await bound();
    app.emitAppEvent(event);
    expect(lastBinding().stop).toHaveBeenCalledTimes(1);
    await quiet();
    // The queue and the grant stay for the same user's next sign-in.
    expect(await loadGrant(PROFILE)).not.toBeNull();
  });
});

/** How many rows the working sets take on this device. */
const sets = async () => {
  const stores = await rawStores();
  return (stores.worksets ?? []).length + (stores.rows ?? []).length;
};
const wrapped = async () => (await loadGrant(PROFILE))?.wrap != null;
const SET = { typeId: TASK, filter: null, maxRows: 100 };
const ROWS = { rows: [row('a', 'A'), row('b', 'B')], nextCursor: null };
/** Puts the working set of `t1:u1` on the device, as a past visit did. */
async function storeSets(): Promise<void> {
  const deviceKey = (await unwrapDeviceKey(PROFILE)) as CryptoKey;
  const stored = createWorkingSets({
    api: { records: { list: async () => ROWS } },
    profile: PROFILE,
    deviceKey,
    now: () => Date.now(),
  });
  const types = [{ typeId: TASK, digest: DIGEST, offDevice: [] }];
  const guard = { permissionsVersion: 1, confirm: async () => {} };
  await stored.syncAll({ eligible: true, workingSets: [SET] }, types, guard);
  expect(await sets()).toBe(2);
}
/** The records of the changes that wait in the stored queue; null without a grant. */
const unsent = async () => {
  const grant = await loadGrant(PROFILE);
  if (!grant) return null;
  const items = await idbQueueStorage({ profile: PROFILE, key: grant.key }).load();
  return items.map((item) => item.recordId);
};
/** The page asks who the user is, as its loaders and the shell's poll do. */
const askMe = async (app: Awaited<ReturnType<typeof loadApp>>) => {
  await app.queryClient.fetchQuery({ ...app.meQuery(), staleTime: 0 }).catch(() => undefined);
  await quiet();
};
/** Draws the app as main.tsx does. */
async function render(app: Awaited<ReturnType<typeof loadApp>>): Promise<HTMLElement> {
  const { router } = await import('../src/router.tsx');
  await router.load();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  unmount = () => {
    root.unmount();
    host.remove();
  };
  const routes = createElement(RouterProvider, { router });
  const queries = createElement(QueryClientProvider, { client: app.queryClient }, routes);
  await act(async () => root.render(createElement(I18nextProvider, { i18n }, queries)));
  return host;
}

describe('a user the server refuses while the app is open', () => {
  /** The app started with a connection, its working set not downloaded yet. */
  async function startsWithSet() {
    const raw = await enrolled();
    call('device.open').mockResolvedValue(answer(raw));
    call('offline.policy').mockResolvedValue({ eligible: true, workingSets: [SET] });
    call('records.list').mockResolvedValue(ROWS);
    return { raw, app: await loadApp() };
  }
  /** The same once the working set is on the device. */
  async function holdsSets() {
    const { raw, app } = await startsWithSet();
    await start(app);
    await rechecked(1);
    for (let i = 0; i < 200 && (await sets()) === 0; i += 1) await quiet();
    await quiet();
    expect(await sets()).toBe(2);
    expect(await wrapped()).toBe(true);
    return { raw, app };
  }
  /** Every procedure answers that the user is no member any more. */
  function refuse(): void {
    for (const path of ['device.open', 'me.get', 'offline.check', 'offline.policy']) {
      call(path).mockRejectedValue(apiError('FORBIDDEN', 403));
    }
  }

  // No member any more: every procedure answers `FORBIDDEN`, `offline.check` and `me.get` too, so
  // no answer about the grant comes. The re-check of the tenant's mode wipes T13A's copy; the
  // working sets and the wrap go with it (T21CSECURITY review; docs/design/part-21.md 2.16).
  it('lets the working sets and the wrap go with the copy; the grant stays for the queue', async () => {
    const { app } = await holdsSets();
    refuse();
    await app.recheckDeviceMode();
    await quiet();
    expect(app.currentDeviceBoot()).toBeNull();
    expect((await rawRows()).profiles).toEqual([]);
    expect(await sets()).toBe(0);
    const grant = await loadGrant(PROFILE);
    expect(grant?.deviceId).toBe('d1');
    expect(grant?.wrap).toBeNull();
    expect(await bootOffline(Date.now())).toBeNull();
  });

  // T13A's rule for its copy stays; the user is still a member (T21CREPAIR1 review, F1).
  it.each([
    ['REFRESH_REQUIRED', apiError('REFRESH_REQUIRED', 409)],
    ['a 403 page of something in between', apiError('FORBIDDEN', 403, false)],
  ])('keeps the working sets, the wrap and the binding on %s', async (_name, error) => {
    const { app } = await holdsSets();
    call('device.open').mockRejectedValue(error);
    await app.recheckDeviceMode();
    await quiet();
    expect(app.currentDeviceBoot()).toBeNull();
    expect((await rawRows()).profiles).toEqual([]);
    expect(await sets()).toBe(2);
    expect(await wrapped()).toBe(true);
    expect(lastBinding().stop).not.toHaveBeenCalled();
    expect(app.offlineView().held).not.toBeNull();
  });

  // T21CREPAIR1 review, F2. `lost`: the transactions of the wipe that never commit.
  it.each<[string, (nth: number, stores: string[]) => boolean, number]>([
    ['interrupted after its first transaction', (nth) => nth > 1, 0],
    ['failed for the working sets', (_nth, stores) => stores.includes('rows'), 2],
  ])('a wipe %s is found again at the next start', async (_name, lost, left) => {
    const { app } = await holdsSets();
    refuse();
    const real = IDBDatabase.prototype.transaction;
    let nth = 0;
    const spies = [
      vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
        this: IDBDatabase,
        ...args: Parameters<typeof real>
      ) {
        if (args[1] === 'readwrite') {
          nth += 1;
          if (lost(nth, [args[0]].flat() as string[])) throw new DOMException('no', 'AbortError');
        }
        return real.apply(this, args);
      }),
      vi.spyOn(indexedDB, 'deleteDatabase').mockImplementation(() => {
        throw new DOMException('no', 'UnknownError');
      }),
    ];
    await app.recheckDeviceMode();
    await quiet();
    for (const spy of spies) spy.mockRestore();
    expect(app.currentDeviceBoot()).toBeNull();
    expect((await rawRows()).profiles).toHaveLength(1);
    expect(await sets()).toBe(left);
    // The next start asks for the profile that is still there, and is refused again.
    const open = vi.fn(async () => {
      throw apiError('FORBIDDEN', 403);
    });
    expect(await bootDevice({ open })).toBeNull();
    expect(open).toHaveBeenCalledTimes(1);
    expect((await rawRows()).profiles).toEqual([]);
    expect(await sets()).toBe(0);
    expect(await wrapped()).toBe(false);
    expect(await loadGrant(PROFILE)).not.toBeNull();
  });

  /** A change the server did not take, waiting in the queue of the open page. */
  async function waits(): Promise<void> {
    call('records.create').mockRejectedValue(apiError('SERVICE_UNAVAILABLE', 503));
    const change = { kind: 'create', typeId: TASK, recordId: 'new-1', values: { title: 'x' } };
    const submitted = lastBinding().writes?.submit(change as never);
    await quiet();
    expect(await submitted).toMatchObject({ kind: 'queued' });
    expect(await unsent()).toEqual(['new-1']);
  }

  it('in a network that is not allowed too; back in an allowed one the page sends what waited', async () => {
    const { raw, app } = await holdsSets();
    await waits();
    for (const path of ['device.open', 'me.get', 'offline.check', 'offline.policy']) {
      call(path).mockRejectedValue(apiError('NETWORK_NOT_ALLOWED', 403));
    }
    call('records.create').mockReset();
    call('records.create').mockResolvedValue(row('new-1', 'x'));
    await app.recheckDeviceMode();
    await quiet();
    expect(app.currentDeviceBoot()).toBeNull();
    expect((await rawRows()).profiles).toEqual([]);
    expect(await sets()).toBe(0);
    expect(await wrapped()).toBe(false);
    expect((await loadGrant(PROFILE))?.deviceId).toBe('d1');
    await pass(10 * MINUTE);
    expect(call('records.create')).not.toHaveBeenCalled();
    expect(await unsent()).toEqual(['new-1']);
    // The network is an allowed one again before the page asked `me.get` in the other.
    call('me.get').mockResolvedValue(ME);
    call('device.open').mockResolvedValue(answer(raw, { fresh: true }));
    call('offline.check').mockImplementation(active);
    call('offline.policy').mockResolvedValue({ eligible: true, workingSets: [] });
    await askMe(app);
    await until(() => fake.bindings.length === 2, 'the queue has its binding again');
    for (let i = 0; i < 20 && (await unsent())?.length !== 0; i += 1) await pass(1_000);
    expect(call('records.create')).toHaveBeenCalledTimes(1);
    expect(await unsent()).toEqual([]);
  });

  it('hears it from the replay before the page asks by itself', async () => {
    const { app } = await holdsSets();
    call('me.get').mockRejectedValue(apiError('NETWORK_NOT_ALLOWED', 403));
    vi.setSystemTime(Date.now() + MINUTE);
    call('records.create').mockReset();
    const change = { kind: 'create', typeId: TASK, recordId: 'new-1', values: { title: 'x' } };
    const submitted = lastBinding().writes?.submit(change as never);
    await quiet();
    expect(await submitted).toMatchObject({ kind: 'queued' });
    await pass(6_000);
    expect(lastBinding().stop).toHaveBeenCalled();
    expect(app.currentDeviceBoot()).toBeNull();
    expect((await rawRows()).profiles).toEqual([]);
    expect(await sets()).toBe(0);
    expect(await wrapped()).toBe(false);
    expect(await unsent()).toEqual(['new-1']);
    expect(call('records.create')).not.toHaveBeenCalled();
  });

  // The database of the workspace is moved, or out of reach for a moment: nobody is refused.
  it.each(['TENANT_MOVING', 'SERVICE_UNAVAILABLE'])('keeps everything on %s', async (code) => {
    const { app } = await holdsSets();
    await waits();
    for (const path of ['device.open', 'me.get', 'offline.check', 'offline.policy']) {
      call(path).mockRejectedValue(apiError(code, 503));
    }
    await app.recheckDeviceMode();
    await askMe(app);
    await pass(10 * MINUTE);
    expect(app.currentDeviceBoot()).not.toBeNull();
    expect((await rawRows()).profiles).toHaveLength(1);
    expect(await sets()).toBe(2);
    expect(await wrapped()).toBe(true);
    expect(await unsent()).toEqual(['new-1']);
    expect(lastBinding().stop).not.toHaveBeenCalled();
    expect(lastBinding().queue.items()).toMatchObject([{ state: 'pending', problem: null }]);
  });

  it('a download that was still sealing its rows writes none after the wipe', async () => {
    const { app } = await startsWithSet();
    // Every answer came while the user was a member; the rows are sealed only after the wipe.
    let seal = () => {};
    const sealed = new Promise<void>((resolve) => {
      seal = resolve;
    });
    let sealing = 0;
    const real = crypto.subtle.encrypt;
    const spy = vi.spyOn(crypto.subtle, 'encrypt').mockImplementation(async function (
      this: SubtleCrypto,
      ...args
    ) {
      const { additionalData } = args[0] as AesGcmParams;
      const context = new TextDecoder().decode(additionalData as Uint8Array);
      if (context === offlineRowsAad(PROFILE, TASK, 0)) {
        sealing += 1;
        await sealed;
      }
      return real.apply(crypto.subtle, args);
    });
    await start(app);
    await rechecked(1);
    for (let i = 0; i < 200 && sealing === 0; i += 1) await quiet();
    expect(sealing).toBe(1);
    refuse();
    const checked = app.recheckDeviceMode();
    await quiet();
    // The end of the binding is waited for, but not for ever.
    await pass(2_000);
    await checked;
    expect((await rawRows()).profiles).toEqual([]);
    seal();
    await quiet();
    spy.mockRestore();
    expect(await sets()).toBe(0);
    expect(await wrapped()).toBe(false);
  });

  it('a binding that was still starting wraps no key after the wipe', async () => {
    const { app } = await startsWithSet();
    let go = () => {};
    fake.startsAfter = new Promise<void>((resolve) => {
      go = resolve;
    });
    await start(app, app.OFFLINE_USE_WAIT_MS);
    // A re-check that answers well waits its turn behind the binding; the next one is refused.
    await app.recheckDeviceMode();
    await quiet();
    expect(call('device.open')).toHaveBeenCalledTimes(2);
    refuse();
    await app.recheckDeviceMode();
    await quiet();
    expect(await wrapped()).toBe(false);
    go();
    await until(() => fake.bindings.length > 0, 'the first binding was made');
    await quiet();
    expect(await wrapped()).toBe(false);
    expect(await sets()).toBe(0);
    expect(lastBinding().stop).toHaveBeenCalled();
    expect(app.offlineView().held).toBeNull();
    expect(await loadGrant(PROFILE)).not.toBeNull();
  });

  // TUI01S14b: a sign-in that is too old refuses nobody. The queue's own calls open no window
  // (`queueApi`), the queue asks once for all its changes, and nothing on the device goes.
  it('a queued change refused for an old sign-in asks once, wipes nothing and is sent after the sign-in', async () => {
    const { app } = await holdsSets();
    const asked: unknown[] = [];
    const stop = app.onAppEvent<unknown>('signin-again', (wanted) => asked.push(wanted));
    const old = Object.assign(apiError('SIGNIN_REQUIRED', 403), { data: { reason: 'fresh' } });
    call('records.create').mockReset();
    call('records.create').mockRejectedValue(old);
    for (const recordId of ['new-1', 'new-2', 'new-3']) {
      const change = { kind: 'create', typeId: TASK, recordId, values: { title: 'x' } };
      const submitted = lastBinding().writes?.submit(change as never);
      await quiet();
      expect(await submitted).toMatchObject({ kind: 'queued' });
    }
    // The page reads `me` as it does by itself, and time passes: the same sign-in is not tried again.
    await askMe(app);
    await pass(10 * MINUTE);
    expect(asked).toEqual([{ reason: 'fresh', queue: true }]);
    expect(call('records.create')).toHaveBeenCalledTimes(1);
    expect(await unsent()).toEqual(['new-1', 'new-2', 'new-3']);
    expect(lastBinding().queue.items()[0]).toMatchObject({
      state: 'pending',
      problem: { code: 'SIGNIN_REQUIRED', message: 'offlineQueue:reasons.signIn' },
    });
    // No session ended: the copy, the working sets, the wrap and the binding are as they were.
    expect(lastBinding().stop).not.toHaveBeenCalled();
    expect(app.currentDeviceBoot()).not.toBeNull();
    expect((await rawRows()).profiles).toHaveLength(1);
    expect(await sets()).toBe(2);
    expect(await wrapped()).toBe(true);
    // The person signed in again, and the page read its `me` anew (the window does, S14).
    call('records.create').mockReset();
    call('records.create').mockImplementation(async (input) =>
      row((input as { id: string }).id, 'x'),
    );
    const signIn = { methods: ['email-code'], authenticatedAt: new Date().toISOString() };
    call('me.get').mockResolvedValue(meOf({ signIn: { ...signIn, accountUrl: null } }));
    await askMe(app);
    for (let i = 0; i < 20 && (await unsent())?.length !== 0; i += 1) await pass(1_000);
    expect(
      call('records.create').mock.calls.map(([input]) => (input as { id: string }).id),
    ).toEqual(['new-1', 'new-2', 'new-3']);
    expect(asked).toHaveLength(1);
    stop();
  });

  // The server refuses every call of a session without its second factor, the page's own `me.get`
  // too: for that one the rule of this file stands (the copy goes, the queue and the grant stay).
  it('a session without its second factor: asked once by the queue, the changes kept and sent after', async () => {
    const { raw, app } = await holdsSets();
    const asked: { queue?: true }[] = [];
    const stop = app.onAppEvent<{ queue?: true }>('signin-again', (wanted) => asked.push(wanted));
    const all = ['device.open', 'me.get', 'offline.check', 'offline.policy', 'records.create'];
    vi.setSystemTime(Date.now() + MINUTE);
    for (const path of all) {
      call(path).mockReset();
      call(path).mockImplementation(async () => {
        const data = { reason: 'second-factor', secondFactor: true };
        throw Object.assign(apiError('SIGNIN_REQUIRED', 403), { data });
      });
    }
    for (const recordId of ['new-1', 'new-2', 'new-3']) {
      const change = { kind: 'create', typeId: TASK, recordId, values: { title: 'x' } };
      const submitted = lastBinding().writes?.submit(change as never);
      await quiet();
      expect(await submitted).toMatchObject({ kind: 'queued' });
    }
    await pass(10 * MINUTE);
    // The queue asked once, wiped nothing and goes on waiting.
    expect(asked).toEqual([{ reason: 'second-factor', queue: true }]);
    expect(lastBinding().stop).not.toHaveBeenCalled();
    expect([await sets(), await wrapped()]).toEqual([2, true]);
    // The page hears the same refusal for its own `me.get`.
    await askMe(app);
    await pass(10 * MINUTE);
    expect(asked.filter((wanted) => wanted.queue)).toHaveLength(1);
    expect(call('records.create')).not.toHaveBeenCalled();
    expect(await unsent()).toEqual(['new-1', 'new-2', 'new-3']);
    expect((await loadGrant(PROFILE))?.deviceId).toBe('d1');
    // The second factor is set up: the session is whole, with the sign-in time it had.
    call('me.get').mockReset();
    call('me.get').mockResolvedValue(ME);
    call('device.open').mockReset();
    call('device.open').mockResolvedValue(answer(raw, { fresh: true }));
    call('offline.check').mockReset();
    call('offline.check').mockImplementation(active);
    call('offline.policy').mockReset();
    call('offline.policy').mockResolvedValue({ eligible: true, workingSets: [] });
    call('records.create').mockReset();
    call('records.create').mockImplementation(async (input) =>
      row((input as { id: string }).id, 'x'),
    );
    await askMe(app);
    for (let i = 0; i < 20 && (await unsent())?.length !== 0; i += 1) await pass(1_000);
    expect(
      call('records.create').mock.calls.map(([input]) => (input as { id: string }).id),
    ).toEqual(['new-1', 'new-2', 'new-3']);
    expect(await unsent()).toEqual([]);
    stop();
  });
});

// T21CREPAIR1 review, S1: a copy that went without a refusal leaves working sets and a wrap but no
// profile row, so no start asks `device.open` for them. `me.get` is what such a page asks.
describe('a user the server refuses at me.get', () => {
  /** An enrolled device with a working set and an unsent change, whose copy and profile row went. */
  async function withoutRow(): Promise<void> {
    await enrolled();
    await storeSets();
    const { key } = (await loadGrant(PROFILE)) as NonNullable<
      Awaited<ReturnType<typeof loadGrant>>
    >;
    const item = {
      seq: 1,
      commandId: 'c1',
      kind: 'create' as const,
      typeId: TASK,
      recordId: 'new-1',
      base: null,
      after: null,
      values: { title: 'x' },
      madeAt: new Date().toISOString(),
      tenantId: TENANT,
      userId: 'u1',
      state: 'pending' as const,
      attempts: 0,
      nextAttemptAt: null,
      problem: null,
    };
    await idbQueueStorage({ profile: PROFILE, key }).write([item], []);
    await wipeAllDeviceCopies();
    expect(await wrapped()).toBe(true);
  }
  /** Counts the writing transactions from here on. */
  function writes(): () => number {
    const spy = vi.spyOn(IDBDatabase.prototype, 'transaction');
    return () => spy.mock.calls.filter(([, mode]) => mode === 'readwrite').length;
  }

  it.each([
    ['FORBIDDEN', 403],
    ['NOT_FOUND', 404],
    ['SIGNIN_REQUIRED', 403],
    ['NETWORK_NOT_ALLOWED', 403],
  ])(
    '%s on the first load: the sets and the wrap go, the queue and the grant stay',
    async (code, status) => {
      await withoutRow();
      call('me.get').mockRejectedValue(apiError(code, status));
      const app = await loadApp();
      await start(app);
      const { router } = await import('../src/router.tsx');
      await router.load();
      await quiet();
      expect(call('device.open')).not.toHaveBeenCalled();
      expect(await sets()).toBe(0);
      expect(await wrapped()).toBe(false);
      expect((await loadGrant(PROFILE))?.deviceId).toBe('d1');
      expect(await unsent()).toEqual(['new-1']);
    },
  );

  it.each([
    ['a network error', networkError()],
    ['REFRESH_REQUIRED', apiError('REFRESH_REQUIRED', 409)],
    ['a 403 page of something in between', apiError('FORBIDDEN', 403, false)],
    ['a 503 answer', apiError('SERVICE_UNAVAILABLE', 503)],
    ['TENANT_MOVING', apiError('TENANT_MOVING', 503)],
    ['TENANT_LOCKED', apiError('TENANT_LOCKED', 402)],
  ])('%s is no refusal: everything stays', async (_name, error) => {
    await withoutRow();
    call('me.get').mockRejectedValue(error);
    const app = await loadApp();
    await start(app);
    await askMe(app);
    expect(await sets()).toBe(2);
    expect(await wrapped()).toBe(true);
    expect(await unsent()).toEqual(['new-1']);
  });

  it('is wiped once, and anew only after a me that answered', async () => {
    await withoutRow();
    call('me.get').mockRejectedValue(apiError('FORBIDDEN', 403));
    const app = await loadApp();
    await start(app);
    const written = writes();
    await askMe(app);
    const first = written();
    expect(first).toBeGreaterThan(0);
    await askMe(app);
    await askMe(app);
    expect(written()).toBe(first);
    // Admitted again (no device copy for them, so that nothing else writes), then refused again.
    call('records.create').mockRejectedValue(apiError('SERVICE_UNAVAILABLE', 503));
    call('me.get').mockResolvedValue(meOf({ features: ['core'] }));
    await askMe(app);
    await until(() => app.offlineView().held !== null, 'the queue has its binding again');
    await quiet();
    const second = written();
    call('me.get').mockRejectedValue(apiError('FORBIDDEN', 403));
    await askMe(app);
    expect(written()).toBeGreaterThan(second);
    expect(app.offlineView().held).toBeNull();
    expect(await unsent()).toEqual(['new-1']);
  });

  it('a wipe that failed is tried again with the next refusal', async () => {
    await withoutRow();
    call('me.get').mockRejectedValue(apiError('FORBIDDEN', 403));
    const app = await loadApp();
    await start(app);
    const real = IDBDatabase.prototype.transaction;
    const spies = [
      vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
        this: IDBDatabase,
        ...args: Parameters<typeof real>
      ) {
        if (args[1] === 'readwrite') throw new DOMException('no', 'AbortError');
        return real.apply(this, args);
      }),
      vi.spyOn(indexedDB, 'deleteDatabase').mockImplementation(() => {
        throw new DOMException('no', 'UnknownError');
      }),
    ];
    await askMe(app);
    for (const spy of spies) spy.mockRestore();
    expect(await sets()).toBe(2);
    await askMe(app);
    expect(await sets()).toBe(0);
    expect(await wrapped()).toBe(false);
  });

  it('a page left open without its copy hears it at the shell’s next me', async () => {
    const raw = await enrolled();
    await storeSets();
    call('device.open').mockResolvedValue(answer(raw));
    call('offline.policy').mockResolvedValue({ eligible: true, workingSets: [SET] });
    call('records.list').mockResolvedValue(ROWS);
    const app = await loadApp();
    await start(app);
    await rechecked(1);
    await render(app);
    // The build is too old: the copy and its row go, offline use goes on.
    call('device.open').mockRejectedValue(apiError('REFRESH_REQUIRED', 409));
    await app.recheckDeviceMode();
    await act(quiet);
    expect((await rawRows()).profiles).toEqual([]);
    expect(await sets()).toBe(2);
    expect(app.offlineView().held).not.toBeNull();
    for (const path of ['device.open', 'me.get', 'offline.check', 'offline.policy']) {
      call(path).mockRejectedValue(apiError('FORBIDDEN', 403));
    }
    await act(() => pass(30_000));
    expect(lastBinding().stop).toHaveBeenCalled();
    expect(app.offlineView().held).toBeNull();
    expect(await sets()).toBe(0);
    expect(await wrapped()).toBe(false);
    expect((await loadGrant(PROFILE))?.deviceId).toBe('d1');
  });

  it('whoever signs in next in this page gets a copy as before', async () => {
    call('me.get').mockRejectedValue(apiError('FORBIDDEN', 403));
    const { raw } = rawKey();
    call('device.open').mockResolvedValue(answer(raw, { fresh: true }));
    const app = await loadApp();
    await start(app);
    await askMe(app);
    expect(app.currentDeviceBoot()).toBeNull();
    call('me.get').mockResolvedValue(ME);
    await askMe(app);
    await until(() => app.currentDeviceBoot() !== null, 'a copy was opened');
    await quiet();
    expect((await rawRows()).profiles).toHaveLength(1);
  });
});

describe('the shell', () => {
  it('hands the binding to the runtime from the first render, and the next user a client only once it ended', async () => {
    await enrolled();
    browserSays(false);
    health.mockRejectedValue(networkError());
    const app = await loadApp();
    await start(app);
    await bound();
    const { offlineOf } = await import('../../../packages/runtime/src/data/cache.ts');
    const host = await render(app);
    expect(host.textContent).toContain('Stored Acme');
    const client = app.heldRuntimeClient(ME);
    expect(client && offlineOf(client)).toBe(lastBinding());

    let ended = () => {};
    vi.mocked(lastBinding().stop).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          ended = resolve;
        }),
    );
    // The server can be asked who they are.
    call('me.get').mockResolvedValue(OTHER);
    onlineManager.setOnline(true);
    await act(async () => void app.queryClient.setQueryData(['me'], OTHER as never));
    expect(host.textContent).not.toContain('Stored Acme');
    expect(app.heldRuntimeClient(OTHER)).toBeUndefined();
    await act(async () => {
      ended();
      await quiet();
      await pass(1);
    });
    expect(host.textContent).toContain('Stored Acme');
    const theirs = app.heldRuntimeClient(OTHER);
    expect(theirs).toBeDefined();
    expect(theirs).not.toBe(client);
    expect(theirs && offlineOf(theirs)).toBeUndefined();
  });

  it('draws nothing for the next user, even with their configuration there, until the offline use before has ended', async () => {
    await enrolled();
    browserSays(false);
    health.mockRejectedValue(networkError());
    const app = await loadApp();
    await start(app);
    await bound();
    const host = await render(app);
    expect(host.textContent).toContain('Stored Acme');
    let ended = () => {};
    vi.mocked(lastBinding().stop).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          ended = resolve;
        }),
    );
    call('me.get').mockResolvedValue(OTHER);
    onlineManager.setOnline(true);
    await act(async () => {
      app.queryClient.setQueryData(['me'], OTHER as never);
      // Their own configuration, read under their session, is there at once.
      app.queryClient.setQueryData(['config'], resolved(2) as never);
      await quiet();
      await pass(1);
    });
    expect(app.queryClient.getQueryData(['config'])).toEqual(resolved(2));
    expect(app.offlineEnding(OTHER)).not.toBeNull();
    expect(host.textContent).not.toContain('Stored Acme');
    await act(async () => {
      ended();
      await quiet();
      await pass(1);
    });
    expect(host.textContent).toContain('Stored Acme');
  });
});

describe('a start without a connection', () => {
  async function startsOffline() {
    const raw = await enrolled();
    browserSays(false);
    health.mockRejectedValue(networkError());
    call('me.get').mockRejectedValue(networkError());
    const app = await loadApp();
    await start(app);
    await bound();
    return { raw, app };
  }
  /** The connection is there again: the next probe finds it. */
  async function returns(): Promise<void> {
    browserSays(true);
    health.mockImplementation(async () => Response.json({ ok: true }));
    call('me.get').mockResolvedValue(ME);
    await pass(CONNECTION_PROBE_MS);
  }

  it('seeds the app from the copy and the loaders ask nobody, however long it lasts', async () => {
    const { app } = await startsOffline();
    expect(call('device.open')).not.toHaveBeenCalled();
    expect(app.currentDeviceBoot()?.offline).toBe(true);
    expect(app.queryClient.getQueryData(['me'])).toEqual(ME);
    expect(app.queryClient.getQueryData(['config'])).toEqual(resolved(1));
    expect(app.queryClient.getQueryData(['branding'])).toEqual(BRANDING);
    // The binding is there before the first render.
    expect(fake.bindings).toHaveLength(1);
    expect(app.isAway()).toBe(true);
    app.refreshAfterStart();
    vi.setSystemTime(Date.now() + 5 * MINUTE);
    const { router } = await import('../src/router.tsx');
    await router.load();
    expect(router.state.location.pathname).toBe('/');
    expect(router.state.matches.at(-1)?.status).toBe('success');
    expect(call('me.get')).not.toHaveBeenCalled();
    expect(call('config.resolved')).not.toHaveBeenCalled();
    expect(call('branding.get')).not.toHaveBeenCalled();
  });

  it('with the runtime’s client held, the loader of a page waits for nothing while the connection is away', async () => {
    const { app } = await startsOffline();
    expect(app.isAway()).toBe(true);
    // A page with a list, linked in the menu, and a shell that holds the runtime's client: the
    // start from the copy alone no longer keeps the loader from waiting.
    const PAGE = '0190a2c4-0000-7000-8000-0000000000aa';
    const TYPE = '0190a2c4-0000-7000-8000-00000000000a';
    const FIELD = '0190a2c4-0000-7000-8000-0000000000a1';
    const config = {
      ...resolved(1).config,
      navigation: [{ id: 'i-a', key: 'i_a', label: { en: 'Alpha' }, pageId: PAGE, children: [] }],
      pages: [
        {
          id: PAGE,
          key: 'alpha',
          title: { en: 'Alpha' },
          params: [],
          vars: [],
          root: {
            id: `${PAGE}-list`,
            type: 'list',
            v: 1,
            settings: { typeId: TYPE, columns: [{ field: FIELD }], sort: [], pageSize: 25 },
          },
        },
      ],
    };
    app.queryClient.setQueryData(['config'], { version: 1, config } as never);
    const client = createRuntimeQueryClient();
    const release = app.holdRuntimeClient(client, ME);
    const { loadBlocks, registry } = await import('../src/views/shell.tsx');
    await loadBlocks();
    const listed = () => call('records.list').mock.calls.length;
    let loaded = false;
    void app.loadRuntimePage(registry, `/p/${PAGE}`).then(() => {
      loaded = true;
    });
    await quiet();
    expect(loaded).toBe(true);
    expect(listed()).toBe(0);

    release();
  });

  it('starts from the copy when device.open gives no answer', async () => {
    await enrolled();
    call('device.open').mockImplementation(() => new Promise(() => undefined));
    const app = await loadApp();
    await start(app, BOOT_OPEN_TIMEOUT_MS);
    expect(app.currentDeviceBoot()?.offline).toBe(true);
    expect(onlineManager.isOnline()).toBe(false);
  });

  it('is today’s start without a grant', async () => {
    await seedCopy();
    browserSays(false);
    const app = await loadApp();
    await start(app, BOOT_DEADLINE_MS);
    expect(app.currentDeviceBoot()).toBeNull();
    expect(app.queryClient.getQueryData(['me'])).toBeUndefined();
    expect(fake.bindingLoads).toBe(0);
  });

  it('with a server that answers it is the start from the copy, whatever the browser says', async () => {
    const raw = await seedCopy();
    browserSays(false);
    const order: string[] = [];
    const notes = (path: string, value: unknown) =>
      call(path).mockImplementation(async () => {
        order.push(path);
        return value;
      });
    notes('device.open', answer(raw));
    notes('me.get', ME);
    notes('config.resolved', resolved(1));
    const app = await loadApp();
    await start(app);
    expect(order).toEqual(['device.open']);
    expect(app.currentDeviceBoot()?.offline).toBeUndefined();
    expect(app.currentDeviceBoot()?.config).toEqual(resolved(1));
    // The router's loaders ask neither `me.get` nor `config.resolved`: a warm start.
    const { router } = await import('../src/router.tsx');
    await router.load();
    expect(router.state.matches.at(-1)?.status).toBe('success');
    expect(order).toEqual(['device.open']);
    // The page's own reads go out at once and do not wait for the first probe.
    expect(onlineManager.isOnline()).toBe(true);
    expect(probes()).toBe(0);
    app.refreshAfterStart();
    await pass(BOOT_DEADLINE_MS);
    expect(order).toEqual(['device.open', 'config.resolved']);
    // A request that ends without an answer still means offline.
    call('me.get').mockRejectedValueOnce(networkError());
    await app.api.me.get().catch(() => undefined);
    expect(onlineManager.isOnline()).toBe(false);
  });

  it('is today’s start, and the copy stays, when device.open gets no answer either', async () => {
    await seedCopy();
    browserSays(false);
    call('device.open').mockRejectedValue(networkError());
    const app = await loadApp();
    await start(app);
    expect(call('device.open')).toHaveBeenCalledTimes(1);
    expect(app.currentDeviceBoot()).toBeNull();
    // The copy stays for the next start.
    expect((await rawRows()).profiles).toHaveLength(1);
  });

  it('asks device.open again at the pace of the probe; its answer replaces what was shown', async () => {
    const { raw, app } = await startsOffline();
    const client = createRuntimeQueryClient();
    app.holdRuntimeClient(client, ME);
    app.currentDeviceBoot()?.hydrate(client);
    expect(client.getQueryData(LIST)).toEqual(page(row('a', 'A'), row('b', 'B')));
    await pass(CONNECTION_PROBE_MS);
    expect(call('device.open')).not.toHaveBeenCalled();

    // The server is there but busy; then the connection goes once more.
    call('device.open').mockRejectedValueOnce(apiError('SERVICE_UNAVAILABLE', 503));
    await returns();
    await opened(1);
    expect(call('device.open')).toHaveBeenCalledTimes(1);
    call('device.open').mockRejectedValueOnce(networkError());
    await pass(CONNECTION_PROBE_MS);
    await opened(2);
    expect(call('device.open')).toHaveBeenCalledTimes(2);
    expect(app.currentDeviceBoot()?.offline).toBe(true);

    const named = meOf({ user: { ...ME.user, name: 'New name' } });
    call('me.get').mockResolvedValue(named);
    const changed = row('a', 'A2', 2);
    call('device.open').mockResolvedValue(answer(raw, { me: named, changed: [changed] }));
    await pass(CONNECTION_PROBE_MS);
    await opened(3);
    await until(() => app.currentDeviceBoot()?.offline === undefined, 'the answer took over');
    await rechecked(1);
    await quiet();
    expect(call('device.open')).toHaveBeenCalledTimes(3);
    expect(app.currentDeviceBoot()?.offline).toBeUndefined();
    // `b` came back neither same nor changed.
    expect(client.getQueryData(LIST)).toEqual(page(changed));
    expect(app.queryClient.getQueryData(['me'])).toEqual(named);
    // Seeded without the server: read again by the next who asks.
    expect(app.queryClient.getQueryState(['config'])?.isInvalidated).toBe(true);
    expect(app.queryClient.getQueryState(['branding'])?.isInvalidated).toBe(true);
    expect(lastBinding().recheckAll).toHaveBeenCalled();
    expect(fake.bindings).toHaveLength(1);
    await pass(4 * CONNECTION_PROBE_MS);
    expect(call('device.open')).toHaveBeenCalledTimes(3);
    // The copy opens without a connection again.
    expect(await bootOffline(Date.now())).not.toBeNull();
  });

  it.each([
    ['mode memory', async () => answer('', { mode: 'memory', key: null, storeId: null })],
    [
      'a refusal',
      async () => {
        throw apiError('FORBIDDEN', 403);
      },
    ],
  ])('lets the copy and what it showed go on %s', async (_name, open) => {
    const { app } = await startsOffline();
    const client = createRuntimeQueryClient();
    app.holdRuntimeClient(client, ME);
    app.currentDeviceBoot()?.hydrate(client);
    const { registerRuntimeClient } = await import('../../../packages/runtime/src/data/cache.ts');
    registerRuntimeClient(client);
    call('device.open').mockImplementation(open);
    await returns();
    await until(() => app.currentDeviceBoot() === null, 'the copy was let go');
    await quiet();
    expect(app.currentDeviceBoot()).toBeNull();
    expect((await rawRows()).profiles).toEqual([]);
    expect(client.getQueryData(LIST)).toBeUndefined();
    expect(app.queryClient.getQueryState(['config'])?.isInvalidated).toBe(true);
  });

  // T21CREPAIR1 review: the refusal after a start without a connection.
  it.each(['FORBIDDEN', 'NETWORK_NOT_ALLOWED'])(
    'on %s ends the binding first, then lets the working sets and the wrap go',
    async (code) => {
      const { app } = await startsOffline();
      await storeSets();
      let ended = () => {};
      vi.mocked(lastBinding().stop).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            ended = resolve;
          }),
      );
      call('device.open').mockRejectedValue(apiError(code, 403));
      call('offline.check').mockRejectedValue(apiError(code, 403));
      await returns();
      call('me.get').mockRejectedValue(apiError(code, 403));
      await until(() => vi.mocked(lastBinding().stop).mock.calls.length > 0, 'the binding ended');
      await quiet();
      expect(await sets()).toBe(2);
      expect(await wrapped()).toBe(true);
      ended();
      await until(() => app.currentDeviceBoot() === null, 'the copy was let go');
      await quiet();
      expect(await sets()).toBe(0);
      expect(await wrapped()).toBe(false);
      expect((await rawRows()).profiles).toEqual([]);
      expect(app.offlineView().held).toBeNull();
      // For the day the session is the profile's again.
      expect((await loadGrant(PROFILE))?.deviceId).toBe('d1');
    },
  );

  it.each(['TENANT_MOVING', 'SERVICE_UNAVAILABLE'])(
    'goes on with the copy on %s, and asks again until the server is back',
    async (code) => {
      const { raw, app } = await startsOffline();
      await storeSets();
      for (const path of ['device.open', 'offline.check']) {
        call(path).mockRejectedValue(apiError(code, 503));
      }
      await returns();
      call('me.get').mockRejectedValue(apiError(code, 503));
      await opened(1);
      await pass(CONNECTION_PROBE_MS);
      await opened(2);
      expect(app.currentDeviceBoot()?.offline).toBe(true);
      expect((await rawRows()).profiles).toHaveLength(1);
      expect(await sets()).toBe(2);
      expect(await wrapped()).toBe(true);
      expect(lastBinding().stop).not.toHaveBeenCalled();
      call('me.get').mockResolvedValue(ME);
      call('device.open').mockResolvedValue(answer(raw));
      await pass(CONNECTION_PROBE_MS);
      await until(() => app.currentDeviceBoot()?.offline === undefined, 'the answer took over');
    },
  );

  it('leaves a refusal of me.get to device.open, which also takes away what was shown', async () => {
    const { app } = await startsOffline();
    const client = createRuntimeQueryClient();
    app.holdRuntimeClient(client, ME);
    app.currentDeviceBoot()?.hydrate(client);
    const { registerRuntimeClient } = await import('../../../packages/runtime/src/data/cache.ts');
    registerRuntimeClient(client);
    let refuse = () => {};
    call('device.open').mockImplementation(
      () =>
        new Promise((_, reject) => {
          refuse = () => reject(apiError('FORBIDDEN', 403));
        }),
    );
    await returns();
    await opened(1);
    call('me.get').mockRejectedValue(apiError('FORBIDDEN', 403));
    const asked = app.queryClient.fetchQuery({ ...app.meQuery(), staleTime: 0 });
    await asked.catch(() => undefined);
    await quiet();
    expect(app.currentDeviceBoot()?.offline).toBe(true);
    refuse();
    await until(() => app.currentDeviceBoot() === null, 'the copy was let go');
    await quiet();
    expect(client.getQueryData(LIST)).toBeUndefined();
    expect(await wrapped()).toBe(false);
  });

  it('gives way to another user whom the answer names', async () => {
    const { app } = await startsOffline();
    const client = createRuntimeQueryClient();
    app.holdRuntimeClient(client, ME);
    const { raw } = rawKey();
    const theirs = { me: OTHER, storeId: 'BBBBBBBBBBBBBBBBBBBBBB', fresh: true };
    call('device.open').mockResolvedValue(answer(raw, theirs));
    await returns();
    await until(
      () => vi.mocked(lastBinding().stop).mock.calls.length > 0,
      'the binding of the first user ended',
    );
    await quiet();
    expect(app.queryClient.getQueryData(['me'])).toEqual(OTHER);
    expect(app.queryClient.getQueryData(['config'])).toBeUndefined();
    expect(app.deviceBootFor(OTHER)).toBe(app.currentDeviceBoot());
    expect(lastBinding().stop).toHaveBeenCalled();
    // They have no grant on this device.
    expect(fake.bindings).toHaveLength(1);
    expect(client.getQueryData(['me'])).toBeUndefined();
  });
});
