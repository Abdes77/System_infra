// The address of the payment page is for the person who asked for it, to manage or to pay: once somebody
// else is signed in in this browser, a late answer takes nobody there. The API client is a fake.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  api: { billing: { portal: vi.fn(), checkout: vi.fn(), status: vi.fn() }, me: { get: vi.fn() } },
}));
vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));

import { queryClient } from '../src/api';
import { BillingPage } from '../src/views/billing/billing-page';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
const URL = 'https://pay.example.test/session';
const meOf = (user: string) => ({ user: { id: user }, tenant: { id: 't1' }, locked: false });
const status = {
  plan: { name: 'Standard' },
  seats: { used: 1, limit: null },
  locked: false,
  pastDueSince: null,
  lockAt: null,
  payer: null,
  billingUser: true,
};

let host: HTMLElement;
let root: Root;
let answer: (value: { url: string }) => void;

beforeEach(async () => {
  fake.api.billing.status.mockResolvedValue(status);
  fake.api.billing.portal.mockImplementation(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  queryClient.setQueryData(['me'], meOf('u1'));
  queryClient.setQueryData(['billing-status'], status);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <BillingPage />
        </QueryClientProvider>
      </I18nextProvider>,
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  queryClient.clear();
  vi.restoreAllMocks();
});

it.each([
  ['opens for the person who asked', false],
  ['does not open once somebody else is signed in', true],
])('the payment portal %s', async (_, other) => {
  const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
  await act(async () => host.querySelector('button')?.click());
  expect(fake.api.billing.portal).toHaveBeenCalled();
  if (other) await act(async () => void queryClient.setQueryData(['me'], meOf('u2')));
  await act(async () => answer({ url: URL }));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(assign.mock.calls).toEqual(other ? [] : [[URL]]);
});

it.each([
  ['opens for the person who asked', false],
  ['does not open once somebody else is signed in', true],
])('the page to pay at %s', async (_, other) => {
  const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
  fake.api.billing.checkout.mockImplementation(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  const unpaid = { ...status, plan: { key: 'pro', name: 'Pro' }, portal: false, subscribed: false };
  const turn = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  await act(async () => void queryClient.setQueryData(['billing-status'], unpaid));
  await turn();
  const press = (name: string) =>
    act(async () =>
      [...host.querySelectorAll('button')].find((b) => b.textContent === name)?.click(),
    );
  await press(en.billing.page.addPayment);
  await press(en.billing.page.continue);
  await turn();
  expect(fake.api.billing.checkout).toHaveBeenCalledWith({ planKey: 'pro', seats: 1 });
  if (other) await act(async () => void queryClient.setQueryData(['me'], meOf('u2')));
  await act(async () => answer({ url: URL }));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(assign.mock.calls).toEqual(other ? [] : [[URL]]);
});
