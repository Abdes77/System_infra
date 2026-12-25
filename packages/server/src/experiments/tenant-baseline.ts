// What is normal for a goal of a tenant's own tests (design part 43), read from the totals of the
// tests of the same kind that ended: a unit's row keeps no value, and it is deleted 30 days after the
// end. What both homes ask before they read stands here too. Only numbers leave.
import type { TenantDb } from '@erp/db';
import type { Goal, Scope } from '@erp/experiments';
import { type BaselineFigures, figuresOfTotals } from './baseline.ts';
import { ExperimentError } from './errors.ts';
import { type TestKind, testKind } from './kinds.ts';

const DAY = 86_400_000;
/** How far back a baseline looks. */
export const BASELINE_DAYS = 180;

/** `fallback`: for a goal of revenue without any paying company. */
export interface BaselineOptions {
  now: Date;
  fallback?: { seatMinor: number; payShare: number; days: number };
}

/** The oldest moment a baseline looks at. */
export const baselineSince = (now: Date): Date => new Date(now.getTime() - BASELINE_DAYS * DAY);

/** The registered kind of `scope`, and the goal asked for: without one the kind's own winner goal. */
export function askedGoal(
  scope: Scope,
  key: string,
  subject: string,
  goal?: Goal,
): { kind: TestKind; goal: Goal } {
  const kind = testKind(key);
  if (!kind) throw new ExperimentError('unknown_kind');
  if (kind.scope !== scope) throw new ExperimentError('wrong_home');
  const asked = goal ?? kind.goals(subject).find((g) => g.role === 'winner');
  if (!asked) throw new ExperimentError('invalid', { issues: [{ path: 'goals', code: 'winner' }] });
  return { kind, goal: asked };
}

/** What a stored goal must hold to be the goal asked for: another currency is another amount. */
export const sameGoal = ({ key, measure, currency }: Goal): string =>
  JSON.stringify([{ key, measure, currency }]);

/** The totals of the ended tests of a kind for one goal, summed. */
export interface EndedTotals extends Record<string, unknown> {
  /** Of version `a`. */
  n: number;
  sum: number;
  squares: number;
  hits: number;
  /** Units of every version. */
  units: number;
  /** The days on which the units counted here came, one after the other (`unitDays`). */
  days: number;
}

/**
 * SQL: the days on which the counted units of the ended test `e` came; `goalKey` is the parameter
 * that holds the goal's key. No new unit comes after `intake_until`, unless a winner is in use and
 * watched. Results the engine measures itself stop at the end of a test: a unit of the last
 * `afterHours` has none, so these days do not count either. The forecast adds them as a wait.
 */
export function unitDays({ measure }: TestKind, goalKey: string): string {
  const wait = measure
    ? `(select max((g ->> 'afterHours')::float8) from jsonb_array_elements(e.goals) g
         where g ->> 'key' = ${goalKey}) * interval '1 hour'`
    : `interval '0'`;
  return `greatest(0, extract(epoch from
    least(e.ended_at - ${wait}, case when e.watch_from is null then e.intake_until end)
      - e.started_at) / 86400)`;
}

export function figuresOfEnded(ended: EndedTotals): BaselineFigures {
  const { n, sum, squares, hits, units, days } = ended;
  return figuresOfTotals({ n, sum, squares, hits }, units / Math.max(1, days));
}

/**
 * The figures of `goal`, or of the kind's own winner goal, from the tenant's tests of this kind that
 * ended in the last 180 days; zeros when there is none. `fallback` is for revenue, which no test of a
 * tenant measures, so it changes nothing here.
 */
export async function tenantBaselineOf(
  db: TenantDb,
  kindKey: string,
  subject: string,
  opts: BaselineOptions & { goal?: Goal },
): Promise<BaselineFigures> {
  const { kind, goal } = askedGoal('tenant', kindKey, subject, opts.goal);
  const [ended] = await db.read((tx) =>
    tx.query<EndedTotals>(
      `with ended as (
         select sum(t.n) filter (where t.version = 'a') as n,
                sum(t.sum) filter (where t.version = 'a') as sum,
                sum(t.squares) filter (where t.version = 'a') as squares,
                sum(t.hits) filter (where t.version = 'a') as hits,
                sum(t.n) as units,
                ${unitDays(kind, '$3')} as days
           from tenant.experiments e
           join tenant.experiment_totals t
             on t.tenant_id = e.tenant_id and t.test_id = e.id and t.goal = $3
          where e.tenant_id = $1::uuid and e.kind = $2 and e.goals @> $4::text::jsonb
            and e.ended_at >= $5::timestamptz and e.ended_at <= $6::timestamptz
          group by e.tenant_id, e.id)
       select coalesce(sum(n), 0)::float8 as n, coalesce(sum(sum), 0)::float8 as sum,
              coalesce(sum(squares), 0)::float8 as squares, coalesce(sum(hits), 0)::float8 as hits,
              coalesce(sum(units), 0)::float8 as units, coalesce(sum(days), 0)::float8 as days
         from ended`,
      [
        db.tenantId,
        kindKey,
        goal.key,
        sameGoal(goal),
        baselineSince(opts.now).toISOString(),
        opts.now.toISOString(),
      ],
    ),
  );
  return figuresOfEnded(ended as EndedTotals);
}
