// The payment page through the real API client (TUI08): only oRPC's link is faked, so "Add
// payment" calls what the client names, once, and the page is left only after the answer.
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const link = vi.hoisted(() => ({
  calls: [] as { name: string; input: unknown }[],
  answer: undefined as undefined | ((value: unknown) => void),
}));

vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    async call(path: readonly string[], input: unknown) {
      const name = path.join('.');
      link.calls.push({ name, input });
      if (name === 'me.get') {
        return { features: ['core'], grants: {}, locked: false, user: { id: 'u-a' } };
      }
      if (name === 'billing.status') {
        const end = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
        return {
          plan: { key: 'standard', name: 'Standard' },
          seats: { used: 2, limit: 5 },
          pastDueSince: null,
          lockAt: end,
          locked: false,
          state: 'trialing',
          trialEndsAt: end,
          readOnlyAt: end,
          billingUser: true,
        };
      }
      if (name === 'billing.checkout') {
        return new Promise((resolve) => {
          link.answer = resolve;
        });
      }
      throw new Error(`no answer for ${name}`);
    }
  },
}));

import { queryClient } from '../src/api';
import { BillingPage } from '../src/views/billing/billing-page';
import { mount, settle } from './plan-page';

let page: Awaited<ReturnType<typeof mount>> | undefined;
afterEach(() => {
  page?.unmount();
  page = undefined;
  queryClient.clear();
  vi.restoreAllMocks();
});

describe('the payment page on the real client', () => {
  it('sends one checkout request and leaves the page only after its answer', async () => {
    const assign = vi.fn();
    vi.spyOn(window.location, 'assign').mockImplementation(assign as never);
    page = await mount(<BillingPage />, queryClient);
    const button = (name: string) =>
      [...(page?.host.querySelectorAll('button') ?? [])].find((b) => b.textContent === name);
    await act(async () => button('Add payment')?.click());
    await settle();
    const form = page.host.querySelector('form');
    await act(async () => form?.requestSubmit());
    await settle();
    await act(async () => form?.requestSubmit());
    await settle();
    const checkouts = () => link.calls.filter((c) => c.name === 'billing.checkout');
    expect(checkouts()).toEqual([
      { name: 'billing.checkout', input: { planKey: 'standard', seats: 2 } },
    ]);
    expect(assign).not.toHaveBeenCalled();

    await act(async () => link.answer?.({ url: 'https://pay.example.test/checkout/1' }));
    await settle();
    expect(assign.mock.calls).toEqual([['https://pay.example.test/checkout/1']]);
    expect(checkouts()).toHaveLength(1);
  });
});
