// The alert rules of the data lifecycle (track T11F, T11FS11; docs/design/part-11.md 2.21,
// Q11.86; docs/HOWTO.md "Add an alert rule"). The `rules` part of the fleet tick evaluates them
// after the rules of T11D (`fleet/tick.ts`, `defaultFleetParts`).
//
//   lifecycle_failed  warning, operation   300 s  a failed operation of the last 7 days, not
//                                                 followed by a done one of its tenant and kind
//   archive_refused   critical, database   300 s  the drop of an archived month was refused
//                                                 for unexpected rows
//   partitions_short  warning, database   3600 s  the dated parts end too soon
//   default_rows      warning, database   3600 s  rows in a default part
//   deletion_due      info, tenant        3600 s  an automatic deletion within 7 days
//
// The rules read platform tables, and for the two parts rules the parts of each tenant database
// (`datedPartsStatus` and `datedPartsReport`, the thresholds of the hourly warning of T11A). No
// record and no tenant row is read. A database that cannot be read is named in the log and its open
// alerts stay as they are, while the others are judged; so is one without an admin connection.
import {
  authDb,
  type DatedPartsWarning,
  datedPartsDatabaseIds,
  datedPartsReport,
  datedPartsStatus,
} from '@erp/db';
import {
  type AlertCondition,
  type AlertRule,
  type AlertRuleContext,
  defineAlertRule,
  fitsParamKind,
} from '../fleet/alerts.ts';
import { askEach, servedDatabaseIds } from '../fleet/databases.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 86_400_000;

/** `lifecycle_failed`: a failed operation counts this many days. */
export const LIFECYCLE_FAILED_DAYS = 7;
/** `deletion_due`: an automatic deletion counts from this many days before its `not_before`. */
export const DELETION_DUE_DAYS = 7;

/**
 * The error codes of the runners of the deletion and the export, their stores and sources, and of
 * the tick; any other code is `other`.
 */
export const LIFECYCLE_ERROR_CODES: readonly string[] = Object.freeze([
  'tenant_gone',
  'restore_open',
  'stripe_cancel_failed',
  'no_store',
  'cursor_lost',
  'deletion_running',
  'other_region',
  'no_primary_key',
  'too_many_attempts',
  'store_failed',
  'resume_failed',
  'closed',
  'source_unavailable',
  'source_failed',
  'snapshot_invalid_override',
  'snapshot_host_refused',
  'snapshot_no_database',
  'other',
]);

/** The registered dated parents, without their schema `tenant`. */
export const DATED_TABLES: readonly string[] = Object.freeze(['audit_log_v2', 'outbox_v2']);

const restriction = (ids: readonly string[] | undefined): string[] | null =>
  ids ? ids.filter((id) => UUID.test(id)) : null;

export const LIFECYCLE_FAILED_RULE: AlertRule = defineAlertRule({
  code: 'lifecycle_failed',
  severity: 'warning',
  subjectKind: 'operation',
  everySeconds: 300,
  params: { kind: ['delete', 'export'], tenantId: 'uuid', code: LIFECYCLE_ERROR_CODES },
  async evaluate(ctx) {
    const since = new Date(ctx.now.getTime() - LIFECYCLE_FAILED_DAYS * DAY_MS);
    const rows = await authDb('admin').query<{
      id: string;
      tenant_id: string;
      kind: string;
      error_code: string | null;
    }>(
      `select o.id::text as id, o.tenant_id::text as tenant_id, o.kind, o.error_code
         from platform.tenant_operations o
        where o.state = 'failed' and coalesce(o.finished_at, o.created_at) >= $1::timestamptz
          and ($2::uuid[] is null or o.tenant_id = any($2::uuid[]))
          and not exists (
                select 1 from platform.tenant_operations d
                 where d.tenant_id = o.tenant_id and d.kind = o.kind and d.state = 'done'
                   and coalesce(d.finished_at, d.created_at)
                       > coalesce(o.finished_at, o.created_at))
        order by o.id`,
      [since.toISOString(), restriction(ctx.tenantIds)],
    );
    return rows.map(
      (row): AlertCondition => ({
        key: `lifecycle_failed:${row.id}`,
        subjectId: row.id,
        params: {
          kind: row.kind,
          tenantId: row.tenant_id,
          code:
            row.error_code !== null && LIFECYCLE_ERROR_CODES.includes(row.error_code)
              ? row.error_code
              : 'other',
        },
      }),
    );
  },
});

export const ARCHIVE_REFUSED_RULE: AlertRule = defineAlertRule({
  code: 'archive_refused',
  severity: 'critical',
  subjectKind: 'database',
  everySeconds: 300,
  params: { databaseId: 'databaseId', month: 'month' },
  async evaluate(ctx) {
    const only = ctx.databaseIds !== undefined ? [...ctx.databaseIds] : null;
    const rows = await authDb('admin').query<{ database_id: string; month: string }>(
      `select distinct database_id, to_char(period_from at time zone 'UTC', 'YYYY-MM') as month
         from platform.archive_runs
        where state = 'failed' and error_code = 'unexpected_rows'
          and ($1::text[] is null or database_id = any($1::text[]))
        order by database_id, month`,
      [only],
    );
    return rows
      .filter((r) => fitsParamKind('databaseId', r.database_id) && fitsParamKind('month', r.month))
      .map((r) => ({
        key: `archive_refused:${r.database_id}:${r.month}`,
        subjectId: r.database_id,
        params: { databaseId: r.database_id, month: r.month },
      }));
  },
});

/** The databases the parts rules read: the restriction, else those in use. */
async function partsDatabasesOf(ctx: AlertRuleContext): Promise<string[]> {
  const ids = ctx.databaseIds ?? (await servedDatabaseIds());
  return ids.filter((id) => fitsParamKind('databaseId', id));
}

/**
 * Whether a database has an admin connection. Their list fails as a whole for one credential that
 * does not open; then every database counts as having one, and each is asked.
 */
async function adminConnections(): Promise<(databaseId: string) => boolean> {
  try {
    const ids = new Set((await datedPartsDatabaseIds()).map((id) => id.toLowerCase()));
    return (databaseId) => ids.has(databaseId.toLowerCase());
  } catch {
    return () => true;
  }
}

/** The warnings `code` of every database's report at `ctx.now`, of the registered parents. */
async function partsWarnings(
  ctx: AlertRuleContext,
  code: DatedPartsWarning['code'],
): Promise<{ databaseId: string; table: string; warning: DatedPartsWarning }[]> {
  const out: { databaseId: string; table: string; warning: DatedPartsWarning }[] = [];
  const connected = await adminConnections();
  await askEach(
    ctx,
    code === 'overflow' ? 'default_rows' : 'partitions_short',
    await partsDatabasesOf(ctx),
    async (databaseId) => {
      if (!connected(databaseId)) {
        throw Object.assign(new Error('no admin connection'), { code: 'no_admin_connection' });
      }
      const report = datedPartsReport(await datedPartsStatus(databaseId), ctx.now);
      for (const warning of report.warnings) {
        if (warning.code !== code) continue;
        const table = warning.table.replace(/^tenant\./, '');
        if (!DATED_TABLES.includes(table)) {
          console.error(`fleet: ${code}.unknown_table left out`);
          continue;
        }
        out.push({ databaseId, table, warning });
      }
    },
  );
  return out;
}

export const PARTITIONS_SHORT_RULE: AlertRule = defineAlertRule({
  code: 'partitions_short',
  severity: 'warning',
  subjectKind: 'database',
  everySeconds: 3600,
  params: { databaseId: 'databaseId', table: DATED_TABLES },
  async evaluate(ctx) {
    return (await partsWarnings(ctx, 'horizon_short')).map(({ databaseId, table }) => ({
      key: `partitions_short:${databaseId}:${table}`,
      subjectId: databaseId,
      params: { databaseId, table },
    }));
  },
});

export const DEFAULT_ROWS_RULE: AlertRule = defineAlertRule({
  code: 'default_rows',
  severity: 'warning',
  subjectKind: 'database',
  everySeconds: 3600,
  params: { databaseId: 'databaseId', table: DATED_TABLES, rows: 'count' },
  async evaluate(ctx) {
    return (await partsWarnings(ctx, 'overflow')).map(({ databaseId, table, warning }) => ({
      key: `default_rows:${databaseId}:${table}`,
      subjectId: databaseId,
      // An estimate above 0 is at least one row.
      params: { databaseId, table, rows: Math.max(1, Math.round(warning.estRows ?? 0)) },
    }));
  },
});

export const DELETION_DUE_RULE: AlertRule = defineAlertRule({
  code: 'deletion_due',
  severity: 'info',
  subjectKind: 'tenant',
  everySeconds: 3600,
  params: { tenantId: 'uuid', day: 'day' },
  async evaluate(ctx) {
    const until = new Date(ctx.now.getTime() + DELETION_DUE_DAYS * DAY_MS);
    // Automatic: no staff member asked for it. An overdue one still queued counts.
    const rows = await authDb('admin').query<{ tenant_id: string; day: string }>(
      `select tenant_id::text as tenant_id,
              to_char(not_before at time zone 'UTC', 'YYYY-MM-DD') as day
         from platform.tenant_operations
        where kind = 'delete' and state = 'queued' and requested_by is null
          and not_before <= $1::timestamptz
          and ($2::uuid[] is null or tenant_id = any($2::uuid[]))
        order by tenant_id`,
      [until.toISOString(), restriction(ctx.tenantIds)],
    );
    return rows.map((r) => ({
      key: `deletion_due:${r.tenant_id}`,
      subjectId: r.tenant_id,
      params: { tenantId: r.tenant_id, day: r.day },
    }));
  },
});

/** The rules of the data lifecycle, in the order the part evaluates them. */
export const LIFECYCLE_RULES: readonly AlertRule[] = Object.freeze([
  LIFECYCLE_FAILED_RULE,
  ARCHIVE_REFUSED_RULE,
  PARTITIONS_SHORT_RULE,
  DEFAULT_ROWS_RULE,
  DELETION_DUE_RULE,
]);
