// TUI26S02a: a debt that is paid after the subscription ended opens the workspace for 14 days, then it is
// shut (autobuild/SPEC.md D2, D6). Told by the events of Stripe, in whichever order they come: each one
// that may be the first to hear of the payment sets the hold before it stops the clock. An invoice that was
// voided, forgiven or written off is no payment. Stripe is the stand-in, no live call; days pass by moving
// back every time that is known of the workspace (`ended-support.ts`).
import { type PlatformApi, platformApi } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { onBillingEvent } from '../../src/billing/events.ts';
import { platformSql } from './advance-support.ts';
import {
  atStripe,
  clockOf,
  daysPass,
  endOf,
  holdOf,
  inFourteenDays,
  rowOf,
  stateOf,
} from './ended-support.ts';
import {
  type BillingRig,
  billingRig,
  buildEvent,
  ensureStandardPlan,
  paidTenant,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let rig: BillingRig;
beforeAll(async () => {
  await ensureStandardPlan();
  rig = await billingRig();
}, 60_000);
afterAll(() => rig?.close());

type Debt = Awaited<ReturnType<typeof overdue>>;

/** A workspace whose renewal failed (`times` in a row): its clock runs. */
async function overdue(times = 1) {
  const t = await paidTenant(rig);
  const invoices: string[] = [];
  for (let n = 0; n < times; n += 1) {
    invoices.push((await rig.mock.renew(t.subscriptionId, 'failed')).id as string);
  }
  expect(await clockOf(t.tenantId)).not.toBeNull();
  return { tenantId: t.tenantId, id: t.subscriptionId, invoices, invoice: invoices[0] as string };
}
const passes = (t: Debt, days: number) => daysPass(rig, t.tenantId, [t.id], days);

/** It was cancelled, and its customer heard nothing for 100 days: shut by the rule of the debt. */
async function endedUnpaid(times = 1) {
  const t = await overdue(times);
  await rig.mock.cancel(t.id);
  await passes(t, 100);
  expect(await rowOf(t.id)).toMatchObject({ status: 'canceled' });
  expect(await stateOf(t.tenantId)).toMatchObject({ state: 'shut' });
  expect(await endOf(t.tenantId)).toMatchObject({ payOpensDays: 14, endedAt: null });
  return t;
}

/** An event about an invoice as it is at Stripe now, with an id of its own. */
const about = (type: string, invoiceId: string) =>
  buildEvent(type, rig.mock.state.invoices.get(invoiceId));
const ended = (t: Debt) => buildEvent('customer.subscription.deleted', atStripe(rig, t.id));

async function told(event: unknown, processed = true) {
  const res = await rig.post(event);
  expect([res.status, await res.json()]).toEqual([200, { received: true, processed }]);
}
/** What happens at Stripe; its events are told by hand. */
const unheard = (work: () => Promise<unknown>) => rig.hold(work);

/** Open for 14 days from now with no debt; answers that day. */
async function openForFourteenDays(t: Debt): Promise<Date> {
  expect(await clockOf(t.tenantId)).toBeNull();
  expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active', stage: 'ok' });
  const { openUntil } = await endOf(t.tenantId);
  expect(inFourteenDays(openUntil), String(openUntil)).toBe(true);
  return openUntil as Date;
}
/** The days are over: shut since then, by the rule of the end. */
async function thenShut(t: Debt) {
  await passes(t, 13.9);
  expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
  await passes(t, 0.2);
  expect(await stateOf(t.tenantId)).toMatchObject({ state: 'shut', restrictedAt: null });
}
const notHeld = async (t: Debt) => expect(await holdOf(t.tenantId)).toBeNull();

describe('a debt paid after the end', () => {
  it('100 days after it: open for 14 days, then shut; delivered twice changes nothing', async () => {
    const t = await endedUnpaid();
    await unheard(() => rig.mock.payInvoice(t.invoice));
    const paid = about('invoice.paid', t.invoice);
    await told(paid);
    const until = await openForFourteenDays(t);
    await told(paid, false);
    // Another event about the same payment, too.
    await told(about('invoice.paid', t.invoice));
    expect(await openForFourteenDays(t)).toEqual(until);
    await thenShut(t);
  });

  it('`payment_failed` is handled after the payment, then `invoice.paid`: 14 days', async () => {
    const t = await endedUnpaid();
    await unheard(() => rig.mock.payInvoice(t.invoice));
    await told(about('invoice.payment_failed', t.invoice));
    const until = await openForFourteenDays(t);
    await told(about('invoice.paid', t.invoice));
    expect(await openForFourteenDays(t)).toEqual(until);
    await thenShut(t);
  });

  it('`subscription.deleted` is handled after the payment, then `invoice.paid`: 14 days', async () => {
    const t = await overdue();
    await unheard(() => rig.mock.cancel(t.id));
    await passes(t, 100);
    await unheard(() => rig.mock.payInvoice(t.invoice));
    await told(ended(t));
    const until = await openForFourteenDays(t);
    await told(about('invoice.paid', t.invoice));
    expect(await openForFourteenDays(t)).toEqual(until);
    await thenShut(t);
  });

  it.each([
    ['no end was known', false],
    ['the end was planned', true],
  ])('`invoice.paid` is handled before the event of the end, %s: 14 days', async (_, planned) => {
    const t = await overdue();
    if (planned) await rig.stripe.subscriptions.update(t.id, { cancel_at_period_end: true });
    // The period that was not paid runs for a while before it ends.
    await passes(t, 20);
    await unheard(() => (planned ? rig.mock.endPeriod(t.id) : rig.mock.cancel(t.id)));
    await passes(t, 100);
    await unheard(() => rig.mock.payInvoice(t.invoice));
    expect(await rowOf(t.id)).toMatchObject({ status: 'past_due' });
    await told(about('invoice.paid', t.invoice));
    expect(await rowOf(t.id)).toMatchObject({ status: 'canceled' });
    const until = await openForFourteenDays(t);
    await told(ended(t));
    expect(await openForFourteenDays(t)).toEqual(until);
    await thenShut(t);
  });

  it('two open invoices: the last one that is paid opens it', async () => {
    const t = await endedUnpaid(2);
    await rig.mock.payInvoice(t.invoices[1] as string);
    expect(await clockOf(t.tenantId)).not.toBeNull();
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'shut' });
    await notHeld(t);
    await rig.mock.payInvoice(t.invoice);
    await openForFourteenDays(t);
    await thenShut(t);
  });

  it('of a subscription that runs on: open as before, and no hold is written', async () => {
    const t = await overdue();
    await rig.mock.payInvoice(t.invoice);
    expect(await clockOf(t.tenantId)).toBeNull();
    expect(await rowOf(t.id)).toMatchObject({ status: 'active' });
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
    await notHeld(t);
  });
});

describe('what is no payment', () => {
  it.each([
    ['voided', (id: string) => rig.mock.voidInvoice(id)],
    ['forgiven by staff', (id: string) => rig.mock.writeOff(id, 'user_forgiven')],
  ])('%s: the clock stops, no hold, and it is shut from its last paid day', async (_, settle) => {
    const t = await endedUnpaid();
    await settle(t.invoice);
    expect(await clockOf(t.tenantId)).toBeNull();
    await notHeld(t);
    const { endedAt, openUntil } = await endOf(t.tenantId);
    expect(openUntil).toEqual(endedAt);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'shut', shutAt: endedAt });
  });

  it('written off by Stripe: it is still owed, and nothing changes', async () => {
    const t = await endedUnpaid();
    const since = await clockOf(t.tenantId);
    await rig.mock.writeOff(t.invoice, 'max_payment_attempts');
    expect(await clockOf(t.tenantId)).toEqual(since);
    await notHeld(t);
    expect(await endOf(t.tenantId)).toMatchObject({ payOpensDays: 14 });
  });

  it('voided before the event of the end came: the row waits for that event, no hold', async () => {
    const t = await overdue();
    await unheard(() => rig.mock.cancel(t.id));
    await rig.mock.voidInvoice(t.invoice);
    expect(await clockOf(t.tenantId)).toBeNull();
    expect(await rowOf(t.id)).toMatchObject({ status: 'past_due' });
    await told(ended(t));
    await notHeld(t);
  });
});

describe('between the hold and the clock', () => {
  const paidWith = (event: unknown, api: Partial<PlatformApi>) =>
    onBillingEvent(event as Stripe.Event, {
      stripe: rig.stripe,
      platform: { ...platformApi(), ...api },
      report: () => {},
    });

  it('the process dies: the debt still decides, and the repeat gives the same end', async () => {
    const t = await endedUnpaid();
    await unheard(() => rig.mock.payInvoice(t.invoice));
    const paid = about('invoice.paid', t.invoice);
    const billing_clock_save = async () => {
      throw new Error('the process died');
    };
    await expect(paidWith(paid, { billing_clock_save })).rejects.toThrow('the process died');
    const first = await holdOf(t.tenantId);
    expect(inFourteenDays(first)).toBe(true);
    expect(await clockOf(t.tenantId)).not.toBeNull();
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'shut' });

    await told(paid);
    const until = await openForFourteenDays(t);
    expect(until.getTime() - (first as Date).getTime()).toBeLessThan(60_000);
    expect(until.getTime()).toBeGreaterThanOrEqual((first as Date).getTime());
    await thenShut(t);
  });

  it('the save of the clock is refused: all of it is done again', async () => {
    const t = await endedUnpaid();
    await unheard(() => rig.mock.payInvoice(t.invoice));
    const real = platformApi();
    const steps: string[] = [];
    await paidWith(about('invoice.paid', t.invoice), {
      billing_end_hold: async (...args) => {
        steps.push('hold');
        return real.billing_end_hold(...args);
      },
      billing_clock_save: async (...args) => {
        steps.push('clock');
        return steps.length > 2 && real.billing_clock_save(...args);
      },
    });
    expect(steps).toEqual(['hold', 'clock', 'hold', 'clock']);
    await openForFourteenDays(t);
  });

  it('a later end that staff gave stays, the hold is no reason to shorten it', async () => {
    const t = await endedUnpaid();
    await platformSql(
      `insert into platform.tenant_overrides (tenant_id, shut_until)
       values ($1::uuid, now() + interval '40 days')
       on conflict (tenant_id) do update set shut_until = excluded.shut_until`,
      [t.tenantId],
    );
    await rig.mock.payInvoice(t.invoice);
    const { openUntil } = await endOf(t.tenantId);
    expect((openUntil as Date).getTime()).toBeGreaterThan(Date.now() + 39 * 86_400_000);
  });
});
