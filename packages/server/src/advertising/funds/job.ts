/**
 * The job `advertising.funds` (track TADY, Q41.518, contract section 10): every 15 minutes it brings
 * the advertising money of a tenant on, whatever died, was lost or came late before it.
 *
 * It decides nothing by what it remembers: every phase reads what is to be done, and every function
 * it calls decides again under the lock on `ads_funding`. So two workers at once, a kill at any point
 * and a run too many change nothing in the result.
 *
 * A run starts nothing new after 4 seconds and then goes on in another one, from the first phase:
 * what was synced a moment ago is not due again, so every phase is reached. An error in one item
 * does not stop the others; the run then fails with the class of the error, never its text.
 *
 * Audit volume: one row per sync, try and renewal; none for a tenant with nothing to do.
 */
import type { TenantDb } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import Stripe from 'stripe';
import { attemptCharge } from './attempt.ts';
import { lockFunding, readFunding, saveFunding } from './book.ts';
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
import { startFundsPort } from './port.ts';
import { makeRenewal } from './renewal.ts';
import { settleOne } from './set-budget.ts';
import { windDown } from './stop.ts';
import { syncInvoice } from './sync.ts';

export const FUNDS_JOB = 'advertising.funds';
const EVERY_SECONDS = 900;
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

function beginRun({ db, signal }: JobContext, { ticks, ...deps }: JobDeps): Run {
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
      if (failure !== null) throw new Error(`${FUNDS_JOB}: an item failed (${failure})`);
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

/** Ends the unpaid charges of a tenant that is not renewed, and collection with an abandoned one. */
async function endUnpaid(run: Run, unpaid: ChargeRow[]): Promise<void> {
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
      if (renew) return left.some((row) => isAbandoned(row, now)) ? windDown(tx, now, 30) : [];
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

// ---- Phase 5: what is paid ----

const syncPaid = (run: Run): Promise<void> => syncWatched(run, PAID);

// ---- The job ----

/** In this order. */
const PHASES: readonly ((run: Run) => Promise<void>)[] = [syncUnfinished, tryDue, renew, syncPaid];

/** One run for the tenant. One that never used advertising costs one read. */
export async function runFunds(ctx: JobContext, deps: JobDeps = {}): Promise<JobResult> {
  if (!(await ctx.db.read(readFunding))) return;
  // The runner asks too; nothing may be charged by a call that did not come from it.
  if (!(await fundsOn(ctx.tenantId, deps))) return;
  const run = beginRun(ctx, deps);
  await run.each(PHASES, (phase) => phase(run));
  return run.end();
}

/** Defines the job and its schedule, unless this process knows it already. */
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
}
