// `hasAny` and `hasAll` on a `multiReference` and an `attachment` field (records.md §4.3, §4.4):
// the check takes a left field of class `multiChoice`, and `evaluate` (browser) and `compileExpr`
// (SQL, on both storage settings) give the same answer (design part 03, 4.1).

import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ExprError,
  type FieldDef,
  type RecordTypeDef,
  type SchemaView,
  type Scope,
  type Values,
} from '../../src/contract.ts';
import { evaluate, parseExpr } from '../../src/expr/index.ts';
import { compileExpr } from '../../src/sql/compile.ts';
import { fieldSql } from '../../src/sql/field-sql.ts';
import { tableOf } from '../../src/store/get.ts';
import { insertRawRecord, sampleSchema } from '../../src/testing.ts';

const uuid = (n: number) => `0190a5e0-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
const R1 = uuid(0xe01);
const R2 = uuid(0xe02);
const R3 = uuid(0xe03);
const F1 = uuid(0xf01);
const F2 = uuid(0xf02);
const RELATED = uuid(0x5a1);
const FILES = uuid(0x5a2);
const TEXT = uuid(0x5a3);

/** The sample schema with a `multiReference` and an `attachment` field on each type. */
function schema(): SchemaView {
  const base = sampleSchema();
  const jsonId = base.types[0]?.id as string;
  return {
    types: base.types.map((t, i) => {
      const extra: FieldDef[] = [
        {
          id: uuid(0x5a1 + 0x100 * i),
          key: 'related',
          type: 'multiReference',
          targetTypeId: jsonId,
        },
        { id: uuid(0x5a2 + 0x100 * i), key: 'files', type: 'attachment' },
        { id: uuid(0x5a3 + 0x100 * i), key: 'title', type: 'text' },
      ];
      return { ...t, fields: [...t.fields, ...extra] };
    }),
  };
}
const SCHEMA = schema();
/** The field ids above name the json type's fields; `local` maps them to the type at hand. */
const local = (type: RecordTypeDef, ref: string): string => {
  const i = SCHEMA.types.indexOf(type);
  const n = Number.parseInt(ref.slice(-3), 16) + 0x100 * i;
  return uuid(n);
};

const ROWS: Record<string, Values> = {
  both: { [RELATED]: [R1, R2], [FILES]: [F1], [TEXT]: 'x' },
  one: { [RELATED]: [R3], [FILES]: [F1, F2] },
  none: {},
};
const SCOPE: Scope = {
  user: { id: null },
  now: '2030-01-01T00:00:00.000Z',
  vars: { gone: null, r2: R2 },
};

type Expected = Record<keyof typeof ROWS, boolean>;
const field = (f: string) => ({ field: f });
const value = (v: string) => ({ value: v });
const CASES: [name: string, root: object, expected: Expected][] = [
  [
    'hasAny on multiReference',
    { op: 'hasAny', left: field(RELATED), right: [value(R2)] },
    { both: true, one: false, none: false },
  ],
  [
    'hasAny of several',
    { op: 'hasAny', left: field(RELATED), right: [value(R3), value(R1)] },
    { both: true, one: true, none: false },
  ],
  [
    'hasAll on multiReference',
    { op: 'hasAll', left: field(RELATED), right: [value(R1), value(R2)] },
    { both: true, one: false, none: false },
  ],
  [
    'hasAll with an id not held',
    { op: 'hasAll', left: field(RELATED), right: [value(R1), value(R3)] },
    { both: false, one: false, none: false },
  ],
  [
    'hasAny with a variable',
    { op: 'hasAny', left: field(RELATED), right: [{ var: 'vars.r2' }] },
    { both: true, one: false, none: false },
  ],
  [
    'null entries are skipped',
    { op: 'hasAll', left: field(RELATED), right: [{ var: 'vars.gone' }, value(R3)] },
    { both: false, one: true, none: false },
  ],
  [
    'only null entries',
    { op: 'hasAny', left: field(RELATED), right: [{ var: 'vars.gone' }] },
    { both: false, one: false, none: false },
  ],
  [
    'not hasAny',
    { op: 'not', arg: { op: 'hasAny', left: field(RELATED), right: [value(R3)] } },
    { both: true, one: false, none: true },
  ],
  [
    'empty multiReference',
    { op: 'empty', arg: field(RELATED) },
    { both: false, one: false, none: true },
  ],
  [
    'hasAny on attachment',
    { op: 'hasAny', left: field(FILES), right: [value(F2)] },
    { both: false, one: true, none: false },
  ],
  [
    'hasAll on attachment',
    { op: 'hasAll', left: field(FILES), right: [value(F1), value(F2)] },
    { both: false, one: true, none: false },
  ],
  [
    'hasAll of one file',
    { op: 'hasAll', left: field(FILES), right: [value(F1)] },
    { both: true, one: true, none: false },
  ],
  ['empty attachment', { op: 'empty', arg: field(FILES) }, { both: false, one: false, none: true }],
];
const REFUSED: [name: string, root: object, reason: string][] = [
  [
    'eq on multiReference',
    { op: 'eq', left: field(RELATED), right: value(R1) },
    'operator_not_allowed',
  ],
  [
    'in on attachment',
    { op: 'in', left: field(FILES), right: [value(F1)] },
    'operator_not_allowed',
  ],
  [
    'hasAny with the list on the right',
    { op: 'hasAny', left: value(R1), right: [field(RELATED)] },
    'operator_not_allowed',
  ],
  [
    'hasAny on a text field',
    { op: 'hasAny', left: field(TEXT), right: [value('x')] },
    'operator_not_allowed',
  ],
  [
    'a field as an entry',
    { op: 'hasAny', left: field(RELATED), right: [field(FILES)] },
    'type_mismatch',
  ],
  [
    'a number entry',
    { op: 'hasAny', left: field(RELATED), right: [{ value: 1 }] },
    'type_mismatch',
  ],
];

const exprOf = (type: RecordTypeDef, root: object) =>
  parseExpr({
    v: 1,
    root: JSON.parse(
      JSON.stringify(root).replace(
        /"field":"([0-9a-f-]{36})"/g,
        (_m, ref: string) => `"field":"${local(type, ref)}"`,
      ),
    ),
  });
const valuesOf = (type: RecordTypeDef, values: Values): Values =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [local(type, k), v]));
const reason = (fn: () => unknown): string => {
  try {
    fn();
    return 'no error';
  } catch (e) {
    return e instanceof ExprError ? e.reason : String(e);
  }
};

describe.each(SCHEMA.types.map((t) => [t.storage, t] as const))('on %s storage', (_s, type) => {
  let tenant: TestTenant;
  let db: TenantDb;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    for (const [name, values] of Object.entries(ROWS)) {
      const row = await insertRawRecord(db, type.id, valuesOf(type, values), { schema: SCHEMA });
      ids[name] = row.id;
    }
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  const browser = (root: object, name: string) =>
    evaluate(
      exprOf(type, root),
      { type, row: { values: valuesOf(type, ROWS[name] as Values) } },
      SCOPE,
    );
  const sql = async (root: object, name: string) => {
    // Compiled inside the transaction: only there is the place of a type known (records.md §1.10).
    const rows = await db.read((tx) => {
      const { sql: text, params } = compileExpr(
        exprOf(type, root),
        (ref) => fieldSql(type, ref),
        SCOPE,
        { firstParam: 2 },
      );
      return tx.query(
        `select (${text}) is true as hit from ${tableOf(type)} r where r.id = $1::uuid`,
        [ids[name], ...params],
      );
    });
    return (rows as { hit: boolean }[]).map((r) => r.hit);
  };

  it.each(CASES)('%s: the browser and SQL agree', async (_n, root, expected) => {
    for (const [name, want] of Object.entries(expected)) {
      expect(browser(root, name), `browser, ${name}`).toBe(want);
      expect(await sql(root, name), `sql, ${name}`).toEqual([want]);
    }
  });

  it.each(REFUSED)('%s is refused in both', (_n, root, why) => {
    expect(reason(() => browser(root, 'both'))).toBe(why);
    const resolve = (ref: string) => fieldSql(type, ref);
    expect(reason(() => compileExpr(exprOf(type, root), resolve, SCOPE))).toBe(why);
  });
});
