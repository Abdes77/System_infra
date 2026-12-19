// Grouped and by-period totals under a read condition and under a policy with a hidden field
// (TK3.2, the non-blocking notes of autobuild/merge-checks/TK3.md; step T12DS03d). Own records
// only (`ownerId` equal to the user) limits the rows every group counts; a hidden number field
// written by hand (`hidden: [<field id>]`) is refused as a measure, as `groupBy` and in the filter
// exactly like a field that does not exist. The groups and sums of the visible measures are those
// computed in JavaScript from the visible rows only. The same entry from a tag rule is proven in
// `packages/permissions/test/totals-tags.test.ts`: the permissions package depends on this one, not the other way round.
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
  type AccessRule,
  createRecordStore,
  type ExprNode,
  type RecordStore,
  type RecordTypeDef,
  type TotalsQuery,
  type TypePolicy,
} from '../src/index.ts';
import { insertRawRecord, sampleSchema } from '../src/testing.ts';

const STORAGES = ['json', 'table'] as const;
const USER = newId();
const OTHER = newId();
const ALLOW: AccessRule = { allow: true };
const when = (root: ExprNode): AccessRule => ({ allow: true, when: { v: 1, root } });
const OWN = when({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } });
const CHOICES = ['todo', 'doing', 'done'];

interface Row {
  owner: string;
  choice: string | null;
  date: string;
  number: number;
  eur: number;
}
/** 120 rows: two thirds are USER's, the rest OTHER's with other values. */
const ROWS: Row[] = Array.from({ length: 120 }, (_, i) => {
  const mine = i % 3 !== 0;
  return {
    owner: mine ? USER : OTHER,
    choice: i % 10 === 0 ? null : (CHOICES[i % 3] as string),
    date: `2025-${String((i % 6) + (mine ? 1 : 7)).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`,
    number: mine ? (i % 5) + 1 : 500 + i,
    eur: mine ? i + 1 : 10_000 + i,
  };
});

const errorOf = (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );
const issuesIn = (e: unknown): unknown =>
  e instanceof ValidationError ? e.issues.map(({ path, code }) => ({ path, code })) : e;

describe.each(STORAGES)(
  'totals under a read condition and a hidden field, %s storage',
  (storage) => {
    let tenant: TestTenant;
    let db: TenantDb;
    let type: RecordTypeDef;

    const f = (key: string): string => {
      const field = type.fields.find((x) => x.key === key);
      if (!field) throw new Error(`no field ${key}`);
      return field.id;
    };
    const rule = (over: Partial<TypePolicy> = {}): TypePolicy => ({
      read: ALLOW,
      create: ALLOW,
      update: ALLOW,
      delete: ALLOW,
      hidden: [],
      readonly: [],
      ...over,
    });
    // `insertRawRecord` takes the values by field id.
    const byId = (values: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(values).map(([k, v]) => [f(k), v])) as never;
    const as = (over: Partial<TypePolicy>): RecordStore =>
      createRecordStore({
        db,
        schema: sampleSchema(),
        policy: { types: { [type.id]: rule(over) } } satisfies AccessPolicy,
        actor: { userId: USER, staffId: null, requestId: 'test.totals-access' },
      });

    beforeAll(async () => {
      tenant = await createTestTenant();
      db = getTenantDb(tenant.tenantId);
      const found = sampleSchema().types.find((t) => t.storage === storage);
      if (!found) throw new Error(`no ${storage} sample type`);
      type = found;
      for (let start = 0; start < ROWS.length; start += 10) {
        await Promise.all(
          ROWS.slice(start, start + 10).map((r) =>
            insertRawRecord(
              db,
              type.id,
              byId({
                ...(r.choice === null ? {} : { choice: r.choice }),
                date: r.date,
                number: r.number,
                money: { currency: 'EUR', amount: r.eur },
              }),
              { ownerId: r.owner },
            ),
          ),
        );
      }
    }, 60_000);
    afterAll(async () => {
      await purgeTenant(tenant.tenantId);
    });
    const groupsOf = (result: Awaited<ReturnType<RecordStore['totals']>>) =>
      new Map(result.groups.map((g) => [g.key, g.values]));
    /** Count, sum of `number` and sum of EUR money per key of the rows. */
    const expected = (rows: Row[], key: (r: Row) => string | null, withNumber: boolean) => {
      const out = new Map<string | null, [number, ...unknown[]]>();
      const keys = new Set(rows.map(key));
      for (const k of keys) {
        const own = rows.filter((r) => key(r) === k);
        const eur = own.reduce((n, r) => n + r.eur, 0);
        out.set(k, [
          own.length,
          ...(withNumber ? [own.reduce((n, r) => n + r.number, 0)] : []),
          [{ currency: 'EUR', amount: eur }],
        ]);
      }
      return out;
    };
    const month = (r: Row) => `${r.date.slice(0, 7)}-01`;

    const measuresWith = (): TotalsQuery['measures'] =>
      [
        { fn: 'count' },
        { fn: 'sum', field: f('number') },
        { fn: 'sum', field: f('money') },
      ] as TotalsQuery['measures'];
    const measuresWithout = (): TotalsQuery['measures'] =>
      [{ fn: 'count' }, { fn: 'sum', field: f('money') }] as TotalsQuery['measures'];

    it('counts and sums only the own records of a read condition, by choice and by month', async () => {
      const store = as({ read: OWN });
      const mine = ROWS.filter((r) => r.owner === USER);
      expect(mine.length).toBeLessThan(ROWS.length);
      const byChoice = await store.totals({
        typeId: type.id,
        groupBy: { field: f('choice') },
        measures: measuresWith(),
      });
      expect(groupsOf(byChoice)).toEqual(expected(mine, (r) => r.choice, true));
      const byMonth = await store.totals({
        typeId: type.id,
        groupBy: { field: f('date'), period: 'month' },
        measures: measuresWith(),
      });
      expect(groupsOf(byMonth)).toEqual(expected(mine, month, true));
      // Without the condition the same query counts the others' records as well.
      const all = await as({}).totals({
        typeId: type.id,
        groupBy: { field: f('date'), period: 'month' },
        measures: measuresWith(),
      });
      expect(groupsOf(all)).toEqual(expected(ROWS, month, true));
      expect(groupsOf(all)).not.toEqual(groupsOf(byMonth));
    });

    it('refuses a hidden number field as a measure, as groupBy and in the filter like an unknown one', async () => {
      const number = f('number');
      const unknown = newId();
      const store = as({ hidden: [number] });
      const queries = (id: string): TotalsQuery[] => [
        { typeId: type.id, measures: [{ fn: 'sum', field: id }] } as TotalsQuery,
        { typeId: type.id, measures: [{ fn: 'avg', field: id }] } as TotalsQuery,
        { typeId: type.id, groupBy: { field: id }, measures: [{ fn: 'count' }] } as TotalsQuery,
        {
          typeId: type.id,
          groupBy: { field: f('choice') },
          measures: [{ fn: 'count' }],
          filter: { v: 1, root: { op: 'gt', left: { field: id }, right: { value: 1 } } },
        } as TotalsQuery,
      ];
      const hidden = queries(number);
      const missing = queries(unknown);
      for (const [i, q] of hidden.entries()) {
        const got = await errorOf(() => store.totals(q));
        expect(got).toBeInstanceOf(ValidationError);
        expect(issuesIn(got)).toEqual(
          expect.arrayContaining([expect.objectContaining({ code: 'unknown_field' })]),
        );
        // The same refusal, path and code, as for a field that does not exist.
        expect(issuesIn(got)).toEqual(
          issuesIn(await errorOf(() => store.totals(missing[i] as TotalsQuery))),
        );
      }
      // The field is visible to a policy that does not hide it.
      await expect(as({}).totals(hidden[0] as TotalsQuery)).resolves.toBeDefined();
    });

    it('totals the visible measures of a policy that hides the number field', async () => {
      const store = as({ hidden: [f('number')] });
      const byChoice = await store.totals({
        typeId: type.id,
        groupBy: { field: f('choice') },
        measures: measuresWithout(),
      });
      expect(groupsOf(byChoice)).toEqual(expected(ROWS, (r) => r.choice, false));
      const byMonth = await store.totals({
        typeId: type.id,
        groupBy: { field: f('date'), period: 'month' },
        measures: measuresWithout(),
      });
      expect(groupsOf(byMonth)).toEqual(expected(ROWS, month, false));
    });

    it('applies the read condition and the hidden field together', async () => {
      const store = as({ read: OWN, hidden: [f('number')] });
      const mine = ROWS.filter((r) => r.owner === USER);
      const byChoice = await store.totals({
        typeId: type.id,
        groupBy: { field: f('choice') },
        measures: measuresWithout(),
      });
      expect(groupsOf(byChoice)).toEqual(expected(mine, (r) => r.choice, false));
      const byMonth = await store.totals({
        typeId: type.id,
        groupBy: { field: f('date'), period: 'month' },
        measures: measuresWithout(),
        filter: {
          v: 1,
          root: { op: 'eq', left: { field: f('choice') }, right: { value: 'todo' } },
        },
      });
      expect(groupsOf(byMonth)).toEqual(
        expected(
          mine.filter((r) => r.choice === 'todo'),
          month,
          false,
        ),
      );
      const refused = await errorOf(() =>
        store.totals({
          typeId: type.id,
          groupBy: { field: f('number') },
          measures: [{ fn: 'count' }],
        }),
      );
      expect(issuesIn(refused)).toEqual(
        expect.arrayContaining([expect.objectContaining({ code: 'unknown_field' })]),
      );
    });
  },
);
