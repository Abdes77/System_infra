// The choice of plan and seats on `/billing` (TUI08, QU08.9, QU08.15 to QU08.18): each case of the
// table, the confirm step, every refusal, a lost answer, the amounts, the states and the keyboard.
// The API client is the real one; only oRPC's link is faked, so each call is what the client names.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatMoney } from '@erp/blocks';
import { getI18n } from '@erp/i18n';
import { onlineManager } from '@tanstack/react-query';
import { act, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const link = vi.hoisted(() => ({
  calls: [] as { name: string; input: unknown }[],
  stub: {
    'me.get': vi.fn(),
    'billing.status': vi.fn(),
    'billing.portal': vi.fn(),
    'billing.checkout': vi.fn(),
    'billing.plans': vi.fn(),
    'billing.preview': vi.fn(),
    'billing.change': vi.fn(),
  },
}));

vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    async call(path: readonly string[], input: unknown) {
      const name = path.join('.') as keyof typeof link.stub;
      link.calls.push({ name, input });
      const answer = link.stub[name];
      if (!answer) throw new Error(`no answer for ${name}`);
      return answer(input);
    }
  },
}));

import { queryClient } from '../src/api';
import { BillingPage } from '../src/views/billing/billing-page';
import { ConfirmChange, type Step } from '../src/views/billing/confirm-change';
import { accessProblems, en, mount, settle } from './plan-page';

const stub = link.stub;
const DAY = 24 * 60 * 60 * 1000;
const CHECKOUT = 'https://pay.example.test/checkout/1';
const words = en.billing.change as Record<string, string>;
const problems = en.billing.problems as Record<string, string>;

const paid = {
  plan: { key: 'standard', name: 'Standard' },
  seats: { used: 3, limit: 5 },
  pastDueSince: null,
  lockAt: null,
  locked: false,
  stage: 'ok',
  readOnlyAt: null as string | null,
  state: 'active',
  trialEndsAt: null as string | null,
  billingUser: true,
};
const trial = () => {
  const end = new Date(Date.now() + 14 * DAY - 1000).toISOString();
  return { ...paid, state: 'trialing', trialEndsAt: end, readOnlyAt: end, lockAt: end };
};

const plan = (key: string, over: object = {}) => ({
  key,
  name: `${key[0]?.toUpperCase()}${key.slice(1)}`,
  description: { en: `About ${key}.` },
  price: { unitAmount: 1200, currency: 'eur', interval: 'month' },
  seatMin: 1,
  seatMax: 10 as number | null,
  features: ['core'],
  ...over,
});
const LIST = [
  plan('standard'),
  plan('team', {
    price: { unitAmount: 90000, currency: 'sek', interval: 'year' },
    seatMin: 5,
    seatMax: null,
  }),
  plan('unpriced', { price: null }),
];
const plansOf = (seats: number | null = 5, planKey = 'standard', list = LIST) => ({
  current: { planKey, seats, state: 'active' },
  plans: list,
});

const PREVIEW = {
  dueNow: { amount: 2400, currency: 'eur' },
  next: { amount: 8400, currency: 'eur', at: '2027-02-01T12:00:00.000Z' },
  prorationDate: 1_800_000_000,
};
const money = (amount: number, currency = 'EUR') => formatMoney({ amount, currency }, 'en');

const refusal = (code: string, data?: unknown) =>
  Object.assign(new Error(code), { code, ...(data ? { data } : {}) });
const invalid = (code: string) => refusal('VALIDATION', { issues: [{ path: 'seats', code }] });
function later<T>() {
  let answer!: (value: T) => void;
  let fail!: (error: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    answer = resolve;
    fail = reject;
  });
  return { promise, answer, fail };
}

let page: Awaited<ReturnType<typeof mount>> | undefined;
let assign: ReturnType<typeof vi.fn>;
let features: string[];
let userId: string;

beforeEach(() => {
  window.sessionStorage.clear();
  link.calls.length = 0;
  for (const answer of Object.values(stub)) answer.mockReset();
  features = ['core', 'billing.self_service'];
  userId = 'u-a';
  stub['me.get'].mockImplementation(async () => ({
    features,
    grants: {},
    locked: false,
    user: { id: userId },
  }));
  stub['billing.status'].mockResolvedValue(paid);
  stub['billing.plans'].mockResolvedValue(plansOf());
  stub['billing.preview'].mockResolvedValue(PREVIEW);
  stub['billing.change'].mockResolvedValue({ planKey: 'standard', seats: 7 });
  stub['billing.checkout'].mockResolvedValue({ url: CHECKOUT });
  assign = vi.fn();
  vi.spyOn(window.location, 'assign').mockImplementation(assign as never);
});
afterEach(() => {
  onlineManager.setOnline(true);
  page?.unmount();
  page = undefined;
  queryClient.clear();
  vi.restoreAllMocks();
});

async function open(node = <BillingPage />) {
  page = await mount(node, queryClient);
  return page;
}
const host = () => page?.host as HTMLElement;
const text = () => page?.text() ?? '';
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const buttonIn = (root: ParentNode | null | undefined, name: string) =>
  [...(root?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name);
const button = (name: string) => buttonIn(host(), name);
const see = () => button(words.see as string);
const seatsField = () => host().querySelector<HTMLInputElement>('#billing-seats');
const radio = (key: string) => host().querySelector<HTMLInputElement>(`#billing-plan-${key}`);
const card = (key: string) => host().querySelector(`[data-plan="${key}"]`)?.textContent ?? '';
const row = (key: string) => dialog()?.querySelector(`[data-row="${key}"] dd`)?.textContent;
/** Refusals; the page's line on the state of the subscription is an alert of its own. */
const alerts = () =>
  [...host().querySelectorAll('[role="alert"]:not([data-slot="billing-state"])')].map(
    (a) => a.textContent,
  );
const statuses = () => [...host().querySelectorAll('[role="status"]')].map((s) => s.textContent);
const calls = (name: string) => link.calls.filter((c) => c.name === name).map((c) => c.input);
const click = async (el: HTMLElement | null | undefined) => {
  expect(el).toBeTruthy();
  await act(async () => el?.click());
  await settle();
};
const type = async (value: string) => {
  const input = seatsField() as HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  // What was said of the old text goes with `checkout.reset()`, which the queries report a turn later.
  await settle();
};
const confirm = () => buttonIn(dialog(), words.confirm as string);
const cancel = () => buttonIn(dialog(), en.billing.page.cancel);
const toConfirm = async (seats = '7') => {
  await type(seats);
  await click(see());
  expect(dialog()).not.toBeNull();
};
const escapeKey = async () => {
  await act(async () => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
  });
  await settle();
};

describe('one main action', () => {
  const filled = () =>
    [...host().querySelectorAll('button[data-variant="default"]')].map((b) => b.textContent);
  const PORTAL_BUTTON = en.billing.page.portal as string;
  const PAY = en.billing.page.continue as string;

  it('a trial without a customer: "Continue to payment" and no payment page', async () => {
    stub['billing.status'].mockResolvedValue({ ...trial(), portal: false });
    stub['billing.plans'].mockResolvedValue(plansOf(null));
    await open();
    expect(button(PORTAL_BUTTON)).toBeUndefined();
    expect(filled()).toEqual([PAY]);
  });

  it('a subscription: "See what changes" is filled, the payment page is not', async () => {
    stub['billing.status'].mockResolvedValue({ ...paid, portal: true });
    await open();
    expect(button(PORTAL_BUTTON)).toBeDefined();
    expect(filled()).toEqual([words.see]);
  });

  it('a payment overdue: the payment page is filled, "See what changes" is not', async () => {
    const since = new Date(Date.now() - 2 * DAY).toISOString();
    stub['billing.status'].mockResolvedValue({
      ...paid,
      state: 'past_due',
      stage: 'past_due',
      pastDueSince: since,
      lockAt: new Date(Date.now() + 28 * DAY).toISOString(),
      portal: true,
    });
    await open();
    expect(see()).toBeDefined();
    expect(filled()).toEqual([PORTAL_BUTTON]);
  });

  it.each([
    ['cannot be read', () => stub['billing.plans'].mockRejectedValue(new TypeError('no'))],
    ['are none', () => stub['billing.plans'].mockResolvedValue(plansOf(5, 'standard', []))],
  ])('the plans %s: the payment page is filled', async (_name, answer) => {
    stub['billing.status'].mockResolvedValue({ ...paid, portal: true });
    answer();
    await open();
    expect(filled()).toEqual([PORTAL_BUTTON]);
  });

  it('a subscription that ended: "Continue to payment" is filled, the payment page is not', async () => {
    stub['billing.status'].mockResolvedValue({ ...paid, portal: true });
    stub['billing.plans'].mockResolvedValue(plansOf(null));
    await open();
    expect(button(PORTAL_BUTTON)).toBeDefined();
    expect(filled()).toEqual([PAY]);
  });

  it('overdue and the subscription ended: paying anew is filled, not the payment page', async () => {
    const since = new Date(Date.now() - 20 * DAY).toISOString();
    const lockAt = new Date(Date.now() + 10 * DAY).toISOString();
    const overdue = { state: 'restricted', stage: 'restricted', pastDueSince: since, lockAt };
    stub['billing.status'].mockResolvedValue({ ...paid, ...overdue, portal: true });
    stub['billing.plans'].mockResolvedValue(plansOf(null));
    await open();
    expect(button(PORTAL_BUTTON)).toBeDefined();
    expect(filled()).toEqual([PAY]);
  });
});

describe('which case the page offers', () => {
  it('not the billing user: the plans are not asked for', async () => {
    stub['billing.status'].mockResolvedValue({ ...paid, billingUser: false, payer: null });
    await open();
    expect(calls('billing.plans')).toEqual([]);
    expect(host().querySelector('[data-slot="billing-change"]')).toBeNull();
  });

  it('self service off: no call to plans, preview or change, and says how to change', async () => {
    features = ['core'];
    await open();
    for (const name of ['billing.plans', 'billing.preview', 'billing.change']) {
      expect(calls(name)).toEqual([]);
    }
    expect(text()).toContain(en.billing.page.changeWrite);
    expect(host().querySelector('[data-slot="billing-change"]')).toBeNull();
  });

  it('self service off and no payment page: "Add payment" takes its place', async () => {
    features = ['core'];
    stub['billing.portal'].mockRejectedValue(refusal('NOT_FOUND'));
    await open();
    await click(button(en.billing.page.portal));
    expect(button(en.billing.page.addPayment)).toBeDefined();
    expect(calls('billing.plans')).toEqual([]);
  });

  it('a subscription: cards, seats and "See what changes"; never "Add payment"', async () => {
    // The status may be up to 30 s old: it still says a trial without a card.
    stub['billing.status'].mockResolvedValue(trial());
    await open();
    expect(card('standard')).toContain(words.yourPlan);
    expect(card('standard')).toContain('About standard.');
    expect(card('standard')).toContain(`${money(1200)} per seat and month`);
    expect(card('team')).toContain(`${money(90000, 'SEK')} per seat and year`);
    expect(radio('standard')?.checked).toBe(true);
    expect(seatsField()?.value).toBe('5');
    expect(see()).toBeDefined();
    expect(button(en.billing.page.addPayment)).toBeUndefined();
    expect(button(en.billing.page.continue)).toBeUndefined();
    expect(calls('billing.preview')).toEqual([]);
  });

  it('no subscription: "Continue to payment" sends the chosen terms once and keeps them', async () => {
    stub['billing.status'].mockResolvedValue(trial());
    stub['billing.plans'].mockResolvedValue(plansOf(null));
    await open();
    expect(text()).toContain(en.billing.page.paysNow);
    expect(button(en.billing.page.addPayment)).toBeUndefined();
    await click(radio('team'));
    await type('8');
    await act(async () => {
      button(en.billing.page.continue)?.click();
      button(en.billing.page.continue)?.click();
    });
    await settle();
    expect(calls('billing.checkout')).toEqual([{ planKey: 'team', seats: 8 }]);
    expect(assign.mock.calls).toEqual([[CHECKOUT]]);
    expect(JSON.parse(window.sessionStorage.getItem('billing.checkout') ?? '{}')).toMatchObject({
      planKey: 'team',
      seats: 8,
    });
    expect(button(en.billing.page.continue)?.getAttribute('aria-disabled')).toBe('true');
    expect(calls('billing.preview')).toEqual([]);
  });

  it('payment_processing from the cards: no cards, "Check again" asks with the same terms', async () => {
    stub['billing.status'].mockResolvedValue(trial());
    stub['billing.plans'].mockResolvedValue(plansOf(null));
    stub['billing.checkout'].mockRejectedValueOnce(invalid('payment_processing'));
    await open();
    await click(radio('team'));
    await type('8');
    await click(button(en.billing.page.continue));
    expect(statuses()).toContain(problems.paymentProcessing);
    expect(host().querySelector('[data-slot="billing-change"]')).toBeNull();
    expect(document.activeElement).toBe(button(en.billing.page.checkAgain));
    await click(button(en.billing.page.checkAgain));
    expect(calls('billing.checkout')).toEqual([
      { planKey: 'team', seats: 8 },
      { planKey: 'team', seats: 8 },
    ]);
    expect(assign).not.toHaveBeenCalled();
  });

  it('"Check again" finds the subscription: its cards, and nothing more to pay', async () => {
    stub['billing.status'].mockResolvedValue(trial());
    stub['billing.plans'].mockResolvedValue(plansOf(null));
    stub['billing.checkout'].mockRejectedValueOnce(invalid('payment_processing'));
    await open();
    await click(button(en.billing.page.continue));
    stub['billing.checkout'].mockRejectedValue(invalid('has_subscription'));
    stub['billing.plans'].mockResolvedValue(plansOf(5));
    await click(button(en.billing.page.checkAgain));
    expect(alerts()).toContain(problems.hasSubscription);
    expect(see()).toBeDefined();
    expect(button(en.billing.page.continue)).toBeUndefined();
    expect(button(en.billing.page.addPayment)).toBeUndefined();
  });

  it('back from the payment page with no status yet: no cards', async () => {
    stub['billing.status'].mockResolvedValue(trial());
    stub['billing.plans'].mockResolvedValue(plansOf(null));
    await open(<BillingPage checkoutDone />);
    expect(host().querySelector('[data-slot="billing-change"]')).toBeNull();
  });

  it('back from the payment page, the plans still without the subscription: nothing to pay', async () => {
    stub['billing.status'].mockResolvedValue({ ...paid, portal: true });
    stub['billing.plans'].mockResolvedValue(plansOf(null));
    await open(<BillingPage checkoutDone />);
    expect(text()).toContain(en.billing.page.received);
    expect(host().querySelector('[data-slot="billing-change"]')).toBeNull();
    expect(button(en.billing.page.continue)).toBeUndefined();
  });

  it('the status moved: the plans are read again, and the subscription can be changed', async () => {
    stub['billing.status'].mockResolvedValue(trial());
    stub['billing.plans'].mockResolvedValue(plansOf(null));
    await open();
    stub['billing.status'].mockResolvedValue(paid);
    stub['billing.plans'].mockResolvedValue(plansOf(5));
    await act(async () => queryClient.refetchQueries({ queryKey: ['billing-status'] }));
    await settle();
    expect(see()).toBeDefined();
    expect(button(en.billing.page.continue)).toBeUndefined();
  });

  it('a checkout answer after the user left takes them nowhere', async () => {
    const answer = later<{ url: string }>();
    stub['billing.plans'].mockResolvedValue(plansOf(null));
    stub['billing.checkout'].mockReturnValue(answer.promise);
    await open();
    await click(button(en.billing.page.continue));
    page?.unmount();
    page = undefined;
    await act(async () => answer.answer({ url: CHECKOUT }));
    await settle();
    expect(assign).not.toHaveBeenCalled();
  });
});

describe('what a card and the untouched form say', () => {
  it('without a subscription the seats start at those in use', async () => {
    stub['billing.plans'].mockResolvedValue(plansOf(null));
    await open();
    expect(seatsField()?.value).toBe('3');
    await click(button(en.billing.page.continue));
    expect(calls('billing.checkout')).toEqual([{ planKey: 'standard', seats: 3 }]);
  });

  it('a price in thousandths, a plan without a name', async () => {
    const price = { unitAmount: 12500, currency: 'kwd', interval: 'month' };
    stub['billing.plans'].mockResolvedValue(
      plansOf(5, 'standard', [plan('standard', { price, name: '' })]),
    );
    await open();
    expect(card('standard')).toContain(`${money(12500, 'KWD')} per seat and month`);
    expect(card('standard')).toContain('standard');
    await toConfirm();
    expect(row('planBefore')).toBe('standard');
    expect(row('planAfter')).toBe('standard');
  });

  it("the description in the page's language, else in English", async () => {
    const list = [
      plan('standard', { description: { en: 'In English.', 'ar-XB': 'In the other one.' } }),
      plan('small'),
    ];
    stub['billing.plans'].mockResolvedValue(plansOf(5, 'standard', list));
    await open();
    expect(card('standard')).toContain('In English.');
    const i18n = getI18n();
    await act(async () => i18n.changeLanguage('ar-XB'));
    try {
      expect(card('standard')).toContain('In the other one.');
      expect(card('small')).toContain('About small.');
    } finally {
      await act(async () => i18n.changeLanguage('en'));
    }
  });
});

describe('plans that cannot be chosen, and seat ranges', () => {
  it('a plan without a price says so and cannot be chosen', async () => {
    await open();
    expect(radio('unpriced')?.disabled).toBe(true);
    expect(card('unpriced')).toContain(words.noPrice);
    expect(accessProblems(host())).toEqual([]);
  });

  it('a plan in another currency than the subscription says so and cannot be chosen', async () => {
    const price = { unitAmount: 90000, currency: 'sek', interval: 'year' };
    const list = [plan('standard'), plan('team', { price, otherCurrency: true })];
    stub['billing.plans'].mockResolvedValue(plansOf(5, 'standard', list));
    await open();
    expect(radio('standard')?.disabled).toBe(false);
    expect(card('standard')).not.toContain(words.otherCurrency);
    expect(radio('team')?.disabled).toBe(true);
    expect(card('team')).toContain(money(90000, 'SEK'));
    expect(card('team')).toContain(words.otherCurrency);
    expect(accessProblems(host())).toEqual([]);
  });

  it('only plans in another currency: nothing to choose, and no call', async () => {
    const list = [plan('standard', { otherCurrency: true })];
    stub['billing.plans'].mockResolvedValue(plansOf(5, 'standard', list));
    await open();
    await type('7');
    await click(see());
    expect(statuses()).toContain(words.empty);
    expect(calls('billing.preview')).toEqual([]);
  });

  it('a private present plan that the server lists is chosen like any other: its seats change', async () => {
    const own = plan('partner-7', { name: 'partner-7', description: {} });
    stub['billing.plans'].mockResolvedValue(plansOf(5, 'partner-7', [own, ...LIST]));
    await open();
    expect(host().querySelectorAll('[data-plan="partner-7"]')).toHaveLength(1);
    expect(card('partner-7')).toContain(words.yourPlan);
    expect(card('partner-7')).not.toContain(words.notAnew);
    expect(radio('partner-7')?.disabled).toBe(false);
    expect(radio('partner-7')?.checked).toBe(true);
    await type('7');
    await click(see());
    expect(calls('billing.preview')).toEqual([{ planKey: 'partner-7', seats: 7 }]);
  });

  it('a present plan that the server does not list (retired) is shown first by its key and cannot be chosen anew', async () => {
    stub['billing.plans'].mockResolvedValue(plansOf(5, 'partner-7'));
    await open();
    const first = host().querySelector('[data-plan]');
    expect(first?.getAttribute('data-plan')).toBe('partner-7');
    expect(first?.textContent).toContain(words.yourPlan);
    expect(first?.textContent).toContain(words.notAnew);
    // Who wants to keep it is told what to do.
    expect(first?.textContent).toContain('write to us');
    expect(radio('partner-7')?.disabled).toBe(true);
    await click(see());
    expect(statuses()).toContain(words.choose);
    expect(calls('billing.preview')).toEqual([]);
  });

  it('shows the seat range of each plan', async () => {
    await open();
    expect(card('standard')).toContain('Seats: 1 to 10');
    expect(card('team')).toContain('Seats: at least 5');
  });

  it.each(['', '0', '1.5', '100001'])('refuses "%s" seats without a call', async (value) => {
    await open();
    await type(value);
    await click(see());
    expect(calls('billing.preview')).toEqual([]);
    expect(seatsField()?.getAttribute('aria-invalid')).toBe('true');
    expect(accessProblems(host())).toEqual([]);
  });

  it('unchanged plan and seats: no preview, says that this is what there is', async () => {
    await open();
    await click(see());
    expect(statuses()).toContain(words.unchanged);
    expect(calls('billing.preview')).toEqual([]);
  });
});

describe('the confirm step', () => {
  it('shows what the server computed and sends that preview; then says it is done', async () => {
    await open();
    await click(radio('team'));
    await toConfirm('8');
    expect(calls('billing.preview')).toEqual([{ planKey: 'team', seats: 8 }]);
    expect(row('planBefore')).toBe('Standard');
    expect(row('planAfter')).toBe('Team');
    expect(row('seatsBefore')).toBe('5');
    expect(row('seatsAfter')).toBe('8');
    expect(row('dueNow')).toBe(money(2400));
    expect(row('next')).toBe(money(8400));
    expect(row('nextDate')).toBe('Feb 1, 2027');
    expect(calls('billing.change')).toEqual([]);
    expect(accessProblems(document.body)).toEqual([]);

    stub['billing.change'].mockImplementation(async () => {
      stub['billing.plans'].mockResolvedValue(plansOf(8, 'team'));
      return { planKey: 'team', seats: 8 };
    });
    const asked = { plans: calls('billing.plans').length, status: calls('billing.status').length };
    await act(async () => {
      confirm()?.click();
      confirm()?.click();
    });
    await settle();
    expect(calls('billing.change')).toEqual([
      { planKey: 'team', seats: 8, prorationDate: PREVIEW.prorationDate, dueNow: PREVIEW.dueNow },
    ]);
    expect(dialog()).toBeNull();
    expect(statuses()).toContain(words.done);
    expect(alerts()).toEqual([]);
    expect(calls('billing.plans').length).toBeGreaterThan(asked.plans);
    expect(calls('billing.status').length).toBeGreaterThan(asked.status);
    expect(document.activeElement).toBe(see());
    // Nothing is left to send a second time.
    await click(see());
    expect(statuses()).toContain(words.unchanged);
    expect(statuses()).not.toContain(words.done);
    expect(calls('billing.preview')).toHaveLength(1);
  });

  it('says that it asks, and while it changes that it is at work', async () => {
    const figures = later<typeof PREVIEW>();
    stub['billing.preview'].mockReturnValue(figures.promise);
    stub['billing.change'].mockReturnValue(new Promise(() => {}));
    await open();
    await type('7');
    await click(see());
    expect(statuses()).toContain(words.looking);
    await act(async () => figures.answer(PREVIEW));
    await settle();
    await click(confirm());
    expect(dialog()?.querySelector('[role="status"]')?.textContent).toBe(words.changing);
  });

  it('done: the page has the new plan at once, reads it again, and its fields follow it', async () => {
    await open();
    await click(radio('team'));
    await toConfirm('8');
    const again = later<ReturnType<typeof plansOf>>();
    stub['billing.change'].mockImplementation(async () => {
      stub['billing.plans'].mockReturnValue(again.promise);
      return { planKey: 'team', seats: 8 };
    });
    const read = calls('billing.plans').length;
    await click(confirm());
    expect(statuses()).toContain(words.done);
    expect(card('team')).toContain(words.yourPlan);
    // Once before the change, and once after it.
    expect(calls('billing.plans')).toHaveLength(read + 2);
    await act(async () => again.answer(plansOf(9, 'standard')));
    await settle();
    expect(radio('standard')?.checked).toBe(true);
    expect(seatsField()?.value).toBe('9');
  });

  it('two clicks on "See what changes" ask once', async () => {
    await open();
    await type('7');
    await act(async () => {
      see()?.click();
      see()?.click();
    });
    await settle();
    expect(calls('billing.preview')).toHaveLength(1);
  });

  it('a change of the form drops a preview that is on its way', async () => {
    const first = later<typeof PREVIEW>();
    stub['billing.preview'].mockReturnValueOnce(first.promise);
    await open();
    await type('7');
    await click(see());
    await type('8');
    await act(async () => first.answer(PREVIEW));
    await settle();
    expect(dialog()).toBeNull();
    await click(see());
    expect(calls('billing.preview')).toEqual([
      { planKey: 'standard', seats: 7 },
      { planKey: 'standard', seats: 8 },
    ]);
    expect(row('seatsAfter')).toBe('8');
  });

  it('cannot be left while the change is on its way', async () => {
    const answer = later<{ planKey: string; seats: number }>();
    stub['billing.change'].mockReturnValue(answer.promise);
    await open();
    await toConfirm();
    await click(confirm());
    expect(cancel()?.getAttribute('aria-disabled')).toBe('true');
    expect(confirm()?.getAttribute('aria-disabled')).toBe('true');
    await click(cancel());
    await escapeKey();
    await click(confirm());
    expect(dialog()).not.toBeNull();
    expect(calls('billing.change')).toHaveLength(1);
    await act(async () => answer.answer({ planKey: 'standard', seats: 7 }));
    await settle();
    expect(dialog()).toBeNull();
  });

  it.each(['billing.preview', 'billing.change'] as const)(
    'an answer of %s after the user left changes nothing on the screen',
    async (name) => {
      const answer = later<never>();
      stub[name].mockReturnValue(answer.promise);
      await open();
      await type('7');
      await click(see());
      if (name === 'billing.change') await click(confirm());
      page?.unmount();
      page = undefined;
      await act(async () => answer.fail(new Error('gone')));
      await settle();
      expect(dialog()).toBeNull();
      expect(assign).not.toHaveBeenCalled();
    },
  );

  it('sends back the price it was shown, also of figures that were renewed', async () => {
    const priced = (unitAmount: number) => ({
      ...PREVIEW,
      price: { unitAmount, currency: 'eur', interval: 'month', tax: 'exclusive' },
    });
    stub['billing.preview'].mockResolvedValueOnce(priced(1200)).mockResolvedValueOnce(priced(1500));
    stub['billing.change'].mockRejectedValueOnce(invalid('amount_changed'));
    await open();
    await toConfirm();
    await click(confirm());
    await click(confirm());
    expect(calls('billing.change')).toMatchObject([
      { price: priced(1200).price },
      { price: priced(1500).price },
    ]);
    expect(statuses()).toContain(words.done);
  });

  it('invalid_proration_date: new figures, said, and confirmed again with them', async () => {
    const renewed = {
      ...PREVIEW,
      dueNow: { amount: 2000, currency: 'eur' },
      prorationDate: PREVIEW.prorationDate + 4000,
    };
    stub['billing.preview'].mockResolvedValueOnce(PREVIEW).mockResolvedValueOnce(renewed);
    stub['billing.change'].mockRejectedValueOnce(invalid('invalid_proration_date'));
    await open();
    await toConfirm();
    await click(confirm());
    expect(dialog()?.textContent).toContain(words.newFigures);
    expect(row('dueNow')).toBe(money(2000));
    expect(calls('billing.change')).toHaveLength(1);
    expect(accessProblems(document.body)).toEqual([]);
    await click(confirm());
    expect(calls('billing.change')[1]).toMatchObject({ prorationDate: renewed.prorationDate });
    expect(statuses()).toContain(words.done);
  });

  it('new figures that cannot be fetched: closes and says why', async () => {
    stub['billing.preview']
      .mockResolvedValueOnce(PREVIEW)
      .mockRejectedValueOnce(refusal('SERVICE_UNAVAILABLE'));
    stub['billing.change'].mockRejectedValue(invalid('invalid_proration_date'));
    await open();
    await toConfirm();
    await click(confirm());
    expect(dialog()).toBeNull();
    expect(alerts()).toContain(problems.unavailable);
  });
});

const REFUSALS = [
  ['SEAT_LIMIT', refusal('SEAT_LIMIT', { used: 9, limit: 7 }), 'Seats in use: 9.', true],
  ['seats_out_of_range', invalid('seats_out_of_range'), problems.seatsOutOfRange, true],
  ['plan_not_available', invalid('plan_not_available'), problems.planNotAvailable, false],
  ['no_price', invalid('no_price'), problems.noPrice, false],
  ['no_subscription', invalid('no_subscription'), problems.noSubscription, false],
  ['has_subscription', invalid('has_subscription'), problems.hasSubscription, false],
  ['FORBIDDEN', refusal('FORBIDDEN'), problems.notAllowed, false],
  ['an unknown code', invalid('something_new'), problems.other, false],
] as const;

describe('refusals', () => {
  it.each(REFUSALS)('preview refused with %s', async (_name, error, said, aboutSeats) => {
    stub['billing.preview'].mockRejectedValue(error);
    await open();
    await type('7');
    await click(see());
    expect(dialog()).toBeNull();
    expect(alerts().join()).toContain(said);
    expect(seatsField()?.getAttribute('aria-invalid')).toBe(aboutSeats ? 'true' : null);
    expect(document.activeElement === seatsField()).toBe(aboutSeats);
    expect(accessProblems(host())).toEqual([]);
  });

  it.each(REFUSALS)('change refused with %s', async (_name, error, said, aboutSeats) => {
    stub['billing.change'].mockRejectedValue(error);
    await open();
    await toConfirm();
    await click(confirm());
    expect(dialog()).toBeNull();
    expect(alerts().join()).toContain(said);
    expect(statuses()).not.toContain(words.done);
    expect(document.activeElement).toBe(aboutSeats ? seatsField() : see());
    expect(accessProblems(host())).toEqual([]);
  });

  // The wire has two more answers that say that nothing was changed.
  it.each(['RATE_LIMITED', 'NOT_FOUND'])(
    'change refused with %s: not a lost answer',
    async (code) => {
      stub['billing.change'].mockRejectedValue(refusal(code));
      await open();
      await toConfirm();
      await click(confirm());
      expect(dialog()).toBeNull();
      expect(alerts()).toEqual([problems.other]);
    },
  );

  it.each([
    ['plan_not_available', problems.planNotAvailable],
    ['seats_out_of_range', problems.seatsOutOfRange],
    ['no_price', problems.noPrice],
  ])('checkout from the cards refused with %s', async (code, said) => {
    stub['billing.plans'].mockResolvedValue(plansOf(null));
    stub['billing.checkout'].mockRejectedValue(invalid(code));
    await open();
    await click(button(en.billing.page.continue));
    expect(alerts().join()).toContain(said);
    expect(assign).not.toHaveBeenCalled();
    expect(accessProblems(host())).toEqual([]);
    await type('4');
    expect(alerts()).toEqual([]);
  });

  it('checkout has_subscription: the plans are read again, and the subscription can be changed', async () => {
    stub['billing.plans'].mockResolvedValue(plansOf(null));
    await open();
    stub['billing.checkout'].mockRejectedValue(invalid('has_subscription'));
    stub['billing.plans'].mockResolvedValue(plansOf(5));
    await click(button(en.billing.page.continue));
    expect(see()).toBeDefined();
    expect(button(en.billing.page.continue)).toBeUndefined();
  });

  it('checkout has_subscription: says so and offers no second payment', async () => {
    stub['billing.plans'].mockResolvedValue(plansOf(null));
    stub['billing.checkout'].mockRejectedValue(invalid('has_subscription'));
    await open();
    await click(button(en.billing.page.continue));
    expect(alerts()).toContain(problems.hasSubscription);
    expect(button(en.billing.page.continue)).toBeUndefined();
    expect(document.activeElement).toBe(button(en.billing.page.portal));
  });
});

describe('a lost answer', () => {
  /** `then`: what is so from the moment the change was sent. */
  const lose = async (then: () => void = () => {}) => {
    stub['billing.change'].mockImplementation(async () => {
      then();
      throw new TypeError('Failed to fetch');
    });
    await open();
    await toConfirm();
  };

  it('reads the state before anything else and says done when the change arrived', async () => {
    const state = later<ReturnType<typeof plansOf>>();
    await lose(() => stub['billing.plans'].mockReturnValue(state.promise));
    await click(confirm());
    expect(dialog()).toBeNull();
    expect(statuses()).toContain(words.checking);
    expect(see()?.getAttribute('aria-disabled')).toBe('true');
    await click(see());
    expect(calls('billing.preview')).toHaveLength(1);
    await act(async () => state.answer(plansOf(7)));
    await settle();
    expect(statuses()).toContain(words.done);
    expect(alerts()).toEqual([]);
  });

  it('that does not show yet is said, and only then is a new try offered', async () => {
    await lose();
    const before = calls('billing.plans').length;
    await click(confirm());
    expect(calls('billing.plans').length).toBeGreaterThan(before);
    expect(alerts()).toContain(words.notShown);
    expect(statuses()).not.toContain(words.done);
    expect(seatsField()?.value).toBe('7');
    expect(see()?.getAttribute('aria-disabled')).toBeNull();
  });

  it('another plan with the same seats is not taken for the change; the status is read too', async () => {
    stub['billing.change'].mockRejectedValue(new TypeError('Failed to fetch'));
    await open();
    await click(radio('team'));
    await click(see());
    const read = calls('billing.status').length;
    await click(confirm());
    expect(alerts()).toEqual([words.notShown]);
    expect(statuses()).not.toContain(words.done);
    expect(calls('billing.status').length).toBeGreaterThan(read);
  });

  it('when the state cannot be read: no new try, "Check again" reads', async () => {
    await lose(() => stub['billing.plans'].mockRejectedValue(new TypeError('Failed to fetch')));
    await click(confirm());
    expect(alerts()).toContain(words.unknown);
    expect(see()).toBeUndefined();
    expect(document.activeElement).toBe(button(words.readAgain as string));
    await type('8');
    expect(see()).toBeUndefined();
    stub['billing.plans'].mockResolvedValue(plansOf(7));
    await click(button(words.readAgain as string));
    expect(statuses()).toContain(words.done);
    expect(calls('billing.preview')).toHaveLength(1);
  });

  it('a change that shows later is said as done by itself, and never sent twice', async () => {
    await lose();
    await click(confirm());
    expect(alerts()).toContain(words.notShown);
    stub['billing.plans'].mockResolvedValue(plansOf(7));
    await act(async () => queryClient.invalidateQueries({ queryKey: ['billing-plans'] }));
    await settle();
    expect(statuses()).toContain(words.done);
    expect(alerts()).toEqual([]);
    expect(calls('billing.change')).toHaveLength(1);
  });
});

describe('without a connection', () => {
  it('a preview fails at once and is said, and is not asked by itself later', async () => {
    stub['billing.preview'].mockRejectedValue(new TypeError('Failed to fetch'));
    await open();
    await type('7');
    await act(async () => onlineManager.setOnline(false));
    await click(see());
    expect(alerts()).toEqual([problems.other]);
    expect(statuses()).not.toContain(words.looking);
    await act(async () => onlineManager.setOnline(true));
    await settle();
    expect(calls('billing.preview')).toHaveLength(1);
    expect(dialog()).toBeNull();
  });

  it('a change is never kept to be sent later: its loss is said, the state read', async () => {
    await open();
    await toConfirm();
    // The connection goes between the last look at the workspace and the change.
    stub['billing.plans'].mockImplementationOnce(async () => {
      onlineManager.setOnline(false);
      stub['billing.plans'].mockRejectedValue(new TypeError('Failed to fetch'));
      stub['billing.change'].mockRejectedValue(new TypeError('Failed to fetch'));
      return plansOf();
    });
    await click(confirm());
    expect(dialog()).toBeNull();
    expect(alerts()).toEqual([words.unknown]);
    page?.unmount();
    page = undefined;
    stub['billing.change'].mockResolvedValue({ planKey: 'standard', seats: 7 });
    const sent = calls('billing.change').length;
    await act(async () => onlineManager.setOnline(true));
    await settle();
    expect(calls('billing.change')).toHaveLength(sent);
  });
});

describe('another user signs in between the confirmation and the call', () => {
  it('the change is not sent', async () => {
    await open();
    await toConfirm();
    const look = later<ReturnType<typeof plansOf>>();
    stub['billing.plans'].mockReturnValueOnce(look.promise);
    // A second tab signs in B; this tab's session is now theirs.
    userId = 'u-b';
    await act(async () => confirm()?.click());
    await act(async () => look.answer(plansOf()));
    await settle();
    expect(calls('billing.change')).toHaveLength(0);
    expect(dialog()).toBeNull();
  });

  it('while the plans are read, which takes long: the change is not sent', async () => {
    await open();
    await toConfirm();
    const look = later<ReturnType<typeof plansOf>>();
    stub['billing.plans'].mockReturnValueOnce(look.promise);
    await act(async () => confirm()?.click());
    await settle();
    // Only now: whoever was asked for before the slow answer was still the first user.
    userId = 'u-b';
    stub['billing.status'].mockResolvedValue({ ...paid, billingUser: false });
    await act(async () => look.answer(plansOf()));
    await settle();
    expect(calls('billing.change')).toHaveLength(0);
    // The page is that of the user who is signed in: no payment part.
    expect(host().querySelector('[data-slot="billing-payment"]')).toBeNull();
  });

  it('confirmed without a connection: nothing is sent once it is back', async () => {
    await open();
    await toConfirm();
    stub['billing.plans'].mockRejectedValue(new TypeError('Failed to fetch'));
    stub['me.get'].mockRejectedValue(new TypeError('Failed to fetch'));
    await act(async () => onlineManager.setOnline(false));
    await click(confirm());
    userId = 'u-b';
    stub['billing.plans'].mockResolvedValue(plansOf());
    stub['me.get'].mockImplementation(async () => ({
      features,
      grants: {},
      locked: false,
      user: { id: userId },
    }));
    await act(async () => onlineManager.setOnline(true));
    await settle();
    expect(calls('billing.change')).toHaveLength(0);
  });
});

describe('the workspace, the plans or the feature change meanwhile', () => {
  it('another tab changed the seats: nothing is sent, new figures are confirmed again', async () => {
    const renewed = {
      ...PREVIEW,
      dueNow: { amount: 0, currency: 'eur' },
      prorationDate: PREVIEW.prorationDate + 60,
    };
    stub['billing.preview'].mockResolvedValueOnce(PREVIEW).mockResolvedValueOnce(renewed);
    await open();
    await toConfirm();
    stub['billing.plans'].mockResolvedValue(plansOf(9));
    await click(confirm());
    expect(calls('billing.change')).toEqual([]);
    expect(dialog()?.textContent).toContain(words.newFigures);
    expect(row('seatsBefore')).toBe('9');
    expect(row('seatsAfter')).toBe('7');
    expect(row('dueNow')).toBe(money(0));
    await click(confirm());
    expect(calls('billing.change')).toEqual([
      {
        planKey: 'standard',
        seats: 7,
        prorationDate: renewed.prorationDate,
        dueNow: renewed.dueNow,
      },
    ]);
    expect(statuses()).toContain(words.done);
  });

  it('another tab changed only the plan: nothing is sent, the step names the new one', async () => {
    await open();
    await toConfirm();
    stub['billing.plans'].mockResolvedValue(plansOf(5, 'team'));
    await click(confirm());
    expect(calls('billing.change')).toEqual([]);
    expect(dialog()?.textContent).toContain(words.newFigures);
    expect(row('planBefore')).toBe('Team');
  });

  it('the chosen plan is no longer offered: nothing is sent or asked, and it is said', async () => {
    await open();
    await click(radio('team'));
    await toConfirm('8');
    stub['billing.plans'].mockResolvedValue(plansOf(5, 'standard', [plan('standard')]));
    await click(confirm());
    expect(calls('billing.change')).toEqual([]);
    expect(calls('billing.preview')).toHaveLength(1);
    expect(dialog()).toBeNull();
    expect(alerts()).toEqual([problems.planNotAvailable]);
  });

  it('another price of the chosen plan: nothing is sent, new figures', async () => {
    await open();
    await toConfirm();
    const dearer = plan('standard', {
      price: { unitAmount: 1500, currency: 'eur', interval: 'month' },
    });
    stub['billing.plans'].mockResolvedValue(plansOf(5, 'standard', [dearer]));
    await click(confirm());
    expect(calls('billing.change')).toEqual([]);
    expect(calls('billing.preview')).toHaveLength(2);
    expect(dialog()?.textContent).toContain(words.newFigures);
  });

  it('another tab made the same change: nothing is sent, says that this is what there is', async () => {
    await open();
    await toConfirm();
    stub['billing.plans'].mockResolvedValue(plansOf(7));
    await click(confirm());
    expect(calls('billing.change')).toEqual([]);
    expect(dialog()).toBeNull();
    expect(statuses()).toContain(words.unchanged);
    expect(document.activeElement).toBe(see());
  });

  it('the subscription ended: nothing is sent, and "Continue to payment" is the way on', async () => {
    await open();
    await toConfirm();
    stub['billing.plans'].mockResolvedValue(plansOf(null));
    await click(confirm());
    expect(calls('billing.change')).toEqual([]);
    expect(alerts()).toContain(problems.noSubscription);
    expect(button(en.billing.page.continue)).toBeDefined();
    expect(button(en.billing.page.addPayment)).toBeUndefined();
  });

  it('what the workspace has cannot be read before the change: nothing is sent', async () => {
    await open();
    await toConfirm();
    stub['billing.plans'].mockRejectedValue(new TypeError('Failed to fetch'));
    await click(confirm());
    expect(calls('billing.change')).toEqual([]);
    expect(dialog()).toBeNull();
    expect(alerts()).toContain(problems.other);
    expect(statuses()).not.toContain(words.done);
  });

  it('the user leaves before the change was sent: it is not sent', async () => {
    const state = later<ReturnType<typeof plansOf>>();
    await open();
    await toConfirm();
    stub['billing.plans'].mockReturnValue(state.promise);
    await click(confirm());
    page?.unmount();
    page = undefined;
    await act(async () => state.answer(plansOf()));
    await settle();
    expect(calls('billing.change')).toEqual([]);
  });

  /** The server answers `changed_meanwhile`; `now` is what the workspace has from then on. */
  const overtaken = async (now: ReturnType<typeof plansOf>) => {
    stub['billing.change'].mockImplementationOnce(async () => {
      stub['billing.plans'].mockResolvedValue(now);
      throw invalid('changed_meanwhile');
    });
    await open();
    await toConfirm();
  };

  it('changed_meanwhile: says so, shows the new figures and state, and is confirmed again', async () => {
    const renewed = {
      ...PREVIEW,
      dueNow: { amount: 1100, currency: 'eur' },
      prorationDate: PREVIEW.prorationDate + 60,
    };
    stub['billing.preview'].mockResolvedValueOnce(PREVIEW).mockResolvedValueOnce(renewed);
    await overtaken(plansOf(9));
    const read = calls('billing.status').length;
    await click(confirm());
    expect(dialog()?.textContent).toContain(words.changedMeanwhile);
    // Stripe may have made the first change: no sentence of the step says that nothing was.
    expect(dialog()?.textContent).not.toMatch(/nothing (is|was|has been) (changed|charged)/i);
    expect(row('seatsBefore')).toBe('9');
    expect(row('dueNow')).toBe(money(1100));
    expect(calls('billing.change')).toHaveLength(1);
    expect(calls('billing.status').length).toBeGreaterThan(read);
    expect(statuses()).not.toContain(words.done);
    expect(accessProblems(document.body)).toEqual([]);
    await click(confirm());
    expect(calls('billing.change')[1]).toEqual({
      planKey: 'standard',
      seats: 7,
      prorationDate: renewed.prorationDate,
      dueNow: renewed.dueNow,
    });
    expect(statuses()).toContain(words.done);
  });

  it('changed_meanwhile and the user left: no new figures are asked for', async () => {
    const state = later<ReturnType<typeof plansOf>>();
    await open();
    await toConfirm();
    stub['billing.change'].mockImplementationOnce(async () => {
      stub['billing.plans'].mockReturnValue(state.promise);
      throw invalid('changed_meanwhile');
    });
    await click(confirm());
    page?.unmount();
    page = undefined;
    await act(async () => state.answer(plansOf(9)));
    await settle();
    expect(calls('billing.preview')).toHaveLength(1);
  });

  it('changed_meanwhile and the subscription ended: says so, and offers the payment', async () => {
    await overtaken(plansOf(null));
    await click(confirm());
    expect(dialog()).toBeNull();
    expect(alerts()).toContain(problems.changedMeanwhile);
    expect(button(en.billing.page.continue)).toBeDefined();
    expect(calls('billing.change')).toHaveLength(1);
  });

  it('changed_meanwhile and no new figures: never says that nothing was changed', async () => {
    stub['billing.preview']
      .mockResolvedValueOnce(PREVIEW)
      .mockRejectedValueOnce(invalid('preview_unavailable'));
    await overtaken(plansOf(9));
    await click(confirm());
    expect(dialog()).toBeNull();
    expect(alerts()).toEqual([problems.changedMeanwhile]);
    expect(calls('billing.change')).toHaveLength(1);
  });

  it('a chosen plan that leaves the list is not replaced by another one', async () => {
    stub['billing.plans'].mockResolvedValue(plansOf(null));
    await open();
    await click(radio('team'));
    stub['billing.plans'].mockResolvedValue(plansOf(null, 'standard', [plan('standard')]));
    await act(async () => queryClient.invalidateQueries({ queryKey: ['billing-plans'] }));
    await settle();
    expect(radio('standard')?.checked).toBe(false);
    await click(button(en.billing.page.continue));
    expect(statuses()).toContain(words.choose);
    expect(calls('billing.checkout')).toEqual([]);
  });

  it('self service switched off: the page says how to change the plan', async () => {
    await open();
    await type('7');
    features = ['core'];
    stub['billing.preview'].mockRejectedValue(refusal('NOT_FOUND'));
    stub['billing.plans'].mockRejectedValue(refusal('NOT_FOUND'));
    await click(see());
    await settle();
    expect(host().querySelector('[data-slot="billing-change"]')).toBeNull();
    expect(text()).toContain(en.billing.page.changeWrite);
  });

  it('the form stands still while a payment page is asked for', async () => {
    stub['billing.plans'].mockResolvedValue(plansOf(null));
    stub['billing.checkout'].mockReturnValue(new Promise(() => {}));
    await open();
    await type('8');
    await click(button(en.billing.page.continue));
    await type('9');
    await click(radio('team'));
    expect(seatsField()?.value).toBe('8');
    expect(radio('standard')?.checked).toBe(true);
    expect(calls('billing.checkout')).toEqual([{ planKey: 'standard', seats: 8 }]);
  });

  it('back from a payment that arrived: the cards of the new subscription, nothing to pay', async () => {
    await open(<BillingPage checkoutDone />);
    expect(text()).toContain(en.billing.page.received);
    expect(see()).toBeDefined();
    expect(button(en.billing.page.continue)).toBeUndefined();
    expect(button(en.billing.page.addPayment)).toBeUndefined();
  });
});

describe('a plan with less than there is now', () => {
  const full = plan('standard', { features: ['core', 'records.csv'] });
  const small = plan('small');

  it('is said in the confirm step, and not for more seats of the same plan', async () => {
    stub['billing.plans'].mockResolvedValue(plansOf(5, 'standard', [full, small]));
    await open();
    await toConfirm();
    expect(dialog()?.textContent).not.toContain(words.lacks);
    await click(cancel());
    await click(radio('small'));
    await click(see());
    expect(dialog()?.textContent).toContain(words.lacks);
    expect(accessProblems(document.body)).toEqual([]);
  });

  it('is said before "Continue to payment", which has no confirm step', async () => {
    stub['billing.plans'].mockResolvedValue(plansOf(null, 'standard', [full, small]));
    await open();
    expect(text()).not.toContain(words.lacks);
    await click(radio('small'));
    expect(text()).toContain(words.lacks);
  });

  it('for a plan that is not listed, what the workspace can use is compared', async () => {
    features = ['core', 'billing.self_service', 'records.csv'];
    stub['billing.plans'].mockResolvedValue(plansOf(5, 'partner-7', [small]));
    await open();
    await click(radio('small'));
    await click(see());
    expect(dialog()?.textContent).toContain(words.lacks);
  });
});

describe('amounts', () => {
  it('says what no amount holds, and shows zero as zero without saying that it ends', async () => {
    stub['billing.preview'].mockResolvedValue({
      ...PREVIEW,
      dueNow: { amount: 0, currency: 'jpy' },
      next: { ...PREVIEW.next, amount: 0, currency: 'jpy' },
    });
    await open();
    await toConfirm('4');
    expect(row('dueNow')).toBe(money(0, 'JPY'));
    expect(row('next')).toBe(money(0, 'JPY'));
    expect(row('credit')).toBeUndefined();
    expect(dialog()?.textContent).toContain(words.tax);
    expect(dialog()?.textContent).toContain(words.nextDate);
    expect(dialog()?.textContent).not.toContain(words.ends);
    expect(dialog()?.textContent).not.toContain(words.openInvoice);
  });

  it('a credit, a subscription that ends and an unpaid invoice are said', async () => {
    stub['billing.preview'].mockResolvedValue({
      ...PREVIEW,
      dueNow: { amount: 0, currency: 'kwd' },
      credit: { amount: 500, currency: 'kwd' },
      next: { ...PREVIEW.next, amount: 0, currency: 'kwd' },
      ends: true,
      openInvoice: true,
    });
    await open();
    await toConfirm('4');
    expect(row('credit')).toBe(money(500, 'KWD'));
    expect(row('next')).toBe(money(0, 'KWD'));
    expect(row('nextDate')).toBe('Feb 1, 2027');
    for (const said of [
      words.creditEnds,
      words.lastInvoice,
      words.endsOn,
      words.ends,
      words.openInvoice,
      words.tax,
    ]) {
      expect(dialog()?.textContent).toContain(said);
    }
    expect(dialog()?.textContent).not.toContain(words.nextDate);
    expect(dialog()?.textContent).not.toContain(words.credit);
    expect(accessProblems(document.body)).toEqual([]);
  });

  it('a credit larger than the next invoice: said as one for the next invoices', async () => {
    stub['billing.preview'].mockResolvedValue({
      ...PREVIEW,
      dueNow: { amount: 0, currency: 'eur' },
      credit: { amount: 9000, currency: 'eur' },
      next: { ...PREVIEW.next, amount: 0 },
    });
    await open();
    await toConfirm('4');
    expect(row('credit')).toBe(money(9000));
    expect(dialog()?.textContent).toContain(words.credit);
    expect(dialog()?.textContent).not.toContain(words.creditEnds);
  });

  it('amount_changed: says so, shows the new figures and sends their amount', async () => {
    const renewed = {
      ...PREVIEW,
      dueNow: { amount: 2600, currency: 'eur' },
      prorationDate: PREVIEW.prorationDate + 60,
    };
    stub['billing.preview'].mockResolvedValueOnce(PREVIEW).mockResolvedValueOnce(renewed);
    stub['billing.change'].mockRejectedValueOnce(invalid('amount_changed'));
    await open();
    await toConfirm();
    await click(confirm());
    expect(dialog()?.textContent).toContain(words.amountChanged);
    expect(row('dueNow')).toBe(money(2600));
    expect(calls('billing.change')).toHaveLength(1);
    await click(confirm());
    expect(calls('billing.change')[1]).toEqual({
      planKey: 'standard',
      seats: 7,
      prorationDate: renewed.prorationDate,
      dueNow: renewed.dueNow,
    });
    expect(statuses()).toContain(words.done);
  });

  it('preview_unavailable: no amount and no "Confirm", "Try again" asks once more', async () => {
    stub['billing.preview'].mockRejectedValueOnce(invalid('preview_unavailable'));
    await open();
    await type('7');
    await click(see());
    expect(dialog()).toBeNull();
    expect(alerts()).toContain(problems.previewUnavailable);
    expect(see()).toBeUndefined();
    expect(accessProblems(host())).toEqual([]);
    await click(button(en.billing.page.tryAgain));
    expect(calls('billing.preview')).toHaveLength(2);
    expect(row('dueNow')).toBe(money(2400));
  });

  it('for 200 generated previews every amount is formatMoney of a value in the answer', async () => {
    let seed = 7;
    const random = (below: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % below;
    };
    const currencies = ['eur', 'sek', 'jpy', 'kwd'];
    const amount = () => (random(5) === 0 ? 0 : random(2_000_000_000));
    let show: (step: Step) => void = () => {};
    function Harness() {
      const [step, setStep] = useState<Step>();
      show = setStep;
      return (
        <ConfirmChange
          step={step}
          busy={false}
          onConfirm={() => {}}
          onClose={() => {}}
          onClosed={() => {}}
        />
      );
    }
    await open(<Harness />);
    for (let i = 0; i < 200; i++) {
      const currency = currencies[i % currencies.length] as string;
      const code = currency.toUpperCase();
      const dueNow = { amount: amount(), currency };
      const credit = random(2) === 0 ? { amount: 1 + random(1_000_000), currency } : undefined;
      const next = { amount: amount(), currency, at: PREVIEW.next.at };
      await act(async () =>
        show({
          terms: { planKey: 'team', seats: 8 },
          preview: {
            dueNow,
            ...(credit ? { credit } : {}),
            next,
            ...(random(3) === 0 ? { ends: true } : {}),
            prorationDate: 1,
          },
          before: { plan: 'Standard', seats: 5 },
          after: { plan: 'Team' },
          basis: '',
          lacks: false,
          renewed: false,
        }),
      );
      expect(row('dueNow')).toBe(money(dueNow.amount, code));
      expect(row('credit')).toBe(credit ? money(credit.amount, code) : undefined);
      expect(row('next')).toBe(money(next.amount, code));
    }
  });

  it('no file of the billing folder does arithmetic on an amount', () => {
    const arithmetic = [
      /\b(?:amount|unitAmount)\b\s*\)*\s*(?:[-+*%]|\/(?![/>]))/,
      /(?:[-+*%]|(?<![</])\/)=?\s*(?:[\w$]+\??\.)*(?:amount|unitAmount)\b/,
    ];
    const found = (source: string) => arithmetic.some((pattern) => pattern.test(source));
    for (const sample of ['a.amount * 2', 'x + price.unitAmount', 'next.amount/100']) {
      expect(found(sample)).toBe(true);
    }
    const folder = join(process.cwd(), 'apps/client/src/views/billing');
    // The one exception (TOF2S09): before a payment, the total beside "Pay" follows the number of
    // seats in the field. It is allowed as written, once and in this file alone.
    const total = { file: 'plan-cards.tsx', expression: 'unitAmount * seats' };
    for (const file of readdirSync(folder)) {
      let code = readFileSync(join(folder, file), 'utf8').replace(
        /\/\*[\s\S]*?\*\/|\/\/.*$|'[^'\n]*'/gm,
        '',
      );
      if (file === total.file) {
        expect(code.split(total.expression)).toHaveLength(2);
        code = code.replace(total.expression, '');
      }
      expect(found(code), file).toBe(false);
    }
  });

  it('the new files are reached only through the lazy billing page', () => {
    const source = join(process.cwd(), 'apps/client/src');
    const importers = readdirSync(source, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file))
      .filter((file) =>
        /from '[^']*\/(change-plan|plan-cards|confirm-change)'/.test(
          readFileSync(join(source, file), 'utf8'),
        ),
      )
      .sort();
    expect(importers).toEqual(['views/billing/billing-page.tsx', 'views/billing/change-plan.tsx']);
  });
});

describe('the states', () => {
  it('loading: named, as a status', async () => {
    stub['billing.plans'].mockReturnValue(new Promise(() => {}));
    await open();
    expect(statuses()).toContain(words.loading);
    expect(button(en.billing.page.addPayment)).toBeUndefined();
  });

  it('empty: no plan to choose is said', async () => {
    stub['billing.plans'].mockResolvedValue(plansOf(5, 'standard', []));
    await open();
    expect(text()).toContain(words.empty);
    expect(see()).toBeUndefined();
  });

  it('only plans without a price: says that there is none to choose, not "choose one"', async () => {
    const list = [plan('standard', { price: null })];
    stub['billing.plans'].mockResolvedValue(plansOf(null, 'standard', list));
    await open();
    await click(button(en.billing.page.continue));
    expect(statuses()).toContain(words.empty);
    expect(calls('billing.checkout')).toEqual([]);
  });

  it('error: said with "Try again", which loads the plans; "Add payment" stays meanwhile', async () => {
    stub['billing.status'].mockResolvedValue(trial());
    stub['billing.plans'].mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await open();
    expect(alerts()).toContain(words.loadFailed);
    expect(button(en.billing.page.addPayment)).toBeDefined();
    await click(button(en.billing.page.tryAgain));
    expect(radio('standard')).not.toBeNull();
    expect(button(en.billing.page.addPayment)).toBeUndefined();
    expect(document.activeElement?.id).toBe('billing-change-title');
  });

  it('no permission: a refused read says who may, without "Try again"', async () => {
    stub['billing.plans'].mockRejectedValue(refusal('FORBIDDEN'));
    await open();
    expect(alerts()).toContain(problems.notAllowed);
    expect(button(en.billing.page.tryAgain)).toBeUndefined();
  });

  it('read-only: a read-only workspace can still change what it pays for', async () => {
    stub['billing.status'].mockResolvedValue({
      ...paid,
      state: 'restricted',
      stage: 'restricted',
      pastDueSince: new Date(Date.now() - 20 * DAY).toISOString(),
      lockAt: new Date(Date.now() + 10 * DAY).toISOString(),
    });
    await open();
    expect(seatsField()?.disabled).toBe(false);
    expect(radio('team')?.disabled).toBe(false);
    await toConfirm();
  });
});

describe('the keyboard', () => {
  it('radio cards and the dialog work, and the focus returns to the button', async () => {
    await open();
    const radios = [...host().querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(new Set(radios.map((r) => r.name))).toEqual(new Set(['billing-plan']));
    radio('standard')?.focus();
    expect(document.activeElement).toBe(radio('standard'));
    await type('7');
    see()?.focus();
    // Enter in the form.
    await act(async () => seatsField()?.form?.requestSubmit());
    await settle();
    expect(dialog()?.contains(document.activeElement)).toBe(true);
    await escapeKey();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(see());
    await click(see());
    await click(cancel());
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(see());
    expect(calls('billing.change')).toEqual([]);
  });
});
