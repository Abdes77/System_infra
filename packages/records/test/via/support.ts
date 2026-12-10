// Shared fixture of the link-rule suites (step T12CS05; docs/contracts/permissions.md §3.2, §4.2,
// §4.3; design part 12, 2.9). The two sample types each get three link fields pointing at the
// other sample type: `account` (`reference`), `accounts` (`multiReference`) and `ghost`
// (`reference` to a type the schema does not have). A suite runs once per storage setting: the
// "contact" is the sample type of that storage, the "account" the sample type of the other, so
// both the row and the subquery's target are read on both settings. Policies are built by hand.
import type { Actor, TenantDb, TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import {
  type AccessPolicy,
  type AccessRule,
  createRecordStore,
  type Expr,
  type FieldDef,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
} from '../../src/index.ts';
import { sampleSchema } from '../../src/testing.ts';

export const STORAGES = ['json', 'table'] as const;
export type Storage = (typeof STORAGES)[number];
export const USER = newId();

const base = sampleSchema();
const typeIdOf = (storage: Storage): string => {
  const found = base.types.find((t) => t.storage === storage);
  if (!found) throw new Error(`no ${storage} sample type`);
  return found.id;
};
export const other = (storage: Storage): Storage => (storage === 'json' ? 'table' : 'json');

/** The ids of the added fields, per sample type. */
const ADDED: Record<Storage, { account: string; accounts: string; ghost: string }> = {
  json: { account: newId(), accounts: newId(), ghost: newId() },
  table: { account: newId(), accounts: newId(), ghost: newId() },
};
const GHOST_TYPE = newId();

/** The sample schema with the three link fields more on each type. */
export const viaSchema = (): SchemaView => ({
  types: base.types.map((t) => {
    const ids = ADDED[t.storage];
    const to = typeIdOf(other(t.storage));
    const extra: FieldDef[] = [
      { id: ids.account, key: 'account', type: 'reference', targetTypeId: to },
      { id: ids.accounts, key: 'accounts', type: 'multiReference', targetTypeId: to },
      { id: ids.ghost, key: 'ghost', type: 'reference', targetTypeId: GHOST_TYPE },
    ];
    return { ...t, fields: [...t.fields, ...extra] };
  }),
});

export const typeIn = (schema: SchemaView, storage: Storage): RecordTypeDef => {
  const found = schema.types.find((t) => t.storage === storage);
  if (!found) throw new Error(`no ${storage} type`);
  return found;
};

/** The id of the field `key` of `type`. */
export const f = (type: RecordTypeDef, key: string): string => {
  const field = type.fields.find((x) => x.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};

/** Values keyed by field key, turned into values keyed by field id. */
export const byId = (type: RecordTypeDef, values: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [f(type, k), v])) as never;

/** The false condition a policy rule with only branches carries (design part 12, 2.10). */
export const FALSE: Expr = { v: 1, root: { op: 'or', args: [] } };

export const eq = (field: string, value: unknown): Expr =>
  ({ v: 1, root: { op: 'eq', left: { field }, right: { value } } }) as Expr;

export const NONE: AccessRule = { allow: false };

/** A type policy that allows nothing unless `over` says so. */
export const rule = (over: Partial<TypePolicy> = {}): TypePolicy => ({
  read: NONE,
  create: NONE,
  update: NONE,
  delete: NONE,
  hidden: [],
  readonly: [],
  ...over,
});

/**
 * A `text in (...)` condition over `field` that binds exactly `n` parameters: `texts` first, then
 * values no record has, in `in` nodes of 200 entries under `or` nodes of at most 100.
 */
export function manyParams(field: string, n: number, texts: string[] = []): Expr {
  const values = [...texts];
  for (let i = values.length; i < n; i++) values.push(`none-${i}`);
  const nodes: unknown[] = [];
  for (let i = 0; i < values.length; i += 200) {
    const right = values.slice(i, i + 200).map((value) => ({ value }));
    nodes.push({ op: 'in', left: { field }, right });
  }
  const groups: unknown[] = [];
  for (let i = 0; i < nodes.length; i += 100)
    groups.push({ op: 'or', args: nodes.slice(i, i + 100) });
  return { v: 1, root: groups.length === 1 ? groups[0] : { op: 'or', args: groups } } as Expr;
}

export const storeOf = (
  db: TenantDb,
  schema: SchemaView,
  policy: AccessPolicy,
  actor: Partial<Actor> = {},
): RecordStore =>
  createRecordStore({
    db,
    schema,
    policy,
    actor: { userId: USER, staffId: null, requestId: 'test.via', ...actor },
  });

/** Runs `sql` in the tenant as the table owner would, under its row security. */
export const asOwner = <T>(tenant: TestTenant, sql: string, params: unknown[] = []): Promise<T[]> =>
  withConn('admin', tenant.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });

export const errorOf = (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );
