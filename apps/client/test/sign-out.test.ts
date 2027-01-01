// Signing out with offline use, and what the app adds to the wipe rules (T21CS10a,
// docs/design/part-21.md 2.16; Q21.45, Q21.46; case T21C 11): the question about unsent changes, the
// order of a sign-out, each of its callers when the user declines, a refused session, a start
// without a copy, and another user in the same page. The API client is a fake; IndexedDB is in
// memory (fake-indexeddb) and the binding is the real one. Each test loads the app's modules afresh.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import {
  enrollDevice,
  idbQueueStorage,
  importDeviceKey,
  loadGrant,
  type OfflineBinding,
  type OfflineRuntime,
  openDeviceStore,
  wipeOnSignOut,
} from '@erp/runtime';
import { onlineManager, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, createElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { rawKey, rawStores } from '../../../packages/runtime/test/device/fake-idb.ts';
import { idle, watchCrypto } from '../../../packages/runtime/test/tabs-fakes.ts';
import { otherTab } from './session-channel.ts';

watchCrypto();

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => {
  const fn = () => vi.fn<(input?: unknown) => Promise<unknown>>();
  return {
    /** What happened, in order. */
    log: [] as string[],
    api: {
      me: { get: fn() },
      config: { resolved: fn() },
      branding: { get: fn() },
      device: { open: fn() },
      tenants: { mine: fn() },
      offline: { policy: fn(), check: fn(), deviceRevoke: fn() },
      records: { create: fn(), update: fn(), remove: fn(), get: fn(), list: fn() },
    },
  };
});
vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => false,
}));
vi.mock('../src/pwa/push.ts', () => ({
  disablePush: async () => void fake.log.push('disablePush'),
}));

const PROFILE = 't1:u1';
const DEVICE_ID = 'device-1';
const NOW = Date.UTC(2026, 11, 22, 9, 0, 0);
const DAY = 86_400_000;
const V = { permissionsVersion: 1, configVersion: 1 };
const RESOLVED = {
  version: 1,
  config: { recordTypes: [], navigation: [], pages: [], roles: [], heldRoleIds: [], grants: {} },
};
const meOf = (over: Record<string, unknown> = {}) => ({
  user: { id: 'u1', email: 'a@b.c', name: 'Ann Lee' },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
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
const apiError = (code: string, status: number) => Object.assign(new Error(code), { code, status });

// ---------- the device ----------

/** A copy, a grant and `changes` unsent changes of `t1:u1`; answers the session's device key. */
async function seed(changes: number): Promise<string> {
  const { raw } = rawKey();
  const store = await openDeviceStore(PROFILE, await importDeviceKey(raw));
  await store.setProfile({ storeId: 'AAAAAAAAAAAAAAAAAAAAAA', branding: null });
  await store.put(['me'], 'me', null, ME, { ...V, items: [], digest: null });
  await store.writeIndex();
  const until = new Date(Date.now() + 3 * DAY).toISOString();
  const enroll = async () => ({ deviceId: DEVICE_ID, until, maxDays: 3 });
  const { key } = await enrollDevice({ offline: { enroll } }, 'Phone', ME, raw);
  const items = Array.from({ length: changes }, (_, n) => ({
    seq: n + 1,
    commandId: `c${n + 1}`,
    kind: 'create' as const,
    typeId: 'task',
    recordId: `new-${n + 1}`,
    base: null,
    after: null,
    values: { title: 'x' },
    madeAt: new Date().toISOString(),
    tenantId: 't1',
    userId: 'u1',
    state: 'pending' as const,
    attempts: 0,
    nextAttemptAt: null,
    problem: null,
  }));
  await idbQueueStorage({ profile: PROFILE, key }).write(items, []);
  return raw;
}

type Raw = { profile: string; seq?: number; wrap?: unknown };
/** The stores that hold a row, by name; the queue without its counter. */
async function filled(profile = PROFILE): Promise<string[]> {
  const stores = Object.entries((await rawStores()) as Record<string, Raw[]>);
  return stores
    .filter(([, rows]) => rows.some((r) => r.profile === profile && r.seq !== 0))
    .map(([name]) => name)
    .sort();
}

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
/** Taken before the clock is faked. */
const realTimeout = globalThis.setTimeout;

async function until(check: () => boolean | Promise<boolean>, what: string): Promise<void> {
  for (let i = 0; i < 1_500; i += 1) {
    if (await check()) return;
    if (i < 300) await turn();
    else await new Promise<void>((resolve) => realTimeout(resolve, 2));
  }
  throw new Error(`never: ${what}`);
}

/** What a start loads one after another: offline use, the binding, live.ts. */
const LOADS_IN_A_ROW = 4;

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

// ---------- the app ----------

async function loadApp() {
  const [device, app, offline, view] = await Promise.all([
    import('../src/device.ts'),
    import('../src/api.ts'),
    import('../src/offline.ts'),
    import('../src/offline-view.ts'),
  ]);
  return { ...device, ...app, ...offline, ...view };
}
type App = Awaited<ReturnType<typeof loadApp>>;
let app: App;

/** The app started from the copy, its binding there; `changes` wait because the server is busy. */
async function started(changes: number): Promise<void> {
  const key = await seed(changes);
  fake.api.device.open.mockResolvedValue({
    mode: 'device',
    storeId: 'AAAAAAAAAAAAAAAAAAAAAA',
    key,
    fresh: false,
    me: ME,
    types: [],
    same: [],
    changed: [],
    checkedAt: new Date().toISOString(),
  });
  app = await loadApp();
  await app.startDevice();
  await until(() => app.offlineView().held !== null, 'offline use is there');
  await quiet();
  expect(waiting()).toBe(changes);
  fake.log.length = 0;
}
const bindingOf = () => app.offlineView().held?.offline as OfflineBinding | undefined;
const waiting = () => bindingOf()?.queue.items().length;
const before = async () => void fake.log.push('before');

/** A page with offline use whose user answers the question of a sign-out with `answer`. */
function heldWith(answer: boolean) {
  const maySignOut = vi.fn(async () => answer);
  // Another profile's: the shell itself shows nothing of it.
  app.showOffline({
    held: { profile: 'x:y', deviceId: DEVICE_ID, offline: {} as OfflineRuntime, maySignOut },
  });
  return maySignOut;
}

let confirmed: ReturnType<typeof vi.fn<(text?: string) => boolean>>;
let i18n: Awaited<ReturnType<typeof initI18n>>;
beforeAll(async () => {
  const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
  i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
});

beforeEach(async () => {
  vi.resetModules();
  await wipeOnSignOut();
  fake.log.length = 0;
  for (const group of Object.values(fake.api))
    for (const call of Object.values(group)) call.mockReset();
  fake.api.me.get.mockResolvedValue(ME);
  fake.api.config.resolved.mockResolvedValue(RESOLVED);
  fake.api.branding.get.mockResolvedValue({ name: 'Acme', logoUrl: null });
  fake.api.tenants.mine.mockResolvedValue({ tenants: [] });
  fake.api.offline.policy.mockResolvedValue({ eligible: true, workingSets: [] });
  fake.api.offline.check.mockImplementation(async () => ({
    grant: {
      state: 'active',
      reason: null,
      until: new Date(Date.now() + 3 * DAY).toISOString(),
      maxDays: 3,
    },
    ...V,
    types: [],
    same: [],
    changed: [],
    checkedAt: new Date().toISOString(),
  }));
  fake.api.offline.deviceRevoke.mockImplementation(async (input) => {
    fake.log.push(`deviceRevoke ${(input as { deviceId: string }).deviceId}`);
    return {};
  });
  fake.api.records.create.mockRejectedValue(apiError('SERVICE_UNAVAILABLE', 503));
  confirmed = vi.fn<(text?: string) => boolean>(() => true);
  vi.stubGlobal('confirm', confirmed);
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/auth/sign-out') {
        const stores = await filled();
        fake.log.push(`sign-out, stored: ${stores.join(' ')}`);
      }
      return Response.json(url === '/api/health' ? { ok: true } : {});
    }),
  );
  window.history.replaceState(null, '', '/');
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    now: NOW,
  });
});

let unmount: (() => void) | null = null;

afterEach(async () => {
  await act(async () => unmount?.());
  unmount = null;
  app.emitAppEvent('signed-out');
  await quiet();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  onlineManager.setOnline(true);
});

// ---------------------------------------------------------------------------------------------

describe('T21C 11: signing out with unsent changes', () => {
  it('T21C 11: asks with their number; declined, it answers false and nothing at all happens', async () => {
    await started(2);
    const stores = await rawStores();
    app.queryClient.setQueryData(['records'], 1);
    confirmed.mockReturnValue(false);
    expect(await app.signOut({ before })).toBe(false);
    expect(confirmed.mock.calls).toEqual([
      ['2 changes are not sent yet; signing out deletes them. Sign out?'],
    ]);
    await quiet();
    expect(fake.log).toEqual([]);
    expect(await rawStores()).toEqual(stores);
    expect(app.queryClient.getQueryData(['records'])).toBe(1);
    expect(app.offlineView().held).not.toBeNull();
    expect(app.currentDeviceBoot()).not.toBeNull();
    expect(waiting()).toBe(2);
  });

  it('T21C 11: confirmed, first the push, then the device, then the session, then every store', async () => {
    await started(1);
    const binding = bindingOf();
    expect(await app.signOut({ before })).toBe(true);
    expect(confirmed.mock.calls).toEqual([
      ['1 change is not sent yet; signing out deletes it. Sign out?'],
    ]);
    // Each step sees the stores still full: they are emptied last.
    expect(fake.log).toEqual([
      'before',
      `deviceRevoke ${DEVICE_ID}`,
      'sign-out, stored: entries offline profiles queue',
    ]);
    await quiet();
    expect(Object.values(await rawStores()).flat()).toEqual([]);
    expect(app.offlineView().held).toBeNull();
    expect(binding?.writes?.active()).toBe(false);
  });

  it('gives up what a screen of the person still does', async () => {
    app = await loadApp();
    const { ownCache } = await import('@erp/runtime');
    const mine = ownCache(app.queryClient);
    expect(await app.signOut()).toBe(true);
    mine.setQueryData(['late'], 'of the person');
    expect(app.queryClient.getQueryData(['late'])).toBeUndefined();
  });

  it('drops what the signup form kept of the person', async () => {
    app = await loadApp();
    window.sessionStorage.setItem('signup.asked', '{"user":"u1"}');
    expect(await app.signOut()).toBe(true);
    expect(window.sessionStorage.getItem('signup.asked')).toBeNull();
  });

  it('with an empty queue it asks nothing; without offline use it revokes nothing either', async () => {
    await started(0);
    expect(await app.signOut({ before })).toBe(true);
    expect(confirmed).not.toHaveBeenCalled();
    expect(fake.log.slice(0, 2)).toEqual(['before', `deviceRevoke ${DEVICE_ID}`]);
    expect(await filled()).toEqual([]);
    fake.log.length = 0;
    expect(await app.signOut()).toBe(true);
    expect(fake.log).toEqual(['sign-out, stored: ']);
  });

  it('a device that cannot be revoked does not hold up the sign-out', async () => {
    await started(0);
    fake.api.offline.deviceRevoke.mockImplementation(() => new Promise(() => undefined));
    const done = app.signOut();
    await quiet();
    expect(fake.log).toEqual([]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await done).toBe(true);
    expect(await filled()).toEqual([]);
  });

  it('a server that does not answer the sign-out does not keep the device from being emptied', async () => {
    await started(1);
    const answered = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation((url, init) => {
      if (url !== '/api/auth/sign-out') return answered?.(url, init) as Promise<Response>;
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      });
    });
    let ended = false;
    void app.signOut().then(() => {
      ended = true;
    });
    await quiet();
    await vi.advanceTimersByTimeAsync(9_999);
    await quiet();
    expect(await filled()).toContain('queue');
    await vi.advanceTimersByTimeAsync(1);
    await quiet();
    expect(Object.values(await rawStores()).flat()).toEqual([]);
    // Nobody is told that it is done before the server has said so, which it does at the next try.
    expect(ended).toBe(false);
    vi.mocked(fetch).mockImplementation(async () => Response.json({}));
    await vi.advanceTimersByTimeAsync(2_000);
    await quiet();
    expect(ended).toBe(true);
  });

  it.each([
    ['whose start failed, on the error page', null],
    ['whose binding is not there yet', ME],
  ])('T21C 11: a page %s asks about the changes of this device too', async (_name, me) => {
    await seed(2);
    fake.api.device.open.mockRejectedValue(apiError('SERVICE_UNAVAILABLE', 503));
    fake.api.me.get.mockRejectedValue(apiError('SERVICE_UNAVAILABLE', 503));
    app = await loadApp();
    if (me) app.queryClient.setQueryData(['me'], me as never);
    else await app.startDevice();
    await quiet();
    expect(app.offlineView().held).toBeNull();
    const stores = await rawStores();
    confirmed.mockReturnValue(false);
    expect(await app.signOut({ before })).toBe(false);
    expect(confirmed.mock.calls).toEqual([
      ['2 changes are not sent yet; signing out deletes them. Sign out?'],
    ]);
    expect(fake.log).toEqual([]);
    expect(await rawStores()).toEqual(stores);
    confirmed.mockReturnValue(true);
    expect(await app.signOut({ before })).toBe(true);
    expect(fake.log.slice(0, 2)).toEqual(['before', `deviceRevoke ${DEVICE_ID}`]);
    expect(Object.values(await rawStores()).flat()).toEqual([]);
  });

  it('a page without a binding asks nothing about another user’s changes', async () => {
    await seed(2);
    app = await loadApp();
    app.queryClient.setQueryData(['me'], OTHER as never);
    expect(await app.signOut()).toBe(true);
    expect(confirmed).not.toHaveBeenCalled();
    expect(fake.api.offline.deviceRevoke).not.toHaveBeenCalled();
  });

  it('the app can ask in its own way', async () => {
    await started(2);
    const ask = vi.fn(async () => false);
    app.setAskSignOut(ask);
    expect(await app.signOut()).toBe(false);
    expect(ask.mock.calls).toEqual([[2]]);
    expect(confirmed).not.toHaveBeenCalled();
  });
});

describe('the callers of signOut stop when the user declines', () => {
  async function render(node: ReactNode): Promise<HTMLElement> {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    unmount = () => {
      root.unmount();
      host.remove();
    };
    const queries = createElement(QueryClientProvider, { client: app.queryClient }, node);
    await act(async () => root.render(createElement(I18nextProvider, { i18n }, queries)));
    return host;
  }

  /** `view` as the only page of a router; answers its button to sign out and where it is. */
  async function page(view: () => ReactNode) {
    const router = createRouter({
      routeTree: createRootRoute({ component: view }),
      history: createMemoryHistory({ initialEntries: ['/here'] }),
    });
    await router.load();
    const host = await render(createElement(RouterProvider, { router: router as never }));
    return { host, path: () => router.state.location.pathname };
  }

  const click = (host: ParentNode, label: string) =>
    act(async () => {
      const buttons = [...host.querySelectorAll<HTMLElement>('button, [role="menuitem"]')];
      const found = buttons.find((b) => b.textContent?.trim() === label);
      if (!found) throw new Error(`no "${label}" in ${host.textContent}`);
      found.click();
      await quiet();
    });

  beforeEach(async () => {
    app = await loadApp();
  });

  it.each([
    [false, '/here', 0],
    [true, '/login', 1],
  ])('the error page and the workspace picker (answer %s)', async (answer, path, signedOut) => {
    const { ErrorView } = await import('../src/views/error.tsx');
    const { TenantPicker } = await import('../src/views/picker.tsx');
    for (const view of [ErrorView, TenantPicker]) {
      fake.log.length = 0;
      const maySignOut = heldWith(answer);
      const shown = await page(() => createElement(view));
      await click(shown.host, 'Sign out');
      expect(maySignOut).toHaveBeenCalledTimes(1);
      expect(shown.path()).toBe(path);
      expect(fake.log.filter((line) => line.startsWith('sign-out'))).toHaveLength(signedOut);
      expect(fake.log.filter((line) => line.startsWith('deviceRevoke'))).toHaveLength(signedOut);
      await act(async () => unmount?.());
      unmount = null;
    }
  });

  it.each([
    [false, 0],
    [true, 1],
  ])('the support banner and the locked workspace (answer %s)', async (answer, times) => {
    const { SupportBanner } = await import('../src/views/support-banner.tsx');
    const { LockedLayout } = await import('../src/views/billing/billing.tsx');
    const onEnded = vi.fn();
    const support = { staffId: 's', expiresAt: new Date(NOW + DAY).toISOString() };
    heldWith(answer);
    const banner = await render(
      createElement(SupportBanner, { support, userName: 'Ann', onEnded } as never),
    );
    await click(banner, i18n.t('shell:support.end'));
    expect(onEnded).toHaveBeenCalledTimes(times);
    await act(async () => unmount?.());

    const onSignedOut = vi.fn();
    heldWith(answer);
    const locked = await render(
      createElement(LockedLayout, {
        name: 'Acme',
        signOutLabel: 'Leave',
        onSignedOut,
        children: null,
      }),
    );
    await click(locked, 'Leave');
    expect(onSignedOut).toHaveBeenCalledTimes(times);
    expect(fake.log.filter((line) => line.startsWith('sign-out'))).toHaveLength(2 * times);
  });

  it.each([429, 503])('none of them goes on while the server answers %i', async (status) => {
    const { ErrorView } = await import('../src/views/error.tsx');
    const { TenantPicker } = await import('../src/views/picker.tsx');
    const { SupportBanner } = await import('../src/views/support-banner.tsx');
    const { LockedLayout } = await import('../src/views/billing/billing.tsx');
    const gone = vi.fn();
    const support = { staffId: 's', expiresAt: new Date(NOW + DAY).toISOString() };
    const views: [string, () => ReactNode][] = [
      ['Sign out', () => createElement(ErrorView)],
      ['Sign out', () => createElement(TenantPicker)],
      [
        i18n.t('shell:support.end'),
        () => createElement(SupportBanner, { support, userName: 'Ann', onEnded: gone } as never),
      ],
      [
        'Leave',
        () =>
          createElement(LockedLayout, {
            name: 'Acme',
            signOutLabel: 'Leave',
            onSignedOut: gone,
            children: null,
          }),
      ],
    ];
    const answered = vi.mocked(fetch).getMockImplementation();
    for (const [label, view] of views) {
      gone.mockClear();
      vi.mocked(fetch).mockImplementation(async (url, init) =>
        url === '/api/auth/sign-out'
          ? new Response('{}', { status })
          : (answered?.(url, init) as Promise<Response>),
      );
      const shown = await page(view);
      await click(shown.host, label);
      expect(shown.path(), label).toBe('/here');
      expect(gone, label).not.toHaveBeenCalled();
      vi.mocked(fetch).mockImplementation(async () => Response.json({}));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_000);
        await quiet();
      });
      expect(shown.path() === '/login' || gone.mock.calls.length === 1, label).toBe(true);
      await act(async () => unmount?.());
      unmount = null;
    }
  });

  it.each([
    [false, '/', []],
    [true, '/login', ['disablePush', `deviceRevoke ${DEVICE_ID}`]],
  ])('the menu of the shell (answer %s)', async (answer, path, first) => {
    const { router } = await import('../src/router.tsx');
    await router.load();
    const host = await render(createElement(RouterProvider, { router }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    const maySignOut = heldWith(answer);
    // Signed out, the login page asks who is there.
    fake.api.me.get.mockImplementation(async () => {
      if (fake.log.length > 0) throw apiError('UNAUTHENTICATED', 401);
      return ME;
    });
    const trigger = [...host.querySelectorAll<HTMLElement>('[aria-haspopup="menu"]')].find((b) =>
      `${b.textContent} ${b.getAttribute('aria-label')}`.includes('Ann Lee'),
    );
    await act(async () => {
      trigger?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await quiet();
    });
    await click(document, 'Sign out');
    await act(quiet);
    expect(maySignOut).toHaveBeenCalledTimes(1);
    expect(router.state.location.pathname).toBe(path);
    expect(fake.log.slice(0, 2)).toEqual(first);
  });
});

describe('the other ends of offline use in the app', () => {
  it('a refused session keeps the queue and the grant alone', async () => {
    await started(2);
    app.emitAppEvent('unauthenticated');
    await until(async () => (await filled()).length === 2, 'the rest is wiped');
    await quiet();
    expect(await filled()).toEqual(['offline', 'queue']);
    expect((await loadGrant(PROFILE))?.wrap).toBeNull();
    expect(app.offlineView().held).toBeNull();
  });

  it('a start whose user has no device copy any more still sends the queue, then all of it goes', async () => {
    await seed(1);
    fake.api.device.open.mockRejectedValue(apiError('NOT_FOUND', 404));
    fake.api.offline.check.mockRejectedValue(apiError('NOT_FOUND', 404));
    fake.api.records.create.mockResolvedValue({
      id: 'new-1',
      typeId: 'task',
      version: 1,
      values: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    app = await loadApp();
    await app.startDevice();
    expect(fake.api.records.create).not.toHaveBeenCalled();
    app.queryClient.setQueryData(['me'], meOf({ features: ['core'] }) as never);
    await until(async () => (await filled()).length === 0, 'everything went');
    expect(fake.api.records.create).toHaveBeenCalledTimes(1);
    expect(onlineManager.isOnline()).toBe(true);
  });

  it('on a data saver too such a start asks whether offline use is over, with nothing to send', async () => {
    vi.stubGlobal(
      'navigator',
      Object.create(navigator, { connection: { value: { saveData: true } } }),
    );
    await seed(0);
    fake.api.device.open.mockRejectedValue(apiError('SERVICE_UNAVAILABLE', 503));
    const refusal = { state: 'not_eligible', reason: 'device_memory', until: null, maxDays: 3 };
    const none = { types: [], same: [], changed: [], checkedAt: new Date().toISOString() };
    fake.api.offline.check.mockResolvedValue({ grant: refusal, ...V, ...none });
    app = await loadApp();
    await app.startDevice();
    expect(await filled()).toContain('offline');
    app.queryClient.setQueryData(['me'], meOf({ features: ['core'] }) as never);
    await until(async () => (await filled()).length === 0, 'everything went');
  });

  it('somebody else’s me in this page takes the wrap of the profile before, not its queue', async () => {
    await started(1);
    app.queryClient.setQueryData(['me'], OTHER as never);
    await until(async () => (await loadGrant(PROFILE))?.wrap === null, 'the wrap went');
    await quiet();
    expect(await filled()).toEqual(['offline', 'queue']);
    expect(app.offlineView().held).toBeNull();
  });

  it.each([
    ['somebody else', async () => OTHER],
    [
      'nobody',
      async () => {
        app.emitAppEvent('unauthenticated');
        throw apiError('UNAUTHENTICATED', 401);
      },
    ],
  ])(
    'another tab’s message ends it the same way: %s is here, and the unsent work stays its owner’s',
    async (_name, answer) => {
      const tabs = otherTab();
      await started(1);
      const binding = bindingOf();
      const { followSession } = await import('../src/session-signal.ts');
      const stop = followSession(() => '/p/1');
      // The shell reads it.
      const shell = new QueryObserver(app.queryClient, app.meQuery()).subscribe(() => {});
      // A false message first: the server still names the same user, and nothing ends.
      tabs.tell('u2');
      await vi.advanceTimersByTimeAsync(100);
      await quiet();
      expect(app.offlineView().held).not.toBeNull();
      expect(waiting()).toBe(1);

      fake.api.me.get.mockImplementation(answer);
      fake.api.records.create.mockClear();
      tabs.tell();
      await vi.advanceTimersByTimeAsync(100);
      await until(async () => (await loadGrant(PROFILE))?.wrap === null, 'the wrap went');
      await quiet();
      expect(await filled()).toEqual(['offline', 'queue']);
      expect(app.offlineView().held).toBeNull();
      expect(binding?.writes?.active()).toBe(false);
      // Nothing of it was sent under the session of the next.
      expect(fake.api.records.create).not.toHaveBeenCalled();
      shell();
      stop();
    },
  );
});
