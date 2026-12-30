// TUI26S02c: Stripe gave up charging a subscription (`unpaid`) and the event of the failed payment was lost,
// beside a subscription that ended long ago (autobuild/SPEC.md D15). The day of the old one would shut the
// workspace in that moment, told by nobody: it is open for 14 days. Told by the events of Stripe, through the
// whole app; Stripe is the stand-in, no live call. Days pass by moving back every time that is known of the
// workspace (`ended-support.ts`).
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { subscriptionFields } from '../../src/billing/index.ts';
import { saveSubscription } from '../../src/billing/store.ts';
import { unique } from '../request-path/support.ts';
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

async function told(event: unknown, processed = true) {
  const res = await rig.post(event);
  expect([res.status, await res.json()]).toEqual([200, { received: true, processed }]);
}

/**
 * A workspace whose renewal failed at Stripe, which then gave up: no event of it is told yet. `old`: it had
 * a subscription before, which ended 300 days ago.
 */
async function givenUp({ old = true } = {}) {
  const t = await paidTenant(rig);
  const ids = [t.subscriptionId];
  if (old) {
    const long = Math.floor(Date.now() / 1000) - 300 * 86_400;
    const ended = structuredClone(atStripe(rig, t.subscriptionId));
    Object.assign(ended, { id: `sub_${unique('old')}`, status: 'canceled', latest_invoice: null });
    Object.assign(ended, { canceled_at: long, ended_at: long });
    Object.assign(ended.items.data[0] ?? {}, { current_period_end: long });
    rig.mock.state.subscriptions.set(ended.id, ended);
    await saveSubscription(t.tenantId, 'standard', subscriptionFields(ended as never));
    ids.push(ended.id);
  }
  const invoice = await rig.hold(() => rig.mock.renew(t.subscriptionId, 'failed'));
  const failed = buildEvent('invoice.payment_failed', rig.mock.state.invoices.get(invoice.id));
  const sub = Object.assign(atStripe(rig, t.subscriptionId), { status: 'unpaid' });
  expect(await clockOf(t.tenantId)).toBeNull();
  expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
  return {
    tenantId: t.tenantId,
    id: t.subscriptionId,
    failed,
    /** `customer.subscription.updated`, an event of its own each time. */
    updated: () => buildEvent('customer.subscription.updated', sub),
    passes: (days: number) => daysPass(rig, t.tenantId, ids, days),
  };
}

describe('`unpaid` beside a subscription that ended 300 days ago', () => {
  it('the failed payment was lost: open for 14 days, then shut', async () => {
    const t = await givenUp();
    await told(t.updated());
    expect(await rowOf(t.id)).toMatchObject({ status: 'unpaid' });
    expect(await clockOf(t.tenantId)).toBeNull();
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active', stage: 'ok' });
    const { openUntil } = await endOf(t.tenantId);
    expect(inFourteenDays(openUntil)).toBe(true);
    await t.passes(13.9);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
    await t.passes(0.2);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'shut', stage: 'shut' });
    expect((await endOf(t.tenantId)).goneAt).not.toBeNull();
  });

  it('the same event three times, and its news in another event: the same day', async () => {
    const t = await givenUp();
    const event = t.updated();
    await told(event);
    const first = await holdOf(t.tenantId);
    expect(inFourteenDays(first)).toBe(true);
    await told(event, false);
    await told(event, false);
    await told(t.updated());
    expect(await holdOf(t.tenantId)).toEqual(first);
    expect((await endOf(t.tenantId)).openUntil).toEqual(first);
  });

  it('the failed payment comes an hour later: the stages of the debt decide', async () => {
    const t = await givenUp();
    await told(t.updated());
    await t.passes(1 / 24);
    await told(t.failed);
    expect(await clockOf(t.tenantId)).not.toBeNull();
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'past_due' });
    expect(await endOf(t.tenantId)).toMatchObject({ endedAt: null, cancelled: false });
    await t.passes(14.5);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'restricted' });
    await t.passes(16);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'shut' });
  });

  it('the clock ran first: no hold, the stages of the debt as before', async () => {
    const t = await givenUp();
    await told(t.failed);
    const since = await clockOf(t.tenantId);
    expect(since).not.toBeNull();
    await told(t.updated());
    expect(await rowOf(t.id)).toMatchObject({ status: 'unpaid' });
    expect(await holdOf(t.tenantId)).toBeNull();
    expect(await clockOf(t.tenantId)).toEqual(since);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'past_due' });
  });
});

it('`unpaid` alone, without an old one: no hold, open as before', async () => {
  const t = await givenUp({ old: false });
  await told(t.updated());
  expect(await rowOf(t.id)).toMatchObject({ status: 'unpaid' });
  expect(await holdOf(t.tenantId)).toBeNull();
  expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active', stage: 'ok' });
  expect(await endOf(t.tenantId)).toMatchObject({ endedAt: null, openUntil: null });
  await t.passes(40);
  expect(await stateOf(t.tenantId)).toMatchObject({ state: 'active' });
});
