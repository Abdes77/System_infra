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
//   pages   KTB 3: the app's normal pages without and with open tests, block by block (TAB1S12). The
//           process is then started with tools/kpi/experiments-statements.mjs, which hears every
//           statement it sends.
//   plant   KTB 4: the tenants, their tests with the index rows, and the open platform tests.
//   ask     KTB 4: asks for versions and answers how long each call took.
//
// The process ends when its input ends, so none outlives a harness that was killed; `even`, which
// uses no database, first counts to its end.
import { writeSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { type Random, seeded } from '../../packages/ads-signals/test/random.ts';
import { newId } from '../../packages/db/src/id.ts';
import {
  type Actor,
  authDb,
  commitChange,
  currentDbRole,
  getTenantDb,
  type SqlRunner,
} from '../../packages/db/src/index.ts';
import { createTestTenant, withConn } from '../../packages/db/src/testing.ts';
import {
  drawArm,
  type OpenTest,
  type Stage,
  type TestInput,
  type VersionKey,
} from '../../packages/experiments/src/index.ts';
import type { By } from '../../packages/server/src/experiments/index.ts';
import {
  openSeamForTests,
  openTenantTests,
  openTests,
} from '../../packages/server/src/experiments/open.ts';
import { noteTenantUnits } from '../../packages/server/src/experiments/tenant-units.ts';
import { drawUnit } from '../../packages/server/src/experiments/units.ts';
import { testInput, version } from '../../packages/server-admin/test/experiments/stories/input.ts';
import { refuseOtherDatabases } from './experiments.mjs';

type Shares = Stage['shares'];

const KEYS: readonly VersionKey[] = ['a', 'b', 'c', 'd'];
const HOUR = 3_600_000;
const BY: By = { origin: 'staff', staffId: newId() };
const ACTOR: Actor = { userId: null, staffId: newId(), requestId: 'kpi-experiments' };
const STOPPED = { outcome: 'stopped', code: 'measured' } as const;

/**
 * What makes and moves tests, with the stand-in kinds, which pass the real gates. Loaded by the first
 * call that needs it: it takes over a second, and the processes that are killed only note units.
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

/** Version `a` is what the stand-in kinds have in use for every subject: the start gate asks for it. */
const versionsFor = (shares: Shares) =>
  Object.keys(shares).map((key) => version(key === 'a' ? 'first' : key));
export const inputFor = (kind: string, shares: Shares): TestInput =>
  testInput(kind, { versions: versionsFor(shares), shares });

const asStaff = <T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> =>
  authDb('admin').transaction(fn);

/** Creates and starts a test; it has run for an hour. */
async function beginTest(tenantId: string | null, shares: Shares): Promise<string> {
  const now = hourAgo();
  const s = await stores();
  if (tenantId === null) {
    const input = inputFor(s.kinds.platform.key, shares);
    const { testId } = await asStaff((tx) => s.createPlatformTest(tx, input, BY));
    await asStaff((tx) => s.startPlatformTest(tx, testId, BY, { codes: [], rev: 1 }, now));
    return testId;
  }
  const db = getTenantDb(tenantId);
  const { testId } = await s.createTenantTest(db, ACTOR, inputFor(s.kinds.tenant.key, shares));
  await s.startTenantTest(db, ACTOR, testId, { rev: 1, now });
  return testId;
}

async function growTest(tenantId: string | null, testId: string, shares: Shares): Promise<void> {
  const s = await stores();
  if (tenantId === null) await asStaff((tx) => s.setPlatformShares(tx, testId, shares, BY));
  else await s.setTenantShares(getTenantDb(tenantId), ACTOR, testId, shares);
}

async function stopTest(tenantId: string | null, testId: string): Promise<void> {
  const s = await stores();
  if (tenantId === null) await asStaff((tx) => s.stopPlatformTest(tx, testId, STOPPED, BY));
  else await s.stopTenantTest(getTenantDb(tenantId), ACTOR, testId, STOPPED);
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
// KTB 3 and KTB 4: many tests at once, written straight to the tables.

/** What of the product and its test helpers only these two measurements need. */
async function loadPages() {
  const [rows, columns, support, app, context, records, blocks] = await Promise.all([
    import('../../packages/server/test/experiments/platform-tests.ts'),
    import('../../packages/server/src/experiments/row.ts'),
    import('../../packages/server/test/procedures/support.ts'),
    import('../../packages/server/src/testing.ts'),
    import('../../packages/server/src/context.ts'),
    import('../../packages/records/src/testing.ts'),
    import('../../packages/blocks/src/index.ts'),
  ]);
  return { ...rows, ...columns, ...support, ...app, ...context, ...records, ...blocks };
}

const JSON_COLUMNS = ['versions', 'stages', 'goals'];

/** `n` running tests as rows of the table, each about a subject of its own. */
async function runningTests(n: number, over: { kind?: string } = {}) {
  const { platformRow, columnsOf } = await loadPages();
  return Array.from({ length: n }, () => {
    const { names, params } = columnsOf(platformRow(over));
    return Object.fromEntries(
      names.map((name, i) => [
        name,
        JSON_COLUMNS.includes(name) ? JSON.parse(params[i] as string) : params[i],
      ]),
    ) as Record<string, unknown> & { id: string };
  });
}

type TestRows = Awaited<ReturnType<typeof runningTests>>;
const FILL = `select r.* from jsonb_populate_recordset`;

const insertPlatformTests = (c: SqlRunner, rows: TestRows) =>
  c.query(
    `insert into platform.experiments ${FILL}(null::platform.experiments, $1::text::jsonb) r`,
    [JSON.stringify(rows)],
  );

/** In a transaction of its own, because the owner too sees only the rows of the tenant that is set. */
async function forTenant(c: SqlRunner, tenantId: string, work: () => Promise<unknown>) {
  await c.query('begin');
  await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
  await work();
  await c.query('commit');
}

const insertTenantTests = (c: SqlRunner, tenantId: string, rows: TestRows) =>
  forTenant(c, tenantId, () =>
    c.query(`insert into tenant.experiments ${FILL}(null::tenant.experiments, $1::text::jsonb) r`, [
      JSON.stringify(rows.map((row) => ({ ...row, tenant_id: tenantId }))),
    ]),
  );

const insertIndexRows = (c: SqlRunner, rows: { tenantId: string; testId: string }[]) =>
  c.query(
    `insert into platform.experiment_index (tenant_id, test_id, kind, state, rev)
     select r.t, r.e, 'standin.tenant', 'running', 2 from unnest($1::uuid[], $2::uuid[]) r(t, e)`,
    [rows.map((row) => row.tenantId), rows.map((row) => row.testId)],
  );

function mustBeClient(): void {
  if (currentDbRole() !== 'client') throw new Error(`the role is ${currentDbRole()}, not client`);
}

/** Milliseconds from the start of `work` to its answer. */
async function timed<T>(work: () => Promise<T>): Promise<{ ms: number; value: T }> {
  const from = performance.now();
  const value = await work();
  return { ms: performance.now() - from, value };
}

// ---------------------------------------------------------------------------------------------
// KTB 3.

/** The statements this process has sent since the list was last emptied, by the driver itself. */
function heardStatements(): string[] {
  const list = (globalThis as Record<symbol, unknown>)[Symbol.for('erp.kpi.statements')];
  if (!Array.isArray(list)) throw new Error('nobody hears the statements of this process');
  return list as string[];
}

export const LOADS = ['list', 'home'] as const;
type Load = (typeof LOADS)[number];

/** What one state showed, over all its blocks. */
interface Seen {
  ms: Record<Load, number[]>;
  /** Per load: how many of its counted calls sent so many statements. */
  sent: Record<Load, Record<string, number>>;
  /** Per load: the statements of its timed calls together. */
  timed: Record<Load, number>;
  /** Every text sent during a call, those after a change of state that are not timed too. */
  texts: Set<string>;
  /** The open tests a request could see, looked up as the client role at both ends of each block. */
  platformTests: number[];
  tenantTests: number[];
}
const nothingSeen = (): Seen => ({
  ms: { list: [], home: [] },
  sent: { list: {}, home: {} },
  timed: { list: 0, home: 0 },
  texts: new Set(),
  platformTests: [],
  tenantTests: [],
});

/**
 * How many open tests a request could see now, by the engine's own reads. The process forgets the
 * two lists again: it keeps a list for 10 seconds, and a page that asks the engine must send its
 * statement, not be answered from the list of this look.
 */
export async function openNow(tenantId: string) {
  const ofPlatform = await openTests({ fresh: true });
  const ofTenant = await openTenantTests(getTenantDb(tenantId), { fresh: true });
  openSeamForTests({})();
  return { platformTests: ofPlatform.length, tenantTests: ofTenant.length };
}

/**
 * KTB 3. The same two loads in blocks without any open test (A) and in blocks with `platformTests`
 * open tests of the platform, `tenantTests` of this tenant and the feature on (B): A B B A, and
 * again. One call after the other, list and home page in turn. Each block has an app of its own,
 * because an app remembers the features of a tenant for 30 seconds; its first calls are not timed.
 *
 * The statements of a call are counted apart, with its requests one after the other and the process
 * quiet in between: requests at once share some reads, and the app writes its usage after an answer,
 * so the same page sends one more or one less by chance.
 */
async function pages(o: {
  seed: number;
  deals: number;
  tasks: number;
  platformTests: number;
  tenantTests: number;
  blocks: number;
  calls: number;
  counted: number;
  settle: number;
  warmUp: number;
}) {
  mustBeClient();
  await stores(); // the kinds and their gates, as in the other measurements
  const p = await loadPages();
  const random = seeded(o.seed);
  const heard = heardStatements();
  const ws = await p.crmWorkspace();
  const { tenantId, host, db } = ws;
  const admin = ws.members.admin;

  // ---- the workspace
  const { store } = await p.accessFor({
    tenantId,
    user: { id: admin.userId },
    features: ['core'],
    db,
    actor: { userId: admin.userId, staffId: null, requestId: 'kpi-experiments' },
  });
  const TASK = p.objectOf('record_type', 'task').id;
  const task = (key: string) => p.objectOf('field', key, TASK).id;
  const stages = ['lead', 'qualified', 'proposal', 'negotiation', 'won', 'lost'];
  const day = (offset: number) =>
    new Date(Date.now() + offset * 24 * HOUR).toISOString().slice(0, 10);
  const records: [string, Record<string, unknown>][] = [
    ...Array.from({ length: o.deals }, (_, i): [string, Record<string, unknown>] => [
      p.DEAL,
      {
        [p.NAME]: `Deal ${i}`,
        [p.STAGE]: random.pick(stages),
        [p.AMOUNT]: { amount: random.between(10_000, 9_000_000), currency: 'EUR' },
        [p.PROBABILITY]: random.between(0, 100),
      },
    ]),
    ...Array.from({ length: o.tasks }, (_, i): [string, Record<string, unknown>] => [
      TASK,
      {
        [task('title')]: `Task ${i}`,
        [task('due')]: day(random.between(-20, 20)),
        [task('done')]: random.chance(40),
        [task('assignee')]: admin.userId,
      },
    ]),
  ];
  for (let i = 0; i < records.length; i += 8) {
    await Promise.all(
      records
        .slice(i, i + 8)
        .map(([type, values]) => store.create(type, { values: values as never })),
    );
  }

  // ---- the two states
  const platformRows = await runningTests(o.platformTests);
  const tenantRows = await runningTests(o.tenantTests, { kind: 'standin.tenant' });
  const ids = platformRows.map((row) => row.id);
  const setState = (open: boolean) =>
    withConn('migrator', 'platform', async (c) => {
      await c.query('delete from platform.experiment_index where tenant_id = $1::uuid', [tenantId]);
      await c.query('delete from platform.experiments where id = any($1::uuid[])', [ids]);
      if (open) {
        await insertPlatformTests(c, platformRows);
        await insertIndexRows(
          c,
          tenantRows.map((row) => ({ tenantId, testId: row.id })),
        );
      }
      // The limits are out of reach in both states: this measurement asks faster than any person,
      // and the home page asks for five things at once, one more than the limit reports.
      await c.query(
        `insert into platform.tenant_overrides (tenant_id, features, limits)
         values ($1::uuid, jsonb_build_object('experiments.core', $2::boolean),
                 '{"rate.user": 1000000000, "rate.tenant": 1000000000, "db.concurrent": 10}'::jsonb)
         on conflict (tenant_id) do update
           set features = excluded.features, limits = excluded.limits`,
        [tenantId, open],
      );
      await withConn('migrator', 'tenant', async (t) => {
        await forTenant(t, tenantId, () =>
          t.query('delete from tenant.experiments where tenant_id = $1::uuid', [tenantId]),
        );
        if (open) await insertTenantTests(t, tenantId, tenantRows);
      });
    });

  // ---- the two loads
  const ask = async (client: ReturnType<typeof clientOf>, procedure: string, input?: unknown) => {
    const { status, data } = await client.call(procedure, input);
    if (status !== 200) throw new Error(`${procedure} answered ${status} ${JSON.stringify(data)}`);
    return data;
  };
  const clientOf = () => p.testApp().as(admin.session, host);
  const list = async (client: ReturnType<typeof clientOf>) => {
    const { rows } = (await ask(client, 'records.list', {
      typeId: p.DEAL,
      filter: {
        v: 1,
        root: {
          op: 'not',
          arg: {
            op: 'in',
            left: { field: p.STAGE },
            right: [{ value: 'won' }, { value: 'lost' }],
          },
        },
      },
      sort: [{ field: p.AMOUNT, dir: 'desc' }],
      limit: 50,
    })) as { rows: unknown[] };
    if (rows.length !== 50) throw new Error(`a list of ${rows.length} deals, not 50`);
  };
  /** The lists and totals the blocks of the home page declare, as the client's page loader asks. */
  const needsOfHome = async () => {
    const { config } = (await ask(clientOf(), 'config.resolved')) as {
      config: {
        pages: { id: string; root: Parameters<typeof p.migrateNode>[1] }[];
      };
    };
    // The template names no home page of its own: its dashboard is the first item of the menu.
    const { id } = p.objectOf('page', 'dashboard');
    const page = config.pages.find((x) => x.id === id);
    if (!page) throw new Error('the workspace has no home page');
    const registry = p.createRegistry();
    p.registerStandardBlocks(registry);
    const scope = { user: { id: admin.userId }, now: new Date().toISOString(), page: {}, vars: {} };
    const needs: { procedure: string; input: unknown }[] = [];
    const walk = (node: typeof page.root) => {
      const def = registry.get(node.type);
      if (!def) throw new Error(`no block ${node.type}`);
      for (const need of def.data?.(p.migrateNode(def, node).settings, scope) ?? []) {
        const { source: _, kind, ...input } = need;
        needs.push({ procedure: `records.${kind === 'list' ? 'list' : 'totals'}`, input });
      }
      for (const child of node.children ?? []) walk(child);
    };
    walk(page.root);
    return needs;
  };
  await setState(false);
  const needs = await needsOfHome();
  const count = (procedure: string) => needs.filter((x) => x.procedure === procedure).length;
  if (count('records.list') < 1 || count('records.totals') < 4) {
    throw new Error(`the home page asks only ${needs.length} lists and totals`);
  }
  const home = async (client: ReturnType<typeof clientOf>) => {
    const { features } = (await ask(client, 'me.get')) as { features: string[] };
    await Promise.all([ask(client, 'config.resolved'), ask(client, 'branding.get')]);
    await Promise.all(needs.map(({ procedure, input }) => ask(client, procedure, input)));
    return features;
  };
  /** Until the process has sent nothing for 10 ms. */
  const quiet = async () => {
    for (let sent = -1; sent !== heard.length; ) {
      sent = heard.length;
      await sleep(10);
    }
  };
  const countStatements = async (seen: Seen, client: ReturnType<typeof clientOf>) => {
    const requests: Record<Load, (() => Promise<unknown>)[]> = {
      list: [() => list(client)],
      home: [
        ...['me.get', 'config.resolved', 'branding.get'].map((name) => () => ask(client, name)),
        ...needs.map(
          ({ procedure, input }) =>
            () =>
              ask(client, procedure, input),
        ),
      ],
    };
    for (const load of LOADS) {
      await quiet();
      heard.length = 0;
      for (const request of requests[load]) {
        await request();
        await quiet();
      }
      const sent = seen.sent[load];
      sent[heard.length] = (sent[heard.length] ?? 0) + 1;
      for (const text of heard) seen.texts.add(text);
    }
  };

  // ---- the blocks
  /** What a request could see now; its reads also prove that the engine is heard. */
  const look = async (seen: Seen, client: ReturnType<typeof clientOf>, open: boolean) => {
    heard.length = 0;
    const now = await openNow(tenantId);
    for (const name of ['platform_api.experiments_open', 'tenant.experiments']) {
      if (!heard.some((text) => text.includes(name))) throw new Error(`nobody heard ${name}`);
    }
    seen.platformTests.push(now.platformTests);
    seen.tenantTests.push(now.tenantTests);
    if ((await home(client)).includes('experiments.core') !== open) {
      throw new Error(`the feature is not ${open ? 'on' : 'off'} for a request`);
    }
  };
  const call = async (
    seen: Seen,
    load: Load,
    client: ReturnType<typeof clientOf>,
    keep: boolean,
  ) => {
    heard.length = 0;
    const { ms } = await timed<unknown>(() => (load === 'list' ? list(client) : home(client)));
    for (const text of heard) seen.texts.add(text);
    if (!keep) return;
    seen.ms[load].push(ms);
    seen.timed[load] += heard.length;
  };
  const none = nothingSeen();
  const open = nothingSeen();
  const warm = nothingSeen();
  const first = clientOf();
  for (let i = 0; i < o.warmUp; i += 1)
    for (const load of LOADS) await call(warm, load, first, false);

  for (let block = 0; block < o.blocks; block += 1) {
    const isOpen = block % 4 === 1 || block % 4 === 2;
    const seen = isOpen ? open : none;
    await setState(isOpen);
    const client = clientOf();
    for (let i = -o.settle; i < o.calls; i += 1) {
      if (i === 0) await look(seen, client, isOpen);
      for (const load of LOADS) await call(seen, load, client, i >= 0);
    }
    for (let i = 0; i < o.counted; i += 1) await countStatements(seen, client);
    await look(seen, client, isOpen);
    if ((block + 1) % 10 === 0) say(`KTB3: ${block + 1} of ${o.blocks} blocks`);
  }

  // ---- what was measured: the last block had no test, so the open ones are set once more to count
  await setState(true);
  const { deals, ...size } = await withConn('admin', 'platform', async (c) => {
    const [row] = await c.query<{ n: number }>(
      `select count(*)::int as n from platform.experiments
        where state in ('running', 'waits', 'watching')`,
    );
    return withConn('admin', 'tenant', async (t) => {
      let found: Record<string, unknown> = {};
      await forTenant(t, tenantId, async () => {
        [found = {}] = await t.query(
          `select (select count(*)::int from ${p.testRecordTable()}
                    where tenant_id = $1::uuid and type_id = $2::uuid and deleted_at is null) as deals,
                  (select count(*)::int from tenant.experiments
                    where tenant_id = $1::uuid and state in ('running', 'waits', 'watching')) as tests`,
          [tenantId, p.DEAL],
        );
      });
      return {
        deals: Number(found.deals),
        platformTests: row?.n,
        tenantTests: Number(found.tests),
      };
    });
  });
  const plain = (seen: Seen) => ({ ...seen, texts: [...seen.texts] });
  return {
    size: { deals, ...size, blocks: o.blocks },
    homeCalls: 3 + needs.length,
    none: plain(none),
    open: plain(open),
  };
}

// ---------------------------------------------------------------------------------------------
// KTB 4.

/**
 * `tenants` tenants with `perTenant` running tests each and their index rows, and `platformTests`
 * running tests of the platform. The units are written by the harness.
 */
async function plant(o: { tenants: number; perTenant: number; platformTests: number }) {
  const tests = await runningTests(o.platformTests);
  const tenants = Array.from({ length: o.tenants }, () => newId());
  await withConn('migrator', 'platform', async (c) => {
    await c.query(`insert into platform.plans (key, name) values ('ktb', 'Measurement')`);
    await c.query(
      `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       select t.id, 'Tenant ' || t.n, 'ktb-' || t.n, 'active', d.region, d.id, 'ktb'
         from unnest($1::uuid[]) with ordinality t(id, n)
         join platform.databases d on d.id = 'main'`,
      [tenants],
    );
    await insertPlatformTests(c, tests);
    await withConn('migrator', 'tenant', async (t) => {
      for (const tenantId of tenants) {
        const rows = await runningTests(o.perTenant, { kind: 'standin.tenant' });
        await insertTenantTests(t, tenantId, rows);
        await insertIndexRows(
          c,
          rows.map((row) => ({ tenantId, testId: row.id })),
        );
      }
    });
  });
  return { tests: tests.map((test) => test.id), tenants };
}

/** One question: a unit of a test, with what the answer must say. */
interface Question {
  testId: string;
  unit: string;
  before?: string;
  userId?: string;
  /** Whether the unit has a row already. */
  known: boolean;
  /** The version stored for the unit, or for the visitor who is taken over; it must stay. */
  version?: string;
}
interface KnownUnit {
  testId: string;
  unit: string;
  version: string;
}

/**
 * Lists of `counts` questions, each half about new units and half about units with a row, in a random
 * order; `takeovers` of the new ones are persons whose visitor has a row. No unit is asked twice.
 */
export function questionLists(
  random: Random,
  o: { tests: readonly string[]; known: readonly KnownUnit[]; takeovers: number },
  counts: readonly number[],
): Question[][] {
  const known = random.shuffle(o.known);
  const isVisitor = ({ unit }: KnownUnit) => unit.startsWith('visitor:');
  const visitors = known.filter(isVisitor).slice(0, counts.length * o.takeovers);
  const taken = new Set(visitors);
  const others = known.filter((entry) => !taken.has(entry));
  return counts.map((count) => {
    const old = others.splice(0, Math.floor(count / 2));
    const people = visitors.splice(0, o.takeovers);
    if (old.length < Math.floor(count / 2) || people.length < o.takeovers) {
      throw new Error(`too few known units: ${o.known.length}`);
    }
    return random.shuffle<Question>([
      ...old.map((entry) => ({ ...entry, known: true })),
      ...people.map(({ testId, unit: before, version }) => {
        const userId = newId();
        return { testId, unit: `user:${userId}`, before, userId, version, known: false };
      }),
      ...Array.from({ length: count - old.length - people.length }, () => ({
        testId: random.pick(o.tests),
        unit: `visitor:${newId()}`,
        known: false,
      })),
    ]);
  });
}

/** Runs `work` on every item, `atOnce` at a time, and answers the milliseconds of each. */
async function timeAll<T>(items: readonly T[], atOnce: number, work: (item: T) => Promise<void>) {
  const ms: number[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next] as T;
      next += 1;
      ms.push((await timed(() => work(item))).ms);
    }
  };
  await Promise.all(Array.from({ length: atOnce }, worker));
  return ms;
}

/**
 * Asks as a caller of the engine does: the open tests, then the version of one unit, which is noted.
 * `fresh` reads the open tests anew for each call. Every answer is checked: a call that did
 * something else than asked would be another measurement.
 */
async function ask(o: {
  seed: number;
  tests: string[];
  known: KnownUnit[];
  cachedCalls: number;
  freshCalls: number;
  takeovers: number;
  tenants: string[];
  tenantCalls: number;
  atOnce: number;
}) {
  mustBeClient();
  const random = seeded(o.seed);
  // The first ones open the connections and are not timed.
  const [warmUp = [], cachedAsks = [], freshAsks = []] = questionLists(random, o, [
    2 * o.takeovers,
    o.cachedCalls,
    o.freshCalls,
  ]);
  const tenants = random.shuffle(o.tenants).slice(0, o.tenantCalls);
  const draw = (fresh: boolean, lists: number[]) => async (q: Question) => {
    const { ms, value: tests } = await timed(() => openTests({ fresh }));
    lists.push(ms);
    const test = tests.find((t) => t.id === q.testId);
    if (!test) throw new Error(`the test ${q.testId} is not open`);
    const { unit, before, userId } = q;
    const row = await drawUnit({
      test,
      unit,
      ...(before && userId ? { before, userId } : {}),
      now: new Date(),
    });
    if (!row || row.added === q.known || (q.version && row.version !== q.version)) {
      throw new Error(`another answer than asked for: ${JSON.stringify({ q, row })}`);
    }
  };
  const lists = { cached: [] as number[], fresh: [] as number[] };
  await timeAll(warmUp, o.atOnce, draw(false, []));
  const cached = await timeAll(cachedAsks, o.atOnce, draw(false, lists.cached));
  const fresh = await timeAll(freshAsks, o.atOnce, draw(true, lists.fresh));
  const tenant = await timeAll(tenants, o.atOnce, async (tenantId) => {
    const tests = await openTenantTests(getTenantDb(tenantId));
    if (tests.length === 0) throw new Error(`the tenant ${tenantId} has no open test`);
    for (const test of tests) drawArm(test, `case:${newId()}`);
  });
  return { cached, fresh, tenant, lists };
}

// ---------------------------------------------------------------------------------------------

/** Written at once: a line said before a kill is never lost in a buffer of this process. */
function say(line: string): void {
  // One write may take only a part of a long line, or nothing while the harness reads.
  for (let left = Buffer.from(`${line}\n`); left.length > 0; ) {
    try {
      left = left.subarray(writeSync(1, left));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EAGAIN') throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1);
    }
  }
}

type Input = { no: number; op: string } & Record<string, unknown>;
const OPS: Record<string, (input: never, no: number) => unknown> = {
  stable,
  even,
  begin,
  grow: (o: { tenantId: string | null; testId: string; shares: Shares }) =>
    growTest(o.tenantId, o.testId, o.shares),
  end: (o: { tenantId: string | null; testId: string }) => stopTest(o.tenantId, o.testId),
  note: (o: Parameters<typeof note>[1], no) => note(no, o),
  pages,
  plant,
  ask,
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
