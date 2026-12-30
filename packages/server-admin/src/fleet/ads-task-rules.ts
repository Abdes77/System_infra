// The alert rules of the tasks of managed advertising (autobuild/SPEC.md Q41.1260, steps TADMS12a and
// TADMS25a):
//
//   ads_task_old         warning, platform   3600 s  staff tasks open for more than 3 days, counted
//   ads_deposit_unclear  critical, tenant     300 s  a transfer of money that nobody can explain
//   ads_invoice_mismatch critical, tenant     300 s  a platform's invoice, its figures and our ledger differ
//   ads_account_twice    warning, tenant      300 s  two accounts made for one request
//
// They read `platform.ads_tasks` only. All but the first make one alert per open task, so that a second
// one is mailed too; its params are the id of the task and of its tenant, never the task's own
// params or subject (a platform's account id). A task can be without a tenant.
import { authDb } from '@erp/db';
import {
  type AlertCondition,
  type AlertRule,
  type AlertRuleContext,
  defineAlertRule,
} from './alerts.ts';

/** A staff task counts as old when it has been open for more than this many days. */
export const ADS_TASK_OLD_DAYS = 3;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The restriction of the evaluation to tenants; null: none. */
const tenantsOf = (ctx: AlertRuleContext): string[] | null =>
  ctx.tenantIds ? ctx.tenantIds.filter((id) => UUID.test(id)) : null;

const OPEN_FOR_STAFF = `state = 'open' and "for" = 'staff'
  and ($1::uuid[] is null or tenant_id = any($1::uuid[]))`;

export const ADS_TASK_OLD_RULE: AlertRule = defineAlertRule({
  code: 'ads_task_old',
  severity: 'warning',
  subjectKind: 'platform',
  everySeconds: 3600,
  params: { count: 'count' },
  async evaluate(ctx) {
    const [row] = await authDb('admin').query<{ count: number }>(
      `select count(*)::int as count from platform.ads_tasks
        where ${OPEN_FOR_STAFF} and opened_at < $2::timestamptz - make_interval(hours => $3::int)`,
      [tenantsOf(ctx), ctx.now.toISOString(), ADS_TASK_OLD_DAYS * 24],
    );
    const count = row?.count ?? 0;
    return count === 0 ? [] : [{ key: 'ads_task_old', subjectId: null, params: { count } }];
  },
});

/** One alert for each open task of `task`. */
const taskRule = (code: string, severity: AlertRule['severity'], task: string): AlertRule =>
  defineAlertRule({
    code,
    severity,
    subjectKind: 'tenant',
    everySeconds: 300,
    params: { taskId: 'uuid', tenantId: 'uuid' },
    async evaluate(ctx) {
      const rows = await authDb('admin').query<{ id: string; tenant_id: string | null }>(
        `select id::text as id, tenant_id::text as tenant_id from platform.ads_tasks
          where ${OPEN_FOR_STAFF} and code = $2 order by opened_at, id`,
        [tenantsOf(ctx), task],
      );
      return rows.map(
        ({ id, tenant_id: tenantId }): AlertCondition => ({
          key: `${code}:${id}`,
          subjectId: tenantId,
          params: { taskId: id, ...(tenantId !== null && { tenantId }) },
        }),
      );
    },
  });

export const ADS_DEPOSIT_UNCLEAR_RULE = taskRule(
  'ads_deposit_unclear',
  'critical',
  'deposit_unclear',
);
export const ADS_INVOICE_MISMATCH_RULE = taskRule(
  'ads_invoice_mismatch',
  'critical',
  'invoice_mismatch',
);
export const ADS_ACCOUNT_TWICE_RULE = taskRule('ads_account_twice', 'warning', 'account_twice');

export const ADS_TASK_RULES: readonly AlertRule[] = [
  ADS_TASK_OLD_RULE,
  ADS_DEPOSIT_UNCLEAR_RULE,
  ADS_INVOICE_MISMATCH_RULE,
  ADS_ACCOUNT_TWICE_RULE,
];
