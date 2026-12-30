// An `orgUnit` field in the record index and in filters (step T12CS03; design part 12, 2.6):
// a save keeps the field's entries in the column `v_id`, a ready indexed field serves `eq` and
// `in` through a `lookup` plan with the rows of a scan, and `in` over the field selects the same
// rows in `evaluate` and in SQL. On both storage settings.
import { getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  restoreProcessEnv,
} from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { evaluate } from '../../src/expr/index.ts';
import {
  createRecordStore,
  type Expr,
  fillRecordIndex,
  type ListQuery,
  type RecordRow,
  type RecordStore,
} from '../../src/index.ts';
import { indexPlanCounts, resetIndexPlanCounts } from '../../src/store/index-plan.ts';
import { systemPolicy } from '../../src/system.ts';
import { recordTablesOf } from '../../src/testing.ts';
import { ADDED, asOwner, STORAGES, typeIn, unitIn, unitSchema } from './fixture.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const COUNT = 12;

describe.each(STORAGES)('an orgUnit field in the index on %s storage', (storage) => {
  const schema = unitSchema();
  const type = typeIn(schema, storage);
  const UNIT = ADDED[storage].unit;
  const user = newId();
  let tenant: TestTenant;
  let store: RecordStore;
  let units: string[] = [];
  let rows: RecordRow[] = [];

  /** The rows of `q`, every page, with the index or with `RECORD_INDEX=off`. */
  const all = async (q: ListQuery, off = false): Promise<RecordRow[]> => {
    const before = process.env.RECORD_INDEX;
    if (off) process.env.RECORD_INDEX = 'off';
    try {
      const out: RecordRow[] = [];
      let cursor: string | null = null;
      do {
        const page = await store.list(cursor ? { ...q, cursor } : q);
        out.push(...page.rows);
        cursor = page.nextCursor;
      } while (cursor !== null);
      return out;
    } finally {
      if (before === undefined) delete process.env.RECORD_INDEX;
      else process.env.RECORD_INDEX = before;
    }
  };
  const ids = (list: RecordRow[]) => list.map((r) => r.id).sort();

  /** A tenant with the units and the records of the cases, as `tenant`, `store`, `units`, `rows`. */
  const prepare = async (placement?: 'shared') => {
    tenant = await createTestTenant({ placement });
    units = [];
    rows = [];
    store = createRecordStore({
      db: getTenantDb(tenant.tenantId),
      schema,
      policy: systemPolicy(),
      actor: { userId: user, staffId: null, requestId: 'test.org-unit-index' },
      actorOrgUnitId: null,
    });
    for (let i = 0; i < 3; i++) units.push(await unitIn(tenant));
    for (let i = 0; i < COUNT; i++) {
      // Units A, B, C in turn; every fourth record has none.
      const unit = i % 4 === 3 ? undefined : units[i % 3];
      rows.push(await store.create(type.id, { values: unit ? { [UNIT]: unit } : {} }));
    }
  };
  /** Runs `run` in a tenant whose types are all in the shared record table: their index is the subject. */
  const inSharedTable = async (run: () => Promise<void>) => {
    const own = { tenant, store, units, rows };
    try {
      await prepare('shared');
      await run();
    } finally {
      if (tenant !== own.tenant) await purgeTenant(tenant.tenantId);
      ({ tenant, store, units, rows } = own);
    }
  };

  beforeAll(() => prepare(), 60_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it('keeps one entry per record with a value, in v_id only', () =>
    inSharedTable(async () => {
      // The index table of the tenant's own storage layout (design part-02 2.15).
      const { index } = await recordTablesOf(getTenantDb(tenant.tenantId));
      const entries = await asOwner<{
        record_id: string;
        v_id: string | null;
        others: number;
      }>(
        tenant,
        `select record_id::text as record_id, v_id::text as v_id,
              num_nonnulls(v_num, v_date, v_time, v_text)::int as others
         from ${index} where type_id = $1::uuid and field_id = $2::uuid`,
        [type.id, UNIT],
      );
      const want = rows
        .filter((r) => r.values[UNIT] !== undefined)
        .map((r) => ({ record_id: r.id, v_id: r.values[UNIT] as string, others: 0 }));
      const byId = (a: { record_id: string }, b: { record_id: string }) =>
        a.record_id.localeCompare(b.record_id);
      expect([...entries].sort(byId)).toEqual([...want].sort(byId));
      // A changed value moves the entry; a cleared one removes it.
      const first = rows[0] as RecordRow;
      const moved = await store.update(type.id, first.id, {
        expectedVersion: first.version,
        values: { [UNIT]: units[2] as string },
      });
      rows[0] = moved;
      const [entry] = await asOwner<{ v_id: string }>(
        tenant,
        `select v_id::text as v_id from ${index}
        where type_id = $1::uuid and field_id = $2::uuid and record_id = $3::uuid`,
        [type.id, UNIT, first.id],
      );
      expect(entry?.v_id).toBe(units[2]);
    }));

  it('serves eq and in through a lookup once ready, with the rows of a scan', () =>
    inSharedTable(async () => {
      // The fill marks the field ready (pass 2), with a clock past its 60-second rule.
      const budget = { remainingMs: () => 60_000, expired: () => false };
      const later = () => new Date(Date.now() + 5 * 60_000);
      let done = false;
      for (let i = 0; i < 10 && !done; i++) {
        done = (await fillRecordIndex(getTenantDb(tenant.tenantId), schema, budget, { now: later }))
          .done;
      }
      expect(done).toBe(true);
      const filters: Expr[] = [
        { v: 1, root: { op: 'eq', left: { field: UNIT }, right: { value: units[0] as string } } },
        {
          v: 1,
          root: {
            op: 'in',
            left: { field: UNIT },
            right: [{ value: units[0] as string }, { value: units[2] as string }],
          },
        },
      ];
      for (const filter of filters) {
        const q: ListQuery = { typeId: type.id, filter, limit: 5 };
        const scanned = await all(q, true);
        resetIndexPlanCounts();
        const looked = await all(q);
        expect(indexPlanCounts().lookup, JSON.stringify(filter)).toBeGreaterThan(0);
        expect(indexPlanCounts().scan, JSON.stringify(filter)).toBe(0);
        expect(looked).toEqual(scanned);
        expect(looked.length).toBeGreaterThan(0);
      }
    }));

  it('selects the same rows with in, in evaluate and in SQL', async () => {
    const filter: Expr = {
      v: 1,
      root: {
        op: 'in',
        left: { field: UNIT },
        right: [{ value: units[1] as string }, { value: units[2] as string }, { value: newId() }],
      },
    };
    const everything = await all({ typeId: type.id, limit: 200 });
    expect(everything).toHaveLength(COUNT);
    const scope = { user: { id: user }, now: new Date().toISOString() };
    const evaluated = everything.filter((row) => evaluate(filter, { type, row }, scope));
    for (const off of [true, false]) {
      expect(ids(await all({ typeId: type.id, filter }, off))).toEqual(ids(evaluated));
    }
    expect(evaluated.length).toBeGreaterThan(0);
    expect(evaluated.length).toBeLessThan(COUNT);
    // `ne` and `empty` agree too: a record without a unit is not `ne` (§4.3), but `empty`.
    const ne: Expr = {
      v: 1,
      root: { op: 'ne', left: { field: UNIT }, right: { value: units[1] as string } },
    };
    const empty: Expr = { v: 1, root: { op: 'empty', arg: { field: UNIT } } };
    for (const f of [ne, empty]) {
      const want = everything.filter((row) => evaluate(f, { type, row }, scope));
      expect(ids(await all({ typeId: type.id, filter: f }))).toEqual(ids(want));
    }
  });
});
