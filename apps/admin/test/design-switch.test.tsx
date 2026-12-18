// The admin app shows the platform's default design pack (TDSNS12, QDSN.3, QDSN.4): the real
// `Root` and `StaffShell` under a real router over a memory history (as in shell-navigation.test.tsx),
// with the staff API faked and `fetch` answering `/api/design/default`. The pack is read once at
// start without a session, so the sign-in page shows it too; with `default` the page is as before;
// a pack that arrives later applies in place (the page keeps its state and node, no reload); an
// unknown key or a refused read gives `default` and no error.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { __APP_ENV__?: string }).__APP_ENV__ = 'production';

vi.mock('../src/api', () => ({
  meQuery: () => ({
    queryKey: ['me'],
    queryFn: async () => ({ staffId: 'staff-1', roleKey: 'owner', permissions: [] }),
  }),
  signOut: async () => {},
  onUnauthenticated: () => () => {},
  queryClient: { clear: () => {} },
}));

const { Root: AppRoot } = await import('../src/views/root');
const { StaffShell } = await import('../src/views/shell');

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
const el = document.documentElement;

/** What `/api/design/default` answers: a design key, `refused` (503) or `fail` (no answer). */
let answer: unknown = 'default';
/** Resolves the held answer when set. */
let held: Promise<void> | null = null;
let fetched: string[] = [];

let host: HTMLElement;
let root: Root;
let client: QueryClient;

/** A page with state of its own: a counter. */
function Counter() {
  const [count, setCount] = useState(0);
  return (
    <button type="button" data-testid="counter" onClick={() => setCount((n) => n + 1)}>
      {count}
    </button>
  );
}

function makeRouter(initial: string) {
  const rootRoute = createRootRoute({ component: AppRoot });
  const loginRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/login',
    component: () => <h1 data-testid="login">Sign in</h1>,
  });
  const shellRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: 'shell',
    component: StaffShell,
  });
  const tenantsRoute = createRoute({
    getParentRoute: () => shellRoute,
    path: '/tenants',
    component: Counter,
  });
  return createRouter({
    routeTree: rootRoute.addChildren([loginRoute, shellRoute.addChildren([tenantsRoute])]),
    history: createMemoryHistory({ initialEntries: [initial] }),
  });
}

async function settle() {
  for (let i = 0; i < 8; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

async function mount(initial = '/tenants') {
  const router = makeRouter(initial);
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router} />
        </I18nextProvider>
      </QueryClientProvider>,
    );
  });
  await settle();
  return router;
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

const shell = () => host.querySelector<HTMLElement>('[data-slot="app-shell"]');
const counter = () => host.querySelector<HTMLButtonElement>('[data-testid="counter"]');

beforeEach(() => {
  answer = 'default';
  held = null;
  fetched = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input), 'http://admin.localhost/').pathname;
      fetched.push(path);
      if (held) await held;
      if (path !== '/api/design/default') return new Response('{}', { status: 404 });
      if (answer === 'fail') throw new TypeError('Failed to fetch');
      if (answer === 'refused') {
        return new Response(JSON.stringify({ ok: false, reason: 'settings' }), { status: 503 });
      }
      return new Response(JSON.stringify({ design: answer }));
    }),
  );
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  el.removeAttribute('style');
  el.removeAttribute('class');
  el.removeAttribute('data-design');
});

describe('the admin app applies the platform default design pack', () => {
  it('with pack default: data-design="default", no pack variables, the sidebar layout', async () => {
    await mount();
    await vi.waitFor(() => expect(shell()).not.toBeNull());
    expect(fetched).toEqual(['/api/design/default']);
    expect(el.getAttribute('data-design')).toBe('default');
    expect(inlineVariables()).toEqual([]);
    expect(el.classList.contains('dark')).toBe(false);
    expect(shell()?.getAttribute('data-layout')).toBe('sidebar');
    expect(host.querySelector('[data-slot="top-nav"]')).toBeNull();
  });

  it('applies compact-dark-topbar when the answer arrives: in place, same page state, no reload', async () => {
    answer = 'compact-dark-topbar';
    let release: () => void = () => {};
    held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await mount();
    // Drawn at once with `default` while the platform's answer is on its way.
    await vi.waitFor(() => expect(counter()).not.toBeNull());
    expect(el.getAttribute('data-design')).toBe('default');
    expect(shell()?.getAttribute('data-layout')).toBe('sidebar');
    const page = counter();
    const before = shell();
    await act(async () => page?.click());
    expect(page?.textContent).toBe('1');
    const href = window.location.href;

    await act(async () => release());
    await settle();

    await vi.waitFor(() => expect(el.getAttribute('data-design')).toBe('compact-dark-topbar'));
    expect(el.classList.contains('dark')).toBe(true);
    expect(el.style.getPropertyValue('--spacing')).toBe('0.2rem');
    expect(shell()?.getAttribute('data-layout')).toBe('topbar');
    expect(host.querySelector('[data-slot="top-nav"]')).not.toBeNull();
    expect(counter()).toBe(page);
    expect(counter()?.textContent).toBe('1');
    expect(shell()).toBe(before);
    expect(window.location.href).toBe(href);
    // Read once at start.
    expect(fetched).toEqual(['/api/design/default']);
  });

  it('shows the platform default on the sign-in page, without a session', async () => {
    answer = 'compact-dark-topbar';
    await mount('/login');
    await vi.waitFor(() => expect(host.querySelector('[data-testid="login"]')).not.toBeNull());
    await vi.waitFor(() => expect(el.getAttribute('data-design')).toBe('compact-dark-topbar'));
    expect(el.classList.contains('dark')).toBe(true);
    expect(fetched).toEqual(['/api/design/default']);
  });

  for (const given of ['no-such-pack', 'refused', 'fail']) {
    it(`keeps default without an error when the answer is ${given}`, async () => {
      answer = given;
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
      await mount();
      await vi.waitFor(() => expect(shell()).not.toBeNull());
      await settle();
      expect(el.getAttribute('data-design')).toBe('default');
      expect(el.classList.contains('dark')).toBe(false);
      expect(inlineVariables()).toEqual([]);
      expect(counter()).not.toBeNull();
      expect(errors).not.toHaveBeenCalled();
      errors.mockRestore();
    });
  }
});
