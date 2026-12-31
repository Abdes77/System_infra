// The job `automations.results` (track TSI1, docs/design/part-44.md sections 5.5 and 10): what
// became of the units whose time is over, and the totals of every day with a unit written lately,
// which also repairs what a kill left out. A schedule runs it daily, the fleet tick hourly for
// tenants with a trial (packages/server-admin/src/automations/queue-results.ts).
//
// A run takes the automations by key: at most 200 units each, written as one change, then the
// totals day by day. It begins nothing new after 5 seconds. A full batch is `again`: the units
// written are not found a second time. When only totals are left, the next run has to know where to
// go on, so a change queues this job with the place in its payload.
import {
  type Change,
  commitChange,
  type Json,
  TenantBusyError,
  type TenantDb,
  TenantNotFoundError,
} from '@erp/db';
import {
  defineJob,
  defineSchedule,
  type JobContext,
  type JobResult,
  jobByName,
  jobEvent,
} from '@erp/jobs';
import { hostingRefusal } from '../middleware/hosting.ts';
import type { UnitFigure, UnitResult, UnitRow } from './contract.ts';
import { AutomationFault, logFault, timeLimit } from './memory.ts';
import { type RegisteredAutomation, registeredAutomations } from './registry.ts';
import { UNITS_KEEP_DAYS } from './retention.ts';
import { putTotals } from './totals.ts';

export const AUTOMATIONS_RESULTS_JOB = 'automations.results';
/** The most units of one automation a run hands over. */
export const RESULTS_BATCH = 200;
/** The time after which a run begins nothing new. */
export const RESULTS_BUDGET_MS = 5_000;
/** The longest one automation may take to answer, so that a hanging one stops no other. */
const ANSWER_MS = 10_000;
/** The totals of a day are computed again while a unit of it was written in this many days. */
const WRITTEN_DAYS = 15;
/** A ratio is cut off here, so that one unit cannot carry a comparison (design 5.4). */
const RATIO_MOST = 10;

export interface ResultsOptions {
  /** The clock that says what is finished (default: the database's). */
  now?: Date;
  budgetMs?: number;
}

/** Where a run begins: at this automation; with a day, at its totals from that day on. */
interface Place {
  key: string;
  day: string | null;
}

function placeOf(payload: Json | undefined): Place | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const { key, day } = payload;
  if (typeof key !== 'string') return null;
  if (day === null) return { key, day };
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) ? { key, day } : null;
}

// ---------- the figures ----------

// `beganAt` is as exact as the database holds it: a rounded one could lie after the first facts of
// the unit. Every statement names the run's tenant.
const DUE = `select u.key, u.unit, u.number, u.trial_id::text as "trialId", u.arm, u.stage,
         to_char(u.began_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "beganAt",
         u.runs, u.failures, u.figures, d.due
    from tenant.automation_units u
   cross join (select coalesce($4::text::timestamptz, now()) as now) t
   cross join lateral (
     select array_agg(f.key) as due
       from jsonb_to_recordset($3::text::jsonb) f(key text, after float8)
      where not u.figures ? f.key and u.began_at + f.after * interval '1 hour' <= t.now) d
   where u.tenant_id = $1::uuid and u.key = $2 and d.due is not null
     and u.began_at >= t.now - make_interval(days => ${UNITS_KEEP_DAYS})
   order by u.began_at, u.unit, u.number, u.trial_id
   limit $5::int`;

// A figure that came in meanwhile stays: the row's own members win.
const WRITE = `update tenant.automation_units u
     set figures = x.figures || u.figures, updated_at = now()
    from jsonb_to_recordset($3::text::jsonb) x(unit text, number int, trial uuid, figures jsonb)
   where u.tenant_id = $1::uuid and u.key = $2 and u.unit = x.unit and u.number = x.number
     and u.trial_id = x.trial
     and exists (select from jsonb_object_keys(x.figures) f where not u.figures ? f)
  returning 1 as written`;

const nameOf = (unit: UnitRow, figure: string): string =>
  JSON.stringify([unit.key, unit.unit, unit.number, unit.trialId, figure]);
const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/**
 * The figures to write per unit: one for each that was due, null where the automation gave no
 * answer. The answers are looked up by unit, so one for a unit or a figure that was not asked for
 * is dropped.
 */
function figuresFor(
  { def }: RegisteredAutomation,
  units: readonly UnitRow[],
  answers: readonly UnitResult[],
  at: string,
): { unit: string; number: number; trial: string; figures: Record<string, UnitFigure> }[] {
  const given = new Map(answers.map((a) => [nameOf(a.unit, a.figure), a]));
  const ratios = new Set(def.figures.filter((f) => f.type === 'ratio').map((f) => f.key));
  return units.map((unit) => {
    const figures: Record<string, UnitFigure> = {};
    for (const figure of unit.due) {
      const answer = given.get(nameOf(unit, figure));
      const value = isNumber(answer?.value) ? answer.value : null;
      figures[figure] = {
        value: value !== null && ratios.has(figure) ? Math.min(value, RATIO_MOST) : value,
        at,
        ...(isNumber(answer?.raw) ? { raw: answer.raw } : {}),
      };
    }
    return { unit: unit.unit, number: unit.number, trial: unit.trialId, figures };
  });
}

/** One batch of an automation: how many units were due, so that a full one is noticed. */
async function writeFigures(
  ctx: JobContext,
  automation: RegisteredAutomation,
  now: string | null,
): Promise<number> {
  const { def, server } = automation;
  // The values of grades come with TSI3 (P12).
  const figures = def.figures
    .filter((f) => f.type !== 'grade')
    .map(({ key, after }) => ({ key, after }));
  if (figures.length === 0) return 0;
  const units = await ctx.db.read((tx) =>
    tx.query<UnitRow & Record<string, unknown>>(DUE, [
      tx.tenantId,
      def.key,
      JSON.stringify(figures),
      now,
      RESULTS_BATCH,
    ]),
  );
  if (units.length === 0) return 0;
  const limit = timeLimit(ANSWER_MS, ctx.signal);
  let answers: UnitResult[];
  try {
    answers = await limit.race(server.results(ctx.db, units));
  } finally {
    limit.end();
  }
  const rows = figuresFor(automation, units, answers, now ?? new Date().toISOString());
  const values = rows.flatMap((r) => Object.values(r.figures)).filter((f) => f.value !== null);
  const detail = (written: number): Json => ({
    key: def.key,
    units: written,
    values: values.length,
  });
  // Not `ctx.commit`: it ends the event of the run, and a run writes several changes.
  const change: Change<number> = {
    actor: ctx.actor,
    action: AUTOMATIONS_RESULTS_JOB,
    object: { kind: 'automation', id: def.key },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      ctx.signal.throwIfAborted();
      const written = await tx.query(WRITE, [tx.tenantId, def.key, JSON.stringify(rows)]);
      return written.length;
    },
    audit: detail,
    events: (written) => [{ topic: 'automations.results.written', payload: detail(written) }],
  };
  await commitChange(ctx.db, change);
  return units.length;
}

// ---------- the totals ----------

/**
 * The days whose totals may be out of date: by when a unit was written, not by when it began. A day
 * older than the totals are kept is left out, else it would come back after the sweep.
 */
function writtenDays(
  db: TenantDb,
  key: string,
  from: string | null,
  now: string | null,
): Promise<string[]> {
  return db.read(async (tx) => {
    const days = await tx.query<{ day: string }>(
      `select distinct to_char(u.began_at at time zone 'UTC', 'YYYY-MM-DD') as day
         from tenant.automation_units u
        cross join (select coalesce($3::text::timestamptz, now()) as now) t
        where u.tenant_id = $1::uuid and u.key = $2
          and u.updated_at >= t.now - make_interval(days => ${WRITTEN_DAYS})
          and (u.began_at at time zone 'UTC')::date
              >= greatest((t.now at time zone 'UTC')::date - ${UNITS_KEEP_DAYS}, $4::text::date)
        order by 1`,
      [tx.tenantId, key, now, from],
    );
    return days.map((d) => d.day);
  });
}

// ---------- the run ----------

/** Ends this run's event and queues the job again from `place`, in one transaction. */
const goOn = (ctx: JobContext, place: Place) =>
  ctx.commit({
    actor: ctx.actor,
    action: 'automations.results.continue',
    object: { kind: 'automation', id: place.key },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => {},
    audit: () => ({ ...place }),
    events: () => [jobEvent(AUTOMATIONS_RESULTS_JOB, { ...place })],
  });

/** One run of `automations.results`; see the top of this file. */
export async function automationsResultsRun(
  ctx: JobContext,
  options: ResultsOptions = {},
): Promise<JobResult> {
  const started = performance.now();
  const budgetMs = options.budgetMs ?? RESULTS_BUDGET_MS;
  const now = options.now?.toISOString() ?? null;
  const from = placeOf(ctx.event?.payload);
  const automations = registeredAutomations()
    .filter(({ def }) => from === null || def.key >= from.key)
    .sort((a, b) => (a.def.key < b.def.key ? -1 : 1));
  // Asked only after a piece of work, so that every run comes further than the one before.
  let worked = false;
  const over = () => worked && performance.now() - started >= budgetMs;
  let full = false;
  let failed = false;
  let next: Place | null = null;

  for (const automation of automations) {
    const { key } = automation.def;
    const day = from?.key === key ? from.day : null;
    if (over()) {
      next = { key, day: null };
      break;
    }
    // A run that goes on with the totals comes after one that wrote the figures.
    if (day === null) {
      try {
        if ((await writeFigures(ctx, automation, now)) === RESULTS_BATCH) full = true;
      } catch (error) {
        // These concern the whole tenant, and the runner has its own way with them.
        if (
          error instanceof TenantBusyError ||
          error instanceof TenantNotFoundError ||
          hostingRefusal(error)
        ) {
          throw error;
        }
        ctx.signal.throwIfAborted();
        logFault('results_failed', { key, tenantId: ctx.tenantId }, error);
        failed = true;
      }
      worked = true;
    }
    for (const written of await writtenDays(ctx.db, key, day, now)) {
      if (over()) {
        next = { key, day: written };
        break;
      }
      ctx.signal.throwIfAborted();
      await putTotals(ctx.db, key, written);
      worked = true;
    }
    if (next) break;
  }

  // The next run meets a failed automation again, and the last one fails.
  if (full) return { again: { afterSeconds: 1 } };
  // Going on ends the event of this run, so nothing would try the failed automation again; and
  // without an event every try would start one more run for the rest. So the last try goes on.
  if (next && (!failed || ctx.lastAttempt)) await goOn(ctx, next);
  if (failed) throw new AutomationFault('results_failed');
}

/** Defines the job and its daily schedule, unless this process knows it already. */
export function registerAutomationsResultsJob(): void {
  if (jobByName(AUTOMATIONS_RESULTS_JOB)) return;
  const job = defineJob({
    name: AUTOMATIONS_RESULTS_JOB,
    queue: 'bulk',
    feature: 'automations.trials',
    // The schedule finds the same work again once the account is open, so no event waits open in the
    // outbox for one that is shut (../jobs/accounts.ts, review R5).
    account: 'drops',
    handler: (ctx) => automationsResultsRun(ctx),
  });
  defineSchedule({ name: AUTOMATIONS_RESULTS_JOB, job, everySeconds: 86_400 });
}
