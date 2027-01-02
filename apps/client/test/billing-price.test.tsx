// `/billing` and the price a company keeps (TOF2S09, Q42.207): the held price of the own plan and
// what is said with another one, and, without a subscription, what paying costs beside the button
// that pays. The API client is the real one; only oRPC's link is faked.
import { formatMoney } from '@erp/blocks';
import { act } from 'react';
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
import { accessProblems, en, mount, settle } from './plan-page';

const stub = link.stub;
const DAY = 24 * 60 * 60 * 1000;
const CHECKOUT = 'https://pay.example.test/checkout/1';
const words = en.billing.change as Record<string, string>;
const signup = en.billing.signup as Record<string, string>;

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
  subscribed: true,
  portal: true,
};
/** A card-less trial: nothing is paid for yet. */
const unpaid = (over: object = {}) => {
  const end = new Date(Date.now() + 14 * DAY - 1000).toISOString();
  return {
    ...paid,
    state: 'trialing',
    trialEndsAt: end,
    readOnlyAt: end,
    lockAt: end,
    subscribed: false,
    portal: false,
    ...over,
  };
};
const toPay = (over: object = {}) => ({
  unitAmount: 1000,
  currency: 'eur',
  interval: 'month',
  tax: 'exclusive',
  seats: 3,
  total: 3000,
  ...over,
});

const plan = (key: string, over: object = {}) => ({
  key,
  name: `${key[0]?.toUpperCase()}${key.slice(1)}`,
  description: {},
  price: { unitAmount: 1000, currency: 'eur', interval: 'month', tax: 'exclusive' },
  seatMin: 1,
  seatMax: 10 as number | null,
  features: ['core'],
  ...over,
});
const LIST = [
  plan('standard'),
  plan('team', { price: { unitAmount: 2000, currency: 'eur', interval: 'month' } }),
];
const HELD = [plan('standard', { held: true }), LIST[1] as (typeof LIST)[number]];
const plansOf = (seats: number | null = 5, list = LIST) => ({
  current: { planKey: 'standard', seats, state: 'active' },
  plans: list,
});

const money = (amount: number, currency = 'EUR') => formatMoney({ amount, currency }, 'en');
const total = (count: number, amount: number, currency = 'EUR') =>
  (signup[count === 1 ? 'totalMonth_one' : 'totalMonth_other'] as string)
    .replace('{{count}}', String(count))
    .replace('{{price}}', money(amount, currency));
const perSeat = (amount: number, currency = 'EUR') =>
  (words.perMonth as string).replace('{{price}}', money(amount, currency));

let page: Awaited<ReturnType<typeof mount>> | undefined;
let features: string[];
let assign: ReturnType<typeof vi.fn>;

beforeEach(() => {
  window.sessionStorage.clear();
  link.calls.length = 0;
  for (const answer of Object.values(stub)) answer.mockReset();
  features = ['core', 'billing.self_service'];
  stub['me.get'].mockImplementation(async () => ({
    features,
    grants: {},
    locked: false,
    user: { id: 'u-a' },
  }));
  stub['billing.status'].mockResolvedValue(paid);
  stub['billing.plans'].mockResolvedValue(plansOf());
  stub['billing.checkout'].mockResolvedValue({ url: CHECKOUT });
  assign = vi.fn();
  vi.spyOn(window.location, 'assign').mockImplementation(assign as never);
});
afterEach(() => {
  page?.unmount();
  page = undefined;
  queryClient.clear();
  vi.restoreAllMocks();
});

async function open(node = <BillingPage />) {
  page = await mount(node, queryClient);
  await settle();
}
const host = () => page?.host as HTMLElement;
const text = () => page?.text() ?? '';
const button = (name: string) =>
  [...host().querySelectorAll('button')].find((b) => b.textContent === name);
const slot = (name: string) => host().querySelector<HTMLElement>(`[data-slot="${name}"]`);
const beside = () => slot('billing-to-pay');
const card = (key: string) => host().querySelector(`[data-plan="${key}"]`)?.textContent ?? '';
const field = () => host().querySelector<HTMLInputElement>('#billing-seats') as HTMLInputElement;
const calls = (name: string) => link.calls.filter((c) => c.name === name).map((c) => c.input);
const click = async (el: HTMLElement | null | undefined) => {
  expect(el).toBeTruthy();
  await act(async () => el?.click());
  await settle();
};
const choose = (key: string) => click(host().querySelector<HTMLElement>(`#billing-plan-${key}`));
const type = async (value: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    set?.call(field(), value);
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settle();
};
/** What the screen reader says with the control, beyond its name. */
const described = (el: Element | null | undefined) =>
  (el?.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => host().querySelector(`#${id}`)?.textContent ?? '')
    .join(' ');
/** `a` stands before `b` in the reading order. */
const before = (a: Node | null | undefined, b: Node | null | undefined) =>
  Boolean(a && b && a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('the price a company keeps', () => {
  it('a held price: the amount and one line, on the own plan alone', async () => {
    stub['billing.plans'].mockResolvedValue(plansOf(5, HELD));
    await open();
    expect(card('standard')).toContain(perSeat(1000));
    expect(card('standard')).toContain(words.held);
    expect(card('team')).toContain(perSeat(2000));
    expect(card('team')).not.toContain(words.held);
    expect(text()).not.toContain(words.keptEnds);
    expect(accessProblems(host())).toEqual([]);
  });

  it('not held: no line, also with another plan chosen', async () => {
    await open();
    expect(text()).not.toContain(words.held);
    await choose('team');
    expect(text()).not.toContain(words.keptEnds);
  });

  it('another plan: says before the confirmation that the price kept ends with it', async () => {
    stub['billing.plans'].mockResolvedValue(plansOf(5, HELD));
    await open();
    await choose('team');
    const see = button(words.see as string);
    expect(text()).toContain(words.keptEnds);
    expect(described(see)).toContain(words.keptEnds);
    expect(before(host().querySelector('#billing-kept-ends'), see)).toBe(true);
    expect(calls('billing.preview')).toEqual([]);
    await choose('standard');
    expect(text()).not.toContain(words.keptEnds);
  });

  it('a price that cannot be read now is not called no price', async () => {
    stub['billing.plans'].mockResolvedValue(plansOf(5, [plan('standard', { price: null })]));
    await open();
    expect(card('standard')).toContain(words.priceUnread);
    expect(card('standard')).not.toContain(words.noPrice);
  });

  it('without a subscription no price is no price, and the card says whom to write to', async () => {
    stub['billing.status'].mockResolvedValue(unpaid());
    stub['billing.plans'].mockResolvedValue(plansOf(null, [plan('standard', { price: null })]));
    await open();
    expect(card('standard')).toContain(words.noPrice);
    expect(card('standard')).not.toContain(words.priceUnread);
  });
});

describe('a plan without a price: nothing that can only fail', () => {
  const priceless = (over: object = {}) => unpaid({ noPrice: true, ...over });

  it('with the choice of plans: another plan is chosen and paid for', async () => {
    stub['billing.status'].mockResolvedValue(priceless({ plan: { key: 'small', name: 'Small' } }));
    stub['billing.plans'].mockResolvedValue({
      ...plansOf(null),
      current: { planKey: 'small', seats: null, state: 'trialing' },
    });
    await open();
    expect(button(en.billing.page.addPayment)).toBeUndefined();
    expect(card('team')).toContain(perSeat(2000));
    expect(text()).not.toContain(en.billing.page.planWriteStop);
  });

  it('the plans could not be read: "Try again", and no "Add payment"', async () => {
    stub['billing.status'].mockResolvedValue(priceless());
    stub['billing.plans'].mockRejectedValue(new Error('away'));
    await open();
    expect(button(en.billing.page.addPayment)).toBeUndefined();
    expect(button(en.billing.page.tryAgain)).toBeDefined();
  });

  it('without the choice of plans: whom to write to, and no button that pays', async () => {
    features = ['core'];
    stub['billing.status'].mockResolvedValue(priceless());
    await open();
    expect(button(en.billing.page.addPayment)).toBeUndefined();
    expect(slot('billing-no-price')?.textContent).toBe(en.billing.page.planWriteStop);
    expect(text()).not.toContain(en.billing.page.changeWrite);
    expect(accessProblems(host())).toEqual([]);
  });

  it('the mark comes while the form is open: the form goes, and the keyboard is at the heading', async () => {
    features = ['core'];
    stub['billing.status'].mockResolvedValue(unpaid());
    await open();
    await click(button(en.billing.page.addPayment));
    expect(document.activeElement).toBe(field());
    stub['billing.status'].mockResolvedValue(priceless());
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['billing-status'] });
    });
    await settle();
    expect(slot('billing-no-price')).not.toBeNull();
    expect(document.activeElement?.id).toBe('billing-title');
  });

  const day = (days: number) => new Date(Date.now() + days * DAY).toISOString();
  it.each([
    ['a trial that ended', { state: 'restricted', stage: 'restricted', trialEndsAt: day(-1) }],
    ['an offer without an end', { state: 'active', trialEndsAt: null, readOnlyAt: null }],
    ['over and still open', { state: 'active', portal: true, trialEndsAt: null, endsAt: day(5) }],
    ['a debt', { state: 'past_due', portal: true, trialEndsAt: null, pastDueSince: day(-3) }],
  ])('%s: a true sentence and a way on, with and without the choice of plans', async (_, over) => {
    stub['billing.status'].mockResolvedValue(priceless(over));
    stub['billing.plans'].mockResolvedValue(plansOf(null));
    features = ['core'];
    await open();
    expect(button(en.billing.page.addPayment)).toBeUndefined();
    expect(slot('billing-no-price')?.textContent).toMatch(/write to us/);
    page?.unmount();
    queryClient.clear();
    features = ['core', 'billing.self_service'];
    await open();
    expect(button(en.billing.page.addPayment)).toBeUndefined();
    expect(slot('billing-no-price')).toBeNull();
    expect(button(en.billing.page.continue)).toBeDefined();
  });

  it('a price that is only not known now: the page is as it was', async () => {
    features = ['core'];
    stub['billing.status'].mockResolvedValue(unpaid());
    await open();
    expect(button(en.billing.page.addPayment)).toBeDefined();
    expect(slot('billing-no-price')).toBeNull();
  });
});

describe('beside the button that pays, with the choice of plans', () => {
  beforeEach(() => {
    stub['billing.plans'].mockResolvedValue(plansOf(null));
  });

  it('several users: per seat, total, tax and seller, all before the button', async () => {
    stub['billing.status'].mockResolvedValue(unpaid({ toPay: toPay({ seller: 'Acme Sales AB' }) }));
    await open();
    const pay = button(en.billing.page.continue);
    expect(field().value).toBe('3');
    expect(beside()?.textContent).toContain(perSeat(1000));
    expect(beside()?.textContent).toContain(total(3, 3000));
    expect(beside()?.textContent).toContain(signup.taxAdded);
    expect(beside()?.textContent).toContain('Sold by Acme Sales AB.');
    expect(before(beside(), pay)).toBe(true);
    expect(described(pay)).toContain(total(3, 3000));
    expect(accessProblems(host())).toEqual([]);
  });

  it('one user, then another number: the total follows, and nonsense has none', async () => {
    const one = toPay({ seats: 1, total: 1000 });
    stub['billing.status'].mockResolvedValue(unpaid({ seats: { used: 1, limit: 5 }, toPay: one }));
    await open();
    expect(beside()?.textContent).toContain(total(1, 1000));
    await type('7');
    expect(beside()?.textContent).toContain(total(7, 7000));
    for (const wrong of ['', '0', '2.5']) {
      await type(wrong);
      expect(slot('billing-to-pay-total'), wrong).toBeNull();
      expect(beside()?.textContent).toContain(perSeat(1000));
    }
  });

  it("the plan's smallest number above the users: the field starts there and is sent", async () => {
    stub['billing.status'].mockResolvedValue(unpaid({ toPay: toPay({ seats: 5, total: 5000 }) }));
    await open();
    expect(field().value).toBe('5');
    expect(beside()?.textContent).toContain(total(5, 5000));
    await click(button(en.billing.page.continue));
    expect(calls('billing.checkout')).toEqual([{ planKey: 'standard', seats: 5 }]);
    expect(assign).toHaveBeenCalledWith(CHECKOUT);
  });

  it.each([
    ['exclusive', true],
    ['unspecified', true],
    ['inclusive', false],
  ])('tax %s', async (tax, said) => {
    stub['billing.status'].mockResolvedValue(unpaid({ toPay: toPay({ tax }) }));
    await open();
    expect(beside()?.textContent?.includes(signup.taxAdded as string)).toBe(said);
    expect(beside()?.textContent).not.toContain('Sold by');
  });

  it('a currency without decimals', async () => {
    const yen = toPay({ unitAmount: 1500, currency: 'jpy', total: 4500 });
    stub['billing.status'].mockResolvedValue(unpaid({ toPay: yen }));
    await open();
    expect(money(4500, 'JPY')).toBe('¥4,500');
    expect(beside()?.textContent).toContain(perSeat(1500, 'JPY'));
    expect(beside()?.textContent).toContain(total(3, 4500, 'JPY'));
  });

  it('another plan chosen: no total of the own plan stands beside the button', async () => {
    stub['billing.status'].mockResolvedValue(unpaid({ toPay: toPay({ seats: 5, total: 5000 }) }));
    stub['billing.plans'].mockResolvedValue(plansOf(null, HELD));
    await open();
    await choose('team');
    expect(beside()).toBeNull();
    expect(field().value).toBe('3');
    expect(text()).toContain(words.keptEnds);
  });

  it('no answer on the amount: the button as before, no amount, no empty line', async () => {
    stub['billing.status'].mockResolvedValue(unpaid());
    await open();
    expect(button(en.billing.page.continue)).toBeDefined();
    expect(beside()).toBeNull();
    expect(text()).not.toContain(signup.taxAdded);
    expect(text()).not.toContain('Total for');
    expect(field().value).toBe('3');
  });

  it('a subscription that is over and still open: beside paying, and nothing to end', async () => {
    const endsAt = new Date(Date.now() + 10 * DAY).toISOString();
    stub['billing.status'].mockResolvedValue({
      ...paid,
      subscribed: false,
      endsAt,
      toPay: toPay(),
    });
    await open();
    expect(before(beside(), button(en.billing.page.continue))).toBe(true);
    expect(button(en.billing.end.action)).toBeUndefined();
  });

  it('a payment that is awaited: no amount', async () => {
    stub['billing.status'].mockResolvedValue(unpaid({ toPay: toPay() }));
    await open(<BillingPage checkoutDone />);
    expect(slot('billing-processing')).not.toBeNull();
    expect(beside()).toBeNull();
  });

  it('a member who is not the billing user sees no amount', async () => {
    stub['billing.status'].mockResolvedValue(
      unpaid({ billingUser: false, payer: null, toPay: toPay() }),
    );
    await open();
    expect(beside()).toBeNull();
    expect(text()).not.toContain('€');
    expect(button(en.billing.page.continue)).toBeUndefined();
  });
});

describe('beside "Add payment", without the choice of plans', () => {
  beforeEach(() => {
    features = ['core'];
  });

  it('the amount beside the button, then in the form, where it follows the field', async () => {
    stub['billing.status'].mockResolvedValue(unpaid({ toPay: toPay({ seats: 5, total: 5000 }) }));
    await open();
    const add = button(en.billing.page.addPayment);
    expect(before(beside(), add)).toBe(true);
    expect(beside()?.textContent).toContain(total(5, 5000));
    expect(described(add)).toContain(total(5, 5000));
    expect(described(add)).toContain(en.billing.page.paysNow);
    await click(add);
    expect(field().value).toBe('5');
    const pay = button(en.billing.page.continue);
    expect(before(field(), beside())).toBe(true);
    expect(before(beside(), pay)).toBe(true);
    expect(described(pay)).toContain(total(5, 5000));
    await type('6');
    expect(beside()?.textContent).toContain(total(6, 6000));
    expect(accessProblems(host())).toEqual([]);
    await click(pay);
    expect(calls('billing.checkout')).toEqual([{ planKey: 'standard', seats: 6 }]);
  });

  it('no answer on the amount: the page as before', async () => {
    stub['billing.status'].mockResolvedValue(unpaid());
    await open();
    await click(button(en.billing.page.addPayment));
    expect(field().value).toBe('3');
    expect(beside()).toBeNull();
    expect(text()).not.toContain('€');
  });
});

// TOF3S08 (Q42.304): the price staff gave the company, from the mail on: one line under the plan.
describe('a price that is still to come', () => {
  const DAY_NAMED = '2027-03-09T00:00:00.000Z';
  const page8 = en.billing.page as Record<string, string>;
  const next = (over: object = {}) => ({
    unitAmount: 700,
    currency: 'eur',
    interval: 'month',
    tax: 'exclusive',
    from: DAY_NAMED,
    ...over,
  });
  const line = () => slot('billing-next-price')?.textContent;
  const said = (key: string, values: Record<string, string> = {}) =>
    Object.entries({ price: money(700), ...values }).reduce(
      (to, [name, value]) => to.replace(`{{${name}}}`, value),
      page8[key] as string,
    );
  /** The day of the mail, which names a day in UTC, whatever the reader's zone is. */
  const day = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(DAY_NAMED),
  );

  it('before the mail, once it is paid, and from a server without the field: no line', async () => {
    await open();
    expect(slot('billing-next-price')).toBeNull();
    expect(accessProblems(host())).toEqual([]);
  });

  it('a higher one: the first period from the day of the mail, and the tax', async () => {
    stub['billing.status'].mockResolvedValue({ ...paid, nextPrice: next() });
    await open();
    expect(line()).toBe(`${said('nextPriceDayMonth', { date: day })} ${page8.nextPriceTaxAdded}`);
    expect(day).toBe('Mar 9, 2027');
    // Under the plan and its users, before what is said of the subscription.
    expect(before(slot('seats'), slot('billing-next-price'))).toBe(true);
    expect(before(slot('billing-next-price'), slot('billing-state'))).toBe(true);
    expect(accessProblems(host())).toEqual([]);
  });

  it.each([
    ['from the next bill', { from: null }, 'nextPriceBillMonth'],
    ['a year, from a day', { interval: 'year' }, 'nextPriceDayYear'],
    ['a year, from the next bill', { interval: 'year', from: null }, 'nextPriceBillYear'],
  ])('%s', async (_, over, key) => {
    stub['billing.status'].mockResolvedValue({ ...paid, nextPrice: next(over) });
    await open();
    expect(line()).toBe(`${said(key, { date: day })} ${page8.nextPriceTaxAdded}`);
  });

  it('west of UTC it is the same day as in the mail', async () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    try {
      expect(new Date(DAY_NAMED).getDate()).toBe(8);
      stub['billing.status'].mockResolvedValue({ ...paid, nextPrice: next() });
      await open();
      expect(line()).toContain('Mar 9, 2027');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('says tax is included, and nothing of tax that is not known', async () => {
    stub['billing.status'].mockResolvedValue({ ...paid, nextPrice: next({ tax: 'inclusive' }) });
    await open();
    expect(line()).toBe(
      `${said('nextPriceDayMonth', { date: day })} ${page8.nextPriceTaxIncluded}`,
    );
    page?.unmount();
    queryClient.clear();
    stub['billing.status'].mockResolvedValue({ ...paid, nextPrice: next({ tax: 'unspecified' }) });
    await open();
    expect(line()).toBe(said('nextPriceDayMonth', { date: day }));
  });

  it('a member who is not the billing user sees no amount', async () => {
    // The server gives them none; one that did would not be shown.
    stub['billing.status'].mockResolvedValue({ ...paid, billingUser: false, nextPrice: next() });
    await open();
    expect(slot('billing-next-price')).toBeNull();
    expect(text()).not.toContain(money(700));
  });
});
