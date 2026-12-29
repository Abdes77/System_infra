// What the stories FS08 to FS10 cannot show of totals handed in for a tenant's own test (TAB2S04b): every
// refusal alone, calls at once, what a change leaves beside the figures and when it leaves nothing, a process
// that dies in it, and a test of another tenant.
// `pnpm test:split` runs it with the platform, the tenants `a` and `b`, and the tenant `far` in three databases.
import { type Actor, getTenantDb, type SqlRunner, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, tenantDatabases } from '@erp/db/testing';
import {
  checkTotals,
  type PutTotals,
  putTenantTotals,
  stopTenantTest,
  type TestRow,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { iso, stage } from '../../../server-admin/test/experiments/figure-stories/home.ts';
import { dying } from './faulty-db.ts';
import {
  clicked,
  DRAFT,
  GOOD,
  HANDED_TEST,
  MIXED,
  paid,
  REFUSED,
  rowsOf,
} from './handed-totals.ts';
import {
  asTenantOwner,
  deleteIndexRows,
  indexOf,
  NO_TRACE,
  plantTest,
  tenantTotals,
  traces,
} from './planted-tests.ts';
import { platformRow } from './platform-tests.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** What a test puts around the connection of a change; nothing unless it says so. */
const change = vi.hoisted(() => ({ wrap: null as null | (<T extends SqlRunner>(tx: T) => T) }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const commitChange: typeof real.commitChange = (db, asked) => {
    const { wrap } = change;
    if (!wrap) return real.commitChange(db, asked);
    return real.commitChange(db, {
      ...asked,
      validate: (tx) => asked.validate(wrap(tx)),
      apply: (tx) => asked.apply(wrap(tx)),
    });
  };
  return { ...real, commitChange };
});

const SYSTEM: Actor = { userId: null, staffId: null, requestId: 'tenant-totals' };
const STAFF: Actor = { ...SYSTEM, staffId: newId() };
const PERSON: Actor = { ...SYSTEM, userId: newId() };

interface Tenant extends TestTenant {
  db: TenantDb;
}
const tenants: Tenant[] = [];
async function newTenant(database = 'main'): Promise<Tenant> {
  const t = await createTestTenant({ database });
  const tenant = { ...t, db: getTenantDb(t.tenantId) };
  tenants.push(tenant);
  return tenant;
}
let a: Tenant;
let b: Tenant;
let far: Tenant;

beforeAll(async () => {
  a = await newTenant();
  b = await newTenant();
  far = await newTenant(tenantDatabases().at(-1)?.id);
});
afterEach(() => {
  change.wrap = null;
});
afterAll(async () => {
  await deleteIndexRows(tenants.map(({ tenantId }) => tenantId));
  for (const { tenantId } of tenants) await purgeTenant(tenantId);
});

const open = (t: Tenant, over: Partial<TestRow> = {}) => plantTest(t, { ...HANDED_TEST, ...over });
const put = (t: Tenant, testId: string, over: Partial<PutTotals> = {}, actor = SYSTEM) =>
  putTenantTotals(t.db, actor, { testId, source: 'account', seq: 5, rows: GOOD, ...over });
async function holds(t: Tenant, testId: string, rows: PutTotals['rows']): Promise<void> {
  const now = await tenantTotals(t, testId);
  expect(now).toHaveLength(rows.length);
  expect(now).toEqual(expect.arrayContaining(rows.map((row) => ({ ...row, source: 'account' }))));
}
const audited = async (t: Tenant, testId: string) =>
  (await traces(t, testId)).audits.map(({ detail }) => detail);

describe('a call that is refused writes nothing', () => {
  it.each(REFUSED)('$what', async ({ over, issues }) => {
    const id = await open(a);
    await put(a, id);
    const before = await traces(a, id);
    await expect(put(a, id, { seq: 9, ...over })).rejects.toMatchObject({
      name: 'ExperimentError',
      code: 'invalid',
      issues,
    });
    await holds(a, id, GOOD);
    expect(await traces(a, id)).toEqual(before);
    // Its `seq` was not kept either.
    await put(a, id, { seq: 6, rows: rowsOf(6) });
    await holds(a, id, rowsOf(6));
  });

  it('of a test nobody knows, and of one that is not open', async () => {
    for (const id of [newId(), 'no id']) {
      await expect(put(a, id), id).rejects.toMatchObject({ code: 'not_found' });
    }
    const id = await open(a);
    await stopTenantTest(a.db, STAFF, id, { outcome: 'stopped', code: 'by_hand' });
    const over = { state: 'ended', outcome: 'stopped', endedAt: iso(2) } as const;
    for (const closed of [id, await open(a, over), await open(a, DRAFT)]) {
      await expect(put(a, closed)).rejects.toMatchObject({ code: 'wrong_state' });
      expect(await tenantTotals(a, closed)).toEqual([]);
    }
  });

  it('of a person of the tenant', async () => {
    const id = await open(a);
    await expect(put(a, id, {}, PERSON)).rejects.toMatchObject({ name: 'ForbiddenError' });
    expect(await tenantTotals(a, id)).toEqual([]);
    expect(await traces(a, id)).toEqual(NO_TRACE);
  });
});

it('the check takes 500 rows, and names every fault of a call at once', () => {
  const four = ['a', 'b', 'c', 'd'] as const;
  const shares = { a: 2500, b: 2500, c: 2500, d: 2500 };
  const [first] = platformRow().versions;
  const test = platformRow({
    ...HANDED_TEST,
    versions: four.map((key) => ({ ...(first as TestRow['versions'][number]), key })),
    stages: Array.from({ length: 125 }, (_, i) => stage(i + 1, i, shares)),
  });
  const rows = test.stages.flatMap(({ no }) =>
    four.map((version) => clicked(version, 1, 1, { stage: no })),
  );
  const input = { testId: test.id, source: 'x'.repeat(60), seq: 0 };
  expect(rows).toHaveLength(500);
  expect(() => checkTotals(test, { ...input, rows })).not.toThrow();
  const bad = { ...input, seq: 0.5, rows: [clicked('a', 1, 2, { sum: 1 }), clicked('b', -1, 0)] };
  expect(() => checkTotals(test, bad)).toThrow(
    expect.objectContaining({
      issues: [
        { path: 'seq', code: 'whole' },
        { path: 'rows[0].hits', code: 'above_n' },
        { path: 'rows[1].n', code: 'range' },
      ],
    }),
  );
});

describe('a change', () => {
  it('leaves one audit row and one outbox entry without a figure; a lower seq leaves none', async () => {
    const id = await open(a);
    const at = { source: 'account', seq: 20261223 };
    await put(a, id.toUpperCase(), at, STAFF);
    expect(await traces(a, id)).toEqual({
      audits: [
        {
          action: 'experiments.totals',
          object_kind: 'experiment',
          actor_user_id: null,
          actor_staff_id: STAFF.staffId,
          detail: { ...at, rows: 3 },
        },
      ],
      outbox: [{ topic: 'experiments.totals', payload: { testId: id, ...at } }],
      events: [],
    });
    await put(a, id, { seq: at.seq - 1, rows: rowsOf(1) });
    expect(await audited(a, id)).toHaveLength(1);
    expect((await traces(a, id)).outbox).toHaveLength(1);
    await holds(a, id, GOOD);

    // The day corrected, with the stage that began in the meantime.
    const corrected = [clicked('a', 90, 9), ...paid('b', 3, 700, 2)];
    await put(a, id, { ...at, rows: corrected });
    await holds(a, id, corrected);
    await put(a, id, { ...at, rows: [] });
    await holds(a, id, [clicked('a', 0, 0)]);
    await put(a, id, { seq: at.seq - 1 });
    await holds(a, id, [clicked('a', 0, 0)]);
    expect(await audited(a, id)).toEqual([3, 3, 0].map((rows) => ({ ...at, rows })));
    // The index on the platform side hears nothing of figures.
    expect((await indexOf(a.tenantId))[id]).toBeUndefined();
  });

  it('whose process dies between its two writes leaves what was there', async () => {
    const id = await open(a);
    await put(a, id);
    const before = await traces(a, id);
    change.wrap = dying;
    await expect(put(a, id, { seq: 6, rows: rowsOf(6) })).rejects.toThrow('the process died');
    change.wrap = null;
    await holds(a, id, GOOD);
    expect(await traces(a, id)).toEqual(before);
  });

  it('stores every digit', async () => {
    const id = await open(a);
    const most = Number.MAX_SAFE_INTEGER;
    await put(a, id, { rows: paid('b', most, 1).map((row) => ({ ...row, squares: 2 ** 80 })) });
    const text = await asTenantOwner(
      a,
      `select sum::text, squares::text from tenant.experiment_totals
        where tenant_id = $1::uuid and test_id = $2::uuid`,
      [a.tenantId, id],
    );
    const digits = { sum: '9007199254740991', squares: '1208925819614629174706176' };
    expect(text).toEqual([digits, digits]);
  });
});

it('ten calls at once leave the highest seq, and an audit row only for those that were set', async () => {
  for (let round = 0; round < 5; round += 1) {
    const id = await open(a);
    await Promise.all(MIXED.map((seq) => put(a, id, { seq, rows: rowsOf(seq) })));
    await holds(a, id, rowsOf(10));
    const seqs = (await audited(a, id)).map((detail) => (detail as { seq: number }).seq);
    expect(Math.max(...seqs)).toBe(10);
    expect(new Set(seqs).size).toBe(seqs.length);
    expect((await traces(a, id)).outbox).toHaveLength(seqs.length);
  }
});

describe('a test of another tenant', () => {
  it.each<[string, () => Tenant]>([
    ['in the same database', () => b],
    ['in the furthest database of the run', () => far],
  ])('%s is not found, and nothing is written', async (_where, of) => {
    const other = of();
    const id = await open(other);
    await put(other, id);
    const before = await traces(other, id);
    await expect(put(a, id, { seq: 9, rows: [] })).rejects.toMatchObject({ code: 'not_found' });
    await holds(other, id, GOOD);
    expect(await traces(other, id)).toEqual(before);
    expect(await tenantTotals(a, id)).toEqual([]);
    expect(await traces(a, id)).toEqual(NO_TRACE);
  });

  it('with the same id as one of this tenant stays as it is; every statement names the tenant', async () => {
    const id = await open(a);
    await open(b, { id });
    await put(b, id, { seq: 9 });
    const asked: [text: string, params: readonly unknown[] | undefined][] = [];
    change.wrap = (tx) => ({
      ...tx,
      query: (text: string, params?: readonly unknown[]) => {
        asked.push([text, params]);
        return tx.query(text, params);
      },
    });
    await put(a, id, { seq: 1, rows: rowsOf(1) });
    // The test, the lock, the look at the seq, the two writes.
    expect(asked).toHaveLength(5);
    for (const [text, params] of asked) {
      expect(text).toMatch(
        /where tenant_id = \$1::uuid|\(tenant_id, [^)]*\)\s*select \$1::uuid|totals:' \|\| \$1::text/,
      );
      expect(params?.[0]).toBe(a.tenantId);
    }
    await holds(a, id, rowsOf(1));
    await holds(b, id, GOOD);
  });
});
