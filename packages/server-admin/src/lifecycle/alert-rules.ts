// The alert rules of the data lifecycle (track T11F, T11FS11; docs/design/part-11.md 2.21,
// Q11.86; docs/HOWTO.md "Add an alert rule"). The `rules` part of the fleet tick evaluates them
// after the rules of T11D (`fleet/tick.ts`, `defaultFleetParts`).
//
//   lifecycle_failed  warning, operation   300 s  a failed operation of the last 7 days, not
//                                                 followed by a done one of its tenant and kind;
//                                                 a deletion that failed past its first removal
//                                                 stays until a later one is done: staff finish it
//   archive_refused   critical, database   300 s  the drop of an archived month was refused
//                                                 for unexpected rows
//   partitions_short  warning, database   3600 s  the dated parts end too soon
//   default_rows      warning, database   3600 s  rows in a default part
//   deletion_due      info, tenant        3600 s  an automatic deletion within 7 days
//   deletion_untold   warning, tenant     3600 s  the day of a tenant that is gone (closed, or shut because
//                                                 its subscription ended) passed, but nobody could be
//                                                 told (no usable address, or the notice does not
//                                                 go out), so it is not deleted by itself;
//                                                 never open together with deletion_due
//   deletion_withheld warning, tenant   3600 s  such a tenant with the key is kept, because it has
//                                                 a posted financial document; until it is gone
//                                                 anew, its key is off or staff delete it
//   deletion_refunds  warning, tenant   3600 s  a deletion has waited 30 days for refunds nobody knows
//                                                 the end of; until they are settled or staff cancel
//                                                 them, or the deletion ends another way
//   deletion_advertising warning, tenant 3600 s  a deletion waits for prepaid advertising money: 14 days
//                                                 for a refund, 40 days for anything else, longer than
//                                                 it can take by itself; until it goes on or ends
//   deletion_names    warning, tenant   3600 s  a deletion has held 6 hours for names of the workspace's own
//                     that still stand at the hosting
//   deletion_subscription warning, tenant 3600 s  the data is gone, and for 6 hours Stripe has not ended a
//                                                 subscription that is left
//   deletion_stuck    warning, tenant   3600 s  a closed or ended tenant with the key that can be told should have
//                                                 had its deletion made a day ago, or should have been
//                                                 deleted a day ago, and nothing holds it off: its database
//                                                 does not say whether it has posted documents, say
//   deletion_undone   critical, tenant    3600 s  a deleted tenant stands in the platform database
//                                                 again (it was put back from a backup); it is
//                                                 found on the list in the ops store (`deleted.ts`)
//   restore_source_refused critical, tenant 300 s  a restore of the last 7 days whose stored reference
//                                                 named a copy that is not its own: nothing it named
//                                                 was read or deleted
// and `billing_closed_charged` and `billing_end_left` of `closing.ts`, described there.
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
import { canBeToldSql } from '../auth/tenant-data.ts';
import {
  type AlertCondition,
  type AlertRule,
  type AlertRuleContext,
  defineAlertRule,
  fitsParamKind,
} from '../fleet/alerts.ts';
import { askEach, servedDatabaseIds } from '../fleet/databases.ts';
import { blockedSql, DELETE_AT_SQL, dueSql, heldSql, POSTED_DOCUMENTS } from './auto.ts';
import { BILLING_CLOSED_CHARGED_RULE, BILLING_END_LEFT_RULE } from './closing.ts';
import { AUTOMATIC_REASON, NOTICE_LEAD_MS } from './delete.ts';
import { returnedTenants } from './deleted.ts';
import {
  AUTO_DELETE_FEATURE,
  autoDeleteOnSql,
  CLOSED_OR_GONE_SQL,
  removalBegunSql,
  servedByStaffSql,
  switchedOffSql,
  whenAutoDeletedSql,
} from './operations.ts';
import { opsStore } from './ops-store.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 86_400_000;

/** `lifecycle_failed`: a failed operation counts this many days (a half-done deletion until it is done). */
export const LIFECYCLE_FAILED_DAYS = 7;
/** `deletion_due`: an automatic deletion counts from this many days before its `not_before`. */
export const DELETION_DUE_DAYS = 7;
/** `deletion_refunds`: a deletion that has waited this many days for refunds. */
export const DELETION_REFUNDS_DAYS = 30;
/** `deletion_names`: a deletion that has held this many hours for names still at the hosting. */
export const DELETION_NAMES_HOURS = 6;
/** `deletion_subscription`: Stripe has not ended a subscription of a deleted workspace for this many hours. */
export const DELETION_SUBSCRIPTION_HOURS = 6;
/**
 * `deletion_advertising`: a refund that has not arrived for this many days failed or hangs, and staff
 * pay it back again or book it out.
 */
export const DELETION_ADVERTISING_REFUND_DAYS = 14;
/** The same for any other reason: spending can come for 35 days after the stop, and no longer. */
export const DELETION_ADVERTISING_DAYS = 40;

/**
 * The error codes of the runners of the deletion and the export, their stores and sources, and of
 * the tick; any other code is `other`.
 */
export const LIFECYCLE_ERROR_CODES: readonly string[] = Object.freeze([
  'tenant_gone',
  'other_region',
  'restore_open',
  'stripe_cancel_failed',
  'no_store',
  'cursor_lost',
  'posted_unreadable',
  'refunds_unreadable',
  'kept_rows_changed',
  'document_file_missing',
  'document_file_altered',
  'no_file_store',
  'documents_incomplete',
  'purge_refused',
  'rows_left',
  'not_closed_for_deletion',
  'deletion_running',
  'no_primary_key',
  'too_many_attempts',
  'store_failed',
  'resume_failed',
  'closed',
  'source_unavailable',
  'source_failed',
  'source_refused',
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
      // Which came later is asked of created_at: one clock, the database's, and in the order they were
      // made, as only one of a tenant and kind is open at a time. finished_at is the tick's clock for a
      // failed one and the database's for a deletion that is done.
      `select o.id::text as id, o.tenant_id::text as tenant_id, o.kind, o.error_code
         from platform.tenant_operations o
        where o.state = 'failed'
          and (coalesce(o.finished_at, o.created_at) >= $1::timestamptz or ${removalBegunSql('o')})
          and ($2::uuid[] is null or o.tenant_id = any($2::uuid[]))
          and not exists (
                select 1 from platform.tenant_operations d
                 where d.tenant_id = o.tenant_id and d.kind = o.kind and d.state = 'done'
                   and d.created_at > o.created_at)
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
        where state = 'failed'
          and error_code in ('unexpected_rows', 'archive_file_missing', 'archive_file_size')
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

/**
 * The day an automatic deletion `o` was made for: its tenant's, at least 7 days after it was made.
 * Not `not_before`, which moves on by an hour each time the deletion finds its notice not sent.
 */
const firstDaySql = (): string => `greatest(${DELETE_AT_SQL},
  o.created_at + make_interval(secs => ${NOTICE_LEAD_MS / 1000}))`;

export const DELETION_DUE_RULE: AlertRule = defineAlertRule({
  code: 'deletion_due',
  severity: 'info',
  subjectKind: 'tenant',
  everySeconds: 3600,
  params: { tenantId: 'uuid', day: 'day' },
  async evaluate(ctx) {
    const until = new Date(ctx.now.getTime() + DELETION_DUE_DAYS * DAY_MS);
    // Automatic: no staff member asked for it. An overdue one still queued counts. Not
    // one its switch holds, nor one nobody was told about whose address is gone or whose first day
    // passed: they delete nothing, and `deletion_untold` speaks of the latter. Nor one that waits for
    // refunds or advertising money: its next look is no day of a deletion, and `deletion_refunds` and
    // `deletion_advertising` speak of it.
    const rows = await authDb('admin').query<{ tenant_id: string; day: string }>(
      `select o.tenant_id::text as tenant_id,
              to_char(o.not_before at time zone 'UTC', 'YYYY-MM-DD') as day
         from platform.tenant_operations o
         left join platform.tenants t on t.id = o.tenant_id
        where o.kind = 'delete' and o.state = 'queued' and o.requested_by is null
          and not ${switchedOffSql('o')}
          and not coalesce(o.progress ? 'waitingFor', false)
          and (o.notice_sent_at is not null
               or (${canBeToldSql('o.tenant_id')} and ${firstDaySql()} > $3::timestamptz))
          and o.not_before <= $1::timestamptz
          and ($2::uuid[] is null or o.tenant_id = any($2::uuid[]))
        order by o.tenant_id`,
      [until.toISOString(), restriction(ctx.tenantIds), ctx.now.toISOString()],
    );
    return rows.map((r) => ({
      key: `deletion_due:${r.tenant_id}`,
      subjectId: r.tenant_id,
      params: { tenantId: r.tenant_id, day: r.day },
    }));
  },
});

export const DELETION_UNTOLD_RULE: AlertRule = defineAlertRule({
  code: 'deletion_untold',
  severity: 'warning',
  subjectKind: 'tenant',
  everySeconds: 3600,
  params: { tenantId: 'uuid', day: 'day' },
  async evaluate(ctx) {
    // Without a usable address, or with a deletion whose notice still did not go out on the first
    // day it could have run. Only what this holds back: not a tenant whose deletion staff cancelled, nor
    // one with a deletion that is under way, that staff asked for or whose notice went out.
    // Nor one another region than the control plane's serves: it gets no automatic deletion at all
    // (`servedElsewhere`, finding TS7B-F4), whoever could be told.
    const rows = await authDb('admin').query<{ tenant_id: string; day: string }>(
      `select t.id::text as tenant_id,
              to_char(${DELETE_AT_SQL} at time zone 'UTC', 'YYYY-MM-DD') as day
         from platform.tenants t
        where ${servedByStaffSql('t')}
          and ($2::uuid[] is null or t.id = any($2::uuid[]))
          and ${whenAutoDeletedSql(`${DELETE_AT_SQL} <= $1::timestamptz`)}
          and (not ${canBeToldSql('t.id')}
               or exists (
                select 1 from platform.tenant_operations o
                 where o.tenant_id = t.id and o.kind = 'delete' and o.state = 'queued'
                   and o.requested_by is null and o.reason = '${AUTOMATIC_REASON}'
                   and o.notice_sent_at is null and not ${switchedOffSql('o')}
                   and ${firstDaySql()} <= $1::timestamptz))
          and not exists (
                select 1 from platform.tenant_operations o
                 where o.tenant_id = t.id and o.kind = 'delete'
                   and (o.state in ('running', 'done')
                        or (o.state = 'queued' and not ${switchedOffSql('o')}
                            and (o.requested_by is not null or o.notice_sent_at is not null))
                        or ${heldSql('o')}))
        order by t.id`,
      [ctx.now.toISOString(), restriction(ctx.tenantIds)],
    );
    return rows.map((r) => ({
      key: `deletion_untold:${r.tenant_id}`,
      subjectId: r.tenant_id,
      params: { tenantId: r.tenant_id, day: r.day },
    }));
  },
});

export const DELETION_WITHHELD_RULE: AlertRule = defineAlertRule({
  code: 'deletion_withheld',
  severity: 'warning',
  subjectKind: 'tenant',
  everySeconds: 3600,
  params: { tenantId: 'uuid', day: 'day' },
  async evaluate(ctx) {
    // The hold is the operation itself, so no tenant database is asked here. `deletion_untold` leaves
    // out every tenant with a hold, so the two are never open together.
    const rows = await authDb('admin').query<{ tenant_id: string; day: string }>(
      `select t.id::text as tenant_id,
              to_char(${DELETE_AT_SQL} at time zone 'UTC', 'YYYY-MM-DD') as day
         from platform.tenants t
        where ($1::uuid[] is null or t.id = any($1::uuid[]))
          and ${autoDeleteOnSql('t.id')}
          and exists (
                select 1 from platform.tenant_operations o
                 where o.tenant_id = t.id and o.kind = 'delete'
                   and o.error_code = '${POSTED_DOCUMENTS}' and ${heldSql('o')})
          and not exists (
                select 1 from platform.tenant_operations o
                 where o.tenant_id = t.id and o.kind = 'delete'
                   and o.state in ('queued', 'running', 'done'))
        order by t.id`,
      [restriction(ctx.tenantIds)],
    );
    return rows.map((r) => ({
      key: `deletion_withheld:${r.tenant_id}`,
      subjectId: r.tenant_id,
      params: { tenantId: r.tenant_id, day: r.day },
    }));
  },
});

/** That deletion `o` waits for it and its tenant `t` is still closed or gone, which is asked only then. */
const waitsForSql = (what: 'refunds' | 'advertising'): string =>
  `(case when o.progress->>'waitingFor' = '${what}' then ${CLOSED_OR_GONE_SQL} else false end)`;

/** Only of a deletion that waits: `progress.waitingFor` goes when it goes on (`delete.ts`). */
export const DELETION_REFUNDS_RULE: AlertRule = defineAlertRule({
  code: 'deletion_refunds',
  severity: 'warning',
  subjectKind: 'tenant',
  everySeconds: 3600,
  params: { tenantId: 'uuid', refunds: 'count' },
  async evaluate(ctx) {
    // Also while a slice of it runs, so that the alert does not close and open again with each look.
    const since = new Date(ctx.now.getTime() - DELETION_REFUNDS_DAYS * DAY_MS);
    const rows = await authDb('admin').query<{ tenant_id: string; refunds: number }>(
      `select o.tenant_id::text as tenant_id, (o.progress->>'refunds')::int as refunds
         from platform.tenant_operations o
         join platform.tenants t on t.id = o.tenant_id
        where o.kind = 'delete' and o.state in ('queued', 'running')
          and ${waitsForSql('refunds')}
          and (o.progress->>'waitingSince')::timestamptz <= $1::timestamptz
          and ($2::uuid[] is null or o.tenant_id = any($2::uuid[]))
        order by o.tenant_id`,
      [since.toISOString(), restriction(ctx.tenantIds)],
    );
    return rows.map((r) => ({
      key: `deletion_refunds:${r.tenant_id}`,
      subjectId: r.tenant_id,
      params: { tenantId: r.tenant_id, refunds: r.refunds },
    }));
  },
});

/** Only of a deletion that waits for prepaid advertising money (`open-funds.ts`), as above. */
export const DELETION_ADVERTISING_RULE: AlertRule = defineAlertRule({
  code: 'deletion_advertising',
  severity: 'warning',
  subjectKind: 'tenant',
  everySeconds: 3600,
  params: { tenantId: 'uuid' },
  async evaluate(ctx) {
    const before = (days: number) => new Date(ctx.now.getTime() - days * DAY_MS).toISOString();
    const rows = await authDb('admin').query<{ tenant_id: string }>(
      `select o.tenant_id::text as tenant_id
         from platform.tenant_operations o
         join platform.tenants t on t.id = o.tenant_id
        where o.kind = 'delete' and o.state in ('queued', 'running')
          and ${waitsForSql('advertising')}
          and (o.progress->>'waitingSince')::timestamptz <=
              case when o.progress->>'advertising' = 'advertising_refund_open'
                   then $1::timestamptz else $2::timestamptz end
          and ($3::uuid[] is null or o.tenant_id = any($3::uuid[]))
        order by o.tenant_id`,
      [
        before(DELETION_ADVERTISING_REFUND_DAYS),
        before(DELETION_ADVERTISING_DAYS),
        restriction(ctx.tenantIds),
      ],
    );
    return rows.map((r) => ({
      key: `deletion_advertising:${r.tenant_id}`,
      subjectId: r.tenant_id,
      params: { tenantId: r.tenant_id },
    }));
  },
});

/** Only of a deletion that holds for the tenant's own names (phase `names` of `delete.ts`). */
export const DELETION_NAMES_RULE: AlertRule = defineAlertRule({
  code: 'deletion_names',
  severity: 'warning',
  subjectKind: 'tenant',
  everySeconds: 3600,
  params: { tenantId: 'uuid', names: 'count' },
  async evaluate(ctx) {
    const since = new Date(ctx.now.getTime() - DELETION_NAMES_HOURS * 3_600_000);
    const rows = await authDb('admin').query<{ tenant_id: string; names: number }>(
      `select o.tenant_id::text as tenant_id, jsonb_array_length(o.progress->'names') as names
         from platform.tenant_operations o
         join platform.tenants t on t.id = o.tenant_id
        where o.kind = 'delete' and o.state = 'running'
          and o.progress->>'waitingFor' = 'names'
          and (o.progress->>'waitingSince')::timestamptz <= $1::timestamptz
          and ($2::uuid[] is null or o.tenant_id = any($2::uuid[]))
        order by o.tenant_id`,
      [since.toISOString(), restriction(ctx.tenantIds)],
    );
    return rows.map((r) => ({
      key: `deletion_names:${r.tenant_id}`,
      subjectId: r.tenant_id,
      params: { tenantId: r.tenant_id, names: r.names },
    }));
  },
});

/** Only of a deletion whose data is gone, while Stripe does not end a subscription that is left (`endLeft` of `delete.ts`). */
export const DELETION_SUBSCRIPTION_RULE: AlertRule = defineAlertRule({
  code: 'deletion_subscription',
  severity: 'warning',
  subjectKind: 'tenant',
  everySeconds: 3600,
  params: { tenantId: 'uuid' },
  async evaluate(ctx) {
    const since = new Date(ctx.now.getTime() - DELETION_SUBSCRIPTION_HOURS * 3_600_000);
    const rows = await authDb('admin').query<{ tenant_id: string }>(
      `select o.tenant_id::text as tenant_id
         from platform.tenant_operations o
         join platform.tenants t on t.id = o.tenant_id
        where o.kind = 'delete' and o.state = 'running'
          and (o.progress->>'stripeSince')::timestamptz <= $1::timestamptz
          and ($2::uuid[] is null or o.tenant_id = any($2::uuid[]))
        order by o.tenant_id`,
      [since.toISOString(), restriction(ctx.tenantIds)],
    );
    return rows.map((r) => ({
      key: `deletion_subscription:${r.tenant_id}`,
      subjectId: r.tenant_id,
      params: { tenantId: r.tenant_id },
    }));
  },
});

/** `deletion_stuck`: how long what the hourly part or the tick owes may be late. */
export const DELETION_STUCK_MS = DAY_MS;

export const DELETION_STUCK_RULE: AlertRule = defineAlertRule({
  code: 'deletion_stuck',
  severity: 'warning',
  subjectKind: 'tenant',
  everySeconds: 3600,
  params: { tenantId: 'uuid', day: 'day' },
  async evaluate(ctx) {
    // Platform rows alone, for the tenant's own database may be what gives no answer. Either no deletion
    // was made though the hourly part would make one (`dueSql`, `blockedSql`, asked for a day ago), or one
    // whose notice went out waits a day past its time, but not for refunds or advertising money (`deletion_refunds`, `deletion_advertising`), or stands
    // at its line for a day with nothing removed (Stripe does not say whether an old debt was paid, `askAgain`). What changed within the last day has its day first: the
    // switch, the retention, a deletion that ended.
    const late = `make_interval(secs => ${DELETION_STUCK_MS / 1000})`;
    const lead = `make_interval(secs => ${NOTICE_LEAD_MS / 1000})`;
    const rows = await authDb('admin').query<{ tenant_id: string; day: string }>(
      `select t.id::text as tenant_id,
              to_char(${DELETE_AT_SQL} at time zone 'UTC', 'YYYY-MM-DD') as day
         from platform.tenants t
         left join platform.tenant_retention r on r.tenant_id = t.id
        where ($3::uuid[] is null or t.id = any($3::uuid[]))
          and ${dueSql('$1')} and ${canBeToldSql('t.id')}
          and ((not ${blockedSql('$2')}
                and coalesce(r.updated_at < $1::timestamptz, true)
                and not exists (select 1 from platform.tenant_operations o
                                 where o.tenant_id = t.id and o.kind = 'delete'
                                   and coalesce(o.finished_at, o.created_at) >= $1::timestamptz - ${late})
                and not exists (select 1 from platform.staff_audit sa
                                 where sa.action = 'overrides.setFeature'
                                   and lower(sa.detail->'input'->>'tenantId') = t.id::text
                                   and sa.detail->'input'->>'key' = '${AUTO_DELETE_FEATURE}'
                                   and sa.at >= $1::timestamptz))
               or exists (select 1 from platform.tenant_operations o
                           where o.tenant_id = t.id and o.kind = 'delete' and o.state = 'queued'
                             and o.requested_by is null and o.reason = '${AUTOMATIC_REASON}'
                             and not ${switchedOffSql('o')}
                             and not coalesce(o.progress ? 'waitingFor', false)
                             and greatest(${DELETE_AT_SQL}, o.notice_sent_at + ${lead}) <= $1::timestamptz
                             and o.notice_sent_at is not null)
               or exists (select 1 from platform.tenant_operations o
                           where o.tenant_id = t.id and o.kind = 'delete' and o.state = 'running'
                             and o.requested_by is null and o.reason = '${AUTOMATIC_REASON}'
                             and o.cursor->>'filesRemoved' is null
                             and (o.cursor->>'removalStartedAt')::timestamptz <= $1::timestamptz))
        order by t.id`,
      [
        new Date(ctx.now.getTime() - DELETION_STUCK_MS).toISOString(),
        ctx.now.toISOString(),
        restriction(ctx.tenantIds),
      ],
    );
    return rows.map((r) => ({
      key: `deletion_stuck:${r.tenant_id}`,
      subjectId: r.tenant_id,
      params: { tenantId: r.tenant_id, day: r.day },
    }));
  },
});

export const DELETION_UNDONE_RULE: AlertRule = defineAlertRule({
  code: 'deletion_undone',
  severity: 'critical',
  subjectKind: 'tenant',
  everySeconds: 3600,
  params: { tenantId: 'uuid' },
  async evaluate(ctx) {
    // Without a store there is no list; nor is any tenant deleted (`no_store`).
    const store = opsStore();
    if (!store) return [];
    const { returned } = await returnedTenants(
      store,
      authDb('admin'),
      restriction(ctx.tenantIds) ?? undefined,
    );
    return returned.map(({ tenantId }) => ({
      key: `deletion_undone:${tenantId}`,
      subjectId: tenantId,
      params: { tenantId },
    }));
  },
});

/** `restore_source_refused`: a run that ended counts this many days. */
export const RESTORE_REFUSED_DAYS = 7;

export const RESTORE_SOURCE_REFUSED_RULE: AlertRule = defineAlertRule({
  code: 'restore_source_refused',
  severity: 'critical',
  subjectKind: 'tenant',
  everySeconds: 300,
  params: { tenantId: 'uuid', runId: 'uuid' },
  async evaluate(ctx) {
    const since = new Date(ctx.now.getTime() - RESTORE_REFUSED_DAYS * DAY_MS);
    const rows = await authDb('admin').query<{ id: string; tenant_id: string }>(
      `select r.id::text as id, r.tenant_id::text as tenant_id
         from platform.tenant_restore_runs r
        where (r.error_code = 'source_refused' or r.report ->> 'sourceRefused' = 'true')
          and (r.finished_at is null or r.finished_at >= $1::timestamptz)
          and ($2::uuid[] is null or r.tenant_id = any($2::uuid[]))
        order by r.id`,
      [since.toISOString(), restriction(ctx.tenantIds)],
    );
    return rows.map((row) => ({
      key: `restore_source_refused:${row.id}`,
      subjectId: row.tenant_id,
      params: { tenantId: row.tenant_id, runId: row.id },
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
  DELETION_UNTOLD_RULE,
  DELETION_WITHHELD_RULE,
  DELETION_REFUNDS_RULE,
  DELETION_ADVERTISING_RULE,
  DELETION_NAMES_RULE,
  DELETION_SUBSCRIPTION_RULE,
  DELETION_STUCK_RULE,
  DELETION_UNDONE_RULE,
  RESTORE_SOURCE_REFUSED_RULE,
  BILLING_CLOSED_CHARGED_RULE,
  BILLING_END_LEFT_RULE,
]);
