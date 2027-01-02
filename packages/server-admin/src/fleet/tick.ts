// The fleet tick (track T11D, docs/design/part-11.md section 2.9, autobuild/steps/T11D-contract.md
// section 3): the platform-level work of part 11 in bounded ticks. The admin cron route runs one
// after its drain (at most FLEET_CRON_BUDGET_MS) and the staff worker runs one every 30 seconds
// (`startFleetTicks`). A tick runs its parts in order; no unit of work (a part, a page, a rule)
// starts with less than FLEET_STOP_MARGIN_MS of the budget left, and a part checks the time it
// needs before it claims its slot, so a claimed slot is never skipped. Every claim is one
// statement on `platform.job_cursors` (`cursors.ts`), so two processes never take the same unit.
// A part that throws is reported by a code and the tick goes on with the next part.
//
// The parts open tenant databases by the reach of each one (T12H; `withTickReach`, set here, once): a
// part names no role. A database this process does not reach is left out, and `unreached` of the
// summary names it.
//
// This file holds the frame and the parts `credits` (the daily call of `runMonthlyCredits`) and
// `sweep` (the daily delete of `isolation_checks` rows older than 90 days and of
// `automation_totals` older than 180 days). `health` lives in
// `health.ts` (T11DS02), `rules` in `alert-rules.ts` and `isolation` in `isolation.ts` (T11DS03b),
// `experiments` in `../experiments/tick.ts` (TAB1S08).
// `automations` in `../automations/part.ts` (TSI1S05).
// `revenue` (the daily reading from Stripe) in `../revenue/daily.ts` (TAB2S05d).
// `sites` (the cleaning of reports and numbers of the websites) in `../sites/part.ts` (TWS12S07b).
import { authDb, withTickReach } from '@erp/db';
import { newId } from '@erp/db/id';
import { reportableError, throttledReport, type WorkerHandle } from '@erp/jobs';
import { reportError } from '@erp/server';
import { automationsPart } from '../automations/part.ts';
import { runMonthlyCredits } from '../credits/run.ts';
import { experimentsPart } from '../experiments/tick.ts';
import { LIFECYCLE_RULES } from '../lifecycle/alert-rules.ts';
import { REACH_RULES } from '../ops/alert-rules.ts';
import { revenuePart } from '../revenue/index.ts';
import { sitesPart } from '../sites/part.ts';
import { FLEET_RULES, rulesPart } from './alert-rules.ts';
import { FLEET_STOP_MARGIN_MS, fleetErrorCode, STOPPED_FOR_BUDGET } from './budget.ts';
import { type CursorDbOption, claimSlot, readCursor, updateCursor } from './cursors.ts';
import { healthPart } from './health.ts';
import { isolationPart } from './isolation.ts';
import { type LeftOut, unreachedIn } from './unreached.ts';

export { FLEET_STOP_MARGIN_MS, fleetErrorCode, STOPPED_FOR_BUDGET };

export type FleetPartName =
  | 'isolation'
  | 'rules'
  | 'experiments'
  | 'credits'
  | 'automations'
  | 'revenue'
  | 'sites'
  | 'health'
  | 'sweep';

export interface FleetContext {
  /**
   * When the part starts. Every "is it due" decision uses this clock, and every lease counts from it:
   * the parts before it in the tick took time, which must not come off the lease.
   */
  now: Date;
  /** Milliseconds of the budget still free (from `clock`). */
  left(): number;
  cursorPrefix: string;
  /** Seam: only these tenants. */
  tenantIds?: readonly string[];
  /** Told each tenant database a part left out because this process does not reach it. */
  leftOut?: LeftOut;
  /**
   * Seam: only the platform's own tests of these kinds. With `tenantIds` and without this a step over
   * such tests looks at none.
   */
  kinds?: readonly string[];
}

export interface FleetPartReport {
  ran: boolean;
  units: number;
  /**
   * Counts and codes only. `stopped: 'budget'` says the part left due work because the budget
   * ran short (the tick then reports `stoppedEarly`).
   */
  detail?: Record<string, number | string>;
}

export interface FleetPart {
  name: FleetPartName;
  run(ctx: FleetContext): Promise<FleetPartReport>;
}

export interface FleetTickOptions {
  budgetMs: number;
  /** When the tick begins; default the machine's time. Given without `clock`, it stands still. */
  now?: Date;
  /** Milliseconds for the budget; default `performance.now`. */
  clock?: () => number;
  /** Default `fleet`. */
  cursorPrefix?: string;
  tenantIds?: readonly string[];
  kinds?: readonly string[];
  /** Default `defaultFleetParts()`. */
  parts?: readonly FleetPart[];
}

export interface FleetTickSummary {
  parts: Record<string, FleetPartReport>;
  /** Work was left because less than FLEET_STOP_MARGIN_MS was free. */
  stoppedEarly: boolean;
  elapsedMs: number;
  /** Codes only, never a message or a tenant value. */
  errors: string[];
  /** The ids of the tenant databases left out: this process does not reach them. Absent: none. */
  unreached?: string[];
}

/** The most the admin cron route gives the fleet tick. */
export const FLEET_CRON_BUDGET_MS = 12_000;
export const FLEET_WORKER_EVERY_MS = 30_000;
export const FLEET_WORKER_BUDGET_MS = 20_000;
/** The credits part starts only with this much left: the margin plus a second of work. */
export const CREDITS_MIN_LEFT_MS = FLEET_STOP_MARGIN_MS + 1_000;
/** `isolation_checks` rows older than this many days are deleted by the sweep. */
export const ISOLATION_CHECKS_KEEP_DAYS = 90;
/** `automation_totals` rows of a day older than this many days are deleted by the sweep (TSI1). */
export const AUTOMATION_TOTALS_KEEP_DAYS = 180;
/** The most `automation_totals` rows one statement deletes. */
export const AUTOMATION_TOTALS_BATCH = 10_000;

/** The UTC day `YYYY-MM-DD` of `now`. */
export const dayOf = (now: Date): string => now.toISOString().slice(0, 10);

// ---- credits: once a day ----

/** The cursor `<prefix>.credits`: the day, the `resume` of that day, and the lease of a run. */
interface CreditsState extends Record<string, unknown> {
  day: string;
  resume: string | null;
  done: boolean;
  holder: string | null;
  until: string | null;
}

function creditsStateOf(old: Record<string, unknown> | null): CreditsState | null {
  if (!old) return null;
  const { day, resume, done, holder, until } = old;
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  if (!(resume === null || typeof resume === 'string')) return null;
  if (typeof done !== 'boolean') return null;
  return {
    day,
    resume,
    done,
    holder: typeof holder === 'string' ? holder : null,
    until: typeof until === 'string' ? until : null,
  };
}

const leaseHeld = (state: CreditsState, now: Date): boolean =>
  state.holder !== null &&
  state.until !== null &&
  Number.isFinite(Date.parse(state.until)) &&
  Date.parse(state.until) > now.getTime();

/**
 * The daily call of `runMonthlyCredits` (Q11.47): once a day, carrying the `resume` of the day
 * across ticks until the run answers `done`. The claim takes the day's run with a lease in the
 * same cursor, so two processes never run it at once.
 */
export function creditsPart(
  deps: { run?: typeof runMonthlyCredits } & CursorDbOption = {},
): FleetPart {
  const run = deps.run ?? runMonthlyCredits;
  return {
    name: 'credits',
    async run(ctx) {
      const name = `${ctx.cursorPrefix}.credits`;
      const day = dayOf(ctx.now);
      const before = creditsStateOf(await readCursor(name, deps));
      if (before && before.day >= day && before.done) return { ran: false, units: 0 };
      // The time it needs is checked before the claim.
      if (ctx.left() < CREDITS_MIN_LEFT_MS) {
        return { ran: false, units: 0, detail: { stopped: STOPPED_FOR_BUDGET } };
      }
      const holder = newId();
      const leaseMs = Math.max(0, ctx.left()) + 60_000;
      const claimed = await updateCursor<CreditsState>(
        name,
        (old) => {
          const state = creditsStateOf(old);
          const same = state !== null && state.day >= day ? state : null;
          if (same && (same.done || same.day > day || leaseHeld(same, ctx.now))) return null;
          return {
            day,
            resume: same ? same.resume : null,
            done: false,
            holder,
            until: new Date(ctx.now.getTime() + leaseMs).toISOString(),
          };
        },
        deps,
      );
      if (!claimed) return { ran: false, units: 0 };
      const release = (resume: string | null, done: boolean) =>
        updateCursor<CreditsState>(
          name,
          (old) => {
            const state = creditsStateOf(old);
            return state?.holder === holder && state.day === day
              ? { day, resume, done, holder: null, until: null }
              : null;
          },
          deps,
        );
      let answer: Awaited<ReturnType<typeof runMonthlyCredits>>;
      try {
        answer = await run(ctx.now, {
          budgetMs: ctx.left() - FLEET_STOP_MARGIN_MS,
          resume: claimed.value.resume,
        });
      } catch (error) {
        // The resume of the day stays; the next tick tries again.
        await release(claimed.value.resume, false);
        throw error;
      }
      await release(answer.done ? null : answer.resume, answer.done);
      return {
        ran: true,
        units: 1,
        detail: {
          computed: answer.computed,
          applied: answer.applied,
          failed: answer.failed.length,
          done: answer.done ? 1 : 0,
          ...(answer.done ? {} : { stopped: STOPPED_FOR_BUDGET }),
        },
      };
    },
  };
}

// ---- sweep: once a day ----

/**
 * The daily delete of `platform.isolation_checks` rows older than 90 days (Q11.41) and of
 * `platform.automation_totals` of days more than 180 days back (TSI1), these in batches while there
 * is time. The first batch always runs, so a tick short of time every day still gets on; the rest
 * goes the next day.
 */
export function sweepPart(deps: { totalsBatch?: number } & CursorDbOption = {}): FleetPart {
  const batch = deps.totalsBatch ?? AUTOMATION_TOTALS_BATCH;
  return {
    name: 'sweep',
    async run(ctx) {
      if (!(await claimSlot(`${ctx.cursorPrefix}.sweep`, dayOf(ctx.now), deps))) {
        return { ran: false, units: 0 };
      }
      const db = deps.db ?? authDb('admin');
      const rows = await db.query<{ id: string }>(
        `delete from platform.isolation_checks
          where checked_at < $1::timestamptz - make_interval(days => $2::int)
          returning id::text as id`,
        [ctx.now.toISOString(), ISOLATION_CHECKS_KEEP_DAYS],
      );
      let totals = 0;
      let left = true;
      do {
        const [gone] = await db.query<{ n: number }>(
          `with gone as (
             delete from platform.automation_totals
              where ctid = any(array(select t.ctid from platform.automation_totals t
                                      where t.day < $1::text::date - $2::int limit $3::int))
              returning 1)
           select count(*)::int as n from gone`,
          [dayOf(ctx.now), AUTOMATION_TOTALS_KEEP_DAYS, batch],
        );
        totals += gone?.n ?? 0;
        left = gone?.n === batch;
      } while (left && ctx.left() >= FLEET_STOP_MARGIN_MS);
      return {
        ran: true,
        units: 1,
        detail: { deleted: rows.length, totals, ...(left ? { stopped: STOPPED_FOR_BUDGET } : {}) },
      };
    },
  };
}

// ---- the tick ----

/** The parts of a product tick, in their order. */
export function defaultFleetParts(): FleetPart[] {
  return [
    isolationPart(),
    rulesPart([...FLEET_RULES, ...REACH_RULES, ...LIFECYCLE_RULES]),
    experimentsPart(),
    creditsPart(),
    automationsPart(),
    revenuePart(),
    sitesPart(),
    healthPart(),
    sweepPart(),
  ];
}

const reportFleetError = (error: unknown, info: { requestId: string }) =>
  Promise.resolve(reportError(error, info)).then(() => undefined);

/** One tick: the parts in order within `budgetMs`; see the top of this file. */
export function runFleetTick(options: FleetTickOptions): Promise<FleetTickSummary> {
  return withTickReach(() => fleetTick(options));
}

async function fleetTick(options: FleetTickOptions): Promise<FleetTickSummary> {
  const unreached = new Set<string>();
  const clock = options.clock ?? (() => performance.now());
  const started = clock();
  const budget = Number.isFinite(options.budgetMs) ? Math.max(0, options.budgetMs) : 0;
  const began = (options.now ?? new Date()).getTime();
  const moves = options.now === undefined || options.clock !== undefined;
  const left = () => budget - (clock() - started);
  /** What a part gets that starts `elapsed` milliseconds after the tick. */
  const startPart = (elapsed: number): FleetContext => ({
    now: new Date(began + (moves ? elapsed : 0)),
    left,
    cursorPrefix: options.cursorPrefix ?? 'fleet',
    ...(options.tenantIds ? { tenantIds: options.tenantIds } : {}),
    ...(options.kinds ? { kinds: options.kinds } : {}),
    leftOut: (databaseId) => unreached.add(databaseId),
  });
  const parts = options.parts ?? defaultFleetParts();
  const summary: FleetTickSummary = { parts: {}, stoppedEarly: false, elapsedMs: 0, errors: [] };
  for (const part of parts) {
    // One look at the clock for both: whether the part starts, and when.
    const elapsed = clock() - started;
    if (budget - elapsed < FLEET_STOP_MARGIN_MS) {
      summary.parts[part.name] = { ran: false, units: 0, detail: { stopped: STOPPED_FOR_BUDGET } };
      summary.stoppedEarly = true;
      continue;
    }
    try {
      const report = await part.run(startPart(elapsed));
      summary.parts[part.name] = report;
      if (report.detail?.stopped === STOPPED_FOR_BUDGET) summary.stoppedEarly = true;
    } catch (error) {
      const code = `${part.name}:${fleetErrorCode(error)}`;
      summary.errors.push(code);
      summary.parts[part.name] = { ran: false, units: 0, detail: { error: code } };
      console.error(`fleet tick: part failed ${code}`);
      throttledReport(
        reportFleetError,
        `fleet:${part.name}`,
        reportableError(error, `fleet tick: ${part.name} failed`),
        { requestId: 'fleet' },
      );
    }
  }
  summary.elapsedMs = Math.max(0, clock() - started);
  return { ...summary, ...unreachedIn(unreached) };
}

/** A loop of ticks `startFleetTicks` started: the fleet's, the rollouts' (T11ES01b), the lifecycle's. */
export interface TickLoop {
  stop(): Promise<void>;
}

/**
 * The one stop handle of the staff worker and its loops of ticks, for `stopOnSignal`. The worker's
 * `stop()` is called first, before anything is awaited, so it takes no new job at once (what
 * `stopOnSignal` expects on an uncaught exception); the loops stop beside it, and the handle
 * resolves when all ended. Stopping them one after the other would let the worker claim jobs for
 * as long as the running tick takes, then add the worker's grace on top. `ticks` is one loop, a
 * list of loops, or null; a null, also in the list, is a loop turned off (as under FLEET_TICKS=off
 * or LIFECYCLE_TICKS=off).
 */
export function withFleetTicks(
  worker: WorkerHandle,
  ticks: TickLoop | null | readonly (TickLoop | null)[],
): WorkerHandle {
  const list: readonly (TickLoop | null)[] = ticks === null || 'stop' in ticks ? [ticks] : ticks;
  const loops = list.filter((loop): loop is TickLoop => loop !== null);
  return {
    id: worker.id,
    async stop() {
      const stopping = [worker.stop(), ...loops.map((loop) => loop.stop())];
      const results = await Promise.allSettled(stopping);
      const failed = results.find((r) => r.status === 'rejected');
      if (failed) throw failed.reason;
    },
  };
}

/**
 * The staff worker's ticks: one tick of `budgetMs` every `everyMs`, never two at once in this
 * process (the next one starts `everyMs` after the start of the last, or at once when the last
 * took longer). `stop()` ends the timer and waits for
 * a running tick; it is safe to call again. `tick` is any budgeted tick (default `runFleetTick`;
 * the staff worker's other loops run `runRolloutTick` and `runLifecycleTick`).
 */
export function startFleetTicks(
  opts: {
    everyMs?: number;
    budgetMs?: number;
    tick?: (options: { budgetMs: number }) => Promise<unknown>;
  } = {},
): TickLoop {
  const everyMs = opts.everyMs ?? FLEET_WORKER_EVERY_MS;
  const budgetMs = opts.budgetMs ?? FLEET_WORKER_BUDGET_MS;
  const tick = opts.tick ?? runFleetTick;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> | null = null;

  const schedule = (delayMs: number): void => {
    if (stopped) return;
    timer = setTimeout(() => {
      timer = null;
      const startedAt = Date.now();
      running = (async () => {
        try {
          await tick({ budgetMs });
        } catch (error) {
          console.error(`fleet tick: failed ${fleetErrorCode(error)}`);
        }
      })().finally(() => {
        running = null;
        schedule(Math.max(0, everyMs - (Date.now() - startedAt)));
      });
    }, delayMs);
  };
  schedule(everyMs);

  return {
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
      if (running) await running;
    },
  };
}
