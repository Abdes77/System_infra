// `audit.list` (docs/ARCHITECTURE.md section 13): one tenant's `tenant.audit_log`, newest first,
// read through `getTenantDb(id, 'admin')` with keyset paging on (at, id). Only export may return
// record data, so the detail of a row is cleaned (`cleanDetail`) before it leaves: ids, keys,
// actors, the action and the ids of changed fields stay, every other value is hidden.
import { authDb, getTenantDb } from '@erp/db';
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

const validDate = (v: string | undefined): boolean =>
  v === undefined || !Number.isNaN(Date.parse(v));

export const auditList = impl.audit.list.handler(async ({ input, errors }) => {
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

  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, value: unknown): void => {
    params.push(value);
    where.push(sql.replaceAll('?', `$${params.length}`));
  };
  if (filter.action) add('action = ?', filter.action);
  if (filter.objectKind) add('object_kind = ?', filter.objectKind);
  if (filter.actor) add('(actor_user_id::text = ? or actor_staff_id::text = ?)', filter.actor);
  if (filter.from) add('at >= ?::timestamptz', filter.from);
  if (filter.to) add('at <= ?::timestamptz', filter.to);
  if (cursor) {
    params.push(cursor.at, cursor.id);
    where.push(`(at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
  }
  const limit = input.limit ?? DEFAULT_LIMIT;
  const rows = await getTenantDb(input.tenantId, 'admin').read((tx) =>
    tx.query<Row>(
      `select id::text as id, at, at::text as at_text, actor_user_id::text as actor_user_id,
              actor_staff_id::text as actor_staff_id, action, object_kind, object_id, detail,
              request_id
         from tenant.audit_log
        ${where.length > 0 ? `where ${where.join(' and ')}` : ''}
        order by at desc, id desc
        limit ${limit + 1}`,
      params,
    ),
  );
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
