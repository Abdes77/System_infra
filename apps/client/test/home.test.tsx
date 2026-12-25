// `Home` (T04S13, TUI01S06): on a workspace, `/` goes to the page the user lands on (the history
// entry replaced): the home page of the resolved configuration, "Today", or the first page of the
// menu. Without a page it says so, and it shows nothing while the configuration loads. The app host
// never redirects.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const navigate = vi.hoisted(() => {
  // The build defines this constant (vite.config.ts); `views/login.tsx` reads it when imported.
  (globalThis as { __APP_ENV__?: boolean }).__APP_ENV__ = false;
  return vi.fn();
});
// What the configuration request answers; a promise that never settles is "still loading".
const answer = vi.hoisted(() => ({ next: (): Promise<unknown> => new Promise(() => {}) }));
vi.mock('../src/api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/api.ts')>()),
  configQuery: () => ({
    queryKey: ['config'],
    queryFn: () => answer.next(),
    staleTime: 30_000,
  }),
}));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useRouter: () => ({ navigate }),
}));

import { queryClient as appClient } from '../src/api.ts';
import { Home } from '../src/views/home.tsx';

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });

const PAGE = '0190f410-0000-7000-8000-000000000010';
const TODAY = '0190f410-0000-7000-8000-000000000011';
const pageOf = (id: string, key: string) => ({
  id,
  key,
  title: { en: key },
  params: [],
  vars: [],
  root: { id: `${id}-root`, type: 'text', v: 1, settings: { text: {} } },
});
const link = (pageId: string) => ({ id: `i-${pageId}`, key: 'i', label: {}, pageId, children: [] });
const resolved = (more: Record<string, unknown> = {}) => ({
  config: {
    recordTypes: [],
    navigation: [],
    pages: [],
    roles: [],
    heldRoleIds: [],
    grants: {},
    ...more,
  },
});

let host: HTMLElement | undefined;
let unmount: (() => Promise<void>) | undefined;

async function mount(config: unknown | 'loading'): Promise<void> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // `Home` reads the configuration from the app's client (the runtime has a client of its own);
  // each mount starts without one.
  appClient.clear();
  client.setQueryData(['me'], { tenant: { name: 'Acme' } });
  // `loading` leaves the configuration request unanswered.
  answer.next = () => (config === 'loading' ? new Promise(() => {}) : Promise.resolve(config));
  host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <Home />
        </QueryClientProvider>
      </I18nextProvider>,
    );
  });
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  unmount = async () => act(async () => root.unmount());
}

beforeEach(() => {
  navigate.mockClear();
});
afterEach(async () => {
  await unmount?.();
  host?.remove();
  host = undefined;
  unmount = undefined;
  vi.restoreAllMocks();
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(
    'http://localhost:3000/',
  );
});

describe('Home', () => {
  it('goes to the home page of the configuration, replacing the history entry', async () => {
    await mount(resolved({ homePageId: PAGE, pages: [pageOf(PAGE, 'x_home')] }));
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith({
      to: '/p/$pageId',
      params: { pageId: PAGE },
      replace: true,
    });
    expect(host?.textContent).toBe('');
  });

  it('goes to "Today" without a home page, and to the first page of the menu without either', async () => {
    const pages = [pageOf(PAGE, 'x_first'), pageOf(TODAY, 'today')];
    const goesTo = (pageId: string) =>
      expect(navigate.mock.calls).toEqual([
        [{ to: '/p/$pageId', params: { pageId }, replace: true }],
      ]);
    await mount(resolved({ pages, navigation: [link(PAGE), link(TODAY)] }));
    goesTo(TODAY);
    expect(host?.textContent).toBe('');
    await unmount?.();
    host?.remove();
    navigate.mockClear();
    await mount(resolved({ pages: pages.slice(0, 1), navigation: [link(PAGE)] }));
    goesTo(PAGE);
  });

  it('shows the welcome text, and that nothing is set up, when no page opens', async () => {
    // A page no menu item leads to does not open.
    await mount(resolved({ pages: [pageOf(PAGE, 'x_first')] }));
    expect(navigate).not.toHaveBeenCalled();
    expect(host?.querySelector('[data-slot="page-header"] h1')?.textContent).toBe(
      'Welcome to Acme',
    );
    expect(host?.querySelector('p')?.textContent).toBe(
      'Nothing has been set up for you here yet. An admin of the workspace can do that.',
    );
  });

  it('shows nothing while the configuration loads, and does not go anywhere', async () => {
    await mount('loading');
    expect(navigate).not.toHaveBeenCalled();
    expect(host?.textContent).toBe('');
  });

  it('does not redirect on the app host', async () => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(
      'http://app.localhost:3000/',
    );
    await mount(resolved({ homePageId: PAGE, pages: [pageOf(PAGE, 'x_home')] }));
    expect(navigate).not.toHaveBeenCalled();
    expect(host?.querySelector('h1')?.textContent).toBe('Welcome to Acme');
  });

  it('uses the configuration the router put in the app client and asks for none', async () => {
    const asked = vi.fn();
    await mount('loading');
    await unmount?.();
    host?.remove();
    appClient.setQueryData(
      ['config'],
      resolved({ homePageId: PAGE, pages: [pageOf(PAGE, 'x_home')] }),
    );
    answer.next = () => {
      asked();
      return new Promise(() => {});
    };
    host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={new QueryClient()}>
            <Home />
          </QueryClientProvider>
        </I18nextProvider>,
      );
    });
    unmount = async () => act(async () => root.unmount());
    expect(asked).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith({
      to: '/p/$pageId',
      params: { pageId: PAGE },
      replace: true,
    });
  });
});
