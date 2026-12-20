// The client's start from the device copy (T13AS07, docs/design/part-13.md 2.10, 2.11, 4.1;
// Q13.9, Q13.11): `startDevice` before the first render, the router's loaders served from the
// seeded cache, the background start without a profile, and the guard that keeps the start within
// the deadline. The API client is a fake (`@orpc/client` is replaced); IndexedDB is in memory
// (fake-indexeddb, through the runtime's test helper). Each test loads the app's modules afresh.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import {
  BOOT_DEADLINE_MS,
  type DeviceProfileRow,
  importDeviceKey,
  openDeviceStore,
  wipeAllDeviceCopies,
} from '@erp/runtime';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rawKey, rawRows } from '../../../packages/runtime/test/device/fake-idb.ts';

const fake = vi.hoisted(() => {
  const fn = () => vi.fn<(input?: unknown) => Promise<unknown>>();
  return {
    host: { app: false },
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
  isAppHost: () => fake.host.app,
}));

const PROFILE = 't1:u1';
const STORE_ID = 'AAAAAAAAAAAAAAAAAAAAAA';
const V = { permissionsVersion: 1, configVersion: 1 };
const BRANDING = { name: 'Stored Acme', logoUrl: null, colors: { primary: '#123456' } };
const RESOLVED = {
  version: 1,
  config: { recordTypes: [], navigation: [], pages: [], roles: [], heldRoleIds: [], grants: {} },
};
const meOf = (features: string[], over: Record<string, unknown> = {}) => ({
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
  features,
  permissionsVersion: V.permissionsVersion,
  configVersion: V.configVersion,
  billingAlert: null,
  locked: false,
  support: null,
  ...over,
});
const ME = meOf(['core', 'device.copy']);
const PLAIN_ME = meOf(['core']);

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

/** Stores the profile of `t1:u1` with `me`, the configuration and the branding, as a past visit. */
async function seedProfile(): Promise<string> {
  const { raw } = rawKey();
  const store = await openDeviceStore(PROFILE, await importDeviceKey(raw));
  await store.setProfile({ storeId: STORE_ID, branding: BRANDING });
  const versions = { ...V, items: [], digest: null };
  expect(await store.put(['me'], 'me', null, ME, versions)).toBe(true);
  expect(await store.put(['config'], 'config', null, RESOLVED, versions)).toBe(true);
  await store.writeLastScreen({ path: '/', keys: [['me'], ['config']] });
  await store.writeIndex();
  return raw;
}

/** The app's modules, loaded afresh. */
async function loadApp() {
  const device = await import('../src/device.ts');
  const app = await import('../src/api.ts');
  return {
    device,
    queryClient: app.queryClient,
    meQuery: app.meQuery,
    brandingQuery: app.brandingQuery,
  };
}

/** Real `setImmediate` turns (fake-indexeddb schedules with it). */
async function turns(n = 30): Promise<void> {
  for (let k = 0; k < n; k++) await new Promise<void>((resolve) => setImmediate(resolve));
}

/** Follows a promise so a test can ask whether it settled. */
function follow(promise: Promise<unknown>) {
  const state = { done: false };
  void promise.then(() => {
    state.done = true;
  });
  return state;
}

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
let mounted: { root: Root; host: HTMLElement } | null = null;

beforeEach(async () => {
  vi.resetModules();
  await wipeAllDeviceCopies();
  fake.host.app = false;
  fake.api.me.get.mockReset().mockResolvedValue(PLAIN_ME);
  fake.api.config.resolved.mockReset().mockResolvedValue(RESOLVED);
  fake.api.branding.get.mockReset().mockResolvedValue({ name: 'Fresh Acme', logoUrl: null });
  fake.api.device.open.mockReset();
  fake.api.tenants.mine.mockReset().mockResolvedValue([]);
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ colors: {} }), { status: 200 })),
  );
  window.history.replaceState(null, '', '/');
});

afterEach(async () => {
  if (mounted) {
    const { root, host } = mounted;
    await act(async () => root.unmount());
    host.remove();
    mounted = null;
  }
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await turns();
});

describe('a start with a stored profile', () => {
  it('serves the loaders from the seeded cache, then reads config and branding once', async () => {
    const raw = await seedProfile();
    fake.api.me.get.mockResolvedValue(ME);
    fake.api.device.open.mockResolvedValue(answer(raw));
    const { device, queryClient } = await loadApp();

    await device.startDevice();
    expect(fake.api.device.open).toHaveBeenCalledTimes(1);
    expect(fake.api.device.open.mock.calls[0]?.[0]).toMatchObject({ storeId: STORE_ID });
    expect(queryClient.getQueryData(['me'])).toEqual(ME);
    expect(queryClient.getQueryData(['config'])).toEqual(RESOLVED);
    expect(queryClient.getQueryData(['branding'])).toEqual(BRANDING);
    const boot = device.currentDeviceBoot();
    expect(boot?.me).toEqual(ME);
    // The shell is handed the boot only while the signed-in user is the copy's (review).
    expect(device.deviceBootFor(ME)).toBe(boot);
    expect(device.deviceBootFor(meOf(['core', 'device.copy'], { user: { id: 'u2' } }))).toBeNull();
    expect(
      device.deviceBootFor(meOf(['core', 'device.copy'], { tenant: { id: 't2' } })),
    ).toBeNull();
    expect(device.deviceBootFor(undefined)).toBeNull();

    // The router's loaders find `me` and the configuration and ask nothing.
    const { router } = await import('../src/router.tsx');
    await router.load();
    expect(router.state.location.pathname).toBe('/');
    expect(fake.api.me.get).not.toHaveBeenCalled();
    expect(fake.api.config.resolved).not.toHaveBeenCalled();
    expect(fake.api.branding.get).not.toHaveBeenCalled();

    const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    mounted = { root, host };
    await act(async () => {
      root.render(
        createElement(
          I18nextProvider,
          { i18n },
          createElement(
            QueryClientProvider,
            { client: queryClient },
            createElement(RouterProvider, { router }),
          ),
        ),
      );
    });
    // The shell drew the workspace from the seeded `me`.
    await vi.waitFor(() => expect(host.textContent).toContain('Acme'));

    // After the first render: the configuration and the branding once, in the background.
    await vi.waitFor(() => {
      expect(fake.api.config.resolved).toHaveBeenCalledTimes(1);
      expect(fake.api.branding.get).toHaveBeenCalledTimes(1);
    });
    await act(async () => turns());
    expect(fake.api.config.resolved).toHaveBeenCalledTimes(1);
    expect(fake.api.branding.get).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(['branding'])).toMatchObject({ name: 'Fresh Acme' });
    // The fetched branding is written to the profile.
    await vi.waitFor(async () => {
      const { profiles } = await rawRows();
      expect((profiles as DeviceProfileRow[])[0]?.branding?.name).toBe('Fresh Acme');
    });
    // No second `device.open`: the boot is the start.
    expect(fake.api.device.open).toHaveBeenCalledTimes(1);
  });
});

describe('a start without a stored profile', () => {
  it('opens a profile once in the background once me lists device.copy', async () => {
    const { raw } = rawKey();
    fake.api.me.get.mockResolvedValue(ME);
    fake.api.device.open.mockResolvedValue(answer(raw, { fresh: true }));
    const { device, queryClient, meQuery, brandingQuery } = await loadApp();

    await device.startDevice();
    // Today's start: nothing seeded, nothing asked yet.
    expect(fake.api.device.open).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(['me'])).toBeUndefined();
    expect(device.currentDeviceBoot()).toBeNull();

    await queryClient.fetchQuery(meQuery());
    await vi.waitFor(() => expect(device.currentDeviceBoot()).not.toBeNull());
    expect(fake.api.device.open).toHaveBeenCalledTimes(1);
    expect(fake.api.device.open).toHaveBeenCalledWith({ storeId: null, index: null });
    const { profiles } = await rawRows();
    expect((profiles as DeviceProfileRow[]).map((p) => [p.profile, p.storeId])).toEqual([
      [PROFILE, STORE_ID],
    ]);

    // It starts writing: the next `me` and the branding go into the profile.
    await queryClient.fetchQuery({ ...meQuery(), staleTime: 0 });
    await queryClient.fetchQuery(brandingQuery());
    await vi.waitFor(
      async () => {
        const rows = await rawRows();
        expect((rows.profiles as DeviceProfileRow[])[0]?.branding?.name).toBe('Fresh Acme');
        expect(rows.entries).toHaveLength(1);
      },
      { timeout: 6000 },
    );
    // Once only.
    expect(fake.api.device.open).toHaveBeenCalledTimes(1);
  });

  it('opens nothing for a support session or without device.copy', async () => {
    fake.api.me.get.mockResolvedValue(
      meOf(['core', 'device.copy'], {
        support: { staffId: 's1', expiresAt: '2026-12-09T00:00:00Z' },
      }),
    );
    const { device, queryClient, meQuery } = await loadApp();
    await device.startDevice();
    await queryClient.fetchQuery(meQuery());
    fake.api.me.get.mockResolvedValue(PLAIN_ME);
    await queryClient.fetchQuery({ ...meQuery(), staleTime: 0 });
    await turns();
    expect(fake.api.device.open).not.toHaveBeenCalled();
    expect(device.currentDeviceBoot()).toBeNull();
    expect(await rawRows()).toEqual({ profiles: [], entries: [] });
  });

  it('does nothing on the app host', async () => {
    const raw = await seedProfile();
    fake.host.app = true;
    fake.api.me.get.mockResolvedValue(ME);
    fake.api.device.open.mockResolvedValue(answer(raw));
    const { device, queryClient, meQuery } = await loadApp();
    await device.startDevice();
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
    await queryClient.fetchQuery(meQuery());
    await turns();
    expect(fake.api.device.open).not.toHaveBeenCalled();
    expect(device.currentDeviceBoot()).toBeNull();
    // The stored profile is left as it was.
    expect((await rawRows()).profiles).toHaveLength(1);
  });
});

describe('the guard', () => {
  /** Starts with `prepare` done, under fake timers, and proves the start is today's. */
  async function startsAsToday(prepare: () => void | Promise<void>): Promise<void> {
    const { device, queryClient } = await loadApp();
    await prepare();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const started = follow(device.startDevice());
    await turns();
    await vi.advanceTimersByTimeAsync(BOOT_DEADLINE_MS);
    await turns();
    expect(started.done).toBe(true);
    vi.useRealTimers();

    expect(device.currentDeviceBoot()).toBeNull();
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
    // Today's start: the router's loaders ask for `me` and the configuration.
    const { router } = await import('../src/router.tsx');
    await router.load();
    expect(fake.api.me.get).toHaveBeenCalledTimes(1);
    expect(fake.api.config.resolved).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(['me'])).toEqual(PLAIN_ME);
  }

  it('resolves within the deadline when device.open never settles', async () => {
    await seedProfile();
    fake.api.device.open.mockImplementation(() => new Promise(() => undefined));
    await startsAsToday(() => undefined);
    expect(fake.api.device.open).toHaveBeenCalledTimes(1);
  });

  it('resolves when device.open throws', async () => {
    await seedProfile();
    fake.api.device.open.mockRejectedValue(
      Object.assign(new Error('refused'), { code: 'UNAUTHENTICATED' }),
    );
    await startsAsToday(() => undefined);
    expect(fake.api.device.open).toHaveBeenCalledTimes(1);
  });

  it('resolves without crypto.subtle', async () => {
    await seedProfile();
    fake.api.device.open.mockResolvedValue(answer(rawKey().raw));
    await startsAsToday(() => {
      vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    });
    expect(fake.api.device.open).not.toHaveBeenCalled();
  });

  it('resolves when IndexedDB never opens', async () => {
    await seedProfile();
    fake.api.device.open.mockResolvedValue(answer(rawKey().raw));
    await startsAsToday(() => {
      vi.stubGlobal('indexedDB', { open: () => ({}) });
    });
    expect(fake.api.device.open).not.toHaveBeenCalled();
  });
});
