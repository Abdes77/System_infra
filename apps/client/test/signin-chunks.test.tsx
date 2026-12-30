// The invitation link and the workspace picker are chunks of their own: what shows while one loads,
// what happens when it cannot be loaded, and who it is never asked for. The real client router of
// `src/router.tsx` is rendered; the API client is a fake, the kind of the host is a flag, the two
// pages are stand-ins whose import the case holds, releases or fails.
import { readFileSync } from 'node:fs';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Gate = { promise: Promise<void>; release: () => void; fail: () => void };
const fake = vi.hoisted(() => ({
  app: false,
  session: 'none' as 'none' | 'pending' | 'full',
  locked: true,
  gates: {} as Record<string, { promise: Promise<void>; release: () => void; fail: () => void }>,
  imports: [] as string[],
  emit: null as (() => void) | null,
}));

const refusal = (code: string, data?: unknown) => Object.assign(new Error(code), { code, data });

/** A workspace without pages, so its `/` leads nowhere else. */
const EMPTY_CONFIG = {
  version: 1,
  config: { recordTypes: [], navigation: [], pages: [], roles: [], heldRoleIds: [], grants: {} },
};

function fakeApi(): unknown {
  const answer = async (name: string): Promise<unknown> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (name === 'branding.get') return { name: 'Acme', logoUrl: null };
    if (!['me.get', 'tenants.mine', 'config.resolved'].includes(name)) throw refusal('NOT_FOUND');
    if (fake.session === 'none') {
      fake.emit?.();
      throw refusal('UNAUTHENTICATED');
    }
    if (fake.session === 'pending') throw refusal('SIGNIN_REQUIRED', { reason: 'second-factor' });
    if (name === 'me.get') return { locked: fake.locked, features: [], grants: {} };
    if (name === 'config.resolved') return structuredClone(EMPTY_CONFIG);
    return { tenants: [{ id: 't1', name: 'Globex', host: 'globex.ws.localhost' }] };
  };
  const group = (g: string) =>
    new Proxy(
      {},
      { get: (_, p) => (typeof p === 'string' ? () => answer(`${g}.${p}`) : undefined) },
    );
  return new Proxy(
    {},
    { get: (_, g) => (typeof g === 'string' && g !== 'then' ? group(g) : undefined) },
  );
}

vi.mock('@orpc/client', () => ({ createORPCClient: () => fakeApi() }));
vi.mock('../src/host.ts', async (original) => ({
  ...(await original<typeof import('../src/host.ts')>()),
  isAppHost: () => fake.app,
}));

function gate(): Gate {
  let release: () => void = () => {};
  let fail: () => void = () => {};
  const promise = new Promise<void>((resolve, reject) => {
    release = resolve;
    fail = () => reject(new Error('not loaded'));
  });
  promise.catch(() => {});
  return { promise, release, fail };
}

/** A stand-in for a page's module, which arrives, or fails to, when the case says so. */
async function pageModule(name: string, exportName: string) {
  fake.imports.push(name);
  const failed = await fake.gates[name]?.promise.then(
    () => false,
    () => true,
  );
  const { createElement: h } = await import('react');
  const page = (props: Record<string, unknown>) =>
    h('p', { 'data-testid': 'lazy-page' }, `${name} page ${JSON.stringify(props)}`);
  if (!failed) return { [exportName]: page };
  // What a browser says of a chunk it cannot fetch.
  return {
    get [exportName]() {
      throw new TypeError(
        `Failed to fetch dynamically imported module: http://acme.localhost/assets/${name}.js`,
      );
    },
  };
}

function mockPages(): void {
  vi.doMock('../src/views/settings/accept-invitation.tsx', () =>
    pageModule('invitation', 'AcceptInvitationPage'),
  );
  vi.doMock('../src/views/picker.tsx', () => pageModule('picker', 'TenantPicker'));
}

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
let mounted: { root: Root; host: HTMLElement; destroy: () => void } | null = null;

async function settle(n = 12): Promise<void> {
  for (let k = 0; k < n; k++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

/** Waits for the thing itself: past the router's pending delay, and on a busy machine. */
async function until(check: () => void): Promise<void> {
  const end = Date.now() + 4000;
  for (;;) {
    await settle(1);
    try {
      return check();
    } catch (error) {
      if (Date.now() > end) throw error;
    }
  }
}

async function open(path: string) {
  window.history.replaceState(null, '', path);
  const { I18nextProvider, initI18n } = await import('@erp/i18n');
  const { QueryClientProvider } = await import('@tanstack/react-query');
  const { RouterProvider } = await import('@tanstack/react-router');
  const { createRoot } = await import('react-dom/client');
  const { queryClient, emitAppEvent, onAppEvent } = await import('../src/api.ts');
  const { router } = await import('../src/router.tsx');
  fake.emit = () => emitAppEvent('unauthenticated');
  const refreshes = { count: 0 };
  onAppEvent('refresh-required', () => {
    refreshes.count += 1;
  });
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host, destroy: router.history.destroy };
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
  const at = () => router.state.location.href;
  const prompt = () => host.querySelector('[data-slot="refresh-prompt"]');
  return { host, router, at, prompt, refreshes };
}

const globals = () => {
  vi.stubGlobal('__BUILD_ID__', 'test');
  vi.stubGlobal('__APP_ENV__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{"colors":{}}', { status: 200 })),
  );
};

beforeAll(async () => {
  globals();
  await import('../src/router.tsx');
}, 30_000);

beforeEach(() => {
  vi.resetModules();
  Object.assign(fake, { app: false, session: 'none', locked: true, imports: [], emit: null });
  fake.gates = { invitation: gate(), picker: gate() };
  mockPages();
  globals();
});

afterEach(async () => {
  if (mounted) {
    const { root, host, destroy } = mounted;
    await act(async () => root.unmount());
    destroy();
    host.remove();
    mounted = null;
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const LINK = '/accept-invitation?id=inv+1%2F2';

describe('the chunk of the invitation link', () => {
  it('says it is working while the chunk hangs', async () => {
    const app = await open(LINK);
    await until(() => expect(app.host.textContent).toContain(en.shell.members.accept.working));
    expect(app.host.querySelector('[data-testid="lazy-page"]')).toBeNull();
  });

  it('draws the page with the id of the address once the chunk is there', async () => {
    const app = await open(LINK);
    await act(async () => fake.gates.invitation?.release());
    await until(() =>
      expect(app.host.textContent).toContain('invitation page {"invitationId":"inv 1/2"}'),
    );
    expect(app.at()).toBe(LINK);
  });

  it('shows the error view and the refresh prompt when it fails, and tries again later', async () => {
    const app = await open(LINK);
    await act(async () => fake.gates.invitation?.fail());
    await until(() => expect(app.host.textContent).toContain(en.shell.error));
    // The address keeps the id, and nothing asks over and over.
    expect(app.at()).toBe(LINK);
    expect(app.refreshes.count).toBe(1);
    expect(app.prompt()).not.toBeNull();
    expect(fake.imports).toEqual(['invitation']);

    fake.gates.invitation = gate();
    mockPages();
    await act(async () => {
      void app.router.invalidate();
    });
    await until(() => expect(fake.imports).toEqual(['invitation', 'invitation']));
    await act(async () => fake.gates.invitation?.release());
    await until(() => expect(app.host.textContent).toContain('invitation page'));
  });

  it('is never asked for on the app host, which says not found', async () => {
    fake.app = true;
    const app = await open(LINK);
    await until(() => expect(app.host.querySelector('h1')?.textContent).toBe('Page not found'));
    expect(fake.imports).toEqual([]);
  });
});

describe('the chunk of the workspace picker', () => {
  beforeEach(() => {
    fake.app = true;
    fake.session = 'full';
  });

  it('says it is loading while the chunk hangs', async () => {
    const app = await open('/');
    await until(() => expect(app.host.textContent).toContain(en.common.loading));
    await act(async () => fake.gates.picker?.release());
    await until(() => expect(app.host.textContent).toContain('picker page'));
  });

  it.each([
    ['nobody signed in', 'none', '/login'],
    ['a pending session', 'pending', '/login/second-factor'],
  ] as const)('is not asked for with %s: the guard comes first', async (_, session, page) => {
    fake.session = session;
    const app = await open('/');
    await until(() => expect(app.router.state.location.pathname).toBe(page));
    expect(fake.imports).toEqual([]);
  });

  it('is never asked for on a workspace address', async () => {
    fake.app = false;
    fake.locked = false;
    const app = await open('/');
    await until(() => expect(app.router.state.status).toBe('idle'));
    expect(app.router.state.location.pathname).toBe('/');
    expect(fake.imports).toEqual([]);
  });

  it.each(['/', '/login'])(
    'from %s, a failed chunk ends at the error view with the refresh prompt, without a loop',
    async (path) => {
      const app = await open(path);
      await act(async () => fake.gates.picker?.fail());
      await until(() => expect(app.host.textContent).toContain(en.shell.error));
      expect(app.at()).toBe('/');
      expect(app.refreshes.count).toBe(1);
      expect(app.prompt()).not.toBeNull();
      expect(fake.imports).toEqual(['picker']);
    },
  );
});
