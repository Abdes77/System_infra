// `Home` (T04S13): on a workspace, `/` goes to `/p/<homePageId>` (the history entry replaced) when
// the resolved configuration has one, shows the welcome text otherwise, and shows nothing while the
// configuration loads. The app host never redirects.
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
    await mount(resolved({ homePageId: PAGE }));
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith({
      to: '/p/$pageId',
      params: { pageId: PAGE },
      replace: true,
    });
    expect(host?.textContent).toBe('');
  });

  it('shows the welcome text when the configuration has no home page', async () => {
    await mount(resolved());
    expect(navigate).not.toHaveBeenCalled();
    expect(host?.querySelector('h1')?.textContent).toBe('Welcome to Acme');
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
    await mount(resolved({ homePageId: PAGE }));
    expect(navigate).not.toHaveBeenCalled();
    expect(host?.querySelector('h1')?.textContent).toBe('Welcome to Acme');
  });

  it('uses the configuration the router put in the app client and asks for none', async () => {
    const asked = vi.fn();
    await mount('loading');
    await unmount?.();
    host?.remove();
    appClient.setQueryData(['config'], resolved({ homePageId: PAGE }));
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
