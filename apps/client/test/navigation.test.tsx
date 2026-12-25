// Going from one page to another never blanks the app (QNAV.2, QNAV.5): the real client router of
// `src/router.tsx` (set up as in device.test.ts: the API client is a fake, the host is a flag) is
// rendered with the real shell, and each settings page that is its own chunk is held back by the
// test (the page module is mocked by a factory that waits for the test). While a chunk loads, the
// previous page and the shell stay visible; the shell is the same DOM node throughout; a chunk
// that cannot be loaded raises the refresh prompt; the app host still answers NotFound. Every
// check of what is on screen asks for visibility (no ancestor `hidden` or `display: none`), not
// only presence. Each test loads the app's modules afresh, so every chunk loads again.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { compileAppFirst } from './compile-app.ts';
import { withShell } from './shell-of.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Gate = { promise: Promise<void>; release: () => void; fail: () => void };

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
    /** One gate per page chunk: the page module is "downloaded" when the test opens it. */
    gates: {} as Record<string, Gate>,
  };
});

/**
 * The page module, once its gate opens: a page that says which it is. A gate that fails gives a
 * module whose page cannot be read, with the error a browser gives for a chunk it cannot fetch
 * (an error thrown by the factory itself would reach the app wrapped by vitest).
 */
async function pageModule(name: string, exportName: string) {
  const failed = await fake.gates[name]?.promise.then(
    () => false,
    () => true,
  );
  const { createElement: h } = await import('react');
  const page = () => h('p', { 'data-testid': 'lazy-page' }, `${name} page`);
  // The screen of the connections page takes the module's data loader as well.
  const loadData = async () => {};
  // A screen file's other exports, absent: a mock must name what is read of it.
  const screen = { loadData, entry: undefined, access: undefined, Pending: undefined };
  if (!failed) return { [exportName]: page, ...screen };
  return {
    ...screen,
    get [exportName]() {
      throw new TypeError(
        `Failed to fetch dynamically imported module: http://acme.localhost/assets/${name}.js`,
      );
    },
  };
}

vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => fake.host.app,
}));

/** The five pages that are chunks of their own, each with the name of its gate. */
const PAGES = [
  { path: '/settings/members', name: 'members' },
  { path: '/settings/groups', name: 'groups' },
  { path: '/settings/domain', name: 'domain' },
  { path: '/settings/email', name: 'email' },
  { path: '/settings/connections', name: 'connections' },
] as const;

const RESOLVED = {
  version: 1,
  config: { recordTypes: [], navigation: [], pages: [], roles: [], heldRoleIds: [], grants: {} },
};
const ME = withShell({
  user: { id: 'u1', email: 'a@b.c', name: 'A' },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: {
    customize: true,
    manageMembers: true,
    'config.edit.pages': false,
    'config.edit.data': false,
    'config.edit.workflows': true,
    'config.edit.roles': false,
    'config.publish': false,
  },
  features: ['core', 'connectors.core'],
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null,
});

function gate(): Gate {
  let release: () => void = () => {};
  let fail: () => void = () => {};
  const promise = new Promise<void>((resolve, reject) => {
    release = resolve;
    fail = () => reject(new Error('not loaded'));
  });
  // A gate nobody opens must not count as an unhandled rejection.
  promise.catch(() => {});
  return { promise, release, fail };
}

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
let mounted: { root: Root; host: HTMLElement } | null = null;

/** True when the element is in the document and neither it nor an ancestor is hidden. */
function visible(element: Element | null): boolean {
  if (!element?.isConnected) return false;
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (node.hasAttribute('hidden')) return false;
    if ((node as HTMLElement).style?.display === 'none') return false;
    if (getComputedStyle(node).display === 'none') return false;
  }
  return true;
}

/** Some turns of the event loop inside `act`, so the router and React settle. */
async function settle(n = 10): Promise<void> {
  for (let k = 0; k < n; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

/** The app's modules, loaded afresh, rendered at `path`. */
async function mountApp(path: string) {
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient, onAppEvent } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  const refreshes = { count: 0 };
  onAppEvent('refresh-required', () => {
    refreshes.count += 1;
  });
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
  await settle();
  const shell = () => host.querySelector('[data-slot="app-shell"]');
  const page = () => host.querySelector('[data-testid="lazy-page"]');
  const welcome = () =>
    [...host.querySelectorAll('h1')].find((h) => h.textContent === 'Welcome to Acme');
  /** Opens `to` the way an in-app link does, then lets the router settle (a held chunk stays held). */
  const go = async (to: string) => {
    await act(async () => {
      router.history.push(to);
    });
    await settle();
  };
  return { host, router, refreshes, shell, page, welcome, go };
}

compileAppFirst();

beforeEach(() => {
  vi.resetModules();
  fake.host.app = false;
  fake.gates = Object.fromEntries(PAGES.map(({ name }) => [name, gate()]));
  // The page modules are mocked again for each test (`vi.mock` that is not hoisted): a mocked
  // module stays loaded across `vi.resetModules`, and each test downloads every chunk anew.
  vi.doMock('../src/views/settings/members.tsx', () => pageModule('members', 'MembersPage'));
  vi.doMock('../src/views/settings/groups.tsx', () => pageModule('groups', 'GroupsPage'));
  vi.doMock('../src/views/settings/domain.tsx', () => pageModule('domain', 'DomainPage'));
  vi.doMock('../src/views/settings/email.tsx', () => pageModule('email', 'EmailPage'));
  // The connections page is a screen found by file: its chunk is that file's.
  vi.doMock('../src/screens/settings.connections.tsx', () => pageModule('connections', 'default'));
  fake.api.me.get.mockReset().mockResolvedValue(ME);
  fake.api.config.resolved.mockReset().mockResolvedValue(RESOLVED);
  fake.api.branding.get.mockReset().mockResolvedValue({ name: 'Acme', logoUrl: null });
  fake.api.device.open.mockReset();
  fake.api.tenants.mine.mockReset().mockResolvedValue([]);
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ colors: {} }), { status: 200 })),
  );
});

afterEach(async () => {
  if (mounted) {
    const { root, host } = mounted;
    await act(async () => root.unmount());
    host.remove();
    mounted = null;
  }
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('a lazy page', () => {
  it('keeps the previous page visible while the next lazy page loads', async () => {
    const app = await mountApp('/');
    await vi.waitFor(() => expect(visible(app.welcome() ?? null)).toBe(true));
    for (const { path, name } of PAGES) {
      await app.go(path);
      // The chunk is not there yet: the page before it and the shell are still on screen.
      expect(app.page(), path).toBeNull();
      expect(visible(app.welcome() ?? null), path).toBe(true);
      expect(visible(app.shell()), path).toBe(true);
      expect(app.router.state.resolvedLocation?.pathname, path).toBe('/');

      await act(async () => fake.gates[name]?.release());
      await settle();
      await vi.waitFor(() => expect(visible(app.page()), path).toBe(true));
      expect(app.page()?.textContent).toBe(`${name} page`);
      expect(app.welcome(), path).toBeUndefined();
      expect(app.router.state.resolvedLocation?.pathname).toBe(path);
      expect(visible(app.shell()), path).toBe(true);

      await app.go('/');
      await vi.waitFor(() => expect(visible(app.welcome() ?? null), path).toBe(true));
    }
  });

  it('keeps the same shell instance across a navigation to a lazy page', async () => {
    const app = await mountApp('/');
    await vi.waitFor(() => expect(visible(app.shell())).toBe(true));
    const shell = app.shell();
    for (const { path, name } of PAGES) {
      await app.go(path);
      // During the load (the page before it is still shown).
      expect(app.page()?.textContent ?? '', path).not.toBe(`${name} page`);
      expect(app.shell(), path).toBe(shell);
      expect(visible(shell), path).toBe(true);
      await act(async () => fake.gates[name]?.release());
      await settle();
      // After it.
      await vi.waitFor(() => expect(visible(app.page()), path).toBe(true));
      expect(app.shell(), path).toBe(shell);
      expect(visible(shell), path).toBe(true);
      expect(shell?.contains(app.page() ?? null), path).toBe(true);
    }
    await app.go('/');
    expect(app.shell()).toBe(shell);
  });

  it('keeps the shell and the page when going to a lazy page, away and back', async () => {
    const app = await mountApp('/');
    await vi.waitFor(() => expect(visible(app.shell())).toBe(true));
    const shell = app.shell();
    for (const { path, name } of PAGES) {
      await app.go(path);
      await act(async () => fake.gates[name]?.release());
      await settle();
      await vi.waitFor(() => expect(visible(app.page()), path).toBe(true));

      // Away: the welcome page, in the same shell.
      await app.go('/');
      await vi.waitFor(() => expect(visible(app.welcome() ?? null), path).toBe(true));
      expect(app.page(), path).toBeNull();
      expect(app.shell(), path).toBe(shell);

      // And back: the page is there again at once, in the same shell, which never went away.
      await act(async () => {
        app.router.history.push(path);
      });
      expect(app.shell(), path).toBe(shell);
      expect(visible(shell), path).toBe(true);
      expect(visible(app.page()) || visible(app.welcome() ?? null), path).toBe(true);
      await settle();
      expect(visible(app.page()), path).toBe(true);
      expect(app.page()?.textContent).toBe(`${name} page`);
      expect(app.shell(), path).toBe(shell);

      await app.go('/');
      await vi.waitFor(() => expect(visible(app.welcome() ?? null), path).toBe(true));
    }
  });

  it('raises refresh-required when a page chunk cannot be loaded', async () => {
    const app = await mountApp('/');
    await vi.waitFor(() => expect(visible(app.shell())).toBe(true));
    const shell = app.shell();
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
    for (const [index, { path, name }] of PAGES.entries()) {
      await app.go(path);
      await act(async () => fake.gates[name]?.fail());
      await settle();
      // The refresh prompt is raised; nothing reloads the document by itself; the shell stays.
      await vi.waitFor(() => expect(app.refreshes.count, path).toBe(index + 1));
      expect(visible(app.host.querySelector('[data-slot="refresh-prompt"]')), path).toBe(true);
      expect(reload, path).not.toHaveBeenCalled();
      expect(app.page(), path).toBeNull();
      expect(app.shell(), path).toBe(shell);
      expect(visible(shell), path).toBe(true);

      await app.go('/');
      await vi.waitFor(() => expect(visible(app.welcome() ?? null), path).toBe(true));
    }
    reload.mockRestore();
  });

  it('shows NotFound for a settings page on the app host', async () => {
    fake.host.app = true;
    for (const { name } of PAGES) fake.gates[name]?.release();
    const app = await mountApp('/');
    for (const { path } of PAGES) {
      await app.go(path);
      await vi.waitFor(() => expect(app.router.state.location.pathname).toBe(path));
      await vi.waitFor(() => {
        const notFound = [...app.host.querySelectorAll('h1')].find(
          (h) => h.textContent === 'Page not found',
        );
        expect(visible(notFound ?? null), path).toBe(true);
      });
      expect(app.page(), path).toBeNull();
      expect(app.shell(), path).toBeNull();
    }
  });
});
