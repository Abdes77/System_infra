// The helper of the component tests of the plan pages (TUI08): `mount` draws a node with the real
// English catalog, a query client and a router of one route (so links are real ones), and
// `accessProblems` lists what a screen reader or a keyboard would miss. The test file stubs
// `../src/api` itself.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { accessProblems as namedProblems } from './access-problems';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export const en = JSON.parse(
  readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'),
);
export const i18n = await initI18n({
  lang: 'en',
  fetcher: async () => ({ ok: true, json: async () => en }),
  loadPath: '/locales/{{lng}}.json',
});

/** `accessProblems` of `access-problems.ts`, plus pictures without `alt` and tab order. */
export function accessProblems(root: ParentNode): string[] {
  const found = namedProblems(root);
  for (const img of root.querySelectorAll('img:not([alt])')) {
    found.push(`a picture without alt: ${img.outerHTML.slice(0, 120)}`);
  }
  for (const el of root.querySelectorAll('[tabindex]')) {
    if (Number(el.getAttribute('tabindex')) > 0) {
      found.push(`positive tabindex: ${el.outerHTML.slice(0, 120)}`);
    }
  }
  return found;
}

export async function settle(turns = 6): Promise<void> {
  for (let i = 0; i < turns; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

export async function mount(
  node: ReactNode,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  const rootRoute = createRootRoute({ component: () => node });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <RouterProvider router={router as never} />
        </QueryClientProvider>
      </I18nextProvider>,
    );
  });
  await settle();
  return {
    host,
    client,
    router,
    text: () => host.textContent ?? '',
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}
