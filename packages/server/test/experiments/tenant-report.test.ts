// The report of a tenant's own test and its kept verdicts (TAB2S04c): the cases both homes share, what a change
// leaves beside the events and when there is none, and a test of another tenant.
// `pnpm test:split` runs it with the platform, the tenants `a` and `b`, and the tenant `far` in three databases.
import {
  type Actor,
  commitChange,
  getTenantDb,
  type SqlRunner,
  type TenantDb,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, tenantDatabases } from '@erp/db/testing';
import {
  keepTenantVerdict,
  measureTenantSlice,
  openTenantForVerdict,
  purgeTenantUnits,
  putTenantTotals,
  readTenantTest,
  stopTenantTest,
  tenantFiguresOf,
  tenantReportOf,
} from '@erp/server/experiments';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  at,
  crowd,
  evenly,
  goal,
  iso,
} from '../../../server-admin/test/experiments/figure-stories/home.ts';
import { dying } from './faulty-db.ts';
import { measuredKinds, useMeasuredKinds } from './measured-kinds.ts';
import {
  asTenantOwner,
  changeTenantTest,
  deleteIndexRows,
  idFromAhead,
  indexOf,
  plantPlanned,
  plantTest,
  tenantEvents,
  traces,
} from './planted-tests.ts';
import { AHEAD } from './report-as-verdict.ts';
import { type ReportHome, tellReportCases } from './report-cases.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await closeConnections();
  vi.resetModules();
});

const SYSTEM: Actor = { userId: null, staffId: null, requestId: 'tenant-report' };
const PERSON: Actor = { ...SYSTEM, userId: newId() };
const DAY = 86_400_000;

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
let home: ReportHome;
let undoKinds = (): void => {};

beforeAll(async () => {
  undoKinds = useMeasuredKinds();
  a = await newTenant();
  b = await newTenant();
  far = await newTenant(tenantDatabases().at(-1)?.id);
  home = homeOf(a);
});
afterAll(async () => {
  undoKinds();
  await deleteIndexRows(tenants.map(({ tenantId }) => tenantId));
  for (const { tenantId } of tenants) await purgeTenant(tenantId);
});

/** The change, with `wrap` around its connection. */
const commitWith =
  (wrap: <T extends SqlRunner>(tx: T) => T): typeof commitChange =>
  (db, change) =>
    commitChange(db, {
      ...change,
      validate: (tx) => change.validate(wrap(tx)),
      apply: (tx) => change.apply(wrap(tx)),
    });

const homeOf = (t: Tenant): ReportHome => ({
  measured: measuredKinds().tenant.key,
  open: (over) => plantTest(t, over),
  read: (id) => readTenantTest(t.db, id),
  change: (id, over) => changeTenantTest(t, id, over),
  plant: (id, units) => plantPlanned(t, id, units),
  async plantMany(id, n) {
    await asTenantOwner(
      t,
      `insert into tenant.experiment_units
         (tenant_id, test_id, unit, version, stage, share, seen_at, due_at)
       select $1::uuid, $2::uuid, 'visitor:' || i, case when i % 2 = 0 then 'a' else 'b' end, 1, 5000,
              $3::timestamptz + i * interval '1 second', $3::timestamptz + interval '20 days'
         from generate_series($4::int - 1, 0, -1) i`,
      [t.tenantId, id, iso(1), n],
    );
  },
  async plantTotal(id, { goal: key, stage, version, n, sum, squares, hits }) {
    await asTenantOwner(
      t,
      `insert into tenant.experiment_totals
         (tenant_id, test_id, goal, stage, version, source, n, sum, squares, hits)
       values ($1::uuid, $2::uuid, $3, $4, $5, 'units', $6, $7, $8, $9)`,
      [t.tenantId, id, key, stage, version, n, sum, squares, hits],
    );
  },
  put: (testId, source, rows) => putTenantTotals(t.db, SYSTEM, { testId, source, seq: 1, rows }),
  slice: async (id, now, size) =>
    (await measureTenantSlice(t.db, commitChange, SYSTEM, id, now, size ? { size } : {})).settled,
  report: (id, now, between) => {
    if (!between) return tenantReportOf(t.db, id, now);
    const read: TenantDb['read'] = (fn) =>
      t.db.read((tx) =>
        fn({
          ...tx,
          query: async (text, params) => {
            const rows = await tx.query(text, params);
            await between();
            return rows as never;
          },
        }),
      );
    return tenantReportOf({ ...t.db, read }, id, now);
  },
  figures: (id) => tenantFiguresOf(t.db, id),
  keep: (id, now, { dies = false } = {}) =>
    keepTenantVerdict(t.db, dies ? commitWith(dying) : commitChange, SYSTEM, id, now),
  openFor: (now) => openTenantForVerdict(t.db, now),
  events: (id) => tenantEvents(t, id),
  async plantVerdict(id, detail, when) {
    await asTenantOwner(
      t,
      `insert into tenant.experiment_events (tenant_id, id, test_id, event, detail, origin, at)
       values ($1::uuid, $2::uuid, $3::uuid, 'verdict', $4::text::jsonb, 'watch', $5::timestamptz)`,
      [t.tenantId, idFromAhead(), id, JSON.stringify(detail), when],
    );
  },
  stop: (id, now) =>
    stopTenantTest(t.db, SYSTEM, id, { outcome: 'stopped', code: 'by_hand' }, { now }),
  async purge(id) {
    const ended = (await readTenantTest(t.db, id))?.endedAt ?? '';
    const later = new Date(Date.parse(ended) + 31 * DAY);
    const { deleted } = await purgeTenantUnits(t.db, (change) => commitChange(t.db, change), later);
    expect(deleted).toBeGreaterThan(0);
  },
});

const CHOSEN = { ...evenly, goals: [goal('chosen_1d')] };

tellReportCases(() => home);

describe('a kept verdict is one change', () => {
  it('with one audit row and one outbox entry without a figure; without news there is none', async () => {
    const id = await plantTest(a, CHOSEN);
    let changes = 0;
    const counting: typeof commitChange = (db, change) => {
      changes += 1;
      return commitChange(db, change);
    };
    const keep = (now: Date) => keepTenantVerdict(a.db, counting, SYSTEM, id.toUpperCase(), now);
    await home.put(id, 'account', AHEAD);
    await keep(at(14));
    await keep(at(15));
    expect(changes).toBe(1);
    const { audits, outbox } = await traces(a, id);
    const action = 'experiments.verdict';
    expect(audits.filter((row) => row.action === action)).toEqual([
      {
        action,
        object_kind: 'experiment',
        actor_user_id: null,
        actor_staff_id: null,
        detail: { state: 'winner', winner: 'b' },
      },
    ]);
    expect(outbox.filter((row) => row.topic === action)).toEqual([
      { topic: action, payload: { testId: id, verdict: 'winner', winner: 'b' } },
    ]);
    // The index on the platform side hears nothing of a verdict.
    expect((await indexOf(a.tenantId))[id]).toBeUndefined();
  });

  it('that a person of the tenant cannot make', async () => {
    const id = await plantTest(a, CHOSEN);
    await expect(keepTenantVerdict(a.db, commitChange, PERSON, id, at(3))).rejects.toMatchObject({
      name: 'ForbiddenError',
    });
    expect(await tenantEvents(a, id)).toEqual([]);
  });
});

describe('a test of another tenant', () => {
  it.each<[string, () => Tenant]>([
    ['in the same database', () => b],
    ['in the furthest database of the run', () => far],
  ])('%s is not found, and nothing is kept', async (_where, of) => {
    const other = of();
    const id = await plantTest(other, CHOSEN);
    await homeOf(other).put(id, 'account', AHEAD);
    const before = await traces(other, id);
    for (const ask of [
      () => tenantReportOf(a.db, id, at(14)),
      () => tenantFiguresOf(a.db, id),
      () => keepTenantVerdict(a.db, commitChange, SYSTEM, id, at(14)),
    ]) {
      await expect(ask()).rejects.toMatchObject({ code: 'not_found' });
    }
    expect(await openTenantForVerdict(a.db, at(14))).not.toContain(id);
    expect(await traces(other, id)).toEqual(before);
    expect((await tenantReportOf(other.db, id, at(14))).verdict).toBe('winner');
  });

  it('with the same id as one of this tenant adds nothing; every statement names the tenant', async () => {
    const id = await plantTest(a, { ...CHOSEN, kind: home.measured });
    await plantPlanned(a, id, crowd('ab', 100, { from: at(1) }));
    await plantTest(b, { ...CHOSEN, id, kind: home.measured });
    await plantPlanned(b, id, crowd('b', 300, { from: at(0, 12) }));
    await homeOf(b).put(id, 'account', AHEAD);
    await homeOf(b).keep(id, at(14));

    const asked: [text: string, params: readonly unknown[] | undefined][] = [];
    const listening = <T extends SqlRunner>(tx: T): T => ({
      ...tx,
      query: (text: string, params?: readonly unknown[]) => {
        asked.push([text, params]);
        return tx.query(text, params);
      },
    });
    const db: TenantDb = { ...a.db, read: (fn) => a.db.read((tx) => fn(listening(tx))) };
    const commit = commitWith(listening);
    await keepTenantVerdict(db, (_db, change) => commit(a.db, change), SYSTEM, id, at(14));
    expect(await tenantReportOf(db, id, at(14))).toMatchObject({
      verdict: 'too_early',
      units: { a: 0, b: 0 },
    });
    expect(await tenantFiguresOf(db, id)).toEqual([]);
    expect(await openTenantForVerdict(db, at(14))).toContain(id);
    // The look before the change; the lock, the figures, the counts and two events in it; the three reads.
    expect(asked).toHaveLength(9);
    for (const [text, params] of asked) {
      expect(params?.[0]).toBe(a.tenantId);
      // As often as a table of the tenant is named, the tenant is.
      const tables = text.match(/\b(?:from|into) tenant\./g)?.length ?? 0;
      const named = text.match(/tenant_id = \$1::uuid|values \(\$1::uuid/g)?.length ?? 0;
      expect(tables).toBeGreaterThan(0);
      expect(named, text).toBe(tables);
    }
    expect((await tenantEvents(a, id)).map(({ detail }) => detail)).toEqual([
      { stage: 1, units: 200, counts: { a: 100, b: 100 } },
      { state: 'too_early', winner: null, drop: [], leadsDiffer: false },
    ]);
  });
});
