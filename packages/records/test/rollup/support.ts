// What the database tests of stored totals share (track TS9B, from TS9BS03 on): tenants, records
// written in bulk without the store, rollups built as the upkeep builds them, what is stored, and
// an own calculation in JavaScript of what should be.
import { commitChange, getTenantDb, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, pollUntil, purgeTenant } from '@erp/db/testing';
import { afterAll } from 'vitest';
import type { FieldDef, Money, RecordTypeDef } from '../../src/index.ts';
import { defHash, type PlannedRollup, type RollupDefinition } from '../../src/rollup/index.ts';
import { tableOf } from '../../src/store/get.ts';
import { placedType } from '../../src/store/placement.ts';
import {
  applyRecords,
  buildBatch,
  insertRollup,
  lockTotals,
  type Pass,
  type PassPosition,
  readPass,
  type StoredRollup,
  storedRollups,
  syncBatch,
} from '../../src/store/rollup/index.ts';
import { columnOfField } from '../../src/store/row-values.ts';
import { byId, idOf } from '../totals/support.ts';

export { byId, idOf, STORAGES, type Storage, sampleType } from '../totals/support.ts';

export const ACTOR = { userId: null, staffId: null, requestId: 'test.rollup' };

/** Tenants of one test file, purged after its last test. */
export function testTenants(): (placement?: 'shared') => Promise<TenantDb> {
  const made: string[] = [];
  afterAll(async () => {
    for (const id of made) await purgeTenant(id);
  }, 120_000);
  return async (placement) => {
    const t = await createTestTenant({ placement });
    made.push(t.tenantId);
    return getTenantDb(t.tenantId);
  };
}

/** One change of the tenant that runs `apply`. */
export const inChange = <T>(db: TenantDb, apply: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange(db, {
    actor: ACTOR,
    action: 'test.rollup',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'test.rollup', payload: {} }],
  });

/** The sample type with `count` more text fields `extra_text_<n>` (no column in a typed table). */
export function withTexts(type: RecordTypeDef, count: number): RecordTypeDef {
  const more = Array.from({ length: count }, (_, i): FieldDef => {
    const n = (type.storage === 'json' ? 0x300 : 0x400) + i;
    return {
      id: `0190a5e0-0000-7000-8000-${n.toString(16).padStart(12, '0')}`,
      key: `extra_text_${i + 1}`,
      type: 'text',
    };
  });
  return { ...type, fields: [...type.fields, ...more] };
}

// ---------- records ----------

/** A record as a test writes it: its values by field key. */
export interface TestRecord {
  id: string;
  values: Record<string, unknown>;
  version?: number;
  deleted?: boolean;
  createdAt?: string;
  /** Other columns of the record, by name (`owner_id`). */
  system?: Record<string, unknown>;
}

export const record = (values: Record<string, unknown>, more: Partial<TestRecord> = {}) =>
  ({ id: newId(), values, ...more }) satisfies TestRecord;

/** The column of field `key` in the table of the type, for SQL in a transaction; null: it is in the JSON. */
export const columnOf = (type: RecordTypeDef, key: string): string | null =>
  columnOfField(type, type.fields.find((f) => f.id === idOf(type, key)) as FieldDef);

/** Writes records as they are given, without the store; one that exists is replaced. */
export async function putRecords(
  db: TenantDb,
  type: RecordTypeDef,
  records: readonly TestRecord[],
): Promise<void> {
  // The type as its records are stored: one that moved has its own table with typed columns.
  const placed = await db.read(async () => placedType(type));
  const rows = records.map((r) => {
    const columns: Record<string, unknown> = {};
    const json: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(r.values)) {
      const field = placed.fields.find((f) => f.id === idOf(type, key)) as FieldDef;
      if (placed.storage === 'json' || !field.column) json[field.id] = value;
      else if (field.type === 'money') {
        columns[field.column] = (value as Money).amount;
        columns[`${field.column}_currency`] = (value as Money).currency;
      } else columns[field.column] = value;
    }
    return {
      tenant_id: db.tenantId,
      id: r.id,
      type_id: type.id,
      version: r.version ?? 1,
      created_at: r.createdAt ?? '2026-01-02T03:04:05.678Z',
      updated_at: '2026-01-02T03:04:05.678Z',
      deleted_at: r.deleted ? '2026-02-02T00:00:00.000Z' : null,
      ...(placed.storage === 'json' ? { data: json } : { extra: json }),
      ...columns,
      ...r.system,
    };
  });
  const names = [...new Set(rows.flatMap((r) => Object.keys(r)))].map((n) => `"${n}"`).join(', ');
  for (let i = 0; i < rows.length; i += 2000) {
    const part = rows.slice(i, i + 2000);
    await inChange(db, async (tx) => {
      const table = tableOf(type);
      await tx.query(`delete from ${table} where tenant_id = $1::uuid and id = any($2::uuid[])`, [
        tx.tenantId,
        part.map((r) => r.id),
      ]);
      await tx.query(
        `insert into ${table} (${names})
         select ${names} from jsonb_populate_recordset(null::${table}, $1::jsonb)`,
        [JSON.stringify(part)],
      );
    });
  }
}

// ---------- rollups ----------

/** A definition by field ids, with its hash against `type`. */
export function definition(
  type: RecordTypeDef,
  def: Partial<Omit<RollupDefinition, 'typeId'>> = {},
): PlannedRollup {
  const d = { typeId: type.id, dateField: null, grain: 'none' as const, dims: [], measures: [] };
  const whole: RollupDefinition = { ...d, ...def };
  return { ...whole, defHash: defHash(whole, type) };
}

/** Stores the definition; the id of the new rollup. */
export async function startRollup(db: TenantDb, def: PlannedRollup): Promise<string> {
  const id = await inChange(db, async (tx) => {
    await lockTotals(tx);
    return insertRollup(tx, def, 'plan');
  });
  if (id === null) throw new Error('an active rollup has this definition');
  return id;
}

export async function rollupOf(db: TenantDb, id: string): Promise<StoredRollup> {
  const [r] = await db.read((tx) => storedRollups(tx, { ids: [id] }));
  if (!r) throw new Error('no such rollup');
  return r;
}

/** One change under the lock with the rollup as read there, as every caller works. */
export const underLock = <T>(
  db: TenantDb,
  id: string,
  work: (tx: TenantWriteTx, rollup: StoredRollup) => Promise<T>,
): Promise<T> =>
  inChange(db, async (tx) => {
    await lockTotals(tx);
    const [r] = await storedRollups(tx, { ids: [id] });
    if (!r) throw new Error('no such rollup');
    return work(tx, r);
  });

export const applyIds = (
  db: TenantDb,
  id: string,
  type: RecordTypeDef,
  ids: readonly string[],
): Promise<{ applied: number }> => underLock(db, id, (tx, r) => applyRecords(tx, r, type, ids));

export const buildOnce = (db: TenantDb, id: string, type: RecordTypeDef) =>
  underLock(db, id, (tx, r) => buildBatch(tx, r, type));

/** Builds until the rollup is no longer `building`; what each batch answered. */
export async function buildAll(db: TenantDb, id: string, type: RecordTypeDef) {
  const batches: Awaited<ReturnType<typeof buildBatch>>[] = [];
  do batches.push(await buildOnce(db, id, type));
  while (batches.at(-1)?.state === 'building');
  return batches;
}

/**
 * `tx` whose statements that start with `with` are explained first, with the cost from which
 * PostgreSQL compiles a statement (JIT) at 0; whether each would be compiled goes to `compiled`.
 */
export const watchingJit = (tx: TenantWriteTx, compiled: boolean[]): TenantWriteTx => ({
  ...tx,
  query: async (text, params) => {
    if (/^\s*with\b/.test(text)) {
      await tx.query(`select set_config('jit_above_cost', '0', true)`);
      const plan = await tx.query<{ 'QUERY PLAN': string }>(`explain ${text}`, params);
      compiled.push(plan.some((line) => line['QUERY PLAN'].startsWith('JIT')));
    }
    return tx.query(text, params);
  },
});

// ---------- upkeep ----------

export const passOf = (db: TenantDb): Promise<Pass> => db.read((tx) => readPass(tx));

/**
 * Waits until every transaction older than the tenant's last change-log row has ended, in the whole
 * database: only a pass that begins after that leaves nothing pending. Every test file shares the
 * database, and an open transaction of any of them holds the horizon back. Asked with a read, which
 * has no transaction number and so holds nothing back itself.
 */
export const horizonPast = (db: TenantDb, timeoutMs?: number): Promise<true> =>
  pollUntil(async () => {
    const [row] = await db.read((tx) =>
      tx.query<{ past: boolean }>(
        `select pg_snapshot_xmin(pg_current_snapshot())::text::bigint
                  > coalesce((select max(c.txid) from tenant.change_log c
                               where c.tenant_id = $1::uuid), 0) as past`,
        [tx.tenantId],
      ),
    );
    return row?.past === true;
  }, timeoutMs);

/** One whole pass over a rollup, a change per batch, as the upkeep job does; what was applied. */
export async function runPass(db: TenantDb, id: string, type: RecordTypeDef): Promise<number> {
  const pass = await passOf(db);
  let applied = 0;
  let after: PassPosition | null = null;
  do {
    const from: PassPosition | null = after;
    // Typed: a package that type-checks its tests cannot infer this inside the loop.
    const batch: Awaited<ReturnType<typeof syncBatch>> = await underLock(db, id, (tx, r) =>
      syncBatch(tx, r, type, pass, from),
    );
    applied += batch.applied;
    after = batch.next;
  } while (after !== null);
  return applied;
}

/** One change-log row per id, all in one transaction, as a bulk write leaves them. */
export const announce = (db: TenantDb, type: RecordTypeDef, ids: readonly string[]) =>
  commitChange(db, {
    actor: ACTOR,
    action: 'test.rollup',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const [row] = await tx.query<{ x: string }>('select pg_current_xact_id()::text as x');
      return BigInt(row?.x ?? 'none');
    },
    audit: () => ({}),
    events: () =>
      ids.map((id) => ({
        topic: 'record.updated',
        payload: { typeId: type.id, id, version: 2 },
      })),
  });

// ---------- what is stored ----------

export interface TotalsRow {
  bucket: string;
  keys: unknown[];
  n: number;
  v: Record<string, Record<string, [number, number]>>;
}

const sorted = (rows: TotalsRow[]) =>
  rows
    .map((r) => [JSON.stringify([r.bucket, r.keys]), r] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, r]) => r);

const BUCKET = `case when bucket = '-infinity' then '-infinity'
  else to_char(bucket at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end`;

/** The stored rows of a rollup, by bucket and keys. */
export async function rowsOf(db: TenantDb, id: string): Promise<TotalsRow[]> {
  const rows = await db.read((tx) =>
    tx.query<{ bucket: string; keys: unknown[]; n: string; v: TotalsRow['v'] }>(
      `select ${BUCKET} as bucket, jsonb_build_array(k1, k2, k3, k4) as keys, n::text as n, v
         from tenant.totals_rollup_rows where tenant_id = $1::uuid and rollup_id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );
  return sorted(rows.map((r) => ({ ...r, n: Number(r.n) })));
}

/**
 * Every stored row and member and the rollup itself, each with the transaction that wrote it: equal
 * before and after means that nothing was written at all.
 */
export async function trace(db: TenantDb, id: string): Promise<unknown> {
  return db.read(async (tx) => {
    const of = (table: string, key: string, order: string) =>
      tx.query(
        `select t.xmin::text as written_by, to_jsonb(t) as j from ${table} t
          where t.tenant_id = $1::uuid and t.${key} = $2::uuid order by ${order}`,
        [tx.tenantId, id],
      );
    return {
      rollup: await of('tenant.totals_rollups', 'id', 't.id'),
      rows: await of('tenant.totals_rollup_rows', 'rollup_id', 't.bucket, t.kh'),
      members: await of('tenant.totals_rollup_members', 'rollup_id', 't.record_id'),
    };
  });
}

/**
 * How many keys differ between the stored rows and the sums of the members (compared in SQL, by
 * the key's hash), and how far the two counts of the rollup are off: all 0 for a sound rollup.
 */
export async function faults(
  db: TenantDb,
  id: string,
): Promise<{ keys: number; row_count: number; member_count: number }> {
  const [r] = await db.read((tx) =>
    tx.query<{ keys: number; row_count: number; member_count: number }>(
      `with s as (select bucket, kh, n, v from tenant.totals_rollup_rows
                   where tenant_id = $1::uuid and rollup_id = $2::uuid),
            m as (select bucket, kh, count(*) as n, tenant.totals_sum(v) as v
                    from tenant.totals_rollup_members
                   where tenant_id = $1::uuid and rollup_id = $2::uuid group by bucket, kh)
       select (select count(*)::int from s full join m on s.bucket = m.bucket and s.kh = m.kh
                where s.n is distinct from m.n or s.v is distinct from m.v) as keys,
              (r.row_count - (select count(*) from s))::int as row_count,
              (r.member_count - (select coalesce(sum(n), 0) from m))::int as member_count
         from tenant.totals_rollups r where r.tenant_id = $1::uuid and r.id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );
  if (!r) throw new Error('no such rollup');
  return r;
}
export const SOUND = { keys: 0, row_count: 0, member_count: 0 };

/**
 * What the stored rows of `def` over `records` must be, calculated here from the values: whole
 * numbers and amounts, dates and date-times in their stored form, no system field but `createdAt`.
 */
export function expectedRows(
  type: RecordTypeDef,
  def: RollupDefinition,
  records: readonly TestRecord[],
): TotalsRow[] {
  const out = new Map<string, TotalsRow>();
  for (const r of records) {
    if (r.deleted) continue;
    const values = byId(type, r.values) as Record<string, unknown>;
    const at = def.dateField === 'createdAt' ? r.createdAt : values[def.dateField ?? ''];
    let bucket = '-infinity';
    if (typeof at === 'string') {
      bucket = def.grain === 'day' ? `${at}T00:00:00.000Z` : `${at.slice(0, 13)}:00:00.000Z`;
    }
    const keys = [0, 1, 2, 3].map((i) => values[def.dims[i] ?? ''] ?? null);
    const at_ = JSON.stringify([bucket, keys]);
    const row = out.get(at_) ?? { bucket, keys, n: 0, v: {} };
    out.set(at_, row);
    row.n += 1;
    for (const m of def.measures) {
      const value = values[m] as number | Money | undefined;
      if (value === undefined) continue;
      const [amount, currency] =
        typeof value === 'number' ? [value, ''] : [value.amount, value.currency];
      row.v[m] ??= {};
      const [sum, count] = row.v[m][currency] ?? [0, 0];
      row.v[m][currency] = [sum + amount, count + 1];
    }
  }
  return sorted([...out.values()]);
}
