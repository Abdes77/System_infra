// The tag half of the totals guards (TK3.2, step T12DS03d). `packages/records/test/totals-access
// .test.ts` writes a policy with a hidden number field by hand (`hidden: [<field id>]`); `@erp/
// records` cannot import this package, so here a role with a tag rule on that field, expanded
// with `expandTagRules` and built with `buildAccessPolicy`, must give the same `hidden` entry, and
// a grouped total through a store under that policy refuses the field like an unknown one.
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import {
  createRecordStore,
  type RecordTypeDef,
  type SchemaView,
  type TotalsQuery,
} from '@erp/records';
import { insertRawRecord, sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAccessPolicy, expandTagRules, type RoleDef } from '../src/index.ts';
import { actorOf, USER } from './contract/support.ts';

const STORAGES = ['json', 'table'] as const;
const ROLE_ID = '0190f312-0000-7000-8000-0000000000a1';

/** The sample schema with the tag `financial` on the `number` field of both types. */
const TAGGED: SchemaView = {
  types: sampleSchema().types.map((t) => ({
    ...t,
    fields: t.fields.map((f) => (f.key === 'number' ? { ...f, tags: ['financial'] } : f)),
  })),
};
const numberOf = (type: RecordTypeDef): string => {
  const field = type.fields.find((f) => f.key === 'number');
  if (!field) throw new Error('no number field');
  return field.id;
};
const fieldOf = (type: RecordTypeDef, key: string): string => {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};

const roleFor = (type: RecordTypeDef): RoleDef => ({
  id: ROLE_ID,
  grants: {},
  rules: {
    [type.id]: {
      read: { allow: true },
      create: { allow: true },
      update: { allow: true },
      delete: { allow: true },
    },
  },
  tagRules: { financial: 'hidden' },
});
const policyFor = (type: RecordTypeDef) =>
  buildAccessPolicy(expandTagRules([roleFor(type)], TAGGED), { id: USER });

describe.each(STORAGES)('a tag rule in a grouped total, %s storage', (storage) => {
  const type = TAGGED.types.find((t) => t.storage === storage) as RecordTypeDef;
  let tenant: TestTenant;
  let db: TenantDb;

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    for (const [choice, number] of [
      ['todo', 1],
      ['todo', 2],
      ['done', 4],
    ] as const) {
      await insertRawRecord(db, type.id, {
        [fieldOf(type, 'choice')]: choice,
        [numberOf(type)]: number,
      } as never);
    }
  }, 30_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('gives the hidden entry that the records test writes by hand', () => {
    const policy = policyFor(type);
    const entry = policy.types[type.id];
    // The hand-written entry of `packages/records/test/totals-access.test.ts`.
    expect(entry?.hidden).toEqual([numberOf(type)]);
    expect(entry?.readonly).toEqual([]);
    // Unexpanded, the role gives nothing at all (§1.4): the expansion is what hides the field.
    expect(buildAccessPolicy([roleFor(type)], { id: USER }).types[type.id]?.read).toEqual({
      allow: false,
    });
  });

  it('refuses the tagged field in a grouped total like an unknown field, and totals the rest', async () => {
    const store = createRecordStore({
      db,
      schema: TAGGED,
      policy: policyFor(type),
      actor: actorOf(USER),
    });
    const number = numberOf(type);
    const queries = (id: string): TotalsQuery[] => [
      {
        typeId: type.id,
        groupBy: { field: fieldOf(type, 'choice') },
        measures: [{ fn: 'sum', field: id }],
      } as TotalsQuery,
      { typeId: type.id, groupBy: { field: id }, measures: [{ fn: 'count' }] } as TotalsQuery,
    ];
    for (const [i, q] of queries(number).entries()) {
      const got = await store.totals(q).then(
        () => 'no error was thrown',
        (e: unknown) => e,
      );
      const want = await store.totals(queries(newId())[i] as TotalsQuery).then(
        () => 'no error was thrown',
        (e: unknown) => e,
      );
      expect(got).toBeInstanceOf(ValidationError);
      const shape = (e: unknown) =>
        (e as ValidationError).issues.map(({ path, code }) => ({ path, code }));
      expect(shape(got)).toEqual(shape(want));
      expect(shape(got)).toEqual([expect.objectContaining({ code: 'unknown_field' })]);
    }
    const counts = await store.totals({
      typeId: type.id,
      groupBy: { field: fieldOf(type, 'choice') },
      measures: [{ fn: 'count' }],
    });
    expect(new Map(counts.groups.map((g) => [g.key, g.values[0]]))).toEqual(
      new Map([
        ['todo', 2],
        ['done', 1],
      ]),
    );
  });
});
