// The payment of a workspace that staff close and open again (keeper repairs 18). What is asked of Stripe
// is packages/server/src/billing/closing.ts (`endForClosing`, `goOnAfterOpening`); this file puts on record
// that it is asked for, and sees to it that no end of a closing stays on a workspace that is open.
//
//   closing   `tenants.close`: noted (`CLOSING_ASKED`), Stripe, then the workspace is closed. Refused, or a
//             process that dies in between: the workspace is open with an end nobody wants.
//   opening   `tenants.reopen`: noted in the transaction that opens, then Stripe. No answer: the same.
// So an open workspace whose newest note is `CLOSING_ASKED` still has to be looked at. The call does it at
// once (`undoEnds`, `takeEndsBack`), else the hourly part `closingEnds` of the lifecycle tick, until it is done
// and noted (`CLOSING_SETTLED`). It also sets the end again on a closed workspace that is charged although a
// closing asked for it: two people at once and a silent Stripe can leave one. What it takes back is known by the mark at Stripe, never by the note: an end
// that the customer asked for has none. Two alerts watch it:
//
//   billing_closed_charged  critical, tenant  300 s  a closed workspace has a subscription that goes on being
//                                                    charged: closed before this repair or by an older server,
//                                                    or taken up again at Stripe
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
import { closedAndCharged, subscriptionsOver } from '../auth/subscription-end.ts';
import { openStripeSubscriptionIds } from '../auth/tenant-data.ts';
import { type AlertRule, defineAlertRule } from '../fleet/alerts.ts';
import type { LifecyclePartContext, LifecyclePartReport } from './operations.ts';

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

/** After an opening, for the answer: `pending` when Stripe did not answer (the hourly part goes on). */
export async function subscriptionAfterOpening(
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
    return 'pending';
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
 * Closed workspaces that are charged although a closing asked for the end: a taking back that crossed the
 * closing, and could not be put right. Those closed before are for staff (`billing_closed_charged`).
 */
async function closedByUs(tenantIds: readonly string[] | null): Promise<string[]> {
  const ours: string[] = [];
  for (const { tenantId } of await closedAndCharged(authDb('admin'), tenantIds)) {
    if (await newestAsk(tenantId)) ours.push(tenantId);
  }
  return ours;
}

/**
 * Sets the end again on a closed workspace. Opened meanwhile, by a call that saw no end to take back, it must
 * not keep the one set here: it is asked for and taken back, so that a failure is found by the next run.
 */
async function endAgain(tenantId: string): Promise<void> {
  const ids = await openStripeSubscriptionIds(authDb('admin'), tenantId);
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
      ...(await closedByUs(only)).map((tenantId) => ({
        tenantId,
        run: () => endAgain(tenantId),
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

export const closingEnds = createClosingEnds(CLOSING_CALL_MS);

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
