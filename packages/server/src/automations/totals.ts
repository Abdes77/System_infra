// The totals of a tenant's day (track TSI1, docs/design/part-44.md section 6): counted from the
// tenant's own rows and set on the platform as a whole, never added, so a kill or a repeated call
// loses and doubles nothing. Also the tenant's own mean behind a figure of type `ratio`.
import type { AutomationFigureTotal, AutomationTotals, TenantDb } from '@erp/db';
import { AutomationFault, automationPlatform, logFault, timeLimit } from './memory.ts';
import { automationByKey } from './registry.ts';

const PUT_MS = 2_000;
/** The names `platform_api.automation_totals_put` takes; one other name would refuse all totals. */
const NAME = /^[a-z][a-z_]{0,39}$/;

type GroupRow = Omit<AutomationTotals, 'figures' | 'pairs'> & {
  number: number;
  trial: string;
  stage: number;
  seq: string;
  figures: ({ figure: string; counted: boolean } & AutomationFigureTotal)[] | null;
};

// One statement, so one snapshot: a reading with more writes in it always has the higher `seq`.
const DAY = `with r as materialized (
    select number, trial_id, stage, arm is not null as counted, began_at, runs, failures, touches,
           mosts, quiet, figures
      from tenant.automation_units
     where tenant_id = $1::uuid and key = $2
       and began_at >= ($3::text::date)::timestamp at time zone 'UTC'
       and began_at < ($3::text::date + 1)::timestamp at time zone 'UTC'
  ), f as (
    select r.number, r.trial_id, r.stage, r.counted, e.key, (e.value ->> 'value')::float8 as x
      from r cross join lateral jsonb_each(r.figures) e
     where e.key = any($4::text[]) and jsonb_typeof(e.value -> 'value') = 'number'
  ), f_sums as (
    select number, trial_id, stage, key, counted, count(*)::int as n, sum(x) as sum,
           sum(x * x) as squares, (count(*) filter (where x <> 0))::int as non_zero
      from f group by number, trial_id, stage, key, counted
  ), q_sums as (
    select r.number, r.trial_id, r.stage, q.reason, count(*)::int as n
      from r cross join lateral unnest(r.quiet) q(reason)
     where q.reason = any($5::text[])
     group by r.number, r.trial_id, r.stage, q.reason
  ), g as (
    select number, trial_id, stage, count(*)::int as units,
           (count(*) filter (where counted))::int as counted,
           sum(runs)::float8 as runs,
           (count(*) filter (where failures > 0))::int as failures,
           (count(*) filter (where touches > 0))::int as touches,
           (count(*) filter (where mosts > 0))::int as mosts,
           sum(runs + cardinality(quiet)
               + (select count(*) from jsonb_object_keys(r.figures)))::text as seq,
           min((select min(r.began_at + d.after * interval '1 hour')
                  from jsonb_to_recordset($6::jsonb) d(key text, after float8)
                 where not r.figures ? d.key)) as due
      from r group by number, trial_id, stage
  )
  select g.number, g.trial_id::text as trial, g.stage, g.units, g.counted, g.runs, g.failures,
         g.touches, g.mosts, g.seq,
         to_char(g.due at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "dueAt",
         coalesce((select jsonb_object_agg(q.reason, q.n) from q_sums q
                    where (q.number, q.trial_id, q.stage) = (g.number, g.trial_id, g.stage)),
                  '{}') as quiet,
         (select jsonb_agg(jsonb_build_object('figure', s.key, 'counted', s.counted, 'n', s.n,
                             'sum', s.sum, 'squares', s.squares, 'nonZero', s.non_zero))
            from f_sums s
           where (s.number, s.trial_id, s.stage) = (g.number, g.trial_id, g.stage)) as figures
    from g order by g.number, g.trial_id, g.stage`;

/** The figures that have a value; `all` is the counted units and the others. */
function figuresOf(parts: GroupRow['figures']): AutomationTotals['figures'] {
  const out: AutomationTotals['figures'] = {};
  for (const { figure, counted, n, sum, squares, nonZero } of parts ?? []) {
    const none = { n: 0, sum: 0, squares: 0, nonZero: 0 };
    out[figure] ??= { counted: none, all: { ...none } };
    const total = out[figure];
    if (counted) total.counted = { n, sum, squares, nonZero };
    total.all.n += n;
    total.all.sum += sum;
    total.all.squares += squares;
    total.all.nonZero += nonZero;
  }
  return out;
}

/**
 * Computes the totals of the tenant's units that began on `day` (UTC, `2026-12-24`), one per
 * version, trial and stage, and hands them to the platform. `seq` counts what was written to the
 * rows, so a slow older reading never replaces a newer one. A grade does not count for `dueAt`: its
 * value comes with TSI3 (P12). At most two seconds; a failure is one log line, and the next call for
 * this day repairs it.
 */
export async function putTotals(db: TenantDb, key: string, day: string): Promise<void> {
  const limit = timeLimit(PUT_MS);
  let over = false;
  const work = async (): Promise<void> => {
    const def = automationByKey(key)?.def;
    if (def === undefined) throw new AutomationFault('not_registered');
    const figures = def.figures.filter((f) => NAME.test(f.key));
    const open = def.figures.filter((f) => f.type !== 'grade');
    const groups = await db.read((tx) =>
      tx.query<GroupRow>(DAY, [
        tx.tenantId,
        key,
        day,
        figures.map((f) => f.key),
        (def.quietEnds ?? []).filter((reason) => NAME.test(reason)),
        JSON.stringify(open.map(({ key, after }) => ({ key, after }))),
      ]),
    );
    let failed: { error: unknown } | null = null;
    for (const { number, trial, stage, seq, figures: parts, ...counts } of groups) {
      if (over) return;
      const totals = { ...counts, pairs: 0, figures: figuresOf(parts) };
      try {
        await automationPlatform().automation_totals_put(
          db.tenantId,
          key,
          number,
          trial,
          stage,
          day,
          Number(seq),
          totals,
        );
      } catch (error) {
        // The totals of the other versions do not wait for this one.
        failed ??= { error };
      }
    }
    if (failed) throw failed.error;
  };
  try {
    await limit.race(work());
  } catch (error) {
    logFault('totals_failed', { key, tenantId: db.tenantId }, error);
  } finally {
    over = true;
    limit.end();
  }
}

const MEAN_UNITS = 200;
const MEAN_LEAST = 5;

/**
 * The tenant's own mean behind a ratio: of the raw numbers of its 200 newest units of this
 * automation that began before `beganAt` and have one, of any version. Null under 5 of them, or
 * when it is 0.
 */
export async function meanBefore(
  db: TenantDb,
  key: string,
  figure: string,
  beganAt: string,
): Promise<number | null> {
  const [row] = await db.read((tx) =>
    tx.query<{ n: number; mean: number | null }>(
      `select count(*)::int as n, avg(x.raw) as mean
         from (select (figures -> $3::text ->> 'raw')::float8 as raw from tenant.automation_units
                where tenant_id = $1::uuid and key = $2 and began_at < $4::text::timestamptz
                  and jsonb_typeof(figures -> $3::text -> 'raw') = 'number'
                order by began_at desc, unit, number limit $5::int) x`,
      [tx.tenantId, key, figure, beganAt, MEAN_UNITS],
    ),
  );
  return row && row.n >= MEAN_LEAST && row.mean ? row.mean : null;
}
