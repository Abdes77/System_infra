// What `ownCache` of the runtime relies on (packages/runtime/src/data/cache.ts): the shell draws no
// page, and begins no work of a person, before it knows who the person is. The real client router and
// shell are rendered (set up as in shell-other-user.test.tsx) with a fake API client whose `me` is late.
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

const fake = vi.hoisted(() => {
  const fn = () => vi.fn<(input?: unknown) => Promise<unknown>>();
  return {
    api: {
      me: { get: fn() },
      config: { resolved: fn() },
      branding: { get: fn() },
      device: { open: fn() },
      tenants: { mine: fn() },
      changes: { since: fn() },
    },
  };
});

vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => false,
}));

const PAGE = '0190f200-0000-7000-8000-00000000aaaa';
const ME = {
  user: { id: 'first', email: 'first@b.c', name: 'Name of first' },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: {},
  features: [],
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null,
};
const CONFIG = {
  version: 1,
  config: {
    recordTypes: [],
    navigation: [{ id: PAGE, label: { en: 'Menu of first' }, pageId: PAGE, children: [] }],
    pages: [],
    roles: [],
    heldRoleIds: [],
    grants: {},
  },
};

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
let mounted: { root: Root; host: HTMLElement } | null = null;

beforeAll(async () => {
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ colors: {} }), { status: 200 })),
  );
  await import('../src/router.tsx');
  await import('../src/page-data.ts');
}, 60_000);
afterEach(() => {
  mounted?.root.unmount();
  mounted?.host.remove();
  mounted = null;
  vi.unstubAllGlobals();
});

describe('the shell while nobody knows yet who is signed in', () => {
  it('draws no menu and makes no runtime, and does both once `me` is there', async () => {
    let answer: (me: unknown) => void = () => {};
    fake.api.me.get.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    fake.api.config.resolved.mockResolvedValue(CONFIG);
    fake.api.branding.get.mockResolvedValue({ name: 'Acme', logoUrl: null });
    fake.api.tenants.mine.mockResolvedValue([]);

    window.history.replaceState(null, '', '/');
    const { I18nextProvider, initI18n } = await import('@erp/i18n');
    const { QueryClientProvider } = await import('@tanstack/react-query');
    const { RouterProvider } = await import('@tanstack/react-router');
    const { createRoot } = await import('react-dom/client');
    const { queryClient } = await import('../src/api.ts');
    const { router } = await import('../src/router.tsx');
    const { heldRuntimeClient } = await import('../src/page-data.ts');
    // The configuration is known already, as from the device's copy: it alone draws nothing.
    const { configQuery } = await import('../src/api.ts');
    queryClient.setQueryData(configQuery().queryKey, CONFIG as never);
    const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    mounted = { root, host };
    const routed = createElement(RouterProvider, { router });
    const inClient = createElement(QueryClientProvider, { client: queryClient }, routed);
    root.render(createElement(I18nextProvider, { i18n }, inClient));

    await vi.waitFor(() => expect(fake.api.me.get).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(host.querySelector('[data-slot="user-menu"]')).toBeNull();
    expect(host.textContent).not.toContain('Menu of first');
    expect(heldRuntimeClient(ME as never)).toBeFalsy();

    answer(ME);
    await vi.waitFor(() => expect(host.textContent).toContain('Menu of first'));
    expect(heldRuntimeClient(ME as never)).toBeTruthy();
  });
});
