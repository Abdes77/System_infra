// `lifecycle.*` of the staff API (track T11F, docs/design/part-11.md 2.12, 2.17 and 4.6): the
// operations on tenants, their retention, certificates and retained files, and the archive runs.
// Answers hold ids, counts, codes and dates, never a record value; the two links open files that do.
//   operations    (`tenants.read`) the deletions and exports, newest first (`created_at`, `id`).
//   cancel        (`tenants.write`) ends a `queued` operation, or an export while `running`, as
//                 `cancelled` with the code `staff`, in one transaction with its staff audit row
//                 (which keeps the reason); else `CONFLICT` `not_cancellable`.
//   certificate   (`tenants.read`) the deletion certificate of a tenant, `NOT_FOUND` without one.
//   archives      (`audit.read`) a tenant's retained files not removed, newest period first.
//   archiveLink   (`tenants.write`) a link valid 15 minutes to one of them; `NOT_FOUND` once it was
//                 removed. Audited like `exportLink`, in the tenant's log as `audit_read`.
//   archiveRuns   (`tenants.read`) the archived months of the tenant databases, newest first.
//   exportLink    (`tenants.write`) the download of a `done` export: a link of the ops store valid
//                 15 minutes (`signGet`), the file's size and name. `CONFLICT` `not_ready` while the
//                 export is queued or running, `CONFLICT` `export_failed` (its code in `fields`)
//                 once it failed or was cancelled, `NOT_FOUND` `export_expired` once its file was
//                 removed (`exportExpiry`, 7 days), is missing or follows another rule
//                 (`EXPORT_RULE`); `NOT_FOUND` for an id that is no export. Audited: the link opens
//                 record data, so the tenant's own log gets its `staff_access.export` row first,
//                 by a staff task (`logLink`), each time a link is made.
//   retention     (`tenants.read`) the days that count for the tenant (`keep_days` of
//                 `platform_api.workspace_end`: 90, 30 for a trial that never paid, or more when more
//                 was chosen) and its `audit_keep_years` (7 without a row), the day on which one that is
//                 closed, or shut because its subscription ended, may be deleted, and its open deletion.
//   setRetention  (`tenants.write`) staff lengthen them on the tenant's request: `closedKeepDays`
//                 at least 30 and never less than counts for the tenant without a choice (`too_small`,
//                 and nothing is written), `auditKeepYears` at least 7, a reason of 1 to 500 characters.
//                 What the call leaves out stays as it is stored. In one
//                 transaction with its staff audit row: the row is upserted with `updated_by`; a
//                 `queued` automatic deletion whose new day is more than 7 days away is cancelled
//                 with `extended` (no hold: the hourly part makes a new one, with a new notice, 7
//                 days before the new day), else its `not_before` moves to the new day but never
//                 sooner than 7 days after its notice; a changed `auditKeepYears` moves `expires_at`
//                 of the tenant's retained files not yet removed to the end of their month plus the
//                 new number of years.
import type {
  ArchiveRun,
  DeletionCertificate,
  OperationEntry,
  RetainedArchive,
  Retention,
} from '@erp/api-contract-admin';
import { authDb, type SqlRunner } from '@erp/db';
import { DELETE_AT_SQL, EXTENDED, GONE_SQL } from '../lifecycle/auto.ts';
import { AUTOMATIC_REASON, DEFAULT_AUDIT_KEEP_YEARS, NOTICE_LEAD_MS } from '../lifecycle/delete.ts';
import { exportKeyOf } from '../lifecycle/export.ts';
import { EXPORT_RULE } from '../lifecycle/export-columns.ts';
import {
  cancelOperation,
  getOperation,
  LifecycleError,
  OPERATION_COLUMNS,
  type OperationRow,
  operationOf,
} from '../lifecycle/operations.ts';
import { isRetainedKeyOf, opsStore } from '../lifecycle/ops-store.ts';
import { runStaffTask } from '../staff-tasks/request.ts';
import { lockTenant } from '../tenant-lock.ts';
import type { AdminContext } from './base.ts';
import { impl } from './base.ts';
import { decodeCursor, encodeCursor } from './tenant-restore.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The bounds staff may set (design 2.17: at least 30 days and 7 years). Most tenants are kept longer than
 * 30 days whatever staff say: `setRetention` asks the database how long.
 */
export const MIN_CLOSED_KEEP_DAYS = 30;
export const MAX_CLOSED_KEEP_DAYS = 36_500;
export const MIN_AUDIT_KEEP_YEARS = 7;
export const MAX_AUDIT_KEEP_YEARS = 100;
export const MAX_REASON_LENGTH = 500;

const DEFAULT_PAGE = 50;
/** The key of an archive run in a cursor: `<database id>/<part>`. */
const RUN_KEY = /^[^/\p{Cc}]+\/[^/\p{Cc}]+$/u;
/** `cancelOperation`'s code of a cancel by staff. */
const STAFF_CANCEL = 'staff';

/** A time column as ISO text in UTC, as answers carry it; null stays null. */
const isoSql = (column: string): string =>
  `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
/** The same with the microseconds a cursor needs. */
const keySql = (column: string): string =>
  `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

type Issue = { path: string; code: string };

/** The tenant's retention as staff read it; null for an unknown tenant. */
async function readRetention(conn: SqlRunner, tenantId: string): Promise<Retention | null> {
  const [row] = await conn.query<{
    keep_days: number;
    audit_keep_years: number;
    delete_at: string | null;
  }>(
    `select e.keep_days, coalesce(r.audit_keep_years, $2)::int as audit_keep_years,
            ${isoSql('e.delete_at')} as delete_at
       from platform.tenants t
      cross join lateral platform_api.workspace_end(t.id) e
       left join platform.tenant_retention r on r.tenant_id = t.id
      where t.id = $1::uuid`,
    [tenantId, DEFAULT_AUDIT_KEEP_YEARS],
  );
  if (!row) return null;
  const [open] = await conn.query<OperationRow>(
    `select ${OPERATION_COLUMNS} from platform.tenant_operations
      where tenant_id = $1::uuid and kind = 'delete' and state in ('queued', 'running')
      order by created_at desc limit 1`,
    [tenantId],
  );
  return {
    closedKeepDays: row.keep_days,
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

function reasonIssues(text: string): Issue[] {
  const reason = text.trim();
  if (reason === '') return [{ path: 'reason', code: 'required' }];
  return reason.length > MAX_REASON_LENGTH ? [{ path: 'reason', code: 'too_long' }] : [];
}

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
  return [...issues, ...reasonIssues(input.reason)];
}

export const lifecycleSetRetention = impl.lifecycle.setRetention.handler(
  async ({ input, context, errors }) => {
    const issues = issuesOf(input);
    if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });
    const tenantId = input.tenantId.toLowerCase();
    const reason = input.reason.trim();
    const found = await authDb('admin').transaction(async (tx) => {
      // The tenant's row is locked first, so two changes of its retention apply one after the other.
      if (!(await lockTenant(tx, tenantId))) return false;
      const readKept = () =>
        tx.query<{ keep_days: number; audit_keep_years: number | null }>(
          `select e.keep_days, r.audit_keep_years
             from platform_api.workspace_end($1::uuid) e
             left join platform.tenant_retention r on r.tenant_id = $1::uuid`,
          [tenantId],
        );
      const [before] = await readKept();
      const previous = {
        closedKeepDays: before?.keep_days,
        auditKeepYears: before?.audit_keep_years ?? DEFAULT_AUDIT_KEEP_YEARS,
      };
      const auditKeepYears = input.auditKeepYears ?? previous.auditKeepYears;
      // Only what the call names is written: the stored days are what somebody chose, not what counts.
      const set = [
        ...(input.closedKeepDays === undefined
          ? []
          : [['closed_keep_days', input.closedKeepDays] as const]),
        ['audit_keep_years', auditKeepYears] as const,
      ];
      await tx.query(
        `insert into platform.tenant_retention
           (tenant_id, reason, updated_by, updated_at, ${set.map(([column]) => column).join(', ')})
         values ($1::uuid, $2, $3::uuid, now(), ${set.map((_, i) => `$${i + 4}`).join(', ')})
         on conflict (tenant_id) do update
           set ${set.map(([column]) => `${column} = excluded.${column}`).join(', ')},
               reason = excluded.reason, updated_by = excluded.updated_by, updated_at = now()`,
        [tenantId, reason, context.staff.staffId, ...set.map(([, value]) => value)],
      );
      // The database keeps the tenant for the longer of what was chosen and what everybody has. More than
      // was asked for: less was asked for than everybody has. The throw takes the row back.
      const [after] = await readKept();
      if (
        input.closedKeepDays !== undefined &&
        !((after?.keep_days ?? Number.NaN) <= input.closedKeepDays)
      ) {
        throw errors.VALIDATION({
          data: { issues: [{ path: 'closedKeepDays', code: 'too_small' }] },
        });
      }

      // The waiting automatic deletion: cancelled when its new day is more than 7 days away,
      // else moved to it (never sooner than 7 days after its notice).
      const lead = `make_interval(secs => ${NOTICE_LEAD_MS / 1000})`;
      const waiting = `o.tenant_id = t.id and o.kind = 'delete' and o.state = 'queued'
        and o.requested_by is null and o.reason = $2 and t.id = $1::uuid
        and ${GONE_SQL}`;
      const [extended] = await tx.query<{ id: string }>(
        `update platform.tenant_operations o
            set state = 'cancelled', error_code = $3, finished_at = now()
           from platform.tenants t
          where ${waiting} and ${DELETE_AT_SQL} > now() + ${lead}
          returning o.id::text as id`,
        [tenantId, AUTOMATIC_REASON, EXTENDED],
      );
      const [moved] = await tx.query<{ id: string }>(
        `update platform.tenant_operations o
            set not_before = greatest(${DELETE_AT_SQL}, o.notice_sent_at + ${lead})
           from platform.tenants t
          where ${waiting}
          returning o.id::text as id`,
        [tenantId, AUTOMATIC_REASON],
      );

      // The retained files keep the new number of years, from the end of their month or from the day
      // their own years count from (posted documents).
      let retainedMoved = 0;
      if (auditKeepYears !== previous.auditKeepYears) {
        const rows = await tx.query(
          `update platform.retained_archives
              set expires_at = coalesce(counted_from, period_to) + make_interval(years => $2)
            where tenant_id = $1::uuid and removed_at is null
          returning id`,
          [tenantId, auditKeepYears],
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

/**
 * Has the staff task `kind` (T12H, `../staff-tasks/kinds/lifecycle.ts`) write the tenant's own log row
 * `staff_access.*` before a link to a file of its data is made; it throws when the row was not written,
 * so no link leaves without one. False for a deleted tenant, whose log went with it
 * (`platform.staff_audit` keeps the record): no task is made. The live platform row decides, also for a
 * repeated call.
 */
async function logLink(
  context: AdminContext,
  kind: 'lifecycle.exportLink' | 'lifecycle.archiveLink',
  tenantId: string,
  input: Record<string, string>,
): Promise<boolean> {
  const [tenant] = await authDb('admin').query(
    'select 1 as found from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  if (!tenant) return false;
  await runStaffTask<{ ok: true }>(context, kind, tenantId, input);
  return true;
}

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
    // Only the operation's own file is linked: a noted key of anything else opens nothing. A file of
    // another rule may hold what an archive holds no more (secrets' hashes): it is to be made again.
    if (
      result.rule !== EXPORT_RULE ||
      result.removedAt !== undefined ||
      key !== exportKeyOf(operation) ||
      typeof fileName !== 'string'
    ) {
      throw expired();
    }
    const store = opsStore();
    if (!store) throw errors.CONFLICT({ data: { reason: 'no_store' } });
    const stat = await store.stat(key);
    if (!stat) throw expired();
    // The exports of a tenant are removed with it.
    const { id: operationId, tenantId } = operation;
    if (!(await logLink(context, 'lifecycle.exportLink', tenantId, { operationId }))) {
      throw expired();
    }
    const link = await store.signGet(key, fileName);
    await context.audit.record(undefined, {
      target: `tenant:${operation.tenantId}`,
      detail: { operationId: operation.id },
    });
    return { url: link.url, expiresAt: link.expiresAt, bytes: stat.size, fileName };
  },
);

export const lifecycleOperations = impl.lifecycle.operations.handler(async ({ input, errors }) => {
  const issues: Issue[] = [];
  if (input.tenantId !== undefined && !UUID.test(input.tenantId)) {
    issues.push({ path: 'tenantId', code: 'invalid_id' });
  }
  const cursor = input.cursor === undefined ? null : decodeCursor(input.cursor);
  if (input.cursor !== undefined && !cursor) {
    issues.push({ path: 'cursor', code: 'invalid_cursor' });
  }
  if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });
  const limit = input.limit ?? DEFAULT_PAGE;
  const rows = await authDb('admin').query<OperationRow & { created_key: string }>(
    `select ${OPERATION_COLUMNS}, ${keySql('o.created_at')} as created_key
       from platform.tenant_operations o
      where ($1::uuid is null or o.tenant_id = $1::uuid)
        and ($2::text is null or o.kind = $2::text)
        and ($3::text is null or o.state = $3::text)
        and ($4::timestamptz is null or (o.created_at, o.id) < ($4::timestamptz, $5::uuid))
      order by o.created_at desc, o.id desc
      limit $6`,
    [
      input.tenantId ?? null,
      input.kind ?? null,
      input.state ?? null,
      cursor?.createdAt ?? null,
      cursor?.id ?? null,
      limit + 1,
    ],
  );
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(operationOf),
    nextCursor: rows.length > limit && last ? encodeCursor(last.created_key, last.id) : null,
  };
});

export const lifecycleCancel = impl.lifecycle.cancel.handler(async ({ input, context, errors }) => {
  const issues = reasonIssues(input.reason);
  if (!UUID.test(input.operationId)) issues.unshift({ path: 'operationId', code: 'invalid_id' });
  if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });
  try {
    return await authDb('admin').transaction(async (tx) => {
      const operation = await cancelOperation(input.operationId, STAFF_CANCEL, { db: tx });
      await context.audit.record(tx, {
        target: `tenant:${operation.tenantId}`,
        // The whole reason: the input's summary cuts a long text.
        detail: {
          operationId: operation.id,
          kind: operation.kind,
          reason: input.reason.trim(),
        },
      });
      return operation;
    });
  } catch (error) {
    if (error instanceof LifecycleError) {
      if (error.code === 'not_found') throw errors.NOT_FOUND();
      if (error.code === 'not_cancellable') {
        throw errors.CONFLICT({ data: { reason: 'not_cancellable' } });
      }
    }
    throw error;
  }
});

type CertificateRow = {
  tenant_id: string;
  operation_id: string;
  name: string;
  subdomain: string;
  closed_at: string | null;
  deleted_at: string;
  rows: DeletionCertificate['rows'];
  files_removed: string;
  retained: DeletionCertificate['retained'];
  stripe: DeletionCertificate['stripe'];
};

export const lifecycleCertificate = impl.lifecycle.certificate.handler(
  async ({ input, errors }) => {
    if (!UUID.test(input.tenantId)) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'tenantId', code: 'invalid_id' }] } });
    }
    const [row] = await authDb('admin').query<CertificateRow>(
      `select tenant_id::text as tenant_id, operation_id::text as operation_id, name, subdomain,
              ${isoSql('closed_at')} as closed_at, ${isoSql('deleted_at')} as deleted_at,
              rows, files_removed::text as files_removed, retained, stripe
         from platform.deletion_certificates where tenant_id = $1::uuid`,
      [input.tenantId],
    );
    if (!row) throw errors.NOT_FOUND();
    return {
      tenantId: row.tenant_id,
      operationId: row.operation_id,
      name: row.name,
      subdomain: row.subdomain,
      closedAt: row.closed_at,
      deletedAt: row.deleted_at,
      rows: row.rows,
      filesRemoved: Number(row.files_removed),
      retained: row.retained,
      stripe: row.stripe,
    };
  },
);

type ArchiveRow = {
  id: string;
  kind: string;
  source: RetainedArchive['source'];
  period_from: string;
  period_to: string;
  rows: string;
  bytes: string;
  expires_at: string;
  period_key: string;
};

export const lifecycleArchives = impl.lifecycle.archives.handler(async ({ input, errors }) => {
  const issues: Issue[] = [];
  if (!UUID.test(input.tenantId)) issues.push({ path: 'tenantId', code: 'invalid_id' });
  const cursor = input.cursor === undefined ? null : decodeCursor(input.cursor);
  if (input.cursor !== undefined && !cursor) {
    issues.push({ path: 'cursor', code: 'invalid_cursor' });
  }
  if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });
  const limit = input.limit ?? DEFAULT_PAGE;
  // Always the tenant of the input: a cursor is only a position, never a scope.
  const rows = await authDb('admin').query<ArchiveRow>(
    `select a.id::text as id, a.kind, a.source, ${isoSql('a.period_from')} as period_from,
            ${isoSql('a.period_to')} as period_to, a.rows::text as rows, a.bytes::text as bytes,
            ${isoSql('a.expires_at')} as expires_at, ${keySql('a.period_from')} as period_key
       from platform.retained_archives a
      where a.tenant_id = $1::uuid and a.removed_at is null
        and ($2::timestamptz is null or (a.period_from, a.id) < ($2::timestamptz, $3::uuid))
      order by a.period_from desc, a.id desc
      limit $4`,
    [input.tenantId, cursor?.createdAt ?? null, cursor?.id ?? null, limit + 1],
  );
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => ({
      id: row.id,
      kind: row.kind,
      source: row.source,
      periodFrom: row.period_from,
      periodTo: row.period_to,
      rows: Number(row.rows),
      bytes: Number(row.bytes),
      expiresAt: row.expires_at,
    })),
    nextCursor: rows.length > limit && last ? encodeCursor(last.period_key, last.id) : null,
  };
});

export const lifecycleArchiveLink = impl.lifecycle.archiveLink.handler(
  async ({ input, context, errors }) => {
    if (!UUID.test(input.archiveId)) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'archiveId', code: 'invalid_id' }] } });
    }
    const [row] = await authDb('admin').query<{
      id: string;
      tenant_id: string;
      kind: string;
      object_key: string;
    }>(
      `select id::text as id, tenant_id::text as tenant_id, kind, object_key
         from platform.retained_archives where id = $1::uuid and removed_at is null`,
      [input.archiveId],
    );
    // Only a retained file of the row's own tenant is linked.
    if (!row || !isRetainedKeyOf(row.object_key, row.tenant_id)) throw errors.NOT_FOUND();
    const store = opsStore();
    if (!store) throw errors.CONFLICT({ data: { reason: 'no_store' } });
    if (!(await store.stat(row.object_key))) throw errors.NOT_FOUND();
    // `audit-2025-03.jsonl.gz`: the kind and the last part of the key.
    const fileName = `${row.kind}-${row.object_key.split('/').at(-1)}`;
    // The retained files of a deleted tenant outlive it and its log: they are linked all the same.
    await logLink(context, 'lifecycle.archiveLink', row.tenant_id, { archiveId: row.id });
    const link = await store.signGet(row.object_key, fileName);
    await context.audit.record(undefined, {
      target: `tenant:${row.tenant_id}`,
      detail: { archiveId: row.id },
    });
    return { url: link.url, expiresAt: link.expiresAt };
  },
);

type RunRow = {
  database_id: string;
  part: string;
  period_from: string;
  period_to: string;
  state: ArchiveRun['state'];
  error_code: string | null;
  finished_at: string | null;
  period_key: string;
};

export const lifecycleArchiveRuns = impl.lifecycle.archiveRuns.handler(
  async ({ input, errors }) => {
    const cursor = input.cursor === undefined ? null : decodeCursor(input.cursor, RUN_KEY);
    if (input.cursor !== undefined && !cursor) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'cursor', code: 'invalid_cursor' }] } });
    }
    const [databaseId, part] = cursor?.id.split('/') ?? [];
    const limit = input.limit ?? DEFAULT_PAGE;
    const rows = await authDb('admin').query<RunRow>(
      `select r.database_id, r.part, ${isoSql('r.period_from')} as period_from,
              ${isoSql('r.period_to')} as period_to, r.state, r.error_code,
              ${isoSql('r.finished_at')} as finished_at, ${keySql('r.period_from')} as period_key
         from platform.archive_runs r
        where $1::timestamptz is null
           or (r.period_from, r.database_id, r.part) < ($1::timestamptz, $2::text, $3::text)
        order by r.period_from desc, r.database_id desc, r.part desc
        limit $4`,
      [cursor?.createdAt ?? null, databaseId ?? null, part ?? null, limit + 1],
    );
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page.map((row) => ({
        databaseId: row.database_id,
        part: row.part,
        periodFrom: row.period_from,
        periodTo: row.period_to,
        state: row.state,
        errorCode: row.error_code,
        finishedAt: row.finished_at,
      })),
      nextCursor:
        rows.length > limit && last
          ? encodeCursor(last.period_key, `${last.database_id}/${last.part}`)
          : null,
    };
  },
);
