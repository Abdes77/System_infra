// The whole path of a test, once in each home (TAB2S07b): written down, started, 1,000 units drawn, its shares grown
// in between, results that come in time, late or never, totals handed in for a second goal, and the ticks of the
// home until there is a winner. Everything goes through the moves and the ticks as a product would call them; only
// the kind is a stand-in. What the report must say is counted here from the planted results, by hand and without
// the engine.
//
// The time runs in the arguments. Only the platform's units are seen by the clock of the database, all on day 0.
// erp_test is shared: the kinds here are this file's own, so no tick measures a test of another file.
import { randomUUID } from 'node:crypto';
import { type Actor, authDb, commitChange, getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { drawArm, type Stage, type TestInput, type VersionKey } from '@erp/experiments';
import {
  type By,
  createTenantTest,
  defineTestKind,
  noteTenantUnits,
  openTestOf,
  type PutTotals,
  putTenantTotals,
  readTenantTest,
  setTenantShares,
  startTenantTest,
  type TestReport,
  type TestRow,
  type TotalRow,
  tenantFiguresOf,
  tenantReportOf,
} from '@erp/server/experiments';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { passGatesForTests } from '../../../server/src/experiments/gates.ts';
import { removeTestKindForTests } from '../../../server/src/experiments/kinds.ts';
import { tenantTick } from '../../../server/src/experiments/tenant-tick.ts';
import { drawUnit } from '../../../server/src/experiments/units.ts';
import { answerMeasured, measuredKinds } from '../../../server/test/experiments/measured-kinds.ts';
import {
  deleteIndexRows,
  type StoredEvent,
  tenantEvents,
} from '../../../server/test/experiments/planted-tests.ts';
import { tickContext } from '../../../server/test/experiments/tick-context.ts';
import { dueUnitsStep, verdictsStep } from '../../src/experiments/figures.ts';
import {
  createPlatformTest,
  experimentsPart,
  figuresOf,
  putPlatformTotals,
  readPlatformTest,
  reportOf,
  setPlatformShares,
  startPlatformTest,
} from '../../src/experiments/index.ts';
import { goal } from './figure-stories/home.ts';
import { deleteFigures, eventsOf } from './figures-platform-home.ts';
import { testInput } from './stories/input.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const RUN = randomUUID().slice(0, 8);
const CURSORS = `tab2s07b_${RUN}`;
const DAY = 86_400_000;
const START = new Date();
const day = (days: number, hours = 0): Date =>
  new Date(START.getTime() + days * DAY + hours * 3_600_000);

const { platform, tenant } = measuredKinds();
const KINDS = {
  platform: { ...platform, key: `standin.path.platform.r${RUN}` },
  tenant: { ...tenant, key: `standin.path.tenant.r${RUN}` },
};

/** What the path does in a home. */
interface PathHome {
  kind: string;
  create(input: TestInput): Promise<string>;
  start(id: string, now: Date): Promise<void>;
  read(id: string): Promise<TestRow | null>;
  /** Draws these units and notes them; answers the version stored for each. */
  draw(id: string, units: readonly string[], now: Date): Promise<Map<string, VersionKey>>;
  setShares(id: string, shares: Stage['shares'], now: Date): Promise<void>;
  put(input: PutTotals): Promise<void>;
  tick(now: Date): Promise<unknown>;
  report(id: string, now: Date): Promise<TestReport>;
  figures(id: string): Promise<readonly TotalRow[]>;
  events(id: string): Promise<readonly StoredEvent[]>;
}

const made: string[] = [];
function onPlatform(): PathHome {
  const db = authDb('admin');
  const by: By = { origin: 'staff', staffId: newId() };
  const part = experimentsPart({ steps: [dueUnitsStep, verdictsStep] });
  return {
    kind: KINDS.platform.key,
    async create(input) {
      const { testId } = await db.transaction((tx) => createPlatformTest(tx, input, by));
      made.push(testId);
      return testId;
    },
    start: (id, now) =>
      db.transaction((tx) => startPlatformTest(tx, id, by, { codes: [], rev: 1 }, now)),
    read: (id) => readPlatformTest(db, id),
    async draw(id, units, now) {
      const open = openTestOf((await readPlatformTest(db, id)) as TestRow, 'platform');
      if (!open) throw new Error(`the test ${id} is not open`);
      const stored = new Map<string, VersionKey>();
      // One after the other, as `seen_at` is the clock of the database.
      for (const unit of units) {
        const noted = await drawUnit({ test: open, unit, now });
        if (noted?.added) stored.set(unit, noted.version);
      }
      return stored;
    },
    async setShares(id, shares, now) {
      await db.transaction((tx) => setPlatformShares(tx, id, shares, by, now));
    },
    put: (input) => db.transaction((tx) => putPlatformTotals(tx, input)),
    tick: (now) => part.run({ now, left: () => 60_000, cursorPrefix: CURSORS }),
    report: (id, now) => reportOf(id, { now }),
    figures: (id) => figuresOf(id),
    events: eventsOf,
  };
}

let t: TestTenant;
function inTenant(): PathHome {
  const { tenantId } = t;
  const db = getTenantDb(tenantId);
  const actor: Actor = { userId: null, staffId: newId(), requestId: 'whole-path' };
  return {
    kind: KINDS.tenant.key,
    create: async (input) => (await createTenantTest(db, actor, input)).testId,
    start: (id, now) => startTenantTest(db, actor, id, { rev: 1, now }),
    read: (id) => readTenantTest(db, id),
    async draw(id, units, now) {
      const test = (await readTenantTest(db, id)) as TestRow;
      const rows = units.map((unit, i) => {
        const { version, stage } = drawArm(test, unit);
        const seenAt = new Date(now.getTime() - (units.length - i) * 1_000).toISOString();
        return { unit, version, stage, seenAt };
      });
      const { stored } = await commitChange(db, {
        actor,
        action: 'experiments.whole_path',
        object: { kind: 'experiment', id },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) => noteTenantUnits(tx, id, rows, { now }),
        audit: ({ added }) => ({ added }),
        events: ({ added }) => [
          { topic: 'experiments.whole_path', payload: { testId: id, added } },
        ],
      });
      return new Map(stored.map(({ unit, version }) => [unit, version]));
    },
    async setShares(id, shares, now) {
      await setTenantShares(db, actor, id, shares, { now });
    },
    put: (input) => putTenantTotals(db, actor, input),
    tick: (now) => tenantTick(tickContext(tenantId).ctx, { now }),
    report: (id, now) => tenantReportOf(db, id, now),
    figures: (id) => tenantFiguresOf(db, id),
    events: (id) => tenantEvents(t, id),
  };
}

let closeGates: (() => void)[] = [];
beforeAll(async () => {
  for (const kind of Object.values(KINDS)) defineTestKind(kind);
  closeGates = Object.values(KINDS).map(({ key }) => passGatesForTests(key));
  t = await createTestTenant();
});
afterAll(async () => {
  for (const close of closeGates) close();
  for (const { key } of Object.values(KINDS)) removeTestKindForTests(key);
  await deleteFigures(made);
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.job_cursors where name like $1', [`${CURSORS}%`]),
  );
  if (t) {
    await deleteIndexRows([t.tenantId]);
    await purgeTenant(t.tenantId);
  }
});

/** What was planted for a unit. */
interface Planted {
  unit: string;
  stage: number;
  /** As the home stored it; null until it was drawn. */
  version: VersionKey;
  /** 1 or 0, or null for a result that never comes. */
  chose: number | null;
  /** The first day on which the kind knows the result. */
  from: number;
  complained: number;
}

/**
 * Names whose draw gives exactly the versions of `pattern`: the check of the split may call a true draw of chance
 * broken once in 10,000 times, and this test would fail then.
 */
function names(test: TestRow, pattern: string, times: number): string[] {
  return [...pattern.repeat(times)].map((wanted) => {
    for (;;) {
      const unit = `visitor:${newId()}`;
      if (drawArm(test, unit).version === wanted) return unit;
    }
  });
}

async function walk(home: PathHome): Promise<void> {
  const planted: Planted[] = [];
  /** The day of the tick that runs. */
  let today = 0;
  const tick = async (days: number): Promise<void> => {
    today = days;
    await home.tick(day(days));
  };
  const twoTicks = async (days: number): Promise<void> => {
    today = days;
    await Promise.all([home.tick(day(days)), home.tick(day(days))]);
    // What two slices held for each other is left to the next tick.
    await tick(days + 0.01);
  };

  const goals = [
    goal('chosen_1d'),
    goal('complained_2d', { role: 'guard', better: 'less', afterHours: 48, baseline: 0.1 }),
  ];
  const id = await home.create(
    testInput(home.kind, { goals, shares: { a: 8000, b: 2000 }, minDays: 12, maxDays: 40 }),
  );
  await home.start(id, day(0));

  /** Draws 500 units and plants their results, by their place among those of their version. */
  const arrive = async (pattern: string, stage: number, now: Date): Promise<void> => {
    const units = names((await home.read(id)) as TestRow, pattern, 500 / pattern.length);
    const stored = await home.draw(id, units, now);
    expect(stored.size).toBe(500);
    const seen: Partial<Record<VersionKey, number>> = {};
    for (const unit of units) {
      const version = stored.get(unit) as VersionKey;
      const place = seen[version] ?? 0;
      seen[version] = place + 1;
      // Every tenth unit of `b` got `a`, because a limit refused `b`: it does as those of `a`, and counts for `b`.
      // Shown `b`, these would have chosen.
      const isRefused = version === 'b' && place % 10 === 1;
      const does = isRefused ? 'a' : version;
      planted.push({
        unit,
        stage,
        version,
        // Of `a` one in five chooses, of `b` three in five. One in a hundred never says it.
        chose: place % 100 === 50 ? null : Number(place % 5 < (does === 'a' ? 1 : 3)),
        // One in four says it only on day 6.
        from: place % 4 === 3 ? 6 : 0,
        complained: Number(place % 20 === 0),
      });
    }
    const byUnit = new Map(planted.map((unit) => [unit.unit, unit]));
    answerMeasured(units, (key, unit) => {
      const { chose, from, complained } = byUnit.get(unit) as Planted;
      if (key === 'complained_2d') return complained;
      return today >= from ? chose : null;
    });
  };

  await arrive('aaaab', 1, day(0, 1));
  // Nothing is due yet.
  await tick(0.5);
  expect(await home.figures(id)).toEqual([]);
  await twoTicks(1.5);
  await home.setShares(id, { a: 5000, b: 5000 }, day(2));
  await arrive('ab', 2, day(2, 1));
  await twoTicks(4);
  const early = await home.report(id, day(4));
  expect(early).toMatchObject({ verdict: 'too_early', winner: null, missing: { chosen_1d: 0 } });
  await tick(6);

  // Another source counted the complaints of people the engine never saw; its second message replaces the first.
  const handed = (seq: number, times: number): PutTotals => ({
    testId: id,
    source: 'account',
    seq,
    rows: ([1, 2] as const).flatMap((stage) =>
      (['a', 'b'] as const).map((version) => ({
        ...{ goal: 'complained_2d', stage, version, n: 40 * times },
        ...{ sum: 4 * times, squares: 4 * times, hits: 4 * times },
      })),
    ),
  });
  await home.put(handed(1, 1));
  await tick(7);
  await home.put(handed(2, 3));

  // The results that never came are given up a week after they were due; then the guard goal is read.
  await twoTicks(11);
  expect(await home.report(id, day(11.5))).toMatchObject({ verdict: 'too_early' });
  await twoTicks(12);

  // ---- a plain count over what was planted ----
  const units = { a: 0, b: 0 } as Record<VersionKey, number>;
  const hits = { a: 0, b: 0 } as Record<VersionKey, number>;
  let never = 0;
  for (const { version, chose } of planted) {
    if (chose === null) never += 1;
    else {
      units[version] += 1;
      hits[version] += chose;
    }
  }
  const complaints: [number, string, number, number][] = [];
  for (const stage of [1, 2]) {
    for (const version of ['a', 'b']) {
      let n = 120;
      let bad = 12;
      for (const unit of planted) {
        if (unit.stage !== stage || unit.version !== version) continue;
        n += 1;
        bad += unit.complained;
      }
      complaints.push([stage, version, n, bad]);
    }
  }
  // How far `b` is ahead in each stage, weighed by q(1 − q) and the units of the stage.
  let above = 0;
  let below = 0;
  for (const [stage, q] of [
    [1, 0.2],
    [2, 0.5],
  ] as const) {
    const rate = (version: string) => {
      const own = planted.filter(
        (u) => u.stage === stage && u.version === version && u.chose !== null,
      );
      return own.reduce((sum, u) => sum + (u.chose ?? 0), 0) / own.length;
    };
    const settled = planted.filter((u) => u.stage === stage && u.chose !== null).length;
    above += q * (1 - q) * settled * (rate('b') - rate('a'));
    below += q * (1 - q) * settled;
  }

  // Guards against a plan that plants nothing: units of every sort are there.
  expect(planted).toHaveLength(1_000);
  expect(never).toBeGreaterThanOrEqual(8);
  expect(planted.filter(({ from }) => from > 0).length).toBeGreaterThan(200);

  const report = await home.report(id, day(12.5));
  expect(report).toMatchObject({
    ...{ state: 'running', outcome: null, verdict: 'winner', winner: 'b', drop: [] },
    ...{ leadsDiffer: false, days: 12.5, waitingFor: null, settledUntil: null },
    units,
    missing: { chosen_1d: never, complained_2d: 0 },
    leads: { b: { units: planted.length - never, enough: true } },
  });
  expect(report.leads.b?.lead).toBeCloseTo(above / below, 9);

  const figures = await home.figures(id);
  const chosen = figures.filter((row) => row.goal === 'chosen_1d');
  for (const version of ['a', 'b'] as const) {
    const own = chosen.filter((row) => row.version === version);
    expect(own.reduce((sum, row) => sum + row.hits, 0)).toBe(hits[version]);
  }
  expect(
    figures
      .filter((row) => row.goal === 'complained_2d')
      .map((row) => [row.stage, row.version, row.n, row.hits]),
  ).toEqual(complaints);

  // Each thing is kept once, whatever ran at the same time.
  const events = await home.events(id);
  const details = (name: string) =>
    events.filter(({ event }) => event === name).map(({ detail }) => detail);
  expect(details('verdict')).toMatchObject([
    { state: 'too_early' },
    { state: 'winner', winner: 'b' },
  ]);
  expect(details('split_counts')).toEqual([
    { stage: 1, units: 200, counts: { a: 160, b: 40 } },
    { stage: 1, units: 400, counts: { a: 320, b: 80 } },
    { stage: 2, units: 200, counts: { a: 100, b: 100 } },
    { stage: 2, units: 400, counts: { a: 200, b: 200 } },
  ]);
}

it(
  'the whole path on the platform: from a drawn unit to a winner in the report',
  () => walk(onPlatform()),
  120_000,
);

it(
  'the whole path in a tenant: from a drawn unit to a winner in the report',
  () => walk(inTenant()),
  120_000,
);
