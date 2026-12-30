// A field `in` constants compiles to one `= any` array test, its array a scalar subquery from
// `SHARED_LIST_MIN` constants (T12C CI repair, docs/DECISIONS.md). This proves, for every field
// type `in` applies to (records.md §2.1: text, email, phone, url, choice, number, date, dateTime,
// reference, user, orgUnit and the system fields) on both storage settings, that the node, and
// `not` of it, holds on exactly the rows the `or` of one equality per entry holds on (the form
// before the repair, and the meaning of §4.4), that the browser `evaluate` agrees, and that both
// bind the same parameters in the same order (§4.7). Lists cover two entries, duplicates, null
// entries, a null field value, none equal, below and from `SHARED_LIST_MIN`, and a field entry.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type Expr,
  FIELD_TYPES,
  type FieldClass,
  type FieldTypeKey,
  type RecordTypeDef,
  type SchemaView,
  type Scope,
  SYSTEM_FIELDS,
} from '../../src/contract.ts';
import { evaluate, parseExpr } from '../../src/expr/index.ts';
import { compileExpr, SHARED_LIST_MIN } from '../../src/sql/compile.ts';
import { fieldSql } from '../../src/sql/field-sql.ts';
import { insertRawRecord, sampleSchema } from '../../src/testing.ts';
import table from '../contract/expr-cases.json';
import { STORAGES, tableOf } from '../contract/support.ts';

const uuid = (n: number) => `0190a5e0-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
/** An `orgUnit` and a `legalEntity` field on each sample type (the sample schema has neither). */
const ORG = (i: number) => uuid(0x6a1 + 0x100 * i);
const ENTITY = (i: number) => uuid(0x6a2 + 0x100 * i);
const UNITS = [uuid(0xc01), uuid(0xc02)];
const ENTITIES = [uuid(0xc11), uuid(0xc12)];
/** The values of the added fields, by field key and record name. */
const ADDED_VALUES: Record<string, Record<string, string>> = {
  org_unit: { full: UNITS[0] as string, other: UNITS[1] as string },
  legal_entity: { full: ENTITIES[0] as string, other: ENTITIES[1] as string },
};

const SCHEMA: SchemaView = {
  types: sampleSchema().types.map((t, i) => ({
    ...t,
    fields: [
      ...t.fields,
      { id: ORG(i), key: 'org_unit', type: 'orgUnit' as FieldTypeKey },
      { id: ENTITY(i), key: 'legal_entity', type: 'legalEntity' as FieldTypeKey },
    ],
  })),
};
type Spec = { id: string; values: Record<string, unknown> } & Record<string, unknown>;
const RECORDS = table.records as unknown as Record<string, Spec>;
const SCOPE: Scope = { user: { id: null }, now: '2026-03-15T12:00:00.000Z', page: { gone: null } };

/** `n` distinct values of the class that no sample record holds. */
function fillers(cls: FieldClass, n: number): unknown[] {
  return Array.from({ length: n }, (_, i) => {
    const t = Date.UTC(2001, 0, 1) + i * 86_400_000;
    switch (cls) {
      case 'number':
        return 1000 + i + 0.25;
      case 'date':
        return new Date(t).toISOString().slice(0, 10);
      case 'dateTime':
        return new Date(t + 1).toISOString();
      case 'id':
        return uuid(0xd000 + i);
      default:
        return `none-${i}`;
    }
  });
}

describe.each(STORAGES)(
  'a field in constants means the or of its equalities, %s storage',
  (storage) => {
    const index = storage === 'json' ? 0 : 1;
    const type = SCHEMA.types[index] as RecordTypeDef;
    let tenant: TestTenant;
    let db: TenantDb;
    const idOf: Record<string, string> = {};

    const valuesOf = (name: string) => {
      const spec = RECORDS[name] as Spec;
      const byId: Record<string, unknown> = {};
      for (const f of type.fields) {
        const added = ADDED_VALUES[f.key];
        const v = added ? added[name] : spec.values[f.key];
        if (v !== undefined) byId[f.id] = v;
      }
      return byId;
    };

    /** Field ref (id or system name) and the values the sample records hold in it. */
    const fields: { ref: string; ft: FieldTypeKey; held: unknown[] }[] = [];
    for (const f of type.fields) {
      if (!FIELD_TYPES[f.type].ops.includes('in')) continue;
      const held = Object.keys(RECORDS)
        .map((n) => valuesOf(n)[f.id])
        .filter((v) => v !== undefined);
      fields.push({ ref: f.id, ft: f.type, held });
    }
    for (const [name, s] of Object.entries(SYSTEM_FIELDS)) {
      const held = Object.values(RECORDS)
        .map((r) => r[name])
        .filter((v) => v !== null && v !== undefined);
      fields.push({ ref: name, ft: s.type, held });
    }

    it('covers every field type in applies to, the system fields and orgUnit and legalEntity included', () => {
      const types = new Set(fields.map((f) => f.ft));
      for (const ft of Object.keys(FIELD_TYPES) as FieldTypeKey[]) {
        expect(types.has(ft), ft).toBe(FIELD_TYPES[ft].ops.includes('in'));
      }
      expect(fields.filter((f) => !f.ref.includes('-')).map((f) => f.ref)).toEqual(
        Object.keys(SYSTEM_FIELDS),
      );
    });

    beforeAll(async () => {
      tenant = await createTestTenant();
      db = getTenantDb(tenant.tenantId);
      for (const [name, spec] of Object.entries(RECORDS)) {
        const { values: _values, ...system } = spec;
        // biome-ignore lint/suspicious/noExplicitAny: the raw row options of the frozen sample
        const row = await insertRawRecord(db, type.id, valuesOf(name) as any, {
          ...(system as object),
          schema: SCHEMA,
        });
        idOf[name] = row.id;
      }
    });
    afterAll(async () => {
      await purgeTenant(tenant.tenantId);
    });

    /** The ids of the sample rows `expr` holds on, run as SQL. */
    const rowsSql = async (expr: Expr) => {
      // Compiled inside the transaction: only there is the place of a type known (records.md §1.10).
      const { found, sql, params } = await db.read(async (tx) => {
        const compiled = compileExpr(expr, (ref) => fieldSql(type, ref), SCOPE, { firstParam: 2 });
        const rows = await tx.query<{ id: string }>(
          `select r.id from ${tableOf(type)} r where r.type_id = $1::uuid and ${compiled.sql}`,
          [type.id, ...compiled.params],
        );
        return { found: rows, ...compiled };
      });
      return { names: namesOf(found.map((r) => r.id)), sql, params };
    };
    const namesOf = (ids: string[]) =>
      Object.keys(idOf)
        .filter((n) => ids.includes(idOf[n] as string))
        .sort();
    /** The names of the sample rows `expr` holds on, evaluated in the browser module. */
    const rowsJs = (expr: Expr) =>
      Object.keys(RECORDS)
        .filter((name) => {
          const { values: _v, ...system } = RECORDS[name] as Spec;
          const row = { ...system, typeId: type.id, values: valuesOf(name) };
          // biome-ignore lint/suspicious/noExplicitAny: the record shape `evaluate` reads
          return evaluate(expr, { type, row } as any, SCOPE);
        })
        .sort();

    it.each(fields.map((f) => [f.ft, f.ref, f] as const))(
      'a %s field (%s): the same rows and the same negation for every list shape',
      async (_ft, _ref, { ref, ft, held }) => {
        let compared = 0;
        const cls = FIELD_TYPES[ft].class;
        const extra = cls === 'text' ? ['acme gmbh', 'ärger im büro', ' Acme GmbH', ''] : [];
        const v = (x: unknown) => ({ value: x });
        const gone = { var: 'page.gone' };
        const fill = (n: number) => fillers(cls, n).map(v);
        const lists: [string, object[]][] = [
          ['two held', held.slice(0, 2).map(v)],
          ['first held twice, a null', [v(held[0]), gone, v(held[0])]],
          ['none held', fill(2)],
          ['text that differs only in case or spaces', extra.map(v)],
          ['below the shared form', [...fill(SHARED_LIST_MIN - 2), gone, v(held.at(-1))]],
          ['at the shared form', [v(held[0]), ...fill(SHARED_LIST_MIN - 1), gone]],
          ['beyond, duplicated', [...fill(SHARED_LIST_MIN + 20), v(held.at(-1)), v(held.at(-1))]],
          ['beyond, none held', fill(SHARED_LIST_MIN + 1)],
          ['a field entry beside constants', [v(held[0]), { field: ref }, ...fill(2)]],
          ['a field entry beside many', [...fill(SHARED_LIST_MIN), { field: ref }]],
          ['one constant and nulls', [gone, v(held[0]), gone]],
        ];
        for (const [shape, entries] of lists) {
          if (entries.length === 0 || entries.some((e) => 'value' in e && e.value === undefined))
            continue;
          const left = { field: ref };
          const inNode = { op: 'in', left, right: entries };
          // An `or` takes at most 100 arguments (§4.1): the equalities in `or`s of 50 under one `or`.
          const eqs = entries.map((e) => ({ op: 'eq', left, right: e }));
          const chunks = Array.from({ length: Math.ceil(eqs.length / 50) }, (_, i) =>
            eqs.slice(i * 50, i * 50 + 50),
          );
          const orNode = { op: 'or', args: chunks.map((args) => ({ op: 'or', args })) };
          for (const negate of [false, true]) {
            const wrap = (n: object) =>
              parseExpr({ v: 1, root: negate ? { op: 'not', arg: n } : n });
            const label = `${storage} ${ft} ${ref} ${shape}${negate ? ' (not)' : ''}`;
            const got = await rowsSql(wrap(inNode));
            const want = await rowsSql(wrap(orNode));
            expect(got.names, label).toEqual(want.names);
            expect(got.names, label).toEqual(rowsJs(wrap(inNode)));
            // §4.7: the same parameters, one per non-null constant, in the order of the entries.
            expect(got.params, label).toEqual(want.params);
            const shared = entries.filter((e) => 'value' in e).length >= SHARED_LIST_MIN;
            expect(got.sql.includes('(select array['), label).toBe(shared);
            compared++;
          }
        }
        expect(compared).toBeGreaterThanOrEqual(14);
      },
      30_000,
    );
  },
);
