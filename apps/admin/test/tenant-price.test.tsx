// The price of one company on the billing tab of a customer (TOF3S08, Q42.304): what it holds and why, and
// another one given with a reason after a question. The app's real API client is used; only oRPC's link, the
// part that sends, is a fake that answers as `tenants.price.get` and `tenants.price.give` do.
import type { TenantPrice, TenantPriceGiven, TenantPriceLine } from '@erp/api-contract-admin';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BillingTab } from '../src/views/tenants/billing';
import {
  accessProblems,
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  field,
  mount,
  press,
  refusal,
  refusalAt,
  settle,
  tabTo,
  tx,
  type,
} from './staff-page';

const link = vi.hoisted(() => ({
  sent: [] as { path: string; input: unknown }[],
  answer: null as ((path: string, input: unknown) => Promise<unknown>) | null,
}));

vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    call(path: readonly string[], input: unknown): Promise<unknown> {
      const name = path.join('.');
      link.sent.push({ path: name, input });
      return link.answer?.(name, input) ?? Promise.reject(new Error(`no answer for ${name}`));
    }
  },
}));

const DAY = 86_400_000;
const line = (id: string | null, amountMinor: number, over: Partial<TenantPriceLine> = {}) => ({
  id,
  amountMinor,
  currency: 'EUR',
  interval: 'month' as const,
  tax: 'exclusive' as const,
  inUse: false,
  ...over,
});
const OLD = line('l-900', 900, { inUse: true });
const LOW = line('l-700', 700);
const HIGH = line('l-1200', 1200);
const given = (over: Partial<TenantPriceGiven> = {}): TenantPriceGiven => ({
  id: 'g1',
  line: LOW,
  planKey: 'standard',
  forSubscription: true,
  reason: 'A promise on the phone',
  by: 's2',
  byName: 'Robin Vale',
  at: '2027-01-02T10:00:00.000Z',
  notBefore: null,
  toldAt: null,
  appliedAt: null,
  endedAt: null,
  endedWhy: null,
  ...over,
});
const price = (over: Partial<TenantPrice> = {}): TenantPrice => ({
  version: 'v1',
  mode: { livemode: false, source: 'standin' },
  plan: 'standard',
  held: OLD,
  heldBy: 'subscription',
  unread: false,
  open: null,
  past: [],
  choices: [LOW, HIGH],
  // No day that could be worked out from now: the page has it from the server alone.
  higherFrom: '2031-05-06T00:00:00.000Z',
  ...over,
});

let server: TenantPrice;
let permissions: string[];
let closed: boolean;
let subscription: { ended: boolean; at: string | null } | undefined;

const overrides = () => ({
  tenantId: 't1',
  planKey: 'standard',
  billing: {
    state: 'ok',
    billingState: closed ? 'closed' : 'active',
    stage: closed ? 'shut' : 'ok',
    policy: null,
    effectivePolicy: 'default',
    pastDueSince: null,
    graceDays: 14,
    graceUntil: null,
    shutDays: 30,
    shutUntil: null,
    trialEndsAt: null,
    restrictedAt: null,
    shutAt: null,
    lockAt: null,
    daysLeft: null,
    override: null,
    ...(subscription ? { subscription } : {}),
  },
  features: [],
  limits: {},
});

async function answer(path: string, input: unknown): Promise<unknown> {
  switch (path) {
    case 'staff.me':
      return { staffId: 's1', roleKey: 'billing', permissions };
    case 'tenants.get':
      return { id: 't1', name: 'Globex Holdings', members: [{}, {}, {}] };
    case 'billingPolicies.list':
      return { policies: [] };
    case 'overrides.get':
      return overrides();
    case 'tenants.price.get':
      return server;
    case 'tenants.price.give': {
      const v = input as { priceId: string | null; reason: string };
      const to = [LOW, HIGH, OLD].find((l) => l.id === v.priceId);
      server = price({
        version: 'v2',
        open: to && to !== server.held ? given({ line: to, reason: v.reason }) : null,
      });
      return server;
    }
    default:
      throw new Error(`not asked for: ${path}`);
  }
}

beforeEach(() => {
  server = price();
  permissions = ['tenants.read', 'billing.override', 'plans.write'];
  closed = false;
  subscription = undefined;
  link.sent = [];
  link.answer = answer;
});

let page: Awaited<ReturnType<typeof mount>> | null = null;
afterEach(async () => {
  vi.useRealTimers();
  await page?.unmount();
  page = null;
});

const draw = async () => {
  page = await mount(
    <BillingTab tenantId="t1" canWrite={permissions.includes('billing.override')} />,
  );
  return page.host;
};
const host = () => {
  if (!page) throw new Error('nothing is drawn');
  return page.host;
};
const slot = (name: string) => host().querySelector(`[data-slot="${name}"]`)?.textContent ?? null;
const sent = (path: string) => link.sent.filter((s) => s.path === path).map((s) => s.input);
const gives = () => sent('tenants.price.give');
const text = () => host().textContent ?? '';
const openForm = () => click(button(host(), tx('tenantPrice.give')));
const radio = (priceId: string) =>
  dialog().querySelector<HTMLInputElement>(`input[value="${priceId}"]`) as HTMLInputElement;
const reason = () => field(dialog(), tx('tenantPrice.reason'));
const proceed = () => click(button(dialog(), tx('tenantPrice.continue')));
const ask = async (priceId: string, why = 'Agreed by phone') => {
  await openForm();
  await click(radio(priceId));
  await type(reason(), why);
  await proceed();
};
const confirm = (key = 'confirm') => click(button(dialog(), tx(`tenantPrice.${key}`)));
const formProblem = () => dialog().querySelector('[data-slot="form-problem"]')?.textContent ?? null;

const amount = (value: string) => tx('tenantPrice.perMonth', { price: value });
const taxed = (value: string) => `${amount(value)}, ${tx('tenantPrice.taxExclusive')}`;
const utcDay = (iso: string) =>
  new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(iso));

describe('what the company pays', () => {
  it.each(['subscription', 'given', 'offer', 'signup', 'in_use'] as const)(
    'says the price and that it comes from %s',
    async (heldBy) => {
      server = price({ heldBy });
      await draw();
      expect(slot('price-held')).toBe(taxed('€9.00'));
      expect(slot('price-origin')).toBe(tx(`tenantPrice.origins.${heldBy}`));
      expect(slot('price-open')).toBeNull();
      expect(accessProblems(host())).toEqual([]);
    },
  );

  it('a price by the year, with tax included', async () => {
    server = price({ held: line('y', 9000, { interval: 'year', tax: 'inclusive' }) });
    await draw();
    expect(slot('price-held')).toBe(
      `${tx('tenantPrice.perYear', { price: '€90.00' })}, ${tx('tenantPrice.taxInclusive')}`,
    );
  });

  it('a price at Stripe that is not on our list is said so, and another can be given', async () => {
    server = price({ held: line(null, 950) });
    await draw();
    expect(text()).toContain(tx('tenantPrice.notListed'));
    await openForm();
    expect(radio('l-700')).not.toBeNull();
  });

  it('no price', async () => {
    server = price({ held: null, heldBy: 'in_use' });
    await draw();
    expect(slot('price-held')).toBe(tx('tenantPrice.none'));
  });

  it('one that cannot be read at Stripe: nothing can be given', async () => {
    server = price({ held: null, unread: true, choices: [] });
    await draw();
    expect(slot('price-held')).toBe(tx('tenantPrice.unreadShort'));
    expect(text()).toContain(tx('tenantPrice.unread'));
    expect(buttonsIn(host(), tx('tenantPrice.give'))).toEqual([]);
  });
});

describe('a price given that is still open', () => {
  const opened = async (over: Partial<TenantPriceGiven>, more: Partial<TenantPrice> = {}) => {
    server = price({ open: given(over), ...more });
    await draw();
    return slot('price-open') ?? '';
  };

  it('not told yet: the price, who and why, and that the mail is to go', async () => {
    const said = await opened({});
    expect(said).toContain(taxed('€7.00'));
    expect(said).toContain(tx('tenantPrice.whenNextBill'));
    expect(said).toContain(tx('tenantPrice.notTold'));
    expect(said).toContain('Robin Vale');
    expect(said).toContain(tx('tenantPrice.reasonGiven', { reason: 'A promise on the phone' }));
  });

  it('a higher one not told yet: the day a mail sent now would name, at the earliest', async () => {
    const said = await opened({ line: HIGH, notBefore: '2027-01-16T10:00:00.000Z' });
    const date = utcDay('2031-05-06T00:00:00.000Z');
    expect(said).toContain(tx('tenantPrice.whenEarliest', { date }));
  });

  it('told: when, and the day the mail named', async () => {
    const said = await opened({
      line: HIGH,
      notBefore: '2027-01-17T00:00:00.000Z',
      toldAt: '2027-01-02T10:05:00.000Z',
    });
    expect(said).toContain(tx('tenantPrice.whenDay', { date: utcDay('2027-01-17T00:00:00.000Z') }));
    expect(said).not.toContain(tx('tenantPrice.notTold'));
    expect(said).toContain('Told by mail');
  });

  it('west of UTC it is the same day as in the mail', async () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    try {
      const said = await opened({
        line: HIGH,
        notBefore: '2027-01-17T00:00:00.000Z',
        toldAt: '2027-01-02T10:05:00.000Z',
      });
      expect(said).toContain(tx('tenantPrice.whenDay', { date: 'Jan 17, 2027' }));
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('given without a subscription: paid from the day it buys', async () => {
    const said = await opened({ forSubscription: false }, { heldBy: 'given', held: LOW });
    expect(said).toContain(tx('tenantPrice.whenBuy'));
  });

  it('already on the subscription: in place, not still to come', async () => {
    const said = await opened({ toldAt: '2027-01-02T10:05:00.000Z' }, { held: LOW });
    expect(said).toContain(tx('tenantPrice.inPlace'));
    expect(said).not.toContain(tx('tenantPrice.whenNextBill'));
  });

  it('a subscription that is set to end is said', async () => {
    subscription = { ended: false, at: new Date(Date.now() + 9 * DAY).toISOString() };
    const said = await opened({});
    expect(said).toContain(tx('tenantPrice.setToEnd'));
    // The sweep tells nobody while it ends: no mail is promised for the next minutes.
    expect(said).toContain(tx('tenantPrice.notToldWaits'));
    expect(said).not.toContain(tx('tenantPrice.notTold'));
  });

  it('given for a subscription that does not run now: nothing is promised', async () => {
    const said = await opened({}, { heldBy: 'in_use' });
    expect(said).toContain(tx('tenantPrice.notRunning'));
    expect(said).toContain(tx('tenantPrice.notToldWaits'));
    expect(said).not.toContain(tx('tenantPrice.notTold'));
  });

  it('earlier ones stand behind "Earlier prices", each with what became of it', async () => {
    server = price({
      past: [
        given({ id: 'a', endedAt: '2027-01-03T00:00:00.000Z', endedWhy: 'taken_back' }),
        given({ id: 'b', endedAt: '2027-01-03T00:00:00.000Z', endedWhy: 'replaced' }),
        given({ id: 'c', endedAt: '2027-01-03T00:00:00.000Z', endedWhy: 'plan_changed' }),
        given({ id: 'd', endedWhy: 'subscription_over' }),
        given({ id: 'e', appliedAt: '2027-01-04T00:00:00.000Z', byName: null }),
      ],
    });
    await draw();
    const box = host().querySelector('details') as HTMLDetailsElement;
    expect(box.querySelector('summary')?.textContent).toBe(tx('tenantPrice.earlier'));
    expect(box.open).toBe(false);
    expect(box.querySelectorAll('li')).toHaveLength(5);
    expect(box.textContent).toContain('Taken back on');
    expect(box.textContent).toContain('Replaced on');
    expect(box.textContent).toContain('changed its plan');
    expect(box.textContent).toContain(tx('tenantPrice.overSubscription'));
    expect(box.textContent).toContain('Seen to be paid on');
    expect(box.textContent).toContain(tx('billingTab.staffMember'));
    expect(accessProblems(host())).toEqual([]);
  });
});

describe('who may give one', () => {
  it.each([
    ['support, who reads', ['tenants.read']],
    ['without plans.write', ['tenants.read', 'billing.override']],
    ['without billing.override', ['tenants.read', 'plans.write']],
  ])('%s: the price and no button', async (_, has) => {
    permissions = has;
    await draw();
    expect(slot('price-held')).toBe(taxed('€9.00'));
    expect(buttonsIn(host(), tx('tenantPrice.give'))).toEqual([]);
    expect(text()).toContain(tx('tenantPrice.noRight'));
  });

  it.each([
    ['a closed workspace', () => (closed = true), 'closed'],
    ['no payment key', () => (server = price({ mode: null, choices: [] })), 'noMode'],
    ['no other price', () => (server = price({ choices: [] })), 'noChoice'],
  ])('%s: no button, and why', async (_, arrange, key) => {
    arrange();
    await draw();
    expect(buttonsIn(host(), tx('tenantPrice.give'))).toEqual([]);
    expect(text()).toContain(tx(`tenantPrice.${key}`));
  });

  it('loading, then a failed read with "Try again"', async () => {
    let fail = (_: Error) => {};
    link.answer = (path, input) =>
      path === 'tenants.price.get'
        ? new Promise((_, reject) => {
            fail = reject;
          })
        : answer(path, input);
    await draw();
    expect(text()).toContain(tx('tenantPrice.loading'));
    fail(new Error('away'));
    await settle(12);
    expect(text()).toContain(tx('tenantPrice.failed'));
    link.answer = answer;
    await click(button(host(), tx('pageParts.retry')));
    expect(slot('price-held')).toBe(taxed('€9.00'));
  });
});

describe('giving another price', () => {
  it('a reason and a price are asked for', async () => {
    await draw();
    await openForm();
    await proceed();
    expect(refusalAt(reason())).toBe(tx('pageParts.issue.required'));
    expect(formProblem()).not.toBeNull();
    expect(dialogs()).toBe(1);
    expect(gives()).toEqual([]);
  });

  it('a lower one: the question names both amounts and the users; nothing goes before "yes"', async () => {
    await draw();
    await ask('l-700');
    const said = dialog().textContent ?? '';
    expect(said).toContain(
      tx('tenantPrice.askAmounts', { old: taxed('€9.00'), new: taxed('€7.00') }),
    );
    expect(said).toContain(tx('tenantPrice.askUsers', { count: 3 }));
    expect(said).toContain(tx('tenantPrice.askNextBill'));
    expect(said).toContain(tx('tenantPrice.askMail'));
    expect(gives()).toEqual([]);
    expect(accessProblems(dialog())).toEqual([]);
    await confirm();
    expect(gives()).toEqual([
      { tenantId: 't1', priceId: 'l-700', reason: 'Agreed by phone', expectedVersion: 'v1' },
    ]);
    expect(dialogs()).toBe(0);
    expect(slot('price-said')).toBe(tx('billingTab.saved'));
    expect(document.activeElement).toBe(button(host(), tx('tenantPrice.give')));
  });

  const earliest = () => tx('tenantPrice.askDay', { date: utcDay('2031-05-06T00:00:00.000Z') });

  it('a higher one: from the first period that begins on or after the day the server says', async () => {
    await draw();
    await ask('l-1200');
    expect(dialog().textContent).toContain(earliest());
    expect(dialog().textContent).toContain(tx('tenantPrice.askMail'));
  });

  it('for a subscription that is set to end: the mail only once it is resumed', async () => {
    subscription = { ended: false, at: new Date(Date.now() + 9 * DAY).toISOString() };
    await draw();
    await ask('l-700');
    const said = dialog().textContent ?? '';
    expect(said).toContain(tx('tenantPrice.setToEnd'));
    expect(said).toContain(tx('tenantPrice.askMailWaits'));
    expect(said).not.toContain(tx('tenantPrice.askMail'));
  });

  it.each([
    ['tax on top where it was included', line('t', 900, { tax: 'exclusive' }), 'inclusive'],
    ['another amount that is rounded', LOW, 'rounded'],
  ])('%s counts as higher', async (_, to, how) => {
    server = price({
      held: line(null, 900, how === 'rounded' ? { rounded: true } : { tax: 'inclusive' }),
      choices: [to],
    });
    await draw();
    await ask(to.id as string);
    expect(dialog().textContent).toContain(earliest());
  });

  it('without a subscription: from the day it buys', async () => {
    server = price({ heldBy: 'in_use' });
    await draw();
    await ask('l-1200');
    expect(dialog().textContent).toContain(tx('tenantPrice.askBuy'));
    expect(dialog().textContent).not.toContain('billing period');
  });

  it('"no" leaves the form as it was and sends nothing', async () => {
    await draw();
    await ask('l-700');
    await click(button(dialog(), 'Cancel'));
    expect(dialogs()).toBe(1);
    expect((reason() as HTMLTextAreaElement).value).toBe('Agreed by phone');
    expect(gives()).toEqual([]);
  });

  it('take back: the price it holds, while one is open', async () => {
    server = price({ open: given({ toldAt: '2027-01-02T10:05:00.000Z' }), choices: [OLD, LOW] });
    await draw();
    await openForm();
    expect(dialog().textContent).toContain(tx('tenantPrice.takeBack', { price: taxed('€9.00') }));
    await click(radio('l-900'));
    await type(reason(), 'Agreed otherwise');
    await proceed();
    // It pays 9.00 now and goes on so: the price given is never called the one of now.
    expect(dialog().textContent).toContain(tx('tenantPrice.askDropped', { old: taxed('€7.00') }));
    expect(dialog().textContent).not.toContain(tx('tenantPrice.askNow', { old: taxed('€7.00') }));
    expect(dialog().textContent).toContain(tx('tenantPrice.backStays', { old: taxed('€9.00') }));
    expect(dialog().textContent).toContain(tx('tenantPrice.backTold'));
    await confirm('confirmBack');
    expect(gives()).toMatchObject([{ priceId: 'l-900' }]);
  });

  it('take back without a subscription: the price given goes, and it is not named as the new one', async () => {
    server = price({
      heldBy: 'given',
      held: LOW,
      open: given({ forSubscription: false }),
      choices: [LOW, HIGH],
    });
    await draw();
    await openForm();
    expect(dialog().textContent).toContain(tx('tenantPrice.takeBackBuy'));
    await click(radio('l-700'));
    await type(reason(), 'Agreed otherwise');
    await proceed();
    const said = dialog().textContent ?? '';
    expect(said).toContain(tx('tenantPrice.askNow', { old: taxed('€7.00') }));
    expect(said).not.toContain(
      tx('tenantPrice.askAmounts', { old: taxed('€7.00'), new: taxed('€7.00') }),
    );
    expect(said).toContain(tx('tenantPrice.backBuy'));
    await confirm('confirmBack');
    expect(gives()).toMatchObject([{ priceId: 'l-700' }]);
  });

  it('take back of a price that is no line of ours sends null', async () => {
    server = price({ held: line(null, 950), open: given(), choices: [LOW] });
    await draw();
    await openForm();
    await click(radio(''));
    await type(reason(), 'Agreed otherwise');
    await proceed();
    expect(dialog().textContent).not.toContain(tx('tenantPrice.backTold'));
    await confirm('confirmBack');
    expect(gives()).toMatchObject([{ priceId: null }]);
  });

  it('a price that is in place is not offered to be taken back', async () => {
    server = price({ held: LOW, open: given(), choices: [OLD, LOW, HIGH] });
    await draw();
    await openForm();
    expect(radio('l-700')).toBeNull();
    expect(dialog().textContent).not.toContain('Take back');
  });

  it.each([
    'invalid_id',
    'unknown_price',
    'other_plan',
    'payments_not_set_up',
    'other_mode',
    'not_ready',
    'price_differs',
    'take_over_first',
    'not_answered',
    'other_currency',
    'other_interval',
    'same_price',
  ])('refused %s: said, and what was typed stays', async (code) => {
    link.answer = async (path, input) => {
      if (path !== 'tenants.price.give') return answer(path, input);
      throw refusal('VALIDATION', { issues: [{ path: 'priceId', code }] });
    };
    await draw();
    await ask('l-700');
    await confirm();
    expect(dialogs()).toBe(1);
    expect(dialog().textContent).toContain(tx(`tenantPrice.issue.${code}`));
    expect((reason() as HTMLTextAreaElement).value).toBe('Agreed by phone');
    expect(accessProblems(dialog())).toEqual([]);
  });

  it.each([
    ['FORBIDDEN', 'pageParts.issue.forbidden'],
    ['NOT_FOUND', 'pageParts.issue.not_found'],
  ])('refused %s', async (code, key) => {
    link.answer = async (path, input) => {
      if (path !== 'tenants.price.give') return answer(path, input);
      throw refusal(code);
    };
    await draw();
    await ask('l-700');
    await confirm();
    expect(formProblem()).toContain(tx(key));
  });

  it('stale: the reason stays, the newest is read and sent with its version', async () => {
    let first = true;
    link.answer = async (path, input) => {
      if (path !== 'tenants.price.give' || !first) return answer(path, input);
      first = false;
      server = price({ version: 'v9', held: line('l-800', 800) });
      throw refusal('CONFLICT', { reason: 'stale' });
    };
    await draw();
    await ask('l-700');
    await confirm();
    expect(formProblem()).toContain(tx('tenantPrice.issue.stale'));
    expect((reason() as HTMLTextAreaElement).value).toBe('Agreed by phone');
    expect(slot('price-held')).toBe(taxed('€8.00'));
    await proceed();
    expect(dialog().textContent).toContain(
      tx('tenantPrice.askAmounts', { old: taxed('€8.00'), new: taxed('€7.00') }),
    );
    await confirm();
    expect(gives().at(-1)).toMatchObject({ expectedVersion: 'v9' });
  });

  it('a price that is gone after a newer read is not chosen any more', async () => {
    link.answer = async (path, input) => {
      if (path !== 'tenants.price.give') return answer(path, input);
      server = price({ version: 'v9', choices: [HIGH] });
      throw refusal('CONFLICT', { reason: 'stale' });
    };
    await draw();
    await ask('l-700');
    await confirm();
    await proceed();
    expect(dialogs()).toBe(1);
    expect(formProblem()).not.toBeNull();
  });

  it('no answer: looked up, and what arrived is not sent again', async () => {
    link.answer = async (path, input) => {
      if (path !== 'tenants.price.give') return answer(path, input);
      await answer(path, input);
      throw new Error('the line went dead');
    };
    await draw();
    await ask('l-700');
    await confirm();
    expect(dialogs()).toBe(0);
    expect(slot('price-said')).toBe(tx('billingTab.saved'));
  });

  it('no answer and nothing stored: said, not saved', async () => {
    link.answer = async (path, input) => {
      if (path !== 'tenants.price.give') return answer(path, input);
      throw new Error('the line went dead');
    };
    await draw();
    await ask('l-700');
    await confirm();
    expect(formProblem()).toContain(tx('pageParts.issue.unknown'));
  });

  it('by keyboard: the drawer opens and closes, and the focus is on the button again', async () => {
    await draw();
    const give = button(host(), tx('tenantPrice.give'));
    await tabTo(give);
    await press('Enter');
    expect(dialogs()).toBe(1);
    await press('Escape');
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(give);
  });
});
