// Frozen contract test: docs/contracts/records.md §4 and §5 (R36, R37). Every case of
// expr-cases.json, compiled to SQL and run on the JSON table and on the typed table; and what
// `fieldSql` gives for every field.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FIELD_TYPES, type RecordTypeDef, type Scope, SYSTEM_FIELDS } from '../../src/contract.ts';
import { parseExpr } from '../../src/expr/index.ts';
import { compileExpr } from '../../src/sql/compile.ts';
import { fieldSql } from '../../src/sql/field-sql.ts';
import { insertRawRecord } from '../../src/testing.ts';
import table from './expr-cases.json';
import {
  fieldId,
  reasonOf,
  STORAGES,
  sampleType,
  tableOf,
  valuesById,
  withIds,
} from './support.ts';

const SQL_TYPE = { money: 'bigint', timestamptz: 'timestamp with time zone' } as Record<
  string,
  string
>;
const records: Record<string, { id: string; values: object }> = table.records;
const scopeOf = (c: { scope?: unknown }) => (c.scope ?? table.scope) as Scope;

describe.each(STORAGES)('compileExpr on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  let type: RecordTypeDef;
  const one = (text: string, params: unknown[]) => db.read((tx) => tx.query(text, params));

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    type = sampleType(storage);
    for (const { values, ...system } of Object.values(records)) {
      await insertRawRecord(db, type.id, valuesById(type, values), system);
    }
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it.each(table.cases)('$name ($clause)', async (c) => {
    const run = async () => {
      const resolve = c.record === null ? null : (name: string) => fieldSql(type, name);
      const expr = parseExpr(withIds(type, c.expr));
      // Inside a tenant transaction, as the store does: where a type lives is known only there (§1.10).
      const { sql, params } = await db.read(async () =>
        compileExpr(expr, resolve, scopeOf(c), { firstParam: 2 }),
      );
      const id = records[c.record ?? 'empty']?.id;
      const text = `select (${sql}) is true as hit from ${tableOf(type)} r where r.id = $1::uuid`;
      return (await one(text, [id, ...params])).map((row) => row.hit);
    };
    if (typeof c.expected === 'boolean') expect(await run()).toEqual([c.expected]);
    else expect(await reasonOf(run)).toBe(c.expected.error);
  });

  it('keeps every value out of the SQL text and numbers placeholders from firstParam (§4.7)', () => {
    const value = "x' or '1'='1";
    const node = { op: 'eq', left: { field: fieldId(type, 'text') }, right: { value } };
    const expr = parseExpr({ v: 1, root: { op: 'or', args: [node, node] } });
    const resolve = (name: string) => fieldSql(type, name);
    const { sql, params } = compileExpr(expr, resolve, scopeOf({}), { firstParam: 7 });
    expect(sql).not.toContain("'1'");
    expect(params.length).toBeGreaterThan(0);
    const used = [...sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
    expect([...new Set(used)]).toEqual(params.map((_, i) => 7 + i));
    expect(compileExpr(expr, resolve, scopeOf({})).sql).toContain('$1');
  });

  it('fieldSql gives every field the SQL type of its kind, on the alias r (§2.1, §5)', async () => {
    const custom = type.fields.map((f) => [f.id, f.type] as const);
    const system = Object.entries(SYSTEM_FIELDS).map(([name, s]) => [name, s.type] as const);
    for (const [name, fieldType] of [...custom, ...system]) {
      const got = await db.read(async () => fieldSql(type, name));
      const kind = FIELD_TYPES[fieldType].kind;
      const parts = kind === 'money' ? [got.sql, got.currencySql] : [got.sql];
      const select = parts.map(
        (p, i) => `pg_typeof(${p})::text as t${i}, (${p}) is not null as p${i}`,
      );
      const text = `select ${select.join(', ')} from ${tableOf(type)} r where r.id = $1::uuid`;
      const [row] = await one(text, [records.full?.id]);
      expect(got.type, name).toBe(fieldType);
      expect([row?.t0, row?.p0], name).toEqual([SQL_TYPE[kind] ?? kind, true]);
      if (kind === 'money') expect([row?.t1, row?.p1], name).toEqual(['text', true]);
    }
  });

  it('fieldSql knows a field by its id only (§5, R35)', async () => {
    expect(await reasonOf(() => fieldSql(type, 'text'))).toBe('unknown_field');
    expect(await reasonOf(() => fieldSql(type, "x' or '1'='1"))).toBe('unknown_field');
    expect(await reasonOf(() => fieldSql(type, 'deletedAt'))).toBe('unknown_field');
  });
});
