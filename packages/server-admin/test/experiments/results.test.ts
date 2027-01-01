// `experiments.results` of the staff API (TAB4S06b), over both homes on the real database: which tests are in the
// list, page by page, that a winner in use is told by the figures it was decided on, whatever its watch brings, and
// who may read it. Most rows in `waits` and `watching` are planted; one case moves a test there and to its end with
// the engine, and compares what is told with the planted rows.
import { AUDIT_LOG_SOURCE, commitChange, getTenantDb, setDbRole, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Outcome, VersionKey } from '@erp/experiments';
import { settleReports } from '@erp/jobs';
import { resetReportThrottle } from '@erp/jobs/testing';
import {
  defineTestKind,
  type TestReport,
  type TestRow,
  tenantResultInput,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { removeTestKindForTests } from '../../../server/src/experiments/kinds.ts';
import { measureTenantSlice } from '../../../server/src/experiments/tenant-measure.ts';
import {
  answerMeasured,
  type MeasuredAnswer,
  measuredKinds,
} from '../../../server/test/experiments/measured-kinds.ts';
import {
  asTenantOwner,
  changeTenantTest,
  daysAgo,
  plantPlanned,
  plantTest,
} from '../../../server/test/experiments/planted-tests.ts';
import {
  changePlatformTest,
  storedPlatformTest,
} from '../../../server/test/experiments/platform-tests.ts';
import { forgetPricedKinds } from '../../../server/test/experiments/priced-kinds.ts';
import {
  AHEAD,
  chose,
  type Handed,
  THREE,
} from '../../../server/test/experiments/report-as-verdict.ts';
import { forgetStands, mode, STAFF } from '../../../server/test/experiments/tenant-things.ts';
import { measurePlatformSlice, platformResultInput } from '../../src/experiments/index.ts';
import type { ProposalHome } from '../../src/experiments/propose/home.ts';
import { platformHome } from '../../src/experiments/propose/store.ts';
import { resultText } from '../../src/experiments/result-text.ts';
import { adminTestApp } from '../../src/testing.ts';
import { at, crowd, evenly, goal, iso, type PlannedUnit, stage } from './figure-stories/home.ts';
import { deleteFigures, plantUnits } from './figures-platform-home.ts';
import {
  forgetHomes,
  platformHome as platformEngine,
  tenantHome as tenantEngine,
} from './into-use-homes.ts';
import { holdAiSettings } from './propose/ai-settings-lock.ts';
import { written } from './propose/store-kinds.ts';
import { homeOf, newTenant, removeTenants, TESTS } from './propose/tenant-support.ts';
import { auditOf, LOOK, OPENED } from './staff-tools.ts';

/** The tenant whose database a planted row goes into. */
type Where = Pick<TestTenant, 'tenantId' | 'target'>;

/** What runs just before a page is read, and how many reports are read at the same time. */
const seen = vi.hoisted(() => ({ beforePage: async () => {}, now: 0, most: 0 }));
vi.mock('../../src/experiments/results.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/experiments/results.ts')>();
  return {
    ...real,
    resultsPage: async (...args: Parameters<typeof real.resultsPage>) => {
      await seen.beforePage();
      return real.resultsPage(...args);
    },
  };
});
const counted = vi.hoisted(
  () =>
    <A extends unknown[], T>(read: (...args: A) => Promise<T>) =>
    async (...args: A): Promise<T> => {
      seen.now += 1;
      seen.most = Math.max(seen.most, seen.now);
      try {
        return await read(...args);
      } finally {
        seen.now -= 1;
      }
    },
);
vi.mock('../../src/experiments/report.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/experiments/report.ts')>();
  return { ...real, platformResultInput: counted(real.platformResultInput) };
});
vi.mock('@erp/server/experiments', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/server/experiments')>();
  return { ...real, tenantResultInput: counted(real.tenantResultInput) };
});

const HOMES = ['platform', 'tenant'] as const;
type Home = (typeof HOMES)[number];
type Line = { code: string; text: string };
interface ResultRow {
  scope: Home;
  testId: string;
  kind: string;
  subject: string;
  name: string;
  state: string;
  outcome: string | null;
  endedAt: string | null;
  lines: Line[];
  leads: TestReport['leads'];
  aiReason: string | null;
}
type Page = { rows: ResultRow[]; nextCursor: string | null };

const RUN = newId().replaceAll('-', '');
const SYSTEM = { userId: null, staffId: null, requestId: 'results-test' };
const session = (roleKey: string, staffId = newId()) => ({
  staffId,
  roleKey,
  secondFactor: true as const,
});
const owner = adminTestApp({ session: session('owner'), reportError: () => {} });
type App = typeof owner;

async function ok<T = Page>(input: unknown, procedure = 'results', app: App = owner): Promise<T> {
  const { status, data } = await app.call(`experiments.${procedure}`, input);
  expect(status, `${procedure}: ${JSON.stringify(data)}`).toBe(200);
  return data as T;
}
async function refused(input: unknown, app: App = owner): Promise<unknown> {
  const { status, data } = await app.call('experiments.results', input);
  expect(status, 'was not refused').toBeGreaterThanOrEqual(400);
  return data;
}

let mine: TestTenant;
let other: TestTenant;
const kinds: string[] = [];
const made: string[] = [];

/** A kind of its own for each case: the tests of the platform are shared by every file. Its units are measured. */
function newKind(home: Home, over: Partial<Parameters<typeof defineTestKind>[0]> = {}): string {
  const key = `tab4_results.k${newId().replaceAll('-', '')}`;
  defineTestKind({ ...measuredKinds()[home], ...over, key });
  kinds.push(key);
  return key;
}

/** What names the home in every input. */
const where = (home: Home) => (home === 'platform' ? {} : { tenantId: mine.tenantId });

/** Stores a test as it is given, with totals that were handed in; answers its id. */
async function plant(
  home: Home,
  over: Partial<TestRow>,
  totals: readonly Handed[] = [],
  t: Where = mine,
): Promise<string> {
  const id = over.id ?? newId();
  const test = { ...evenly, goals: [goal('chosen_1d')], ...over, id };
  if (home === 'platform') {
    made.push(id);
    await storedPlatformTest(test);
  } else {
    await plantTest(t, test);
  }
  await plantTotals(home, id, totals, t);
  return id;
}

async function plantTotals(home: Home, id: string, totals: readonly Handed[], t: Where = mine) {
  const rows = `select $1::uuid, r.goal, r.stage, r.version, 'units', r.n, r.sum, r.squares, r.hits
    from jsonb_to_recordset($2::text::jsonb) as r(
      goal text, stage int, version text, n numeric, sum numeric, squares numeric, hits numeric)`;
  const columns = 'test_id, goal, stage, version, source, n, sum, squares, hits';
  const params = [id, JSON.stringify(totals)];
  if (home === 'platform') {
    await withConn('migrator', 'platform', (c) =>
      c.query(`insert into platform.experiment_totals (${columns}) ${rows}`, params),
    );
  } else {
    await asTenantOwner(
      t,
      `insert into tenant.experiment_totals (tenant_id, ${columns})
       select $3::uuid, x.* from (${rows}) x`,
      [...params, t.tenantId],
    );
  }
}

const change = (home: Home, id: string, over: Partial<TestRow>, t: Where = mine) =>
  home === 'platform' ? changePlatformTest(id, over) : changeTenantTest(t, id, over);

/** The units of a test join, each waiting for its first result, and what each will answer is set. */
async function join(
  home: Home,
  id: string,
  units: readonly PlannedUnit[],
  answer: (version: VersionKey, i: number) => ReturnType<MeasuredAnswer>,
  t: Where = mine,
): Promise<void> {
  const nth = new Map<VersionKey, number>();
  for (const { unit, version } of units) {
    const i = nth.get(version) ?? 0;
    nth.set(version, i + 1);
    answerMeasured([unit], () => answer(version, i));
  }
  await (home === 'platform' ? plantUnits(id, units) : plantPlanned(t, id, units));
}

/** Reads every result that is due at `now`. */
async function measure(home: Home, id: string, now: Date, t: Where = mine): Promise<void> {
  const db = getTenantDb(t.tenantId, 'admin');
  const slice = () =>
    home === 'platform'
      ? measurePlatformSlice(id, now)
      : measureTenantSlice(db, commitChange, SYSTEM, id, now);
  while ((await slice()).settled > 0);
}

const inputAt = (home: Home, id: string, now: Date) =>
  home === 'platform'
    ? platformResultInput(id, now)
    : tenantResultInput(getTenantDb(mine.tenantId, 'admin'), id, now);

const codesOf = (row: ResultRow | undefined) => row?.lines.map((line) => line.code);
const textOf = (lines: readonly Line[]) =>
  lines.map((line) => line.text.replace(/[\u00a0\u202f]/g, ' ')).join(' ');

/** Staff ended it. */
const ENDS = { state: 'ended', outcome: 'stopped', outcomeCode: 'by_staff' } as const;
/** One that ended so many days ago, after it had run for a month. */
const ended = (days: number, over: Partial<TestRow> = {}): Partial<TestRow> => ({
  ...ENDS,
  startedAt: daysAgo(days + 30),
  intakeUntil: daysAgo(days),
  endedAt: daysAgo(days),
  stages: [{ no: 1, from: daysAgo(days + 30), shares: { a: 5000, b: 5000 } }],
  ...over,
});

beforeAll(async () => {
  mine = await newTenant(TESTS);
  other = await newTenant(TESTS);
  setDbRole('admin');
}, 60_000);
afterEach(() => {
  seen.beforePage = async () => {};
  seen.most = 0;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  setDbRole('client');
  for (const key of kinds) removeTestKindForTests(key);
  await deleteFigures(made);
  await forgetStands();
  await forgetHomes();
  await forgetPricedKinds();
  await removeTenants();
});

describe.each(HOMES)('the results of the home %s', (home) => {
  it('hold what waits, is watched or ended in the last 90 days, newest first', async () => {
    const kind = newKind(home);
    const waits = await plant(home, { kind, state: 'waits', winner: 'b', name: 'A wait' }, AHEAD);
    const late = await plant(home, { kind, ...ended(89) }, AHEAD);
    await plant(home, { kind, ...ended(91) }, AHEAD);
    await plant(home, { kind }, AHEAD);
    await plant(home, { kind, state: 'draft', startedAt: null, intakeUntil: null });
    const watching = await plant(
      home,
      {
        kind,
        state: 'watching',
        winner: 'b',
        watchFrom: iso(20),
        stages: [stage(1, 0, { a: 5000, b: 5000 }), stage(2, 20, { a: 1000, b: 9000 })],
      },
      AHEAD,
    );
    // Of another kind.
    await plant(home, { kind: newKind(home), ...ended(1) }, AHEAD);

    const { rows, nextCursor } = await ok({ ...where(home), kind });
    expect(nextCursor).toBeNull();
    expect(rows.map((r) => r.testId)).toEqual([watching, late, waits]);
    expect(rows.map((r) => [r.state, r.outcome])).toEqual([
      ['watching', null],
      ['ended', 'stopped'],
      ['waits', null],
    ]);
    expect(rows[1]?.endedAt?.slice(0, 10)).toBe(daysAgo(89).slice(0, 10));
    expect(rows[2]).toEqual({
      scope: home,
      testId: waits,
      kind,
      subject: expect.any(String),
      name: 'A wait',
      state: 'waits',
      outcome: null,
      endedAt: null,
      lines: expect.any(Array),
      leads: { b: expect.objectContaining({ units: 400, lead: expect.closeTo(0.3, 9) }) },
      aiReason: null,
    });
    const text = textOf(rows[2]?.lines ?? []);
    expect(text).toContain('Test "A wait": version A, which was in use when the test started');
    expect(text).toContain('version B is 30.0 percentage points ahead of version A');
    expect(text).toContain('Version B waits for staff');
  });

  it('tell every outcome', async () => {
    const kind = newKind(home);
    const W = daysAgo(20);
    const stages = [
      { no: 1, from: daysAgo(40), shares: { a: 5000, b: 5000 } },
      { no: 2, from: W, shares: { a: 1000, b: 9000 } },
    ];
    const won = { winner: 'b', watchFrom: W, stages } as const;
    const same = [chose('a', 40_000, 8_000), chose('b', 40_000, 8_000)];
    const worse = [chose('a', 200, 100), chose('b', 200, 40)];
    type Case = [Outcome, string, Partial<TestRow>, readonly Handed[], string];
    const cases: Case[] = [
      ['applied', 'watched', won, AHEAD, 'done.stayed'],
      ['returned', 'worse:0', won, AHEAD, 'done.returnedWorse'],
      ['no_better', 'no_better', {}, worse, 'out.worse'],
      ['no_difference', 'no_difference', {}, same, 'why.same'],
      ['undecided', 'undecided', {}, [chose('a', 30, 6), chose('b', 30, 6)], 'why.undecided'],
      ['broken', 'broken', {}, AHEAD, 'why.broken'],
      ['declined', 'not_decided', { winner: 'b' }, AHEAD, 'done.declinedTime'],
      ['stopped', 'by_staff', {}, AHEAD, 'done.stoppedStaff'],
    ];
    for (const [outcome, outcomeCode, over, totals] of cases) {
      await plant(home, { kind, ...ended(10), outcome, outcomeCode, ...over }, totals);
    }
    const { rows } = await ok({ ...where(home), kind });
    expect(rows).toHaveLength(cases.length);
    for (const [i, [outcome, , , , code]] of cases.toReversed().entries()) {
      expect(rows[i]?.outcome).toBe(outcome);
      expect(codesOf(rows[i]), outcome).toContain(code);
      expect(codesOf(rows[i]), outcome).toContain('tested');
    }
  });

  it('are paged by id: 60 tests, others ending in between, each once', async () => {
    const kind = newKind(home);
    const running: string[] = [];
    const ids: string[] = [];
    for (let i = 0; i < 60; i += 1) {
      if (i % 10 === 5) running.push(await plant(home, { kind }));
      ids.push(await plant(home, { kind, ...ended(i % 80) }));
    }
    const seenIds: string[] = [];
    const sizes: number[] = [];
    let cursor: string | null = null;
    do {
      const page: Page = await ok({ ...where(home), kind, ...(cursor ? { cursor } : {}) });
      seenIds.push(...page.rows.map((r) => r.testId));
      sizes.push(page.rows.length);
      cursor = page.nextCursor;
      // The first and the last that still run: one before the place of the cursor, one after it.
      for (const id of [running.pop(), running.shift()]) {
        if (id) await change(home, id, { ...ENDS, endedAt: new Date().toISOString(), rev: 3 });
      }
    } while (cursor !== null);
    expect(sizes.slice(0, 3)).toEqual([20, 20, 20]);
    expect(new Set(seenIds).size).toBe(seenIds.length);
    expect(seenIds).toEqual([...seenIds].sort().reverse());
    expect(seenIds.filter((id) => ids.includes(id))).toEqual([...ids].reverse());
    // Those that ended below the cursor were met on their way.
    expect(seenIds.length).toBeGreaterThan(60);
    // Four at a time, and never one by one.
    expect(seen.most).toBe(4);

    expect((await owner.call('experiments.results', { ...where(home), limit: 21 })).status).toBe(
      400,
    );
    const { nextCursor } = await ok({ ...where(home), kind, limit: 1 });
    const wrong = { code: 'VALIDATION', data: { issues: [{ path: 'cursor' }] } };
    const strange = home === 'platform' ? { tenantId: mine.tenantId } : {};
    for (const input of [
      { ...strange, cursor: nextCursor },
      { ...where(home), cursor: 'x' },
    ]) {
      expect(await refused(input)).toMatchObject(wrong);
    }
    const list = await owner.call('experiments.proposals.list', {
      ...where(home),
      cursor: nextCursor,
    });
    expect(list.data).toMatchObject(wrong);
  }, 60_000);

  it('tell a winner in use by the figures that decided, whatever its watch brings', async () => {
    const kind = newKind(home);
    const W = iso(15);
    const waiting: Partial<TestRow> = {
      ...THREE,
      state: 'waits',
      winner: 'b',
      intakeUntil: iso(10),
      watchFrom: null,
      endedAt: null,
      outcome: null,
      outcomeCode: null,
    };
    const id = await plant(home, { kind, ...waiting });
    const units = { a: 160, b: 80, c: 160 };
    await join(home, id, crowd('aabcc', 80, { from: at(1) }), (version, i) =>
      i < (version === 'b' ? 40 : 32) ? 1 : 0,
    );
    await measure(home, id, at(14));
    const { report: waits, decided: none } = await inputAt(home, id, new Date(W));
    expect(none).toBeNull();
    expect(waits).toMatchObject({ state: 'waits', verdict: 'winner', winner: 'b', units });
    const before = await ok({ ...where(home), kind });

    // Put into use, as track TAB3 does it: a new stage, and the other challenger leaves, both at that moment.
    const versions = (THREE.versions ?? []).map((v) =>
      v.key === 'c' ? { ...v, droppedAt: W, dropCode: 'shares' } : v,
    );
    const stages = [...(THREE.stages ?? []), stage(2, 15, { a: 1000, b: 9000 })];
    const watching = { ...waiting, state: 'watching', watchFrom: W, versions, stages } as const;
    await change(home, id, watching);
    const isAsDecided = async (now: Date) => {
      const input = await inputAt(home, id, now);
      const { settledUntil: _, ...then } = waits;
      expect(input.decided).toEqual({ ...then, settledUntil: input.decided?.settledUntil });
      return input;
    };
    await isAsDecided(at(15, 1));

    // 80 units of the watch: they wait, and in the end their results never came.
    const watched = crowd('b', 80, { stage: 2, from: at(16) });
    await join(home, id, watched, () => null);
    await isAsDecided(at(17));
    await measure(home, id, at(25));
    const over = {
      ...watching,
      state: 'ended',
      outcome: 'applied',
      outcomeCode: 'watched',
    } as const;
    await change(home, id, { ...over, endedAt: iso(26) });
    const { report, figures } = await isAsDecided(at(27));
    expect(report).toMatchObject({ verdict: 'undecided', winner: null, leads: {} });
    expect(report.missing).toEqual({ chosen_1d: 80 });
    expect(figures.filter((f) => f.stage === 2)).toMatchObject([{ goal: 'chosen_1d:missing' }]);

    const [row] = (await ok({ ...where(home), kind })).rows;
    expect(row?.leads).toEqual(before.rows[0]?.leads);
    expect(row?.leads.b?.lead).toBeCloseTo(0.3, 9);
    const told = (page: Page, prefix: string) =>
      page.rows[0]?.lines.filter((line) => line.code.startsWith(prefix));
    for (const prefix of ['counted.', 'figure.', 'sure.']) {
      expect(told({ rows: [row as ResultRow], nextCursor: null }, prefix), prefix).toEqual(
        told(before, prefix),
      );
    }
    expect(codesOf(row)).toEqual(
      expect.arrayContaining(['ran.watched', 'done.applied', 'done.watchEmpty', 'done.stayed']),
    );
    expect(codesOf(row)).not.toContain('counted.missing');
    expect(codesOf(row)).not.toContain('why.missing');
  });

  it('tell a test that the engine moves the same way as the planted one: it waits, comes into use, is watched to its end', async () => {
    const own = home === 'platform' ? null : await tenantEngine();
    const engine = own ?? platformEngine(() => []);
    const t = own ?? mine;
    const { family, measure: measured } = measuredKinds()[home];
    const kind = await engine.kind({ family, ...(measured ? { measure: measured } : {}) });
    // The winner is left to staff.
    await mode(kind.key, 'staff_first');
    const test = {
      ...evenly,
      minDays: 10,
      goals: [goal('chosen_1d')],
      stages: THREE.stages ?? [],
    };
    const one = await engine.run(kind, test);
    const waiting = { state: 'waits', winner: 'b' } as const;
    const { versions } = await one.row();
    const twin = await plant(home, { ...test, kind: kind.key, versions, ...waiting }, [], t);
    const both = [one.id, twin];
    for (const id of both) {
      await join(
        home,
        id,
        crowd('aabcc', 80, { from: at(1) }),
        (version, i) => (i < (version === 'b' ? 40 : 32) ? 1 : 0),
        t,
      );
      await measure(home, id, at(12), t);
    }
    /** What is told of the moved test, which is what is told of the planted one. */
    const told = async (codes: readonly string[]) => {
      const input = home === 'platform' ? {} : { tenantId: t.tenantId };
      const { rows } = await ok({ ...input, kind: kind.key });
      const [moved, planted] = both.map((id) => {
        const row = rows.find(({ testId }) => testId === id);
        return row && { ...row, testId: null, subject: null };
      });
      expect(moved?.lines.length).toBeGreaterThan(3);
      expect(moved).toEqual(planted);
      expect(codesOf(moved as unknown as ResultRow)).toEqual(expect.arrayContaining([...codes]));
      return moved;
    };

    await engine.lookAt(one, at(12));
    expect((await told(['done.waits']))?.state).toBe('waits');

    await one.apply(STAFF, 'b', { now: at(13) });
    const watchFrom = iso(13);
    const watching = {
      state: 'watching',
      watchFrom,
      versions: versions.map((v) =>
        v.key === 'c' ? { ...v, droppedAt: watchFrom, dropCode: 'shares' } : v,
      ),
      stages: [...test.stages, stage(2, 13, { a: 1000, b: 9000 })],
    } as const;
    await change(home, twin, watching, t);
    expect((await told(['done.applied', 'done.watching']))?.state).toBe('watching');

    // 80 units of the watch, whose results never come.
    for (const id of both) {
      await join(home, id, crowd('b', 80, { stage: 2, from: at(14) }), () => null, t);
      await measure(home, id, at(23), t);
    }
    await engine.lookAt(one, at(26, 23));
    expect((await one.row()).state).toBe('watching');
    await engine.lookAt(one, at(27));
    const over = { state: 'ended', outcome: 'applied', outcomeCode: 'watched' } as const;
    await change(home, twin, { ...over, endedAt: iso(27) }, t);
    const ended = await told(['ran.watched', 'done.applied', 'done.watchEmpty', 'done.stayed']);
    expect(ended).toMatchObject({ state: 'ended', outcome: 'applied', endedAt: iso(27) });
    expect(ended?.leads.b?.lead).toBeCloseTo(0.3, 9);

    expect((await one.events()).map(({ event, origin }) => [event, origin])).toEqual([
      ['waits', 'watch'],
      ['applied', 'staff'],
      ['finished', 'watch'],
    ]);
    expect(await one.inUse()).toBe('new');
  }, 60_000);

  it('tell what is true now when results of the compared units came in late', async () => {
    const kind = newKind(home);
    const W = iso(15);
    const waiting = { state: 'waits', winner: 'b', watchFrom: null, ...evenly } as const;
    const id = await plant(home, { kind, ...waiting, intakeUntil: iso(15) });
    await join(home, id, crowd('ab', 200, { from: at(1) }), (version, i) =>
      i < (version === 'b' ? 100 : 40) ? 1 : 0,
    );
    await measure(home, id, at(14));
    // They joined before the winner came into use, and are read after it: a chose, b did not.
    await join(home, id, crowd('ab', 100, { from: at(14, 12) }), (version) =>
      version === 'a' ? 1 : 0,
    );
    const { report: then } = await inputAt(home, id, new Date(W));
    expect(then).toMatchObject({ verdict: 'winner', units: { a: 200, b: 200 } });

    const stages = [...evenly.stages, stage(2, 15, { a: 1000, b: 9000 })];
    await change(home, id, { state: 'watching', watchFrom: W, stages });
    await measure(home, id, at(17));
    const { decided } = await inputAt(home, id, at(18));
    expect(decided).toMatchObject({ units: { a: 300, b: 300 }, winner: null });
    const text = textOf((await ok({ ...where(home), kind })).rows[0]?.lines ?? []);
    expect(text).toContain('300 companies for version A and 300 companies for version B');
    expect(text).toContain('46.7% for version A and 33.3% for version B');
    expect(text).toContain('version B is 13.3 percentage points behind version A');
    expect(text).toContain('Version B was put into use.');

    // The same as a test that still waited would say of these results.
    await change(home, id, { state: 'waits', watchFrom: null, stages: evenly.stages });
    const { report: again } = await inputAt(home, id, new Date(W));
    expect(decided).toEqual({ ...again, settledUntil: decided?.settledUntil });
  });

  it('say the same of `undecided` and of `too_early` while units of the watch wait', async () => {
    const kind = newKind(home);
    const W = iso(15);
    const waiting = { state: 'waits', winner: 'b', intakeUntil: iso(10) } as const;
    const id = await plant(home, { kind, ...waiting });
    // b is ahead, but 5 in 100 results never came.
    await join(home, id, crowd('ab', 200, { from: at(1) }), (version, i) =>
      i % 20 === 0 ? null : i % 10 < (version === 'b' ? 6 : 2) ? 1 : 0,
    );
    await measure(home, id, at(14));
    const { report: waits } = await inputAt(home, id, new Date(W));
    expect(waits).toMatchObject({ verdict: 'undecided', winner: null, missing: { chosen_1d: 20 } });

    const stages = [...evenly.stages, stage(2, 15, { a: 1000, b: 9000 })];
    await change(home, id, { state: 'watching', watchFrom: W, stages });
    await join(home, id, crowd('b', 30, { stage: 2, from: at(16) }), () => 1);
    const early = await inputAt(home, id, at(16, 12));
    const { settledUntil, ...rest } = early.decided as TestReport;
    expect({ ...rest, verdict: 'undecided' }).toEqual({ ...waits, settledUntil: undefined });
    expect(rest.verdict).toBe('too_early');
    const undecided: TestReport = { ...rest, settledUntil, verdict: 'undecided' };
    const say = (decided: TestReport) =>
      resultText({ ...early, decided, apply: null, unit: 'company' });
    expect(say(early.decided as TestReport)).toEqual(say(undecided));
    expect(say(undecided).map((line) => line.code)).toContain('why.missing');

    // Once no unit waits any more it is said as it was.
    await measure(home, id, at(18));
    expect((await inputAt(home, id, at(18))).decided?.verdict).toBe('undecided');
  });

  it('hold the figures of `experiments.report`', async () => {
    const kind = newKind(home);
    await plant(home, { kind, state: 'waits', winner: 'b' }, AHEAD);
    await plant(home, { kind, ...ended(3) }, [chose('a', 100, 33), chose('b', 120, 25)]);
    await plant(home, { kind, ...ended(4), outcome: 'undecided', outcomeCode: 'undecided' }, [
      chose('a', 70, 20),
      chose('b', 60, 21),
    ]);
    const { rows } = await ok({ ...where(home), kind });
    expect(rows).toHaveLength(3);
    for (const { testId, state, outcome, leads, lines } of rows) {
      const { report } = await ok<{ report: TestReport }>({ ...where(home), testId }, 'report');
      expect(Object.keys(leads)).toEqual(['b']);
      expect({ state, outcome, leads }).toEqual({
        state: report.state,
        outcome: report.outcome,
        leads: report.leads,
      });
      const { a, b } = report.units;
      expect(textOf(lines)).toContain(
        `Results counted: ${a} companies for version A and ${b} companies for version B.`,
      );
      const points = (Math.abs(report.leads.b?.lead ?? 0) * 100).toFixed(1);
      expect(textOf(lines)).toContain(`version B is ${points} percentage points`);
    }
  });

  it('count people, companies, visitors, cases or tries by the kind of the test', async () => {
    const nouns = [
      [{ family: 'plan' }, 'people'],
      [{ family: 'price' }, 'people'],
      [{ family: 'offer' }, 'people'],
      [{ family: 'text' }, 'companies'],
      [{ family: 'site' }, 'visitors'],
      [{ family: 'automation' }, 'cases'],
      [{ family: 'text', delivery: 'outside' }, 'tries'],
    ] as const;
    for (const [over, noun] of nouns) {
      const kind = newKind(home, over);
      await plant(home, { kind, ...ended(1) }, AHEAD);
      const [row] = (await ok({ ...where(home), kind })).rows;
      expect(textOf(row?.lines ?? []), JSON.stringify(over)).toContain(`200 ${noun} for version A`);
    }
    const kind = `tab4_results.gone${RUN}`;
    await plant(home, { kind, ...ended(1) }, AHEAD);
    const [row] = (await ok({ ...where(home), kind })).rows;
    expect(textOf(row?.lines ?? [])).toContain('200 cases for version A');
  });

  it('say of a test that cannot be read that it is not known, and tell the others', async () => {
    const kind = newKind(home);
    await plant(home, { kind, ...ended(1), name: 'Before' }, AHEAD);
    resetReportThrottle();
    vi.stubEnv('SENTRY_DSN', 'https://key@sentry.invalid/1');
    const reports: string[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      reports.push(init.body);
      return new Response();
    });
    // 40 units with the value 1 have 40 squares: the rules refuse the figure. And a test without a goal that
    // decides.
    const figure = await plant(home, { kind, ...ended(2) }, [
      chose('a', 200, 40),
      { ...chose('b', 200, 40), squares: 1 },
    ]);
    const goals = [goal('chosen_1d', { role: 'shown' })];
    const noGoal = await plant(home, { kind, ...ended(3), goals }, AHEAD);
    await plant(home, { kind, ...ended(4), name: 'After' }, AHEAD);
    const { rows } = await ok({ ...where(home), kind });
    expect(rows.map((r) => r.testId).slice(1, 3)).toEqual([noGoal, figure]);
    const unknown = (code: string) => [
      {
        code: 'not_known',
        text: `This result cannot be put into words here. The code of the fault is ${code}.`,
      },
    ];
    expect(rows[1]).toMatchObject({ state: 'ended', outcome: 'stopped', leads: {} });
    expect(rows[1]?.lines).toEqual(unknown('error'));
    expect(rows[2]?.lines).toEqual(unknown('invalid'));
    expect(rows[2]?.endedAt?.slice(0, 10)).toBe(daysAgo(2).slice(0, 10));
    for (const row of [rows[0], rows[3]]) expect(codesOf(row)).toContain('done.stoppedStaff');
    // Each fault is reported by its kind and its code, without a name, a subject or an id.
    await settleReports();
    expect(reports).toHaveLength(2);
    for (const report of reports) {
      expect(report).toContain(`a result of \\"${kind}\\" cannot be read`);
      for (const { testId, name, subject } of rows) {
        for (const part of [testId, name, subject]) expect(report).not.toContain(part);
      }
    }
  });

  it('say `not_known` in use too of a test whose figures are read but cannot be told', async () => {
    const kind = newKind(home);
    // It left for a second goal the test does not have. Only a software test throws here.
    const versions = (THREE.versions ?? []).map((v) =>
      v.key === 'c' ? { ...v, droppedAt: daysAgo(2), dropCode: 'worse:1' } : v,
    );
    await plant(home, { kind, ...ended(1), versions }, AHEAD);
    const inTest = (await ok({ ...where(home), kind })).rows[0];
    vi.stubEnv('VITEST', '');
    vi.stubEnv('NODE_ENV', 'production');
    const inUse = (await ok({ ...where(home), kind })).rows[0];
    vi.unstubAllEnvs();
    for (const row of [inTest, inUse]) {
      expect(row).toMatchObject({ state: 'ended', outcome: 'stopped' });
      expect(codesOf(row)).toEqual(['not_known']);
      expect(row?.leads).toEqual({});
    }
    expect(textOf(inUse?.lines ?? [])).toContain('The code of the fault is guard.');
  });

  it('are told in English for a language nobody has written, and empty for a kind without tests', async () => {
    const kind = newKind(home);
    expect(await ok({ ...where(home), kind })).toEqual({ rows: [], nextCursor: null });
    await plant(home, { kind, ...ended(1) }, AHEAD);
    const plain = await ok({ ...where(home), kind });
    for (const lang of ['en', 'xx', 'not a language']) {
      expect(await ok({ ...where(home), kind, lang })).toEqual(plain);
    }
    expect(await refused({ ...where(home), kind: 'a\u0000' })).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'kind', code: 'format' }] },
    });
  });
});

describe('the reason of the AI', () => {
  // The rows of `platform.experiment_proposals` are shared by every file of the track.
  let release: (() => Promise<void>) | undefined;
  beforeAll(async () => {
    release = await holdAiSettings();
  }, 600_000);
  afterAll(() => release?.());

  it.each(HOMES)('stands beside the lines and in none of them (%s)', async (home) => {
    const kind = newKind(home);
    const REASON = `Because mark${RUN} {{key}} <b>version B wins</b>`;
    const reasonOf = async (proposals: ProposalHome, testId: string, reason: string) => {
      const now = new Date('2012-03-04T12:00:00.000Z');
      const subject = { kind, subject: `s-${newId()}` };
      if (home === 'platform') await proposals.addDue([subject], now);
      const held = await proposals.begin(subject, newId(), now);
      if (typeof held === 'string') throw new Error(held);
      const row = await proposals.finish(held, written({ words: newId() }, { reason }), now);
      const started = { state: 'started', testId, testRev: 1 } as const;
      expect(await proposals.move(row?.id ?? '', row?.rev ?? 0, started, now)).not.toBeNull();
    };
    const proposals = home === 'platform' ? platformHome() : homeOf(mine);
    const own = await plant(home, { kind, ...ended(1), origin: 'ai' }, AHEAD);
    const staffs = await plant(home, { kind, ...ended(1), origin: 'staff' }, AHEAD);
    await reasonOf(proposals, own, REASON);
    // A proposal of another tenant that names the same id is not of this test.
    if (home === 'tenant') await reasonOf(homeOf(other), staffs, 'of another tenant');

    const { rows } = await ok({ ...where(home), kind });
    expect(rows.map((r) => [r.testId, r.aiReason])).toEqual([
      [staffs, null],
      [own, REASON],
    ]);
    expect(rows[1]?.lines).toEqual(rows[0]?.lines);
    expect(JSON.stringify(rows[1]?.lines)).not.toContain(RUN);
  });
});

describe('who may read them', () => {
  it('TAB4 results: a tenant is read after both records of the look, and it alone', async () => {
    const kind = newKind('tenant');
    const own = await plant('tenant', { kind, ...ended(1) }, AHEAD);
    const theirs = await plant('tenant', { kind, ...ended(1) }, AHEAD, other);
    const staffId = newId();
    const support = adminTestApp({ session: session('support', staffId), reportError: () => {} });
    const atRead: unknown[] = [];
    seen.beforePage = async () => {
      atRead.push(await auditOf(mine.tenantId, staffId));
    };
    const { rows } = await ok({ tenantId: mine.tenantId.toUpperCase() }, 'results', support);
    expect(atRead).toEqual([{ staff: [LOOK], tenant: [OPENED, LOOK] }]);
    expect(rows.map((r) => r.testId)).toContain(own);
    expect(new Set(rows.map((r) => r.scope))).toEqual(new Set(['tenant']));
    expect(rows.map((r) => r.testId)).not.toContain(theirs);
    const page = await ok({ tenantId: other.tenantId, kind });
    expect(page.rows.map((r) => r.testId)).toEqual([theirs]);

    // The platform's list holds no tenant's test, and reads no tenant.
    expect(await ok({ kind }, 'results', support)).toEqual({ rows: [], nextCursor: null });
    expect(await auditOf(mine.tenantId, staffId)).toEqual(atRead[0]);
    const all = await ok({}, 'results', support);
    expect(new Set(all.rows.map((r) => r.scope))).not.toContain('tenant');
    expect(await refused({ tenantId: newId() })).toMatchObject({ code: 'NOT_FOUND' });
    // Neither log says anything of what was read.
    const logged = await getTenantDb(mine.tenantId, 'admin').read((tx) =>
      tx.query(
        `select 1 from ${AUDIT_LOG_SOURCE} a
          where tenant_id = $1::uuid and actor_staff_id = $2::uuid
            and (detail::text like $3 or object_id = $4)`,
        [mine.tenantId, staffId, `%${own}%`, own],
      ),
    );
    expect(logged).toEqual([]);
  });

  it('TAB4 results: a role without experiments.read reads neither home', async () => {
    const pages = vi.fn(async () => {});
    seen.beforePage = pages;
    for (const held of [['tenants.read', 'fleet.read'], ['experiments.manage']] as const) {
      const staffId = newId();
      const app = adminTestApp({
        session: session('some', staffId),
        rolePermissions: () => [...held],
      });
      for (const input of [{}, { tenantId: mine.tenantId }]) {
        expect(await refused(input, app)).toMatchObject({ code: 'FORBIDDEN' });
      }
      expect(await auditOf(mine.tenantId, staffId)).toEqual({ staff: [], tenant: [] });
    }
    expect(pages).not.toHaveBeenCalled();
  });
});
