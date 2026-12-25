// The client applies the chosen design pack live (TDSNS12, QDSN.3, QDSN.4): the real client router
// of `src/router.tsx` with the real `Root` and `TenantShell` (set up as in navigation.test.tsx: the
// API client is a fake, the host is a flag, `fetch` answers the two design routes). With pack
// `default` the page is as before (no pack variables); a branding answer that names
// `compact-dark-topbar` switches the root to dark and the shell to the top bar in place: the page
// inside the outlet keeps its state and DOM node, and the address never changes (no reload). An
// unknown key gives `default`; the app host reads the platform default instead of the branding.
import { readFileSync } from 'node:fs';
import { act, createElement, useState } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileAppFirst } from './compile-app.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
    /** The `design` of `/api/branding/colors` and of `/api/design/default`. */
    answers: {
      branding: 'default' as unknown,
      platform: 'default' as unknown,
      /** The `mode` of `/api/branding/colors`. */
      mode: null as unknown,
    },
    /** The paths `fetch` was asked for. */
    fetched: [] as string[],
  };
});

vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => fake.host.app,
}));

const RESOLVED = {
  version: 1,
  config: { recordTypes: [], navigation: [], pages: [], roles: [], heldRoleIds: [], grants: {} },
};
const ME = {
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
  features: ['core'],
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null,
};

/** A page with state of its own: a counter. */
function Counter() {
  const [count, setCount] = useState(0);
  return createElement(
    'button',
    { type: 'button', 'data-testid': 'counter', onClick: () => setCount((n) => n + 1) },
    String(count),
  );
}

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
const el = document.documentElement;
let mounted: { root: Root; host: HTMLElement } | null = null;

/** Some turns of the event loop inside `act`, so the router and React settle. */
async function settle(n = 10): Promise<void> {
  for (let k = 0; k < n; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

/** The custom properties in the root's inline style. */
function inlineVariables(): string[] {
  const names: string[] = [];
  for (let i = 0; i < el.style.length; i++) {
    const name = el.style.item(i);
    if (name.startsWith('--')) names.push(name);
  }
  return names;
}

/** The app's modules, loaded afresh, rendered at `/`. */
async function mountApp() {
  window.history.replaceState(null, '', '/');
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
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
  const shell = () => host.querySelector<HTMLElement>('[data-slot="app-shell"]');
  const counter = () => host.querySelector<HTMLButtonElement>('[data-testid="counter"]');
  /** What the future picker does: the branding is read again. */
  const refetchBranding = async () => {
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['branding'] });
    });
    await settle();
  };
  return { host, shell, counter, refetchBranding };
}

compileAppFirst();

beforeEach(() => {
  vi.resetModules();
  fake.host.app = false;
  fake.answers = { branding: 'default', platform: 'default', mode: null };
  fake.fetched = [];
  // The welcome page is replaced by a page with state of its own, for the "keeps its state" check.
  vi.doMock('../src/views/home.tsx', () => ({ Home: Counter }));
  fake.api.me.get.mockReset().mockResolvedValue(ME);
  fake.api.config.resolved.mockReset().mockResolvedValue(RESOLVED);
  fake.api.branding.get.mockReset().mockResolvedValue({ name: 'Acme', logoUrl: null });
  fake.api.device.open.mockReset();
  fake.api.tenants.mine.mockReset().mockResolvedValue([]);
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input), 'http://acme.localhost/').pathname;
      fake.fetched.push(path);
      if (path === '/api/branding/colors') {
        return new Response(
          JSON.stringify({ colors: {}, design: fake.answers.branding, mode: fake.answers.mode }),
        );
      }
      if (path === '/api/design/default') {
        if (fake.answers.platform === 'refused') return new Response('{}', { status: 503 });
        return new Response(JSON.stringify({ design: fake.answers.platform }));
      }
      return new Response('{}', { status: 404 });
    }),
  );
});

afterEach(async () => {
  if (mounted) {
    const { root, host } = mounted;
    await act(async () => root.unmount());
    host.remove();
    mounted = null;
  }
  vi.doUnmock('../src/views/home.tsx');
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
  el.removeAttribute('style');
  el.removeAttribute('class');
  el.removeAttribute('data-design');
});

describe('the client applies the design pack of the branding answer', () => {
  it('with pack default: data-design="default", no pack variables, the sidebar layout', async () => {
    const app = await mountApp();
    await vi.waitFor(() => expect(app.shell()).not.toBeNull());
    expect(el.getAttribute('data-design')).toBe('default');
    expect(inlineVariables()).toEqual([]);
    expect(el.classList.contains('dark')).toBe(false);
    expect(app.shell()?.getAttribute('data-layout')).toBe('sidebar');
    expect(app.host.querySelector('[data-slot="top-nav"]')).toBeNull();
  });

  it('switches to compact-dark-topbar in place: dark, top bar, same page state and node, no reload', async () => {
    const app = await mountApp();
    await vi.waitFor(() => expect(app.counter()).not.toBeNull());
    const shell = app.shell();
    const counter = app.counter();
    const rootNode = app.host.firstElementChild;
    await act(async () => counter?.click());
    await act(async () => counter?.click());
    expect(counter?.textContent).toBe('2');
    const href = window.location.href;

    fake.answers.branding = 'compact-dark-topbar';
    await app.refetchBranding();

    await vi.waitFor(() => expect(el.getAttribute('data-design')).toBe('compact-dark-topbar'));
    expect(el.classList.contains('dark')).toBe(true);
    expect(el.style.colorScheme).toBe('dark');
    expect(el.style.getPropertyValue('--spacing')).toBe('0.2rem');
    expect(app.shell()?.getAttribute('data-layout')).toBe('topbar');
    expect(app.host.querySelector('[data-slot="top-nav"]')).not.toBeNull();
    // The page inside the outlet kept its state and its DOM node; nothing above it remounted.
    expect(app.counter()).toBe(counter);
    expect(app.counter()?.textContent).toBe('2');
    expect(app.shell()).toBe(shell);
    expect(app.host.firstElementChild).toBe(rootNode);
    // No reload: the address is the same.
    expect(window.location.href).toBe(href);

    // And back again, still in place.
    fake.answers.branding = 'default';
    await app.refetchBranding();
    await vi.waitFor(() => expect(el.getAttribute('data-design')).toBe('default'));
    expect(el.classList.contains('dark')).toBe(false);
    expect(inlineVariables()).toEqual([]);
    expect(app.shell()?.getAttribute('data-layout')).toBe('sidebar');
    expect(app.counter()).toBe(counter);
    expect(app.counter()?.textContent).toBe('2');
  });

  it('gives default for a key no pack has', async () => {
    fake.answers.branding = 'no-such-pack';
    const app = await mountApp();
    await vi.waitFor(() => expect(app.shell()).not.toBeNull());
    expect(el.getAttribute('data-design')).toBe('default');
    expect(inlineVariables()).toEqual([]);
    expect(app.shell()?.getAttribute('data-layout')).toBe('sidebar');
  });

  it('keeps the known key of the answer in the branding, and default for anything else', async () => {
    const { queryClient, brandingQuery } = await import('../src/api.ts');
    fake.answers.branding = 'compact-dark-topbar';
    expect((await queryClient.fetchQuery(brandingQuery())).design).toBe('compact-dark-topbar');
    for (const answer of [undefined, null, 42, 'no-such-pack', { key: 'default' }]) {
      fake.answers.branding = answer;
      queryClient.removeQueries({ queryKey: ['branding'] });
      expect((await queryClient.fetchQuery(brandingQuery())).design, String(answer)).toBe(
        'default',
      );
    }
  });
});

describe('the app host shows the platform default', () => {
  it('reads /api/design/default instead of the branding', async () => {
    fake.host.app = true;
    fake.answers.branding = 'default';
    fake.answers.platform = 'compact-dark-topbar';
    const app = await mountApp();
    await vi.waitFor(() => expect(el.getAttribute('data-design')).toBe('compact-dark-topbar'));
    expect(el.classList.contains('dark')).toBe(true);
    expect(fake.fetched).toContain('/api/design/default');
    expect(fake.fetched).not.toContain('/api/branding/colors');
    expect(fake.api.branding.get).not.toHaveBeenCalled();
    expect(app.host.textContent).not.toBe('');
  });

  for (const answer of ['no-such-pack', 'refused']) {
    it(`shows default when the platform answer is ${answer}`, async () => {
      fake.host.app = true;
      fake.answers.platform = answer;
      const app = await mountApp();
      await vi.waitFor(() => expect(app.host.textContent).not.toBe(''));
      expect(el.getAttribute('data-design')).toBe('default');
      expect(el.classList.contains('dark')).toBe(false);
      expect(inlineVariables()).toEqual([]);
    });
  }
});

describe('a workspace whose branding cannot be read shows the platform default', () => {
  it('reads /api/design/default when branding.get is refused (a shut workspace)', async () => {
    fake.api.branding.get.mockReset().mockRejectedValue(new Error('TENANT_LOCKED'));
    fake.answers.platform = 'compact-dark-topbar';
    const app = await mountApp();
    await vi.waitFor(() => expect(el.getAttribute('data-design')).toBe('compact-dark-topbar'));
    expect(el.classList.contains('dark')).toBe(true);
    expect(fake.fetched).toContain('/api/design/default');
    expect(app.host.textContent).not.toBe('');
  });

  it('keeps default when the platform answer is refused as well', async () => {
    fake.api.branding.get.mockReset().mockRejectedValue(new Error('TENANT_LOCKED'));
    fake.answers.platform = 'refused';
    const app = await mountApp();
    await vi.waitFor(() => expect(app.host.textContent).not.toBe(''));
    expect(el.getAttribute('data-design')).toBe('default');
    expect(inlineVariables()).toEqual([]);
  });

  it('does not read the platform default while the branding answers', async () => {
    fake.answers.branding = 'compact-dark-topbar';
    const app = await mountApp();
    await vi.waitFor(() => expect(el.getAttribute('data-design')).toBe('compact-dark-topbar'));
    expect(fake.fetched).not.toContain('/api/design/default');
    expect(app.shell()).not.toBeNull();
  });
});

describe("the workspace's fixed mode (Settings, Design)", () => {
  it('shows a dark pack light when the branding names the mode light, in place', async () => {
    fake.answers.branding = 'compact-dark-topbar';
    fake.answers.mode = 'light';
    const app = await mountApp();
    await vi.waitFor(() => expect(el.getAttribute('data-design')).toBe('compact-dark-topbar'));
    expect(el.classList.contains('dark')).toBe(false);
    expect(app.shell()?.getAttribute('data-layout')).toBe('topbar');
    const shell = app.shell();

    fake.answers.mode = null;
    await app.refetchBranding();
    await vi.waitFor(() => expect(el.classList.contains('dark')).toBe(true));
    expect(app.shell()).toBe(shell);
  });

  it('shows a light pack dark when the branding names the mode dark', async () => {
    fake.answers.branding = 'vanyre';
    fake.answers.mode = 'dark';
    await mountApp();
    await vi.waitFor(() => expect(el.getAttribute('data-design')).toBe('vanyre'));
    expect(el.classList.contains('dark')).toBe(true);
  });

  it('keeps only light or dark from the answer, null for anything else', async () => {
    const { queryClient, brandingQuery } = await import('../src/api.ts');
    for (const [answer, kept] of [
      ['light', 'light'],
      ['dark', 'dark'],
      [null, null],
      ['dim', null],
      [1, null],
      [undefined, null],
    ] as const) {
      fake.answers.mode = answer;
      queryClient.removeQueries({ queryKey: ['branding'] });
      expect((await queryClient.fetchQuery(brandingQuery())).mode, String(answer)).toBe(kept);
    }
  });
});
