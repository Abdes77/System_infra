// `audit.list` (docs/ARCHITECTURE.md section 13): one tenant's audit log, newest first, read
// on the admin role through `staffTenantDb` (which first logs the read in that same log, action
// `staff_access.audit_read`) with keyset paging on (at, id). The log is read from both of
// its tables through `AUDIT_LOG_SOURCE` (part 11, 2.3 and 4.1): every row once, also a row the
// switch copied into the new table. The page is read by the shared reader of `@erp/db`
// (`readAuditPage`, T12GS03b), the tenant's own `audit.list` reads with it too. Staff get every row
// (`reader: 'staff'`), also those the tenant's own readers do not (Q47.14). Only export may return
// record data, so the detail of a row is cleaned (`cleanDetail`) before it leaves: ids, keys,
// actors, the action and the ids of changed fields stay, every other value is hidden.
import { auditDateOf, auditListQuery, authDb, decodeAuditCursor, readAuditPage } from '@erp/db';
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

/** The filter of `audit.list` as the procedure received it (dates checked already). */
export interface AuditListFilter {
  action?: string;
  objectKind?: string;
  actor?: string;
  from?: string;
  to?: string;
}

// The statement of a page is the shared reader's (`auditListQuery` of `@erp/db`, T12GS03b), which
// the tenant's `audit.list` and export use too; re-exported for the tests of this package.
export { auditListQuery };

const validDate = (v: string | undefined): boolean => v === undefined || auditDateOf(v) !== null;

export const auditList = impl.audit.list.handler(async ({ input, context, errors }) => {
  const issues: { path: string; code: string }[] = [];
  if (!UUID.test(input.tenantId)) issues.push({ path: 'tenantId', code: 'invalid_id' });
  const filter = input.filter ?? {};
  if (!validDate(filter.from)) issues.push({ path: 'filter.from', code: 'invalid_date' });
  if (!validDate(filter.to)) issues.push({ path: 'filter.to', code: 'invalid_date' });
  // PostgreSQL refuses a NUL character in a parameter; no row's text holds one.
  for (const key of ['action', 'objectKind', 'actor'] as const) {
    if (filter[key]?.includes('\0')) issues.push({ path: `filter.${key}`, code: 'invalid_value' });
  }
  const cursor = input.cursor === undefined ? null : decodeAuditCursor(input.cursor);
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
  const db = await staffTenantDb(context, input.tenantId, 'audit_read', 'admin');
  const page = await db.read((tx) => readAuditPage(tx, filter, cursor, limit, { reader: 'staff' }));
  return {
    items: page.rows.map((r) => ({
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
    nextCursor: page.nextCursor,
  };
});
