// `audit.list` (docs/ARCHITECTURE.md section 13): one tenant's audit log, newest first, read
// on the admin role through `staffTenantDb` (which first logs the read in that same log, action
// `staff_access.audit_read`) with keyset paging on (at, id). The log is read from both of
// its tables through `AUDIT_LOG_SOURCE` (part 11, 2.3 and 4.1): every row once, also a row the
// switch copied into the new table. Only export may return
// record data, so the detail of a row is cleaned (`cleanDetail`) before it leaves: ids, keys,
// actors, the action and the ids of changed fields stay, every other value is hidden.
import { AUDIT_LOG_SOURCE, authDb } from '@erp/db';
import { staffTenantDb } from '../tenant-access.ts';
import { impl } from './base.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_LIMIT = 50;
export const HIDDEN = '[hidden]';

/** Keys whose scalar values are identifiers or counters, never record content. */
const SAFE_KEY = /(^|[a-z])(id|ids|key|keys|kind|version|versions|rev|count|source|status)$/i;
/** Keys holding a map of field id to values (or a before/after pair): only the field ids stay. */
const VALUE_MAPS = new Set(['changes', 'values', 'before', 'after', 'record', 'data', 'row']);
const SAFE_VALUE = /^[\w.:-]{1,80}$/;

const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

function cleanValue(key: string, value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return null;
  if (depth > 6) return HIDDEN;
  if (VALUE_MAPS.has(key) && (isObject(value) || Array.isArray(value))) {
    return { fieldIds: isObject(value) ? Object.keys(value) : [] };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 100).map((v) => cleanValue(key, v, depth + 1));
  }
  if (isObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = cleanValue(k, v, depth + 1);
    return out;
  }
  // A scalar: only under an identifier-like key, and only when it looks like one.
  if (SAFE_KEY.test(key)) {
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (typeof value === 'string' && SAFE_VALUE.test(value)) return value;
  }
  return HIDDEN;
}

/** The audit detail without record values (see the file comment). */
export function cleanDetail(detail: unknown): unknown {
  if (detail === null || detail === undefined) return null;
  if (!isObject(detail)) return HIDDEN;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(detail)) out[k] = cleanValue(k, v, 0);
  return out;
}

type Row = {
  id: string;
  at: Date;
  at_text: string;
  actor_user_id: string | null;
  actor_staff_id: string | null;
  action: string;
  object_kind: string;
  object_id: string;
  detail: unknown;
  request_id: string | null;
};

const encodeCursor = (atText: string, id: string): string =>
  Buffer.from(JSON.stringify([atText, id])).toString('base64url');

function decodeCursor(cursor: string): { at: string; id: string } | null {
  try {
    const [at, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as unknown[];
    if (typeof at !== 'string' || typeof id !== 'string' || !UUID.test(id)) return null;
    if (Number.isNaN(Date.parse(at))) return null;
    return { at, id };
  } catch {
    return null;
  }
}

/** The filter of `audit.list` as the procedure received it (dates checked already). */
export interface AuditListFilter {
  action?: string;
  objectKind?: string;
  actor?: string;
  from?: string;
  to?: string;
}

const COLUMNS = `a.id::text as id, a.at, a.at::text as at_text,
  a.actor_user_id::text as actor_user_id, a.actor_staff_id::text as actor_staff_id, a.action,
  a.object_kind, a.object_id, a.detail, a.request_id`;
/** True for an id that is no UUID version 7: its version digit (the 15th character) is not 7. */
const NOT_UUID7 = `substr(a.id::text, 15, 1) <> '7'`;

/**
 * The statement of one page of `audit.list`: the rows of `tenantId` in `AUDIT_LOG_SOURCE` that
 * match `filter`, before `cursor`, newest first (`at`, then `id`), `limit + 1` of them.
 *
 * With `from` or `to`, the ids are also kept to the window `[uuid7_floor(from - 1 day),
 * uuid7_floor(to + 1 day))`, so the new table, split by id into months, reads only the months
 * concerned. A row whose id is no UUID version 7 (a row the switch copied from the old table,
 * held in the default part) is not tied to its time: a second branch reads the rows outside the
 * window whose id is not version 7, with the same filters, so a date filter still finds them.
 * The window and its outside do not overlap, so each row comes once.
 */
export function auditListQuery(
  tenantId: string,
  filter: AuditListFilter,
  cursor: { at: string; id: string } | null,
  limit: number,
): { text: string; params: unknown[] } {
  const params: unknown[] = [];
  const param = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };
  // The tenant is named, as row-level security does too; the index (tenant_id, at, id) serves it.
  const where = [`a.tenant_id = ${param(tenantId)}::uuid`];
  if (filter.action) where.push(`a.action = ${param(filter.action)}`);
  if (filter.objectKind) where.push(`a.object_kind = ${param(filter.objectKind)}`);
  if (filter.actor) {
    const actor = param(filter.actor);
    where.push(`(a.actor_user_id::text = ${actor} or a.actor_staff_id::text = ${actor})`);
  }
  const inside: string[] = [];
  const outside: string[] = [];
  if (filter.from) {
    const from = param(filter.from);
    where.push(`a.at >= ${from}::timestamptz`);
    const floor = `tenant_fn.uuid7_floor(${from}::timestamptz - interval '1 day')`;
    inside.push(`a.id >= ${floor}`);
    outside.push(`a.id < ${floor}`);
  }
  if (filter.to) {
    const to = param(filter.to);
    where.push(`a.at <= ${to}::timestamptz`);
    const ceiling = `tenant_fn.uuid7_floor(${to}::timestamptz + interval '1 day')`;
    inside.push(`a.id < ${ceiling}`);
    outside.push(`a.id >= ${ceiling}`);
  }
  if (cursor) {
    where.push(`(a.at, a.id) < (${param(cursor.at)}::timestamptz, ${param(cursor.id)}::uuid)`);
  }
  const branch = (extra: string[]) =>
    `select a.* from ${AUDIT_LOG_SOURCE} a where ${[...where, ...extra].join(' and ')}`;
  const source =
    inside.length === 0
      ? branch([])
      : `${branch(inside)}
         union all
         ${branch([`(${outside.join(' or ')})`, NOT_UUID7])}`;
  return {
    text: `select ${COLUMNS} from (${source}) a order by a.at desc, a.id desc limit ${limit + 1}`,
    params,
  };
}

const validDate = (v: string | undefined): boolean =>
  v === undefined || !Number.isNaN(Date.parse(v));

export const auditList = impl.audit.list.handler(async ({ input, context, errors }) => {
  const issues: { path: string; code: string }[] = [];
  if (!UUID.test(input.tenantId)) issues.push({ path: 'tenantId', code: 'invalid_id' });
  const filter = input.filter ?? {};
  if (!validDate(filter.from)) issues.push({ path: 'filter.from', code: 'invalid_date' });
  if (!validDate(filter.to)) issues.push({ path: 'filter.to', code: 'invalid_date' });
  const cursor = input.cursor === undefined ? null : decodeCursor(input.cursor);
  if (input.cursor !== undefined && !cursor) {
    issues.push({ path: 'cursor', code: 'invalid_cursor' });
  }
  if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });

  const [tenant] = await authDb('admin').query(
    'select 1 from platform.tenants where id = $1::uuid',
    [input.tenantId],
  );
  if (!tenant) throw errors.NOT_FOUND();

  const limit = input.limit ?? DEFAULT_LIMIT;
  const query = auditListQuery(input.tenantId, filter, cursor, limit);
  const db = await staffTenantDb(context, input.tenantId, 'audit_read', 'admin');
  const rows = await db.read((tx) => tx.query<Row>(query.text, query.params));
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map((r) => ({
      id: r.id,
      at: new Date(r.at).toISOString(),
      actorUserId: r.actor_user_id,
      actorStaffId: r.actor_staff_id,
      action: r.action,
      objectKind: r.object_kind,
      objectId: r.object_id,
      detail: cleanDetail(r.detail),
      requestId: r.request_id,
    })),
    nextCursor: rows.length > limit && last ? encodeCursor(last.at_text, last.id) : null,
  };
});
