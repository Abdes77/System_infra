// `lifecycle.*` of the staff API (track T11F, docs/design/part-11.md 2.12, 2.17 and 4.6). T11FS06
// adds the retention settings, T11FS07 the export link; T11FS10 completes the group.
//   exportLink    (`tenants.write`) the download of a `done` export: a link of the ops store valid
//                 15 minutes (`signGet`), the file's size and name. `CONFLICT` `not_ready` while the
//                 export is queued or running, `CONFLICT` `export_failed` (its code in `fields`)
//                 once it failed or was cancelled, `NOT_FOUND` `export_expired` once its file was
//                 removed (`exportExpiry`, 7 days) or is missing; `NOT_FOUND` for an id that is no
//                 export. Audited: the link opens record data.
//   retention     (`tenants.read`) the tenant's `closed_keep_days` and `audit_keep_years` (30 and
//                 7 without a row), when a closed tenant is deleted, and its open deletion.
//   setRetention  (`tenants.write`) staff lengthen them on the tenant's request: `closedKeepDays`
//                 at least 30, `auditKeepYears` at least 7, a reason of 1 to 500 characters. In one
//                 transaction with its staff audit row: the row is upserted with `updated_by`; a
//                 `queued` automatic deletion whose new day is more than 7 days away is cancelled
//                 with `extended` (no hold: the hourly part makes a new one, with a new notice, 7
//                 days before the new day), else its `not_before` moves to the new day but never
//                 sooner than 7 days after its notice; a changed `auditKeepYears` moves `expires_at`
//                 of the tenant's retained files not yet removed to the end of their month plus the
//                 new number of years.
import type { OperationEntry, Retention } from '@erp/api-contract-admin';
import { authDb, type SqlRunner } from '@erp/db';
import { DEFAULT_CLOSED_KEEP_DAYS, DELETE_AT_SQL, EXTENDED } from '../lifecycle/auto.ts';
import { AUTOMATIC_REASON, DEFAULT_AUDIT_KEEP_YEARS, NOTICE_LEAD_MS } from '../lifecycle/delete.ts';
import {
  getOperation,
  OPERATION_COLUMNS,
  type OperationRow,
  operationOf,
} from '../lifecycle/operations.ts';
import { isOpsKey, opsStore } from '../lifecycle/ops-store.ts';
import { impl } from './base.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The bounds staff may set (design 2.17: at least 30 days and 7 years). */
export const MIN_CLOSED_KEEP_DAYS = 30;
export const MAX_CLOSED_KEEP_DAYS = 36_500;
export const MIN_AUDIT_KEEP_YEARS = 7;
export const MAX_AUDIT_KEEP_YEARS = 100;
export const MAX_REASON_LENGTH = 500;

type Issue = { path: string; code: string };

/** The tenant's retention as staff read it; null for an unknown tenant. */
async function readRetention(conn: SqlRunner, tenantId: string): Promise<Retention | null> {
  const [row] = await conn.query<{
    closed_keep_days: number;
    audit_keep_years: number;
    delete_at: string | null;
  }>(
    `select coalesce(r.closed_keep_days, $2)::int as closed_keep_days,
            coalesce(r.audit_keep_years, $3)::int as audit_keep_years,
            case when t.status = 'closed' and t.closed_at is not null then
              to_char(${DELETE_AT_SQL} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
            end as delete_at
       from platform.tenants t
       left join platform.tenant_retention r on r.tenant_id = t.id
      where t.id = $1::uuid`,
    [tenantId, DEFAULT_CLOSED_KEEP_DAYS, DEFAULT_AUDIT_KEEP_YEARS],
  );
  if (!row) return null;
  const [open] = await conn.query<OperationRow>(
    `select ${OPERATION_COLUMNS} from platform.tenant_operations
      where tenant_id = $1::uuid and kind = 'delete' and state in ('queued', 'running')
      order by created_at desc limit 1`,
    [tenantId],
  );
  return {
    closedKeepDays: row.closed_keep_days,
    auditKeepYears: row.audit_keep_years,
    deleteAt: row.delete_at,
    pending: open ? (operationOf(open) as OperationEntry) : null,
  };
}

export const lifecycleRetention = impl.lifecycle.retention.handler(async ({ input, errors }) => {
  if (!UUID.test(input.tenantId)) {
    throw errors.VALIDATION({ data: { issues: [{ path: 'tenantId', code: 'invalid_id' }] } });
  }
  const retention = await readRetention(authDb('admin'), input.tenantId.toLowerCase());
  if (!retention) throw errors.NOT_FOUND();
  return retention;
});

/** The issues of a `setRetention` input; empty when it is valid. */
function issuesOf(input: {
  tenantId: string;
  closedKeepDays?: number | undefined;
  auditKeepYears?: number | undefined;
  reason: string;
}): Issue[] {
  const issues: Issue[] = [];
  if (!UUID.test(input.tenantId)) issues.push({ path: 'tenantId', code: 'invalid_id' });
  const bounded = (path: string, value: number | undefined, min: number, max: number) => {
    if (value === undefined) return;
    if (value < min) issues.push({ path, code: 'too_small' });
    else if (value > max) issues.push({ path, code: 'too_large' });
  };
  bounded('closedKeepDays', input.closedKeepDays, MIN_CLOSED_KEEP_DAYS, MAX_CLOSED_KEEP_DAYS);
  bounded('auditKeepYears', input.auditKeepYears, MIN_AUDIT_KEEP_YEARS, MAX_AUDIT_KEEP_YEARS);
  const reason = input.reason.trim();
  if (reason === '') issues.push({ path: 'reason', code: 'required' });
  else if (reason.length > MAX_REASON_LENGTH) issues.push({ path: 'reason', code: 'too_long' });
  return issues;
}

export const lifecycleSetRetention = impl.lifecycle.setRetention.handler(
  async ({ input, context, errors }) => {
    const issues = issuesOf(input);
    if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });
    const tenantId = input.tenantId.toLowerCase();
    const reason = input.reason.trim();
    const found = await authDb('admin').transaction(async (tx) => {
      // The tenant's row is locked first, so two changes of its retention apply one after the other.
      const [tenant] = await tx.query<{ id: string }>(
        'select id::text as id from platform.tenants where id = $1::uuid for update',
        [tenantId],
      );
      if (!tenant) return false;
      const [before] = await tx.query<{ closed_keep_days: number; audit_keep_years: number }>(
        `select closed_keep_days, audit_keep_years from platform.tenant_retention
          where tenant_id = $1::uuid`,
        [tenantId],
      );
      const previous = {
        closedKeepDays: before?.closed_keep_days ?? DEFAULT_CLOSED_KEEP_DAYS,
        auditKeepYears: before?.audit_keep_years ?? DEFAULT_AUDIT_KEEP_YEARS,
      };
      const next = {
        closedKeepDays: input.closedKeepDays ?? previous.closedKeepDays,
        auditKeepYears: input.auditKeepYears ?? previous.auditKeepYears,
      };
      await tx.query(
        `insert into platform.tenant_retention
           (tenant_id, closed_keep_days, audit_keep_years, reason, updated_by, updated_at)
         values ($1::uuid, $2, $3, $4, $5::uuid, now())
         on conflict (tenant_id) do update
           set closed_keep_days = excluded.closed_keep_days,
               audit_keep_years = excluded.audit_keep_years,
               reason = excluded.reason, updated_by = excluded.updated_by, updated_at = now()`,
        [tenantId, next.closedKeepDays, next.auditKeepYears, reason, context.staff.staffId],
      );

      // The waiting automatic deletion: cancelled when its new day is more than 7 days away,
      // else moved to it (never sooner than 7 days after its notice).
      const lead = `make_interval(secs => ${NOTICE_LEAD_MS / 1000})`;
      const waiting = `o.tenant_id = t.id and o.kind = 'delete' and o.state = 'queued'
        and o.requested_by is null and o.reason = $2 and t.id = $1::uuid
        and t.status = 'closed' and t.closed_at is not null`;
      const [extended] = await tx.query<{ id: string }>(
        `update platform.tenant_operations o
            set state = 'cancelled', error_code = $3, finished_at = now()
           from platform.tenants t
           left join platform.tenant_retention r on r.tenant_id = t.id
          where ${waiting} and ${DELETE_AT_SQL} > now() + ${lead}
          returning o.id::text as id`,
        [tenantId, AUTOMATIC_REASON, EXTENDED],
      );
      const [moved] = await tx.query<{ id: string }>(
        `update platform.tenant_operations o
            set not_before = greatest(${DELETE_AT_SQL}, o.notice_sent_at + ${lead})
           from platform.tenants t
           left join platform.tenant_retention r on r.tenant_id = t.id
          where ${waiting}
          returning o.id::text as id`,
        [tenantId, AUTOMATIC_REASON],
      );

      // The retained files keep the new number of years from the end of their month.
      let retainedMoved = 0;
      if (next.auditKeepYears !== previous.auditKeepYears) {
        const rows = await tx.query(
          `update platform.retained_archives
              set expires_at = period_to + make_interval(years => $2)
            where tenant_id = $1::uuid and removed_at is null
          returning id`,
          [tenantId, next.auditKeepYears],
        );
        retainedMoved = rows.length;
      }
      await context.audit.record(tx, {
        target: `tenant:${tenantId}`,
        detail: {
          previous,
          ...(extended ? { extendedOperationId: extended.id } : {}),
          ...(moved ? { movedOperationId: moved.id } : {}),
          retainedMoved,
        },
      });
      return true;
    });
    if (!found) throw errors.NOT_FOUND();
    const retention = await readRetention(authDb('admin'), tenantId);
    if (!retention) throw errors.NOT_FOUND();
    return retention;
  },
);

export const lifecycleExportLink = impl.lifecycle.exportLink.handler(
  async ({ input, context, errors }) => {
    if (!UUID.test(input.operationId)) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'operationId', code: 'invalid_id' }] } });
    }
    const operation = await getOperation(input.operationId.toLowerCase());
    if (operation?.kind !== 'export') throw errors.NOT_FOUND();
    if (!operation) throw errors.NOT_FOUND();
    if (operation.state === 'queued' || operation.state === 'running') {
      throw errors.CONFLICT({ data: { reason: 'not_ready' } });
    }
    if (operation.state !== 'done') {
      throw errors.CONFLICT({
        data: { reason: 'export_failed', fields: [operation.errorCode ?? operation.state] },
      });
    }
    const result = operation.result ?? {};
    const key = result.key;
    const fileName = result.fileName;
    const expired = () => errors.NOT_FOUND({ message: 'export_expired' });
    if (result.removedAt !== undefined || !isOpsKey(key) || typeof fileName !== 'string') {
      throw expired();
    }
    const store = opsStore();
    if (!store) throw errors.CONFLICT({ data: { reason: 'no_store' } });
    const stat = await store.stat(key);
    if (!stat) throw expired();
    const link = await store.signGet(key, fileName);
    await context.audit.record(undefined, {
      target: `tenant:${operation.tenantId}`,
      detail: { operationId: operation.id },
    });
    return { url: link.url, expiresAt: link.expiresAt, bytes: stat.size, fileName };
  },
);
