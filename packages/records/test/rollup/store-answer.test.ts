// TS9BS06: the public `store.totals` of a store created with `rollups` (docs/design/part-32.md 2.4,
// 2.10, 2.12; permissions.md §5.2). Every answer is compared with that of a store without the option:
// from stored totals (`computedAt`) exactly when the caller's own read rule and filter reduce to what
// is stored, every field is visible and the rollup can be relied on; computed live, unchanged, in
// every other case. A save, a rule and a formula never read a stored total. On the real database and
// on both storage settings (`pnpm test:legacy` runs the legacy layout).
import { bumpFeedEpoch, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import * as formulaServer from '../../src/formula/server.ts';
import * as publicEntry from '../../src/index.ts';
import {
  type AccessPolicy,
  type AccessRule,
  createRecordStore,
  createTotalsMemory,
  type FieldDef,
  ForbiddenError,
  NotFoundError,
  QueryLimitError,
  type RecordTypeDef,
  resetGuardLimits,
  type SchemaView,
  setGuardLimits,
  type TotalsMemory,
  type TotalsOptions,
  type TotalsQuery,
  type TotalsResult,
  type TypePolicy,
} from '../../src/index.ts';
import { TOTALS_PLAN_FROM } from '../../src/rollup/index.ts';
import { actionAccess } from '../../src/store/actions.ts';
import { computeJobValues } from '../../src/store/computed.ts';
import { readAccess, type StoreContext, tableOf } from '../../src/store/get.ts';
import { rollupsOf } from '../../src/store/rollup/directory.ts';
import * as maintenance from '../../src/store/rollup/index.ts';
import { setRollupState } from '../../src/store/rollup/index.ts';
import { totals } from '../../src/store/totals.ts';
import { systemPolicy } from '../../src/system.ts';
import { contextOf, recordingDb, textQueries, textsOf } from '../totals/support.ts';
import {
  A,
  ALLOW,
  aroundStored,
  B,
  both,
  COUNT,
  cond,
  countOf,
  type Deps,
  eq,
  lines,
  OWN,
  op,
  policyFor,
  type Query,
  refusalOf,
  served,
  storeOf,
  wentLive,
  when,
} from './store-support.ts';
import {
  buildAll,
  byId,
  definition,
  horizonPast,
  idOf,
  inChange,
  putRecords,
  record,
  rollupOf,
  runPass,
  STORAGES,
  type Storage,
  sampleType,
  startRollup,
  type TestRecord,
  testTenants,
} from './support.ts';

const tenantDb = testTenants();
const eur = (amount: number) => ({ amount, currency: 'EUR' });

// ---------- types ----------

/** The sample type whose `reference` points at the type itself. */
function typeOf(storage: Storage): RecordTypeDef {
  const type = sampleType(storage);
  const fields = type.fields.map(
    (x): FieldDef => (x.key === 'reference' ? { ...x, targetTypeId: type.id } : x),
  );
  return { ...type, fields };
}

/** `type` with fields computed by a formula, as its own `save`, `job` and `read` fields, and rules. */
function withFormulas(type: RecordTypeDef, checks: string[] = []): RecordTypeDef {
  const more: [string, string, boolean][] = [
    ['twice', 'number * 2', false],
    ['kids', `COUNT(${type.key})`, true],
    ['kids_now', `COUNT(${type.key})`, false],
    ['least', `MIN(${type.key}.number)`, false],
  ];
  const added = more.map(([key, formula, stored], i): FieldDef => {
    const n = (type.storage === 'json' ? 0x380 : 0x480) + i;
    return {
      id: `0190a5e0-0000-7000-8000-${n.toString(16).padStart(12, '0')}`,
      key,
      type: 'number',
      computed: stored ? { formula, stored } : { formula },
    };
  });
  return {
    ...type,
    fields: [...type.fields, ...added],
    rules: checks.map((check) => ({ id: newId(), check, message: { en: 'refused' } })),
  };
}

// ---------- rollups ----------

/** Writes `records`, those with an owner under it, without the store and its change log. */
async function put(
  db: TenantDb,
  type: RecordTypeDef,
  records: readonly (TestRecord & { owner?: string })[],
): Promise<void> {
  await putRecords(
    db,
    type,
    records.map(({ owner: _, ...r }) => r),
  );
  for (const owner of [A, B]) {
    const ids = records.filter((r) => r.owner === owner).map((r) => r.id);
    await inChange(db, (tx) =>
      tx.query(
        `update ${tableOf(type)} set owner_id = $2::uuid
          where tenant_id = $1::uuid and id = any($3::uuid[])`,
        [tx.tenantId, owner, ids],
      ),
    );
  }
}

/** The definition nearly every test uses: by day, owner, choice and text, with both amounts. */
const wide = (type: RecordTypeDef) =>
  definition(type, {
    dateField: idOf(type, 'date'),
    grain: 'day',
    dims: ['ownerId', idOf(type, 'choice'), idOf(type, 'text')],
    measures: [idOf(type, 'number'), idOf(type, 'money')],
  });

async function live(db: TenantDb, type: RecordTypeDef, def = wide(type)): Promise<string> {
  const id = await startRollup(db, def);
  await buildAll(db, id, type);
  expect((await rollupOf(db, id)).state).toBe('live');
  return id;
}

/** A new tenant with `records` and one live rollup over them. */
async function world(
  type: RecordTypeDef,
  records: readonly (TestRecord & { owner?: string })[],
): Promise<{ db: TenantDb; id: string }> {
  const db = await tenantDb();
  await put(db, type, records);
  return { db, id: await live(db, type) };
}

const set = (db: TenantDb, id: string, sql: string) =>
  inChange(db, (tx) =>
    tx.query(
      `update tenant.totals_rollups set ${sql} where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );

const pendingOf = async (db: TenantDb, type: RecordTypeDef) =>
  (await db.read((tx) => rollupsOf(tx, type.id))).rollups[0]?.pending;

/**
 * A pass that leaves nothing pending: a transaction of another test file that is still open holds
 * the horizon, and a change above it stays pending whatever a pass does. So the horizon is waited
 * for first, with reads, and then one pass does it. That wait is as long as the longest transaction
 * of any other file, so it belongs in a hook and never in the time of a case.
 */
const caughtUp = async (db: TenantDb, id: string, type: RecordTypeDef) => {
  await horizonPast(db);
  await runPass(db, id, type);
  expect(await pendingOf(db, type)).toBe(false);
};

const setLiveCount = (db: TenantDb, type: RecordTypeDef, n: number) =>
  inChange(db, (tx) =>
    tx.query(
      `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
       values ($1::uuid, $2::uuid, $3::bigint, now())
       on conflict (tenant_id, type_id) do update set live_count = excluded.live_count`,
      [tx.tenantId, type.id, n],
    ),
  );

const RECORDS = () => [
  record({ choice: 'todo', text: 'a', number: 1, money: eur(10), date: '2026-01-02' }),
  record({ choice: 'todo', text: 'b', number: 2, date: '2026-01-20' }),
  record({ choice: 'done', text: 'a', number: 4, money: eur(30), date: '2026-02-03' }),
  record({ choice: 'todo', text: 'a', number: 8 }),
  record({ choice: 'done', text: 'c', number: 16, money: eur(50), date: '2026-02-04' }),
];
/** `RECORDS`, the first three of A and the others of B. */
const owned = () => RECORDS().map((r, i) => ({ ...r, owner: i < 3 ? A : B }));

afterEach(resetGuardLimits);

describe.each(STORAGES)('totals of a store with stored totals, %s storage', (storage) => {
  const type = typeOf(storage);
  const f = (key: string) => idOf(type, key);
  const SUM: Query = { measures: [{ fn: 'count' }, { fn: 'sum', field: f('number') }] };
  const BY_CHOICE: Query = { ...SUM, groupBy: { field: f('choice') } };
  const readers = (rule: AccessRule, over: Partial<TypePolicy> = {}) => ({
    policy: policyFor(type, { read: rule, ...over }),
  });
  const create = (db: TenantDb, values: Record<string, unknown>) =>
    storeOf(db, type).create(type.id, { values: byId(type, values) });

  it('served: every form of a query the rollup holds, with exact counts and money counts, and the time of the answer', async () => {
    const { db } = await world(type, owned());
    const month = { field: f('date'), period: 'month' } as const;
    const measures: Query['measures'] = [
      { fn: 'count' },
      { fn: 'sum', field: f('money') },
      { fn: 'avg', field: f('money') },
      { fn: 'avg', field: f('number') },
    ];
    const filter = cond({
      op: 'and',
      args: [eq(f('text'), 'a'), op('gte', f('date'), { value: '2026-01-02' })],
    });
    expect(lines(await served(db, type, SUM))).toEqual([[null, 5, 31]]);
    await served(db, type, { measures, groupBy: month });
    await served(db, type, { measures, groupBy: month, moneyCounts: true });
    await served(db, type, { measures, filter, exactCount: true, moneyCounts: true });
    // A variable of the query reaches its filter.
    const scope = { vars: { which: 'todo' } };
    const byVar = cond(op('eq', f('choice'), { var: 'vars.which' }));
    expect(countOf(await served(db, type, { ...COUNT, filter: byVar, scope }))).toBe(3);

    const clock = () =>
      db.read(async (tx) => (await tx.query<{ t: Date }>('select now() as t'))[0]?.t as Date);
    const before = await clock();
    const r = await storeOf(db, type, { rollups: true }).totals({ typeId: type.id, ...COUNT });
    const at = new Date(r.computedAt ?? '');
    expect(at.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(at.getTime()).toBeLessThanOrEqual((await clock()).getTime());
  });

  it('role-change: built under one role, then the policy gains a condition, then another person asks: each gets their own live answer', async () => {
    const { db } = await world(type, owned());
    const all = await served(db, type, BY_CHOICE, readers(ALLOW));
    const todo = await served(db, type, BY_CHOICE, readers(when(eq(f('choice'), 'todo'))));
    const ofA = await served(db, type, BY_CHOICE, { ...readers(when(OWN)), user: A });
    const ofB = await served(db, type, BY_CHOICE, { ...readers(when(OWN)), user: B });
    expect([all, todo, ofA, ofB].map(lines)).toEqual([
      [
        ['todo', 3, 11],
        ['done', 2, 20],
      ],
      [['todo', 3, 11]],
      [
        ['todo', 2, 3],
        ['done', 1, 4],
      ],
      [
        ['todo', 1, 8],
        ['done', 1, 16],
      ],
    ]);
    // Rule and filter together; nobody signed in owns nothing; a rule the rollup cannot tell apart.
    const filter = cond(eq(f('choice'), 'todo'));
    const mine = await served(db, type, { ...SUM, filter }, readers(when(OWN)));
    expect(lines(mine)).toEqual([[null, 2, 3]]);
    const nobody = await wentLive(db, type, SUM, { ...readers(when(OWN)), user: null });
    expect(lines(nobody)).toEqual([[null, 0, 0]]);
    const big = await wentLive(db, type, SUM, readers(when(op('gte', f('number'), { value: 8 }))));
    expect(lines(big)).toEqual([[null, 2, 24]]);
    // A store's rule may change under it: the next call follows it.
    const policy = policyFor(type);
    const store = storeOf(db, type, { policy, rollups: true });
    const query = { typeId: type.id, ...SUM };
    expect(lines(await store.totals(query))).toEqual([[null, 5, 31]]);
    (policy.types[type.id] as TypePolicy).read = when(OWN);
    const next = await store.totals(query);
    const fresh = await storeOf(db, type, { policy }).totals(query);
    expect(lines(next)).toEqual(lines(fresh));
  });

  it('field-hidden: hidden after the build, a field is `unknown_field` as measure, group and filter, the very refusal of a live store', async () => {
    const { db } = await world(type, owned());
    const cases: [string, string, Query][] = [
      ['number', 'measures', SUM],
      ['money', 'measures', { measures: [{ fn: 'avg', field: f('money') }] }],
      ['choice', 'groupBy', BY_CHOICE],
      ['date', 'groupBy', { ...COUNT, groupBy: { field: f('date'), period: 'month' } }],
      ['choice', 'filter', { ...COUNT, filter: cond(eq(f('choice'), 'todo')) }],
      ['date', 'filter', { ...COUNT, filter: cond(op('gte', f('date'), { value: '2026-01-01' })) }],
    ];
    for (const [key, path, q] of cases) {
      await served(db, type, q);
      const deps = readers(ALLOW, { hidden: [f(key)] });
      const query = { typeId: type.id, ...q };
      const refused = await refusalOf(() =>
        storeOf(db, type, { ...deps, rollups: true, explainTotals: true }).totals(query),
      );
      expect(refused).toMatchObject({ issues: [{ path, code: 'unknown_field' }] });
      expect(refused).toEqual(await refusalOf(() => storeOf(db, type, deps).totals(query)));
      // The others stay answered for the same caller.
      expect(lines(await served(db, type, COUNT, deps))).toEqual([[null, 5]]);
    }
  });

  it('hidden-scope: a rule on a hidden field that is a dimension is served, grouping and filtering by it is refused', async () => {
    const { db } = await world(type, owned());
    const deps = readers(when(eq(f('choice'), 'todo')), { hidden: [f('choice')] });
    expect(lines(await served(db, type, SUM, deps))).toEqual([[null, 3, 11]]);
    const byText = { ...COUNT, groupBy: { field: f('text') } };
    expect(lines(await served(db, type, byText, deps))).toEqual([
      ['a', 2],
      ['b', 1],
    ]);
    const store = storeOf(db, type, { ...deps, rollups: true });
    const filter = cond(eq(f('choice'), 'done'));
    for (const [path, q] of [
      ['groupBy', BY_CHOICE],
      ['filter', { ...COUNT, filter }],
    ] as const) {
      expect(await refusalOf(() => store.totals({ typeId: type.id, ...q }))).toMatchObject({
        issues: [{ path, code: 'unknown_field' }],
      });
    }
  });

  it('link-rule-live: a rule with `via`, one with `or` over two fields and one naming a computed field go the live way', async () => {
    const rich = withFormulas(type);
    const records = owned();
    const [first, , , fourth, fifth] = records;
    // The fourth points at the first, which a rule on `done` alone does not admit; the fifth at the third.
    const linked = [
      ...records.slice(0, 3),
      { ...fourth, values: { ...fourth?.values, reference: first?.id } },
      { ...fifth, values: { ...fifth?.values, reference: first?.id, twice: 7 } },
    ] as ReturnType<typeof owned>;
    const db = await tenantDb();
    await put(db, rich, linked);
    await live(db, rich);
    const done = eq(f('choice'), 'done');
    const via = [{ field: f('reference') }];
    // Its `when` alone reduces to 2 records. The branch adds none here: the target must be `done`.
    const doneOrVia = { ...when(done), via } as AccessRule;
    const branchOnly = { allow: true, via } as AccessRule;
    const none = { ...when(done), via: [] } as AccessRule;
    const either = when({ op: 'or', args: [done, eq(f('text'), 'b')] });
    const computed = when(eq(idOf(rich, 'twice'), 7));
    // A computed field beside a condition that no record meets: still not answered from the store.
    const never = when({
      op: 'and',
      args: [eq(idOf(rich, 'twice'), 7), eq(f('choice'), 'todo'), done],
    });
    const rules: [AccessRule, number][] = [
      [doneOrVia, 2],
      [branchOnly, 0],
      [none, 2],
      [either, 3],
      [computed, 1],
      [never, 0],
    ];
    for (const [rule, count] of rules) {
      const deps = { policy: policyFor(rich, { read: rule }) };
      expect(countOf(await wentLive(db, rich, COUNT, deps))).toBe(count);
    }
    // A branch whose target is admitted by the rule's own `when` does add a record.
    const todo = { ...when(eq(f('choice'), 'todo')), via } as AccessRule;
    const more = await wentLive(db, rich, COUNT, { policy: policyFor(rich, { read: todo }) });
    expect(countOf(more)).toBe(4);
    // The same store without such a rule is served: the rules above decided.
    await served(db, rich, COUNT, { policy: policyFor(rich, { read: when(done) }) });
  });

  it('stale-live: with a change pending, stored totals answer up to 120 seconds after the last pass, not at 121, nor before the first pass', async () => {
    const { db, id } = await world(type, owned());
    await create(db, { choice: 'todo' });
    expect(await pendingOf(db, type)).toBe(true);
    // No pass was completed yet.
    expect(countOf(await wentLive(db, type, COUNT))).toBe(6);
    const explained = storeOf(db, type, { rollups: true, explainTotals: true });
    const early = await explained.totals({ typeId: type.id, ...COUNT });
    expect(early.advice).toEqual({ reason: 'behind' });
    await set(db, id, `synced_at = now() - interval '121 seconds'`);
    expect(countOf(await wentLive(db, type, COUNT))).toBe(6);
    await set(db, id, `synced_at = now() - interval '100 seconds'`);
    const [stored] = await both(db, type, COUNT);
    expect(countOf(stored)).toBe(5);
    expect(stored.computedAt).toBe((await rollupOf(db, id)).syncedAt?.toISOString());
    // A pass has the save in, whatever it leaves pending: seconds old, it answers with it.
    await runPass(db, id, type);
    const [passed] = await both(db, type, COUNT);
    expect([countOf(passed), passed.computedAt !== undefined]).toEqual([6, true]);
    // Nothing pending: the age of the last pass does not matter within the hour. The six records
    // were all there before their rollup, so nothing is pending whatever transaction another test
    // file holds open (`fresh-pending-live` has the way from a save to nothing pending).
    const still = await world(type, [...owned(), record({ choice: 'todo' })]);
    expect(await pendingOf(still.db, type)).toBe(false);
    await set(still.db, still.id, `synced_at = now() - interval '50 minutes'`);
    expect(countOf(await served(still.db, type, COUNT))).toBe(6);
    // The time given is that of the answer, not of the pass: never over 120 seconds ago (§6.7).
    const [idle] = await both(still.db, type, COUNT);
    expect(Date.now() - Date.parse(idle.computedAt ?? '')).toBeLessThan(120_000);
  });

  it('epoch-live: after the epoch of the change feed moved, with and without a pending change', async () => {
    const { db } = await world(type, owned());
    await served(db, type, COUNT);
    await bumpFeedEpoch(db.tenantId);
    expect(countOf(await wentLive(db, type, COUNT))).toBe(5);
    await create(db, { choice: 'todo' });
    expect(countOf(await wentLive(db, type, COUNT))).toBe(6);
  });

  it('cursor-ahead-live: a cursor above the horizon hides every change, so nothing pending is not believed', async () => {
    const { db, id } = await world(type, owned());
    await set(db, id, 'synced_at = now(), cursor_txid = cursor_txid + 1000000000');
    await create(db, { choice: 'todo' });
    expect(await pendingOf(db, type)).toBe(false);
    expect(countOf(await wentLive(db, type, COUNT))).toBe(6);
  });

  it('expired-log-live: synced over an hour ago, and the change log no longer holds what came after', async () => {
    const { db, id } = await world(type, owned());
    // A change without a row in the change log: what is left once the log was emptied.
    await put(db, type, [record({ choice: 'todo' })]);
    expect(await pendingOf(db, type)).toBe(false);
    await set(db, id, `synced_at = now() - interval '61 minutes'`);
    expect(countOf(await wentLive(db, type, COUNT))).toBe(6);
    // Never synced and made over an hour ago.
    await set(db, id, `synced_at = null, created_at = now() - interval '61 minutes'`);
    expect(countOf(await wentLive(db, type, COUNT))).toBe(6);
  });

  it('building-live: a rollup that is being built, was switched off, or is of an older definition does not answer', async () => {
    const db = await tenantDb();
    await put(db, type, owned());
    const id = await startRollup(db, wide(type));
    expect(countOf(await wentLive(db, type, COUNT))).toBe(5);
    await buildAll(db, id, type);
    await served(db, type, COUNT);
    // A field the rollup does not hold may change its type; one it holds gives another definition.
    const fields = type.fields.map(
      (x): FieldDef => (x.key === 'phone' ? { ...x, type: 'email' } : x),
    );
    await served(db, { ...type, fields }, COUNT);
    const retyped = type.fields.map(
      (x): FieldDef => (x.key === 'text' ? { ...x, type: 'url' } : x),
    );
    await wentLive(db, { ...type, fields: retyped }, COUNT);
    await inChange(db, (tx) => setRollupState(tx, [id], 'disabled', 'test'));
    expect(countOf(await wentLive(db, type, COUNT))).toBe(5);
  });

  describe('memory-separate', () => {
    let w: Awaited<ReturnType<typeof world>>;
    const inner = createTotalsMemory();
    const kept: TotalsResult[] = [];
    const memory: TotalsMemory = {
      ...inner,
      run: (key, head, compute) =>
        inner.run(key, head, async () => {
          const r = await compute();
          kept.push(structuredClone(r));
          return r;
        }),
    };
    const deps: Deps = {
      rollups: true,
      explainTotals: true,
      totals: { memory, head: () => 1n, version: 1 },
    };
    // One store for both cases: asked again after a save, it may not repeat what it said before.
    let store: ReturnType<typeof storeOf>;
    const query = { typeId: type.id, ...COUNT };
    beforeAll(async () => {
      w = await world(type, owned());
      store = storeOf(w.db, type, deps);
    });

    it('memory-separate: a stored answer is not kept', async () => {
      expect(await store.totals(query)).toMatchObject({ groups: [{ values: [5] }] });
      expect([inner.size, kept.length]).toEqual([0, 0]);
    });

    describe('once a save is counted', () => {
      beforeAll(async () => {
        // Written by another process: nothing here forgets a total.
        await create(w.db, { choice: 'todo' });
        await caughtUp(w.db, w.id, type);
      });

      it('memory-separate: a stored answer is not kept, a live one is, and the memory never holds a time or an advice', async () => {
        const { db, id } = w;
        const next = await store.totals(query);
        expect([countOf(next), next.computedAt !== undefined]).toEqual([6, true]);
        expect([inner.size, kept.length]).toEqual([0, 0]);

        // The live way uses the memory as before: computed once, given twice, the advice on each copy.
        const pairs = { ...query, groupBy: { field: f('choice') }, thenBy: { field: f('text') } };
        const once = await store.totals(pairs);
        expect(once.advice).toEqual({ reason: 'group' });
        expect(await store.totals(pairs)).toEqual(once);
        expect([inner.size, kept.length]).toEqual([1, 1]);
        expect(kept[0]).not.toHaveProperty('advice');
        // A live total in the memory does not stand before stored totals that can answer again.
        await set(db, id, 'epoch = 9');
        expect(await store.totals(query)).not.toHaveProperty('computedAt');
        expect([inner.size, kept.length]).toEqual([2, 2]);
        await set(db, id, 'epoch = 1');
        expect(await store.totals(query)).toHaveProperty('computedAt');
        for (const r of kept) expect(Object.keys(r).sort()).toEqual(['groups', 'truncated']);
      });
    });
  });

  describe('fresh-pending-live', () => {
    let w: Awaited<ReturnType<typeof world>>;
    beforeAll(async () => {
      w = await world(type, owned());
      await caughtUp(w.db, w.id, type);
    });

    it('fresh-pending-live: after a save `fresh` is computed live and holds it', async () => {
      const { db } = w;
      expect(countOf(await served(db, type, COUNT, {}, { fresh: true }))).toBe(5);
      await create(db, { choice: 'todo' });
      // Without `fresh` the stored total, seconds old, still answers: without the save.
      const [stored] = await both(db, type, COUNT);
      expect([countOf(stored), stored.computedAt !== undefined]).toEqual([5, true]);
      expect(countOf(await wentLive(db, type, COUNT, {}, { fresh: true }))).toBe(6);
    });

    describe('once the save is counted', () => {
      beforeAll(() => caughtUp(w.db, w.id, type));

      it('fresh-pending-live: with nothing pending stored totals answer `fresh`, the save included', async () => {
        expect(countOf(await served(w.db, type, COUNT, {}, { fresh: true }))).toBe(6);
      });
    });
  });

  describe('what the store reads for itself', () => {
    /** A parent with one child, counted in a rollup by parent that is synced and lacks a second one. */
    async function family(checks: string[] = []) {
      const rich = withFormulas(type, checks);
      const parent = record({ number: 100 });
      const child = (number: number) => record({ number, reference: parent.id });
      const db = await tenantDb();
      await putRecords(db, rich, [parent, child(7)]);
      const dims = [f('reference')];
      const id = await live(db, rich, definition(rich, { dims, measures: [f('number')] }));
      await caughtUp(db, id, rich);
      const store = storeOf(db, rich, { rollups: true, explainTotals: true });
      const save = (number: number) =>
        store.create(rich.id, { values: byId(rich, { number, reference: parent.id }) });
      const filter = cond({
        op: 'in',
        left: { field: f('reference') },
        right: [{ value: parent.id }],
      });
      /** The count the public `totals` gives from the stored total: the bait. */
      const stored = async () => {
        const r = await store.totals({
          typeId: rich.id,
          filter,
          groupBy: { field: f('reference') },
          measures: [{ fn: 'count' }],
          exactCount: true,
        });
        expect(r.computedAt).toBeDefined();
        return countOf(r);
      };
      const kids = async () =>
        (await store.get(rich.id, parent.id))?.values[idOf(rich, 'kids')] ?? null;
      return { db, rich, parent, store, save, stored, kids };
    }

    let ruled: Awaited<ReturnType<typeof family>>;
    let plain: Awaited<ReturnType<typeof family>>;
    beforeAll(async () => {
      ruled = await family([`COUNT(${type.key}) <= 1 OR number > 100`]);
    });
    beforeAll(async () => {
      plain = await family();
    });

    it('system-read-live: a rule and a stored `job` rollup count the records as they are, this very save included, though a synced rollup says otherwise', async () => {
      const w = ruled;
      const rename = (number: number, expectedVersion: number) =>
        w.store.update(w.rich.id, w.parent.id, {
          values: byId(w.rich, { number }),
          expectedVersion,
        });
      await rename(99, 1);
      await w.save(3);
      expect(await w.stored()).toBe(1);
      // The rule sees two children, so it refuses; the stored total would have let it pass.
      expect(await refusalOf(() => rename(98, 2))).toMatchObject({
        issues: [{ code: 'rule_failed' }],
      });
      await w.store.recompute(w.rich.id, [w.parent.id]);
      expect(await w.kids()).toBe(2);

      // In the transaction of the save itself: the third child is written and not yet committed.
      const third = record({ number: 5, reference: w.parent.id });
      const schema: SchemaView = { types: [w.rich] };
      const ctx = {
        db: w.db,
        schema,
        policy: systemPolicy(),
        actor: { userId: A, staffId: null, requestId: 'test.store-answer' },
        now: () => new Date(),
        rollups: true,
        explainTotals: true,
      } satisfies StoreContext & Record<string, unknown>;
      const column = storage === 'json' ? 'data' : 'c_uuid';
      const value =
        storage === 'json' ? JSON.stringify({ [f('reference')]: w.parent.id }) : w.parent.id;
      await inChange(w.db, async (tx) => {
        await tx.query(
          `insert into ${tableOf(w.rich)} (tenant_id, id, type_id, version, created_at, updated_at, ${column})
           values ($1::uuid, $2::uuid, $3::uuid, 1, now(), now(), $4::${storage === 'json' ? 'jsonb' : 'uuid'})`,
          [tx.tenantId, third.id, w.rich.id, value],
        );
        await computeJobValues(ctx, tx, w.rich, [w.parent.id]);
      });
      expect(await w.kids()).toBe(3);
      expect(await w.stored()).toBe(1);
    });

    it('computed-live: a field computed on read with COUNT and MIN gives live numbers, never a stored one', async () => {
      const w = plain;
      await w.save(3);
      expect(await w.stored()).toBe(1);
      const [kids, least] = [idOf(w.rich, 'kids_now'), idOf(w.rich, 'least')];
      const values = await w.store.computed(w.rich.id, [w.parent.id], [kids, least]);
      expect(values[w.parent.id]).toMatchObject({ [kids]: { value: 2 }, [least]: { value: 3 } });
    });
  });

  it('legal-entity: grouped, filtered and read by a legal entity from stored totals, also when the reader may not see the field', async () => {
    const entity: FieldDef = { id: newId(), key: 'entity', type: 'legalEntity', required: true };
    const own: RecordTypeDef = { ...type, fields: [...type.fields, entity] };
    const [north, south] = [newId(), newId()].sort() as [string, string];
    const records = owned().map((r, i) => ({
      ...r,
      values: { ...r.values, ...(i < 4 ? { entity: i === 0 ? north : south } : {}) },
    }));
    const db = await tenantDb();
    await put(db, own, records);
    await live(db, own, definition(own, { dims: [entity.id], measures: [f('money')] }));
    const money: Query = { measures: [{ fn: 'count' }, { fn: 'sum', field: f('money') }] };
    const byEntity = { ...money, groupBy: { field: entity.id } };
    expect(lines(await served(db, own, byEntity))).toEqual([
      [north, 1, [eur(10)]],
      [south, 3, [eur(30)]],
      [null, 1, [eur(50)]],
    ]);
    const filter = cond({ op: 'in', left: { field: entity.id }, right: [{ value: south }] });
    expect(countOf(await served(db, own, { ...COUNT, filter }))).toBe(3);
    // A rule on the entity, open and hidden: the same records, and the field itself is refused.
    const read = when(eq(entity.id, south));
    for (const hidden of [[], [entity.id]]) {
      const deps = { policy: policyFor(own, { read, hidden }) };
      expect(lines(await served(db, own, money, deps))).toEqual([[null, 3, [eur(30)]]]);
    }
    const store = storeOf(db, own, {
      policy: policyFor(own, { read, hidden: [entity.id] }),
      rollups: true,
    });
    for (const [path, q] of [
      ['groupBy', byEntity],
      ['filter', { ...COUNT, filter }],
    ] as const) {
      expect(await refusalOf(() => store.totals({ typeId: own.id, ...q }))).toMatchObject({
        issues: [{ path, code: 'unknown_field' }],
      });
    }
  });

  it('tags-and-actions: tags and named actions change neither the definition nor who counts what', async () => {
    const { db } = await world(type, owned());
    const tagged: RecordTypeDef = {
      ...type,
      fields: type.fields.map((x) => ({ ...x, tags: ['financial'] })),
    };
    expect(wide(tagged).defHash).toBe(wide(type).defHash);
    const read = when(eq(f('choice'), 'todo'));
    const actions = { export: { allow: false }, approve: when(eq(f('choice'), 'done')) };
    const policy = policyFor(tagged, { read, actions });
    expect(lines(await served(db, tagged, SUM, { policy }))).toEqual([[null, 3, 11]]);
  });

  it('action-narrowed: a read access narrowed by a named action names no rule for stored totals to reduce', async () => {
    const { db } = await world(type, owned());
    const read = when(eq(f('choice'), 'todo'));
    const approve = when(eq(f('choice'), 'done'));
    const policy = policyFor(type, { read, actions: { approve } });
    const ctx: StoreContext = { ...contextOf(db), policy };
    const plain = readAccess(ctx, type);
    // What stored totals reduce is the rule the conditions were compiled from.
    expect(plain.read).toEqual(read);
    expect(plain.conditions([])).toHaveLength(1);
    // No condition added (`read`, and `export` without a rule of its own): the access itself.
    for (const action of [undefined, 'read', 'export']) {
      expect(actionAccess(ctx, type, plain, action)).toBe(plain);
    }
    // One more condition than the read rule holds: reducing that rule alone would count too much.
    const narrowed = actionAccess(ctx, type, plain, 'approve');
    expect(narrowed.conditions([])).toHaveLength(2);
    expect(narrowed.read).toBeUndefined();
    expect(narrowed.visible).toBe(plain.visible);
  });

  it('year-zero: a condition with a day no record can hold is refused as live, in a rule it admits nobody', async () => {
    const { db } = await world(type, owned());
    const zero = op('gte', f('date'), { value: '0000-02-29' });
    const query = { typeId: type.id, ...COUNT, filter: cond(zero) };
    const refused = await refusalOf(() => storeOf(db, type, { rollups: true }).totals(query));
    expect(refused).toMatchObject({ issues: [{ path: 'filter', code: 'type_mismatch' }] });
    expect(refused).toEqual(await refusalOf(() => storeOf(db, type).totals(query)));
    const deps = readers(when(zero));
    const count = { typeId: type.id, ...COUNT };
    const closed = await refusalOf(() =>
      storeOf(db, type, { ...deps, rollups: true }).totals(count),
    );
    expect(closed).toMatchObject({ name: 'ForbiddenError' });
    expect(closed).toEqual(await refusalOf(() => storeOf(db, type, deps).totals(count)));
  });

  it('reporting-handle-live: a store on a reporting handle never reads stored totals, which its copy may hold behind the database', async () => {
    const { db } = await world(type, owned());
    await served(db, type, SUM);
    const sent: string[] = [];
    const copy: TenantDb = { ...recordingDb(db, sent), tenantId: db.tenantId, copy: 'reporting' };
    const deps = { rollups: true, explainTotals: true };
    const answer = await storeOf(copy, type, deps).totals({ typeId: type.id, ...SUM });
    expect(answer).toEqual(await storeOf(db, type).totals({ typeId: type.id, ...SUM }));
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.filter((text) => text.includes('totals_rollup'))).toEqual([]);
  });

  it('no-option: without `rollups` exactly the statements of today are sent, also with `explainTotals`', async () => {
    const { db } = await world(sampleType(storage), RECORDS());
    const { schema, policy, actor, now } = contextOf(db);
    // The texts of `totals` itself are pinned by test/totals/sql-text.test.ts.
    const today = await textsOf(totals, db, sampleType(storage));
    for (const extra of [{}, { rollups: false }, { explainTotals: true }]) {
      const sent = await textsOf(
        (ctx, q) =>
          createRecordStore({ db: ctx.db, schema, policy, actor, now, ...extra }).totals(q),
        db,
        sampleType(storage),
      );
      expect(sent).toEqual(today);
    }
    expect(JSON.stringify(today)).not.toContain('totals_rollup');
    // With it, a live answer sends today's statements after its own; a stored one only its own.
    const withOption = await textsOf(
      (ctx, q) =>
        createRecordStore({ db: ctx.db, schema, policy, actor, now, rollups: true }).totals(q),
      db,
      sampleType(storage),
    );
    const ways = textQueries(sampleType(storage)).map(([name]) => {
      const [texts, before] = [withOption[name] ?? [], today[name] ?? []];
      expect(texts.some((t) => t.includes('from tenant.totals_rollups'))).toBe(true);
      const isLive = JSON.stringify(texts.slice(-before.length)) === JSON.stringify(before);
      expect(texts.some((t) => t.includes('from tenant.totals_rollup_rows'))).toBe(!isLive);
      return isLive;
    });
    expect(new Set(ways)).toEqual(new Set([true, false]));
  });

  it('refusals: every refusal of records.md §6.7 is the same with and without the option, before the database is touched', async () => {
    const { db } = await world(type, owned());
    const rich = withFormulas(type);
    const count = [{ fn: 'count' }];
    const by = (field: unknown, period?: unknown) => ({
      groupBy: { field, period },
      measures: count,
    });
    const sum = (field: unknown) => ({ measures: [{ fn: 'sum', field }] });
    const cases: [string, unknown, unknown][] = [
      ['no measures', {}, 'invalid_measures'],
      ['none', { measures: [] }, 'invalid_measures'],
      ['eleven', { measures: Array(11).fill({ fn: 'count' }) }, 'invalid_measures'],
      ['no object', { measures: [null] }, 'invalid_measures'],
      ['another function', { measures: [{ fn: 'min', field: f('number') }] }, 'invalid_measures'],
      ['unknown measure', sum(newId()), 'unknown_field'],
      ['no field', sum(undefined), 'unknown_field'],
      ['a text', sum(f('text')), 'not_totalable'],
      ['a field computed on read', sum(idOf(rich, 'kids_now')), 'unknown_field'],
      ['group null', { groupBy: null, measures: count }, 'unknown_field'],
      ['unknown group', by(newId()), 'unknown_field'],
      ['group by id', by('id'), 'not_groupable'],
      ['group by a list', by(f('multi_choice')), 'not_groupable'],
      ['no period', by(f('date'), 'hour'), 'not_groupable'],
      ['a period of a text', by(f('text'), 'day'), 'not_groupable'],
      ['thenBy alone', { thenBy: { field: f('text') }, measures: count }, 'needs_groupBy'],
      ['unknown thenBy', { ...by(f('choice')), thenBy: { field: newId() } }, 'unknown_field'],
      ['filter null', { filter: null, measures: count }, 'invalid_shape'],
      ['filter field', { filter: cond(eq(newId(), 1)), measures: count }, 'unknown_field'],
      ['filter type', { filter: cond(eq(f('number'), 'x')), measures: count }, 'type_mismatch'],
      // The first of two decides.
      ['two', { filter: null, groupBy: null, measures: [] }, 'invalid_measures'],
    ];
    const run = async (deps: Deps, q: unknown, t = rich) => {
      const sent: string[] = [];
      const store = storeOf(recordingDb(db, sent), t, deps);
      const refusal = await refusalOf(() => store.totals(q as TotalsQuery));
      // The state of the computed fields is read first, as today; nothing else is.
      return { refusal, sent: sent.filter((s) => !s.includes('tenant.computed_fields')) };
    };
    const option = { rollups: true, explainTotals: true };
    for (const [name, q, code] of cases) {
      const query = { typeId: type.id, ...(q as object) };
      const stored = await run(option, query);
      expect(stored, name).toEqual(await run({}, query));
      expect(stored.sent, name).toEqual([]);
      expect(stored.refusal, name).toMatchObject({ issues: [{ code }] });
    }
    // A stored computed field that is being calculated.
    const notReady = { typeId: type.id, ...by(idOf(rich, 'kids')) };
    const waiting = await run(option, notReady);
    expect(waiting).toEqual(await run({}, notReady));
    expect(waiting.refusal).toMatchObject({ issues: [{ code: 'field_not_ready' }] });

    // An unknown type first, then a type the caller may not read, before anything of the query.
    const closed: AccessPolicy[] = [
      { types: {} },
      policyFor(type, { read: { allow: false } }),
      policyFor(type, { read: when(eq(newId(), 1)) }),
    ];
    for (const typeId of [newId(), undefined]) {
      const query = { typeId, measures: [] };
      const stored = await run({ ...option, policy: closed[0] as AccessPolicy }, query, type);
      expect(stored).toEqual(await run({ policy: closed[0] as AccessPolicy }, query, type));
      expect(stored.refusal).toEqual({
        name: 'NotFoundError',
        message: new NotFoundError('unknown record type').message,
      });
    }
    for (const policy of closed) {
      const query = { typeId: type.id, measures: [] };
      const stored = await run({ ...option, policy }, query, type);
      expect(stored).toEqual(await run({ policy }, query, type));
      const { name, message } = new ForbiddenError();
      expect(stored).toEqual({ refusal: { name, message }, sent: [] });
    }
  });

  it('a stored answer runs under the guard of a live one: stopped after the time limit, and only where a live one is guarded', async () => {
    const { db } = await world(type, owned());
    const filter = cond(eq(f('choice'), 'todo'));
    const guarded = async (q: Query) => {
      const sent: string[] = [];
      const store = storeOf(recordingDb(db, sent), type, { rollups: true });
      expect(await store.totals({ typeId: type.id, ...q })).toHaveProperty('computedAt');
      return sent.some((s) => s.startsWith('savepoint'));
    };
    await setLiveCount(db, type, 10);
    expect(await guarded({ ...COUNT, filter })).toBe(false);
    setGuardLimits({ slowFrom: 10, refuseFrom: 20, timeLimitMs: 100 });
    expect(await guarded({ ...COUNT, filter })).toBe(true);
    expect(await guarded(COUNT)).toBe(false);
    const slow = aroundStored(db, (tx) => tx.query('select pg_sleep(5)'));
    const store = storeOf(slow, type, { rollups: true });
    const error = await store.totals({ typeId: type.id, ...COUNT, filter }).catch((e) => e);
    expect(error).toBeInstanceOf(QueryLimitError);
    expect(error).toMatchObject({ code: 'QUERY_TOO_SLOW' });
  });

  it('advice: the reason alone, for each reason, on a live answer of a type with stored totals or of a large one, only with `explainTotals`', async () => {
    const { db, id } = await world(type, owned());
    /** The advice of a live answer, which is otherwise that of a store without the options. */
    const adviceOf = async (q: Query, { db: on = db, ...deps }: Deps = {}, o?: TotalsOptions) => {
      const store = storeOf(on, type, { ...deps, rollups: true, explainTotals: true });
      const { advice, ...rest } = await store.totals({ typeId: type.id, ...q }, o);
      expect(rest).toEqual(await wentLive(on, type, q, deps, o));
      return advice;
    };

    // A stored answer says nothing about itself but its time.
    const stored = await storeOf(db, type, { rollups: true, explainTotals: true }).totals({
      typeId: type.id,
      ...COUNT,
    });
    expect(Object.keys(stored).sort()).toEqual(['computedAt', 'groups', 'truncated']);

    const big = op('gte', f('number'), { value: 8 });
    expect(await adviceOf(COUNT, readers(when(big)))).toEqual({ reason: 'scope' });
    const via = { ...when(OWN), via: [{ field: f('reference') }] } as AccessRule;
    expect(await adviceOf(COUNT, readers(via))).toEqual({ reason: 'scope' });
    expect(await adviceOf({ ...COUNT, filter: cond(big) })).toEqual({ reason: 'filter' });
    const not = cond({ op: 'not', arg: eq(f('choice'), 'todo') });
    expect(await adviceOf({ ...COUNT, filter: not })).toEqual({ reason: 'filter' });
    const byEmail = { ...COUNT, groupBy: { field: f('email') } };
    expect(await adviceOf(byEmail)).toEqual({ reason: 'group' });
    const pairs = { ...BY_CHOICE, thenBy: { field: f('text') } };
    expect(await adviceOf(pairs)).toEqual({ reason: 'group' });
    const second = definition(type, { dims: [f('choice')] });
    const only = await tenantDb();
    await live(only, type, second);
    expect(await adviceOf(SUM, { db: only })).toEqual({ reason: 'measure' });
    await create(db, {});
    expect(await adviceOf(COUNT, {}, { fresh: true })).toEqual({ reason: 'behind' });

    // Built at this moment, or switched off between the plan and the answer.
    const early = await tenantDb();
    const building = await startRollup(early, wide(type));
    expect(await adviceOf(COUNT, { db: early })).toEqual({ reason: 'preparing' });
    await buildAll(early, building, type);
    const switching = aroundStored(early, async (_, run) => {
      const rows = await run();
      await inChange(early, (tx) => setRollupState(tx, [building], 'disabled', 'test'));
      return rows;
    });
    const q = { typeId: type.id, ...COUNT };
    const off = await storeOf(switching, type, { rollups: true, explainTotals: true }).totals(q);
    expect(off.advice).toEqual({ reason: 'preparing' });
    expect(countOf(off)).toBe(0);

    // No stored totals: only a large type says so.
    await setLiveCount(early, type, TOTALS_PLAN_FROM - 1);
    expect(await adviceOf(COUNT, { db: early })).toBeUndefined();
    await setLiveCount(early, type, TOTALS_PLAN_FROM);
    expect(await adviceOf(COUNT, { db: early })).toEqual({ reason: 'none' });
    expect((await rollupOf(db, id)).state).toBe('live');
  });
});

it('no public entry of the package but `rollup-maintenance` hands on the maintenance of stored totals', () => {
  const handed = new Set<unknown>(
    Object.values(maintenance).filter((x) => typeof x === 'function'),
  );
  expect(handed.size).toBeGreaterThan(10);
  for (const entry of [publicEntry, formulaServer]) {
    const own = Object.entries(entry as Record<string, unknown>);
    expect(own.filter(([, value]) => handed.has(value)).map(([name]) => name)).toEqual([]);
    for (const name of ['answerFromRollup', 'rollupsOf', 'totalsWithRollups']) {
      expect(own.map(([n]) => n)).not.toContain(name);
    }
  }
});
