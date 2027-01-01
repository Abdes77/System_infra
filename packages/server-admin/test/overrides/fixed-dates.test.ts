// The fixed dates of `overrides.setStage` and the payments of Stripe (TUI08S07b, server repair,
// migration 5985): a customer who was given more time and paid gets the whole grace period when a
// later payment fails; until the debt is settled the dates hold, whatever fails again; a date given to
// a customer who owes nothing stays, and counts for the next debt unless it passed before that began; an old payment that is told late clears nothing; and a save of
// staff and a payment at the same moment lose neither. The staff API and the paid webhook are the real
// ones; of Stripe only what it says of a subscription is made up.
import { withConn } from '@erp/db/testing';
import { createStripeClient } from '@erp/server';
import { createAuth } from '@erp/server/auth';
import { testApp } from '@erp/server/testing';
import { type StaffTestSession, signInStaff, staffApp } from '@erp/server-admin/testing';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { newTenant } from '../trials/support.ts';

const DAY = 86_400_000;
const staff = staffApp();
const SECRET = 'whsec_fixed_dates';
const WEBHOOK = `https://app.${process.env.APP_DOMAIN ?? 'erp.test'}/api/auth/stripe/webhook`;
/** Never called but for the state of a subscription, which `stripeSays` holds, and what it owes. */
const stripe = createStripeClient({ mockUrl: 'http://127.0.0.1:9' });
const stripeSays = new Map<string, 'active' | 'past_due'>();
vi.spyOn(stripe.subscriptions, 'retrieve').mockImplementation((async (id: string) => ({
  id,
  status: stripeSays.get(id),
})) as unknown as typeof stripe.subscriptions.retrieve);
/** The open invoices of the subscriptions; none is written off. */
const owes = new Map<string, { id: string }[]>();
vi.spyOn(stripe.invoices, 'list').mockImplementation((async (params: {
  subscription: string;
  status: string;
}) => ({
  data: (params.status === 'open' ? (owes.get(params.subscription) ?? []) : []).map((one) => ({
    ...one,
    status: 'open',
    attempted: true,
    due_date: null,
    amount_remaining: 4500,
  })),
})) as unknown as typeof stripe.invoices.list);
let client: ReturnType<typeof testApp>;
let owner: StaffTestSession;

beforeAll(async () => {
  client = testApp({ auth: createAuth({ billing: { stripe, webhookSecret: SECRET } }) });
  owner = await signInStaff('owner');
}, 60_000);

interface Billing {
  stage: string;
  pastDueSince: string | null;
  graceDays: number;
  shutDays: number;
  graceUntil: string | null;
  shutUntil: string | null;
  restrictedAt: string | null;
  shutAt: string | null;
  daysLeft: number | null;
  override: { reason: string | null } | null;
}
const sql = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const billingOf = async (tenantId: string): Promise<Billing> =>
  ((await staff.call('overrides.get', { tenantId }, owner.cookie)).data as { billing: Billing })
    .billing;
const setStage = async (tenantId: string, change: Record<string, unknown>): Promise<void> => {
  const input = { tenantId, reason: 'More time', ...change };
  const res = await staff.call('overrides.setStage', input, owner.cookie);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
};
const inDays = (days: number): string => new Date(Date.now() + days * DAY).toISOString();
/** "Extend by 7 days", and a shut date. */
const DATES = () => ({ graceUntil: inDays(7), shutUntil: inDays(20) });

/** A customer who bought a subscription. */
async function customer(): Promise<{ tenantId: string; sub: string }> {
  const tenantId = await newTenant('fd');
  const sub = `sub_dates_${crypto.randomUUID().replaceAll('-', '')}`;
  await sql(
    `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status, seats)
     values ($1::uuid, 'standard', $2::uuid, $3, 'active', 1)`,
    [crypto.randomUUID(), tenantId, sub],
  );
  // The clock was last written before every event of this file.
  await sql(
    `insert into platform.tenant_billing (tenant_id, clock_event_at)
     values ($1::uuid, date_trunc('milliseconds', now()) - '1 day'::interval)
     on conflict (tenant_id) do update set clock_event_at = excluded.clock_event_at`,
    [tenantId],
  );
  return { tenantId, sub };
}
/** What every invoice of Stripe says of itself: what it is for, here the month that began then. */
const line = (sub: string, start: number) => ({
  object: 'line_item',
  amount: 4500,
  period: { start, end: start + 30 * 86_400 },
  parent: {
    type: 'subscription_item_details',
    subscription_item_details: { subscription: sub, proration: false },
  },
});
/**
 * A renewal that fails or is paid at Stripe now, and its event, `seconds` from now by Stripe's time. The
 * invoice of a failed one stays open there; a payment settles what is open.
 */
function renewal(sub: string, outcome: 'failed' | 'paid', seconds: number): { id: string } {
  stripeSays.set(sub, outcome === 'paid' ? 'active' : 'past_due');
  const id = crypto.randomUUID().replaceAll('-', '');
  const at = Math.floor(Date.now() / 1000) + seconds;
  const invoice = {
    id: `in_${id}`,
    object: 'invoice',
    customer: null,
    subscription: sub,
    total: 4500,
    lines: { object: 'list', has_more: false, data: [line(sub, at)] },
  };
  if (outcome === 'paid') owes.delete(sub);
  else owes.set(sub, [...(owes.get(sub) ?? []), { id: invoice.id }]);
  return {
    id: `evt_${id}`,
    object: 'event',
    type: outcome === 'paid' ? 'invoice.paid' : 'invoice.payment_failed',
    created: at,
    data: { object: invoice },
  } as { id: string };
}
/** Makes it the invoice of an item that was billed on its own, which pays no period. */
function paysExtra(event: { id: string }): void {
  const { lines } = (event as unknown as { data: { object: { lines: { data: unknown[] } } } }).data
    .object;
  for (const one of lines.data as { parent: unknown }[]) {
    one.parent = {
      type: 'invoice_item_details',
      invoice_item_details: { proration: false },
    };
  }
}
/** Through the webhook, signed. */
const deliver = async (event: { id: string }): Promise<void> => {
  const payload = JSON.stringify(event);
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
  const headers = { 'content-type': 'application/json', 'stripe-signature': signature };
  const res = await client.fetch(new Request(WEBHOOK, { method: 'POST', headers, body: payload }));
  expect(res.status, await res.clone().text()).toBe(200);
};
/** Months pass: every date that is stored lies `days` further back. */
const pass = (tenantId: string, days: number) =>
  sql(
    `update platform.tenant_overrides
        set grace_until = grace_until - make_interval(days => $2::int),
            shut_until = shut_until - make_interval(days => $2::int)
      where tenant_id = $1::uuid`,
    [tenantId, days],
  );
/** `first` in a transaction that stays open while `second` runs; `second` must wait for it. */
async function during(first: [string, unknown[]], second: () => Promise<void>): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('begin');
    await c.query(...first);
    let done = false;
    const answer = second().finally(() => {
      done = true;
    });
    await new Promise((go) => setTimeout(go, 500));
    const waited = !done;
    await c.query('commit');
    await answer;
    expect(waited, 'it waits for the one before').toBe(true);
  });
}

describe('a customer who was given fixed dates', () => {
  it('pays, and months later a payment fails: the whole grace period, and its own days', async () => {
    const { tenantId, sub } = await customer();
    await deliver(renewal(sub, 'failed', -300));
    await setStage(tenantId, DATES());
    expect(await billingOf(tenantId)).toMatchObject({ stage: 'past_due', daysLeft: 7 });
    await deliver(renewal(sub, 'paid', -200));
    expect(await billingOf(tenantId)).toMatchObject({
      stage: 'ok',
      pastDueSince: null,
      graceUntil: null,
      shutUntil: null,
      // Who changed the terms last, and why, is still said.
      override: { reason: 'More time' },
    });
    await pass(tenantId, 90);
    await deliver(renewal(sub, 'failed', -100));
    const again = await billingOf(tenantId);
    const since = Date.parse(again.pastDueSince as string);
    expect(again).toMatchObject({ stage: 'past_due', graceDays: 14, daysLeft: 14 });
    expect(Date.parse(again.restrictedAt as string)).toBe(since + 14 * DAY);
    expect(Date.parse(again.shutAt as string)).toBe(since + 30 * DAY);

    // The days are the customer's own terms: they outlive the debt, the dates beside them do not.
    await setStage(tenantId, { graceDays: 20, shutDays: 45, ...DATES() });
    await deliver(renewal(sub, 'paid', -50));
    await pass(tenantId, 90);
    await deliver(renewal(sub, 'failed', -10));
    expect(await billingOf(tenantId)).toMatchObject({
      stage: 'past_due',
      graceDays: 20,
      shutDays: 45,
      daysLeft: 20,
    });
  });

  it('fails to pay a second time: the debt goes on, and so do the dates', async () => {
    const { tenantId, sub } = await customer();
    await deliver(renewal(sub, 'failed', -300));
    const dates = DATES();
    await setStage(tenantId, dates);
    await deliver(renewal(sub, 'failed', -100));
    expect(await billingOf(tenantId)).toMatchObject({ ...dates, stage: 'past_due', daysLeft: 7 });
  });

  it('was shut by staff and pays an extra invoice, not the debt: shut, and the dates stay', async () => {
    const { tenantId, sub } = await customer();
    await deliver(renewal(sub, 'failed', -300));
    await setStage(tenantId, DATES());
    await pass(tenantId, 30);
    const { graceUntil, shutUntil } = await billingOf(tenantId);
    const dates = { graceUntil, shutUntil };
    const extra = renewal(sub, 'paid', -200);
    owes.set(sub, [{ id: 'in_main' }]);
    paysExtra(extra);
    await deliver(extra);
    expect(await billingOf(tenantId)).toMatchObject({ ...dates, stage: 'shut' });
    await deliver(renewal(sub, 'paid', -100));
    expect(await billingOf(tenantId)).toMatchObject({
      stage: 'ok',
      graceUntil: null,
      shutUntil: null,
    });
  });

  it('in advance, owing nothing: a payment leaves them, and the next debt has them', async () => {
    const { tenantId, sub } = await customer();
    const dates = DATES();
    await setStage(tenantId, dates);
    await deliver(renewal(sub, 'paid', -200));
    expect(await billingOf(tenantId)).toMatchObject({ ...dates, stage: 'ok' });
    await deliver(renewal(sub, 'failed', -100));
    expect(await billingOf(tenantId)).toMatchObject({ ...dates, stage: 'past_due', daysLeft: 7 });
  });

  it('in advance, and they passed before a payment fails: the whole grace period', async () => {
    const { tenantId, sub } = await customer();
    await setStage(tenantId, DATES());
    await pass(tenantId, 90);
    await deliver(renewal(sub, 'failed', -100));
    const billing = await billingOf(tenantId);
    expect(billing).toMatchObject({ stage: 'past_due', graceUntil: null, shutUntil: null });
    expect(billing).toMatchObject({ graceDays: 14, daysLeft: 14 });
  });

  it('that passed after a payment failed, told late: they were meant for that debt and count', async () => {
    const { tenantId, sub } = await customer();
    await setStage(tenantId, DATES());
    // The lock date is now an hour ago, the failure three hours; the shut date is still to come.
    await sql(
      `update platform.tenant_overrides set grace_until = now() - '1 hour'::interval where tenant_id = $1::uuid`,
      [tenantId],
    );
    const before = await billingOf(tenantId);
    await deliver(renewal(sub, 'failed', -3 * 3600));
    expect(await billingOf(tenantId)).toMatchObject({
      stage: 'restricted',
      graceUntil: before.graceUntil,
      shutUntil: before.shutUntil,
    });
  });

  it('for a newer debt: the payment of an older one, told late, clears nothing', async () => {
    const { tenantId, sub } = await customer();
    const old = renewal(sub, 'paid', -3600);
    await deliver(renewal(sub, 'failed', -300));
    const dates = DATES();
    await setStage(tenantId, dates);
    await deliver(old);
    expect(await billingOf(tenantId)).toMatchObject({ ...dates, stage: 'past_due' });
    // The payment of this debt, delivered twice, the second time after staff gave dates in advance.
    const paid = renewal(sub, 'paid', -100);
    await deliver(paid);
    expect(await billingOf(tenantId)).toMatchObject({ graceUntil: null, shutUntil: null });
    await setStage(tenantId, dates);
    await deliver(paid);
    expect(await billingOf(tenantId)).toMatchObject({ ...dates, stage: 'ok' });
  });
});

describe('a save of staff and a payment at the same moment', () => {
  /** An overdue customer with an overrides row that holds no date. */
  async function overdue() {
    const made = await customer();
    await deliver(renewal(made.sub, 'failed', -300));
    await setStage(made.tenantId, { graceDays: 10 });
    return made;
  }

  it('staff first: the payment waits, clears the date it brings and keeps its days', async () => {
    const { tenantId, sub } = await overdue();
    const paid = renewal(sub, 'paid', -100);
    await during(
      [
        `update platform.tenant_overrides
            set grace_days = 21, grace_until = now() + '7 days'::interval, shut_until = now() + '9 days'::interval
          where tenant_id = $1::uuid`,
        [tenantId],
      ],
      () => deliver(paid),
    );
    expect(await billingOf(tenantId)).toMatchObject({
      stage: 'ok',
      graceDays: 21,
      graceUntil: null,
      shutUntil: null,
    });
  });

  it('the payment first: staff wait, and what they save stands', async () => {
    const { tenantId } = await overdue();
    await setStage(tenantId, DATES());
    await during(['select platform_api.billing_set_past_due($1::uuid, null)', [tenantId]], () =>
      setStage(tenantId, { graceDays: 22 }),
    );
    expect(await billingOf(tenantId)).toMatchObject({
      stage: 'ok',
      graceDays: 22,
      graceUntil: null,
      shutUntil: null,
    });
  });

  it('five times at once, neither fails: the debt is settled and the days are stored', async () => {
    const { tenantId, sub } = await overdue();
    for (let round = 0; round < 5; round += 1) {
      if (round > 0) await deliver(renewal(sub, 'failed', -300 + round * 40));
      const paid = renewal(sub, 'paid', -280 + round * 40);
      await Promise.all([
        deliver(paid),
        setStage(tenantId, { graceDays: 30 + round, graceUntil: inDays(7) }),
      ]);
      expect(await billingOf(tenantId)).toMatchObject({
        pastDueSince: null,
        graceDays: 30 + round,
      });
    }
  });
});
