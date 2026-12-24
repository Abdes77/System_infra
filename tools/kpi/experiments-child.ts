// TAB1S10: the child processes of tools/kpi/experiments.mjs. Always started as
// `node --import tsx tools/kpi/experiments-child.ts` (never through the `tsx` command, whose wrapper
// process would take a SIGKILL meant for the caller), with NODE_ENV=test and every database URL
// pointed at the measurement's own database; with another one it stops at once.
//
// It prints `READY`, then answers the calls of the harness, one JSON line each on its input. Every
// call ends with `DONE <no> <json>` or `FAIL <no> <why>`. The calls:
//
//   stable  KTB 1 (a): units noted in three stages and asked again after the last one.
//   even    KTB 1 (b): how many splits a chi-square at 0.001 refuses.
//   begin   KTB 2: the plan of one history (all its random choices), with its test, running.
//   grow    KTB 2: a new stage of that test.
//   end     KTB 2: stops that test, so that the list of the open tests stays short.
//   note    KTB 2: one call of the engine, as one of the two processes that work at once. Prints
//           `CALL <no>` just before the engine is called and, only after its answer came back,
//           `ACK <unit> <version> <stage>` with what is stored, or `NONE <unit>` when nothing is.
//   plant   KTB 2, results (TAB2S10c): the plan of one history with its test, running, and its units.
//   grown   KTB 2, results: the stage that begins in the middle, with its units.
//   put     KTB 2, results: the totals a second source hands in.
//   told    KTB 2, results: what the report says at the end; the test is stopped.
//   warm    KTB 2, results: loads what a slice needs.
//   know    KTB 2, results: the test the next slices are of, and the results its kind will answer.
//   slice   KTB 2, results: one slice of the engine. Prints `CALL <no>` just before it begins,
//           `ASKED <goal> <unit> …` when it has read its units and asks the kind, and `ANSWERED` when
//           the kind has answered; the write comes after that. `DONE` is said after the slice ended.
//   verdict KTB 2, results: works the verdict out and keeps it, as a tick does.
//
// The process ends when its input ends, so none outlives a harness that was killed; `even`, which
// uses no database, first counts to its end.
import { writeSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { type Random, seeded } from '../../packages/ads-signals/test/random.ts';
import { newId } from '../../packages/db/src/id.ts';
import {
  type Actor,
  type AuthDb,
  authDb,
  commitChange,
  getTenantDb,
  type Row,
  type SqlRunner,
  type TenantDb,
} from '../../packages/db/src/index.ts';
import { createTestTenant } from '../../packages/db/src/testing.ts';
import {
  drawArm,
  type Goal,
  type OpenTest,
  type Stage,
  type TestInput,
  type VersionKey,
} from '../../packages/experiments/src/index.ts';
import type { By, PutTotals, TestKind } from '../../packages/server/src/experiments/index.ts';
import { openTenantTests, openTests } from '../../packages/server/src/experiments/open.ts';
import { noteTenantUnits } from '../../packages/server/src/experiments/tenant-units.ts';
import { drawUnit } from '../../packages/server/src/experiments/units.ts';
import type { PlannedUnit } from '../../packages/server-admin/test/experiments/figure-stories/home.ts';
import {
  goal,
  testInput,
  version,
} from '../../packages/server-admin/test/experiments/stories/input.ts';
import { refuseOtherDatabases } from './experiments.mjs';

type Shares = Stage['shares'];

const KEYS: readonly VersionKey[] = ['a', 'b', 'c', 'd'];
const HOUR = 3_600_000;
const BY: By = { origin: 'staff', staffId: newId() };
const ACTOR: Actor = { userId: null, staffId: newId(), requestId: 'kpi-experiments' };
const STOPPED = { outcome: 'stopped', code: 'measured' } as const;

/**
 * What makes and moves tests, with the stand-in kinds and their gates open. Loaded by the first call
 * that needs it: it takes over a second, and the processes that are killed only note units.
 */
async function loadStores() {
  const [server, staff, planted, kinds] = await Promise.all([
    import('../../packages/server/src/experiments/index.ts'),
    import('../../packages/server-admin/src/experiments/index.ts'),
    import('../../packages/server/test/experiments/platform-tests.ts'),
    import('../../packages/server/test/experiments/stand-in-kinds.ts'),
  ]);
  kinds.useStandInKinds();
  return { ...server, ...staff, ...planted, kinds: kinds.standIns() };
}
let loading: ReturnType<typeof loadStores> | undefined;
const stores = () => {
  loading ??= loadStores();
  return loading;
};

const hourAgo = () => new Date(Date.now() - HOUR);
const numberedId = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const sharesFrom = (parts: readonly number[]): Shares =>
  Object.fromEntries(parts.map((part, i) => [KEYS[i], part]));

/**
 * The shares of `stages` stages of a test with 2 to 4 versions: every challenger grows each time and
 * none gets more than `a`, which the engine refuses.
 */
export function growingShares(random: Random, stages: number): Shares[] {
  const challengers = random.between(1, 3);
  const last = Array.from({ length: challengers }, () =>
    random.between(1500, Math.floor(10_000 / (challengers + 1))),
  );
  return Array.from({ length: stages }, (_, i) => {
    const parts = last.map((part) => Math.floor((part * (i + 1)) / stages));
    return sharesFrom([10_000 - parts.reduce((sum, part) => sum + part, 0), ...parts]);
  });
}

/** Shares for `count` versions, in parts of 10,000, each at least 500. */
function randomParts(random: Random, count: number): number[] {
  const weights = Array.from({ length: count }, () => random.between(1, 100));
  const sum = weights.reduce((total, weight) => total + weight, 0);
  const parts = weights.map((w) => 500 + Math.floor((w * (10_000 - 500 * count)) / sum));
  parts[0] = 10_000 - parts.slice(1).reduce((total, part) => total + part, 0);
  return parts;
}

/** Critical values of a chi-square at 0.001, for 2, 3 and 4 versions. */
const CRITICAL = [10.828, 13.816, 16.266] as const;

/** Whether a chi-square at 0.001 refuses `seen` units per version for shares of `parts`. */
export function splitFails(seen: readonly number[], parts: readonly number[]): boolean {
  const units = seen.reduce((sum, count) => sum + count, 0);
  const chi = parts.reduce((sum, part, i) => {
    const wanted = (units * part) / 10_000;
    return sum + ((seen[i] as number) - wanted) ** 2 / wanted;
  }, 0);
  return chi > (CRITICAL[parts.length - 2] as number);
}

// ---------------------------------------------------------------------------------------------
// The two homes, by the functions of the product.

const versionsFor = (shares: Shares) => Object.keys(shares).map(version);
const inputFor = (kind: string, shares: Shares): TestInput =>
  testInput(kind, { versions: versionsFor(shares), shares });

const asStaff = <T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> =>
  authDb('admin').transaction(fn);

/** Creates and starts a test of a stand-in kind; it has run for an hour. */
async function beginTest(tenantId: string | null, shares: Shares): Promise<string> {
  const { platform, tenant } = (await stores()).kinds;
  return startTest(tenantId, inputFor((tenantId === null ? platform : tenant).key, shares));
}

/** Creates a test and starts it at `now`. */
async function startTest(
  tenantId: string | null,
  input: TestInput,
  now = hourAgo(),
): Promise<string> {
  const s = await stores();
  if (tenantId === null) {
    const { testId } = await asStaff((tx) => s.createPlatformTest(tx, input, BY));
    await asStaff((tx) => s.startPlatformTest(tx, testId, BY, { codes: [], rev: 1 }, now));
    return testId;
  }
  const db = getTenantDb(tenantId);
  const { testId } = await s.createTenantTest(db, ACTOR, input);
  await s.startTenantTest(db, ACTOR, testId, { rev: 1, now });
  return testId;
}

async function growTest(
  tenantId: string | null,
  testId: string,
  shares: Shares,
  now = new Date(),
): Promise<void> {
  const s = await stores();
  if (tenantId === null) await asStaff((tx) => s.setPlatformShares(tx, testId, shares, BY, now));
  else await s.setTenantShares(getTenantDb(tenantId), ACTOR, testId, shares, { now });
}

async function stopTest(tenantId: string | null, testId: string, now = new Date()): Promise<void> {
  const s = await stores();
  if (tenantId === null) await asStaff((tx) => s.stopPlatformTest(tx, testId, STOPPED, BY, now));
  else await s.stopTenantTest(getTenantDb(tenantId), ACTOR, testId, STOPPED, { now });
}

/** The test as a process knows it that reads the open tests now. */
async function readOpen(tenantId: string | null, testId: string): Promise<OpenTest> {
  const list = await (tenantId === null
    ? openTests({ fresh: true })
    : openTenantTests(getTenantDb(tenantId), { fresh: true }));
  const test = list.find((t) => t.id === testId);
  if (!test) throw new Error(`the test ${testId} is not open`);
  return test;
}

// ---------------------------------------------------------------------------------------------
// KTB 1.

/** Asks `drawUnit` for many units, eight at a time. */
async function drawAll(test: OpenTest, units: readonly string[]) {
  const out = [];
  for (let i = 0; i < units.length; i += 8) {
    const some = units.slice(i, i + 8);
    out.push(...(await Promise.all(some.map((unit) => drawUnit({ test, unit, now: new Date() })))));
  }
  return out;
}

/**
 * KTB 1 (a). Half of the tests have the ids and units of `newId()` and are made and grown by the
 * store; the others are numbered, which the store does not do, so their rows are written directly.
 * The second question is asked with the test as it is read back after its last stage. `moved`: units
 * that would get another version if they were drawn anew, so the measurement can notice a change.
 */
export async function stable(o: { seed: number; tests: number; units: number; asked: number }) {
  const random = seeded(o.seed);
  const planted = await stores();
  const sum = { compared: 0, changed: 0, moved: 0, dbCompared: 0, dbChanged: 0 };
  const perStage = [0, 0, 0];
  for (let t = 0; t < o.tests; t += 1) {
    const numbered = t % 2 === 1;
    const shares = growingShares(random, 3);
    const stages: Stage[] = [];
    let testId = numberedId(t);
    const cuts = [random.between(2000, 4500), random.between(5500, 8000)] as const;
    const units = Array.from({ length: o.units }, (_, i) => {
      const moment = random.below(10_000);
      const stage = moment < cuts[0] ? 1 : moment < cuts[1] ? 2 : 3;
      return { unit: `visitor:${numbered ? i : newId()}`, stage, version: '' };
    });
    const inDb = units.slice(0, o.asked);
    const noted = new Map<string, string>();
    for (const no of [1, 2, 3]) {
      const now = shares[no - 1] as Shares;
      stages.push({ no, from: hourAgo().toISOString(), shares: now });
      if (numbered && no === 1) {
        const versions = versionsFor(now).map((v, i) => ({
          key: KEYS[i] as VersionKey,
          ...v,
          droppedAt: null,
          dropCode: null,
        }));
        await planted.storedPlatformTest({ id: testId, versions, stages });
      } else if (numbered) await planted.changePlatformTest(testId, { stages });
      else if (no === 1) testId = await beginTest(null, now);
      else await growTest(null, testId, now);

      const test = await readOpen(null, testId);
      for (const entry of units) {
        if (entry.stage !== no) continue;
        const draw = drawArm(test, entry.unit);
        if (draw.stage !== no)
          throw new Error(`a unit was drawn in stage ${draw.stage}, not ${no}`);
        entry.version = draw.version;
        perStage[no - 1] = (perStage[no - 1] as number) + 1;
      }
      const asking = inDb.filter((entry) => entry.stage === no);
      const answers = await drawAll(
        test,
        asking.map((entry) => entry.unit),
      );
      asking.forEach((entry, i) => {
        noted.set(entry.unit, `${answers[i]?.version} ${answers[i]?.stage}`);
      });
    }

    const last = await readOpen(null, testId);
    for (const { unit, stage, version: first } of units) {
      sum.compared += 1;
      if (drawArm(last, unit, stage).version !== first) sum.changed += 1;
      if (drawArm(last, unit).version !== first) sum.moved += 1;
    }
    const again = await drawAll(
      last,
      inDb.map((entry) => entry.unit),
    );
    inDb.forEach(({ unit, stage, version: first }, i) => {
      const now = `${again[i]?.version} ${again[i]?.stage}`;
      sum.dbCompared += 1;
      if (now !== noted.get(unit) || now !== `${first} ${stage}`) sum.dbChanged += 1;
    });
    await stopTest(null, testId);
  }
  return { ...sum, tests: o.tests, perStage };
}

/** KTB 1 (b): `tests` tests with random shares, `units` to twice as many units each. */
export function even(o: { seed: number; tests: number; units: number }) {
  const random = seeded(o.seed);
  let failed = 0;
  let fewest = Number.POSITIVE_INFINITY;
  for (let t = 0; t < o.tests; t += 1) {
    const numbered = t % 2 === 1;
    const parts = randomParts(random, 2 + (t % 3));
    const no = random.between(1, 4);
    const test = {
      id: numbered ? numberedId(t) : newId(),
      stages: [{ no, from: '2026-01-01T00:00:00Z', shares: sharesFrom(parts) }],
    };
    const units = random.between(o.units, 2 * o.units);
    const seen = parts.map(() => 0);
    for (let u = 0; u < units; u += 1) {
      const place = KEYS.indexOf(drawArm(test, `visitor:${numbered ? u : newId()}`).version);
      seen[place] = (seen[place] as number) + 1;
    }
    if (splitFails(seen, parts)) failed += 1;
    fewest = Math.min(fewest, units);
  }
  return { tests: o.tests, failed, fewest };
}

// ---------------------------------------------------------------------------------------------
// KTB 2.

/** One unit in a call. `before` and `userId`: the visitor who becomes this person. */
interface Ask {
  unit: string;
  before?: string;
  userId?: string;
}
/** One call of the engine; `fresh`: the process reads the open tests again before it. */
interface Call {
  asks: Ask[];
  fresh: boolean;
}

/**
 * Everything one history does. Each step holds the call of the first and of the second process;
 * where both have one, the harness sends the two at the same moment. The choices depend on `seed`
 * and `index` alone, so the four histories that run at once do not change each other's.
 */
export function historyPlan(seed: number, index: number) {
  const random = seeded(seed + Math.imul(index + 1, 0x9e3779b1));
  // Ten histories of one home, ten of the other; three of each ten have a kill.
  const tenant = Math.floor(index / 10) % 2 === 1;
  const total = random.between(20, 60);
  // Only the platform's home takes a visitor over; a tenant's unit has no second name.
  const persons = tenant ? 0 : Math.floor((total * random.between(10, 30)) / 100);

  /** An ask with its place in time. `second`: what the second process asks at that moment. */
  const entries: { at: number; ask: Ask; second?: Ask }[] = [];
  const moment = () => random.below(1_000_000);
  const people: { visitor: string; person: string }[] = [];
  for (let i = 0; i < total - 2 * persons; i += 1) {
    const ask = { unit: `visitor:${newId()}` };
    entries.push({ at: moment(), ask });
    if (random.chance(30)) entries.push({ at: moment(), ask });
  }
  for (let i = 0; i < persons; i += 1) {
    const userId = newId();
    const visitor = { unit: `visitor:${newId()}`, ...(random.chance(25) ? { userId } : {}) };
    const person = { unit: `user:${userId}`, before: visitor.unit, userId };
    people.push({ visitor: visitor.unit, person: person.unit });
    const [first, then, later] = [moment(), moment(), moment()].sort((x, y) => x - y) as [
      number,
      number,
      number,
    ];
    entries.push({ at: first, ask: visitor });
    // Both processes take the visitor over, or one does while the other still asks for the visitor.
    entries.push({ at: then, ask: person, ...(random.chance(40) ? { second: visitor } : {}) });
    if (random.chance(50)) entries.push({ at: later, ask: random.pick([visitor, person]) });
  }
  entries.sort((x, y) => x.at - y.at);

  const steps: [Call | null, Call | null][] = [];
  const callOf = (asks: Ask[]): Call | null =>
    asks.length > 0 ? { asks, fresh: random.chance(50) } : null;
  for (let i = 0; i < entries.length; ) {
    const size = tenant ? random.between(1, 5) : 1;
    const sides: [Ask[], Ask[]] = [[], []];
    for (const { ask, second } of entries.slice(i, i + size)) {
      const who = second ? 0 : random.below(5);
      if (who !== 4) sides[0].push(ask);
      if (who !== 3) sides[1].push(second ?? ask);
    }
    steps.push([callOf(sides[0]), callOf(random.shuffle(sides[1]))]);
    i += size;
  }

  const shares = growingShares(random, random.between(2, 4));
  const grows = shares
    .slice(1)
    .map(() => random.between(1, steps.length - 1))
    .sort((x, y) => x - y)
    .map((step, i) => ({ step, shares: shares[i + 1] as Shares }));

  const side = random.below(2);
  const own = steps.flatMap((step, i) => (step[side] ? [i] : []));
  const kill =
    index % 10 < 3
      ? {
          side,
          // Not one of the last steps, so that a kill that misses its call can be repeated.
          step: random.pick(own.slice(0, Math.ceil(own.length * 0.8))),
          // The part of a usual call after which the process is killed.
          at: random.below(1000) / 1000,
          // Whether the process started in its place repeats the call that was cut off.
          again: random.chance(50),
        }
      : null;
  return { index, tenant, first: shares[0] as Shares, steps, grows, people, kill };
}

/** The test this process asked for last, as it knew it then: maybe before the newest stage. */
let known: OpenTest | null = null;

async function note(
  no: number,
  o: Call & { testId: string; tenantId: string | null; early: boolean },
): Promise<void> {
  if (o.fresh || known?.id !== o.testId) known = await readOpen(o.tenantId, o.testId);
  const test = known;
  say(`CALL ${no}`);
  if (o.early) {
    // The planted fault: an answer that is given before anything is stored.
    for (const { unit } of o.asks) {
      const { version: own, stage } = drawArm(test, unit);
      say(`ACK ${unit} ${own} ${stage}`);
    }
  }
  const stored = await (o.tenantId === null
    ? notePlatform(test, o.asks)
    : noteTenant(test, o.tenantId, o.asks));
  if (o.early) return;
  for (const { unit } of o.asks) {
    const row = stored.get(unit);
    say(row ? `ACK ${unit} ${row.version} ${row.stage}` : `NONE ${unit}`);
  }
}

type Stored = Map<string, { version: string; stage: number }>;

async function notePlatform(test: OpenTest, asks: readonly Ask[]): Promise<Stored> {
  const stored: Stored = new Map();
  for (const ask of asks) {
    const row = await drawUnit({ test, ...ask, now: new Date() });
    if (row) stored.set(ask.unit, row);
  }
  return stored;
}

/** As a kind notes the units of a tenant: inside its own change, and heard only after the commit. */
async function noteTenant(test: OpenTest, tenantId: string, asks: readonly Ask[]): Promise<Stored> {
  const seenAt = new Date().toISOString();
  const rows = asks.map(({ unit }) => {
    const { version: drawn, stage } = drawArm(test, unit);
    return { unit, version: drawn, stage, seenAt };
  });
  const { stored } = await commitChange(getTenantDb(tenantId), {
    actor: ACTOR,
    action: 'experiments.kpi_note',
    object: { kind: 'experiment', id: test.id },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => noteTenantUnits(tx, test.id, rows),
    audit: ({ added }) => ({ added }),
    events: ({ added }) => [{ topic: 'experiments.kpi_note', payload: { testId: test.id, added } }],
  });
  return new Map(stored.map((row) => [row.unit, row]));
}

async function begin({ seed, index }: { seed: number; index: number }) {
  const plan = historyPlan(seed, index);
  const tenantId = plan.tenant ? (await createTestTenant()).tenantId : null;
  return { ...plan, tenantId, testId: await beginTest(tenantId, plan.first) };
}

// ---------------------------------------------------------------------------------------------
// KTB 2, part results.

/** What a unit's result for a goal is, and when it comes. */
export interface PlannedResult {
  /** Null: it never comes. */
  value: number | null;
  /** From this moment on (ISO) the kind answers it. */
  from: string;
  /** What the kind answers before: null, nothing for this unit, or a value that is refused. */
  before: 'null' | 'unnamed' | 'refused';
}
type Results = Record<string, Record<string, PlannedResult>>;
type HandedRow = PutTotals['rows'][number];

const DAY = 24 * HOUR;
/** The first day of every history: all times of a history are arguments, none is the machine's. */
const FIRST_DAY = Date.UTC(2026, 0, 5, 8);
const CAPS = { capMinor: 10_000, uncutCapMinor: 50_000 } as const;
const iso = (ms: number) => new Date(ms).toISOString();

const shareGoal = (key: string, over: Partial<Goal>) => goal(key, over);
const amountGoal = (key: string, over: Partial<Goal>) =>
  goal(key, {
    measure: 'amount',
    baseline: 5000,
    uncutBaseline: 8000,
    currency: 'EUR',
    ...CAPS,
    ...over,
  });

/** Money of one unit: often none, else below the first cap, between the two, or above both. */
function amountOf(random: Random): number {
  if (random.chance(40)) return 0;
  const [from, to] = random.pick([
    [1, 9_999],
    [1, 9_999],
    [10_000, 49_999],
    [50_000, 200_000],
  ] as const);
  return random.between(from, to);
}

/** What a second source counted in `stages`: a share and an amount with both its totals. */
function handedRows(random: Random, stages: number, versions: readonly VersionKey[]): HandedRow[] {
  const rowOf = (key: string, stage: number, by: VersionKey, values: readonly number[]) => ({
    goal: key,
    stage,
    version: by,
    n: values.length,
    sum: values.reduce((sum, y) => sum + y, 0),
    squares: values.reduce((sum, y) => sum + y * y, 0),
    hits: values.filter((y) => y !== 0).length,
  });
  const rows: HandedRow[] = [];
  for (let no = 1; no <= stages; no += 1) {
    for (const by of versions) {
      const many = <T>(one: () => T): T[] => Array.from({ length: random.between(1, 30) }, one);
      const paid = many(() => amountOf(random));
      const cut = (cap: number) => paid.map((y) => Math.min(y, cap));
      rows.push(
        rowOf(
          'booked',
          no,
          by,
          many(() => (random.chance(30) ? 1 : 0)),
        ),
        rowOf('paid', no, by, cut(CAPS.capMinor)),
        rowOf('paid:uncut', no, by, cut(CAPS.uncutCapMinor)),
      );
    }
  }
  return rows;
}

/**
 * Everything one history of results does, but its moments. `rounds`: the times at which both processes
 * measure until nothing is due; at the last one the time of every result is over. A second stage begins in
 * the round `middle`, while they measure. The choices depend on `seed` and `index` alone.
 */
export function resultsPlan(seed: number, index: number) {
  const random = seeded(seed + Math.imul(index + 1, 0x9e3779b1));
  // Ten histories of one home, ten of the other; three of each ten have a kill.
  const tenant = Math.floor(index / 10) % 2 === 1;
  const hours = () => ({ afterHours: random.pick([24, 24, 48, 72]) });
  const third = random.below(4);
  const winner = random.pick(['booked', 'paid']);
  const role = (key: string): Goal['role'] => (key === winner ? 'winner' : 'guard');
  const goals = random.shuffle([
    shareGoal('booked', { role: role('booked'), ...hours() }),
    amountGoal('paid', { role: role('paid'), ...hours() }),
    ...(third === 1
      ? [shareGoal('complained', { role: 'guard', better: 'less', ...hours() })]
      : []),
    ...(third === 2 ? [amountGoal('paid_later', { role: 'shown', ...hours() })] : []),
  ]);

  const shares = growingShares(random, 2) as [Shares, Shares];
  const versions = Object.keys(shares[0]) as VersionKey[];
  const total = random.between(20, 200);
  const begun = FIRST_DAY + random.between(2 * DAY, 4 * DAY);
  const inFirst = Math.floor((total * random.between(30, 70)) / 100);
  const units: PlannedUnit[] = Array.from({ length: total }, (_, i) => {
    const first = i < inFirst;
    return {
      unit: `visitor:${newId()}`,
      version: random.pick(versions),
      stage: first ? 1 : 2,
      seenAt: iso(first ? FIRST_DAY + random.below(2 * DAY) : begun + random.below(DAY)),
      // As a visitor who became a person: never measured.
      counted: !random.chance(5),
    };
  });

  const results: Results = {};
  for (const { key, measure, afterHours } of goals) {
    const own: Record<string, PlannedResult> = {};
    results[key] = own;
    for (const { unit, seenAt } of units) {
      const due = Date.parse(seenAt) + afterHours * HOUR;
      const chance = random.below(100);
      own[unit] = {
        value:
          chance < 10 ? null : measure === 'amount' ? amountOf(random) : random.chance(30) ? 1 : 0,
        // A quarter comes late, but before the seven days are over in which it is waited for.
        from: iso(chance < 35 ? due + random.between(HOUR, 7 * DAY - HOUR) : due),
        before: random.pick(['null', 'unnamed', 'refused']),
      };
    }
  }

  const over = begun + DAY + 72 * HOUR + 7 * DAY;
  const times = Array.from({ length: random.between(4, 6) }, () =>
    random.between(FIRST_DAY + DAY, over),
  );
  const rounds = [...times, begun].sort((x, y) => x - y);
  const middle = rounds.indexOf(begun);
  // Later than any time at which a unit without a result is asked again.
  rounds.push(over + 7 * HOUR);
  const last = rounds.length - 1;

  // Messages of the second source, not in the order of their numbers; the highest one stands at the end.
  const puts = random.shuffle([1, 2, 3]).map((seq) => {
    const round = random.below(rounds.length);
    return { round, seq, rows: handedRows(random, round > middle ? 2 : 1, versions) };
  });

  const slices = (total * goals.length) / 30;
  return {
    index,
    tenant,
    goals,
    shares,
    units,
    results,
    rounds: rounds.map(iso),
    middle,
    puts,
    /** In this round the kind throws when it is asked for this goal. */
    refusal: random.chance(50) ? { round: random.below(last), goal: random.pick(goals).key } : null,
    size: random.between(10, 20),
    /** How long the kind takes to answer, in ms, slice after slice: the other process writes meanwhile. */
    pauses: Array.from({ length: 13 }, () => (random.chance(50) ? 0 : random.between(1, 6))),
    kill:
      index % 10 < 3
        ? {
            side: random.below(2),
            // So many slices of this side come first.
            after: random.below(Math.ceil(slices)),
            // Half of the kills come at any moment of a slice, half at any moment of its write alone.
            inWrite: random.chance(50),
            // The part of a usual slice, or of a usual write, after which the process is killed.
            at: random.below(1000) / 1000,
          }
        : null,
  };
}

/** Which statement of a slice is meant, in either home. */
const READS_UNITS = /\bfrom (platform|tenant)\.experiment_units\b/;
const LOCKS_UNITS = /\bfor update skip locked\s*$/;
const MOVES_UNITS = /^\s*update (platform|tenant)\.experiment_units\b/;

type Query = (text: string, params?: readonly unknown[]) => Promise<Row[]>;
/** `tx` with every statement sent through `query`. */
const through = <T extends SqlRunner>(tx: T, query: Query): T => ({ ...tx, query });

/** The connections of a slice, or what a planted fault makes of them. */
interface Hands {
  platform(db: AuthDb): AuthDb;
  tenant(db: TenantDb): { db: TenantDb; commit: typeof commitChange };
}

/**
 * The fault `no-comparison`: the write is told that every unit stands where it was read, so nothing notices
 * that another slice moved it on meanwhile.
 */
function withoutComparison(): Hands {
  const asRead = new Map<unknown, Row>();
  const wrap = <T extends SqlRunner>(tx: T): T =>
    through(tx, async (text, params) => {
      const rows = await tx.query(text, params);
      if (LOCKS_UNITS.test(text)) {
        return rows.map((row) => {
          const { goals_done, due } = asRead.get(row.unit) ?? row;
          return { ...row, goals_done, due };
        });
      }
      if (READS_UNITS.test(text)) for (const row of rows) asRead.set(row.unit, row);
      return rows;
    });
  return {
    platform: (db) => ({ ...wrap(db), transaction: (fn) => db.transaction((tx) => fn(wrap(tx))) }),
    tenant: (db) => ({
      db: { ...db, read: (fn) => db.read((tx) => fn(wrap(tx))) },
      commit: (_db, change) =>
        commitChange(db, { ...change, apply: (tx) => change.apply(wrap(tx)) }),
    }),
  };
}

/** The fault `two-transactions`: the units move on in a transaction of their own, after that of the totals. */
function inTwoTransactions(): Hands {
  let kept: Parameters<Query>[] = [];
  const keeping = <T extends SqlRunner>(tx: T): T =>
    through(tx, async (text, params) => {
      if (!MOVES_UNITS.test(text)) return tx.query(text, params);
      kept.push([text, params]);
      return [];
    });
  const moveOn = async (tx: SqlRunner) => {
    const all = kept;
    kept = [];
    for (const [text, params] of all) await tx.query(text, params);
  };
  return {
    platform: (db) => ({
      ...db,
      transaction: async (fn) => {
        const out = await db.transaction((tx) => fn(keeping(tx)));
        await db.transaction(moveOn);
        return out;
      },
    }),
    tenant: (db) => ({
      db,
      commit: async (_db, change) => {
        const out = await commitChange(db, {
          ...change,
          apply: (tx) => change.apply(keeping(tx)),
        });
        await commitChange(db, { ...change, apply: (tx) => moveOn(tx).then(() => out) });
        return out;
      },
    }),
  };
}

const UNTOUCHED: Hands = {
  platform: (db) => db,
  tenant: (db) => ({ db, commit: commitChange }),
};
const FAULTS: Record<string, () => Hands> = {
  'two-transactions': inTwoTransactions,
  'no-comparison': withoutComparison,
};

/** What this process measures: its test, the results of the kind, and the slice it is in. */
interface Known {
  testId: string;
  tenantId: string | null;
  results: Results;
  hands: Hands;
}
let measured: Known | null = null;
const inSlice = { now: 0, refuse: null as string | null, pause: 0, refused: false };

const BEFORE = { null: null, unnamed: undefined, refused: -1 } as const;

/** What the stand-in kinds of the slices answer: the planted results, as of the time of the slice. */
const measure: NonNullable<TestKind['measure']> = async (_read, { key }, units) => {
  say(`ASKED ${key} ${units.map(({ unit }) => unit).join(' ')}`);
  await sleep(inSlice.pause);
  if (inSlice.refuse === key) {
    inSlice.refused = true;
    throw new Error('the kind of the measurement refuses');
  }
  const found = new Map<string, number | null>();
  for (const { unit } of units) {
    const planned = measured?.results[key]?.[unit];
    if (!planned) throw new Error(`no result was planted for ${key} of ${unit}`);
    const { value, from, before } = planned;
    const answer = value !== null && inSlice.now >= Date.parse(from) ? value : BEFORE[before];
    if (answer !== undefined) found.set(unit, answer);
  }
  say('ANSWERED');
  return found;
};

/**
 * The slices and verdicts of both homes, with the two stand-in kinds whose results the engine measures. Not
 * the whole of `stores()`: 300 processes are killed and replaced, and it would take each of them twice as long.
 */
async function loadMeasuring() {
  const [slices, verdicts, tenants, { measuredKinds }, { passGatesForTests }] = await Promise.all([
    import('../../packages/server-admin/src/experiments/measure.ts'),
    import('../../packages/server-admin/src/experiments/report.ts'),
    import('../../packages/server/src/experiments/index.ts'),
    import('../../packages/server/test/experiments/measured-kinds.ts'),
    import('../../packages/server/src/experiments/gates.ts'),
  ]);
  const { platform, tenant } = measuredKinds();
  for (const kind of [platform, tenant]) {
    tenants.defineTestKind({ ...kind, measure });
    passGatesForTests(kind.key);
  }
  const kindOf = (tenantId: string | null) => (tenantId === null ? platform : tenant).key;
  return { ...tenants, ...slices, ...verdicts, kindOf };
}
let loadingMeasuring: ReturnType<typeof loadMeasuring> | undefined;
const measuring = () => {
  loadingMeasuring ??= loadMeasuring();
  return loadingMeasuring;
};

/** The rows of units, all waiting for their first goal. */
async function plantUnits(tenantId: string | null, testId: string, units: PlannedUnit[]) {
  if (tenantId === null) {
    const home = await import(
      '../../packages/server-admin/test/experiments/figures-platform-home.ts'
    );
    await home.plantUnits(testId, units);
    return;
  }
  const planted = await import('../../packages/server/test/experiments/planted-tests.ts');
  await planted.plantPlanned({ tenantId, target: 'tenant' }, testId, units);
}

type Home = { tenantId: string | null; testId: string };

async function plant({ seed, index }: { seed: number; index: number }) {
  const plan = resultsPlan(seed, index);
  const { kindOf } = await measuring();
  const tenantId = plan.tenant ? (await createTestTenant()).tenantId : null;
  const input = { ...inputFor(kindOf(tenantId), plan.shares[0]), goals: plan.goals };
  const testId = await startTest(tenantId, input, new Date(FIRST_DAY));
  const first = plan.units.filter((unit) => unit.stage === 1);
  await plantUnits(tenantId, testId, first);
  return { ...plan, tenantId, testId };
}

/** The stage in the middle: begun by the product, then its units. */
async function grown(o: Home & { shares: Shares; now: string; units: PlannedUnit[] }) {
  await growTest(o.tenantId, o.testId, o.shares, new Date(o.now));
  await plantUnits(o.tenantId, o.testId, o.units);
}

async function put({ tenantId, ...input }: PutTotals & { tenantId: string | null }) {
  const s = await stores();
  if (tenantId === null) await asStaff((tx) => s.putPlatformTotals(tx, input));
  else await s.putTenantTotals(getTenantDb(tenantId), ACTOR, input);
}

/** What staff read at the end of a history. */
async function told(o: Home & { now: string }) {
  const s = await measuring();
  const now = new Date(o.now);
  const { units, missing } = await (o.tenantId === null
    ? s.reportOf(o.testId, { now })
    : s.tenantReportOf(getTenantDb(o.tenantId), o.testId, now));
  await stopTest(o.tenantId, o.testId, now);
  return { units, missing };
}

/** Loads what a slice needs before a history waits for it. */
async function warm() {
  await measuring();
}

async function know({ fault, ...o }: Home & { results: Results; fault: string | null }) {
  const hands = fault === null ? UNTOUCHED : FAULTS[fault]?.();
  if (!hands) throw new Error(`no such fault: ${fault}`);
  measured = { ...o, hands };
}

/** The test this process measures. */
function mine(): Known {
  if (!measured) throw new Error('no test is known');
  return measured;
}

/** One slice. `refused`: the kind threw, as it was told to. */
async function slice(
  no: number,
  o: { now: string; size: number; refuse: string | null; pause: number },
) {
  const s = await measuring();
  const { testId, tenantId, hands } = mine();
  const { size, refuse, pause } = o;
  const now = new Date(o.now);
  Object.assign(inSlice, { now: now.getTime(), refuse, pause, refused: false });
  say(`CALL ${no}`);
  try {
    if (tenantId === null) {
      const db = hands.platform(authDb('admin'));
      return await s.measurePlatformSlice(testId, now, { db, size });
    }
    const { db, commit } = hands.tenant(getTenantDb(tenantId));
    return await s.measureTenantSlice(db, commit, ACTOR, testId, now, { size });
  } catch (error) {
    if (!inSlice.refused) throw error;
    return { refused: true };
  }
}

async function verdict({ now }: { now: string }) {
  const s = await measuring();
  const { testId, tenantId } = mine();
  const at = new Date(now);
  const { reading } = await (tenantId === null
    ? s.keepVerdict(testId, at)
    : s.keepTenantVerdict(getTenantDb(tenantId), commitChange, ACTOR, testId, at));
  if (!reading) throw new Error(`the rules refuse the figures of the test ${testId}`);
}

// ---------------------------------------------------------------------------------------------

/**
 * Writes a whole line before it returns. The output does not block (tsx makes it so), and a plan is up to
 * 100 KB: when the harness is slow to read, a write takes a part of the line, or none (`EAGAIN`).
 */
export function writeLine(
  line: string,
  write: (rest: Uint8Array) => number = (rest) => writeSync(1, rest),
): void {
  let rest: Uint8Array = Buffer.from(`${line}\n`);
  while (rest.length > 0) {
    try {
      rest = rest.subarray(write(rest));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EAGAIN') throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1);
    }
  }
}

/** Written at once: a line said before a kill is never lost in a buffer of this process. */
const say = (line: string) => writeLine(line);

type Input = { no: number; op: string } & Record<string, unknown>;
const OPS: Record<string, (input: never, no: number) => unknown> = {
  stable,
  even,
  begin,
  grow: (o: { tenantId: string | null; testId: string; shares: Shares }) =>
    growTest(o.tenantId, o.testId, o.shares),
  end: (o: { tenantId: string | null; testId: string }) => stopTest(o.tenantId, o.testId),
  note: (o: Parameters<typeof note>[1], no) => note(no, o),
  plant,
  grown,
  put,
  told,
  warm,
  know,
  slice: (o: Parameters<typeof slice>[1], no) => slice(no, o),
  verdict,
};

function main(): void {
  refuseOtherDatabases(process.env);
  const input = createInterface({ input: process.stdin });
  input.on('line', async (line) => {
    const { no, op, ...rest } = JSON.parse(line) as Input;
    try {
      const run = OPS[op];
      if (!run) throw new Error(`no such call: ${op}`);
      say(`DONE ${no} ${JSON.stringify((await run(rest as never, no)) ?? null)}`);
    } catch (error) {
      const why = error instanceof Error ? (error.stack ?? error.message) : String(error);
      say(`FAIL ${no} ${JSON.stringify(why)}`);
    }
  });
  input.on('close', () => process.exit(0));
  say('READY');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
