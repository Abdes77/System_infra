// What the tests of scoped reads through the record index share (step TPERFS02b): the schema of
// the `orgUnit` tests (`unit` flagged `indexed`) with `number`, `date` and `choice` flagged too,
// records written through the store, the state rows made ready with SQL as the table owner, a
// policy with one read rule, and the pages of a list read with the index and with
// `RECORD_INDEX=off`.
import { getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import {
  type AccessPolicy,
  type AccessRule,
  createRecordStore,
  type Expr,
  type ExprNode,
  type ListQuery,
  type ListResult,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
} from '../../src/index.ts';
import {
  asOwner,
  fieldId,
  type Storage,
  typeIn,
  unitIn,
  unitSchema,
} from '../org-unit-field/fixture.ts';

export { asOwner, fieldId, typeIn, unitIn };
export const STORAGES = ['json', 'table'] as const;
export type { Storage };

/** The fields besides `unit` that the scope tests flag `indexed`. */
export const FLAGGED = ['number', 'date', 'choice'] as const;

/** `unitSchema()` with `number`, `date` and `choice` flagged; `unit` flagged unless `unitFlag` is false. */
export function scopeSchema(unitFlag = true): SchemaView {
  return {
    types: unitSchema().types.map((t) => ({
      ...t,
      fields: t.fields.map((f) => {
        if ((FLAGGED as readonly string[]).includes(f.key)) return { ...f, indexed: true };
        if (f.key === 'unit' && !unitFlag) {
          const { indexed: _indexed, ...rest } = f;
          return rest;
        }
        return f;
      }),
    })),
  };
}

/**
 * Runs `sql` in the tenant as the migrator, with the tenant set, and commits: the app roles may
 * not write the index tables or their state rows (0111, 0252).
 */
export const asMigrator = <T>(
  tenant: TestTenant,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> =>
  withConn('migrator', tenant.target, async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      const rows = await c.query<T & Record<string, unknown>>(sql, params);
      await c.query('commit');
      return rows as T[];
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });

const DENY: AccessRule = { allow: false };

/** A policy whose only rule reads `type` under `read`; `hidden` hides fields of it. */
export function readPolicy(
  type: RecordTypeDef,
  read: AccessRule,
  hidden: string[] = [],
): AccessPolicy {
  const rule: TypePolicy = {
    read,
    create: DENY,
    update: DENY,
    delete: DENY,
    hidden,
    readonly: [],
  };
  return { types: { [type.id]: rule } };
}

export const expr = (root: ExprNode): Expr => ({ v: 1, root });

/** `field in ids`, as `expandRoleVars` gives it: one `in` up to 200 ids, else an `or` of chunks. */
export function inIds(field: string, ids: readonly string[]): ExprNode {
  const chunk = (part: readonly string[]): ExprNode => ({
    op: 'in',
    left: { field },
    right: part.map((value) => ({ value })),
  });
  if (ids.length <= 200) return chunk(ids);
  const args: ExprNode[] = [];
  for (let i = 0; i < ids.length; i += 200) args.push(chunk(ids.slice(i, i + 200)));
  return { op: 'or', args };
}

/** `ids` and new ids no record holds, `total` in all. */
export const padded = (ids: readonly string[], total: number): string[] => [
  ...ids,
  ...Array.from({ length: total - ids.length }, () => newId()),
];

/** A store of `tenant` reading under `policy`. */
export const storeOf = (
  tenant: TestTenant,
  schema: SchemaView,
  policy: AccessPolicy,
  userId = newId(),
): RecordStore =>
  createRecordStore({
    db: getTenantDb(tenant.tenantId),
    schema,
    policy,
    actor: { userId, staffId: null, requestId: 'test.scope-index' },
    actorOrgUnitId: null,
  });

/** Sets the state rows of `fields` of `type` in `tenant` ready (or not), as the fill would. */
export async function setReady(
  tenant: TestTenant,
  type: RecordTypeDef,
  fields: readonly string[],
  ready: boolean,
): Promise<void> {
  await asMigrator(
    tenant,
    `insert into tenant.record_index_fields (tenant_id, type_id, field_id, ready, ready_at)
     select $1::uuid, $2::uuid, f.id, $4::boolean, case when $4::boolean then now() end
       from unnest($3::uuid[]) as f(id)
     on conflict (tenant_id, type_id, field_id)
     do update set ready = excluded.ready, ready_at = excluded.ready_at`,
    [tenant.tenantId, type.id, fields, ready],
  );
}

/** Every page of `q` (the result of each call, cursor included), with the index or without. */
export async function pagesOf(
  store: RecordStore,
  q: ListQuery,
  off = false,
): Promise<ListResult[]> {
  const before = process.env.RECORD_INDEX;
  process.env.RECORD_INDEX = off ? 'off' : '';
  try {
    const out: ListResult[] = [];
    let cursor: string | null = null;
    do {
      const page: ListResult = await store.list(cursor ? { ...q, cursor } : q);
      out.push(page);
      cursor = page.nextCursor;
      if (out.length > 500) throw new Error('pagesOf: more than 500 pages');
    } while (cursor !== null);
    return out;
  } finally {
    if (before === undefined) delete process.env.RECORD_INDEX;
    else process.env.RECORD_INDEX = before;
  }
}

/** The ids of every page, in order. */
export const idsOf = (pages: readonly ListResult[]): string[] =>
  pages.flatMap((p) => p.rows.map((r) => r.id));
