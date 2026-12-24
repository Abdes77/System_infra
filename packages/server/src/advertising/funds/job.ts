/**
 * The jobs of advertising money (track TADY, Q41.518, contract section 10). `advertising.funds`:
 * every 15 minutes it brings the money of a tenant on, whatever died, was lost or came late before
 * it. `advertising.funds-closeout`: once a day the same for a tenant without the feature key, whose
 * runs of the first job the runner leaves out; it finishes and pays back, and charges nothing. Once
 * the key has been away for 7 days it ends collection, so that what is left goes back too.
 *
 * It decides nothing by what it remembers: every phase reads what is to be done, and every function
 * it calls decides again under the lock on `ads_funding`. So two workers at once, a kill at any point
 * and a run too many change nothing in the result.
 *
 * A run starts nothing new after 4 seconds and then goes on in another one, from the first phase:
 * what was synced a moment ago is not due again, so every phase is reached. An error in one item
 * does not stop the others; the run then fails with the class of the error, never its text.
 *
 * Audit volume: one row per sync, try and renewal, and one per run while lead finding holds a refund
 * that is due; one when the key goes, comes back or ends collection; none for a tenant with nothing
 * to do.
 */
import type { TenantDb } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import Stripe from 'stripe';
import { attemptCharge } from './attempt.ts';
import { type FundingRow, lockFunding, readFunding, saveFunding } from './book.ts';
import {
  type ChargeRow,
  inForce,
  monthOf,
  saveCharge,
  unpaidCharges,
  unsettledVoids,
} from './charges.ts';
import { changeFunds, type FundsDeps, fundsActor, fundsOn } from './deps.ts';
import { markVoid } from './invoice.ts';
import { endAfterKeyOff, noteKeyOn } from './key-off.ts';
import { startFundsPort } from './port.ts';
import { beginRefunds } from './refund.ts';
import type { RefundCause } from './refund-rows.ts';
import { makeRenewal } from './renewal.ts';
import { settleOne } from './set-budget.ts';
import { isSpendOpen } from './spend.ts';
import { inDays, windDown } from './stop.ts';
import { syncInvoice } from './sync.ts';

export const FUNDS_JOB = 'advertising.funds';
export const CLOSEOUT_JOB = 'advertising.funds-closeout';
const EVERY_SECONDS = 900;
const CLOSEOUT_EVERY_SECONDS = 86_400;
/** A run starts nothing new after this time. */
const SLICE_MS = 4_000;
const DAY_MS = 86_400_000;
/** An invoice whose reading failed is read again after this time. */
const AGAIN_MS = 15 * 60_000;
/** A first charge nobody paid for so long is given up, and collection ends. */
const ABANDONED_DAYS = 14;

export interface JobDeps extends FundsDeps {
  /** Milliseconds that only go up, for the slice of a run; default: the process's. */
  ticks?: () => number;
}

/** One run for one tenant. */
interface Run {
  db: TenantDb;
  deps: FundsDeps;
  now(): Date;
  /** Whether something new may be started; when not, the run goes on in another one. */
  goesOn(): boolean;
  /** Says that something is left for another run. */
  leave(): void;
  /** Does one thing; what it throws is kept until the end. */
  attempt(work: () => Promise<unknown>): Promise<void>;
  /** The same for each item, as long as the run goes on. */
  each<T>(items: readonly T[], work: (item: T) => Promise<unknown>): Promise<void>;
  end(): JobResult;
}

/** The class of an error; an error of Stripe has it in `type`, its `name` is only `Error`. */
function classOf(error: unknown): string {
  if (error instanceof Stripe.errors.StripeError) return error.type;
  return error instanceof Error ? error.name : 'Error';
}

function beginRun({ job, db, signal }: JobContext, { ticks, ...deps }: JobDeps): Run {
  const clock = ticks ?? (() => performance.now());
  const started = clock();
  let isLeft = false;
  let failure: string | null = null;
  const run: Run = {
    db,
    deps,
    now: () => deps.now?.() ?? new Date(),
    goesOn() {
      if (!signal.aborted && clock() - started < SLICE_MS) return true;
      isLeft = true;
      return false;
    },
    leave() {
      isLeft = true;
    },
    async attempt(work) {
      try {
        await work();
      } catch (error) {
        failure ??= classOf(error);
      }
    },
    async each(items, work) {
      for (const item of items) {
        if (!run.goesOn()) return;
        await run.attempt(() => work(item));
      }
    },
    end() {
      if (failure !== null) throw new Error(`${job}: an item failed (${failure})`);
      return isLeft ? { again: { afterSeconds: 0 } } : undefined;
    },
  };
  return run;
}

// ---- Phase 1: what is unfinished at Stripe ----

const settleVoids = async (run: Run): Promise<void> =>
  run.each(await run.db.read(unsettledVoids), (row) => settleOne(run.db, row, run.deps));

/** Charges whose invoice is read again from time to time. */
interface Watch {
  /** SQL: which charges `c`. */
  which: string;
  /** Only charges made in the last days; null: all. */
  madeWithinDays: number | null;
  /** The time between two readings. */
  everyMs: number;
  /** The most one run reads; null: as many as it has time for. */
  limit: number | null;
}

const UNFINISHED: Watch = {
  which: `(c.state in ('draft', 'open', 'failed') or exists (
    select 1 from tenant.ads_refunds r where r.tenant_id = c.tenant_id and r.charge_id = c.id
      and r.state in ('sending', 'waiting')))`,
  madeWithinDays: null,
  everyMs: 15 * 60_000,
  limit: 10,
};

/** A dispute can come for 120 days after a payment, and a refund be made at Stripe at any time. */
const PAID: Watch = {
  which: `exists (select 1 from tenant.ads_funds f
    where f.tenant_id = c.tenant_id and f.charge_id = c.id and f.kind = 'received')`,
  madeWithinDays: 150,
  everyMs: DAY_MS,
  limit: null,
};

/**
 * Reads an invoice again. One that is gone at Stripe names no tenant and stamps nothing, and one
 * without an answer neither: both are put behind the others here, so that they never hold them up.
 */
async function syncAgain(
  run: Run,
  { id, invoiceId }: { id: string; invoiceId: string },
  { everyMs }: Watch,
): Promise<void> {
  const putOff = (syncedAt: Date) =>
    changeFunds(run.db, fundsActor(), {
      action: 'advertising.funds.sync_put_off',
      apply: async (tx) => {
        await lockFunding(tx);
        await saveCharge(tx, id, { syncedAt });
      },
      audit: () => ({ chargeId: id, invoiceId }),
    });
  let chargeId: string | null;
  try {
    ({ chargeId } = await syncInvoice(invoiceId, run.deps));
  } catch (error) {
    await putOff(new Date(run.now().getTime() - everyMs + AGAIN_MS));
    throw error;
  }
  if (chargeId === null) await putOff(run.now());
}

/** Reads the invoices of a watch that are due, the one read longest ago first. */
async function syncWatched(run: Run, watch: Watch): Promise<void> {
  const { which, madeWithinDays, everyMs, limit } = watch;
  const now = run.now().getTime();
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const due = await run.db.read((tx) =>
    tx.query<{ id: string; invoiceId: string }>(
      `select c.id, c.stripe_invoice_id as "invoiceId" from tenant.ads_charges c
        where c.tenant_id = $1::uuid and c.stripe_invoice_id is not null
          and (c.synced_at is null or c.synced_at <= $2::timestamptz)
          and c.created_at > coalesce($3::timestamptz, '-infinity') and ${which}
        order by c.synced_at nulls first, c.created_at, c.id limit $4::int`,
      [
        tx.tenantId,
        ago(everyMs),
        madeWithinDays === null ? null : ago(madeWithinDays * DAY_MS),
        // One more, which says that something is left.
        limit === null ? null : limit + 1,
      ],
    ),
  );
  if (limit !== null && due.length > limit) run.leave();
  await run.each(due.slice(0, limit ?? undefined), (row) => syncAgain(run, row, watch));
}

async function syncUnfinished(run: Run): Promise<void> {
  await settleVoids(run);
  await syncWatched(run, UNFINISHED);
}

// ---- Phase 2: tries ----

const isAbandoned = ({ purpose, createdAt }: ChargeRow, now: Date): boolean =>
  purpose === 'first' && createdAt.getTime() <= now.getTime() - ABANDONED_DAYS * DAY_MS;

const isDue = ({ nextAt, leaseUntil }: ChargeRow, now: Date): boolean =>
  nextAt !== null && nextAt <= now && (leaseUntil === null || leaseUntil <= now);

/**
 * Ends the unpaid charges of a tenant that is not renewed or has no feature key (`isKeyOff`), and
 * collection with an abandoned one. A `first` that is void without the key can never be paid nor
 * abandoned later, and what an earlier order left would stay for ever: it ends collection too.
 */
async function endUnpaid(run: Run, unpaid: ChargeRow[], isKeyOff = false): Promise<void> {
  const { db, deps } = run;
  // The last look: money that came and was never told of keeps everything going.
  for (const { stripeInvoiceId } of unpaid) {
    if (stripeInvoiceId !== null) await syncInvoice(stripeInvoiceId, deps);
  }
  const now = run.now();
  await changeFunds(db, fundsActor(), {
    action: 'advertising.funds.unpaid_ended',
    apply: async (tx) => {
      const { renew } = await lockFunding(tx);
      const left = await unpaidCharges(tx);
      const ends = (row: ChargeRow) =>
        isAbandoned(row, now) || (isKeyOff && row.purpose === 'first');
      if (renew && left.some(ends)) return windDown(tx, now, 30);
      if (renew && !isKeyOff) return [];
      for (const { id } of left) await markVoid(tx, id, now);
      return [];
    },
    audit: () => ({ chargeIds: unpaid.map(({ id }) => id) }),
    events: (events) => events,
  });
  await deps.at?.('void_marked');
  await settleVoids(run);
}

async function tryDue(run: Run): Promise<void> {
  const { db, deps } = run;
  const now = run.now();
  const { funding, unpaid } = await db.read(async (tx) => ({
    funding: await readFunding(tx),
    unpaid: await unpaidCharges(tx),
  }));
  const isOver = !funding?.renew || unpaid.some((row) => isAbandoned(row, now));
  if (unpaid.length > 0 && isOver) return run.attempt(() => endUnpaid(run, unpaid));
  await run.each(
    unpaid.filter((row) => isDue(row, now)),
    ({ id }) => attemptCharge(db, id, deps),
  );
}

/** In the place of tries when the key is off: nothing may be charged, so nothing stays payable. */
async function voidUnpaid(run: Run): Promise<void> {
  const unpaid = await run.db.read((tx) => unpaidCharges(tx));
  if (unpaid.length > 0) await run.attempt(() => endUnpaid(run, unpaid, true));
}

// ---- The feature key: since when it is away ----

const keyIsBack = ({ db, now }: Run): Promise<void> => noteKeyOn(db, now);

/** Ends collection when the key stays away. What is left is then paid back as after any stop. */
async function endWithoutKey(run: Run): Promise<void> {
  if (!(await endAfterKeyOff(run.db, run.now, run.deps))) return;
  await run.deps.at?.('void_marked');
  await settleVoids(run);
}

// ---- Phase 3: the next month ----

/** Writes the next budget over when its month has begun; until then `inForce` answers it too. */
async function beginNextBudget({ db, now }: Run): Promise<void> {
  const hasBegun = (nextFrom: string | null) => nextFrom !== null && nextFrom <= monthOf(now());
  if (!hasBegun((await db.read(readFunding))?.nextFrom ?? null)) return;
  await changeFunds(db, fundsActor(), {
    action: 'advertising.funds.budget_begun',
    apply: async (tx) => {
      const funding = await lockFunding(tx);
      if (!hasBegun(funding.nextFrom)) return;
      const budgetMinor = inForce(funding, now());
      await saveFunding(tx, { budgetMinor, nextBudgetMinor: null, nextFrom: null });
    },
  });
}

/**
 * Makes the renewal that is due and tries it. When a charge it replaced turns out to be paid, the
 * renewal is void again and is made anew from what is left then; each time one such charge fewer.
 */
async function renew(run: Run): Promise<void> {
  await run.attempt(() => beginNextBudget(run));
  while (run.goesOn()) {
    const made = await makeRenewal(run.db, run.now(), run.deps);
    if (!made) return;
    await settleVoids(run);
    await tryDue(run);
  }
}

// ---- Phase 4: paying back ----

/** Whether the day has come on which what is left goes back. */
const isDueBack = ({ renew, refundAfter }: FundingRow, now: Date): boolean =>
  !renew && refundAfter !== null && refundAfter <= now;

/** A day that a plain stop would not have set is one that was asked for. */
const causeOf = ({ stoppedAt, refundAfter }: FundingRow): RefundCause =>
  stoppedAt && refundAfter && refundAfter < inDays(stoppedAt, 30) ? 'asked' : 'stopped';

/**
 * Pays back what is left of a stopped tenant, once: `beginRefunds` clears `refund_after` with the
 * rows it writes, and what becomes of those is for phase 1 and staff. While spending or lead finding
 * is open the day stays, and the next run asks again. Lead finding closes its month when it is
 * asked, so spending goes first.
 */
async function payBack({ db, deps, now: clock }: Run): Promise<void> {
  const now = clock();
  const due = await db.read(async (tx) => {
    const funding = await readFunding(tx);
    if (!funding || !isDueBack(funding, now)) return null;
    return (await isSpendOpen(tx, now)) ? null : funding;
  });
  if (!due) return;
  const { isShareOpen } = await beginRefunds(db, fundsActor(), causeOf(due), deps);
  if (isShareOpen) return;

  // Still due: nothing could go back. Money that comes later sets a new day.
  const after = await db.read(readFunding);
  if (!after || !isDueBack(after, now)) return;
  await changeFunds(db, fundsActor(), {
    action: 'advertising.funds.nothing_to_refund',
    apply: async (tx) => {
      if (isDueBack(await lockFunding(tx), now)) await saveFunding(tx, { refundAfter: null });
    },
  });
}

// ---- Phase 5: what is paid ----

const syncPaid = (run: Run): Promise<void> => syncWatched(run, PAID);
/**
 * For the job that comes once a day. A run never comes a full day after the reading of the one
 * before it, so with a day between two readings every second run would read nothing.
 */
const syncPaidDaily = (run: Run): Promise<void> =>
  syncWatched(run, { ...PAID, everyMs: DAY_MS / 2 });

// ---- The jobs ----

type Phase = (run: Run) => Promise<void>;
/** In this order. */
const PHASES: readonly Phase[] = [keyIsBack, syncUnfinished, tryDue, renew, payBack, syncPaid];
const CLOSEOUT: readonly Phase[] = [
  syncUnfinished,
  voidUnpaid,
  endWithoutKey,
  payBack,
  syncPaidDaily,
];

async function runPhases(
  ctx: JobContext,
  deps: JobDeps,
  phases: readonly Phase[],
): Promise<JobResult> {
  const run = beginRun(ctx, deps);
  await run.each(phases, (phase) => phase(run));
  return run.end();
}

/** One run for the tenant. One that never used advertising costs one read. */
export async function runFunds(ctx: JobContext, deps: JobDeps = {}): Promise<JobResult> {
  if (!(await ctx.db.read(readFunding))) return;
  // The runner asks too; nothing may be charged by a call that did not come from it.
  if (!(await fundsOn(ctx.tenantId, deps))) return;
  return runPhases(ctx, deps, PHASES);
}

/**
 * One run of the closing job: no try and no renewal. A tenant that never used advertising, or that
 * has the key, costs one read.
 */
export async function runCloseout(ctx: JobContext, deps: JobDeps = {}): Promise<JobResult> {
  if (!(await ctx.db.read(readFunding))) return;
  if (await fundsOn(ctx.tenantId, deps)) return;
  return runPhases(ctx, deps, CLOSEOUT);
}

/** Defines the jobs and their schedules, unless this process knows them already. */
export function registerFundsJobs(): void {
  // The worker makes no app, and what the jobs of advertising call may ask for the port.
  startFundsPort();
  if (jobByName(FUNDS_JOB)) return;
  const job = defineJob({
    name: FUNDS_JOB,
    queue: 'automation',
    feature: 'advertising.funds',
    handler: (ctx) => runFunds(ctx),
  });
  defineSchedule({ name: FUNDS_JOB, job, everySeconds: EVERY_SECONDS });
  const closeout = defineJob({
    name: CLOSEOUT_JOB,
    queue: 'automation',
    // The runner skips a tenant without the job's feature, and these are the tenants meant here.
    feature: 'core',
    handler: (ctx) => runCloseout(ctx),
  });
  defineSchedule({ name: CLOSEOUT_JOB, job: closeout, everySeconds: CLOSEOUT_EVERY_SECONDS });
}
