// The shell when somebody else signed in in another tab (K4-F8): the runtime reads its own `me`, on
// the focus of the window for one, and so may learn it long before the shell's poll. Name, menu and
// navigation then change with the records: what a browser would paint next, once the microtasks of
// the task in which the runtime learnt it are done, names nobody of before. The real client router
// and shell are rendered (set up as in shell-feed.test.tsx) with a fake API client.
import { readFileSync } from 'node:fs';
import type { QueryClient } from '@tanstack/react-query';
import { createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { otherTab } from './session-channel.ts';

// No `act`: the point is what React has drawn by itself when the task ends.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

const fake = vi.hoisted(() => {
  const fn = () => vi.fn<(input?: unknown) => Promise<unknown>>();
  return {
    /** The platform address instead of a workspace. */
    platform: false,
    api: {
      me: { get: fn() },
      config: { resolved: fn() },
      branding: { get: fn() },
      device: { open: fn() },
      tenants: { mine: fn(), handoff: fn() },
      changes: { since: fn() },
    },
  };
});

vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => fake.platform,
}));

const PAGE = '0190f200-0000-7000-8000-00000000aaaa';
/** Two people of one role: `permissionsVersion` is equal. */
const meOf = (user: string) => ({
  user: { id: user, email: `${user}@b.c`, name: `Name of ${user}` },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: {},
  features: [],
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null,
});
/** The configuration as resolved for `user`: the navigation is theirs. */
const configOf = (user: string) => ({
  version: 1,
  config: {
    recordTypes: [],
    navigation: [{ id: PAGE, label: { en: `Menu of ${user}` }, pageId: PAGE, children: [] }],
    pages: [],
    roles: [],
    heldRoleIds: [],
    grants: {},
  },
});

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
let mounted: { root: Root; host: HTMLElement } | null = null;
let app: { queryClient: QueryClient };
let tabs: ReturnType<typeof otherTab>;

async function mountApp(): Promise<HTMLElement> {
  window.history.replaceState(null, '', '/');
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  app = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  // `Root` loads it once it is there.
  await import('../src/session-signal.ts');
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  const routed = createElement(RouterProvider, { router });
  const inClient = createElement(QueryClientProvider, { client: app.queryClient }, routed);
  root.render(createElement(I18nextProvider, { i18n }, inClient));
  return host;
}

/** The runtime's client the shell holds for `user`. */
async function runtimeOf(user: string): Promise<QueryClient> {
  const { heldRuntimeClient } = await import('../src/page-data.ts');
  return heldRuntimeClient(meOf(user)) as QueryClient;
}
const menu = (host: HTMLElement) => host.querySelector('[data-slot="user-menu"]')?.textContent;
/** Every microtask of this task, and no later task. */
const endOfTask = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

/**
 * The first moment `drawn` answers something: the microtasks right behind the drawing, one task
 * before React runs the effects that attach the listeners of a store. Only in the page mounted
 * last: a case that ran over its time limit may have left its own page behind.
 */
const behindTheDrawing = <T,>(drawn: (page: Element) => T | null | undefined | false) =>
  new Promise<T>((resolve) => {
    const observer = new MutationObserver(() => {
      const page = document.body.lastElementChild;
      const found = page && drawn(page);
      if (!found) return;
      observer.disconnect();
      resolve(found);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  });

// The first load of the whole client transforms every file, which is slow on a busy machine: done
// here, so that no case pays for it out of its own time limit.
beforeAll(async () => {
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  await import('../src/router.tsx');
  await import('../src/page-data.ts');
}, 60_000);
beforeEach(() => {
  vi.resetModules();
  tabs = otherTab();
  fake.platform = false;
  fake.api.me.get.mockReset().mockResolvedValue(meOf('first'));
  fake.api.config.resolved.mockReset().mockResolvedValue(configOf('first'));
  fake.api.branding.get.mockReset().mockResolvedValue({ name: 'Acme', logoUrl: null });
  fake.api.device.open.mockReset();
  fake.api.tenants.mine.mockReset().mockResolvedValue([]);
  fake.api.changes.since.mockReset();
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ colors: {} }), { status: 200 })),
  );
});
afterEach(() => {
  mounted?.root.unmount();
  mounted?.host.remove();
  mounted = null;
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('the runtime learns of another user of the same role before the shell', () => {
  it('names nobody of before when the task ends, then the second with their own menu', async () => {
    const host = await mountApp();
    await vi.waitFor(() => expect(menu(host)).toContain('Name of first'));
    await vi.waitFor(() => expect(host.textContent).toContain('Menu of first'));
    const runtime = await runtimeOf('first');
    await vi.waitFor(() => expect(runtime.getQueryData(['me'])).toEqual(meOf('first')));
    await vi.waitFor(() => expect(app.queryClient.getQueryData(['branding'])).toBeDefined());
    app.queryClient.setQueryData(['members'], ['a list of the settings']);

    fake.api.me.get.mockResolvedValue(meOf('second'));
    fake.api.config.resolved.mockResolvedValue(configOf('second'));
    runtime.setQueryData(['me'], meOf('second'));
    // The same tick: the shell's client holds neither their `me` nor a list of the settings.
    expect(app.queryClient.getQueryData(['me'])).toBeUndefined();
    expect(app.queryClient.getQueryData(['members'])).toBeUndefined();
    // The branding is the workspace's, not a person's.
    expect(app.queryClient.getQueryData(['branding'])).toMatchObject({ name: 'Acme' });
    await endOfTask();
    expect(host.textContent).not.toContain('first');

    await vi.waitFor(() => expect(menu(host)).toContain('Name of second'));
    await vi.waitFor(() => expect(host.textContent).toContain('Menu of second'));
    expect(host.textContent).not.toContain('first');
  });

  it('drops the answer to a me the shell had asked before', async () => {
    const host = await mountApp();
    await vi.waitFor(() => expect(menu(host)).toContain('Name of first'));
    const runtime = await runtimeOf('first');
    let answer: (me: unknown) => void = () => {};
    fake.api.me.get.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    void app.queryClient.refetchQueries({ queryKey: ['me'] });
    fake.api.me.get.mockResolvedValue(meOf('second'));
    fake.api.config.resolved.mockResolvedValue(configOf('second'));
    runtime.setQueryData(['me'], meOf('second'));
    const known: unknown[] = [];
    app.queryClient.getQueryCache().subscribe(() => {
      known.push(app.queryClient.getQueryData<{ user: { id: string } }>(['me'])?.user.id);
    });
    answer(meOf('first'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(known).not.toContain('first');
    await vi.waitFor(() => expect(menu(host)).toContain('Name of second'));
    expect(app.queryClient.getQueryData(['me'])).toEqual(meOf('second'));
  });
});

describe('a preview as other roles learns first', () => {
  it('gives the shell none of its me, whose roles are the viewed ones', async () => {
    const host = await mountApp();
    await vi.waitFor(() => expect(menu(host)).toContain('Name of first'));
    const known: unknown[] = [];
    app.queryClient.getQueryCache().subscribe(() => {
      known.push(app.queryClient.getQueryData<{ roles: unknown[] }>(['me'])?.roles);
    });
    const { createRuntimeQueryClient } = await import('@erp/runtime');
    const preview = createRuntimeQueryClient({ owner: meOf('first') });
    fake.api.me.get.mockResolvedValue(meOf('second'));
    preview.setQueryData(['me'], { ...meOf('second'), roles: ['viewed'] });
    await endOfTask();
    expect(host.textContent).not.toContain('first');
    await vi.waitFor(() => expect(menu(host)).toContain('Name of second'));
    expect(known).not.toContainEqual(['viewed']);
    expect(app.queryClient.getQueryData(['me'])).toEqual(meOf('second'));
  });
});

describe('a locked workspace, which has no runtime', () => {
  it('draws its page anew for the second when the task ends', async () => {
    fake.api.me.get.mockResolvedValue({ ...meOf('first'), locked: true });
    const host = await mountApp();
    const drawn = () => host.querySelector('header');
    await vi.waitFor(() => expect(drawn()).not.toBeNull());
    const ofTheFirst = drawn();
    fake.api.me.get.mockResolvedValue({ ...meOf('second'), locked: true });
    app.queryClient.setQueryData(['me'], { ...meOf('second'), locked: true });
    await endOfTask();
    expect(ofTheFirst?.isConnected).toBe(false);
    await vi.waitFor(() => expect(drawn()).not.toBeNull());
  });
});

describe('another user in the very moment the page of the first was drawn', () => {
  it('a locked workspace draws its page anew when the task ends', async () => {
    fake.api.me.get.mockResolvedValue({ ...meOf('first'), locked: true });
    const drawing = behindTheDrawing((page) => page.querySelector('header'));
    void mountApp();
    const ofTheFirst = await drawing;
    fake.api.me.get.mockResolvedValue({ ...meOf('second'), locked: true });
    app.queryClient.setQueryData(['me'], { ...meOf('second'), locked: true });
    await endOfTask();
    expect(ofTheFirst.isConnected).toBe(false);
  });

  it.each(['the shell', 'the runtime'])(
    'guard, no gap here: %s learns it, and names nobody of before',
    async (who) => {
      // A guard: this drawing is one of React's synchronous ones, whose effects follow at once.
      // Known before the shell is there, as from the device's copy: its first drawing shows the menu.
      const { configQuery, queryClient } = await import('../src/api.ts');
      queryClient.setQueryData(configQuery().queryKey, configOf('first') as never);
      const { heldRuntimeClient, runtimeClient } = await import('../src/page-data.ts');
      runtimeClient(meOf('first')).setQueryData(['me'], meOf('first'));
      const drawing = behindTheDrawing((page) => page.textContent?.includes('Menu of first'));
      const mounting = mountApp();
      await drawing;
      fake.api.me.get.mockResolvedValue(meOf('second'));
      fake.api.config.resolved.mockResolvedValue(configOf('second'));
      const client = who === 'the shell' ? app.queryClient : heldRuntimeClient(meOf('first'));
      client?.setQueryData(['me'], meOf('second'));
      await endOfTask();
      const host = await mounting;
      expect(host.textContent).not.toContain('first');
      await vi.waitFor(() => expect(menu(host)).toContain('Name of second'));
    },
  );
});

describe('the shell learns first', () => {
  it('names nobody of before when the task ends', async () => {
    const host = await mountApp();
    await vi.waitFor(() => expect(menu(host)).toContain('Name of first'));
    const runtime = await runtimeOf('first');
    runtime.setQueryData(['records', 't1'], 'rows of the first');
    fake.api.me.get.mockResolvedValue(meOf('second'));
    fake.api.config.resolved.mockResolvedValue(configOf('second'));
    app.queryClient.setQueryData(['me'], meOf('second'));
    expect(runtime.getQueryData(['records', 't1'])).toBeUndefined();
    await endOfTask();
    expect(host.textContent).not.toContain('first');
    await vi.waitFor(() => expect(menu(host)).toContain('Name of second'));
  });
});

describe('another tab tells of a sign-in or sign-out', () => {
  it('of somebody else: the shell is theirs, and names nobody of before', async () => {
    const host = await mountApp();
    await vi.waitFor(() => expect(menu(host)).toContain('Name of first'));
    fake.api.me.get.mockResolvedValue(meOf('second'));
    fake.api.config.resolved.mockResolvedValue(configOf('second'));
    tabs.tell();
    await vi.waitFor(() => expect(menu(host)).toContain('Name of second'), { timeout: 1000 });
    expect(host.textContent).not.toContain('first');
  });

  it('of the same person: no request, and nothing is drawn anew', async () => {
    const host = await mountApp();
    await vi.waitFor(() => expect(host.textContent).toContain('Menu of first'));
    const drawn = host.querySelector('[data-slot="user-menu"]');
    fake.api.me.get.mockClear();
    tabs.tell('first');
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(fake.api.me.get).not.toHaveBeenCalled();
    expect(host.querySelector('[data-slot="user-menu"]')).toBe(drawn);
  });

  it('of a sign-out: the sign-in page', async () => {
    const host = await mountApp();
    await vi.waitFor(() => expect(menu(host)).toContain('Name of first'));
    const { emitAppEvent } = await import('../src/api.ts');
    fake.api.me.get.mockImplementation(async () => {
      emitAppEvent('unauthenticated');
      throw Object.assign(new Error('x'), { code: 'UNAUTHENTICATED' });
    });
    tabs.tell(null);
    await vi.waitFor(() => expect(window.location.pathname).toBe('/login'), { timeout: 1000 });
    await vi.waitFor(() => expect(host.querySelector('#email')).not.toBeNull());
    expect(host.textContent).not.toContain('first');
  });
});

describe('the platform address', () => {
  /** Who `get-session` names; null for nobody. */
  let person: string | null;
  const listOf = (user: string) => ({
    tenants: [{ id: `t-${user}`, name: `Company of ${user}`, host: `${user}.ws.localhost` }],
  });
  const address = (host: HTMLElement) =>
    host.querySelector('[data-slot="picker-owner"]')?.textContent;

  beforeEach(() => {
    fake.platform = true;
    person = 'first';
    fake.api.tenants.mine.mockImplementation(async () => listOf(person ?? 'nobody'));
    fake.api.tenants.handoff.mockReset();
    vi.mocked(fetch).mockImplementation(async (url) => {
      if (url !== '/api/auth/get-session') return Response.json({ colors: {} });
      return Response.json(person && { session: {}, user: { id: person, email: `${person}@b.c` } });
    });
  });
  const picker = async () => {
    const host = await mountApp();
    await vi.waitFor(() => expect(host.textContent).toContain('Company of first'));
    return host;
  };
  /** From now on, whether anything of the first stood beside the second's address. */
  function mixed(host: HTMLElement): () => boolean {
    let seen = false;
    const look = () => {
      if (address(host) === 'second@b.c' && host.textContent?.includes('of first')) seen = true;
    };
    new MutationObserver(look).observe(host, { subtree: true, childList: true });
    return () => seen;
  }

  it('the picker shows whose workspaces it lists', async () => {
    const host = await picker();
    expect(address(host)).toBe('first@b.c');
    // The page keeps the state it has when the same person is told of.
    const drawn = host.querySelector('[data-slot="picker-owner"]');
    tabs.tell('first');
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(host.querySelector('[data-slot="picker-owner"]')).toBe(drawn);
  });

  it('is drawn anew in the tick in which another person is known', async () => {
    const host = await picker();
    const drawn = host.querySelector('[data-slot="picker-owner"]');
    const wrong = mixed(host);
    person = 'second';
    app.queryClient.setQueryData(['owner'], { id: 'second', email: 'second@b.c' });
    expect(drawn?.isConnected).toBe(false);
    expect(host.textContent).not.toContain('first');
    expect(app.queryClient.getQueryData(['tenants'])).toBeUndefined();
    await vi.waitFor(() => expect(host.textContent).toContain('Company of second'));
    expect(address(host)).toBe('second@b.c');
    expect(wrong()).toBe(false);
  });

  it('is the second’s when another tab tells of them, and leads on for nobody', async () => {
    const host = await picker();
    const wrong = mixed(host);
    person = 'second';
    tabs.tell();
    await vi.waitFor(() => expect(host.textContent).toContain('Company of second'));
    expect(wrong()).toBe(false);

    person = null;
    fake.api.tenants.mine.mockClear();
    vi.mocked(fetch).mockClear();
    const { onAppEvent } = await import('../src/api.ts');
    // The tick in which it is known: nothing of theirs is on screen while the sign-in page comes.
    let after: string | null | undefined;
    onAppEvent('unauthenticated', () => {
      after ??= host.textContent;
    });
    tabs.tell(null);
    await vi.waitFor(() => expect(window.location.pathname).toBe('/login'));
    expect(after).not.toContain('second');
    await vi.waitFor(() => expect(host.querySelector('#email')).not.toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 100));
    // A handful of questions, no going round and round.
    expect(fake.api.tenants.mine.mock.calls.length).toBeLessThanOrEqual(1);
    const who = vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/auth/get-session');
    expect(who.length).toBeLessThanOrEqual(3);
  });

  it('is the second’s when another tab told of them while the page was loading', async () => {
    // The first person's session was named, and their list is on its way, when the second signs in.
    let answer: (list: unknown) => void = () => {};
    fake.api.tenants.mine.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const host = await mountApp();
    await vi.waitFor(() => expect(fake.api.tenants.mine).toHaveBeenCalled());
    await vi.waitFor(() => expect(app.queryClient.getQueryData(['owner'])).toBeDefined());
    person = 'second';
    tabs.tell();
    answer(listOf('first'));
    await vi.waitFor(() => expect(host.textContent).toContain('Company of second'));
    expect(address(host)).toBe('second@b.c');
    expect(host.textContent).not.toContain('first');
  });

  it('takes nobody into a workspace the person before had pressed', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const host = await picker();
    let answer: (a: unknown) => void = () => {};
    fake.api.tenants.handoff.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const press = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Company of first'),
    );
    press?.click();
    await vi.waitFor(() => expect(fake.api.tenants.handoff).toHaveBeenCalled());
    person = 'second';
    tabs.tell();
    await vi.waitFor(() => expect(host.textContent).toContain('Company of second'));
    answer({ url: 'https://first.ws.localhost/x' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(assign).not.toHaveBeenCalled();
    assign.mockRestore();
  });
});
