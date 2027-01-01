// The shell's banner of a cancelled subscription (TUI26S05): drawn from `subscriptionEndsAt` of
// `me.get` on every page but `/billing`, and never as a read-only workspace. The real client router
// and shell are rendered with a fake API, set up as in shell-feed.test.tsx.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileAppFirst } from './compile-app.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => {
  const fn = () => vi.fn<(input?: unknown) => Promise<unknown>>();
  return {
    api: {
      me: { get: fn() },
      config: { resolved: fn() },
      branding: { get: fn() },
      device: { open: fn() },
      tenants: { mine: fn() },
      billing: { status: fn() },
    },
  };
});

vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => false,
}));

const RESOLVED = {
  version: 1,
  config: { recordTypes: [], navigation: [], pages: [], roles: [], heldRoleIds: [], grants: {} },
};
const LAST = '2030-03-31T12:00:00.000Z';
const me = (subscriptionEndsAt?: string) => ({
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
  ...(subscriptionEndsAt ? { subscriptionEndsAt } : {}),
});

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
let mounted: { root: Root; host: HTMLElement } | null = null;

const settle = async () => {
  for (let i = 0; i < 20; i++) {
    await act(async () => new Promise((r) => setTimeout(r, 5)));
  }
};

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
  expect(host.querySelector('[data-slot="app-shell"]')).not.toBeNull();
  return host;
}

compileAppFirst();

beforeEach(() => {
  vi.resetModules();
  fake.api.me.get.mockReset();
  fake.api.config.resolved.mockReset().mockResolvedValue(RESOLVED);
  fake.api.branding.get.mockReset().mockResolvedValue({ name: 'Acme', logoUrl: null });
  fake.api.device.open.mockReset();
  fake.api.tenants.mine.mockReset().mockResolvedValue([]);
  fake.api.billing.status.mockReset().mockResolvedValue({ billingUser: true, subscribed: true });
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

describe('the shell and a cancelled subscription', () => {
  it('shell ending: the banner of the last day, without saying read-only', async () => {
    fake.api.me.get.mockResolvedValue(me(LAST));
    const host = await mountApp();
    // Its part is loaded on demand, anew in every test (`resetModules`): however long that takes.
    await vi.waitFor(async () => {
      await settle();
      expect(host.querySelector('[data-slot="ending-banner"]')).not.toBeNull();
    });
    const banner = host.querySelector('[data-slot="ending-banner"]');
    expect(banner?.textContent).toContain('Mar 31, 2030');
    expect(banner?.textContent).not.toMatch(/read-only/i);
    expect(host.querySelector('[data-slot="read-only-banner"]')).toBeNull();
  });

  it('shell ending: nobody who is not told gets a banner or a question', async () => {
    fake.api.me.get.mockResolvedValue(me());
    const host = await mountApp();
    expect(host.querySelector('[data-slot="ending-banner"]')).toBeNull();
    expect(fake.api.billing.status).not.toHaveBeenCalled();
  });
});
