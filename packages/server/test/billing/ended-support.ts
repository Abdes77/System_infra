// Helpers of the tests of an ended workspace (`ended-sweep.test.ts`, `ended-paid-late.test.ts`): a
// subscription as our row, the stand-in and the workspace's end say it, and days that pass.
import { platformApi } from '@erp/db';
import { subscriptionOfInvoice } from '../../src/billing/revenue.ts';
import { platformSql } from './advance-support.ts';
import type { BillingRig, StripeMock } from './support.ts';

export const DAY = 86_400_000;
type Held = NonNullable<ReturnType<StripeMock['state']['subscriptions']['get']>>;

/** The subscription as the stand-in holds it. */
export function atStripe(rig: BillingRig, id: string): Held {
  const sub = rig.mock.state.subscriptions.get(id);
  if (!sub) throw new Error(`the stand-in has no subscription ${id}`);
  return sub;
}

/** The whole row of a subscription, and which transaction wrote it last. */
export async function rowOf(id: string): Promise<Record<string, unknown>> {
  const [row] = await platformSql(
    'select s.*, s.xmin::text as written from auth.subscription s where stripe_subscription_id = $1',
    [id],
  );
  if (!row) throw new Error(`no row of ${id}`);
  return row;
}

export const stateOf = (tenantId: string) => platformApi().billing_state(tenantId);
export const endOf = (tenantId: string) => platformApi().workspace_end(tenantId);
export const clockOf = async (tenantId: string) =>
  (await platformApi().tenant_runtime(tenantId))?.pastDueSince ?? null;

/** The hold of a workspace: the day it is kept open until. */
export async function holdOf(tenantId: string): Promise<Date | null> {
  const [row] = await platformSql(
    'select end_hold_until as until from platform.tenant_billing where tenant_id = $1::uuid',
    [tenantId],
  );
  return (row?.until as Date | null | undefined) ?? null;
}

/** Whether `at` is 14 days from now, but for the minutes a test takes. */
export const inFourteenDays = (at: Date | null): boolean =>
  at !== null && Math.abs(at.getTime() - (Date.now() + 14 * DAY)) < 5 * 60_000;

const minus = (columns: string[]): string =>
  columns.map((c) => `${c} = ${c} - make_interval(secs => $2::float8)`).join(', ');

/** A subscription as Stripe says it, `days` later: each of its times lies that much further back. */
export function subscriptionAged(said: unknown, days: number): void {
  const sub = said as Record<string, unknown> & Pick<Held, 'items'>;
  const seconds = Math.round(days * 86_400);
  for (const at of ['cancel_at', 'canceled_at', 'ended_at', 'trial_start', 'trial_end']) {
    if (typeof sub[at] === 'number') sub[at] -= seconds;
  }
  for (const item of sub.items.data) {
    item.current_period_start -= seconds;
    item.current_period_end -= seconds;
  }
}

/** `days` go by for a workspace: everything known of it, here and at the stand-in, lies that much further back. */
export async function daysPass(
  rig: BillingRig,
  tenantId: string,
  ids: string[],
  days: number,
): Promise<void> {
  const seconds = Math.round(days * 86_400);
  const times = ['period_start', 'period_end', 'trial_start', 'trial_end'];
  times.push('cancel_at', 'canceled_at', 'ended_at');
  await platformSql(`update auth.subscription set ${minus(times)} where reference_id = $1::uuid`, [
    tenantId,
    seconds,
  ]);
  const billing = ['past_due_since', 'clock_event_at', 'end_hold_for', 'end_hold_at'];
  await platformSql(
    `update platform.tenant_billing set ${minus([...billing, 'end_hold_until'])}
      where tenant_id = $1::uuid`,
    [tenantId, seconds],
  );
  const noted = ['first_asked_at', 'asked_at', 'answered_at', 'reported_at'];
  noted.push('debt_heard_at', 'paid_at', 'paid_until', 'back_at', 'hold_from', 'now_asked_at');
  await platformSql(
    `update platform.billing_end_checks set ${minus(noted)}
      where stripe_subscription_id = any(array(select jsonb_array_elements_text($1::text::jsonb)))`,
    [JSON.stringify(ids), seconds],
  );
  const wished = ['last_day', 'tried_at', 'set_end', 'set_for', 'asked_end'];
  await platformSql(
    `update platform.billing_end_wishes set ${minus(wished)}
      where stripe_subscription_id = any(array(select jsonb_array_elements_text($1::text::jsonb)))`,
    [JSON.stringify(ids), seconds],
  );
  for (const id of ids) {
    const sub = rig.mock.state.subscriptions.get(id) as Record<string, unknown> | undefined;
    if (!sub) continue;
    subscriptionAged(sub, days);
  }
  for (const invoice of rig.mock.state.invoices.values()) {
    if (!ids.includes(subscriptionOfInvoice(invoice as never) ?? '')) continue;
    for (const { period } of invoice.lines.data) {
      period.start -= seconds;
      period.end -= seconds;
    }
  }
}
