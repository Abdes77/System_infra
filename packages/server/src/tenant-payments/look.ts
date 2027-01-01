// Looking again (autobuild/SPEC.md Q45.906): what happened to a payment is found also when the
// event of the provider never came. `lookAgain` is one look at one payment (the job
// `payments.look`), `lookDaily` the net under it (the schedule `payments.daily`); ./jobs.ts
// registers them.
//
// A payment that is open, `started` or `waiting`, always has a next look: a queued job, and its time
// in `look_at`, written in one transaction. A look writes the next one together with its result, so
// a run that is killed or cut leaves the old job or the new one. When a job is lost all the same,
// `look_at` passes and the daily run queues another. Only a payment that is stuck for weeks gets
// none: it has an alarm then.
//
// A refund that is `asked` has a next try in the same way (`sendRefund`, the job
// `payments.refund.send`; ./refunds.ts), however old it is; its `updated_at` is the time of the last
// one. The only end without an answer is an account that will never answer again.
//
// What was given back can fall for weeks after it was given: a bank returns it, and the event of that
// may be lost. So the daily run also compares payments of any age with a refund that is under way,
// or whose last one is less than 30 days old, by anybody.
//
// When the tenant took the platform's access to its account away, the provider refuses every look. An
// open payment then ends a day after the account was closed here: nobody could learn any more that
// it was paid. An account that was only disconnected here is still asked, because it answers.
//
// Whether the tenant still has the feature is not asked: a running payment is worked off
// (Q45.909). Every call to the provider has a budget well below the 20 seconds of a run, so that a
// provider that hangs leaves time to write.
import { platformApi, type Row, type TenantWriteTx } from '@erp/db';
import { enqueueJob, type JobContext, type JobResult } from '@erp/jobs';
import { scrubError } from '../adapters/scrub.ts';
import { waitsForDatabase } from '../hosting/waits.ts';
import { reportError } from '../middleware/report.ts';
import { refreshAccount } from './accounts.ts';
import { applySnapshot, purposeOf, readLook } from './apply.ts';
import { PaymentProviderError } from './errors.ts';
import { PAYMENTS_LOOK_JOB } from './prepare.ts';
import { type PaymentProvider, paymentProvider } from './provider/index.ts';
import {
  ACCOUNT_CLOSED,
  CANCELLED_BY_STAFF,
  isAccountGone,
  leaveToAdmins,
  PAYMENTS_REFUND_JOB,
  resumeRefund,
} from './refunds.ts';
import {
  isOpenState,
  lockPayment,
  OPEN_STATES,
  pageEnd,
  paymentRow,
  reportPaymentAlarm,
} from './rows.ts';
import type { PaymentRow } from './types.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** What one look may take of the provider's time. */
const LOOK_BUDGET_MS = 8_000;

/** The error is told in the log, scrubbed; one that is ours goes to the operators too. */
async function tell(ctx: JobContext, error: unknown, paymentId?: string): Promise<void> {
  const { tenantId, actor } = ctx;
  const ids = JSON.stringify({ tenantId, paymentId, requestId: actor.requestId });
  console.error(`payments look: ${ids}: ${scrubError(error)}`);
  if (error instanceof PaymentProviderError) return;
  try {
    await reportError(error, { requestId: actor.requestId });
  } catch (failure) {
    console.error('payments look: the error could not be sent', scrubError(failure));
  }
}

const tellStuck = (
  { tenantId, actor }: JobContext,
  paymentId: string,
  code: 'payment_stuck' | 'refund_stuck' = 'payment_stuck',
): Promise<void> => reportPaymentAlarm({ tenantId, paymentId, code, requestId: actor.requestId });

/** Failures no look may take for its own: the database lets the tenant in later, or the run was cut. */
const isTheRuns = (ctx: JobContext, error: unknown): boolean =>
  waitsForDatabase(error) || ctx.signal.aborted;

// ---- the next look ----

/**
 * A pay address is over for a payment without a page this long after it stopped making one: longer
 * than an opening that began in time can take (Q45.911). No transaction stays open while the
 * provider is asked, so the opening decides under the lock when it has its answer.
 */
const OPENING_MINUTES = 5;

/** Milliseconds by the database's clock; `old`: started more than 14 days ago. */
interface Clock {
  now: number;
  /** When the pay address stops making a page. */
  payUntil: number;
  /** When the page at the provider ends. */
  expires: number;
  old: boolean;
  /** When a payment ends whose account was closed; null: the account is not. */
  accountEnd: number | null;
}

/** What a look came to while the payment stays open, and when the next one is; null: none. */
const NEXT_LOOK = {
  /** Nobody opened its address yet. */
  not_opened: ({ payUntil }) => payUntil + OPENING_MINUTES * MINUTE,
  /** The provider knows no end yet. After the page ended a bank can still take days. */
  open: ({ now, expires, old }) => {
    if (old) return null;
    return now < expires ? expires + 5 * MINUTE : now + DAY;
  },
  not_configured: ({ now }) => now + 6 * HOUR,
  failed: ({ now, old }) => (old ? null : now + HOUR),
  /** The same call will be refused again, unless the tenant gives the access back. */
  refused: ({ now, old }) => (old ? null : now + DAY),
  /** Refused, and the account was closed less than a day ago. */
  account_closed: ({ now, accountEnd }) => accountEnd ?? now + DAY,
} satisfies Record<string, (clock: Clock) => number | null>;

interface NextLook {
  at: Date | null;
  /** The alarm `payment_stuck` is new: to be told after the commit. */
  stuck: boolean;
}

/** Writes the next look of a payment whose row the transaction has locked: the job and its time. */
async function setNextLook(
  tx: TenantWriteTx,
  paymentId: string,
  outcome: keyof typeof NEXT_LOOK,
  accountEnd: Date | null = null,
): Promise<NextLook> {
  const [row] = await tx.query<{ now: Date; pay_until: Date; old: boolean; quiet: boolean }>(
    `select now() as now, pay_until, created_at < now() - interval '14 days' as old,
            alarm_code is null as quiet
       from tenant.payments where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, paymentId],
  );
  if (row === undefined) throw new Error('payments: no such payment');
  const due = NEXT_LOOK[outcome]({
    now: row.now.getTime(),
    payUntil: row.pay_until.getTime(),
    expires: pageEnd(row.pay_until).getTime(),
    old: row.old,
    accountEnd: accountEnd?.getTime() ?? null,
  });
  const at = due === null ? null : new Date(due);
  const stuck = at === null && row.quiet;
  await tx.query(
    `update tenant.payments
        set look_at = $3::timestamptz, updated_at = now(),
            alarm_code = case when $4::boolean then 'payment_stuck' else alarm_code end
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, paymentId, at, stuck],
  );
  if (at !== null) await enqueueJob(tx, PAYMENTS_LOOK_JOB, { paymentId }, { runAt: at });
  return { at, stuck };
}

// ---- one look ----

/** Takes a change back that has nothing to write any more, so that it leaves no audit row. */
class Moved extends Error {
  constructor() {
    super('the payment moved on meanwhile');
  }
}

interface Written {
  outcome: string;
  payment: PaymentRow;
  next: NextLook | null;
}

/**
 * One change of a payment that is open, under its lock; false when `apply` found that it
 * moved on, and nothing was written.
 */
async function changed(
  ctx: JobContext,
  paymentId: string,
  apply: (tx: TenantWriteTx, row: Row) => Promise<Written>,
): Promise<boolean> {
  let written: Written;
  try {
    written = await ctx.commit<Written>({
      actor: ctx.actor,
      action: 'payments.look',
      object: { kind: 'payment', id: paymentId },
      // Nobody asks for this: the job found the payment in its own tenant.
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const row = await lockPayment(tx, paymentId);
        if (!isOpenState(row.state)) throw new Moved();
        return apply(tx, row);
      },
      audit: ({ outcome, payment, next }) => ({
        outcome,
        referenceId: payment.referenceId,
        nextLookAt: next?.at?.toISOString() ?? null,
      }),
      events: ({ outcome, payment }) => {
        const { purpose, referenceId } = payment;
        const topic = outcome === 'expired' ? 'payments.expired' : 'payments.checked';
        return [{ topic, payload: { paymentId, purpose, referenceId } }];
      },
    });
  } catch (error) {
    if (error instanceof Moved) return false;
    throw error;
  }
  if (written.next?.stuck) await tellStuck(ctx, paymentId);
  return true;
}

/** Writes the next look and nothing else. */
const postpone = (ctx: JobContext, paymentId: string, outcome: keyof typeof NEXT_LOOK) =>
  changed(ctx, paymentId, async (tx, row) => {
    if (outcome === 'not_opened' && row.session_id !== null) throw new Moved();
    return { outcome, payment: paymentRow(row), next: await setNextLook(tx, paymentId, outcome) };
  });

/** Ends the locked payment without money, and lets its purpose know. */
async function expire(tx: TenantWriteTx, paymentId: string): Promise<Written> {
  const [ended] = await tx.query<Row>(
    `update tenant.payments
        set expired_at = now(), state = 'expired', email = null, look_at = null, updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid
      returning *`,
    [tx.tenantId, paymentId],
  );
  if (ended === undefined) throw new Error('payments: the payment was not stored');
  const payment = paymentRow(ended);
  await purposeOf(payment).expired(tx, payment);
  return { outcome: 'expired', payment, next: null };
}

/**
 * Ends a payment without a page whose time is over. The provider is not asked: when it made a page
 * all the same (the process was killed before our commit), nobody was sent there.
 */
const giveUp = (ctx: JobContext, paymentId: string) =>
  changed(ctx, paymentId, async (tx, row) => {
    if (row.session_id !== null) throw new Moved();
    return expire(tx, paymentId);
  });

/**
 * When the open payments of an account end that the provider no longer lets us act on: a day after
 * it was closed here. Null: `error` says something else, or the account is not closed, and then a
 * wrong key of the platform may be the cause.
 */
async function endOfAccount(accountId: string, error: unknown): Promise<Date | null> {
  if (!(error instanceof PaymentProviderError && error.code === 'account_revoked')) return null;
  const account = await platformApi().payment_account_find(accountId);
  return account?.state === 'closed' ? new Date(account.updatedAt.getTime() + DAY) : null;
}

/** Ends an open payment of such an account, or writes that moment as its next look. */
const endWithAccount = (ctx: JobContext, paymentId: string, end: Date) =>
  changed(ctx, paymentId, async (tx, row) => {
    const [now] = await tx.query<{ over: boolean }>('select $1::timestamptz <= now() as over', [
      end,
    ]);
    if (now?.over) return expire(tx, paymentId);
    const next = await setNextLook(tx, paymentId, 'account_closed', end);
    return { outcome: 'account_closed', payment: paymentRow(row), next };
  });

/** Asks the provider and stores what it says; the next look goes into the same transaction. */
async function compare(
  ctx: JobContext,
  provider: PaymentProvider,
  p: { id: string; accountId: string; sessionId: string },
  withNextLook: boolean,
): Promise<void> {
  const { id: paymentId, accountId, sessionId } = p;
  const look = await readLook(ctx.db, provider, { accountId, sessionId });
  let stuck = false;
  await applySnapshot({
    commit: (change) => ctx.commit(change),
    actor: ctx.actor,
    paymentId,
    look,
    event: null,
    after: async (tx, payment) => {
      if (!withNextLook || !isOpenState(payment.state)) return;
      ({ stuck } = await setNextLook(tx, paymentId, 'open'));
    },
  });
  if (stuck) await tellStuck(ctx, paymentId);
}

async function look(ctx: JobContext, paymentId: string): Promise<void> {
  const [p] = await ctx.db.read((tx) =>
    tx.query<{ state: string; account_id: string; session_id: string | null; over: boolean }>(
      `select state, account_id, session_id,
              pay_until + make_interval(mins => $3::int) <= now() as over
         from tenant.payments where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, paymentId, OPENING_MINUTES],
    ),
  );
  if (p === undefined || !isOpenState(p.state)) return;
  if (p.session_id === null) {
    const written = p.over
      ? await giveUp(ctx, paymentId)
      : await postpone(ctx, paymentId, 'not_opened');
    // It was opened or ended between the read and the lock: what is true now decides.
    if (!written) await look(ctx, paymentId);
    return;
  }
  const provider = paymentProvider({ budgetMs: LOOK_BUDGET_MS });
  if (provider === null) {
    await postpone(ctx, paymentId, 'not_configured');
    return;
  }
  const found = { id: paymentId, accountId: p.account_id, sessionId: p.session_id };
  try {
    await compare(ctx, provider, found, true);
  } catch (error) {
    const end = await endOfAccount(p.account_id, error);
    if (end === null) throw error;
    await endWithAccount(ctx, paymentId, end);
  }
}

/**
 * Looks at one payment of the run's tenant and writes its next look while it is open. A
 * failure reaches the queue, which runs the job again; that of the last attempt is told here, and
 * the next look is written instead. Another tenant's id is one that is not there.
 */
export async function lookAgain(ctx: JobContext, paymentId: string): Promise<void> {
  try {
    await look(ctx, paymentId);
  } catch (error) {
    // A run that was cut writes nothing any more, and one without a place is queued again.
    if (!ctx.lastAttempt || isTheRuns(ctx, error)) throw error;
    const refused = error instanceof PaymentProviderError && error.kind === 'refused';
    await postpone(ctx, paymentId, refused ? 'refused' : 'failed');
    await tell(ctx, error, paymentId);
  }
}

// ---- a refund that waits ----

/** What one try to send a refund may take of the provider's time, with both its looks. */
const REFUND_BUDGET_MS = 14_000;
/** A refund that waits longer than this is an alarm, and is tried once a day only. */
const REFUND_OLD = `created_at < now() - interval '7 days'`;

/**
 * Writes the next try of a refund that is `asked`: in an hour, or in a day for an old one, or `now`.
 * True when it is `refund_stuck` from now on. The transaction has locked its payment.
 */
async function setNextTry(
  tx: TenantWriteTx,
  refundId: string,
  { now = false }: { now?: boolean } = {},
): Promise<boolean> {
  const [row] = await tx.query<{ old: boolean; stuck: boolean }>(
    `update tenant.payment_refunds r
        set updated_at = now(),
            error_code = case when before.old then 'refund_stuck' else r.error_code end
       from (select id, ${REFUND_OLD} as old, error_code from tenant.payment_refunds
              where tenant_id = $1::uuid and id = $2::uuid) before
      where r.tenant_id = $1::uuid and r.id = before.id and r.state = 'asked'
        and r.error_code is distinct from $3
      returning before.old, before.old and before.error_code is distinct from 'refund_stuck' as stuck`,
    [tx.tenantId, refundId, ACCOUNT_CLOSED],
  );
  if (row === undefined) throw new Moved();
  const inMs = now ? 0 : row.old ? DAY : HOUR;
  const runAt = new Date(Date.now() + inMs);
  await enqueueJob(tx, PAYMENTS_REFUND_JOB, { refundId }, { runAt });
  return row.stuck;
}

/** Writes the next try and nothing else. */
async function postponeRefund(
  ctx: JobContext,
  r: { refundId: string; paymentId: string },
): Promise<void> {
  const { refundId, paymentId } = r;
  let stuck: boolean;
  try {
    stuck = await ctx.commit<boolean>({
      actor: ctx.actor,
      action: 'payments.refund_postpone',
      object: { kind: 'payment', id: paymentId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await lockPayment(tx, paymentId);
        return setNextTry(tx, refundId);
      },
      audit: () => ({ refundId }),
      events: () => [{ topic: 'payments.checked', payload: { paymentId, refundId } }],
    });
  } catch (error) {
    if (error instanceof Moved) return;
    throw error;
  }
  if (stuck) await tellStuck(ctx, paymentId, 'refund_stuck');
}

/**
 * Staff cancelled the refund while a sender may have been under way (./refunds.ts). Stores what the
 * provider has of the payment now, so that money that left is not missed; it never sends anything.
 */
async function lookForCancelled(
  ctx: JobContext,
  p: { payment_id: string; account_id: string; session_id: string },
): Promise<void> {
  const provider = paymentProvider({ budgetMs: LOOK_BUDGET_MS });
  if (provider === null) return;
  const payment = { id: p.payment_id, accountId: p.account_id, sessionId: p.session_id };
  try {
    await compare(ctx, provider, payment, false);
  } catch (error) {
    if (await isAccountGone(p.account_id, error)) return;
    if (!ctx.lastAttempt || isTheRuns(ctx, error)) throw error;
    await tell(ctx, error, payment.id);
  }
}

/**
 * Carries on with a refund of the run's tenant that is still `asked`: its caller was killed or got
 * no answer. A failure reaches the queue, which runs the job again; that of the last attempt is
 * told here, and the next try is written instead. Another tenant's id is one that is not there.
 * One that staff cancelled is only looked for (`lookForCancelled`).
 */
export async function sendRefund(ctx: JobContext, refundId: string): Promise<void> {
  const [found] = await ctx.db.read((tx) =>
    tx.query<{ payment_id: string; account_id: string; session_id: string; state: string }>(
      `select r.payment_id, r.state, p.account_id, p.session_id from tenant.payment_refunds r
         join tenant.payments p on p.tenant_id = r.tenant_id and p.id = r.payment_id
        where r.tenant_id = $1::uuid and r.id = $2::uuid
          and ((r.state = 'asked' and r.error_code is distinct from $3)
            or (r.state = 'failed' and r.error_code = $4 and r.provider_refund_id is null))`,
      [tx.tenantId, refundId, ACCOUNT_CLOSED, CANCELLED_BY_STAFF],
    ),
  );
  if (found === undefined) return;
  if (found.state !== 'asked') return lookForCancelled(ctx, found);
  const refund = { refundId, paymentId: found.payment_id };
  const provider = paymentProvider({ budgetMs: REFUND_BUDGET_MS });
  if (provider === null) {
    await postponeRefund(ctx, refund);
    return;
  }
  const { db, actor } = ctx;
  const commit: JobContext['commit'] = (change) => ctx.commit(change);
  let stuck = false;
  const stillAsked = async (tx: TenantWriteTx) => {
    stuck = await setNextTry(tx, refundId);
  };
  try {
    await resumeRefund({ db, actor, commit, provider, stillAsked }, refundId);
  } catch (error) {
    if (await isAccountGone(found.account_id, error)) {
      await leaveToAdmins({ actor, commit }, refund);
      return;
    }
    if (!ctx.lastAttempt || isTheRuns(ctx, error)) throw error;
    await postponeRefund(ctx, refund);
    await tell(ctx, error, refund.paymentId);
    return;
  }
  if (stuck) await tellStuck(ctx, refund.paymentId, 'refund_stuck');
}

// ---- once a day ----

const ACCOUNT_BUDGET_MS = 4_000;
const COMPARE_BUDGET_MS = 6_000;
/** No payment is compared after this: the last one still has its budget, and the run its commit. */
const COMPARE_UNTIL_MS = 10_000;
const COMPARE_MOST = 25;
/** Overdue looks: this many in one transaction, which stays short, and this many times a run. */
const OVERDUE_BATCH = 50;
const OVERDUE_BATCHES = 4;

/** Asks what the tenant's account may do. A failure is told, and the run goes on. */
async function lookAtAccount(ctx: JobContext): Promise<void> {
  const account = await platformApi().payment_account_get(ctx.tenantId);
  if (account === null || account.state === 'closed') return;
  const provider = paymentProvider({ budgetMs: ACCOUNT_BUDGET_MS });
  if (provider === null) return;
  try {
    await refreshAccount(ctx.tenantId, account.accountId, { provider });
  } catch (error) {
    await tell(ctx, error);
  }
}

interface ToCompare {
  id: string;
  accountId: string;
  sessionId: string;
  open: boolean;
}

/** Refunds `r` of payments `p` that wait although their next try is an hour late. */
const OVERDUE_REFUNDS = `tenant.payment_refunds r
         join tenant.payments p on p.tenant_id = r.tenant_id and p.id = r.payment_id
        where r.tenant_id = $1::uuid and r.state = 'asked'
          and r.error_code is distinct from '${ACCOUNT_CLOSED}'
          and r.updated_at < now() - case when r.${REFUND_OLD} then interval '25 hours'
                                          else interval '2 hours' end`;

interface DailyWork {
  overdue: boolean;
  overdueRefunds: boolean;
  payments: ToCompare[];
}

/**
 * What there is to do: whether a look or a refund is overdue, and the payments to compare, oldest
 * first: those of the last three days, and those of any age whose refunds may still change. Each part
 * of the choice has its index (4531, 4533).
 */
const work = (ctx: JobContext): Promise<DailyWork> =>
  ctx.db.read(async (tx) => {
    const [overdue] = await tx.query(
      `select 1 from tenant.payments
        where tenant_id = $1::uuid and ${OPEN_STATES} and look_at < now() - interval '1 hour'
        limit 1`,
      [tx.tenantId],
    );
    const [overdueRefund] = await tx.query(`select 1 from ${OVERDUE_REFUNDS} limit 1`, [
      tx.tenantId,
    ]);
    const rows = await tx.query<{
      id: string;
      account_id: string;
      session_id: string;
      state: string;
    }>(
      `select id, account_id, session_id, state from tenant.payments
        where tenant_id = $1::uuid and session_id is not null
          and id in (
            select id from tenant.payments
             where tenant_id = $1::uuid and session_id is not null
               and created_at > now() - interval '3 days'
            union
            select id from tenant.payments where tenant_id = $1::uuid and refund_pending
            union
            select id from tenant.payments
             where tenant_id = $1::uuid and refunded_at > now() - interval '30 days'
            union
            select payment_id from tenant.payment_refunds
             where tenant_id = $1::uuid and updated_at > now() - interval '3 days')
          and (looked_at is null
               or looked_at < date_trunc('day', now() at time zone 'utc') at time zone 'utc')
        order by created_at
        limit $2::int`,
      // One more tells that there are more.
      [tx.tenantId, COMPARE_MOST + 1],
    );
    return {
      overdue: overdue !== undefined,
      overdueRefunds: overdueRefund !== undefined,
      payments: rows.map((row) => ({
        id: row.id,
        accountId: row.account_id,
        sessionId: row.session_id,
        open: isOpenState(row.state),
      })),
    };
  });

/**
 * A next look now for payments whose own is an hour late: its job failed for good, was cut or got
 * lost. A payment of more than 15 days gets the alarm instead. Answers how many there were. One
 * that is locked at this moment is being worked on.
 */
async function reviveOverdue(ctx: JobContext): Promise<number> {
  interface Revived {
    count: number;
    stuck: string[];
  }
  let revived: Revived;
  try {
    revived = await ctx.commit<Revived>({
      actor: ctx.actor,
      action: 'payments.revive',
      object: { kind: 'payments', id: ctx.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const rows = await tx.query<{ id: string; look_at: Date | null; stuck: boolean }>(
          `with due as (
             select id, created_at < now() - interval '15 days' as old, alarm_code is null as quiet
               from tenant.payments
              where tenant_id = $1::uuid and ${OPEN_STATES}
                and look_at < now() - interval '1 hour'
              order by look_at
              limit $2::int
                for no key update skip locked)
           update tenant.payments p
              set look_at = case when not due.old then date_trunc('milliseconds', now()) end,
                  alarm_code = case when due.old and due.quiet then 'payment_stuck'
                                    else p.alarm_code end,
                  updated_at = now()
             from due
            where p.tenant_id = $1::uuid and p.id = due.id
            returning p.id, p.look_at, due.old and due.quiet as stuck`,
          [tx.tenantId, OVERDUE_BATCH],
        );
        if (rows.length === 0) throw new Moved();
        for (const { id, look_at: runAt } of rows) {
          if (runAt !== null) await enqueueJob(tx, PAYMENTS_LOOK_JOB, { paymentId: id }, { runAt });
        }
        return { count: rows.length, stuck: rows.filter((r) => r.stuck).map((r) => r.id) };
      },
      audit: ({ count, stuck }) => ({ count, stuck: stuck.length }),
      events: ({ count, stuck }) => [
        { topic: 'payments.revived', payload: { count, stuck: stuck.length } },
      ],
    });
  } catch (error) {
    if (error instanceof Moved) return 0;
    throw error;
  }
  for (const paymentId of revived.stuck) await tellStuck(ctx, paymentId);
  return revived.count;
}

/**
 * A next try now for refunds whose own is late: its job failed for good, was cut or got lost. One
 * of more than 7 days gets the alarm too. Answers how many there were. The payment is locked
 * first, as everywhere, and one that is locked at this moment is being worked on.
 */
async function reviveRefunds(ctx: JobContext): Promise<number> {
  interface Revived {
    count: number;
    stuck: string[];
  }
  let revived: Revived;
  try {
    revived = await ctx.commit<Revived>({
      actor: ctx.actor,
      action: 'payments.revive_refunds',
      object: { kind: 'payments', id: ctx.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const rows = await tx.query<{ id: string; payment_id: string }>(
          `select r.id, r.payment_id from ${OVERDUE_REFUNDS}
            order by r.updated_at
            limit $2::int
              for no key update of p skip locked`,
          [tx.tenantId, OVERDUE_BATCH],
        );
        const stuck: string[] = [];
        let count = 0;
        for (const { id: refundId, payment_id: paymentId } of rows) {
          try {
            if (await setNextTry(tx, refundId, { now: true })) stuck.push(paymentId);
            count += 1;
          } catch (error) {
            // It was settled just before the lock.
            if (!(error instanceof Moved)) throw error;
          }
        }
        if (count === 0) throw new Moved();
        return { count, stuck };
      },
      audit: ({ count, stuck }) => ({ count, stuck: stuck.length }),
      events: ({ count, stuck }) => [
        { topic: 'payments.revived', payload: { count, stuck: stuck.length } },
      ],
    });
  } catch (error) {
    if (error instanceof Moved) return 0;
    throw error;
  }
  for (const paymentId of revived.stuck) await tellStuck(ctx, paymentId, 'refund_stuck');
  return revived.count;
}

/**
 * Notes that a look was tried although it failed, so that the payment is not the next one again. It
 * learned nothing: `merged_look_at` stays, or a look that began before it would count as an old one.
 */
const markLooked = (ctx: JobContext, paymentId: string) =>
  ctx.commit({
    actor: ctx.actor,
    action: 'payments.look',
    object: { kind: 'payment', id: paymentId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) =>
      tx.query(
        `update tenant.payments set looked_at = now(), updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, paymentId],
      ),
    audit: () => ({ outcome: 'failed' }),
    events: () => [{ topic: 'payments.checked', payload: { paymentId } }],
  });

/**
 * The provider did not answer, so the others are not asked either and the queue repeats the run.
 * An answer that cannot be read may come back for one payment every time: after the last attempt
 * it is that payment's own failure, or no younger one would be compared while it is there.
 */
const holdsUpAll = (ctx: JobContext, error: unknown): boolean =>
  error instanceof PaymentProviderError &&
  error.kind === 'unavailable' &&
  !(ctx.lastAttempt && error.code === 'bad_answer');

/**
 * The daily comparison of a payment. Its own next look, if it has one, stays as it is; one whose
 * account was closed for a day ends here too.
 */
async function compareOnce(
  ctx: JobContext,
  provider: PaymentProvider,
  payment: ToCompare,
): Promise<void> {
  try {
    await compare(ctx, provider, payment, false);
  } catch (error) {
    const end = payment.open ? await endOfAccount(payment.accountId, error) : null;
    if (end === null || end.getTime() > Date.now()) throw error;
    await endWithAccount(ctx, payment.id, end);
  }
}

/**
 * The daily run of a tenant: its account, then looks and refunds that are overdue, then its payments
 * of the last three days, whatever their state, and those whose refunds may still change, each once
 * a day. A slice of each; `again` while there is more. A provider that does not answer fails the
 * run, which the queue repeats (`holdsUpAll`).
 */
export async function lookDaily(ctx: JobContext): Promise<JobResult> {
  const began = performance.now();
  await lookAtAccount(ctx);
  const { overdue, overdueRefunds, payments } = await work(ctx);

  /** Slice after slice; whether there may be more than this run took. */
  const revive = async (slice: (ctx: JobContext) => Promise<number>): Promise<boolean> => {
    for (let n = 0; n < OVERDUE_BATCHES; n += 1) {
      if ((await slice(ctx)) < OVERDUE_BATCH) return false;
    }
    return true;
  };
  let more = overdue && (await revive(reviveOverdue));
  if (overdueRefunds && (await revive(reviveRefunds))) more = true;

  for (const [n, payment] of payments.entries()) {
    const provider = paymentProvider({ budgetMs: COMPARE_BUDGET_MS });
    if (provider === null) break;
    if (n === COMPARE_MOST || performance.now() - began > COMPARE_UNTIL_MS) {
      more = true;
      break;
    }
    try {
      await compareOnce(ctx, provider, payment);
    } catch (error) {
      if (isTheRuns(ctx, error) || holdsUpAll(ctx, error)) throw error;
      await markLooked(ctx, payment.id);
      await tell(ctx, error, payment.id);
    }
  }
  if (more) return { again: { afterSeconds: 5 } };
}
