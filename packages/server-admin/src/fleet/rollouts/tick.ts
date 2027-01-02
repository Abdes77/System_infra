// The rollout tick (track T11E, docs/design/part-11.md 2.9 and 2.23, autobuild/steps/T11E-contract.md
// section 5): the background work of rollouts in bounded ticks. The admin cron route runs one after
// the fleet tick (at most ROLLOUT_CRON_BUDGET_MS) and the staff worker one every 30 seconds
// (`startFleetTicks` with ROLLOUT_WORKER_EVERY_MS and ROLLOUT_WORKER_BUDGET_MS).
//
// Order of a tick: the rule slot (the alert `rollout_paused`, evaluated once a minute: the slot is
// claimed, then `evaluateRules`); then each rollout with work, oldest `created_at` first, while at
// least ROLLOUT_MIN_LEFT_MS of the budget is left: the rollout is leased in one statement
// (`lease_until`, the holder in `cursor`), its units run (planning pages; for a `running` rollout
// the recheck, apply batches, wave end and gate of `waves.ts`; for a `paused` or `cancelled` one
// with an `applying` target the recheck only), and the lease is released by its holder only. A lease another process holds is skipped,
// never waited for; a lease past its time is taken over, and the old holder can then write nothing
// (every write of a unit checks the holder). A unit that throws is reported by a code, its lease is
// released and the tick goes on with the next rollout.
//
// The one-off rollouts of `upgrades.apply` (`one-off.ts`) go the same way, with a unit of their own. The passes of
// the staff tasks take them too, and them alone (`runOneOffs`): with the same leases, so either may be first.
//
// Tenants are opened by the reach of their database (T12H; `withTickReach`, set here, once). A target
// whose database this process does not reach is not taken (`waves.ts`) and a tenant there is not
// planned yet (`plan.ts`): the rollout waits for them, those of the other databases go on, and
// `unreached` of the summary names the databases. No session advisory lock is taken and no
// tenant is set on a pooled connection.
import { authDb, type SqlRunner, withTickReach } from '@erp/db';
import { newId } from '@erp/db/id';
import { reportableError, throttledReport } from '@erp/jobs';
import { reportError } from '@erp/server';
import type { applyUpgrade } from '../../config/upgrade.ts';
import { ruleSlot } from '../alert-rules.ts';
import { type AlertDeps, evaluateRules } from '../alerts.ts';
import { claimSlot } from '../cursors.ts';
import { FLEET_STOP_MARGIN_MS, fleetErrorCode } from '../tick.ts';
import { type LeftOut, type ReachOf, unreachedIn } from '../unreached.ts';
import { ROLLOUT_PAUSED_RULE } from './alert.ts';
import type { GateDeps } from './gate.ts';
import { applyOneOff, clearOneOffs } from './one-off.ts';
import { type GateReason, planRolloutPage, type RolloutState } from './plan.ts';
import { applyRunningRollout, recheckStoppedRollout } from './waves.ts';

/** The most the admin cron route gives the rollout tick. */
export const ROLLOUT_CRON_BUDGET_MS = 8_000;
export const ROLLOUT_WORKER_EVERY_MS = 30_000;
export const ROLLOUT_WORKER_BUDGET_MS = 20_000;
/** No rollout is leased and no planning page or apply batch starts with less than this left. */
export const ROLLOUT_MIN_LEFT_MS = 5_000;
/** A lease lasts the tick's budget and this much more, so a tick never outlives its own lease. */
export const ROLLOUT_LEASE_EXTRA_MS = 60_000;

/** Seams of the tick; the product passes none. */
export interface RolloutTickDeps {
  /** The gate's queue of a tenant database (`GateDeps.queueOf`; null: `job_failures` unchecked). */
  queueOf?: GateDeps['queueOf'];
  /** Default `applyUpgrade`; tests only. */
  apply?: typeof applyUpgrade;
  /** The alert evaluation's mail seams (`ALERT_EMAILS`, the sender). */
  alert?: AlertDeps;
  /** As which role this process opens a tenant database; default `tenantReach`. */
  reachOf?: ReachOf;
}

export interface RolloutTickOptions {
  budgetMs: number;
  /** Default `new Date()`; every "is it due" and lease decision uses it. */
  now?: Date;
  /** Milliseconds for the budget; default `performance.now`. */
  clock?: () => number;
  /** Default `rollouts`: the cursor of the rule slot (`<prefix>.rule.rollout_paused`). */
  cursorPrefix?: string;
  /** Seam: only these rollouts (tests, the KF3 harness); also restricts the alert evaluation. */
  rolloutIds?: readonly string[];
  deps?: RolloutTickDeps;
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
  /** The ids of the tenant databases left out: this process does not reach them. Absent: none. */
  unreached?: string[];
}

/** What the units of a tick see. */
export interface RolloutTickContext {
  now: Date;
  /** Milliseconds of the budget still free. */
  left(): number;
  /** This tick's lease holder (one `newId()` per tick). */
  holder: string;
  cursorPrefix: string;
  deps: RolloutTickDeps;
  /** Told each tenant database that was left out because this process does not reach it. */
  leftOut: LeftOut;
  /** The tenant databases that gave a one-off no answer in this tick. */
  silent: Set<string>;
}

/** A rollout as the lease statement returns it. */
export interface LeasedRollout {
  id: string;
  state: RolloutState;
  /** Absent for a rollout in waves. */
  oneOff?: true;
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
  const [row] = await db().query<{ id: string; state: string; one_off: boolean }>(
    `update platform.rollouts
        set lease_until = $2::timestamptz + ($3::bigint * interval '1 millisecond'),
            cursor = jsonb_set(cursor, '{holder}', to_jsonb($4::text))
      where id = $1::uuid and state = any($5::text[])
        and (lease_until is null or lease_until < $2::timestamptz)
      returning id::text as id, state, one_off`,
    [
      rolloutId,
      opts.now.toISOString(),
      Math.max(0, Math.ceil(opts.leaseMs)),
      holder,
      [...opts.states],
    ],
  );
  return row
    ? {
        id: row.id,
        state: row.state as RolloutState,
        ...(row.one_off ? { oneOff: true as const } : {}),
      }
    : null;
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
    const page = await planRolloutPage(rollout.id, {
      now: ctx.now,
      holder: ctx.holder,
      left,
      leftOut: ctx.leftOut,
      ...(ctx.deps.reachOf ? { reachOf: ctx.deps.reachOf } : {}),
    });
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

/** The context `waves.ts` works in: the tick's, with ROLLOUT_MIN_LEFT_MS. */
const waveContext = (ctx: RolloutTickContext) => ({
  now: ctx.now,
  holder: ctx.holder,
  left: ctx.left,
  minLeftMs: ROLLOUT_MIN_LEFT_MS,
  leftOut: ctx.leftOut,
  silent: ctx.silent,
  deps: {
    ...(ctx.deps.reachOf ? { reachOf: ctx.deps.reachOf } : {}),
    ...(ctx.deps.apply ? { apply: ctx.deps.apply } : {}),
    ...(ctx.deps.queueOf !== undefined ? { queueOf: ctx.deps.queueOf } : {}),
  },
});

/** Applying (contract section 4): the recheck, apply batches, wave ends and gates. */
const runningUnit: RolloutUnit = async (rollout, ctx, report) => {
  if (!rollout.oneOff) return applyRunningRollout(rollout.id, waveContext(ctx), report);
  // Its end lets go of the lease too, so nothing is left to release.
  if (await applyOneOff(rollout.id, waveContext(ctx), report)) report.state = 'done';
};

/** A paused or cancelled rollout with an `applying` target: the recheck only. */
const recheckUnit: RolloutUnit = (rollout, ctx, report) =>
  recheckStoppedRollout(rollout.id, waveContext(ctx), report);

/** The units by the state a rollout is leased in. */
const UNITS: Partial<Record<RolloutState, { name: string; run: RolloutUnit }>> = {
  planning: { name: 'plan', run: planningUnit },
  running: { name: 'apply', run: runningUnit },
  paused: { name: 'recheck', run: recheckUnit },
  cancelled: { name: 'recheck', run: recheckUnit },
};

const TICK_STATES = Object.keys(UNITS) as RolloutState[];
/** The states with work of their own; `paused` and `cancelled` have work only while applying. */
const WORK_STATES: RolloutState[] = ['planning', 'running'];
const RECHECK_STATES: RolloutState[] = ['paused', 'cancelled'];

/**
 * One-offs with a target that was begun and left come after all others: nobody works on them (their lease is
 * free), and the database of such a target may be away.
 */
const LEFT_LAST = `(r.one_off and exists (select 1 from platform.rollout_targets b
                     where b.rollout_id = r.id and b.state = 'applying'))`;

/**
 * The rollouts with work, oldest first: `planning` and `running` ones, and `paused` or
 * `cancelled` ones with an `applying` target (the recheck); the lease decides again for each.
 */
const ROLLOUTS_SQL = `
select r.id::text as id
  from platform.rollouts r
 where (r.state = any($1::text[])
        or (r.state = any($4::text[])
            and exists (select 1 from platform.rollout_targets t
                         where t.rollout_id = r.id and t.state = 'applying')))
   and ($2::uuid[] is null or r.id = any($2::uuid[]))
   and (r.lease_until is null or r.lease_until < $3::timestamptz)
 order by ${LEFT_LAST}, r.created_at, r.id`;

/**
 * The running one-off rollouts, oldest first. `$1`: only those of these tenants (null: any). Their times and
 * leases are the platform database's here, as those of everything a pass takes.
 */
const ONE_OFFS_SQL = `
select r.id::text as id
  from platform.rollouts r
 where r.one_off and r.state = 'running' and (r.lease_until is null or r.lease_until < now())
   and ($1::uuid[] is null
        or not exists (select 1 from platform.rollout_targets t
                        where t.rollout_id = r.id and not t.tenant_id = any($1::uuid[])))
 order by ${LEFT_LAST}, r.created_at, r.id`;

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

/** What a pass of the staff tasks may say of the one-offs it takes. */
export interface OneOffOptions {
  budgetMs: number;
  /** Seam: only the rollouts of these tenants. */
  tenantIds?: readonly string[] | undefined;
  /** Seam: milliseconds for the budget; default `performance.now`. */
  clock?: () => number;
  deps?: Pick<RolloutTickDeps, 'apply' | 'reachOf'>;
}

/**
 * Works on the running one-off rollouts, and on nothing of a rollout in waves, and clears what those that
 * ended 10 minutes ago answered. It never throws.
 */
export function runOneOffs(options: OneOffOptions): Promise<RolloutTickSummary> {
  return withTickReach(() => oneOffs(options));
}

async function oneOffs({ tenantIds, ...options }: OneOffOptions): Promise<RolloutTickSummary> {
  const tick = startTick(options);
  try {
    await clearOneOffs();
    const [clock] = await db().query<{ now: string | Date }>('select now() as now');
    tick.ctx.now = new Date(clock?.now ?? Date.now());
    const rows = await db().query<{ id: string }>(ONE_OFFS_SQL, [
      tenantIds ? [...tenantIds] : null,
    ]);
    await workOn(
      tick,
      rows.map((r) => r.id),
    );
  } catch (error) {
    noteError(tick.summary, 'list', error);
  }
  return tick.finish();
}

/** One tick of `budgetMs`; see the top of this file. It never throws. */
export function runRolloutTick(options: RolloutTickOptions): Promise<RolloutTickSummary> {
  return withTickReach(() => rolloutTick(options));
}

interface Tick {
  ctx: RolloutTickContext;
  budget: number;
  summary: RolloutTickSummary;
  finish(): RolloutTickSummary;
}

function startTick(options: RolloutTickOptions): Tick {
  const unreached = new Set<string>();
  const clock = options.clock ?? (() => performance.now());
  const started = clock();
  const budget = Number.isFinite(options.budgetMs) ? Math.max(0, options.budgetMs) : 0;
  const ctx: RolloutTickContext = {
    now: options.now ?? new Date(),
    left: () => budget - (clock() - started),
    holder: newId(),
    cursorPrefix: options.cursorPrefix ?? 'rollouts',
    deps: options.deps ?? {},
    leftOut: (databaseId) => unreached.add(databaseId),
    silent: new Set(),
  };
  const summary: RolloutTickSummary = {
    rollouts: {},
    stoppedEarly: false,
    elapsedMs: 0,
    errors: [],
  };
  const finish = (): RolloutTickSummary => {
    summary.elapsedMs = Math.max(0, clock() - started);
    return { ...summary, ...unreachedIn(unreached) };
  };
  return { ctx, budget, summary, finish };
}

async function rolloutTick(options: RolloutTickOptions): Promise<RolloutTickSummary> {
  const tick = startTick(options);
  const { ctx, summary, finish } = tick;

  // The rule slot (contract section 4): `rollout_paused` once per interval of the rule, by the one
  // tick that claims the slot; restricted to `rolloutIds` when given.
  try {
    const rule = ROLLOUT_PAUSED_RULE;
    const slot = ruleSlot(ctx.now, rule.everySeconds);
    if (await claimSlot(`${ctx.cursorPrefix}.rule.${rule.code}`, slot)) {
      await evaluateRules({
        rules: [rule],
        now: ctx.now,
        ...(options.rolloutIds !== undefined ? { rolloutIds: options.rolloutIds } : {}),
        ...(ctx.deps.alert ? { deps: ctx.deps.alert } : {}),
      });
    }
  } catch (error) {
    noteError(summary, 'rules', error);
  }

  let ids: string[];
  try {
    const rows = await db().query<{ id: string }>(ROLLOUTS_SQL, [
      WORK_STATES,
      options.rolloutIds ? [...options.rolloutIds] : null,
      ctx.now.toISOString(),
      RECHECK_STATES,
    ]);
    ids = rows.map((r) => r.id);
  } catch (error) {
    noteError(summary, 'list', error);
    return finish();
  }
  await workOn(tick, ids);
  return finish();
}

/** Leases the rollouts `ids` one after the other, runs the unit of each and lets go of it. */
async function workOn({ ctx, budget, summary }: Tick, ids: readonly string[]): Promise<void> {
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
}
