// What the settings page "Data on devices" asks of the client's copy (T13AS09, docs/design/part-13.md
// 2.8): `stopDeviceCopy` ("keep nothing" saved) lets the boot go, wipes every profile and nothing
// is written afterwards, also by a background open that was on its way; `resumeDeviceCopy`
// ("keep a copy" saved) opens a profile in the background at once. The API client is a fake
// (`@orpc/client` is replaced); IndexedDB is in memory (fake-indexeddb, through the runtime's
// test helper). Each test loads the app's modules afresh.
import { importDeviceKey, openDeviceStore, wipeAllDeviceCopies } from '@erp/runtime';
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
const NEXT_STORE = 'BBBBBBBBBBBBBBBBBBBBBB';
const V = { permissionsVersion: 1, configVersion: 1 };
const RESOLVED = {
  version: 1,
  config: { recordTypes: [], navigation: [], pages: [], roles: [], heldRoleIds: [], grants: {} },
};
const ME = {
  user: { id: 'u1', email: 'a@b.c', name: 'A' },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: {
    customize: true,
    manageMembers: false,
    'config.edit.pages': true,
    'config.edit.data': true,
    'config.edit.workflows': true,
    'config.edit.roles': true,
    'config.publish': true,
  },
  features: ['core', 'device.copy'],
  permissionsVersion: V.permissionsVersion,
  configVersion: V.configVersion,
  billingAlert: null,
  locked: false,
  support: null,
};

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

/** Stores the profile with `me` and the configuration, as a past visit did. */
async function seedProfile(): Promise<string> {
  const { raw } = rawKey();
  const store = await openDeviceStore(PROFILE, await importDeviceKey(raw));
  await store.setProfile({ storeId: STORE_ID, branding: null });
  const stored = { ...V, items: [], digest: null };
  expect(await store.put(['me'], 'me', null, ME, stored)).toBe(true);
  expect(await store.put(['config'], 'config', null, RESOLVED, stored)).toBe(true);
  await store.writeLastScreen({ path: '/', keys: [['me'], ['config']] });
  await store.writeIndex();
  return raw;
}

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

async function eventually(check: () => Promise<boolean>, ms = 10_000): Promise<void> {
  const end = performance.now() + ms;
  while (!(await check()) && performance.now() < end) {
    await new Promise<void>((resolve) => setImmediate(resolve));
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
  loaded?.app.emitAppEvent('signed-out');
  await turns();
  await wipeAllDeviceCopies();
  vi.unstubAllGlobals();
});

describe('keep nothing saved', () => {
  it('lets the boot go and wipes every profile at once; nothing is written afterwards', async () => {
    const { app, device } = await startFromCopy();
    await device.stopDeviceCopy();
    expect(device.currentDeviceBoot()).toBeNull();
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });

    await app.queryClient.fetchQuery({ ...app.meQuery(), staleTime: 0 });
    await turns();
    expect(fake.api.device.open).toHaveBeenCalledTimes(1);
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });

  it('keeps nothing from a background open that was on its way', async () => {
    const { device } = await startFromCopy();
    await device.stopDeviceCopy();

    // "Keep a copy" saved, so a background open starts; "keep nothing" is saved before it answers.
    let answerOpen: (value: unknown) => void = () => {};
    fake.api.device.open.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerOpen = resolve;
        }),
    );
    device.resumeDeviceCopy();
    await turns();
    expect(fake.api.device.open).toHaveBeenCalledTimes(2);
    await device.stopDeviceCopy();

    answerOpen(answer(rawKey().raw, { fresh: true, storeId: NEXT_STORE }));
    await turns(60);
    expect(device.currentDeviceBoot()).toBeNull();
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });
});

describe('keep a copy saved', () => {
  it('opens a profile in the background at once', async () => {
    const { device } = await startFromCopy();
    await device.stopDeviceCopy();
    fake.api.device.open.mockResolvedValueOnce(
      answer(rawKey().raw, { fresh: true, storeId: NEXT_STORE }),
    );
    device.resumeDeviceCopy();
    await eventually(async () => device.currentDeviceBoot() !== null);
    expect(fake.api.device.open.mock.calls[1]?.[0]).toEqual({ storeId: null, index: null });
    expect(device.currentDeviceBoot()?.answer.storeId).toBe(NEXT_STORE);
  });
});
