// T10BS09, property 1 of the review list of design part 10, section 5 (T10B): `thenBy` goes
// through the same policy and `fieldSql` path as `groupBy`.
// - A role whose read condition limits rows gets from one `thenBy` total exactly the pairs of the
//   equivalent queries: for each key of the single-level total by `groupBy`, the single-level total
//   by the `thenBy` field filtered to that key. Both go through the same read condition, so a pair
//   can never count a row the role does not read; the pairs are also those of the same total
//   with the read condition written as a filter, by a caller who reads every row.
// - A `thenBy` field the role hides and a field of another type are both `unknown_field`, and
//   the two refusals cannot be told apart (same error class, message and issues).
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  type AccessRule,
  createRecordStore,
  type Expr,
  type ExprNode,
  type RecordStore,
  type RecordTypeDef,
  type TotalsGroup,
  type TotalsQuery,
  type TypePolicy,
} from '../src/index.ts';
import { systemPolicy } from '../src/system.ts';
import { insertRawRecord, sampleSchema } from '../src/testing.ts';

const STORAGES = ['json', 'table'] as const;
const USER = newId();
const OTHER = newId();
const actor = { userId: USER, staffId: null, requestId: 'test.totals-then-by-policy' };
const ALLOW: AccessRule = { allow: true };

function sampleType(storage: (typeof STORAGES)[number]): RecordTypeDef {
  const type = sampleSchema().types.find((t) => t.storage === storage);
  if (!type) throw new Error(`no ${storage} sample type`);
  return type;
}
const idOf = (type: RecordTypeDef, key: string): string => {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
const byId = (type: RecordTypeDef, values: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [idOf(type, k), v])) as never;

const eur = (amount: number) => ({ currency: 'EUR', amount });

/** The error `run` rejects with, as plain data: class, message and issues. */
async function refusalOf(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (e) {
    if (e instanceof ValidationError) {
      return { name: e.name, message: e.message, issues: e.issues };
    }
    return e;
  }
  return 'no error was thrown';
}

// Rows of two owners: the read condition `ownerId = user.id` keeps those of USER only, and the
// condition `choice = todo` keeps another set. Every pair below has rows of both kinds.
const ROWS: { owner: string; values: Record<string, unknown> }[] = [
  { owner: USER, values: { choice: 'todo', text: 'apple', number: 1, money: eur(10) } },
  { owner: OTHER, values: { choice: 'todo', text: 'apple', number: 100, money: eur(1000) } },
  { owner: USER, values: { choice: 'todo', text: 'Banana', number: 2, money: eur(20) } },
  { owner: OTHER, values: { choice: 'done', text: 'Banana', number: 200, money: eur(2000) } },
  { owner: USER, values: { choice: 'done', text: 'cherry', number: 3 } },
  { owner: OTHER, values: { choice: 'done', text: 'cherry', number: 300 } },
  { owner: USER, values: { text: 'apple', number: 4, money: eur(40) } },
  { owner: OTHER, values: { text: 'apple', number: 400 } },
  { owner: USER, values: { choice: 'doing', number: 5 } },
  { owner: OTHER, values: { choice: 'doing', number: 500, money: eur(5000) } },
  { owner: OTHER, values: { choice: 'todo', number: 600 } },
];

describe.each(STORAGES)('thenBy through the policy of groupBy on %s storage', (storage) => {
  let tenant: TestTenant;
  let db: TenantDb;
  let system: RecordStore;
  const type = sampleType(storage);
  const other = sampleType(storage === 'json' ? 'table' : 'json');
  const f = (key: string) => idOf(type, key);
  const measures = [
    { fn: 'count' },
    { fn: 'sum', field: f('number') },
    { fn: 'avg', field: f('number') },
    { fn: 'sum', field: f('money') },
  ] as TotalsQuery['measures'];
  const rule = (over: Partial<TypePolicy> = {}): TypePolicy => ({
    read: ALLOW,
    create: ALLOW,
    update: ALLOW,
    delete: ALLOW,
    hidden: [],
    readonly: [],
    ...over,
  });
  const as = (policy: AccessPolicy): RecordStore =>
    createRecordStore({ db, schema: sampleSchema(), policy, actor });
  const when = (root: ExprNode): AccessRule => ({ allow: true, when: { v: 1, root } });
  const ownOnly: ExprNode = { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } };
  const todoOnly: ExprNode = { op: 'eq', left: { field: f('choice') }, right: { value: 'todo' } };
  const conditions: [string, ExprNode][] = [
    ['ownerId = user.id', ownOnly],
    ['choice = todo', todoOnly],
  ];

  /** The filter that keeps the rows whose `field` is `key` (empty for null). */
  const keyFilter = (field: string, key: TotalsGroup['key']): Expr => ({
    v: 1,
    root:
      key === null
        ? { op: 'empty', arg: { field } }
        : ({ op: 'eq', left: { field }, right: { value: key } } as ExprNode),
  });

  /** The pairs of the equivalent single-level queries, in the order of `key`, then `key2`. */
  async function equivalentPairs(store: RecordStore, first: string, second: string) {
    const outer = await store.totals({ typeId: type.id, measures, groupBy: { field: first } });
    expect(outer.truncated).toBe(false);
    const pairs: TotalsGroup[] = [];
    for (const g of outer.groups) {
      const inner = await store.totals({
        typeId: type.id,
        measures,
        filter: keyFilter(first, g.key),
        groupBy: { field: second },
      });
      for (const h of inner.groups) pairs.push({ key: g.key, key2: h.key, values: h.values });
    }
    return pairs;
  }

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    for (const row of ROWS) {
      await insertRawRecord(db, type.id, byId(type, row.values), { ownerId: row.owner });
    }
    system = createRecordStore({ db, schema: sampleSchema(), policy: systemPolicy(), actor });
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  describe.each(conditions)('a role that reads only rows with %s', (_, condition) => {
    const policy = (): AccessPolicy => ({ types: { [type.id]: rule({ read: when(condition) }) } });

    it.each([
      ['choice', 'text'],
      ['text', 'choice'],
      ['text', 'number'],
    ])('gets from groupBy %s thenBy %s the pairs of the equivalent queries', async (a, b) => {
      const limited = as(policy());
      const paired = await limited.totals({
        typeId: type.id,
        measures,
        groupBy: { field: f(a) },
        thenBy: { field: f(b) },
      });
      expect(paired.truncated).toBe(false);
      const pairs = await equivalentPairs(limited, f(a), f(b));
      expect(pairs.length).toBeGreaterThan(1);
      expect(paired.groups).toEqual(pairs);

      // The same pairs as the read condition written as a filter, read by a caller of every row.
      const filtered = await system.totals({
        typeId: type.id,
        measures,
        filter: { v: 1, root: condition },
        groupBy: { field: f(a) },
        thenBy: { field: f(b) },
      });
      expect(paired.groups).toEqual(filtered.groups);
      // And not those of every row: the condition really removed rows from the pairs.
      const all = await system.totals({
        typeId: type.id,
        measures,
        groupBy: { field: f(a) },
        thenBy: { field: f(b) },
      });
      const counted = (groups: TotalsGroup[]) =>
        groups.reduce((n, g) => n + Number(g.values[0]), 0);
      expect(counted(paired.groups)).toBeLessThan(counted(all.groups));
    });
  });

  it('a thenBy field the role hides and a field of another type are the same unknown_field', async () => {
    const hiding = as({
      types: { [type.id]: rule({ read: when(ownOnly), hidden: [f('text')] }) },
    });
    const by = { typeId: type.id, measures, groupBy: { field: f('choice') } };
    const hidden = await refusalOf(() => hiding.totals({ ...by, thenBy: { field: f('text') } }));
    const ofOther = await refusalOf(() =>
      hiding.totals({ ...by, thenBy: { field: idOf(other, 'text') } }),
    );
    const unknown = await refusalOf(() => hiding.totals({ ...by, thenBy: { field: newId() } }));
    expect(hidden).toMatchObject({
      name: 'ValidationError',
      issues: [{ path: 'thenBy', code: 'unknown_field' }],
    });
    // Indistinguishable: class, message and issues are the same.
    expect(ofOther).toEqual(hidden);
    expect(unknown).toEqual(hidden);
    // The same holds for groupBy, which shares the path: hidden and other-type alike.
    const hiddenGroup = await refusalOf(() =>
      hiding.totals({ typeId: type.id, measures, groupBy: { field: f('text') } }),
    );
    const otherGroup = await refusalOf(() =>
      hiding.totals({ typeId: type.id, measures, groupBy: { field: idOf(other, 'text') } }),
    );
    expect(hiddenGroup).toMatchObject({ issues: [{ path: 'groupBy', code: 'unknown_field' }] });
    expect(otherGroup).toEqual(hiddenGroup);
    // Control: the field is a valid thenBy for a role that sees it, under the same condition.
    const seeing = as({ types: { [type.id]: rule({ read: when(ownOnly) }) } });
    expect(
      (await seeing.totals({ ...by, thenBy: { field: f('text') } })).groups.length,
    ).toBeGreaterThan(1);
  });

  it('a hidden measure field under thenBy is unknown_field like one under groupBy only', async () => {
    const hiding = as({ types: { [type.id]: rule({ hidden: [f('number')] }) } });
    const sumOfNumber = [{ fn: 'sum', field: f('number') }] as TotalsQuery['measures'];
    const single = await refusalOf(() =>
      hiding.totals({ typeId: type.id, measures: sumOfNumber, groupBy: { field: f('choice') } }),
    );
    const paired = await refusalOf(() =>
      hiding.totals({
        typeId: type.id,
        measures: sumOfNumber,
        groupBy: { field: f('choice') },
        thenBy: { field: f('text') },
      }),
    );
    expect(single).toMatchObject({ name: 'ValidationError' });
    expect(paired).toEqual(single);
  });
});
