// Billing, usage and the module settings behind the entries of the server (TUI08S16b), through the
// real router and the real shell: `/billing` opens for every member and is where a workspace locked
// for non-payment ends; the pages of the module settings follow the entry's right, and who could buy
// the module gets the shell's page of it in their place. The API is a fake that counts its calls.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileAppFirst } from './compile-app.ts';
import { withShell } from './shell-of.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({ me: null as unknown, counts: {} as Record<string, number> }));

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const ABOUT = 'shell:moduleSettings.locked.what';
const LOCKED = { key: 'modules', labelKey: 'billing:links.modules', icon: 'boxes' };
const ANSWERS: Record<string, unknown> = {
  'branding.get': { name: 'Acme', logoUrl: null },
  'config.resolved': {
    version: 1,
    config: { recordTypes: [], navigation: [], pages: [], roles: [], heldRoleIds: [], grants: {} },
  },
  'billing.status': {
    state: 'active',
    plan: { key: 'gold', name: 'Gold plan' },
    seats: { used: 2, limit: 5 },
    trialEndsAt: null,
    readOnlyAt: null,
    pastDueSince: null,
    lockAt: null,
    endsAt: null,
    locked: false,
    billingUser: false,
    payer: null,
  },
  'limits.status': { mode: 'observe', items: [] },
  'settings.module.list': { modules: [{ module: 'shell', settings: 0, editable: 0 }] },
  'settings.module.get': { module: 'shell', hash: 'h', settings: [], issues: [] },
  'shell.module': {
    ...LOCKED,
    aboutKey: ABOUT,
    reason: 'plan',
    plans: [],
    current: null,
    canBuy: false,
    payer: { name: 'Ann', email: 'ann@acme.test' },
  },
};

function fakeApi(): unknown {
  const answer = async (name: string): Promise<unknown> => {
    fake.counts[name] = (fake.counts[name] ?? 0) + 1;
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (name === 'me.get') return structuredClone(fake.me);
    if (name in ANSWERS) return structuredClone(ANSWERS[name]);
    throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
  };
  const call = (name: string): unknown =>
    new Proxy(() => {}, {
      apply: () => answer(name),
      get: (_, part) =>
        typeof part === 'string' && part !== 'then'
          ? call(name === '' ? part : `${name}.${part}`)
          : undefined,
    });
  return call('');
}

vi.mock('@orpc/client', () => ({ createORPCClient: () => fakeApi() }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => false,
}));

const meOf = (grants: Record<string, boolean>, features: string[], over: object = {}) => ({
  ...withShell({
    user: { id: 'u1', email: 'a@b.c', name: 'A' },
    tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
    roles: [],
    grants,
    features,
    permissionsVersion: 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
  }),
  ...over,
});
const MODULES = ['core', 'settings.module'];
const BOTH = { customize: true, manageMembers: true };

let mounted: { root: Root; host: HTMLElement } | null = null;

async function settle(n = 15): Promise<void> {
  for (let k = 0; k < n; k++) {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  }
}

async function mountApp(path: string) {
  window.history.replaceState(null, '', path);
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
  const h1 = () => [...host.querySelectorAll('h1')].map((h) => h.textContent);
  return { host, router, h1, at: () => router.state.location.pathname };
}

/** The chunks are real and load when first asked for. */
const until = (check: () => void) => vi.waitFor(check, { timeout: 5000 });
const settingsCalls = () => Object.keys(fake.counts).filter((c) => c.startsWith('settings.'));

compileAppFirst(
  () => import('../src/views/track-pages.ts'),
  () => import('../src/screens/settings.usage.tsx'),
  () => import('../src/screens/settings.modules.tsx'),
  () => import('../src/screens/settings.modules.$module.tsx'),
  () => import('../src/views/module.tsx'),
);

beforeEach(() => {
  vi.resetModules();
  fake.counts = {};
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ colors: {} }), { status: 200 })),
  );
});

afterEach(async () => {
  await act(async () => mounted?.root.unmount());
  mounted?.host.remove();
  mounted = null;
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('/billing', () => {
  it('opens for an ordinary member, who has no entry for it', async () => {
    fake.me = meOf({}, ['core']);
    const app = await mountApp('/billing');
    await until(() => expect(app.host.textContent).toContain('Gold plan'));
    expect(app.h1()).toEqual([en.billing.links.billing]);
    expect(app.at()).toBe('/billing');
    expect(app.host.querySelector('[data-slot="app-shell"]')).not.toBeNull();
  });

  it.each(['/', '/settings/usage', '/settings/modules/shell'])(
    'is where a locked workspace that opens %s ends, without an answer about the shell',
    async (path) => {
      fake.me = meOf(BOTH, MODULES, { locked: true, shell: undefined });
      const app = await mountApp(path);
      await until(() => expect(app.host.textContent).toContain('Gold plan'));
      expect(app.at()).toBe('/billing');
      expect(app.host.querySelector('[data-slot="plan-page"] nav')).toBeNull();
      expect(settingsCalls()).toEqual([]);
    },
  );
});

describe('the pages of the settings', () => {
  it.each([
    ['/settings/usage', en.billing.links.usage],
    ['/settings/modules', en.billing.links.modules],
    ['/settings/modules/shell', en.billing.links.modules],
  ])('%s opens for who has its entry', async (path, title) => {
    fake.me = meOf(BOTH, MODULES);
    const app = await mountApp(path);
    await until(() => expect(app.h1()).toEqual([title]));
    expect(app.at()).toBe(path);
  });

  it.each([
    ['/settings/usage', { customize: true }, MODULES],
    ['/settings/modules', { manageMembers: true }, MODULES],
    ['/settings/modules/shell', { manageMembers: true }, MODULES],
    ['/settings/modules/shell', BOTH, ['core']],
  ])('%s is not found with %o and %o, and asks for nothing', async (path, grants, features) => {
    fake.me = meOf(grants, features);
    const app = await mountApp(path);
    await until(() => expect(app.h1()).toEqual(['Page not found']));
    expect(settingsCalls()).toEqual([]);
    expect(fake.counts['limits.status']).toBeUndefined();
  });

  it.each(['/settings/modules', '/settings/modules/shell'])(
    '%s of a workspace without the module says what it does and whom to ask',
    async (path) => {
      const shell = {
        user: [],
        settings: [{ ...LOCKED, to: '/module/modules', locked: 'plan' }],
        menu: [],
        numbers: [],
        ask: false,
      };
      fake.me = meOf({ customize: true }, ['core'], { shell });
      const app = await mountApp(path);
      await until(() =>
        expect(app.host.textContent).toContain(en.shell.moduleSettings.locked.what),
      );
      expect(app.host.textContent).toContain('ann@acme.test');
      expect(settingsCalls()).toEqual([]);
    },
  );
});
