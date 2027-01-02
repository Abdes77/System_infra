// The payment of a workspace that staff close and open again (keeper repairs 18). What is asked of Stripe
// is packages/server/src/billing/closing.ts (`endForClosing`, `goOnAfterOpening`); this file puts on record
// that it is asked for, and sees to it that no end of a closing stays on a workspace that is open.
//
//   closing   `tenants.close`: noted (`CLOSING_ASKED`), Stripe, then the workspace is closed. Refused, or a
//             process that dies in between: the workspace is open with an end nobody wants.
//   opening   `tenants.reopen`: noted in the transaction that opens, then Stripe. No answer: the same.
// So an open workspace whose newest note is `CLOSING_ASKED` still has to be looked at. The call does it at
// once (`undoEnds`, `takeEndsBack`), else the hourly part `closingEnds` of the lifecycle tick, until it is done
// and noted (`CLOSING_SETTLED`). It also sets the end on a closed workspace that is charged: again, where a
// closing asked for it (two people at once and a silent Stripe can leave one), or for the first time, where
// it was closed before closings did that, which is noted then as a closing would (step TUI26S04b). Without
// that it would be charged for ever, and each paid period would put its deletion off. What it takes back is known by the mark at Stripe, never by the note: an end
// that the customer asked for has none. Two alerts watch it:
//
//   billing_closed_charged  critical, tenant  300 s  a closed workspace has a subscription that goes on being
//                                                    charged: until the hourly part set its end, or while
//                                                    Stripe refuses it
//   billing_end_left        warning, tenant  3600 s  an open workspace has had the end of a closing for two
//                                                    hours: it will lose its subscription
//
// The notes are rows of `platform.staff_audit`; no table is added. Tests: test/tenants/close-subscription.test.ts.
import { authDb, platformApi, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { reportableError, throttledReport } from '@erp/jobs';
import {
  createStripeClient,
  type EndedForClosing,
  endForClosing,
  expireOpenCheckout,
  type GoesOn,
  goOnAfterOpening,
  reportError,
} from '@erp/server';
import { scrubError } from '@erp/server/adapters';
import { staffAudit } from '../audit.ts';
import { closedAndCharged, onOfferAfterPlan, subscriptionsOver } from '../auth/subscription-end.ts';
import { openStripeSubscriptionIds } from '../auth/tenant-data.ts';
import { type AlertRule, defineAlertRule } from '../fleet/alerts.ts';
import { hasStripe } from '../revenue/has-stripe.ts';
import { lockTenant } from '../tenant-lock.ts';
import {
  type LifecyclePartContext,
  type LifecyclePartReport,
  type LifecyclePartRun,
  removalBegunSql,
} from './operations.ts';

/** The end of the subscriptions is asked for, or is to be taken back once the workspace is open. */
export const CLOSING_ASKED = 'billing.closing_end';
/** Nothing of a closing is left on the subscriptions of the open workspace. */
export const CLOSING_SETTLED = 'billing.closing_end_settled';

/** How old a note is before the hourly part acts on it: the call that wrote it is over by then. */
export const CLOSING_CALL_MS = 10 * 60_000;
/** How long the hourly part may fail before staff hear of it. */
export const END_LEFT_MS = 2 * 3_600_000;
/** The hourly part starts no further workspace with less time left. */
const STOP_MS = 5_000;

/** A fresh client each time, as a deletion makes one: it reads the environment of the moment. */
const billing = () => ({
  platform: platformApi('admin'),
  db: authDb('admin'),
  stripe: createStripeClient(),
});

/** The newest note that asks for something, whether or not it is settled. */
async function newestAsk(tenantId: string): Promise<string | null> {
  const [ask] = await authDb('admin').query<{ id: string }>(
    `select a.id::text as id from platform.staff_audit a
      where a.target = $1 and a.action = $2 order by a.at desc, a.id desc limit 1`,
    [`tenant:${tenantId}`, CLOSING_ASKED],
  );
  return ask?.id ?? null;
}

/** Whether the newest note asks for something: of an open workspace, that an end of a closing may still stand. */
export async function takingBackOwed(tenantId: string): Promise<boolean> {
  const [last] = await authDb('admin').query<{ action: string }>(
    `select a.action from platform.staff_audit a
      where a.target = $1 and a.action in ($2, $3) order by a.at desc, a.id desc limit 1`,
    [`tenant:${tenantId.toLowerCase()}`, CLOSING_ASKED, CLOSING_SETTLED],
  );
  return last?.action === CLOSING_ASKED;
}

/** Notes `action` for the tenant; `staffId` null: the hourly part. */
async function note(
  action: string,
  tenantId: string,
  staffId: string | null,
  detail: Record<string, unknown>,
  conn?: SqlRunner,
): Promise<void> {
  const id = newId();
  await staffAudit(
    {
      id,
      staffId,
      procedure: action,
      target: `tenant:${tenantId.toLowerCase()}`,
      input: null,
      requestId: id,
      detail,
    },
    conn,
  );
}

/**
 * Before a closing: no payment page can be paid any more, and each subscription ends with its paid period.
 * Throws `ClosingRefused`; then the workspace is not to be closed, and `undoEnds` puts back what was done.
 */
export async function endSubscriptions(
  tenantId: string,
  staffId: string,
): Promise<EndedForClosing & { page: string | null }> {
  const page = await expireOpenCheckout(tenantId, billing());
  const ids = await openStripeSubscriptionIds(authDb('admin'), tenantId);
  if (ids.length === 0) return { ending: [], left: [], page };
  await note(CLOSING_ASKED, tenantId, staffId, { subscriptionIds: ids });
  return { ...(await endForClosing(tenantId, ids, billing())), page };
}

/** In the transaction that opens: the ends of the closing are to be taken back. */
export async function askForTakingBack(
  tx: SqlRunner,
  tenantId: string,
  staffId: string,
): Promise<void> {
  const ids = await openStripeSubscriptionIds(tx, tenantId);
  if (ids.length > 0) await note(CLOSING_ASKED, tenantId, staffId, { subscriptionIds: ids }, tx);
}

/**
 * Takes the ends of a closing back at Stripe and notes that; nothing is noted for a closed workspace, nor when
 * a closing asked anew meanwhile: what that one set may have been set after the look, so it is looked at again.
 */
async function takeEndsBack(tenantId: string, staffId: string | null): Promise<GoesOn> {
  const ids = await openStripeSubscriptionIds(authDb('admin'), tenantId);
  const ask = await newestAsk(tenantId);
  const goes = await goOnAfterOpening(tenantId, ids, billing());
  if (!goes.closed && ask !== null && ask === (await newestAsk(tenantId))) {
    await note(CLOSING_SETTLED, tenantId, staffId, {
      takenBack: goes.takenBack,
      stillEnding: goes.ending,
    });
  }
  return goes;
}

/**
 * After a closing that was refused. What fails here, the hourly part does. It is asked for once more then: a press
 * of the customer after the first note, and before the end was set, was not about the end that stands now.
 */
export async function undoEnds(tenantId: string, staffId: string): Promise<void> {
  try {
    await takeEndsBack(tenantId, staffId);
  } catch (error) {
    console.error('closing: an end is not taken back yet', scrubError(error));
    try {
      const ids = await openStripeSubscriptionIds(authDb('admin'), tenantId);
      if (ids.length > 0) await note(CLOSING_ASKED, tenantId, staffId, { subscriptionIds: ids });
    } catch (other) {
      console.error('closing: the taking back is not noted again', scrubError(other));
    }
  }
}

/** What became of the subscription of a workspace that was opened again; undefined: it never had one. */
export type OpenedSubscription = 'goes_on' | 'ends' | 'ended' | 'pending';

/**
 * After an opening, for the answer: `pending` when Stripe did not answer (the hourly part goes on), but for one
 * that our rows call over: that is no end Stripe could take back. Nothing of a company that is on an offer it took
 * after its plan (migration 6190): what was left behind is asked about at Stripe all the same, and ends nothing.
 */
export async function subscriptionAfterOpening(
  tenantId: string,
  staffId: string,
): Promise<OpenedSubscription | undefined> {
  const became = await afterOpening(tenantId, staffId);
  return became && (await onOfferAfterPlan(authDb('admin'), tenantId)) ? undefined : became;
}

async function afterOpening(
  tenantId: string,
  staffId: string,
): Promise<OpenedSubscription | undefined> {
  try {
    const ids = await openStripeSubscriptionIds(authDb('admin'), tenantId);
    if (ids.length > 0) {
      const goes = await takeEndsBack(tenantId, staffId);
      if (goes.running.length > 0) return 'goes_on';
      if (await subscriptionsOver(authDb('admin'), tenantId)) return 'ended';
      if (goes.ending.length > 0) return 'ends';
    }
  } catch (error) {
    console.error('closing: an end is not taken back yet', scrubError(error));
    return (await subscriptionsOver(authDb('admin'), tenantId)) ? 'ended' : 'pending';
  }
  return (await subscriptionsOver(authDb('admin'), tenantId)) ? 'ended' : undefined;
}

/** The open tenants whose newest note asks for something, for at least `olderThanMs`. */
async function unsettled(
  olderThanMs: number,
  tenantIds: readonly string[] | null,
): Promise<string[]> {
  const rows = await authDb('admin').query<{ id: string }>(
    `select t.id::text as id
       from (select distinct on (a.target) a.target, a.action, a.at
               from platform.staff_audit a
              where a.action in ($1, $2)
              order by a.target, a.at desc, a.id desc) n
       join platform.tenants t on 'tenant:' || t.id::text = n.target
      where n.action = $1 and t.status = 'active'
        and n.at <= now() - make_interval(secs => $3::int)
        and ($4::uuid[] is null or t.id = any($4::uuid[]))
      order by random()`,
    [CLOSING_ASKED, CLOSING_SETTLED, Math.floor(olderThanMs / 1000), tenantIds],
  );
  return rows.map((row) => row.id);
}

/**
 * Closed workspaces that are charged: closed before a closing asked for the end, or a taking back that crossed
 * the closing and could not be put right. Not one whose deletion is past its line: that ends what is left itself.
 */
async function closedButCharged(tenantIds: readonly string[] | null): Promise<string[]> {
  const ids = (await closedAndCharged(authDb('admin'), tenantIds)).map((t) => t.tenantId);
  if (ids.length === 0) return [];
  const going = await authDb('admin').query<{ id: string }>(
    `select distinct o.tenant_id::text as id from platform.tenant_operations o
      where o.tenant_id = any($1::uuid[]) and o.state in ('queued', 'running') and ${removalBegunSql('o')}`,
    [ids],
  );
  const past = new Set(going.map((o) => o.id));
  return ids.filter((id) => !past.has(id));
}

/**
 * Notes that the end is asked for, when no closing did, and only of a tenant that is still closed: under its
 * lock, so that an opening either came first or finds the note and takes the end back. False: nothing to ask.
 */
async function askedFor(tenantId: string, ids: readonly string[]): Promise<boolean> {
  if (await newestAsk(tenantId)) return true;
  return authDb('admin').transaction(async (tx) => {
    const tenant = await lockTenant(tx, tenantId, 'no key update');
    if (tenant?.status !== 'closed') return false;
    await note(CLOSING_ASKED, tenantId, null, { subscriptionIds: [...ids] }, tx);
    return true;
  });
}

/**
 * Sets the end on a closed workspace. Opened meanwhile, by a call that saw no end to take back, it must
 * not keep the one set here: it is asked for and taken back, so that a failure is found by the next run.
 */
async function endWhileClosed(tenantId: string): Promise<void> {
  const ids = await openStripeSubscriptionIds(authDb('admin'), tenantId);
  if (!(await askedFor(tenantId, ids))) return;
  try {
    await endForClosing(tenantId, ids, billing());
  } finally {
    // Also after a failure: the end may have been set all the same.
    if ((await platformApi('admin').tenant_runtime(tenantId))?.status === 'active') {
      await note(CLOSING_ASKED, tenantId, null, { subscriptionIds: ids });
      await takeEndsBack(tenantId, null);
    }
  }
}

/** The hourly part with the age a note must have (tests); the tick's default is `closingEnds`. */
export const createClosingEnds =
  (olderThanMs: number) =>
  async (ctx: LifecyclePartContext): Promise<LifecyclePartReport> => {
    const only = ctx.tenantIds ? [...ctx.tenantIds] : null;
    const work = [
      ...(await closedButCharged(only)).map((tenantId) => ({
        tenantId,
        run: () => endWhileClosed(tenantId),
      })),
      ...(await unsettled(olderThanMs, only)).map((tenantId) => ({
        tenantId,
        run: () => takeEndsBack(tenantId, null),
      })),
    ];
    let units = 0;
    let failed = 0;
    for (const { run } of work) {
      if (ctx.left() < STOP_MS) break;
      try {
        await run();
        units += 1;
      } catch (error) {
        failed += 1;
        const what = 'closing: an end is not taken back';
        console.error(what, scrubError(error));
        throttledReport(reportError, 'lifecycle:closing_ends', reportableError(error, what), {
          requestId: 'lifecycle',
        });
      }
    }
    return { ran: true, units, detail: { waiting: work.length, failed } };
  };

/** A host that cannot ask Stripe does nothing here, and leaves the hour to one that can (T12HS04c). */
export const closingEnds: LifecyclePartRun = Object.assign(createClosingEnds(CLOSING_CALL_MS), {
  ready: () => (hasStripe() ? null : 'no_stripe'),
});

export const BILLING_CLOSED_CHARGED_RULE: AlertRule = defineAlertRule({
  code: 'billing_closed_charged',
  severity: 'critical',
  subjectKind: 'tenant',
  everySeconds: 300,
  params: { tenantId: 'uuid', subscriptions: 'count' },
  async evaluate(ctx) {
    const rows = await closedAndCharged(authDb('admin'), ctx.tenantIds ? [...ctx.tenantIds] : null);
    return rows.map(({ tenantId, subscriptions }) => ({
      key: `billing_closed_charged:${tenantId}`,
      subjectId: tenantId,
      params: { tenantId, subscriptions },
    }));
  },
});

export const billingEndLeftRule = (olderThanMs: number): AlertRule =>
  defineAlertRule({
    code: 'billing_end_left',
    severity: 'warning',
    subjectKind: 'tenant',
    everySeconds: 3600,
    params: { tenantId: 'uuid' },
    async evaluate(ctx) {
      const ids = await unsettled(olderThanMs, ctx.tenantIds ? [...ctx.tenantIds] : null);
      return ids.sort().map((tenantId) => ({
        key: `billing_end_left:${tenantId}`,
        subjectId: tenantId,
        params: { tenantId },
      }));
    },
  });
export const BILLING_END_LEFT_RULE = billingEndLeftRule(END_LEFT_MS);
