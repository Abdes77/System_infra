// Helpers of the guard tests (step T02BS14, docs/contracts/records.md §6.13): a `json` type like
// the sample one with its own id and exactly the fields given flagged `indexed`, the live count of
// `tenant.record_counts` written as the job `records.counts` would (plain SQL as the migrator),
// records written by plain SQL, and a `TenantDb` that records every statement the store sends.
import { getTenantDb, type TenantDb, type TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import {
  type AccessPolicy,
  createRecordStore,
  type Expr,
  type ExprNode,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema, testRecordTable } from '../../src/testing.ts';

const SAMPLE = sampleSchema().types.find((t) => t.storage === 'json') as RecordTypeDef;

/** A `json` type like `sample_json` with a new id, in which exactly `flagged` (keys) are `indexed`. */
export function guardType(flagged: readonly string[] = [], id = newId()): RecordTypeDef {
  return {
    ...SAMPLE,
    id,
    key: 'guard_sample',
    fields: SAMPLE.fields.map(({ indexed: _i, ...f }) =>
      flagged.includes(f.key) ? { ...f, indexed: true } : f,
    ),
  };
}

export const viewOf = (type: RecordTypeDef): SchemaView => ({ types: [type] });

export function fieldId(type: RecordTypeDef, key: string): string {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
}

export const expr = (root: ExprNode): Expr => ({ v: 1, root });
export const eq = (field: string, value: string | number): ExprNode => ({
  op: 'eq',
  left: { field },
  right: { value },
});
export const contains = (field: string, value: string): ExprNode => ({
  op: 'contains',
  left: { field },
  right: { value },
});
/**
 * A filter that is costly on every row: `parts` `contains` tests of `field` against words no
 * value holds, so each row runs all of them (`lower` with ICU over the whole long text).
 */
export const costly = (field: string, parts = 90): ExprNode => ({
  op: 'or',
  args: Array.from({ length: parts }, (_, i) => contains(field, `qx${i}zq`)),
});

export interface GuardTenant {
  tenantId: string;
  db: TenantDb;
}

export async function guardTenant(): Promise<GuardTenant> {
  const t = await createTestTenant();
  return { tenantId: t.tenantId, db: getTenantDb(t.tenantId) };
}

export const dropTenant = (t: GuardTenant | undefined) =>
  t ? purgeTenant(t.tenantId) : Promise.resolve();

/** Plain SQL as the migrator with the tenant set; committed. */
export function asMigrator<T>(tenantId: string, text: string, params: unknown[] = []) {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = (await c.query(text, params)) as T[];
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/** Sets the live count of a type as `records.counts` writes it; `null` removes the row. */
export async function setLiveCount(
  t: GuardTenant,
  typeId: string,
  count: number | null,
): Promise<void> {
  if (count === null) {
    await asMigrator(t.tenantId, `delete from tenant.record_counts where type_id = $1::uuid`, [
      typeId,
    ]);
    return;
  }
  await asMigrator(
    t.tenantId,
    `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
     values ($1::uuid, $2::uuid, $3::bigint, now())
     on conflict (tenant_id, type_id)
     do update set live_count = excluded.live_count, counted_at = excluded.counted_at`,
    [t.tenantId, typeId, String(count)],
  );
}

/**
 * Writes `count` live records of `type` by plain SQL as the migrator into the table of the run's
 * layout, in chunks of 10,000, then analyzes the table: `text` is `row <i>`, `number` is `i`,
 * `long_text` `longChars` characters that hold no word of `costly`, `ownerId` is `ownerId`.
 */
export async function insertRows(
  t: GuardTenant,
  type: RecordTypeDef,
  count: number,
  opts: { longChars?: number; ownerId?: string | null } = {},
): Promise<void> {
  const text = fieldId(type, 'text');
  const number = fieldId(type, 'number');
  const long = fieldId(type, 'long_text');
  const repeats = Math.ceil((opts.longChars ?? 2_000) / 32);
  for (let start = 0; start < count; start += 10_000) {
    const n = Math.min(count, start + 10_000) - start;
    const ids = Array.from({ length: n }, () => newId());
    await asMigrator(
      t.tenantId,
      `insert into ${testRecordTable(type.id)} (tenant_id, id, type_id, owner_id, data)
       select $1::uuid, r.id, $2::uuid, $8::uuid,
              jsonb_build_object($4::text, 'row ' || (r.i + $3::int - 1),
                                 $5::text, r.i + $3::int - 1,
                                 $6::text, repeat(md5((r.i + $3::int)::text), $7::int))
         from unnest($9::uuid[]) with ordinality as r(id, i)`,
      [t.tenantId, type.id, start, text, number, long, repeats, opts.ownerId ?? null, ids],
    );
  }
  // Fresh statistics, as autovacuum would soon take them: without them the planner takes the
  // type for one row and may join the page statement's two scans in a loop, row by row.
  await withConn('migrator', 'tenant', (c) => c.query(`analyze ${testRecordTable(type.id)}`));
}

/** One statement a store sent. */
export interface Sent {
  text: string;
  params: readonly unknown[];
}

/** A `TenantDb` over `db` that records the text and parameters of every statement in `sent`. */
export function recording(db: TenantDb, sent: Sent[]): TenantDb {
  return {
    tenantId: db.tenantId,
    read: <T>(fn: (tx: TenantReadTx) => Promise<T>) =>
      db.read((tx) =>
        fn({
          tenantId: tx.tenantId,
          storage: tx.storage,
          query: (text, params = []) => {
            sent.push({ text, params });
            return tx.query(text, params);
          },
        }),
      ),
  };
}

export const ACTOR = { userId: newId(), staffId: null, requestId: 'test.guard' };

/** A store of `view` over `db`, with every right unless `policy` is given. */
export function storeOf(
  db: TenantDb,
  view: SchemaView,
  policy: AccessPolicy = systemPolicy(),
  actor = ACTOR,
): RecordStore {
  return createRecordStore({ db, schema: view, policy, actor });
}

/** A policy that lets the caller read only the records they own, of every type of `view`. */
export function ownRecordsPolicy(view: SchemaView): AccessPolicy {
  const own: Expr = expr({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } });
  const types: AccessPolicy['types'] = {};
  for (const type of view.types) {
    types[type.id] = {
      read: { allow: true, when: own },
      create: { allow: false },
      update: { allow: false },
      delete: { allow: false },
      hidden: [],
      readonly: [],
    };
  }
  return { types };
}

/** What a refusal or a stop shows a caller: everything but the stack. */
export function shown(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) return { thrown: error };
  const { code, typeId, field } = error as unknown as Record<string, unknown>;
  return { name: error.name, message: error.message, code, typeId, field };
}

/** The error `run` rejects with; fails when it resolves. */
export async function rejection(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error('expected a rejection');
}
