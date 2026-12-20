// A sidebar click in the admin app goes through the TanStack router (QNAV.1, QNAV.5): a real router
// over a memory history renders the real `StaffShell` as its layout with two small pages; the click
// changes the router's location and the content area, the shell stays the same DOM, and the click
// never loads the document. happy-dom follows an unprevented link click, so a bubbling listener on
// `document` records whether the click was prevented and then prevents it.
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
import { act } from 'react';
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
}));

const { StaffShell } = await import('../src/views/shell');

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });

let host: HTMLElement;
let root: Root;
let client: QueryClient;
/** `defaultPrevented` of every click that reached `document`, in order. */
let prevented: boolean[];

function record(event: Event) {
  prevented.push(event.defaultPrevented);
  event.preventDefault();
}

function makeRouter() {
  const rootRoute = createRootRoute();
  const shellRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: 'shell',
    component: StaffShell,
  });
  const tenantsRoute = createRoute({
    getParentRoute: () => shellRoute,
    path: '/tenants',
    component: () => <p data-testid="page">Tenants page</p>,
  });
  const templatesRoute = createRoute({
    getParentRoute: () => shellRoute,
    path: '/templates',
    component: () => <p data-testid="page">Templates page</p>,
  });
  return createRouter({
    routeTree: rootRoute.addChildren([shellRoute.addChildren([tenantsRoute, templatesRoute])]),
    history: createMemoryHistory({ initialEntries: ['/tenants'] }),
  });
}

async function settle() {
  for (let i = 0; i < 8; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

async function mount() {
  const router = makeRouter();
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router as never} />
        </I18nextProvider>
      </QueryClientProvider>,
    );
  });
  await settle();
  return router;
}

const page = () => host.querySelector('[data-testid="page"]')?.textContent;
const sidebarLink = (href: string) => {
  const el = host.querySelector(`[data-slot="sidebar"] a[href="${href}"]`);
  if (!el) throw new Error(`no sidebar link ${href}`);
  return el;
};

async function click(el: Element, init: MouseEventInit = {}) {
  await act(async () => {
    el.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }),
    );
  });
  await settle();
}

beforeEach(() => {
  prevented = [];
  document.addEventListener('click', record);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  client.clear();
  document.removeEventListener('click', record);
  history.replaceState(null, '', '/');
});

describe('the sidebar of the admin app and the router', () => {
  it('a sidebar click goes through the router without a document load', async () => {
    const router = await mount();
    expect(page()).toBe('Tenants page');
    await click(sidebarLink('/templates'));
    expect(router.state.location.pathname).toBe('/templates');
    expect(page()).toBe('Templates page');
    expect(prevented).toEqual([true]);
    expect(window.location.pathname).toBe('/');
    expect(sidebarLink('/templates').getAttribute('data-active')).toBe('true');
  });

  it('keeps the same shell instance across a sidebar navigation', async () => {
    await mount();
    const shell = host.querySelector('[data-slot="app-shell"]');
    const sidebar = host.querySelector('[data-slot="sidebar"]');
    expect(shell).not.toBeNull();
    expect(sidebar).not.toBeNull();
    await click(sidebarLink('/templates'));
    expect(page()).toBe('Templates page');
    expect(host.querySelector('[data-slot="app-shell"]')).toBe(shell);
    expect(host.querySelector('[data-slot="sidebar"]')).toBe(sidebar);
    await click(sidebarLink('/tenants'));
    expect(page()).toBe('Tenants page');
    expect(host.querySelector('[data-slot="app-shell"]')).toBe(shell);
    expect(host.querySelector('[data-slot="sidebar"]')).toBe(sidebar);
  });

  it('leaves a ctrl-click on a sidebar link to the browser', async () => {
    const router = await mount();
    await click(sidebarLink('/templates'), { ctrlKey: true });
    expect(prevented).toEqual([false]);
    expect(router.state.location.pathname).toBe('/tenants');
    expect(page()).toBe('Tenants page');
  });
});
