// TS9BS07 (spec Q32.43): what T12D proved for totals over the records holds for stored ones. Two
// tenants stand side by side in the shared tables with the same type, the same definition, the same
// record ids and values and even the same rollup id, so nothing but the tenant tells their rows
// apart; the second has more records of its own. The expected totals are calculated here from the
// records of one tenant, for one caller. On both storage settings.
import type { TenantDb } from '@erp/db';
import { pollUntil, withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Money, TotalsResult, TypePolicy } from '../../src/index.ts';
import {
  A,
  ALLOW,
  aroundStored,
  B,
  COUNT,
  cond,
  eq,
  OWN,
  policyFor,
  type Query,
  refusalOf,
  served,
  storeOf,
  when,
} from './store-support.ts';
import {
  announce,
  buildAll,
  definition,
  idOf,
  inChange,
  putRecords,
  record,
  rollupOf,
  rowsOf,
  runPass,
  STORAGES,
  sampleType,
  startRollup,
  type TestRecord,
  testTenants,
} from './support.ts';

const CHOICES = ['todo', 'doing', 'done'];
const PEOPLE = [A, B, null];

/** The record of a number, with every field missing in some. */
const recordAt = (i: number): TestRecord =>
  record(
    {
      ...(i % 7 === 0 ? {} : { choice: CHOICES[i % 3] }),
      ...(i % 5 === 0 ? {} : { date: `2026-0${(i % 4) + 1}-1${i % 9}` }),
      ...(i % 11 === 0 ? {} : { number: i }),
      ...(i % 6 === 0 ? {} : { money: { amount: 100 + i, currency: i % 4 ? 'EUR' : 'USD' } }),
    },
    { system: { owner_id: PEOPLE[i % 3 === 0 ? i % 2 : i % 5 === 1 ? 2 : (i + 1) % 2] } },
  );

/** Count, sum of the number and sum of the money per group, by hand, in the order of the store. */
function totalsOf(records: readonly TestRecord[], by: 'choice' | 'month'): TotalsResult {
  const groups = new Map<string | null, { n: number; sum: number; money: Map<string, number> }>();
  for (const { values } of records) {
    const date = values.date as string | undefined;
    const month = date === undefined ? undefined : `${date.slice(0, 7)}-01`;
    const key = (by === 'choice' ? (values.choice as string | undefined) : month) ?? null;
    const g = groups.get(key) ?? { n: 0, sum: 0, money: new Map() };
    groups.set(key, g);
    g.n += 1;
    g.sum += (values.number as number | undefined) ?? 0;
    const money = values.money as Money | undefined;
    if (money) g.money.set(money.currency, (g.money.get(money.currency) ?? 0) + money.amount);
  }
  const place = (key: string | null) =>
    key === null ? '~' : by === 'choice' ? String(CHOICES.indexOf(key)) : key;
  return {
    groups: [...groups]
      .sort(([a], [b]) => (place(a) < place(b) ? -1 : 1))
      .map(([key, g]) => ({
        key,
        values: [
          g.n,
          g.sum,
          [...g.money].sort().map(([currency, amount]) => ({ currency, amount })),
        ],
      })),
    truncated: false,
  };
}

interface PlanNode {
  'Node Type': string;
  'Relation Name'?: string;
  'Parallel Aware'?: boolean;
  'Workers Planned'?: number;
  'Workers Launched'?: number;
  Plans?: PlanNode[];
}
const nodesOf = (node: PlanNode): PlanNode[] => [node, ...(node.Plans ?? []).flatMap(nodesOf)];

/**
 * `db` whose statement over the stored rows reads the whole shared table with parallel workers, the
 * leader taking no part; the nodes of its plan as it ran go to `plans` before it answers. Only a
 * row costs anything, so that workers pay off as soon as the planner expects rows at all; that it
 * does is what `countStoredRows` sees to.
 */
const withWorkers = (db: TenantDb, plans: PlanNode[][]): TenantDb =>
  aroundStored(db, async (tx, run, { text, params }) => {
    await tx.query(
      `select set_config('enable_indexscan', 'off', true), ` +
        `set_config('enable_indexonlyscan', 'off', true), ` +
        `set_config('enable_bitmapscan', 'off', true), ` +
        `set_config('cpu_tuple_cost', '100', true), ` +
        `set_config('seq_page_cost', '0', true), ` +
        `set_config('min_parallel_table_scan_size', '0', true), ` +
        `set_config('parallel_setup_cost', '0', true), ` +
        `set_config('parallel_tuple_cost', '0', true), ` +
        `set_config('parallel_leader_participation', 'off', true)`,
    );
    const [row] = await tx.query<{ 'QUERY PLAN': { Plan: PlanNode }[] }>(
      `explain (analyze, format json) ${text}`,
      params,
    );
    const [plan] = row?.['QUERY PLAN'] ?? [];
    if (!plan) throw new Error('no plan');
    plans.push(nodesOf(plan.Plan));
    return run();
  });

/**
 * Has the planner's statistics of the shared table taken now, as its owner. Other test files fill
 * and empty the table: statistics taken while it had pages and no rows (`reltuples` 0) make the
 * planner expect none however many were written since, and then no setting makes it choose workers,
 * which share out nothing. Taken once the rows of this file are committed they count those, and so
 * do any that a neighbour or autovacuum takes later, for as long as the rows stand.
 */
const countStoredRows = (): Promise<unknown> =>
  withConn('migrator', 'tenant', (c) => c.query('analyze tenant.totals_rollup_rows'));

describe.each(STORAGES)('stored totals beside those of another tenant, %s storage', (storage) => {
  const type = sampleType(storage);
  const f = (key: string) => idOf(type, key);
  const measures: Query['measures'] = [
    { fn: 'count' },
    { fn: 'sum', field: f('number') },
    { fn: 'sum', field: f('money') },
  ];
  const QUERIES = [
    ['choice', { measures, groupBy: { field: f('choice') } }],
    ['month', { measures, groupBy: { field: f('date'), period: 'month' } }],
  ] as const;
  const def = definition(type, {
    dateField: f('date'),
    grain: 'day',
    dims: ['ownerId', f('choice')],
    measures: [f('number'), f('money')],
  });

  const shared = Array.from({ length: 60 }, (_, i) => recordAt(i));
  const own = {
    first: [...shared],
    second: [...shared, ...Array.from({ length: 30 }, (_, i) => recordAt(i + 60))],
  };
  const dbs = {} as Record<'first' | 'second', TenantDb>;
  let rollupId: string;
  const tenantDb = testTenants();

  beforeAll(async () => {
    dbs.first = await tenantDb();
    dbs.second = await tenantDb();
    for (const name of ['first', 'second'] as const) {
      const db = dbs[name];
      await putRecords(db, type, own[name]);
      const id = await startRollup(db, def);
      if (name === 'first') rollupId = id;
      else {
        await inChange(db, (tx) =>
          tx.query(
            'update tenant.totals_rollups set id = $3::uuid where tenant_id = $1::uuid and id = $2::uuid',
            [tx.tenantId, id, rollupId],
          ),
        );
      }
      await buildAll(db, rollupId, type);
      const { state, memberCount } = await rollupOf(db, rollupId);
      expect([state, memberCount]).toEqual(['live', own[name].length]);
    }
    await countStoredRows();
  });

  const NAMES = ['first', 'second'] as const;

  it.each(NAMES)(
    'QT12D-TK3.1: grouped and by period with parallel workers launched, the %s tenant gets the sums and counts of its own records alone',
    async (name) => {
      for (const [by, q] of QUERIES) {
        const expected = totalsOf(own[name], by);
        expect(expected.groups.length).toBeGreaterThan(3);
        // Other test files may hold every worker of the server for a moment: each answer must be
        // right, and one of them must have had workers.
        await pollUntil(async () => {
          const plans: PlanNode[][] = [];
          const db = withWorkers(dbs[name], plans);
          const { computedAt, ...result } = await storeOf(db, type, { rollups: true }).totals({
            typeId: type.id,
            ...q,
          });
          expect(computedAt).toBeDefined();
          expect(result).toEqual(expected);
          expect(plans).toHaveLength(1);
          const nodes = plans[0] as PlanNode[];
          const scans = nodes.filter((n) => n['Relation Name'] === 'totals_rollup_rows');
          expect(scans.map((n) => [n['Node Type'], n['Parallel Aware']])).toEqual([
            ['Seq Scan', true],
          ]);
          expect(nodes.some((n) => (n['Workers Planned'] ?? 0) >= 1)).toBe(true);
          return nodes.some((n) => (n['Workers Launched'] ?? 0) >= 1);
        }, 60_000);
        expect(await served(dbs[name], type, q)).toEqual(expected);
      }
    },
    120_000,
  );

  it('QT12D-TK3.1: a pass of one tenant over a record id both have leaves the rows of the other as they are', async () => {
    const before = await rowsOf(dbs.first, rollupId);
    const [, victim] = own.second as [TestRecord, TestRecord];
    const changed = { ...victim, values: { choice: 'done', number: 1000 }, version: 2 };
    await putRecords(dbs.second, type, [changed]);
    await announce(dbs.second, type, [victim.id]);
    expect(await runPass(dbs.second, rollupId, type)).toBe(1);
    own.second = own.second.map((r) => (r.id === victim.id ? changed : r));
    expect(await rowsOf(dbs.first, rollupId)).toEqual(before);
    for (const name of NAMES) {
      for (const [by, q] of QUERIES) {
        expect(await served(dbs[name], type, q)).toEqual(totalsOf(own[name], by));
      }
    }
  });

  describe('under a read condition and with a hidden field', () => {
    const readers = (over: Partial<TypePolicy>) => ({ policy: policyFor(type, over) });
    const ownedBy = (user: string, name: 'first' | 'second') =>
      own[name].filter((r) => r.system?.owner_id === user);

    it('QT12D-TK3.2: grouped and by period, each person of each tenant gets the groups and sums of their own records', async () => {
      const seen = new Set<string>();
      for (const name of NAMES) {
        for (const user of [A, B]) {
          const mine = ownedBy(user, name);
          expect(mine.length).toBeGreaterThan(10);
          for (const [by, q] of QUERIES) {
            const got = await served(dbs[name], type, q, { ...readers({ read: when(OWN) }), user });
            expect(got).toEqual(totalsOf(mine, by));
            seen.add(JSON.stringify(got));
          }
        }
      }
      // Four people with other records each: no two answers are alike.
      expect(seen.size).toBe(8);
    });

    it('QT12D-TK3.2: a hidden field is refused as measure and as grouping, and the rest is that of the records the caller may read', async () => {
      const db = dbs.first;
      const mine = ownedBy(A, 'first');
      const [[, byChoice], [, byMonth]] = QUERIES;
      const refused = async (hidden: string, path: string, q: Query) => {
        const deps = { ...readers({ read: when(OWN), hidden: [f(hidden)] }), user: A };
        const query = { typeId: type.id, ...q };
        const given = await refusalOf(() =>
          storeOf(db, type, { ...deps, rollups: true, explainTotals: true }).totals(query),
        );
        expect(given).toMatchObject({ issues: [{ path, code: 'unknown_field' }] });
        expect(given).toEqual(await refusalOf(() => storeOf(db, type, deps).totals(query)));
        return deps;
      };

      // The sums without the hidden number: the count and the money of the same groups.
      const noNumber = await refused('number', 'measures', byChoice);
      await refused('number', 'measures', byMonth);
      const visible = measures.filter((m) => m.fn === 'count' || m.field !== f('number'));
      for (const [by, q] of QUERIES) {
        const { groups, truncated } = totalsOf(mine, by);
        const rest = groups.map(({ key, values: [n, , money] }) => ({ key, values: [n, money] }));
        const got = await served(db, type, { ...q, measures: visible }, noNumber);
        expect(got).toEqual({ groups: rest, truncated });
      }
      await refused('money', 'measures', byMonth);

      const noChoice = await refused('choice', 'groupBy', byChoice);
      expect(await served(db, type, byMonth, noChoice)).toEqual(totalsOf(mine, 'month'));
      const noDate = await refused('date', 'groupBy', byMonth);
      expect(await served(db, type, byChoice, noDate)).toEqual(totalsOf(mine, 'choice'));

      // A rule on a field that it hides: its records alone, and the field stays refused.
      const todo = { read: when(eq(f('choice'), 'todo')), hidden: [f('choice')] };
      const ofTodo = shared.filter((r) => r.values.choice === 'todo');
      expect(await served(db, type, byMonth, readers(todo))).toEqual(totalsOf(ofTodo, 'month'));
      const filter = cond(eq(f('choice'), 'done'));
      for (const [path, q] of [
        ['groupBy', byChoice],
        ['filter', { ...COUNT, filter }],
      ] as const) {
        const store = storeOf(db, type, { ...readers(todo), rollups: true });
        expect(await refusalOf(() => store.totals({ typeId: type.id, ...q }))).toMatchObject({
          issues: [{ path, code: 'unknown_field' }],
        });
      }
      // Nobody's rule hides anything from the one who may read all.
      expect(await served(db, type, byChoice, readers({ read: ALLOW }))).toEqual(
        totalsOf(shared, 'choice'),
      );
    });
  });
});
