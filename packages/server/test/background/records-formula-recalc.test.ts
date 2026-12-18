// The job `formula.recalc { typeId }` and the store's `recalcComputed` and `writeComputed` (step
// T07DS08; docs/design/part-07.md 2.22, 2.23, 4.7 "Jobs"; records.md §6.15). After a publish that
// adds or changes a `save` formula, the existing records get the new values in slices of 500 in
// `id` order, each one change with one audit row `formula.recalculated`, without a new version,
// `updated_at`, history row or `record.*` event; the search index and the record index follow;
// the field ends `ready`. A save during the run keeps its value, a second change restarts the
// run, five failed attempts end `failed` with an error code. Every case runs on both storage
// settings (`pnpm test:legacy` runs the legacy layout) with a tenant of its own.
import { type Change, commitChange, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import {
  matchesQuery,
  queryWords,
  type RecordTypeDef,
  recalcComputed,
  type SchemaView,
  searchText,
  tsQueryText,
  writeComputed,
} from '@erp/records';
import { formulaHash, plansOf } from '@erp/records/formula/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  FORMULA_RECALC_JOB,
  recalcErrorCode,
  recalcFormulas,
  registerFormulaRecalcJob,
} from '../../src/jobs/formula-recalc.ts';
import {
  FORMULA_RECONCILE_JOB,
  reconcileFormulas,
  registerFormulaReconcileJob,
} from '../../src/jobs/formula-reconcile.ts';
import {
  auditOf,
  type Case,
  contextOf,
  corePlan,
  dropTenants,
  eventsOf,
  historyCount,
  indexEntriesOf,
  insertRecords,
  inTenant,
  metaOf,
  newCase,
  publishEvent,
  STORAGES,
  type Storage,
  schemaWith,
  statesOf,
  storedOf,
  storeOf,
  tableOfCase,
} from './records-formula-support.ts';

let planKey: string;
const tenants: string[] = [];
const cases = new Map<string, Case>();
/** The schema each tenant's jobs see: the case's `current`. */
const schemaOf = async (tenantId: string): Promise<SchemaView> =>
  cases.get(tenantId)?.current ?? { types: [] };
/** Per tenant: how many more runs of `formula.recalc` fail before they load the schema. */
const failures = new Map<string, number>();
const SECRET = 'secret-value-4711';
const recalcSchemaOf = async (tenantId: string): Promise<SchemaView> => {
  const left = failures.get(tenantId) ?? 0;
  if (left > 0) {
    failures.set(tenantId, left - 1);
    throw Object.assign(new Error(`the value ${SECRET} broke it`), { code: 'test_boom' });
  }
  return schemaOf(tenantId);
};

beforeAll(async () => {
  resetJobs();
  registerFormulaReconcileJob({ schemaOf });
  registerFormulaRecalcJob({ schemaOf: recalcSchemaOf });
  planKey = await corePlan();
}, 60_000);

afterAll(async () => {
  await dropTenants(tenants);
  await closeJobsHarness();
  resetJobs();
}, 120_000);

async function make(storage: Storage): Promise<Case> {
  const k = await newCase(planKey, storage);
  tenants.push(k.tenant.tenantId);
  cases.set(k.tenant.tenantId, k);
  return k;
}
const run = (k: Case) => runJobsUntilIdle({ tenantIds: [k.tenant.tenantId] });
const outcomes = (ran: RanJob[], job: string) =>
  ran.filter((r) => r.job === job).map((r) => r.outcome);
/** A publish: the jobs see `schema` from now on, and `config.published` is written. */
async function publish(k: Case, schema: SchemaView): Promise<void> {
  k.current = schema;
  await publishEvent(k);
}
/** A publish whose reconcile runs at once, by a direct call of its handler (nothing else runs). */
async function publishReconciled(k: Case, schema: SchemaView): Promise<void> {
  k.current = schema;
  await reconcileFormulas(
    contextOf(k, FORMULA_RECONCILE_JOB, 'config.published', { version: 3, source: 'publish' }),
    { schemaOf },
  );
}
const recalcContext = (k: Case, over: Parameters<typeof contextOf>[4] = {}) =>
  contextOf(k, FORMULA_RECALC_JOB, `job.${FORMULA_RECALC_JOB}`, { typeId: k.type.id }, over);
const hashOf = (schema: SchemaView, fieldId: string) =>
  formulaHash(plansOf(schema), fieldId) as string;
const typeIn = (schema: SchemaView, k: Case) =>
  schema.types.find((t) => t.id === k.type.id) as RecordTypeDef;
/** The value of `fieldId` of every record, in id order. */
const valuesOf = async (k: Case, fieldId: string) =>
  (await storedOf(k, [fieldId])).map((v) => v[fieldId] ?? null);
const sorted = (ids: string[]) => [...ids].sort();

describe.each(STORAGES)('formula.recalc on the %s storage', (storage) => {
  it('recalculates 1,200 records in three slices without a version, history row or record event; both indexes follow; the fields end ready', async () => {
    const k = await make(storage);
    const recs = await insertRecords(k, 1200);
    const { a, text } = k.ids;
    const v1 = schemaWith(
      storage,
      k.ids,
      { a: 'number * 2', text: '"N" & number' },
      { indexed: true },
    );
    await publish(k, v1);
    let ran = await run(k);
    expect(outcomes(ran, FORMULA_RECONCILE_JOB)).toEqual(['done']);
    expect(outcomes(ran, FORMULA_RECALC_JOB)).toEqual(['again', 'again', 'done']);
    expect(await valuesOf(k, a)).toEqual(recs.map((r) => 2 * r.n));
    expect(await valuesOf(k, text)).toEqual(recs.map((r) => `N${r.n}`));

    const meta = await metaOf(k);
    const history = await historyCount(k);
    const recordEvents = (await eventsOf(k, 'record.%')).length;
    const audits = (await auditOf(k, 'formula.recalculated')).length;
    const changedEvents = (await eventsOf(k, 'formula.values.changed')).length;

    // The second formulas: the reconcile sets both fields `filling` from the start.
    const v2 = schemaWith(
      storage,
      k.ids,
      { a: 'number * 3', text: '"M" & number' },
      { indexed: true },
    );
    await publishReconciled(k, v2);
    let states = await statesOf(k);
    for (const fieldId of [a, text]) {
      expect(states.get(fieldId)).toMatchObject({
        formula_hash: hashOf(v2, fieldId),
        state: 'filling',
        cursor: null,
        done: 0,
        total: null,
        error: null,
        finished_at: null,
      });
    }
    ran = await run(k);
    expect(outcomes(ran, FORMULA_RECALC_JOB)).toEqual(['again', 'again', 'done']);
    states = await statesOf(k);
    for (const fieldId of [a, text]) {
      const row = states.get(fieldId);
      expect(row).toMatchObject({ state: 'ready', done: 1200, total: 1200, error: null });
      expect(row?.cursor).toBe(recs.at(-1)?.id);
      expect(row?.finished_at).not.toBeNull();
    }
    expect(await valuesOf(k, a)).toEqual(recs.map((r) => 3 * r.n));
    expect(await valuesOf(k, text)).toEqual(recs.map((r) => `M${r.n}`));
    expect(await valuesOf(k, k.ids.number)).toEqual(recs.map((r) => r.n));

    // Not an edit: version, updated_at and updated_by, history and record events unchanged.
    expect(await metaOf(k)).toEqual(meta);
    expect(await historyCount(k)).toBe(history);
    expect((await eventsOf(k, 'record.%')).length).toBe(recordEvents);

    // One audit row per slice, with ids and a count, never a value.
    const slices = (await auditOf(k, 'formula.recalculated')).slice(audits);
    expect(slices.map((s) => s.detail)).toEqual(
      [500, 500, 200].map((count) => ({ typeId: k.type.id, fieldIds: sorted([a, text]), count })),
    );
    expect(JSON.stringify(slices)).not.toContain('M1');
    // One `formula.values.changed` per slice, naming the records it changed.
    const changed = (await eventsOf(k, 'formula.values.changed')).slice(changedEvents);
    expect(changed.map((e) => (e.payload.ids as string[]).length)).toEqual([500, 500, 200]);
    expect(changed.flatMap((e) => e.payload.ids as string[])).toEqual(recs.map((r) => r.id));
    expect(changed.every((e) => e.payload.typeId === k.type.id)).toBe(true);
    const done = await eventsOf(k, 'formula.recalculated');
    expect(done.at(-1)?.payload).toEqual({ typeId: k.type.id, fieldIds: sorted([a, text]) });

    // The record index holds the new values of the indexed computed number field.
    expect(await indexEntriesOf(k, a)).toEqual(
      [...recs].sort((x, y) => (x.id < y.id ? -1 : 1)).map((r) => `${r.id}=${3 * r.n}`),
    );
    // The computed text is found the way `records.search` finds it: the search index names the
    // record for the words, and its visible values match them again.
    const target = recs.find((r) => r.n === 777) as { id: string };
    const words = queryWords('M777');
    const hits = await inTenant<{ record_id: string }>(
      k.tenant,
      `select record_id::text as record_id from tenant.search_index
        where type_id = $1::uuid and tsv @@ to_tsquery('simple', $2)`,
      [k.type.id, tsQueryText(words)],
    );
    expect(hits.map((h) => h.record_id)).toEqual([target.id]);
    const row = await storeOf(k, v2).get(k.type.id, target.id);
    expect(matchesQuery(words, searchText(typeIn(v2, k), row?.values))).toBe(true);
    const old = await inTenant<{ n: number }>(
      k.tenant,
      `select count(*)::int as n from tenant.search_index
        where type_id = $1::uuid and tsv @@ to_tsquery('simple', $2)`,
      [k.type.id, tsQueryText(queryWords('N777'))],
    );
    expect(old[0]?.n).toBe(0);
  }, 180_000);

  it('a record saved during the run keeps the value its save computed with the new formula', async () => {
    const k = await make(storage);
    const recs = await insertRecords(k, 5);
    const { a, number } = k.ids;
    await publish(k, schemaWith(storage, k.ids, { a: 'number * 2' }));
    await run(k);
    const v2 = schemaWith(storage, k.ids, { a: 'number * 3' });
    await publishReconciled(k, v2);
    const options = { schemaOf, page: 2 };
    expect(await recalcFormulas(recalcContext(k), options)).toEqual({ again: {} });
    expect((await statesOf(k)).get(a)).toMatchObject({
      state: 'filling',
      cursor: recs[1]?.id,
      done: 2,
      total: 5,
    });
    // One save behind the cursor, one ahead of it, and a new record.
    const store = storeOf(k, v2);
    const first = recs[0] as { id: string };
    const last = recs[4] as { id: string };
    expect(
      (await store.update(k.type.id, first.id, { expectedVersion: 1, values: { [number]: 100 } }))
        .values[a],
    ).toBe(300);
    expect(
      (await store.update(k.type.id, last.id, { expectedVersion: 1, values: { [number]: 50 } }))
        .values[a],
    ).toBe(150);
    const created = await store.create(k.type.id, { values: { [number]: 7 } });
    expect(created.values[a]).toBe(21);
    for (let n = 0; n < 5; n++) {
      if ((await recalcFormulas(recalcContext(k), options)) === undefined) break;
    }
    expect((await statesOf(k)).get(a)).toMatchObject({ state: 'ready', total: 5 });
    const expected = new Map(recs.map((r) => [r.id, 3 * r.n]));
    expected.set(first.id, 300);
    expected.set(last.id, 150);
    expected.set(created.id, 21);
    expect(await valuesOf(k, a)).toEqual(
      sorted([...expected.keys()]).map((id) => expected.get(id)),
    );
    const versions = (await metaOf(k)).map((m) => m.split('|').slice(0, 2).join('|'));
    expect(versions).toEqual(
      sorted([...expected.keys()]).map(
        (id) => `${id}|${id === first.id || id === last.id ? 2 : 1}`,
      ),
    );
  }, 120_000);

  it('a second change during the run restarts it, and it ends with the second formula', async () => {
    const k = await make(storage);
    const recs = await insertRecords(k, 5);
    const { a } = k.ids;
    await publish(k, schemaWith(storage, k.ids, { a: 'number * 2' }));
    await run(k);
    const v2 = schemaWith(storage, k.ids, { a: 'number * 3' });
    await publishReconciled(k, v2);
    expect(await recalcFormulas(recalcContext(k), { schemaOf, page: 2 })).toEqual({ again: {} });
    expect(await valuesOf(k, a)).toEqual(recs.map((r, i) => (i < 2 ? 3 : 2) * r.n));

    const v3 = schemaWith(storage, k.ids, { a: 'number * 5' });
    await publishReconciled(k, v3);
    expect((await statesOf(k)).get(a)).toMatchObject({
      formula_hash: hashOf(v3, a),
      state: 'filling',
      cursor: null,
      done: 0,
      total: null,
    });
    // A slice that still has the second formula leaves the field to the restarted run.
    expect(
      await recalcComputed({ db: k.db, schema: v2 }, { typeId: k.type.id, limit: 500 }),
    ).toEqual({ more: false });
    expect(await valuesOf(k, a)).toEqual(recs.map((r, i) => (i < 2 ? 3 : 2) * r.n));

    // The queued runs of both publishes: the first ends the field, the second finds it ready.
    const ran = await run(k);
    expect(outcomes(ran, FORMULA_RECALC_JOB)).toEqual(['done', 'done']);
    expect(await valuesOf(k, a)).toEqual(recs.map((r) => 5 * r.n));
    expect((await statesOf(k)).get(a)).toMatchObject({
      formula_hash: hashOf(v3, a),
      state: 'ready',
      done: 5,
      total: 5,
    });
  }, 120_000);

  it('five failed attempts end the fields failed with an error code, never a value', async () => {
    const k = await make(storage);
    await insertRecords(k, 3);
    const { a } = k.ids;
    failures.set(k.tenant.tenantId, 5);
    await publish(k, schemaWith(storage, k.ids, { a: 'number * 2' }));
    const ran = await run(k);
    expect(outcomes(ran, FORMULA_RECALC_JOB)).toEqual([
      'failed',
      'failed',
      'failed',
      'failed',
      'done',
    ]);
    const row = (await statesOf(k)).get(a);
    expect(row).toMatchObject({ state: 'failed', error: 'test_boom', done: 0 });
    expect(row?.finished_at).not.toBeNull();
    expect(await valuesOf(k, a)).toEqual([null, null, null]);
    const failed = await auditOf(k, 'formula.failed');
    expect(failed.map((f) => f.detail)).toEqual([
      { typeId: k.type.id, fieldIds: [a], error: 'test_boom' },
    ]);
    expect(JSON.stringify([row, failed, await eventsOf(k, 'formula.%')])).not.toContain(SECRET);

    // The queue's last attempt ends it the same way, whatever its number; a code that is not a
    // short word is kept as `recalc_failed`.
    await publishReconciled(k, schemaWith(storage, k.ids, { a: 'number * 4' }));
    const thrower = async (): Promise<SchemaView> => {
      throw Object.assign(new Error(SECRET), { code: `bad ${SECRET}` });
    };
    expect(
      await recalcFormulas(recalcContext(k, { attempt: 1, lastAttempt: true }), {
        schemaOf: thrower,
      }),
    ).toBeUndefined();
    expect((await statesOf(k)).get(a)).toMatchObject({ state: 'failed', error: 'recalc_failed' });
    // An attempt before the fifth throws, so the queue retries it.
    await publishReconciled(k, schemaWith(storage, k.ids, { a: 'number * 6' }));
    await expect(
      recalcFormulas(recalcContext(k, { attempt: 4 }), { schemaOf: thrower }),
    ).rejects.toThrow(SECRET);
    expect((await statesOf(k)).get(a)).toMatchObject({ state: 'filling', error: null });
    expect(recalcErrorCode(new Error('no code'))).toBe('recalc_failed');
    expect(recalcErrorCode(Object.assign(new Error('x'), { code: '40P01' }))).toBe('40P01');
  }, 120_000);

  it('a save that commits while a slice runs keeps its value (two connections)', async () => {
    const k = await make(storage);
    const recs = await insertRecords(k, 3);
    const { a, number } = k.ids;
    await publish(k, schemaWith(storage, k.ids, { a: 'number * 2' }));
    await run(k);
    const typeId = k.type.id;

    // 1. The save commits after the slice's transaction began and before it read the records:
    // the slice reads the saved row and computes from it.
    const v2 = schemaWith(storage, k.ids, { a: 'number * 3' });
    await publishReconciled(k, v2);
    const early = recs[1] as { id: string };
    await recalcComputed(
      {
        db: k.db,
        schema: v2,
        commit: <T>(change: Change<T>) =>
          commitChange(k.db, {
            ...change,
            apply: async (tx) => {
              await storeOf(k, v2).update(typeId, early.id, {
                expectedVersion: 1,
                values: { [number]: 40 },
              });
              return change.apply(tx);
            },
          }),
      },
      { typeId, limit: 500 },
    );
    const afterEarly = new Map((await storedOf(k, [a, number])).map((v, i) => [recs[i]?.id, v]));
    expect(afterEarly.get(early.id)).toEqual({ [a]: 120, [number]: 40 });

    // 2. The save starts while the slice holds the rows and commits after it: it waits for the
    // slice and computes on the recalculated row.
    const v3 = schemaWith(storage, k.ids, { a: 'number * 5' });
    await publishReconciled(k, v3);
    const late = recs[2] as { id: string };
    let save: Promise<unknown> | undefined;
    await recalcComputed(
      {
        db: k.db,
        schema: v3,
        commit: <T>(change: Change<T>) =>
          commitChange(k.db, {
            ...change,
            apply: async (tx) => {
              const out = await change.apply(tx);
              const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
              save = storeOf(k, v3).update(typeId, late.id, {
                expectedVersion: 1,
                values: { [number]: 9 },
              });
              save.catch(() => undefined);
              await waitUntilBlocked(k, me?.pid as number);
              return out;
            },
          }),
      },
      { typeId, limit: 500 },
    );
    await save;
    const values = await storedOf(k, [a, number]);
    expect(values).toEqual([
      { [a]: 5 * (recs[0]?.n as number), [number]: recs[0]?.n },
      { [a]: 200, [number]: 40 },
      { [a]: 45, [number]: 9 },
    ]);
    // Each save raised the version once; the slices raised none.
    expect((await metaOf(k)).map((m) => Number(m.split('|')[1]))).toEqual([1, 2, 2]);
    expect((await statesOf(k)).get(a)).toMatchObject({
      state: 'ready',
      formula_hash: hashOf(v3, a),
    });
  }, 120_000);

  it('in a chain a -> b -> c only the middle formula changes, and b and c are recalculated', async () => {
    const k = await make(storage);
    const recs = await insertRecords(k, 4);
    const { a, b, c } = k.ids;
    const v1 = schemaWith(storage, k.ids, { a: 'number * 2', b: 'x_a + 1', c: 'x_b * 10' });
    await publish(k, v1);
    await run(k);
    expect(await valuesOf(k, c)).toEqual(recs.map((r) => (2 * r.n + 1) * 10));
    const before = await statesOf(k);

    const v2 = schemaWith(storage, k.ids, { a: 'number * 2', b: 'x_a + 2', c: 'x_b * 10' });
    await publishReconciled(k, v2);
    const states = await statesOf(k);
    expect(states.get(a)).toEqual(before.get(a));
    expect(hashOf(v2, c)).not.toBe(hashOf(v1, c));
    for (const id of [b, c]) {
      expect(states.get(id)).toMatchObject({ state: 'filling', formula_hash: hashOf(v2, id) });
    }
    const audits = (await auditOf(k, 'formula.recalculated')).length;
    const ran = await run(k);
    expect(outcomes(ran, FORMULA_RECALC_JOB)).toEqual(['done']);
    expect(await storedOf(k, [a, b, c])).toEqual(
      recs.map((r) => ({ [a]: 2 * r.n, [b]: 2 * r.n + 2, [c]: (2 * r.n + 2) * 10 })),
    );
    expect((await auditOf(k, 'formula.recalculated')).slice(audits).map((x) => x.detail)).toEqual([
      { typeId: k.type.id, fieldIds: sorted([b, c]), count: 4 },
    ]);
    const after = await statesOf(k);
    for (const id of [a, b, c]) expect(after.get(id)?.state).toBe('ready');
  }, 120_000);

  it('a slice that changed values emits one formula.values.changed; one that changed none emits none', async () => {
    const k = await make(storage);
    const recs = await insertRecords(k, 3);
    const { a, number } = k.ids;
    const v1 = schemaWith(storage, k.ids, { a: 'number * 2' });
    await publish(k, v1);
    await run(k);
    const changed = await eventsOf(k, 'formula.values.changed');
    expect(changed.map((e) => e.payload)).toEqual([
      { typeId: k.type.id, ids: recs.map((r) => r.id) },
    ]);

    const refill = () =>
      inTenant(
        k.tenant,
        `update tenant.computed_fields set state = 'filling', cursor = null, done = 0,
                total = null, finished_at = null where field_id = $1::uuid`,
        [a],
        'migrator',
      );
    // Nothing differs: the slice ends the field and emits no `formula.values.changed`.
    await refill();
    expect(
      await recalcComputed({ db: k.db, schema: v1 }, { typeId: k.type.id, limit: 500 }),
    ).toEqual({
      more: false,
    });
    expect(await eventsOf(k, 'formula.values.changed')).toHaveLength(1);
    expect((await eventsOf(k, 'formula.recalculated')).at(-1)?.payload).toEqual({
      typeId: k.type.id,
      fieldIds: [a],
    });
    // One input changed behind the store's back: the slice changes that record only.
    const odd = recs[1] as { id: string };
    const set =
      storage === 'json'
        ? `data = jsonb_set(data, array[$2::text], '41'::jsonb)`
        : 'c_numeric = 41';
    await inTenant(
      k.tenant,
      `update ${tableOfCase(k)} set ${set} where id = $1::uuid`,
      storage === 'json' ? [odd.id, number] : [odd.id],
      'migrator',
    );
    await refill();
    await recalcComputed({ db: k.db, schema: v1 }, { typeId: k.type.id, limit: 500 });
    const all = await eventsOf(k, 'formula.values.changed');
    expect(all).toHaveLength(2);
    expect(all[1]?.payload).toEqual({ typeId: k.type.id, ids: [odd.id] });
    expect((await storedOf(k, [a]))[1]).toEqual({ [a]: 82 });
  }, 120_000);

  it('writeComputed writes only computed fields, on live rows, without a version', async () => {
    const k = await make(storage);
    const recs = await insertRecords(k, 2);
    const { a, number, text } = k.ids;
    const schema = schemaWith(storage, k.ids, { a: 'number * 2' });
    const type = typeIn(schema, k);
    const write = (changes: { id: string; values: Record<string, Json> }[]) =>
      commitChange(k.db, {
        actor: { userId: null, staffId: null, requestId: 'test.formula' },
        action: 'test.write_computed',
        object: { kind: 'test', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) => writeComputed(tx, type, changes as never),
        audit: () => ({}),
        events: () => [{ topic: 'test.write_computed', payload: {} }],
      });
    const first = recs[0] as { id: string };
    const second = recs[1] as { id: string };
    for (const fieldId of [number, text, newId()]) {
      await expect(write([{ id: first.id, values: { [fieldId]: 5 } }])).rejects.toThrow(
        /not a computed field/,
      );
    }
    // A refused call writes nothing, also not the computed value beside the refused one.
    await expect(
      write([
        { id: first.id, values: { [a]: 5 } },
        { id: second.id, values: { [number]: 5 } },
      ]),
    ).rejects.toThrow(/not a computed field/);
    expect(await valuesOf(k, a)).toEqual([null, null]);

    const meta = await metaOf(k);
    expect(await write([{ id: first.id, values: { [a]: 5 } }])).toEqual([first.id]);
    expect(await write([{ id: first.id, values: { [a]: 5 } }])).toEqual([]);
    // A deleted record is not written.
    await inTenant(
      k.tenant,
      `update ${tableOfCase(k)} set deleted_at = now() where id = $1::uuid`,
      [second.id],
      'migrator',
    );
    expect(await write([{ id: second.id, values: { [a]: 9 } }])).toEqual([]);
    expect(await valuesOf(k, a)).toEqual([5]);
    expect(await metaOf(k)).toEqual(meta.slice(0, 1));
    expect(await write([{ id: first.id, values: { [a]: null } }])).toEqual([first.id]);
    expect(await valuesOf(k, a)).toEqual([null]);
  }, 120_000);
});

/** Waits until a backend waits for a lock that backend `pid` holds (10 seconds at most). */
async function waitUntilBlocked(k: Case, pid: number): Promise<void> {
  const until = Date.now() + 10_000;
  while (Date.now() < until) {
    const [row] = await inTenant<{ n: number }>(
      k.tenant,
      'select count(*)::int as n from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
      [pid],
    );
    if ((row?.n ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('the save never waited for the slice');
}
