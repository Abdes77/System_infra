// What the billing screens keep in the browser belongs to the user who made it (TUI08): the closed
// overdue notice of one user does not hide it from the next, and signing out drops what the signup
// form kept.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient, signOut } from '../src/api';
import { BillingAlert } from '../src/views/billing/billing-alert';
import { en, mount } from './plan-page';

const me = vi.hoisted(() => ({ id: 'u-a' }));
vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    async call() {
      return { user: { id: me.id } };
    }
  },
}));

let page: Awaited<ReturnType<typeof mount>> | undefined;
beforeEach(() => {
  window.sessionStorage.clear();
  me.id = 'u-a';
});
afterEach(() => {
  page?.unmount();
  page = undefined;
  queryClient.clear();
  vi.unstubAllGlobals();
});

const show = async () => {
  page?.unmount();
  queryClient.clear();
  await queryClient.fetchQuery({
    queryKey: ['me'],
    queryFn: async () => ({ user: { id: me.id } }),
  });
  page = await mount(
    <BillingAlert alert={{ pastDueSince: '2026-12-01T00:00:00.000Z', daysLeft: 3 }} />,
    queryClient,
  );
  return page.text().includes(en.billing.alert.title);
};

describe('what stays in the browser', () => {
  it('a notice closed by one user is shown to the next, and stays closed for the first', async () => {
    expect(await show()).toBe(true);
    const close = [...(page?.host.querySelectorAll('button') ?? [])].find(
      (b) => b.textContent === en.billing.alert.dismiss,
    );
    await act(async () => close?.click());
    expect(await show()).toBe(false);
    me.id = 'u-b';
    expect(await show()).toBe(true);
  });

  it('signing out drops what the signup form kept', async () => {
    window.sessionStorage.setItem('signup.asked', '{"offer":"spring"}');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}')),
    );
    vi.stubGlobal('__BUILD_ID__', 'test');
    await signOut();
    expect(window.sessionStorage.getItem('signup.asked')).toBeNull();
  });
});
