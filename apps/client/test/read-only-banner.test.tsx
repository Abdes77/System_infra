// The banner of the read-only stage (step T01AS10, docs/design/part-01.md 2.5): every member is
// told the workspace is read-only and who is responsible for the payment; only that person gets
// the link to `/billing`, and not on `/billing` itself. The toast of a refused change sits at the
// bottom end corner.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ReadOnlyBanner } from '../src/views/billing/read-only-banner.tsx';
import { toastPlacement } from '../src/views/root.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });

const SHUT_AT = '2026-03-31T00:00:00.000Z';

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

/** Renders the banner inside a router, with `billing.status` already answered by `status`. */
async function show(status: Record<string, unknown>, onBillingPage = false): Promise<HTMLElement> {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  queryClient.setQueryData(['billing-status'], status);
  const rootRoute = createRootRoute({
    component: () => <ReadOnlyBanner shutAt={SHUT_AT} onBillingPage={onBillingPage} />,
  });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </I18nextProvider>,
    );
  });
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  const banner = host.querySelector<HTMLElement>('[data-slot="read-only-banner"]');
  expect(banner).not.toBeNull();
  return banner as HTMLElement;
}

describe('ReadOnlyBanner', () => {
  it('names the payer to another member and gives them no link to the payment page', async () => {
    const banner = await show({
      stage: 'restricted',
      billingUser: false,
      payer: { name: 'Pat Payer', email: 'pat@example.test' },
    });
    expect(banner.textContent).toContain('This workspace is read-only');
    expect(banner.querySelector('[data-slot="read-only-payer"]')?.textContent).toBe(
      'Ask Pat Payer (pat@example.test) to update the payment details.',
    );
    expect(banner.querySelector('a')).toBeNull();
  });

  it('tells another member whom to ask when the payer is not known', async () => {
    const banner = await show({ stage: 'restricted', billingUser: false, payer: null });
    expect(banner.querySelector('[data-slot="read-only-payer"]')?.textContent).toBe(
      'Ask the person who manages billing for this workspace to update the payment details.',
    );
    expect(banner.querySelector('a')).toBeNull();
  });

  it('tells the billing contact it is them and links them to the payment page', async () => {
    const banner = await show({ stage: 'restricted', billingUser: true });
    expect(banner.querySelector('[data-slot="read-only-payer"]')?.textContent).toBe(
      'You are the person responsible for the payment.',
    );
    const link = banner.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/billing');
    expect(link?.textContent).toBe('Go to billing');
  });

  it('gives the billing contact no link while on the payment page', async () => {
    const banner = await show({ stage: 'restricted', billingUser: true }, true);
    expect(banner.querySelector('[data-slot="read-only-payer"]')).not.toBeNull();
    expect(banner.querySelector('a')).toBeNull();
  });
});

describe('toastPlacement', () => {
  it('puts the toast of a refused change at the bottom end corner of the language', () => {
    expect(toastPlacement('en', false)).toEqual({ dir: 'ltr', position: 'bottom-right' });
    expect(toastPlacement('ar-XB', false)).toEqual({ dir: 'rtl', position: 'bottom-left' });
  });

  it('puts it at the top on a phone, below what a notch takes', () => {
    const below = { top: 'calc(env(safe-area-inset-top, 0px) + 1rem)' };
    const top = { position: 'top-center', offset: below, mobileOffset: below };
    expect(toastPlacement('en', true)).toEqual({ dir: 'ltr', ...top });
    expect(toastPlacement('ar-XB', true)).toEqual({ dir: 'rtl', ...top });
  });
});
