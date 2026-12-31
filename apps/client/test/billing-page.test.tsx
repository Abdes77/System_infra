// `/billing` (TUI08, QU08.9, QU08.10, QU08.15 to QU08.18): what a member, an admin and the billing
// user see in each state, the days left of a trial, "Add payment", every refusal, the states of
// the page and the keyboard. The API is stubbed; the catalog is the real English one.
import { onlineManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LockedLayout } from '../src/views/billing/billing';
import { BillingPage } from '../src/views/billing/billing-page';
import { CHECK_AFTER_MS } from '../src/views/billing/kept';
import { billingProblem } from '../src/views/billing/problems';
import { daysLeftOf, endsTodayOf } from '../src/views/billing/trial';
import { accessProblems, en, mount, settle } from './plan-page';

const stub = vi.hoisted(() => ({
  me: {} as {
    features: string[];
    grants: Record<string, boolean>;
    locked: boolean;
    user: { id: string };
  },
  status: vi.fn(),
  portal: vi.fn(),
  checkout: vi.fn(),
  client: null as null | import('@tanstack/react-query').QueryClient,
}));

vi.mock('../src/api', async () => {
  const { QueryClient, queryOptions } = await import('@tanstack/react-query');
  stub.client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    errorCode: (e: unknown) => (e as { code?: string } | null)?.code,
    queryClient: stub.client,
    meQuery: () => queryOptions({ queryKey: ['me'], queryFn: async () => stub.me }),
    signOut: async () => {},
    // Read when the device module loads (`src/page-data.ts` imports it).
    configQuery: () => queryOptions({ queryKey: ['config'], queryFn: async () => null }),
    brandingQuery: () => queryOptions({ queryKey: ['branding'], queryFn: async () => null }),
    onAppEvent: () => () => {},
    api: {
      billing: { status: stub.status, portal: stub.portal, checkout: stub.checkout },
    },
  };
});

const DAY = 24 * 60 * 60 * 1000;
/** `days` whole days from now, a second less, so the count is `days`. */
const inDays = (days: number) => new Date(Date.now() + days * DAY - 1000).toISOString();
const PORTAL = 'https://pay.example.test/portal/1';
const CHECKOUT = 'https://pay.example.test/checkout/1';

const paid = {
  plan: { key: 'standard', name: 'Standard plan' },
  seats: { used: 3, limit: 5 },
  pastDueSince: null as string | null,
  lockAt: null as string | null,
  locked: false,
  stage: 'ok',
  readOnlyAt: null as string | null,
  shutAt: null as string | null,
  state: 'active',
  trialEndsAt: null as string | null,
};
const STATES = {
  active: () => paid,
  cardless: () => ({
    ...paid,
    state: 'trialing',
    trialEndsAt: inDays(14),
    readOnlyAt: inDays(14),
    shutAt: inDays(44),
    lockAt: inDays(44),
  }),
  card: () => ({ ...paid, state: 'trialing', trialEndsAt: inDays(14) }),
  pastDue: () => ({
    ...paid,
    state: 'past_due',
    stage: 'past_due',
    pastDueSince: inDays(-2),
    readOnlyAt: inDays(12),
    lockAt: inDays(28),
  }),
  trialEnded: () => ({
    ...paid,
    state: 'restricted',
    stage: 'restricted',
    trialEndsAt: inDays(-2),
    readOnlyAt: inDays(-2),
    lockAt: inDays(28),
  }),
  unpaid: () => ({
    ...paid,
    state: 'restricted',
    stage: 'restricted',
    pastDueSince: inDays(-20),
    readOnlyAt: inDays(-6),
    lockAt: inDays(10),
  }),
  shut: () => ({
    ...paid,
    state: 'shut',
    stage: 'shut',
    locked: true,
    pastDueSince: inDays(-40),
    lockAt: inDays(-10),
  }),
};
type StateName = keyof typeof STATES;
const NAMES = Object.keys(STATES) as StateName[];

type Role = 'member' | 'admin' | 'payer';
const PAYER = { name: 'Pat Payer', email: 'pat@example.test' };

function as(role: Role, status: object, features = ['core'], locked = false) {
  stub.me = {
    features,
    grants: { manageMembers: role !== 'member' },
    locked,
    user: { id: 'u-a' },
  };
  stub.status.mockResolvedValue({
    ...status,
    billingUser: role === 'payer',
    ...(role === 'payer' ? {} : { payer: PAYER }),
  });
}

const refusal = (code: string, data?: unknown) =>
  Object.assign(new Error(code), { code, ...(data ? { data } : {}) });
const invalid = (code: string) => refusal('VALIDATION', { issues: [{ path: 'seats', code }] });

let page: Awaited<ReturnType<typeof mount>> | undefined;
let assign: ReturnType<typeof vi.fn>;

beforeEach(() => {
  window.sessionStorage.clear();
  stub.status.mockReset();
  stub.portal.mockReset().mockResolvedValue({ url: PORTAL });
  stub.checkout.mockReset().mockResolvedValue({ url: CHECKOUT });
  stub.client?.clear();
  assign = vi.fn();
  vi.spyOn(window.location, 'assign').mockImplementation(assign as never);
  as('payer', paid);
});
afterEach(() => {
  onlineManager.setOnline(true);
  page?.unmount();
  page = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function open(node = <BillingPage />) {
  page?.unmount();
  stub.client?.clear();
  page = await mount(node, stub.client ?? undefined);
  return page;
}

const host = () => page?.host as HTMLElement;
const text = () => page?.text() ?? '';
const button = (name: string) =>
  [...host().querySelectorAll('button')].find((b) => b.textContent === name);
const seatsField = () => host().querySelector<HTMLInputElement>('#billing-seats');
const alerts = () => [...host().querySelectorAll('[role="alert"]')].map((a) => a.textContent);
const slot = (name: string) => host().querySelector(`[data-slot="${name}"]`)?.textContent;
const click = async (el: HTMLElement | undefined) => {
  expect(el).toBeDefined();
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
};
const submit = async () => {
  await act(async () => seatsField()?.form?.requestSubmit());
  await settle();
};

const ADD = en.billing.page.addPayment as string;
const PORTAL_BUTTON = en.billing.page.portal as string;
/** Beside "Add payment" it says what else it is for. */
const PORTAL_BESIDE = en.billing.page.portalDetails as string;
const PAY_HERE = 'On the payment page you change how you pay.';
const portalButton = () => button(PORTAL_BUTTON) ?? button(PORTAL_BESIDE);

describe('who sees what in each state', () => {
  it.each(NAMES)('%s: a member reads the plan, seats and state, and pays nothing', async (name) => {
    as('member', STATES[name]());
    await open();
    expect(text()).toContain('Plan: Standard plan');
    expect(slot('seats')).toBe('Seats used: 3 of 5');
    expect(slot('billing-state')).not.toBe('');
    expect(host().querySelectorAll('button')).toHaveLength(0);
    expect(slot('trial')).toBeUndefined();
    const asked = ['pastDue', 'trialEnded', 'unpaid', 'shut'].includes(name);
    expect(slot('billing-payer')?.includes('pat@example.test') ?? false).toBe(asked);
  });

  it.each(NAMES)('%s: an admin also sees the trial, and pays nothing', async (name) => {
    as('admin', STATES[name]());
    await open();
    expect(button(ADD)).toBeUndefined();
    expect(portalButton()).toBeUndefined();
    expect(slot('trial') !== undefined).toBe(['cardless', 'card', 'trialEnded'].includes(name));
  });

  it.each(NAMES)('%s: the billing user gets the payment page', async (name) => {
    as('payer', STATES[name]());
    await open();
    expect(portalButton()?.disabled).toBe(false);
    const both = name === 'cardless' || name === 'trialEnded';
    expect(button(ADD) !== undefined).toBe(both);
    expect(portalButton()?.textContent).toBe(both ? PORTAL_BESIDE : PORTAL_BUTTON);
    expect(text()).toContain(both ? en.billing.page.payHereToo : PAY_HERE);
    expect(text()).toContain('To change the plan or to stop, write to us.');
    expect(accessProblems(host())).toEqual([]);
  });

  it.each<[StateName, string]>([
    ['active', 'No payment is overdue for this workspace.'],
    ['cardless', 'Your workspace is in a free trial.'],
    ['card', 'Your workspace is in a free trial.'],
    ['pastDue', 'A payment has been overdue since'],
    ['trialEnded', 'The trial has ended. You can still read everything'],
    ['unpaid', 'A payment has been overdue since'],
    ['shut', 'This workspace is locked'],
  ])('%s: says the state', async (name, said) => {
    as('member', STATES[name]());
    await open();
    expect(slot('billing-state')).toContain(said);
  });

  it.each<[StateName, string]>([
    ['trialEnded', 'to add a payment.'],
    ['pastDue', 'to update the payment details.'],
  ])('%s: a member is told what to ask for', async (name, asked) => {
    as('member', STATES[name]());
    await open();
    expect(slot('billing-payer')).toBe(`Ask Pat Payer (pat@example.test) ${asked}`);
  });

  it('a trial with a card: says when the card is charged and offers no "Add payment"', async () => {
    as('payer', STATES.card());
    await open();
    expect(slot('trial')).toContain('Your card is charged on ');
    expect(slot('trial')).toContain('14 days left');
    expect(button(ADD)).toBeUndefined();
    expect(text()).not.toContain('Paying now starts your plan today');
  });

  it('no sentence promises a stop or a change of seats on the payment page', async () => {
    as('payer', paid, ['core', 'billing.self_service']);
    await open();
    expect(text()).toContain(PAY_HERE);
    expect(text()).toContain('To stop, write to us.');
    expect(text()).not.toContain('To change the plan');
    const said = Object.values(en.billing.page as Record<string, string>).filter((s) =>
      /payment page/i.test(s),
    );
    for (const sentence of said) expect(sentence).not.toMatch(/seat|stop|cancel|plan/i);
  });

  it('an older server, without state and trial end, shows the page without the trial', async () => {
    const { state: _s, trialEndsAt: _t, stage: _g, readOnlyAt: _r, shutAt: _u, ...old } = paid;
    as('payer', old);
    await open();
    expect(slot('billing-state')).toBe('Your subscription is paid up.');
    expect(slot('trial')).toBeUndefined();
    expect(button(ADD)).toBeUndefined();
    expect(portalButton()).toBeDefined();
  });
});

describe('what the page says of an overdue payment and beside the banner', () => {
  const day = (iso: string) =>
    new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(iso));

  it('names the day the workspace becomes read-only and the day it locks', async () => {
    const status = STATES.pastDue();
    as('payer', status);
    await open();
    expect(slot('billing-state')).toBe(
      `A payment has been overdue since ${day(status.pastDueSince)}. The workspace becomes read-only on ${day(status.readOnlyAt)} and locks on ${day(status.lockAt)}.`,
    );
  });

  it('says that it is read-only since then once that day is over', async () => {
    const status = STATES.unpaid();
    as('payer', status);
    await open();
    expect(slot('billing-state')).toContain(
      `The workspace has been read-only since ${day(status.readOnlyAt)} and locks on ${day(status.lockAt)}.`,
    );
  });

  it('an older server that names no such day: only the day it locks', async () => {
    const { readOnlyAt: _r, ...status } = STATES.pastDue();
    as('payer', status);
    await open();
    expect(slot('billing-state')).toContain(`The workspace locks on ${day(status.lockAt)}.`);
    expect(slot('billing-state')).not.toContain('read-only');
  });

  it('under the read-only banner nothing of it is said again', async () => {
    as('member', STATES.trialEnded());
    stub.me = { ...stub.me, stage: 'restricted' } as typeof stub.me;
    await open();
    expect(slot('billing-state')).toBe('Changes can be saved again once payment is added.');
    // Whom to ask is in the banner.
    expect(slot('billing-payer')).toBeUndefined();
  });
});

/** The filled buttons: the main action of the page. */
const filled = () =>
  [...host().querySelectorAll('button[data-variant="default"]')].map((b) => b.textContent);

describe('one main action, and the payment page only with something to manage', () => {
  it.each<StateName>(['cardless', 'trialEnded'])(
    '%s without a payment customer: "Add payment" and no payment page',
    async (name) => {
      as('payer', { ...STATES[name](), portal: false });
      await open();
      expect(portalButton()).toBeUndefined();
      expect(text()).not.toContain(en.billing.page.payHere);
      expect(filled()).toEqual([ADD]);
    },
  );

  it('a workspace that never paid: "Add payment" without trying the payment page', async () => {
    as('payer', { ...paid, portal: false });
    await open();
    expect(portalButton()).toBeUndefined();
    expect(filled()).toEqual([ADD]);
    // Beside "Add payment" the page does not say that everything is paid.
    expect(slot('billing-state')).toBe(en.billing.page.stateNoPayment);
  });

  it('without a customer, a trial is still said as a trial', async () => {
    as('payer', { ...STATES.cardless(), portal: false });
    await open();
    expect(slot('billing-state')).toBe(en.billing.page.stateTrial);
  });

  it('without a customer, has_subscription still leads to the payment page', async () => {
    stub.checkout.mockRejectedValue(invalid('has_subscription'));
    as('payer', { ...STATES.cardless(), portal: false });
    await open();
    await click(button(ADD));
    await submit();
    expect(filled()).toEqual([PORTAL_BUTTON]);
    expect(document.activeElement).toBe(portalButton());
  });

  it('a trial with a customer: the payment page stays, not filled', async () => {
    as('payer', { ...STATES.trialEnded(), portal: true });
    await open();
    expect(portalButton()?.dataset.variant).toBe('outline');
    expect(filled()).toEqual([ADD]);
  });
});

describe('a subscription that ended, without self service', () => {
  const ended = { portal: true, subscribed: false };

  it.each<StateName>(['active', 'pastDue', 'unpaid', 'shut'])(
    '%s: "Add payment" beside the payment page, and one of them the main action',
    async (name) => {
      as('payer', { ...STATES[name](), ...ended });
      await open();
      // With an invoice still open, paying it comes first (TUI26S05); "Add payment" stays.
      const debt = name !== 'active';
      expect(filled()).toEqual([debt ? PORTAL_BUTTON : ADD]);
      expect(portalButton()?.dataset.variant).toBe(debt ? 'default' : 'outline');
      expect(button(ADD)?.dataset.variant).toBe(debt ? 'outline' : 'default');
      expect(slot('billing-state')).not.toBe(en.billing.page.stateOk);
      // It may be over, or `unpaid` or `paused` and still at Stripe: only that none is active is said.
      if (name === 'active') {
        expect(slot('billing-state')).toBe(en.billing.page.stateNoSubscription);
      }
      await click(button(ADD));
      await submit();
      expect(assign.mock.calls).toEqual([[CHECKOUT]]);
    },
  );

  it.each<StateName>(['active', 'card', 'pastDue', 'unpaid', 'shut'])(
    '%s with a subscription that goes on: only the payment page',
    async (name) => {
      as('payer', { ...STATES[name](), portal: true, subscribed: true });
      await open();
      expect(filled()).toEqual([PORTAL_BUTTON]);
      expect(button(ADD)).toBeUndefined();
    },
  );

  it('paid again: "received" once the server has the subscription', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    as('payer', { ...paid, ...ended });
    await open(<BillingPage checkoutDone />);
    expect(text()).toContain(en.billing.problems.paymentProcessing);
    expect(button(ADD)).toBeUndefined();
    as('payer', { ...paid, portal: true, subscribed: true });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    await settle();
    expect(text()).toContain(en.billing.page.received);
    expect(slot('billing-state')).toBe(en.billing.page.stateOk);
  });
});

describe('a subscription that is over or set to end (review E3)', () => {
  const day = (iso: string) =>
    new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(iso));
  const contact =
    'For questions, ask Pat Payer (pat@example.test), who manages billing for this workspace.';

  it('ended: a member reads that there is none, and whom to ask', async () => {
    as('member', { ...paid, subscribed: false });
    await open();
    expect(slot('billing-state')).toBe('This workspace has no active subscription.');
    expect(slot('billing-payer')).toBe(contact);
    expect(host().querySelectorAll('button')).toHaveLength(0);
  });

  it('ended, and nobody is known who pays: no empty sentence', async () => {
    as('member', { ...paid, subscribed: false });
    stub.status.mockResolvedValue({
      ...paid,
      subscribed: false,
      billingUser: false,
      payer: null,
    });
    await open();
    expect(slot('billing-state')).toBe('This workspace has no active subscription.');
    expect(slot('billing-payer')).toBeUndefined();
  });

  it.each<Role>(['payer', 'admin', 'member'])(
    '%s: a subscription cancelled to the end of the period',
    async (role) => {
      const endsAt = inDays(12);
      as(role, {
        ...paid,
        endsAt,
        ...(role === 'payer' ? { portal: true, subscribed: true } : {}),
      });
      await open();
      expect(slot('billing-state')).toBe(
        `The subscription is cancelled. It ends on ${day(endsAt)}, and no further period is charged. Extra use up to that day, if there is any, comes on a last invoice.`,
      );
      expect(slot('billing-payer')).toBe(role === 'payer' ? undefined : contact);
      if (role === 'payer') expect(filled()).toEqual([PORTAL_BUTTON]);
      expect(accessProblems(host())).toEqual([]);
    },
  );

  it.each<Role>(['payer', 'admin', 'member'])(
    '%s: a trial with a card, cancelled before the first charge',
    async (role) => {
      const status = STATES.card();
      as(role, { ...status, endsAt: status.trialEndsAt });
      await open();
      expect(slot('billing-state')).toBe(
        `The free trial is cancelled. It ends on ${day(status.trialEndsAt)}, and nothing is charged.`,
      );
      expect(slot('billing-payer')).toBe(role === 'payer' ? undefined : contact);
      // Who sees the days left still does; the sentence about the card is gone.
      expect(slot('trial')).toBe(
        role === 'member'
          ? undefined
          : `14 days left in the trial. Last day: ${day(status.trialEndsAt)}.`,
      );
    },
  );

  it.each<StateName>(['pastDue', 'unpaid', 'shut'])(
    '%s and cancelled: the overdue payment is what the page says',
    async (name) => {
      const status = STATES[name]();
      as('member', status);
      await open();
      const before = [slot('billing-state'), slot('billing-payer')];
      as('member', { ...status, endsAt: inDays(12) });
      await open();
      expect([slot('billing-state'), slot('billing-payer')]).toEqual(before);
    },
  );

  it.each<[string, object, string]>([
    ['a paying workspace, and an answer without the fields', paid, 'stateNothingDue'],
    [
      'a free workspace, or one billed outside Stripe',
      { ...paid, seats: { used: 3, limit: null } },
      'stateNothingDue',
    ],
    ['a running trial without a card', STATES.cardless(), 'stateTrial'],
    ['a running trial with a card', STATES.card(), 'stateTrial'],
    [
      'a card-less trial that ended',
      { ...STATES.trialEnded(), subscribed: false },
      'stateTrialEnded',
    ],
  ])('%s: a member reads only what is true of it', async (_name, status, key) => {
    as('member', status);
    await open();
    expect(slot('billing-state')).toBe(en.billing.page[key]);
    expect(text()).not.toContain('For questions, ask');
  });
});

describe('the days left of a trial', () => {
  it('counts whole days, rounded up and never below 0', () => {
    const now = new Date('2026-01-10T12:00:00Z');
    expect(daysLeftOf('2026-01-24T12:00:00Z', now)).toBe(14);
    expect(daysLeftOf('2026-01-10T12:00:01Z', now)).toBe(1);
    expect(daysLeftOf('2026-01-10T12:00:00Z', now)).toBe(0);
    expect(daysLeftOf('2026-01-01T00:00:00Z', now)).toBe(0);
  });

  it.each([
    [14, '14 days left in the trial. Last day: '],
    [1, '1 day left in the trial. Last day: '],
    [0, 'The trial ends today.'],
    [-3, 'The trial ends today.'],
  ])('says %i days', async (days, said) => {
    as('admin', { ...STATES.cardless(), trialEndsAt: inDays(days) });
    await open();
    expect(slot('trial')).toContain(said);
  });

  it('the last day begins and ends at midnight of the user, not of UTC', () => {
    const zone = process.env.TZ;
    // 21:00 on 9 January in New York, 11:00 on 10 January in Tokyo.
    const end = '2026-01-10T02:00:00Z';
    try {
      for (const [tz, at, today] of [
        ['UTC', '2026-01-09T23:59:59Z', false],
        ['UTC', '2026-01-10T00:00:00Z', true],
        ['America/New_York', '2026-01-09T04:59:59Z', false],
        ['America/New_York', '2026-01-09T05:00:00Z', true],
        ['Asia/Tokyo', '2026-01-09T14:59:59Z', false],
        ['Asia/Tokyo', '2026-01-09T15:00:00Z', true],
      ] as const) {
        process.env.TZ = tz;
        expect(endsTodayOf(end, new Date(at)), `${tz} ${at}`).toBe(today);
      }
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });

  it('says "ends today" on the last day while the trial still runs', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 0, 10, 9) });
    try {
      as('admin', { ...STATES.cardless(), trialEndsAt: new Date(2026, 0, 10, 18).toISOString() });
      await open();
      expect(slot('trial')).toBe('The trial ends today.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says "1 day left" the evening before, with less than a day to go', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 0, 9, 23) });
    try {
      as('admin', { ...STATES.cardless(), trialEndsAt: new Date(2026, 0, 10, 18).toISOString() });
      await open();
      expect(slot('trial')).toContain('1 day left in the trial. Last day: Jan 10, 2026');
    } finally {
      vi.useRealTimers();
    }
  });

  it('after the end: says when it ended', async () => {
    as('admin', STATES.trialEnded());
    await open();
    expect(slot('trial')).toContain('The trial ended on ');
  });
});

describe('"Add payment"', () => {
  it('asks for the seats in use and goes to the address the server answers with', async () => {
    as('payer', STATES.cardless());
    await open();
    expect(text()).toContain('Paying now starts your plan today; the remaining trial days end.');
    await click(button(ADD));
    expect(seatsField()?.value).toBe('3');
    await type('4');
    await submit();
    expect(stub.checkout.mock.calls).toEqual([[{ planKey: 'standard', seats: 4 }]]);
    expect(assign.mock.calls).toEqual([[CHECKOUT]]);
    expect(button('Continue to payment')?.disabled).toBe(true);
  });

  it('after an ended trial says nothing about remaining days', async () => {
    as('payer', STATES.trialEnded());
    await open();
    expect(button(ADD)).toBeDefined();
    expect(text()).not.toContain('Paying now starts your plan today');
  });

  it('can be sent again when the browser shows the page again from its cache', async () => {
    as('payer', STATES.cardless());
    await open();
    await click(button(ADD));
    await submit();
    await act(async () => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    });
    await settle();
    expect(button('Continue to payment')?.disabled).toBe(false);
    await submit();
    expect(stub.checkout).toHaveBeenCalledTimes(2);
  });

  it('shown again from the cache after the payment: reads the state, the button is gone', async () => {
    as('payer', STATES.cardless());
    await open();
    await click(button(ADD));
    await submit();
    as('payer', paid);
    await act(async () => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    });
    await settle();
    expect(slot('billing-state')).toBe('Your subscription is paid up.');
    expect(seatsField()).toBeNull();
    expect(button(ADD)).toBeUndefined();
  });

  it('two clicks in the same moment ask for one payment page', async () => {
    as('payer', STATES.cardless());
    await open();
    await click(button(ADD));
    await act(async () => {
      button('Continue to payment')?.click();
      button('Continue to payment')?.click();
    });
    await settle();
    expect(stub.checkout).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledTimes(1);
  });

  it('while the payment page is on its way, Cancel cannot open the way to a second one', async () => {
    let answer: (value: { url: string }) => void = () => {};
    stub.checkout.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    as('payer', STATES.cardless());
    await open();
    await click(button(ADD));
    await submit();
    expect(button('Cancel')?.disabled).toBe(true);
    await act(async () => answer({ url: CHECKOUT }));
    await settle();
    expect(assign.mock.calls).toEqual([[CHECKOUT]]);
    expect(button('Cancel')?.disabled).toBe(true);
  });

  it('an answer after the user went to another page of the app takes them nowhere', async () => {
    let answer: (value: { url: string }) => void = () => {};
    stub.checkout.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    as('payer', STATES.cardless());
    await open();
    await click(button(ADD));
    await submit();
    page?.unmount();
    page = undefined;
    await act(async () => answer({ url: CHECKOUT }));
    await settle();
    expect(assign).not.toHaveBeenCalled();
  });

  it.each(['', '0', '1.5', '100001'])('refuses "%s" seats without a call', async (value) => {
    as('payer', STATES.cardless());
    await open();
    await click(button(ADD));
    await type(value);
    await submit();
    expect(stub.checkout).not.toHaveBeenCalled();
    expect(seatsField()?.getAttribute('aria-invalid')).toBe('true');
    expect(accessProblems(host())).toEqual([]);
  });

  it.each([
    [invalid('seats_out_of_range'), en.billing.problems.seatsOutOfRange, true],
    [refusal('SEAT_LIMIT', { used: 7, limit: 4 }), 'Seats in use: 7.', true],
    [invalid('plan_not_available'), 'This plan cannot be chosen. Write to us.', false],
    [invalid('no_price'), en.billing.problems.noPrice, false],
    [refusal('SERVICE_UNAVAILABLE'), en.billing.problems.unavailable, false],
    [refusal('INTERNAL_SERVER_ERROR'), en.billing.problems.other, false],
  ])('says the refusal %o in the seats field', async (error, said, aboutSeats) => {
    stub.checkout.mockRejectedValue(error);
    as('payer', STATES.cardless());
    await open();
    await click(button(ADD));
    await submit();
    expect(alerts().join()).toContain(said);
    expect(seatsField()?.getAttribute('aria-invalid')).toBe(aboutSeats ? 'true' : null);
    expect(seatsField()?.getAttribute('aria-describedby')).toBe('billing-seats-problem');
    expect(document.activeElement).toBe(seatsField());
    expect(assign).not.toHaveBeenCalled();
    expect(accessProblems(host())).toEqual([]);
  });

  it('has_subscription: says the details are there and leads to the payment page', async () => {
    stub.checkout.mockRejectedValue(invalid('has_subscription'));
    as('payer', STATES.cardless());
    await open();
    await click(button(ADD));
    await submit();
    expect(alerts().join()).toContain('Payment details are already there.');
    expect(button(ADD)).toBeUndefined();
    expect(seatsField()).toBeNull();
    expect(document.activeElement).toBe(portalButton());
    await click(portalButton());
    expect(assign.mock.calls).toEqual([[PORTAL]]);
  });

  it('?checkout=done once the status shows the payment: says it is in, no button', async () => {
    as('payer', paid);
    await open(<BillingPage checkoutDone />);
    expect(text()).toContain('Payment received.');
    expect(button(ADD)).toBeUndefined();
  });

  it('?checkout=done before the status turns: being processed, and no button', async () => {
    as('payer', STATES.cardless());
    await open(<BillingPage checkoutDone />);
    expect(text()).toContain(en.billing.problems.paymentProcessing);
    expect(text()).not.toContain('Payment received.');
    expect(button(ADD)).toBeUndefined();
  });

  it('?checkout=done before the payment arrived: no payment page yet, and no second payment', async () => {
    stub.portal.mockRejectedValue(refusal('NOT_FOUND'));
    await open(<BillingPage checkoutDone />);
    await click(portalButton());
    expect(alerts()).toContain(en.billing.page.portalFailed);
    expect(text()).not.toContain(en.billing.page.noPortal);
    expect(button(ADD)).toBeUndefined();
    expect(document.activeElement).toBe(portalButton());
  });

  it('has_subscription after a missing portal: the payment page is back and says a failure', async () => {
    stub.portal.mockRejectedValue(refusal('NOT_FOUND'));
    stub.checkout.mockRejectedValue(invalid('has_subscription'));
    await open();
    await click(portalButton());
    await click(button(ADD));
    await submit();
    expect(alerts()).toContain(en.billing.problems.hasSubscription);
    expect(alerts()).not.toContain(en.billing.page.portalFailed);
    expect(document.activeElement).toBe(portalButton());
    await click(portalButton());
    expect(alerts()).toContain(en.billing.page.portalFailed);
    expect(button(ADD)).toBeUndefined();
  });

  it('a portal that answers NOT_FOUND: "Add payment" appears and works', async () => {
    stub.portal.mockRejectedValue(refusal('NOT_FOUND'));
    await open();
    expect(button(ADD)).toBeUndefined();
    await click(portalButton());
    expect(portalButton()).toBeUndefined();
    expect(text()).not.toContain(PAY_HERE);
    expect(document.activeElement).toBe(button(ADD));
    await click(button(ADD));
    await submit();
    expect(stub.checkout.mock.calls).toEqual([[{ planKey: 'standard', seats: 3 }]]);
    expect(assign.mock.calls).toEqual([[CHECKOUT]]);
  });

  it.each(['javascript:alert(1)', 'data:text/html,x', 'http://pay.example/p', ''])(
    'a payment page the browser may not go to (%s) is one that cannot be opened',
    async (bad) => {
      stub.portal.mockResolvedValueOnce({ url: bad });
      await open();
      await click(portalButton());
      expect(assign).not.toHaveBeenCalled();
      expect(alerts()).toContain(en.billing.page.portalFailed);
      expect(document.activeElement).toBe(portalButton());
      await click(portalButton());
      expect(assign.mock.calls).toEqual([[PORTAL]]);
      // The same for a checkout.
      assign.mockClear();
      as('payer', STATES.cardless());
      stub.checkout.mockResolvedValueOnce({ url: bad });
      await open();
      await click(button(ADD));
      await submit();
      expect(assign).not.toHaveBeenCalled();
      expect(alerts()).toContain(en.billing.problems.other);
      await submit();
      expect(assign.mock.calls).toEqual([[CHECKOUT]]);
    },
  );

  it('a payment page that cannot be opened is said, and the button keeps the focus', async () => {
    stub.portal.mockRejectedValue(refusal('INTERNAL_SERVER_ERROR'));
    await open();
    await click(portalButton());
    expect(alerts()).toContain(en.billing.page.portalFailed);
    expect(document.activeElement).toBe(portalButton());
    expect(button(ADD)).toBeUndefined();
  });
});

describe('a payment that is being processed', () => {
  const CHECK = en.billing.page.checkAgain as string;
  const PROCESSING = en.billing.problems.paymentProcessing as string;
  const statuses = () => [...host().querySelectorAll('[role="status"]')].map((s) => s.textContent);
  const askStatus = async () => {
    await act(async () => {
      await stub.client?.refetchQueries({ queryKey: ['billing-status'] });
    });
    await settle();
  };
  const refusedAsProcessing = async () => {
    stub.checkout.mockRejectedValueOnce(invalid('payment_processing'));
    as('payer', STATES.cardless());
    await open();
    await click(button(ADD));
    await submit();
  };

  it('says so with no pay button, and follows when the status turns', async () => {
    await refusedAsProcessing();
    // Read again at once, not only by the poll: the payment may be in effect already.
    expect(stub.status.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(statuses()).toContain(PROCESSING);
    expect(button(ADD)).toBeUndefined();
    expect(portalButton()).toBeUndefined();
    expect(button('Continue to payment')).toBeUndefined();
    expect(seatsField()).toBeNull();
    expect(document.activeElement).toBe(button(CHECK));
    expect(accessProblems(host())).toEqual([]);
    // Asked again with nothing new: it stays.
    await askStatus();
    expect(statuses()).toContain(PROCESSING);
    as('payer', paid);
    await askStatus();
    expect(statuses()).not.toContain(PROCESSING);
    expect(button(CHECK)).toBeUndefined();
    expect(slot('billing-state')).toBe('Your subscription is paid up.');
    expect(button(ADD)).toBeUndefined();
    expect(portalButton()).toBeDefined();
    expect(document.activeElement).toBe(host().querySelector('h1'));
  });

  it('still processing after the wait, and the next check attaches it', async () => {
    await refusedAsProcessing();
    stub.checkout.mockRejectedValueOnce(invalid('payment_processing'));
    await click(button(CHECK));
    expect(statuses()).toContain(en.billing.page.stillProcessing);
    expect(document.activeElement).toBe(button(CHECK));
    expect(button(ADD)).toBeUndefined();
    stub.checkout.mockRejectedValueOnce(invalid('has_subscription'));
    await click(button(CHECK));
    expect(alerts()).toContain(en.billing.problems.hasSubscription);
    expect(button(CHECK)).toBeUndefined();
    expect(button(ADD)).toBeUndefined();
    expect(document.activeElement).toBe(portalButton());
    expect(assign).not.toHaveBeenCalled();
  });

  it('a check that fails keeps the wait: still no pay button', async () => {
    await refusedAsProcessing();
    stub.checkout.mockRejectedValueOnce(refusal('SERVICE_UNAVAILABLE'));
    await click(button(CHECK));
    expect(alerts()).toContain(en.billing.problems.unavailable);
    expect(statuses()).toContain(PROCESSING);
    expect(button(ADD)).toBeUndefined();
  });

  it('a check answered with an address goes nowhere by itself and offers to pay again', async () => {
    await refusedAsProcessing();
    await click(button(CHECK));
    expect(assign).not.toHaveBeenCalled();
    expect(statuses()).toContain(en.billing.page.notProcessed);
    expect(button(CHECK)).toBeUndefined();
    expect(document.activeElement).toBe(button(ADD));
    await click(button(ADD));
    expect(statuses()).not.toContain(en.billing.page.notProcessed);
    await submit();
    expect(assign.mock.calls).toEqual([[CHECKOUT]]);
    // The same terms each time, so the server has one session to give.
    const terms = { planKey: 'standard', seats: 3 };
    expect(stub.checkout.mock.calls).toEqual([[terms], [terms], [terms]]);
  });

  it('a double click on "Check again" asks once', async () => {
    await refusedAsProcessing();
    let answer: (value: { url: string }) => void = () => {};
    stub.checkout.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await act(async () => {
      button(CHECK)?.click();
      button(CHECK)?.click();
    });
    await settle();
    expect(stub.checkout).toHaveBeenCalledTimes(2);
    expect(button(CHECK)?.disabled).toBe(true);
    await act(async () => answer({ url: CHECKOUT }));
    await settle();
    expect(assign).not.toHaveBeenCalled();
  });
});

describe('back from the payment page', () => {
  const CHECK = en.billing.page.checkAgain as string;
  const PROCESSING = en.billing.problems.paymentProcessing as string;
  const KEY = 'billing.checkout';
  const pass = async (ms: number) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
    await settle();
  };
  /** Pays with four seats, leaves, and comes back with `?checkout=done`. */
  const comeBack = async (status: object = STATES.cardless()) => {
    as('payer', status);
    stub.portal.mockRejectedValue(refusal('NOT_FOUND'));
    await open();
    if (!button(ADD)) await click(portalButton());
    await click(button(ADD));
    await type('4');
    await submit();
    stub.checkout.mockClear();
    assign.mockClear();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await open(<BillingPage checkoutDone />);
  };

  it('keeps the terms before leaving, and no address', async () => {
    as('payer', STATES.cardless());
    await open();
    await click(button(ADD));
    await type('4');
    await submit();
    const kept = window.sessionStorage.getItem(KEY) as string;
    expect(JSON.parse(kept)).toMatchObject({ planKey: 'standard', seats: 4 });
    expect(kept).not.toContain('http');
  });

  it('only waits at first, then offers "Check again" with the same terms', async () => {
    await comeBack();
    expect(text()).toContain(PROCESSING);
    expect(text()).not.toMatch(/fail|received/i);
    await pass(CHECK_AFTER_MS - 10_000);
    expect(host().querySelectorAll('button')).toHaveLength(0);
    await pass(10_000);
    expect(button(CHECK)).toBeDefined();
    expect(button(ADD)).toBeUndefined();
    expect(portalButton()).toBeUndefined();
    expect(accessProblems(host())).toEqual([]);
    stub.checkout.mockRejectedValueOnce(invalid('payment_processing'));
    await click(button(CHECK));
    expect(stub.checkout.mock.calls).toEqual([[{ planKey: 'standard', seats: 4 }]]);
    expect(text()).toContain(en.billing.page.stillProcessing);
    expect(button(CHECK)).toBeDefined();
  });

  it('check says the subscription is there: the payment page, and nothing kept', async () => {
    await comeBack();
    await pass(CHECK_AFTER_MS);
    stub.checkout.mockRejectedValueOnce(invalid('has_subscription'));
    const read = stub.status.mock.calls.length;
    await click(button(CHECK));
    // The state is read at once, not only by the poll.
    expect(stub.status.mock.calls.length).toBeGreaterThan(read);
    expect(alerts()).toContain(en.billing.problems.hasSubscription);
    expect(portalButton()).toBeDefined();
    expect(button(CHECK)).toBeUndefined();
    expect(button(ADD)).toBeUndefined();
    expect(text()).not.toContain('Payment received.');
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });

  it('check answers an address: goes nowhere by itself and offers to add payment', async () => {
    await comeBack();
    await pass(CHECK_AFTER_MS);
    await click(button(CHECK));
    expect(assign).not.toHaveBeenCalled();
    expect(text()).toContain(en.billing.page.notProcessed);
    expect(button(ADD)).toBeDefined();
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });

  it('check asks for as many seats as are in use when members joined meanwhile', async () => {
    await comeBack();
    const more = { ...STATES.cardless(), seats: { used: 6, limit: 5 } };
    as('payer', more);
    await pass(CHECK_AFTER_MS);
    await click(button(CHECK));
    expect(stub.checkout.mock.calls).toEqual([[{ planKey: 'standard', seats: 6 }]]);
  });

  it('a workspace whose status does not change by itself gets "Check again" too', async () => {
    await comeBack(paid);
    expect(text()).toContain(PROCESSING);
    await pass(CHECK_AFTER_MS);
    expect(button(CHECK)).toBeDefined();
    // Nothing is being processed after all: there is a way to pay.
    await click(button(CHECK));
    expect(text()).toContain(en.billing.page.notProcessed);
    expect(button(ADD)).toBeDefined();
  });

  it('the status turns while it waits: received, no "Check again", nothing kept', async () => {
    await comeBack();
    await pass(CHECK_AFTER_MS);
    button(CHECK)?.focus();
    as('payer', paid);
    await pass(5_000);
    expect(text()).toContain('Payment received.');
    expect(text()).not.toContain(PROCESSING);
    expect(button(CHECK)).toBeUndefined();
    expect(document.activeElement).toBe(host().querySelector('h1'));
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });

  it('terms not known: waits, then shows the form as on /billing and guesses nothing', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    as('payer', STATES.cardless());
    await open(<BillingPage checkoutDone />);
    expect(button(ADD)).toBeUndefined();
    await pass(CHECK_AFTER_MS);
    expect(button(CHECK)).toBeUndefined();
    expect(text()).toContain(en.billing.page.unheard);
    expect(text()).not.toContain(PROCESSING);
    expect(button(ADD)).toBeDefined();
    expect(stub.checkout).not.toHaveBeenCalled();
  });

  it('a workspace that never paid: says "received" only once there is a payment customer', async () => {
    const never = { ...paid, portal: false };
    await comeBack(never);
    expect(text()).toContain(PROCESSING);
    // The plan and the seat limit may stay as they were.
    as('payer', { ...never, portal: true });
    await pass(5_000);
    expect(text()).toContain(en.billing.page.received);
    expect(text()).not.toContain(PROCESSING);
    expect(button(ADD)).toBeUndefined();
    expect(portalButton()).toBeDefined();
  });

  it('a workspace that never paid, terms not known: no "received", and a way to pay after the wait', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    as('payer', { ...paid, portal: false });
    await open(<BillingPage checkoutDone />);
    expect(text()).toContain(PROCESSING);
    expect(text()).not.toContain(en.billing.page.received);
    expect(button(ADD)).toBeUndefined();
    await pass(CHECK_AFTER_MS);
    expect(text()).toContain(en.billing.page.unheard);
    expect(button(ADD)).toBeDefined();
  });

  it('terms that another user of this browser kept count as none and are dropped', async () => {
    window.sessionStorage.setItem(
      KEY,
      JSON.stringify({
        planKey: 'standard',
        seats: 4,
        signature: 'x',
        user: 'u-b',
        at: Date.now(),
      }),
    );
    as('payer', STATES.cardless());
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await open(<BillingPage checkoutDone />);
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    await pass(CHECK_AFTER_MS);
    expect(button(CHECK)).toBeUndefined();
    expect(stub.checkout).not.toHaveBeenCalled();
  });

  // In a locked workspace nothing around the page is drawn anew for another user.
  describe('another user of the same browser, both paying, in a locked workspace', () => {
    const locked = () => ({ ...STATES.shut(), portal: false, subscribed: false });
    const signInB = async () => {
      as('payer', locked(), ['core'], true);
      stub.me = { ...stub.me, user: { id: 'u-b' } };
      await act(async () => {
        await stub.client?.refetchQueries({ queryKey: ['me'] });
      });
      await settle();
    };

    it('does not get the seats the first one typed', async () => {
      as('payer', locked(), ['core'], true);
      await open();
      await click(button(ADD));
      await type('7');
      expect(seatsField()?.value).toBe('7');
      await signInB();
      expect(seatsField()).toBeNull();
      await click(button(ADD));
      expect(seatsField()?.value).toBe('3');
    });

    it('does not ask again with the terms the first one waits for', async () => {
      stub.checkout.mockRejectedValueOnce(invalid('payment_processing'));
      as('payer', locked(), ['core'], true);
      await open();
      await click(button(ADD));
      await submit();
      expect(button(CHECK)).toBeDefined();
      await signInB();
      expect(button(CHECK)).toBeUndefined();
      expect(button(ADD)).toBeDefined();
      expect(stub.checkout).toHaveBeenCalledTimes(1);
    });
  });

  it('"Check again" without a connection is said and not sent later', async () => {
    await comeBack();
    await pass(CHECK_AFTER_MS);
    stub.checkout.mockRejectedValue(new TypeError('Failed to fetch'));
    await act(async () => onlineManager.setOnline(false));
    await click(button(CHECK));
    expect(stub.checkout).toHaveBeenCalledTimes(1);
    expect(alerts().join()).toContain(en.billing.problems.other);
    await act(async () => onlineManager.setOnline(true));
    await settle();
    expect(stub.checkout).toHaveBeenCalledTimes(1);
  });

  it('a bookmark opened weeks later is the usual page at once', async () => {
    const at = Date.now() - 21 * DAY;
    const old = { planKey: 'standard', seats: 4, signature: 'x', at, user: 'u-a' };
    window.sessionStorage.setItem(KEY, JSON.stringify(old));
    as('payer', STATES.cardless());
    await open(<BillingPage checkoutDone />);
    expect(button(ADD)).toBeDefined();
    expect(text()).not.toContain(PROCESSING);
    expect(text()).not.toContain('Payment received.');
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    expect(stub.checkout).not.toHaveBeenCalled();
  });
});

describe('billingProblem', () => {
  it.each([
    [invalid('has_subscription'), 'problems.hasSubscription'],
    [invalid('payment_processing'), 'problems.paymentProcessing'],
    [invalid('plan_not_available'), 'problems.planNotAvailable'],
    [invalid('seats_out_of_range'), 'problems.seatsOutOfRange'],
    [invalid('no_price'), 'problems.noPrice'],
    [invalid('no_subscription'), 'problems.noSubscription'],
    [invalid('invalid_proration_date'), 'problems.previewExpired'],
    [invalid('something_new'), 'problems.other'],
    [refusal('SERVICE_UNAVAILABLE'), 'problems.unavailable'],
    [refusal('FORBIDDEN'), 'problems.notAllowed'],
    [new Error('no'), 'problems.other'],
  ])('names %o', (error, key) => {
    expect(billingProblem(error).key).toBe(key);
    const name = key.split('.').reduce((node, part) => node?.[part], en.billing);
    expect(typeof name).toBe('string');
  });

  it('names the seats in use of SEAT_LIMIT', () => {
    expect(billingProblem(refusal('SEAT_LIMIT', { used: 7, limit: 4 }))).toEqual({
      key: 'problems.seatLimit',
      values: { used: 7 },
    });
  });
});

describe('the states of the page', () => {
  it('loading: says so while the status is on its way', async () => {
    stub.status.mockReturnValue(new Promise(() => {}));
    await open();
    expect(host().querySelector('[role="status"]')?.textContent).toBe(en.billing.page.loading);
    expect(host().querySelector('h1')?.textContent).toBe('Billing');
  });

  it('empty: a workspace that never paid is offered "Add payment"', async () => {
    stub.portal.mockRejectedValue(refusal('NOT_FOUND'));
    await open();
    await click(portalButton());
    expect(text()).toContain(en.billing.page.noPortal);
    expect(button(ADD)).toBeDefined();
    expect(accessProblems(host())).toEqual([]);
  });

  it('error: offers "Try again", which reads again and gives the focus to the heading', async () => {
    stub.status.mockReset().mockRejectedValueOnce(new Error('no'));
    stub.status.mockRejectedValueOnce(new Error('no'));
    await open();
    expect(alerts().join()).toContain(en.billing.page.loadFailed);
    // The page keeps its title, and the button alone says "Try again".
    expect(host().querySelector('h1')?.textContent).toBe('Billing');
    expect(text().split('Try again')).toHaveLength(2);
    button('Try again')?.focus();
    await click(button('Try again'));
    expect(document.activeElement).toBe(button('Try again'));
    stub.status.mockResolvedValue({ ...paid, billingUser: true });
    await click(button('Try again'));
    expect(text()).toContain('Plan: Standard plan');
    expect(document.activeElement).toBe(host().querySelector('h1'));
  });

  it('no permission: a member is told whom to ask and makes no payment call', async () => {
    as('member', STATES.unpaid());
    await open();
    expect(slot('billing-payer')).toContain('Ask Pat Payer (pat@example.test)');
    expect(host().querySelectorAll('button')).toHaveLength(0);
    expect(stub.portal).not.toHaveBeenCalled();
    expect(stub.checkout).not.toHaveBeenCalled();
  });

  it('read-only workspace: paying stays possible', async () => {
    as('payer', STATES.trialEnded());
    await open();
    await click(button(ADD));
    expect(seatsField()?.disabled).toBe(false);
    expect(button('Continue to payment')?.disabled).toBe(false);
  });

  it('keyboard: "Add payment", the field and Cancel move the focus and give it back', async () => {
    as('payer', STATES.cardless());
    await open();
    button(ADD)?.focus();
    // A native button: Enter and Space click it.
    await click(document.activeElement as HTMLElement);
    expect(document.activeElement).toBe(seatsField());
    await click(button('Cancel'));
    expect(seatsField()).toBeNull();
    expect(document.activeElement).toBe(button(ADD));
    await click(document.activeElement as HTMLElement);
    await submit();
    expect(assign.mock.calls).toEqual([[CHECKOUT]]);
  });

  it('a locked workspace: the page in its locked layout, with nothing missing', async () => {
    as('payer', STATES.shut(), ['core'], true);
    await open(
      <LockedLayout name="Acme" signOutLabel="Sign out" onSignedOut={() => {}}>
        <BillingPage />
      </LockedLayout>,
    );
    expect(slot('billing-state')).toContain('This workspace is locked');
    expect(portalButton()).toBeDefined();
    expect(host().querySelector('nav')).toBeNull();
    expect(accessProblems(host())).toEqual([]);
  });
});

describe('a payment asked for without a connection', () => {
  it.each(['Add payment', 'the payment page'])(
    '%s: fails at once, never sent later',
    async (what) => {
      const adds = what === 'Add payment';
      const call = adds ? stub.checkout : stub.portal;
      as('payer', adds ? STATES.cardless() : STATES.active());
      await open();
      if (adds) await click(button(ADD));
      call.mockRejectedValue(new TypeError('Failed to fetch'));
      await act(async () => onlineManager.setOnline(false));
      if (adds) await submit();
      else await click(portalButton());
      expect(call).toHaveBeenCalledTimes(1);
      expect(alerts().length).toBeGreaterThan(0);
      await act(async () => onlineManager.setOnline(true));
      await settle();
      expect(call).toHaveBeenCalledTimes(1);
      expect(assign).not.toHaveBeenCalled();
    },
  );
});
