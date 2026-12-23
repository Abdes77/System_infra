// Looking again (autobuild/SPEC.md Q45.906): what happened to a payment is found also when the
// event of the provider never came. `lookAgain` is one look at one payment (the job
// `payments.look`), `lookDaily` the net under it (the schedule `payments.daily`); ./jobs.ts
// registers both.
//
// A payment that is `started` always has a next look: a queued job, and its time in `look_at`,
// written in one transaction. A look writes the next one together with its result, so a run that is
// killed or cut leaves the old job or the new one. When a job is lost all the same, `look_at`
// passes and the daily run queues another. Only a payment that is stuck for weeks gets none: it has
// an alarm then.
//
// Whether the tenant still has the feature is not asked: a running payment is worked off
// (Q45.909). Every call to the provider has a budget well below the 20 seconds of a run, so that a
// provider that hangs leaves time to write.
import { platformApi, type Row, TenantBusyError, type TenantWriteTx } from '@erp/db';
import { enqueueJob, type JobContext, type JobResult } from '@erp/jobs';
import { scrubError } from '../adapters/scrub.ts';
import { reportError } from '../middleware/report.ts';
import { refreshAccount } from './accounts.ts';
import { applySnapshot, purposeOf } from './apply.ts';
import { PaymentProviderError } from './errors.ts';
import { PAYMENTS_LOOK_JOB } from './prepare.ts';
import { type PaymentProvider, paymentProvider } from './provider/index.ts';
import { lockPayment, paymentRow, reportPaymentAlarm } from './rows.ts';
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

const tellStuck = ({ tenantId, actor }: JobContext, paymentId: string): Promise<void> =>
  reportPaymentAlarm({
    tenantId,
    paymentId,
    code: 'payment_stuck',
    requestId: actor.requestId,
  });

/** Failures no look may take for its own: no place at the database, or the run was cut. */
const isTheRuns = (ctx: JobContext, error: unknown): boolean =>
  error instanceof TenantBusyError || ctx.signal.aborted;

// ---- the next look ----

/** Milliseconds by the database's clock; `old`: started more than 14 days ago. */
interface Clock {
  now: number;
  expires: number;
  old: boolean;
}

/** What a look came to while the payment stays `started`, and when the next one is; null: none. */
const NEXT_LOOK = {
  /** Nobody opened its address yet. */
  not_opened: ({ expires }) => expires + 5 * MINUTE,
  /** The provider knows no end yet. After the page ended a bank can still take days. */
  open: ({ now, expires, old }) => {
    if (old) return null;
    return now < expires ? Math.min(now + 2 * HOUR, expires + 5 * MINUTE) : now + DAY;
  },
  not_configured: ({ now }) => now + 6 * HOUR,
  failed: ({ now, old }) => (old ? null : now + HOUR),
  /** The same call will be refused again, unless the tenant gives the access back. */
  refused: ({ now, old }) => (old ? null : now + DAY),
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
): Promise<NextLook> {
  const [row] = await tx.query<{ now: Date; expires_at: Date; old: boolean; quiet: boolean }>(
    `select now() as now, expires_at, created_at < now() - interval '14 days' as old,
            alarm_code is null as quiet
       from tenant.payments where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, paymentId],
  );
  if (row === undefined) throw new Error('payments: no such payment');
  const due = NEXT_LOOK[outcome]({
    now: row.now.getTime(),
    expires: row.expires_at.getTime(),
    old: row.old,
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
 * One change of a payment that is `started`, under its lock; false when `apply` found that it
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
        if (row.state !== 'started') throw new Moved();
        return apply(tx, row);
      },
      audit: ({ outcome, payment, next }) => ({
        outcome,
        referenceId: payment.referenceId,
        nextLookAt: next?.at?.toISOString() ?? null,
      }),
      events: ({ outcome, payment }) => {
        const { purpose, referenceId, amountMinor, currency } = payment;
        const topic = outcome === 'expired' ? 'payments.expired' : 'payments.checked';
        return [{ topic, payload: { paymentId, purpose, referenceId, amountMinor, currency } }];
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

/**
 * Ends a payment without a page whose time is over. The provider is not asked: when it made a page
 * all the same (the process was killed before our commit), nobody was sent there.
 */
const giveUp = (ctx: JobContext, paymentId: string) =>
  changed(ctx, paymentId, async (tx, row) => {
    if (row.session_id !== null) throw new Moved();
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
  });

/** Asks the provider and stores what it says; the next look goes into the same transaction. */
async function compare(
  ctx: JobContext,
  provider: PaymentProvider,
  p: { id: string; accountId: string; sessionId: string },
  withNextLook: boolean,
): Promise<void> {
  const { id: paymentId, accountId, sessionId } = p;
  const snapshot = await provider.readPayment({ accountId, sessionId });
  let stuck = false;
  await applySnapshot({
    commit: (change) => ctx.commit(change),
    actor: ctx.actor,
    paymentId,
    snapshot,
    event: null,
    after: async (tx, payment) => {
      if (!withNextLook || payment.state !== 'started') return;
      ({ stuck } = await setNextLook(tx, paymentId, 'open'));
    },
  });
  if (stuck) await tellStuck(ctx, paymentId);
}

async function look(ctx: JobContext, paymentId: string): Promise<void> {
  const [p] = await ctx.db.read((tx) =>
    tx.query<{ state: string; account_id: string; session_id: string | null; over: boolean }>(
      `select state, account_id, session_id, expires_at <= now() as over
         from tenant.payments where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, paymentId],
    ),
  );
  if (p === undefined || p.state !== 'started') return;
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
  await compare(ctx, provider, found, true);
}

/**
 * Looks at one payment of the run's tenant and writes its next look while it is `started`. A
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
}

/** What there is to do: whether a look is overdue, and the payments to compare, oldest first. */
const work = (ctx: JobContext): Promise<{ overdue: boolean; payments: ToCompare[] }> =>
  ctx.db.read(async (tx) => {
    const [overdue] = await tx.query(
      `select 1 from tenant.payments
        where tenant_id = $1::uuid and state = 'started' and look_at < now() - interval '1 hour'
        limit 1`,
      [tx.tenantId],
    );
    const rows = await tx.query<{ id: string; account_id: string; session_id: string }>(
      `select id, account_id, session_id from tenant.payments
        where tenant_id = $1::uuid and session_id is not null
          and created_at > now() - interval '3 days'
          and (looked_at is null
               or looked_at < date_trunc('day', now() at time zone 'utc') at time zone 'utc')
        order by created_at
        limit $2::int`,
      // One more tells that there are more.
      [tx.tenantId, COMPARE_MOST + 1],
    );
    return {
      overdue: overdue !== undefined,
      payments: rows.map((row) => ({
        id: row.id,
        accountId: row.account_id,
        sessionId: row.session_id,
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
              where tenant_id = $1::uuid and state = 'started'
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

/** Notes that a payment was looked at although that failed, so that it is not the next one again. */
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
 * The daily run of a tenant: its account, then looks that are overdue, then its payments of the
 * last three days, whatever their state, each once a day. A slice of each; `again` while there is
 * more. A provider that does not answer fails the run, which the queue repeats (`holdsUpAll`).
 */
export async function lookDaily(ctx: JobContext): Promise<JobResult> {
  const began = performance.now();
  await lookAtAccount(ctx);
  const { overdue, payments } = await work(ctx);

  let more = overdue;
  for (let n = 0; n < OVERDUE_BATCHES && more; n += 1) {
    more = (await reviveOverdue(ctx)) === OVERDUE_BATCH;
  }

  for (const [n, payment] of payments.entries()) {
    const provider = paymentProvider({ budgetMs: COMPARE_BUDGET_MS });
    if (provider === null) break;
    if (n === COMPARE_MOST || performance.now() - began > COMPARE_UNTIL_MS) {
      more = true;
      break;
    }
    try {
      // Its own next look, if it has one, stays as it is.
      await compare(ctx, provider, payment, false);
    } catch (error) {
      if (isTheRuns(ctx, error) || holdsUpAll(ctx, error)) throw error;
      await markLooked(ctx, payment.id);
      await tell(ctx, error, payment.id);
    }
  }
  if (more) return { again: { afterSeconds: 5 } };
}
