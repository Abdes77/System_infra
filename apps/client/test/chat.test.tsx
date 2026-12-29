// The page `/chat` and its entry in the user menu: the real client router of `src/router.tsx` (set
// up as in page-data-chunks.test.tsx: the API client is a fake, the host is a flag) with the real
// shell. The page's module and the chat block's component count how often they are loaded, so the
// test sees that both come only with `/chat`. Each case loads the app's modules afresh.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  host: { app: false },
  /** The feature keys of `me.get`. */
  features: [] as string[],
  /** Every call made, as `group.procedure`. */
  calls: [] as string[],
  /** The modules of the chat that were loaded, `page` and `block`. */
  loaded: [] as string[],
}));

const DEAL_TYPE = '0190f200-0000-7000-8000-000000000101';
const RECORD = '0190f200-0000-7000-8000-000000000201';
const say = (id: string, words: string) => ({
  id,
  type: 'text',
  v: 1,
  settings: { text: { en: words } },
});
const RESOLVED = {
  version: 1,
  config: {
    recordTypes: [],
    navigation: [
      { id: 'n1', key: 'start', label: { en: 'Start' }, pageId: 'start', children: [] },
      { id: 'n2', key: 'deal', label: { en: 'Deal' }, pageId: 'deal', children: [] },
    ],
    pages: [
      {
        id: 'start',
        key: 'start',
        title: { en: 'Start' },
        params: [],
        vars: [],
        root: say('b1', 'Hello'),
      },
      {
        id: 'deal',
        key: 'deal',
        title: { en: 'Deal' },
        params: [{ name: 'item', type: 'id' }],
        vars: [],
        root: say('b2', `A deal of ${DEAL_TYPE}`),
      },
    ],
    roles: [],
    heldRoleIds: [],
    grants: {},
  },
};
const me = () => ({
  user: { id: 'u1', email: 'a@b.c', name: 'Ada' },
  tenant: { id: 't1', name: 'Acme', subdomain: 'acme' },
  roles: [],
  grants: {
    customize: true,
    manageMembers: true,
    'config.edit.pages': true,
    'config.edit.data': true,
    'config.edit.workflows': true,
    'config.edit.roles': true,
    'config.publish': true,
  },
  features: fake.features,
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null,
  // The entries as the server answers them (packages/server/test/shell/entries.test.ts).
  shell: {
    user: [
      ...(fake.features.includes('ai.chat')
        ? [{ key: 'chat', labelKey: 'shell:chat.menu', to: '/chat' }]
        : []),
      { key: 'builder', labelKey: 'shell:builder', to: '/builder' },
    ],
    settings: [],
    menu: [],
    numbers: [],
    ask: fake.features.includes('ai.chat'),
  },
});

/** The fake `api`: every `api.<group>.<procedure>(input)` is noted, then answers. */
function fakeApi(): unknown {
  const answer = async (name: string): Promise<unknown> => {
    fake.calls.push(name);
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (name === 'me.get') return me();
    if (name === 'config.resolved') return RESOLVED;
    if (name === 'branding.get') return { name: 'Acme', logoUrl: null };
    if (name === 'tenants.mine') return [];
    if (name === 'ai.ask') return { answer: 'Two deals.', stopped: 'done' };
    throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
  };
  const group = (groupName: string) =>
    new Proxy(
      {},
      {
        get: (_, procedure) =>
          typeof procedure === 'string' ? () => answer(`${groupName}.${procedure}`) : undefined,
      },
    );
  return new Proxy(
    {},
    { get: (_, name) => (typeof name === 'string' && name !== 'then' ? group(name) : undefined) },
  );
}

vi.mock('@orpc/client', () => ({ createORPCClient: () => fakeApi() }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => fake.host.app,
}));

const PAGE = '../src/views/chat.tsx';
const BLOCK = '../../../packages/blocks/src/blocks/chat/Component.tsx';
/** The module itself, noted when it is loaded. */
const noted = (name: string, module: string) => async () => {
  fake.loaded.push(name);
  return vi.importActual<Record<string, unknown>>(module);
};

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
const NOT_IN_PLAN = "The AI chat is not part of this workspace's plan. Ask your administrator.";
const ALL = ['core', 'builder', 'ai.chat', 'org.units', 'device.copy', 'connectors.core'];
let mounted: { root: Root; host: HTMLElement } | null = null;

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
  /** Opens `to` the way an in-app link does. */
  const go = async (to: string) => {
    await act(async () => {
      router.history.push(to);
    });
    await settle();
  };
  const heading = () => host.querySelector('h1')?.textContent ?? null;
  const input = () => host.querySelector<HTMLInputElement>('[data-slot="chat-block"] input');
  return { host, router, go, heading, input };
}

/** Opens the user menu by keyboard and gives its items. */
async function userMenu(host: HTMLElement): Promise<HTMLElement[]> {
  const slot = host.querySelector('[data-slot="user-menu"]');
  const trigger = slot?.matches('button') ? slot : slot?.querySelector('button');
  if (!trigger) throw new Error('no user menu');
  await act(async () => {
    trigger.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
  });
  await settle();
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
}
const labels = (items: HTMLElement[]) => items.map((item) => item.textContent);

async function unmount(): Promise<void> {
  if (!mounted) return;
  const { root, host } = mounted;
  mounted = null;
  await act(async () => root.unmount());
  host.remove();
}

function reset(features: string[]): void {
  vi.resetModules();
  vi.doMock(PAGE, noted('page', PAGE));
  vi.doMock(BLOCK, noted('block', BLOCK));
  fake.host.app = false;
  fake.features = features;
  fake.calls = [];
  fake.loaded = [];
}
const askedOfAi = () => fake.calls.filter((name) => name.startsWith('ai.'));

beforeAll(async () => {
  // The first import of the app compiles it; done once here, so no case waits for it.
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  await import('../src/router.tsx');
  await vi.importActual(PAGE);
  await vi.importActual(BLOCK);
  vi.unstubAllGlobals();
}, 30_000);

beforeEach(() => {
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ colors: {} }), { status: 200 })),
  );
  reset(ALL);
});

afterEach(async () => {
  await unmount();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('the page /chat', () => {
  it('shows the chat block under its heading, with its code loaded before the page', async () => {
    const app = await mountApp('/p/start');
    // The code of the page's block is real and loads when it is first asked for.
    await vi.waitFor(() => expect(app.heading()).toBe('Start'), { timeout: 5000 });
    let empty = 0;
    const observer = new MutationObserver(() => {
      if (app.host.querySelector('[data-slot="block-loading"]')) empty += 1;
    });
    observer.observe(app.host, { childList: true, subtree: true });
    await app.go('/chat');
    observer.disconnect();
    expect(app.heading()).toBe('AI chat');
    expect(app.host.querySelectorAll('h1')).toHaveLength(1);
    expect(app.input()).not.toBeNull();
    expect(empty).toBe(0);
    expect(fake.loaded).toEqual(['page', 'block']);
    // Nothing is asked until the user asks.
    expect(askedOfAi()).toEqual([]);
  });

  it('keeps the chat as it stands when a record opens over it and closes again', async () => {
    const app = await mountApp('/chat');
    const input = app.input();
    expect(input).not.toBeNull();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        input,
        'Which deals are late?',
      );
      input?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await app.go(`/chat?drawer=deal&drawer.item=${RECORD}`);
    expect(document.querySelector('[data-slot="drawer-page"]')?.textContent).toContain('A deal of');
    expect(app.input()).toBe(input);
    await app.go('/chat');
    expect(document.querySelector('[data-slot="drawer-page"]')).toBeNull();
    expect(app.input()).toBe(input);
    expect(app.input()?.value).toBe('Which deals are late?');
  });

  it('the plan has no AI chat: the heading and why, no input, and no code of the chat', async () => {
    fake.features = ALL.filter((f) => f !== 'ai.chat');
    const app = await mountApp('/chat');
    expect(app.heading()).toBe('AI chat');
    expect(app.host.querySelector('[data-slot="chat-not-in-plan"]')?.textContent).toBe(NOT_IN_PLAN);
    expect(app.host.querySelector('[data-slot="chat-block"]')).toBeNull();
    expect(app.host.querySelector('main input, section input, textarea')).toBeNull();
    expect(fake.loaded).toEqual(['page']);
    expect(askedOfAi()).toEqual([]);
  });

  it('is not found on the app host', async () => {
    fake.host.app = true;
    const app = await mountApp('/chat');
    expect(app.heading()).toBe('Page not found');
    expect(fake.loaded).not.toContain('block');
  });
});

describe('the entry in the user menu', () => {
  it('the entry only with the AI chat, first in the menu, and it opens the page', async () => {
    let app = await mountApp('/p/start');
    const items = await userMenu(app.host);
    expect(labels(items).slice(0, 2)).toEqual(['AI chat', 'Customize']);
    expect(labels(items).filter((label) => label === 'AI chat')).toHaveLength(1);
    await act(async () => items[0]?.click());
    await settle();
    expect(app.router.state.location.pathname).toBe('/chat');
    expect(app.input()).not.toBeNull();

    await unmount();
    reset(ALL.filter((f) => f !== 'ai.chat'));
    app = await mountApp('/p/start');
    const without = labels(await userMenu(app.host));
    expect(without).toContain('Customize');
    expect(without).not.toContain('AI chat');
  });

  it('no other page asks the AI or loads the chat', async () => {
    const app = await mountApp('/');
    for (const path of [
      '/p/start',
      '/p/deal',
      '/settings/members',
      '/settings/device',
      '/billing',
    ]) {
      await app.go(path);
      expect(app.router.state.location.pathname, path).toBe(path);
      await userMenu(app.host);
      expect(fake.loaded, path).toEqual([]);
      expect(askedOfAi(), path).toEqual([]);
    }
    // The same counters do see the chat's page.
    await app.go('/chat');
    expect(fake.loaded).toEqual(['page', 'block']);
  });
});
