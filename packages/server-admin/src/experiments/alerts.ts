// The seven alert rules of the brake of the test engine (design part 43; docs/HOWTO.md, "Add an alert
// rule"): staff are told when a winner waits, was put into use, went back, turned worse or could not be
// taken back, when nothing could be given out, and when a watch is silent. Nothing needs an answer to
// stay safe, and an alert closes by itself when its condition is gone. The rule about results that never
// came is `experiment_figures_missing` in figures.ts.
//
// Every rule is one statement over platform tables: the rows of the platform's own tests, and of a
// tenant's tests the index row or the counts of the platform. No kind, subject, name or limit code gets
// into an alert; its words name the test by id and its details hold the tenant's id.
//
// A tenant's silent watch has no rule: `watched_until` lies in the tenant, and rules read platform
// tables only. It is safe by itself (after 3 hours the old version is given), and a job that fails
// raises `jobs_failing`, but only from 20 open failures over all tenants on (`JOBS_FAILING_OPEN`).
//
// A tenant's test that ends because somebody changed what was in use before its winner was put into use
// (`stopped`, code `changed_since`) raises `experiment_undo_blocked`, as one of the platform does: its watch
// counts it under the same reserved code as an undo that was blocked, for version `a`.
import { authDb } from '@erp/db';
import {
  type AlertParamKind,
  type AlertRule,
  type AlertRuleContext,
  type AlertSeverity,
  defineAlertRule,
} from '../fleet/alerts.ts';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** A test that no watch has confirmed yet is silent after so long. */
const FIRST_LOOK_MS = 5 * 60_000;
const LIMIT = 200;

/**
 * What a statement answers: the test (or, of an act without one, the id it was counted under), the
 * tenant of a tenant's test, and a time, a count or the mark of an apply without a test.
 */
interface Found {
  id: string;
  tenantId: string | null;
  at?: Date;
  total?: number;
  noTest?: boolean;
}

export interface AlertStatement {
  text: string;
  values: unknown[];
}

const before = (ctx: AlertRuleContext, ms: number): string =>
  new Date(ctx.now.getTime() - ms).toISOString();

const only = (ctx: AlertRuleContext): string[] | null =>
  ctx.tenantIds === undefined ? null : [...ctx.tenantIds];

/** Restricts rows of tenants to `$1`; rows of the platform have no tenant and stay. */
const ofTenants = '($1::uuid[] is null or tenant_id = any($1::uuid[]))';

const ordered = (parts: readonly string[]): string =>
  `select * from (${parts.join(' union all ')}) x order by id limit ${LIMIT}`;

/**
 * The platform's rows (`id`, then `more` columns) that `platform` picks from `platform.experiments e`,
 * and the index rows of tenants that `tenant` picks. `$1` restricts the tenants.
 */
const platformOrIndex = (
  platform: string,
  tenant: string,
  more: { platform?: string; tenant?: string } = {},
): string =>
  ordered([
    `select e.id::text as id, null::text as "tenantId"${more.platform ?? ''}
       from platform.experiments e where ${platform}`,
    `select test_id::text, tenant_id::text${more.tenant ?? ''}
       from platform.experiment_index where ${tenant} and ${ofTenants}`,
  ]);

/** What a tenant's watch counted for staff under a reserved code since `$2`. */
const toldSince = (code: 'engine.worse' | 'engine.undo_blocked', more = ''): string =>
  `select test_id::text as id, tenant_id::text as "tenantId", max(last_at) as at, false as "noTest"
     from platform.experiment_touches
    where code = '${code}' and last_at >= $2::timestamptz and tenant_id is not null and ${ofTenants}
      ${more}
    group by test_id, tenant_id`;

/** No longer once the platform heard that the test of the refusal ended: its winner is watched no more. */
const NOT_ENDED = `and not exists (
        select 1 from platform.experiment_index i
         where i.tenant_id = experiment_touches.tenant_id and i.test_id = experiment_touches.test_id
           and i.state = 'ended')`;

interface Spec {
  code: string;
  severity: AlertSeverity;
  everySeconds: number;
  params: Record<string, AlertParamKind>;
  statement(ctx: AlertRuleContext): AlertStatement;
}

const SPECS: readonly Spec[] = [
  {
    code: 'experiment_waits',
    severity: 'warning',
    everySeconds: 300,
    params: {},
    statement: (ctx) => ({
      text: platformOrIndex(`e.state = 'waits'`, `state = 'waits'`),
      values: [only(ctx)],
    }),
  },
  {
    code: 'experiment_applied',
    severity: 'warning',
    everySeconds: 300,
    params: {},
    statement: (ctx) => ({
      text: platformOrIndex(
        `e.state = 'watching' and exists (
           select 1 from platform.experiment_applies a
            where a.test_id = e.id and a.undone_at is null and a.by in ('ai', 'kind'))`,
        `state = 'watching'`,
      ),
      values: [only(ctx)],
    }),
  },
  {
    code: 'experiment_returned',
    severity: 'warning',
    everySeconds: 300,
    params: { at: 'time' },
    statement: (ctx) => ({
      text: platformOrIndex(
        `e.ended_at >= $2::timestamptz and e.outcome = 'returned'`,
        `updated_at >= $2::timestamptz and outcome = 'returned'`,
        { platform: ', e.ended_at as at', tenant: ', updated_at' },
      ),
      values: [only(ctx), before(ctx, 7 * DAY_MS)],
    }),
  },
  {
    code: 'experiment_worse',
    severity: 'warning',
    everySeconds: 300,
    params: { at: 'time' },
    statement: (ctx) => ({
      text: ordered([
        `select e.id::text as id, null::text as "tenantId", max(v.at) as at, false as "noTest"
           from platform.experiments e
           join platform.experiment_events v
             on v.test_id = e.id and v.event = 'worse' and v.at >= e.watch_from
          where e.state = 'watching'
          group by e.id`,
        toldSince('engine.worse', NOT_ENDED),
      ]),
      values: [only(ctx), before(ctx, DAY_MS)],
    }),
  },
  {
    code: 'experiment_undo_blocked',
    severity: 'warning',
    everySeconds: 300,
    params: { at: 'time', apply: 'uuid' },
    statement: (ctx) => ({
      text: ordered([
        `select coalesce(test_id, a.id)::text as id, null::text as "tenantId", undo_refused_at as at,
                test_id is null as "noTest"
           from platform.experiment_applies a
          where undone_at is null and undo_refused_at >= $2::timestamptz`,
        // The winner was not put into use, because somebody changed what was in use while it was tested.
        `select e.id::text, null::text, e.ended_at, false
           from platform.experiments e
          where e.ended_at >= $2::timestamptz and e.outcome = 'stopped'
            and e.outcome_code = 'changed_since'
            and not exists (
              select 1 from platform.experiment_applies a
               where a.test_id = e.id and a.undone_at is null
                 and a.undo_refused_at >= $2::timestamptz)`,
        toldSince('engine.undo_blocked'),
      ]),
      values: [only(ctx), before(ctx, 7 * DAY_MS)],
    }),
  },
  {
    code: 'experiment_none_allowed',
    severity: 'critical',
    everySeconds: 60,
    params: { count: 'count', at: 'time' },
    statement: (ctx) => ({
      text: ordered([
        `select test_id::text as id, tenant_id::text as "tenantId", max(last_at) as at,
                sum(count)::float8 as total
           from platform.experiment_touches
          where last_at >= $2::timestamptz and version = 'a' and code not like 'engine.%'
            and (tenant_id is null or ${ofTenants})
          group by test_id, tenant_id`,
      ]),
      values: [only(ctx), before(ctx, HOUR_MS)],
    }),
  },
  {
    code: 'experiment_watch_silent',
    severity: 'critical',
    everySeconds: 60,
    params: { at: 'time' },
    statement: (ctx) => ({
      text: ordered([
        `select id::text as id, null::text as "tenantId", coalesce(watched_until, started_at) as at
           from platform.experiments
          where state in ('running', 'waits', 'watching') and watched_by = 'engine'
            and (watched_until < $1::timestamptz
                 or (watched_until is null and started_at < $2::timestamptz))`,
      ]),
      values: [ctx.now.toISOString(), before(ctx, FIRST_LOOK_MS)],
    }),
  },
];

/** The statement of each rule, by its code: what its `evaluate` asks. */
export const EXPERIMENT_ALERT_STATEMENTS: Readonly<Record<string, Spec['statement']>> =
  Object.freeze(Object.fromEntries(SPECS.map(({ code, statement }) => [code, statement])));

function ruleOf({ code, severity, everySeconds, params, statement }: Spec): AlertRule {
  return defineAlertRule({
    code,
    severity,
    subjectKind: 'platform',
    everySeconds,
    params: { test: 'uuid', tenantId: 'uuid', ...params },
    async evaluate(ctx) {
      const { text, values } = statement(ctx);
      const rows = await authDb('admin').query<Found & Record<string, unknown>>(text, values);
      return rows.map((row) => ({
        key: `${code}:${row.id}`,
        subjectId: null,
        // Only an undo can be of an apply without a test: its words name the apply.
        ...(row.noTest ? { code: `${code}_no_test` } : {}),
        params: {
          ...(row.noTest ? { apply: row.id } : { test: row.id }),
          ...(row.tenantId ? { tenantId: row.tenantId } : {}),
          ...(row.total === undefined ? {} : { count: Number(row.total) }),
          ...(row.at === undefined ? {} : { at: new Date(row.at).toISOString() }),
        },
      }));
    },
  });
}

const [waits, applied, returned, worse, undoBlocked, noneAllowed, watchSilent] = SPECS.map(
  ruleOf,
) as [AlertRule, AlertRule, AlertRule, AlertRule, AlertRule, AlertRule, AlertRule];

export const experimentWaitsRule = waits;
export const experimentAppliedRule = applied;
export const experimentReturnedRule = returned;
export const experimentWorseRule = worse;
export const experimentUndoBlockedRule = undoBlocked;
export const experimentNoneAllowedRule = noneAllowed;
export const experimentWatchSilentRule = watchSilent;
