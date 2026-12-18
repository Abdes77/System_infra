// The rollout tick (track T11E, docs/design/part-11.md 2.9 and 2.23, autobuild/steps/T11E-contract.md
// section 5): the background work of rollouts in bounded ticks. The admin cron route runs one after
// the fleet tick (at most ROLLOUT_CRON_BUDGET_MS) and the staff worker one every 30 seconds
// (`startFleetTicks` with ROLLOUT_WORKER_EVERY_MS and ROLLOUT_WORKER_BUDGET_MS).
//
// Order of a tick: the rule slot (the alert `rollout_paused`, T11ES02 adds it at the marked place);
// then each rollout with work, oldest `created_at` first, while at least ROLLOUT_MIN_LEFT_MS of the
// budget is left: the rollout is leased in one statement (`lease_until`, the holder in `cursor`), its
// units run (planning pages here; T11ES02 adds the `running` units: recheck, apply batches, wave end
// and gate), and the lease is released by its holder only. A lease another process holds is skipped,
// never waited for; a lease past its time is taken over, and the old holder can then write nothing
// (every write of a unit checks the holder). A unit that throws is reported by a code, its lease is
// released and the tick goes on with the next rollout. No session advisory lock is taken and no
// tenant is set on a pooled connection.
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { reportableError, throttledReport } from '@erp/jobs';
import { reportError } from '@erp/server';
import { FLEET_STOP_MARGIN_MS, fleetErrorCode } from '../tick.ts';
import { type GateReason, planRolloutPage, type RolloutState } from './plan.ts';

/** The most the admin cron route gives the rollout tick. */
export const ROLLOUT_CRON_BUDGET_MS = 8_000;
export const ROLLOUT_WORKER_EVERY_MS = 30_000;
export const ROLLOUT_WORKER_BUDGET_MS = 20_000;
/** No rollout is leased and no planning page or apply batch starts with less than this left. */
export const ROLLOUT_MIN_LEFT_MS = 5_000;
/** A lease lasts the tick's budget and this much more, so a tick never outlives its own lease. */
export const ROLLOUT_LEASE_EXTRA_MS = 60_000;

export interface RolloutTickOptions {
  budgetMs: number;
  /** Default `new Date()`; every "is it due" and lease decision uses it. */
  now?: Date;
  /** Milliseconds for the budget; default `performance.now`. */
  clock?: () => number;
  /** Default `rollouts`: the cursor of the rule slot (T11ES02). */
  cursorPrefix?: string;
  /** Seam: only these rollouts (tests, the KF3 harness). */
  rolloutIds?: readonly string[];
}

/** What a tick did to one rollout; counts of this tick only. */
export interface RolloutTickReport {
  /** The rollout's state when the tick let go of it. */
  state: RolloutState;
  planned: number;
  applied: number;
  failed: number;
  gate?: 'ok' | GateReason;
}

export interface RolloutTickSummary {
  /** By rollout id: the rollouts this tick leased. */
  rollouts: Record<string, RolloutTickReport>;
  /** Work was left because less than ROLLOUT_MIN_LEFT_MS was free. */
  stoppedEarly: boolean;
  elapsedMs: number;
  /** Codes only (`<unit>:<code>`), never a message or a tenant value. */
  errors: string[];
}

/** What the units of a tick see. */
export interface RolloutTickContext {
  now: Date;
  /** Milliseconds of the budget still free. */
  left(): number;
  /** This tick's lease holder (one `newId()` per tick). */
  holder: string;
  cursorPrefix: string;
}

/** A rollout as the lease statement returns it. */
export interface LeasedRollout {
  id: string;
  state: RolloutState;
}

/** What a unit reports; `stoppedForBudget` when it left work for want of time. */
interface UnitReport {
  state: RolloutState;
  planned: number;
  applied: number;
  failed: number;
  gate?: 'ok' | GateReason;
  stoppedForBudget: boolean;
}

/** The work of a leased rollout in one state; it runs only while its holder holds the lease. */
type RolloutUnit = (
  rollout: LeasedRollout,
  ctx: RolloutTickContext,
  report: UnitReport,
) => Promise<void>;

const db = (): SqlRunner => authDb('admin');

// ---- the lease (shared with the recheck of T11ES02 and the rollback of T11ES02b) ----

/**
 * Leases the rollout for `holder` until `now + leaseMs`, in one statement, when it is in one of
 * `states` and its lease is free or past its time (by `now`). Answers the leased rollout, or null
 * when another holder has it or its state does not fit: the caller skips it, never waits.
 */
export async function leaseRollout(
  rolloutId: string,
  holder: string,
  opts: { now: Date; leaseMs: number; states: readonly RolloutState[] },
): Promise<LeasedRollout | null> {
  const [row] = await db().query<{ id: string; state: string }>(
    `update platform.rollouts
        set lease_until = $2::timestamptz + ($3::bigint * interval '1 millisecond'),
            cursor = jsonb_set(cursor, '{holder}', to_jsonb($4::text))
      where id = $1::uuid and state = any($5::text[])
        and (lease_until is null or lease_until < $2::timestamptz)
      returning id::text as id, state`,
    [
      rolloutId,
      opts.now.toISOString(),
      Math.max(0, Math.ceil(opts.leaseMs)),
      holder,
      [...opts.states],
    ],
  );
  return row ? { id: row.id, state: row.state as RolloutState } : null;
}

/**
 * Releases the rollout's lease when `holder` has it, in one statement; answers the rollout's state
 * then, or null when the holder had lost it (nothing is written).
 */
export async function releaseRollout(
  rolloutId: string,
  holder: string,
): Promise<RolloutState | null> {
  const [row] = await db().query<{ state: string }>(
    `update platform.rollouts
        set lease_until = null, cursor = cursor - 'holder'
      where id = $1::uuid and cursor ->> 'holder' = $2::text
      returning state`,
    [rolloutId, holder],
  );
  return row ? (row.state as RolloutState) : null;
}

/** The rollout's planning position and holder, to tell a page that moved nothing. */
async function planPosition(
  rolloutId: string,
): Promise<{ after: string | null; holder: string | null; state: RolloutState } | null> {
  const [row] = await db().query<{ after: string | null; holder: string | null; state: string }>(
    `select cursor -> 'plan' ->> 'after' as after, cursor ->> 'holder' as holder, state
       from platform.rollouts where id = $1::uuid`,
    [rolloutId],
  );
  return row
    ? { after: row.after ?? null, holder: row.holder ?? null, state: row.state as RolloutState }
    : null;
}

// ---- the units ----

/**
 * Planning (contract section 3): pages of `planRolloutPage` under the lease until a page answers
 * `finished` or less than ROLLOUT_MIN_LEFT_MS is left. A candidate starts only while more than
 * FLEET_STOP_MARGIN_MS is left, so the page's write and the release still fit. A page that wrote
 * nothing and moved nothing (the lease was lost, or no candidate started) ends the unit.
 */
const planningUnit: RolloutUnit = async (rollout, ctx, report) => {
  const left = () => ctx.left() - FLEET_STOP_MARGIN_MS;
  let before = (await planPosition(rollout.id))?.after ?? null;
  for (;;) {
    if (ctx.left() < ROLLOUT_MIN_LEFT_MS) {
      report.stoppedForBudget = true;
      return;
    }
    const page = await planRolloutPage(rollout.id, { now: ctx.now, holder: ctx.holder, left });
    report.planned += page.planned;
    if (page.finished) return;
    if (page.planned + page.blocked + page.skipped > 0) continue;
    // Nothing written: did the cursor move (candidates without a row), or is the page stuck?
    const position = await planPosition(rollout.id);
    if (!position || position.holder !== ctx.holder || position.state !== 'planning') return;
    if (position.after === before) {
      report.stoppedForBudget = ctx.left() - FLEET_STOP_MARGIN_MS <= 0;
      return;
    }
    before = position.after;
  }
};

/**
 * The units by the state a rollout is leased in. T11ES02 adds `running` (recheck, apply batches,
 * wave end and gate) and the recheck of `paused`/`cancelled` rollouts with an `applying` target
 * (and widens `ROLLOUTS_SQL` for them).
 */
const UNITS: Partial<Record<RolloutState, { name: string; run: RolloutUnit }>> = {
  planning: { name: 'plan', run: planningUnit },
};

const TICK_STATES = Object.keys(UNITS) as RolloutState[];

/** The rollouts with work, oldest first; the lease decides again for each. */
const ROLLOUTS_SQL = `
select id::text as id
  from platform.rollouts
 where state = any($1::text[])
   and ($2::uuid[] is null or id = any($2::uuid[]))
   and (lease_until is null or lease_until < $3::timestamptz)
 order by created_at, id`;

const reportRolloutError = (error: unknown, info: { requestId: string }) =>
  Promise.resolve(reportError(error, info)).then(() => undefined);

function noteError(summary: RolloutTickSummary, unit: string, error: unknown): string {
  const code = `${unit}:${fleetErrorCode(error)}`;
  summary.errors.push(code);
  console.error(`rollout tick: ${unit} failed ${code}`);
  throttledReport(
    reportRolloutError,
    `rollouts:${unit}`,
    reportableError(error, `rollout tick: ${unit} failed`),
    { requestId: 'rollouts' },
  );
  return code;
}

// ---- the tick ----

/** One tick of `budgetMs`; see the top of this file. It never throws. */
export async function runRolloutTick(options: RolloutTickOptions): Promise<RolloutTickSummary> {
  const clock = options.clock ?? (() => performance.now());
  const started = clock();
  const budget = Number.isFinite(options.budgetMs) ? Math.max(0, options.budgetMs) : 0;
  const ctx: RolloutTickContext = {
    now: options.now ?? new Date(),
    left: () => budget - (clock() - started),
    holder: newId(),
    cursorPrefix: options.cursorPrefix ?? 'rollouts',
  };
  const summary: RolloutTickSummary = {
    rollouts: {},
    stoppedEarly: false,
    elapsedMs: 0,
    errors: [],
  };
  const finish = (): RolloutTickSummary => {
    summary.elapsedMs = Math.max(0, clock() - started);
    return summary;
  };

  // The rule slot (the alert `rollout_paused`, contract section 4): T11ES02 adds it here.

  let ids: string[];
  try {
    const rows = await db().query<{ id: string }>(ROLLOUTS_SQL, [
      TICK_STATES,
      options.rolloutIds ? [...options.rolloutIds] : null,
      ctx.now.toISOString(),
    ]);
    ids = rows.map((r) => r.id);
  } catch (error) {
    noteError(summary, 'list', error);
    return finish();
  }

  for (const id of ids) {
    if (ctx.left() < ROLLOUT_MIN_LEFT_MS) {
      summary.stoppedEarly = true;
      break;
    }
    let leased: LeasedRollout | null;
    try {
      leased = await leaseRollout(id, ctx.holder, {
        now: ctx.now,
        leaseMs: budget + ROLLOUT_LEASE_EXTRA_MS,
        states: TICK_STATES,
      });
    } catch (error) {
      noteError(summary, 'lease', error);
      continue;
    }
    // Taken by another process since the list was read: skipped, never waited for.
    if (!leased) continue;
    const unit = UNITS[leased.state];
    const report: UnitReport = {
      state: leased.state,
      planned: 0,
      applied: 0,
      failed: 0,
      stoppedForBudget: false,
    };
    if (unit) {
      try {
        await unit.run(leased, ctx, report);
      } catch (error) {
        noteError(summary, unit.name, error);
      }
    }
    try {
      const state = await releaseRollout(leased.id, ctx.holder);
      if (state) report.state = state;
    } catch (error) {
      // The lease ends by its time; the next tick after it takes the rollout over.
      noteError(summary, 'release', error);
    }
    if (report.stoppedForBudget) summary.stoppedEarly = true;
    summary.rollouts[leased.id] = {
      state: report.state,
      planned: report.planned,
      applied: report.applied,
      failed: report.failed,
      ...(report.gate ? { gate: report.gate } : {}),
    };
  }
  return finish();
}
