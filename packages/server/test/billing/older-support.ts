// Helpers of the tests about an older `unpaid` subscription that holds a debt beside the one a workspace runs on
// (`end-refused.test.ts`, `end-follows.test.ts`, `end-stories.test.ts`; autobuild/SPEC.md D17 and D18): the workspace, the sweep
// narrowed to it, and a Stripe client whose calls a test replaces or counts.
import { type PlatformApi, platformApi } from '@erp/db';
import type Stripe from 'stripe';
import { expect, vi } from 'vitest';
import { askAboutEnds } from '../../src/billing/ask-end.ts';
import { stripeClient, subscriptionFields } from '../../src/billing/index.ts';
import { saveSubscription } from '../../src/billing/store.ts';
import type { Budget } from '../../src/cron.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import { FULL_BUDGET, narrowedPlatform, platformSql } from './advance-support.ts';
import { atStripe, clockOf, DAY, daysPass, stateOf } from './ended-support.ts';
import { auditOf } from './once-support.ts';
import { type BillingRig, paidTenant } from './support.ts';

export const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});
export const noAnswer = () =>
  new (stripeClient().errors.StripeConnectionError)({
    message: 'no answer',
    type: 'api_error',
  } as never);
export const saysNo = () =>
  new (stripeClient().errors.StripeInvalidRequestError)({
    message: 'no',
    type: 'invalid_request_error',
    statusCode: 400,
  } as never);

type Call = 'update' | 'retrieve' | 'cancel';
/** Replaces one call of the shared Stripe client; `real` makes it. */
export function onStripe(
  which: Call,
  instead: (real: () => Promise<unknown>, id: string) => unknown,
) {
  const { subscriptions } = stripeClient();
  const real = (subscriptions[which] as (...args: unknown[]) => Promise<unknown>).bind(
    subscriptions,
  );
  return vi
    .spyOn(subscriptions, which)
    .mockImplementation(((...args: unknown[]) =>
      instead(() => real(...args), String(args[0]))) as never);
}
/** The requests about one subscription that Stripe gets while `work` runs. */
export async function requests(id: string, work: () => Promise<unknown>) {
  const { subscriptions } = stripeClient();
  const spies = [vi.spyOn(subscriptions, 'retrieve'), vi.spyOn(subscriptions, 'update')];
  const counts = () => spies.map((s) => s.mock.calls.filter(([of]) => of === id).length);
  const before = counts();
  await work();
  const [retrieve = 0, update = 0] = counts().map((n, i) => n - (before[i] ?? 0));
  return { retrieve, update };
}

export interface Sweep {
  platform?: Partial<PlatformApi>;
  stripe?: Stripe;
  budget?: Budget;
  report?: (error: unknown) => void;
}
/** One run of the billing sweep's questions to Stripe, for the workspaces `own` alone. */
export const sweep = (own: string[], how: Sweep = {}) =>
  askAboutEnds(how.budget ?? FULL_BUDGET, {
    api: { ...narrowedPlatform(own), job_cursor_get: async () => null, ...how.platform },
    deps: { stripe: how.stripe ?? stripeClient(), report: how.report ?? (() => {}) },
    now: () => new Date(),
  });

/**
 * A workspace that pays for one subscription and is shut for the debt of an older `unpaid` one, whose payment
 * failed 40 days ago. `all` gets its id. `days`: the one that runs began so much earlier than the period of the
 * older one, whose own then ends so long after the last paid day.
 */
export async function owing(rig: BillingRig, all: string[], days = 0) {
  const t = await paidTenant(rig, 2);
  all.push(t.tenantId);
  const owner = await signInAs(t.ownerEmail, t.host);
  const id = t.subscriptionId;
  const old = `sub_${unique('older')}`;
  const ids = [id, old];
  if (days) await daysPass(rig, t.tenantId, [id], days);
  const sub = structuredClone(atStripe(rig, id));
  Object.assign(sub, { id: old, latest_invoice: null });
  Object.assign(sub.items.data[0] ?? {}, { id: `si_${old}` });
  rig.mock.state.subscriptions.set(old, sub);
  await rig.hold(() => rig.mock.renew(old, 'failed'));
  rig.held.splice(0);
  sub.status = 'unpaid';
  await saveSubscription(t.tenantId, 'standard', subscriptionFields(sub as never));
  await platformApi('migrator').billing_set_past_due(t.tenantId, new Date(Date.now() - 40 * DAY));
  const call = (procedure: string, input?: unknown) =>
    testApp().as(owner, t.host).call(procedure, input);
  const status = async () => (await call('billing.status')).data as Record<string, unknown>;
  const day = (await status()).cancelEndsAt as string;
  const own = [t.tenantId];
  const rows = async (action: string) =>
    (await auditOf(t.tenantId))
      .filter((r) => r.action === action)
      .map((r) => (r.detail as { subscriptionIds: string[] }).subscriptionIds.join())
      .sort();
  return {
    ...t,
    id,
    old,
    ids,
    day,
    call,
    status,
    cancel: () => call('billing.cancel', { endsAt: day }),
    resume: () => call('billing.resume'),
    passes: (n: number) => daysPass(rig, t.tenantId, ids, n),
    sweep: (how?: Sweep) => sweep(own, how),
    alerts: () =>
      platformSql(
        `select id::text as id, code, severity, subject_id, params, resolved_at is not null as resolved
           from platform.alerts where key = $1 order by first_seen_at`,
        [`billing_end_refused:${old}`],
      ),
    /** The end of the older one is still wished for: none that Stripe has is on record. */
    wish: async () =>
      (
        await platformSql(
          `select last_day, under_way from platform.billing_end_wishes
            where stripe_subscription_id = $1 and (under_way or set_end is null)`,
          [old],
        )
      )[0] ?? null,
    /** The subscriptions each audit row of a cancellation names, and of one that was taken back. */
    onRecord: () => rows('billing.cancel'),
    takenBack: () => rows('billing.resume'),
  };
}
export type Owing = Awaited<ReturnType<typeof owing>>;

/** The answers of Stripe about the older one are lost, from the first request to change it on. */
export function silent(rig: BillingRig, ws: { old: string }, did: boolean) {
  quiet();
  let asked = false;
  const spies = [
    onStripe('update', async (real, id) => {
      if (id !== ws.old) return real();
      asked = true;
      if (did) await rig.hold(real);
      throw noAnswer();
    }),
    onStripe('retrieve', (real, id) =>
      id === ws.old && asked ? Promise.reject(noAnswer()) : real(),
    ),
  ];
  return () => {
    for (const spy of spies) spy.mockRestore();
  };
}

/**
 * At Stripe an `unpaid` one goes on from period to period, and the last one is as short as its end makes it: the
 * stand-in starts none by itself.
 */
export function lastPeriod(rig: BillingRig, id: string) {
  const [item] = atStripe(rig, id).items.data;
  const { cancel_at: end } = atStripe(rig, id);
  const was = item?.current_period_end ?? 0;
  if (item && end && was < Date.now() / 1000 && end > was) {
    Object.assign(item, { current_period_start: was, current_period_end: end });
  }
}

/** The debt is owed as before. */
export async function isOwed(ws: Owing) {
  expect(await clockOf(ws.tenantId)).not.toBeNull();
  expect(await stateOf(ws.tenantId)).toMatchObject({ stage: 'shut' });
  expect(await ws.status()).toMatchObject({ pastDueSince: expect.any(String) });
}

/** Removes what the workspaces of a file left that a sweep of another file would find. */
export async function forget(all: string[]): Promise<void> {
  const ids = [JSON.stringify(all)];
  const mine = 'any(array(select jsonb_array_elements_text($1::text::jsonb)))';
  await platformSql(`delete from platform.alerts where subject_id = ${mine}`, ids);
  await platformSql(
    `delete from platform.billing_end_wishes w using auth.subscription s
      where s.stripe_subscription_id = w.stripe_subscription_id and s.reference_id::text = ${mine}`,
    ids,
  );
  await platformSql(`delete from auth.subscription where reference_id::text = ${mine}`, ids);
}
