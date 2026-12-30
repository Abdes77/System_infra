// Scoped reads through the record index agree with the scan (step TPERFS02b, QPERF.2): a read
// whose rule is "my units" over a flagged, ready `orgUnit` field takes candidates from the read
// condition, and every page (ids in order, values, `nextCursor`, notice) equals the same `list`
// with `RECORD_INDEX=off`. The cases of the brief, on both storage settings, with lowered plan
// limits so that a lookup, the walk and the scan all answer on a small data set; the tenant's own
// record layout (`pnpm test:legacy` runs the file on the legacy one).
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  restoreProcessEnv,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AccessRule, ListQuery, RecordRow, RecordStore } from '../../src/index.ts';
import {
  type IndexPlanCounts,
  indexPlanCounts,
  resetIndexPlanCounts,
  resetIndexPlanLimits,
  setIndexPlanLimits,
} from '../../src/store/index-plan.ts';
import { systemPolicy } from '../../src/system.ts';
import {
  asOwner,
  expr,
  fieldId,
  idsOf,
  inIds,
  padded,
  pagesOf,
  readPolicy,
  STORAGES,
  scopeSchema,
  setReady,
  storeOf,
  typeIn,
  unitIn,
} from './fixture.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

vi.stubEnv('RECORD_INDEX', '');

/** Lowered so that 91 records reach every path: one unit (13 entries) is a lookup, two are not. */
const LIMITS = { lookupMax: 20, walkSizes: [8, 40] as [number, number], spreadFactor: 4 };
const COUNT = 91;
/** Records written at once: the writes are independent. */
const BATCH = 10;
const DATES = Array.from({ length: 9 }, (_, k) => `2026-0${1 + (k % 9)}-1${k % 3}`);
const OPTIONS = ['todo', 'doing', 'done'];

afterEach(() => {
  resetIndexPlanLimits();
  resetIndexPlanCounts();
});

describe.each(STORAGES)('scoped reads through the index on %s storage', (storage) => {
  const schema = scopeSchema();
  const type = typeIn(schema, storage);
  const UNIT = fieldId(type, 'unit');
  const NUMBER = fieldId(type, 'number');
  const DATE = fieldId(type, 'date');
  const CHOICE = fieldId(type, 'choice');
  const TEXT = fieldId(type, 'text');
  const REFERENCE = fieldId(type, 'reference');
  let tenant: TestTenant;
  let other: TestTenant;
  let writer: RecordStore;
  const units: string[] = [];
  const rows: RecordRow[] = [];

  const valuesOf = (i: number, unit: string | undefined) => ({
    [TEXT]: `r${String(i).padStart(3, '0')}`,
    [NUMBER]: (i * 7) % 23,
    [DATE]: DATES[i % DATES.length] as string,
    [CHOICE]: OPTIONS[i % 3] as string,
    ...(unit ? { [UNIT]: unit } : {}),
  });

  beforeAll(async () => {
    // The lookups and walks of the record index, which only the types of the shared record table have.
    [tenant, other] = await Promise.all([
      createTestTenant({ placement: 'shared' }),
      createTestTenant({ placement: 'shared' }),
    ]);
    writer = storeOf(tenant, schema, systemPolicy());
    for (let i = 0; i < 6; i++) units.push(await unitIn(tenant));
    for (let start = 0; start < COUNT; start += BATCH) {
      const batch = Array.from({ length: Math.min(BATCH, COUNT - start) }, (_, k) => start + k);
      // Every seventh record has no unit; `rows` keeps the order of `i`.
      const written = await Promise.all(
        batch.map((i) =>
          writer.create(type.id, {
            values: valuesOf(i, i % 7 === 6 ? undefined : units[i % 6]),
          }),
        ),
      );
      rows.push(...written);
    }
    await setReady(tenant, type, [UNIT, NUMBER, DATE, CHOICE], true);
    // The second tenant holds records with the same unit ids (its own units, the same ids).
    for (const id of units) {
      await asOwner(
        other,
        `insert into tenant.org_units (tenant_id, id, parent_id, kind, name)
         values ($1::uuid, $2::uuid, null, 'branch', '{"en":"Unit"}'::jsonb)`,
        [other.tenantId, id],
      );
    }
    const otherWriter = storeOf(other, schema, systemPolicy());
    await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        otherWriter.create(type.id, { values: valuesOf(i, units[i % 6]) }),
      ),
    );
    await setReady(other, type, [UNIT, NUMBER, DATE, CHOICE], true);
  }, 120_000);
  afterAll(async () => {
    await Promise.all([purgeTenant(tenant.tenantId), purgeTenant(other.tenantId)]);
  });

  /**
   * Reads `q` under `read` (with `hidden`) with the index and with `RECORD_INDEX=off`, expects
   * equal pages, and returns the counters of the read with the index and its ids.
   */
  async function agree(
    read: AccessRule,
    q: Omit<ListQuery, 'typeId'> = {},
    hidden: string[] = [],
  ): Promise<{ counts: IndexPlanCounts; ids: string[] }> {
    const store = storeOf(tenant, schema, readPolicy(type, read, hidden));
    const query = { typeId: type.id, limit: 5, ...q };
    const scanned = await pagesOf(store, query, true);
    setIndexPlanLimits(LIMITS);
    resetIndexPlanCounts();
    const indexed = await pagesOf(store, query);
    const counts = indexPlanCounts();
    resetIndexPlanLimits();
    expect(indexed).toEqual(scanned);
    return { counts, ids: idsOf(indexed) };
  }

  const scoped = (ids: readonly string[]): AccessRule => ({
    allow: true,
    when: expr(inIds(UNIT, ids)),
  });
  /** The ids of the records whose unit is one of `ids`, in no order. */
  const holding = (ids: readonly string[]) =>
    rows.filter((r) => ids.includes(r.values[UNIT] as string)).map((r) => r.id);

  it('a scope alone is a lookup on the unit field', async () => {
    const { counts, ids } = await agree(scoped([units[0] as string]));
    expect(counts.lookup).toBeGreaterThan(0);
    expect(counts.scan).toBe(0);
    expect(ids.sort()).toEqual(holding([units[0] as string]).sort());
  });

  it('a scope beside a filter lookup on another field takes the step with fewer entries', async () => {
    const one = await agree(scoped([units[1] as string]), {
      filter: expr({ op: 'eq', left: { field: CHOICE }, right: { value: 'doing' } }),
    });
    expect(one.counts.lookup).toBeGreaterThan(0);
    expect(one.counts.scan).toBe(0);
    // Two units are too many entries; the filter's number lookup is few.
    const two = await agree(scoped(units.slice(0, 2)), {
      filter: expr({ op: 'in', left: { field: NUMBER }, right: [{ value: 3 }, { value: 5 }] }),
    });
    expect(two.counts.lookup).toBeGreaterThan(0);
    expect(two.counts.scan).toBe(0);
  });

  it('a scope with a walk sort and cursors walks once per page, ties and two keys included', async () => {
    const wide = scoped(units.slice(0, 4));
    for (const sort of [
      [{ field: NUMBER, dir: 'asc' as const }],
      [{ field: DATE, dir: 'desc' as const }],
      [
        { field: DATE, dir: 'asc' as const },
        { field: TEXT, dir: 'desc' as const },
      ],
    ]) {
      const { counts, ids } = await agree(wide, { sort, limit: 4 });
      expect(counts.walk2, JSON.stringify(sort)).toBeGreaterThan(0);
      expect(counts.walk1).toBe(0);
      expect(ids.length).toBe(holding(units.slice(0, 4)).length);
    }
    // With a filter that matches a few records of the scope: the walk stops at the page.
    const { counts } = await agree(wide, {
      sort: [{ field: NUMBER, dir: 'desc' }],
      filter: expr({ op: 'eq', left: { field: CHOICE }, right: { value: 'done' } }),
      limit: 3,
    });
    expect(counts.walk2 + counts.scan).toBeGreaterThan(0);
  });

  /** The time a test with a scope of thousands of ids may take under the load of `pnpm verify`. */
  const LONG = 30_000;

  it.each([450, 10_000])(
    'a scope of %i ids, padded with ids no record holds: the lookup and the walk',
    async (total) => {
      const ids = padded([units[2] as string], total);
      const { counts, ids: got } = await agree(scoped(ids), { limit: 25 });
      expect(counts.lookup).toBeGreaterThan(0);
      expect(counts.scan).toBe(0);
      expect(got.sort()).toEqual(holding([units[2] as string]).sort());
      const walked = await agree(scoped(padded(units.slice(0, 3), total)), {
        sort: [{ field: NUMBER, dir: 'asc' }],
        limit: 10,
      });
      expect(walked.counts.walk2).toBeGreaterThan(0);
    },
    LONG,
  );

  it('a scope and another condition: the lookup keeps the other condition', async () => {
    const read: AccessRule = {
      allow: true,
      when: expr({
        op: 'and',
        args: [
          { op: 'gte', left: { field: NUMBER }, right: { value: 10 } },
          inIds(UNIT, [units[3] as string]),
        ],
      }),
    };
    const { counts, ids } = await agree(read);
    expect(counts.lookup).toBeGreaterThan(0);
    const want = rows.filter(
      (r) => r.values[UNIT] === units[3] && (r.values[NUMBER] as number) >= 10,
    );
    expect(ids.sort()).toEqual(want.map((r) => r.id).sort());
    expect(want.length).toBeGreaterThan(0);
  });

  it('two roles (the scope or another condition) and a via branch give no candidates', async () => {
    const twoRoles: AccessRule = {
      allow: true,
      when: expr({
        op: 'or',
        args: [
          inIds(UNIT, [units[0] as string]),
          { op: 'eq', left: { field: CHOICE }, right: { value: 'done' } },
        ],
      }),
    };
    const withVia: AccessRule = {
      allow: true,
      when: expr(inIds(UNIT, [units[0] as string])),
      via: [{ field: REFERENCE }],
    };
    for (const read of [twoRoles, withVia]) {
      const { counts, ids } = await agree(read);
      // Today's plan: no filter and no sort is the scan.
      expect(counts.lookup + counts.walk1 + counts.walk2).toBe(0);
      expect(counts.scan).toBeGreaterThan(0);
      expect(ids.length).toBeGreaterThanOrEqual(holding([units[0] as string]).length);
    }
  });

  it('an empty scope and eq with the primary unit', async () => {
    // `expandRoleVarsChecked` of an empty `user.orgUnits`: false, the node kept for the type check.
    const empty: AccessRule = {
      allow: true,
      when: expr({
        op: 'or',
        args: [
          { op: 'or', args: [] },
          { op: 'and', args: [inIds(UNIT, [newId()]), { op: 'or', args: [] }] },
        ],
      }),
    };
    const none = await agree(empty);
    expect(none.ids).toEqual([]);
    const primary: AccessRule = {
      allow: true,
      when: expr({ op: 'eq', left: { field: UNIT }, right: { value: units[4] as string } }),
    };
    const { counts, ids } = await agree(primary);
    expect(counts.lookup).toBeGreaterThan(0);
    expect(ids.sort()).toEqual(holding([units[4] as string]).sort());
  });

  it('a hidden unit field serves as the source and stays hidden', async () => {
    const { counts, ids } = await agree(scoped([units[5] as string]), {}, [UNIT]);
    expect(counts.lookup).toBeGreaterThan(0);
    expect(ids.sort()).toEqual(holding([units[5] as string]).sort());
    const store = storeOf(tenant, schema, readPolicy(type, scoped([units[5] as string]), [UNIT]));
    setIndexPlanLimits(LIMITS);
    const page = await store.list({ typeId: type.id, limit: 200 });
    expect(page.rows.length).toBeGreaterThan(0);
    for (const row of page.rows) expect(Object.keys(row.values)).not.toContain(UNIT);
  });

  it('a unit field that is not flagged or not ready is answered as today', async () => {
    const plain = scopeSchema(false);
    const plainType = typeIn(plain, storage);
    const notFlagged = storeOf(tenant, plain, readPolicy(plainType, scoped([units[0] as string])));
    const q = { typeId: type.id, limit: 5 };
    const scanned = await pagesOf(notFlagged, q, true);
    setIndexPlanLimits(LIMITS);
    resetIndexPlanCounts();
    expect(await pagesOf(notFlagged, q)).toEqual(scanned);
    expect(indexPlanCounts().scan).toBe(scanned.length);
    expect(indexPlanCounts().lookup).toBe(0);
    resetIndexPlanLimits();

    await setReady(tenant, type, [UNIT], false);
    try {
      const { counts } = await agree(scoped([units[0] as string]));
      expect(counts.lookup).toBe(0);
      expect(counts.scan).toBeGreaterThan(0);
    } finally {
      await setReady(tenant, type, [UNIT], true);
    }
  });

  it('a record whose unit is changed, cleared or deleted between two reads', async () => {
    const unit = units[0] as string;
    const before = await agree(scoped([unit]));
    const [moved, cleared, deleted] = rows.filter((r) => r.values[UNIT] === unit);
    if (!moved || !cleared || !deleted) throw new Error('fewer than three records in the unit');
    const added = rows.find((r) => r.values[UNIT] === units[1]) as RecordRow;
    const changes = [
      [moved, { [UNIT]: units[1] as string }],
      [cleared, { [UNIT]: null }],
      [added, { [UNIT]: unit }],
    ] as const;
    for (const [row, values] of changes) {
      const next = await writer.update(type.id, row.id, {
        expectedVersion: row.version,
        values,
      });
      rows[rows.indexOf(row)] = next;
    }
    await writer.remove(type.id, deleted.id, { expectedVersion: deleted.version });
    rows.splice(rows.indexOf(deleted), 1);
    const after = await agree(scoped([unit]));
    expect(after.counts.lookup).toBeGreaterThan(0);
    expect(after.ids).not.toContain(moved.id);
    expect(after.ids).not.toContain(cleared.id);
    expect(after.ids).not.toContain(deleted.id);
    expect(after.ids).toContain(added.id);
    expect(after.ids.length).toBe(before.ids.length - 2);
  });

  it('a second tenant holding records with the same unit ids adds nothing', async () => {
    const { ids } = await agree(scoped(units), { sort: [{ field: NUMBER, dir: 'asc' }] });
    const own = new Set(rows.map((r) => r.id));
    expect(ids.length).toBe(holding(units).length);
    for (const id of ids) expect(own.has(id)).toBe(true);
    const looked = await agree(scoped([units[1] as string]));
    for (const id of looked.ids) expect(own.has(id)).toBe(true);
  });

  it(
    'the largest scope ACCESS_PARAMS_MAX allows: 20,000 ids in 100 chunks',
    async () => {
      const ids = padded([units[3] as string], 20_000);
      const { counts, ids: got } = await agree(scoped(ids), { limit: 25 });
      expect(counts.lookup).toBeGreaterThan(0);
      expect(counts.scan).toBe(0);
      expect(got.sort()).toEqual(holding([units[3] as string]).sort());
    },
    LONG,
  );
});
