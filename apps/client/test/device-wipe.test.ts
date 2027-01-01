// The wipes of the client while the app runs (T13AS08, docs/design/part-13.md 2.9; Q13.12):
// `signOut` and the `unauthenticated` app event wipe every profile of the address; the app's `me`
// without `device.copy` or of a support session wipes the copy, under new versions it drops only
// the old entries; the tenant's mode is asked again when the page is shown and every 15 minutes:
// `memory` and a refusal wipe, a time-out, a network error, a 5xx and `TENANT_LOCKED` keep the
// profile. The API client is a fake (`@orpc/client` is replaced); IndexedDB is in memory
// (fake-indexeddb, through the runtime's test helper). Each test loads the app's modules afresh.
import {
  type DeviceEntryRow,
  type DeviceMe,
  type DeviceProfileRow,
  importDeviceKey,
  listDeviceProfiles,
  openDeviceStore,
  wipeAllDeviceCopies,
} from '@erp/runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rawKey, rawRows } from '../../../packages/runtime/test/device/fake-idb.ts';

const fake = vi.hoisted(() => {
  const fn = () => vi.fn<(input?: unknown) => Promise<unknown>>();
  return {
    api: {
      me: { get: fn() },
      config: { resolved: fn() },
      branding: { get: fn() },
      device: { open: fn() },
      tenants: { mine: fn() },
    },
  };
});

vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => false,
}));

const PROFILE = 't1:u1';
const STORE_ID = 'AAAAAAAAAAAAAAAAAAAAAA';
const V = { permissionsVersion: 1, configVersion: 1 };
const RESOLVED = {
  version: 1,
  config: { recordTypes: [], navigation: [], pages: [], roles: [], heldRoleIds: [], grants: {} },
};
const meOf = (over: Record<string, unknown> = {}) => ({
  user: { id: 'u1', email: 'a@b.c', name: 'A' },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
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
  permissionsVersion: V.permissionsVersion,
  configVersion: V.configVersion,
  billingAlert: null,
  locked: false,
  support: null,
  ...over,
});
const ME = meOf();

function answer(key: string | null, over: Record<string, unknown> = {}) {
  return {
    mode: 'device',
    storeId: STORE_ID,
    key,
    fresh: false,
    me: ME,
    types: [],
    same: [],
    changed: [],
    checkedAt: '2026-12-08T00:00:00.000Z',
    ...over,
  };
}

/** An API refusal with `code` (and `status`), as the oRPC client throws it. */
const refusal = (code: string, status: number) => Object.assign(new Error(code), { code, status });

/** Stores the profile `name` with `me` and the configuration, as a past visit did. */
async function seedProfile(name = PROFILE, versions = V): Promise<string> {
  const { raw } = rawKey();
  const store = await openDeviceStore(name, await importDeviceKey(raw));
  await store.setProfile({ storeId: STORE_ID, branding: null });
  const stored = { ...versions, items: [], digest: null };
  expect(await store.put(['me'], 'me', null, ME, stored)).toBe(true);
  expect(await store.put(['config'], 'config', null, RESOLVED, stored)).toBe(true);
  await store.writeLastScreen({ path: '/', keys: [['me'], ['config']] });
  await store.writeIndex();
  return raw;
}

/** The app's modules, loaded afresh. */
async function loadApp() {
  const device = await import('../src/device.ts');
  const app = await import('../src/api.ts');
  return { device, app };
}

type App = Awaited<ReturnType<typeof loadApp>>;
let loaded: App | null = null;

/** Starts the app from a stored profile; the boot is current afterwards. */
async function startFromCopy(): Promise<App> {
  const raw = await seedProfile();
  fake.api.device.open.mockResolvedValueOnce(answer(raw));
  loaded = await loadApp();
  await loaded.device.startDevice();
  expect(loaded.device.currentDeviceBoot()).not.toBeNull();
  return loaded;
}

/** Real `setImmediate` turns (fake-indexeddb schedules with it). */
async function turns(n = 30): Promise<void> {
  for (let k = 0; k < n; k++) await new Promise<void>((resolve) => setImmediate(resolve));
}

/** Repeats `check` (an async read) until it holds or real time runs out. */
async function eventually(check: () => Promise<boolean>, ms = 10_000): Promise<void> {
  const end = performance.now() + ms;
  while (!(await check()) && performance.now() < end) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

const emptied = async () => {
  const rows = await rawRows();
  return rows.profiles.length === 0 && rows.entries.length === 0;
};

/** Hides the page and shows it again, as a switch of tabs does. */
function hideAndShow(): void {
  for (const state of ['hidden', 'visible']) {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    document.dispatchEvent(new Event('visibilitychange'));
  }
}

beforeEach(async () => {
  vi.resetModules();
  await wipeAllDeviceCopies();
  loaded = null;
  fake.api.me.get.mockReset().mockResolvedValue(ME);
  fake.api.config.resolved.mockReset().mockResolvedValue(RESOLVED);
  fake.api.branding.get.mockReset().mockResolvedValue({ name: 'Acme', logoUrl: null });
  fake.api.device.open.mockReset();
  fake.api.tenants.mine.mockReset().mockResolvedValue([]);
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })),
  );
  window.history.replaceState(null, '', '/');
});

afterEach(async () => {
  vi.useRealTimers();
  // The boot of this test is let go, so that its listeners do nothing in the next test.
  const boot = loaded?.device.currentDeviceBoot();
  loaded?.app.emitAppEvent('signed-out');
  // Its store runs one operation at a time: once this wipe is done, so is every write (a flush,
  // the index) and the wipe queued before it, which would otherwise land in the next test.
  await boot?.wipe().catch(() => undefined);
  await turns();
  await wipeAllDeviceCopies();
  vi.unstubAllGlobals();
});

describe('signing out', () => {
  it('wipes every profile of the address and clears the cache', async () => {
    await seedProfile(PROFILE);
    await seedProfile('t2:u2');
    expect((await rawRows()).profiles).toHaveLength(2);
    loaded = await loadApp();
    loaded.app.queryClient.setQueryData(['me'], ME);

    await loaded.app.signOut();
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
    expect(loaded.app.queryClient.getQueryCache().getAll()).toEqual([]);
  });

  it('wipes every profile when the server does not answer', async () => {
    await seedProfile(PROFILE);
    await seedProfile('t2:u2');
    let down = true;
    const asked = vi.fn(async () => {
      if (down) throw new TypeError('network down');
      return new Response('{}', { status: 200 });
    });
    vi.stubGlobal('fetch', asked);
    loaded = await loadApp();
    let left = false;
    const leaving = loaded.app.signOut().then((done) => {
      left = done;
    });
    // Wiped at once, though nobody is signed out yet: the sign-out goes on asking (`SignOutGuard`).
    await vi.waitFor(async () => expect(await rawRows()).toEqual({ profiles: [], entries: [] }));
    expect(asked).toHaveBeenCalled();
    expect(left).toBe(false);
    down = false;
    window.dispatchEvent(new Event('online'));
    await leaving;
    expect(left).toBe(true);
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });

  it('names the person of this page, and for another sign-in wipes only what is theirs', async () => {
    await seedProfile(PROFILE);
    await seedProfile('t1:u2');
    const asked = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response('{"code":"ANOTHER_SESSION"}', { status: 409 }),
    );
    vi.stubGlobal('fetch', asked);
    // The page is loaded anew, which this environment only says it cannot do.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    loaded = await loadApp();
    const { queryClient, signOut } = loaded.app;
    queryClient.setQueryData(['me'], ME);
    queryClient.setQueryData(['billing', 'kept'], 'of the person');
    const ended = vi.fn();
    void signOut().then(ended, ended);
    await vi.waitFor(async () => expect(await listDeviceProfiles()).toHaveLength(1));
    await turns();
    expect(asked.mock.calls.map(([, init]) => init?.headers)).toMatchObject([
      { 'x-erp-sign-out-of': ME.user.id },
    ]);
    expect(queryClient.getQueryData(['billing', 'kept'])).toBeUndefined();
    expect((await listDeviceProfiles()).map(({ profile }) => profile)).toEqual(['t1:u2']);
    const { entries } = await rawRows();
    expect(entries.map((row) => (row as { profile: string }).profile)).toEqual(['t1:u2', 't1:u2']);
    expect(ended).not.toHaveBeenCalled();
  });

  it('wipes every profile when IndexedDB refuses the transaction of the wipe', async () => {
    await seedProfile(PROFILE);
    await seedProfile('t2:u2');
    loaded = await loadApp();
    const real = IDBDatabase.prototype.transaction;
    const refused = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
      this: IDBDatabase,
      ...args: Parameters<typeof real>
    ) {
      if (args[1] === 'readwrite') {
        throw new DOMException('The connection is closing.', 'InvalidStateError');
      }
      return real.apply(this, args);
    });
    await loaded.app.signOut();
    refused.mockRestore();
    expect(await listDeviceProfiles()).toEqual([]);
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });

  it('lets the boot go: nothing is handed to the runtime any more', async () => {
    const { app, device } = await startFromCopy();
    await app.signOut();
    expect(device.currentDeviceBoot()).toBeNull();
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });
});

describe('after the boot was let go', () => {
  const NEXT_STORE = 'BBBBBBBBBBBBBBBBBBBBBB';

  it('the next sign-in in the same page opens a profile in the background', async () => {
    const { app, device } = await startFromCopy();
    await app.signOut();
    expect(device.currentDeviceBoot()).toBeNull();
    expect(fake.api.device.open).toHaveBeenCalledTimes(1);

    // The next session: another key and another store id.
    fake.api.device.open.mockResolvedValueOnce(
      answer(rawKey().raw, { fresh: true, storeId: NEXT_STORE }),
    );
    await app.queryClient.fetchQuery({ ...app.meQuery(), staleTime: 0 });
    await eventually(async () => device.currentDeviceBoot() !== null);
    expect(fake.api.device.open).toHaveBeenCalledTimes(2);
    expect(fake.api.device.open.mock.calls[1]?.[0]).toEqual({ storeId: null, index: null });
    expect(device.currentDeviceBoot()?.answer.storeId).toBe(NEXT_STORE);
    const rows = await rawRows();
    expect((rows.profiles as DeviceProfileRow[]).map((p) => [p.profile, p.storeId])).toEqual([
      [PROFILE, NEXT_STORE],
    ]);
    // Nothing of the session before is left.
    expect(rows.entries).toEqual([]);
  });

  it('a me without device.copy opens nothing; the feature back opens a profile', async () => {
    const { app, device } = await startFromCopy();
    fake.api.me.get.mockResolvedValue(meOf({ features: ['core'] }));
    await app.queryClient.fetchQuery({ ...app.meQuery(), staleTime: 0 });
    expect(device.currentDeviceBoot()).toBeNull();
    await eventually(emptied);
    await app.queryClient.fetchQuery({ ...app.meQuery(), staleTime: 0 });
    await turns();
    expect(fake.api.device.open).toHaveBeenCalledTimes(1);
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });

    fake.api.me.get.mockResolvedValue(ME);
    fake.api.device.open.mockResolvedValueOnce(
      answer(rawKey().raw, { fresh: true, storeId: NEXT_STORE }),
    );
    await app.queryClient.fetchQuery({ ...app.meQuery(), staleTime: 0 });
    await eventually(async () => device.currentDeviceBoot() !== null);
    expect(fake.api.device.open).toHaveBeenCalledTimes(2);
    expect(((await rawRows()).profiles as DeviceProfileRow[]).map((p) => p.storeId)).toEqual([
      NEXT_STORE,
    ]);
  });

  it('mode memory at the re-check opens nothing more for this page', async () => {
    const { app, device } = await startFromCopy();
    fake.api.device.open.mockResolvedValueOnce(
      answer(null, { mode: 'memory', storeId: null, fresh: true }),
    );
    hideAndShow();
    await eventually(emptied);
    expect(device.currentDeviceBoot()).toBeNull();
    await app.queryClient.fetchQuery({ ...app.meQuery(), staleTime: 0 });
    await turns();
    expect(fake.api.device.open).toHaveBeenCalledTimes(2);
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });
});

describe('a refused session', () => {
  it('wipes every profile on the unauthenticated event', async () => {
    await seedProfile(PROFILE);
    await seedProfile('t2:u2');
    loaded = await loadApp();
    loaded.app.emitAppEvent('unauthenticated');
    await eventually(emptied);
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });

  it('lets the current boot go', async () => {
    const { app, device } = await startFromCopy();
    app.emitAppEvent('unauthenticated');
    expect(device.currentDeviceBoot()).toBeNull();
    await eventually(emptied);
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });
});

describe("the app's me", () => {
  it('without device.copy wipes the copy and lets the boot go', async () => {
    const { app, device } = await startFromCopy();
    fake.api.me.get.mockResolvedValue(meOf({ features: ['core'] }));
    await app.queryClient.fetchQuery({ ...app.meQuery(), staleTime: 0 });
    expect(device.currentDeviceBoot()).toBeNull();
    await eventually(emptied);
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });

  it('of a support session wipes the copy', async () => {
    const { app, device } = await startFromCopy();
    fake.api.me.get.mockResolvedValue(
      meOf({ support: { staffId: 's1', expiresAt: '2026-12-09T00:00:00Z' } }),
    );
    await app.queryClient.fetchQuery({ ...app.meQuery(), staleTime: 0 });
    expect(device.currentDeviceBoot()).toBeNull();
    await eventually(emptied);
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });

  // T13AS11 (review of T13AS08, open point 1): one profile per address, and it is not this one.
  it('of another user lets the boot go and wipes the copy; a profile of that user opens', async () => {
    const { app, device } = await startFromCopy();
    const boot = device.currentDeviceBoot();
    const other = meOf({ user: { id: 'u2', email: 'b@b.c', name: 'B' } });
    fake.api.me.get.mockResolvedValue(other);
    fake.api.device.open.mockResolvedValueOnce(
      answer(rawKey().raw, { fresh: true, storeId: 'BBBBBBBBBBBBBBBBBBBBBB', me: other }),
    );
    await app.queryClient.fetchQuery({ ...app.meQuery(), staleTime: 0 });
    expect(boot?.wiped).toBe(true);
    expect(device.deviceBootFor(ME)).toBeNull();
    await eventually(async () => device.deviceBootFor(other) !== null);
    expect(device.deviceBootFor(other)).not.toBe(boot);
    const rows = await rawRows();
    expect((rows.profiles as DeviceProfileRow[]).map((p) => p.profile)).toEqual(['t1:u2']);
    // Nothing of the first user's copy is left.
    expect(rows.entries).toEqual([]);
  });

  // T13AS11 (review of T13AS08, open point 3): the runtime's `me` wiped the profile, the app's
  // `me` still lists the feature: the page does not go on without a copy until it is reloaded.
  it('lets go a boot the runtime already wiped and opens a new profile', async () => {
    const { app, device } = await startFromCopy();
    const boot = device.currentDeviceBoot();
    await boot?.follow(meOf({ features: ['core'] }) as DeviceMe);
    expect(boot?.wiped).toBe(true);
    await eventually(emptied);
    fake.api.device.open.mockResolvedValueOnce(
      answer(rawKey().raw, { fresh: true, storeId: 'BBBBBBBBBBBBBBBBBBBBBB' }),
    );
    await app.queryClient.fetchQuery({ ...app.meQuery(), staleTime: 0 });
    await eventually(async () => (device.currentDeviceBoot() ?? boot) !== boot);
    expect(device.currentDeviceBoot()).not.toBeNull();
    expect(device.currentDeviceBoot()?.wiped).toBe(false);
    expect(((await rawRows()).profiles as DeviceProfileRow[]).map((p) => p.storeId)).toEqual([
      'BBBBBBBBBBBBBBBBBBBBBB',
    ]);
  });

  // T13AS11 (review of T13AS08, open point 2): the answer that brings the new versions is the
  // one written under them, not the one of the next poll.
  it('under new versions writes that very me under them', async () => {
    const { app } = await startFromCopy();
    fake.api.me.get.mockResolvedValue(meOf({ permissionsVersion: 2 }));
    await app.queryClient.fetchQuery({ ...app.meQuery(), staleTime: 0 });
    const written = async () =>
      ((await rawRows()).entries as DeviceEntryRow[]).map((e) => [
        e.kind,
        e.permissionsVersion,
        e.configVersion,
      ]);
    await eventually(async () => (await written()).length === 1, 6000);
    expect(await written()).toEqual([['me', 2, 1]]);
    expect(fake.api.me.get).toHaveBeenCalledTimes(1);
  });

  it('under new versions drops only the entries of the old ones', async () => {
    const { app, device } = await startFromCopy();
    const before = (await rawRows()).entries as DeviceEntryRow[];
    expect(before.length).toBeGreaterThan(0);
    fake.api.me.get.mockResolvedValue(meOf({ configVersion: 2 }));
    await app.queryClient.fetchQuery({ ...app.meQuery(), staleTime: 0 });
    await eventually(async () => (await rawRows()).entries.length === 0);
    expect((await rawRows()).entries).toEqual([]);
    // The profile stays and the boot goes on; the new `me` is written under the new versions.
    expect((await rawRows()).profiles).toHaveLength(1);
    expect(device.currentDeviceBoot()).not.toBeNull();
    await app.queryClient.fetchQuery({ ...app.meQuery(), staleTime: 0 });
    await eventually(async () => (await rawRows()).entries.length > 0, 6000);
    const after = (await rawRows()).entries as DeviceEntryRow[];
    expect(after.map((e) => [e.kind, e.permissionsVersion, e.configVersion])).toEqual([
      ['me', 1, 2],
    ]);
  });
});

describe("the tenant's mode while the app is open", () => {
  it('is asked again with no index when the page is shown, and memory wipes every profile', async () => {
    const { device } = await startFromCopy();
    await seedProfile('t2:u2');
    fake.api.device.open.mockResolvedValueOnce(
      answer(null, { mode: 'memory', storeId: null, fresh: true }),
    );
    hideAndShow();
    await eventually(emptied);
    expect(fake.api.device.open).toHaveBeenCalledTimes(2);
    expect(fake.api.device.open.mock.calls[1]?.[0]).toEqual({ storeId: STORE_ID, index: null });
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
    expect(device.currentDeviceBoot()).toBeNull();

    // Nothing is asked or written any more.
    hideAndShow();
    await turns();
    expect(fake.api.device.open).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['FORBIDDEN', 403],
    ['NOT_FOUND', 404],
    ['UNAUTHENTICATED', 401],
    ['VALIDATION', 400],
  ])('wipes on the refusal %s', async (code, status) => {
    const { device } = await startFromCopy();
    fake.api.device.open.mockRejectedValueOnce(refusal(code, status));
    hideAndShow();
    await eventually(emptied);
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
    expect(device.currentDeviceBoot()).toBeNull();
  });

  it.each([
    ['a network error', new TypeError('Failed to fetch')],
    ['a 5xx answer', refusal('INTERNAL_SERVER_ERROR', 500)],
    ['a locked workspace', refusal('TENANT_LOCKED', 402)],
  ])('keeps the profile on %s', async (_what, error) => {
    const { device } = await startFromCopy();
    fake.api.device.open.mockRejectedValueOnce(error);
    hideAndShow();
    await turns(60);
    expect(fake.api.device.open).toHaveBeenCalledTimes(2);
    expect((await rawRows()).profiles).toHaveLength(1);
    expect(device.currentDeviceBoot()).not.toBeNull();
  });

  it('between the two factors of a sign-in it is not asked, and a refusal of then wipes nothing', async () => {
    const { beginRest, endRest } = await import('@erp/runtime');
    const { device } = await startFromCopy();
    // Asked just before the first factor went out, which ends the session.
    fake.api.device.open.mockImplementationOnce(async () => {
      beginRest();
      throw refusal('UNAUTHENTICATED', 401);
    });
    hideAndShow();
    await turns(60);
    hideAndShow();
    await turns(60);
    expect(fake.api.device.open).toHaveBeenCalledTimes(2);
    expect((await rawRows()).profiles).toHaveLength(1);
    expect(device.currentDeviceBoot()).not.toBeNull();
    await endRest(async () => true);
    fake.api.device.open.mockResolvedValueOnce(answer(null));
    hideAndShow();
    await turns(60);
    expect(fake.api.device.open).toHaveBeenCalledTimes(3);
  });

  it('keeps the profile on a time-out, and keeps a device answer', async () => {
    const { device } = await startFromCopy();
    const { BOOT_OPEN_TIMEOUT_MS } = await import('@erp/runtime');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    fake.api.device.open.mockImplementationOnce(() => new Promise(() => undefined));
    hideAndShow();
    await vi.advanceTimersByTimeAsync(BOOT_OPEN_TIMEOUT_MS + 10);
    await turns();
    expect((await rawRows()).profiles).toHaveLength(1);
    expect(device.currentDeviceBoot()).not.toBeNull();

    fake.api.device.open.mockResolvedValueOnce(answer(rawKey().raw, { fresh: true }));
    hideAndShow();
    await turns(60);
    expect(fake.api.device.open).toHaveBeenCalledTimes(3);
    const profiles = (await rawRows()).profiles as DeviceProfileRow[];
    expect(profiles.map((p) => p.profile)).toEqual([PROFILE]);
    expect(device.currentDeviceBoot()).not.toBeNull();
  });

  it('is asked again about every 15 minutes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const { device } = await startFromCopy();
    fake.api.device.open.mockResolvedValueOnce(
      answer(null, { mode: 'memory', storeId: null, fresh: true }),
    );
    await vi.advanceTimersByTimeAsync(device.MODE_RECHECK_MS - 1000);
    expect(fake.api.device.open).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    vi.useRealTimers();
    await eventually(emptied);
    expect(fake.api.device.open).toHaveBeenCalledTimes(2);
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });
});

describe('the background reads after the start', () => {
  it('wait until the first screen from the copy is drawn', async () => {
    const { device } = await startFromCopy();
    const boot = device.currentDeviceBoot();
    if (!boot) throw new Error('no boot');
    let draw: () => void = () => undefined;
    boot.drawn = () =>
      new Promise<void>((resolve) => {
        draw = resolve;
      });
    device.refreshAfterStart();
    await turns();
    expect(fake.api.config.resolved).not.toHaveBeenCalled();
    draw();
    await vi.waitFor(() => expect(fake.api.config.resolved).toHaveBeenCalledTimes(1));
  });
});
