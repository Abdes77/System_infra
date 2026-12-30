// Rows of `tenant.portal_links` for the suites of what ends a link (T20DS03b) and of what opens one
// (T20DS04b): written and read as the table's owner, inside the tenant's setting. A link made here
// opens only when the test gives it a token it knows and the ids of its own configuration.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { newPortalToken, portalTokenHash } from '../../src/portal/session.ts';

/** Runs `sql` on a tenant's rows; `$1` is the tenant's id, `params` follow. */
export async function onTenant<T>(tenantId: string, sql: string, params: unknown[]): Promise<T[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = (await c.query(sql, [tenantId, ...params])) as T[];
    await c.query('commit');
    return rows;
  });
}

export interface LinkRow {
  id: string;
  typeId: string;
  recordId: string;
  roleId: string;
  pageId: string;
  paramName: string;
  note: string | null;
  /** SQL of the end and of the revocation. */
  expiresAt: string;
  revokedAt: string;
  createdAt: string;
}

/** Writes a link `createdBy` made, for a day unless `over` says else; its id. */
export async function seedLink(
  tenantId: string,
  createdBy: string,
  over: Partial<LinkRow> & { token?: string } = {},
): Promise<string> {
  const id = over.id ?? newId();
  await onTenant(
    tenantId,
    `insert into tenant.portal_links
       (tenant_id, id, token_hash, record_type_id, record_id, role_id, page_id, param_name, note,
        expires_at, revoked_at, created_by, created_at)
     values ($1::uuid, $2::uuid, $3, $4::uuid, $5::uuid, $6::uuid, $7::uuid, $8, $9,
             ${over.expiresAt ?? "now() + interval '1 day'"}, ${over.revokedAt ?? 'null'}, $10::uuid,
             ${over.createdAt ?? 'now()'})`,
    [
      id,
      portalTokenHash(over.token ?? newPortalToken()),
      over.typeId ?? newId(),
      over.recordId ?? newId(),
      over.roleId ?? newId(),
      over.pageId ?? newId(),
      over.paramName ?? 'id',
      over.note ?? null,
      createdBy,
    ],
  );
  return id;
}

/**
 * A clean attachment no record holds yet, uploaded by `uploadedBy` (null: a file of the system); its
 * id. A save of the same writer claims it. No bytes are stored.
 */
export async function seedFile(
  tenantId: string,
  name: string,
  uploadedBy: string | null = null,
): Promise<string> {
  const id = newId();
  await onTenant(
    tenantId,
    `insert into tenant.file_objects
       (tenant_id, id, kind, name, content_type, size, status, uploaded_by)
     values ($1::uuid, $2::uuid, 'attachment', $3, 'text/plain', 10, 'clean', $4::uuid)`,
    [id, name, uploadedBy],
  );
  return id;
}

/**
 * Every row of the tenant as text, by table: every table of schema `tenant`, from the catalog, so a
 * table added later is read too.
 */
export async function tenantRows(tenantId: string): Promise<Record<string, string>> {
  return withConn('migrator', 'tenant', async (c) => {
    const tables = (await c.query(
      `select c.relname::text as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition order by 1`,
    )) as { name: string }[];
    await c.query('begin');
    await c.query(
      `select set_config('app.tenant_id', $1, true),
              set_config('max_parallel_workers_per_gather', '0', true)`,
      [tenantId],
    );
    const rows = (await c.query(
      tables
        .map(
          ({ name }) =>
            `select '${name}' as name, coalesce(string_agg(x::text, chr(10) order by x::text), '') as rows
               from tenant."${name}" x`,
        )
        .join(' union all '),
    )) as { name: string; rows: string }[];
    await c.query('commit');
    return Object.fromEntries(rows.map((row) => [row.name, row.rows]));
  });
}

/** Whether each of these links is revoked, in the order given. */
export async function revokedOf(tenantId: string, ids: readonly string[]): Promise<boolean[]> {
  const rows = await onTenant<{ id: string; revoked: boolean }>(
    tenantId,
    `select id::text as id, revoked_at is not null as revoked from tenant.portal_links
      where tenant_id = $1::uuid and id = any($2::uuid[])`,
    [ids],
  );
  const found = new Map(rows.map((r) => [r.id, r.revoked]));
  return ids.map((id) => {
    const revoked = found.get(id);
    if (revoked === undefined) throw new Error(`no link ${id}`);
    return revoked;
  });
}

/** The audit rows of links that ended with their creator's removal. */
export const removalAudit = (tenantId: string, userId: string) =>
  onTenant<{ actor: string | null; request: string; detail: unknown }>(
    tenantId,
    `select actor_user_id::text as actor, request_id as request, detail from tenant.audit_log
      where tenant_id = $1::uuid and action = 'portal.link.revoke' and object_kind = 'user'
        and object_id = $2 order by at, id`,
    [userId],
  );
