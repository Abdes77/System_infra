// TAB3S12: the child processes of KTB8 and KTB9 (tools/kpi/experiments.mjs --only KTB8,KTB9), started as those of
// KTB7 are; a planted fault changes the sources in them as they are loaded (experiments/guard-faults.mjs).
//
// It prints `READY`, then answers the calls of the harness, one JSON line each on its input:
//
//   setup, kinds, begin   the table of what is in use; the kinds, which every process defines; their lists and modes.
//   open                  a test through the product's own functions, `running` or with its winner in use.
//   run, stop             asks for versions until it is stopped, then answers every ask with its two moments.
//   touch                 one act that a limit refuses.
//   disturb               ticks, runs of the tenants' job and totals beside the asks, until it is stopped.
//   tick, job             one tick of the platform's part, one run of a tenant's job, at the clock of the harness.
//   put, plant, verdicts  figures: totals, units that fall due, a verdict that is given.
//   apply, undo, change   what is in use, without a test. `end`: stops tests. `switch`: turns testing off or on.
//
// The caches and the guard run by the real clock. Moments are those of `performance.timeOrigin + performance.now()`,
// one clock for all processes of a machine, in milliseconds after `epoch`, which the harness names.
import { setTimeout as sleep } from 'node:timers/promises';
import { newId } from '../../packages/db/src/id.ts';
import { authDb, getTenantDb } from '../../packages/db/src/index.ts';
import { QUEUE_SETTINGS } from '../../packages/db/src/queue.ts';
import { createTestTenant, grantTenantFeature } from '../../packages/db/src/testing.ts';
import type { Verdict } from '../../packages/experiment-rules/src/index.ts';
import { drawArm, type Json, type Stage } from '../../packages/experiments/src/index.ts';
import { type PageAnswer, pageArm } from '../../packages/experiments/src/page.ts';
import { verdictOfReport } from '../../packages/server/src/experiments/apply-fns.ts';
import {
  applyTenantVersion,
  armFor,
  createTenantTest,
  defineTestKind,
  type Family,
  openTenantTests,
  openTests,
  type PutTotals,
  putTenantTotals,
  readTenantTest,
  registerTenantApply,
  startTenantTest,
  stopTenantTest,
  tenantArmFor,
  tenantArmsFor,
  undoTenantApply,
} from '../../packages/server/src/experiments/index.ts';
import { tenantReportToDecide } from '../../packages/server/src/experiments/tenant-report.ts';
import { tenantTick } from '../../packages/server/src/experiments/tenant-tick.ts';
import { setTenantVerdictsForTests } from '../../packages/server/src/experiments/tenant-verdict.ts';
import { jobContext } from '../../packages/server/test/experiments/job-context.ts';
import { plantPlanned } from '../../packages/server/test/experiments/planted-tests.ts';
import {
  applyVersion,
  createPlatformTest,
  experimentsPart,
  forecastAhead,
  putPlatformTotals,
  readPlatformTest,
  registerPlatformApply,
  saveLimits,
  setMode,
  startPlatformTest,
  stopPlatformTest,
  undoApply,
} from '../../packages/server-admin/src/experiments/index.ts';
import { reportToDecide } from '../../packages/server-admin/src/experiments/report.ts';
import { setVerdictsForTests } from '../../packages/server-admin/src/experiments/verdict.ts';
import { swapFns } from '../../packages/server-admin/test/experiments/apply-kinds.ts';
import type { PlannedUnit } from '../../packages/server-admin/test/experiments/figure-stories/home.ts';
import { plantUnits } from '../../packages/server-admin/test/experiments/figures-platform-home.ts';
import { refuseOtherDatabases } from './experiments/child-tools.mjs';
import { contentOf, listOf, rowsOf } from './experiments/guard-histories.mjs';
import {
  ACTOR,
  actsAs,
  asStaff,
  byOf,
  type Head,
  inputOf,
  kindOf,
  type Ops,
  own,
  putThing,
  REASON,
  refusalOf,
  runner,
  serve,
  setSwitch,
  setup,
} from './experiments/stand-in.ts';

const STAFF = newId();

/** A kind of the harness, and one of the things it knows. */
interface KindPlan {
  key: string;
  home: 'platform' | 'tenant';
  figures: 'stored' | 'measured';
  family: Family;
}
/** The test, or the thing, a call is about. */
interface About {
  kind: string;
  subject: string;
  /** Null: of the platform. */
  tenantId: string | null;
}

const headOf = ({ home, figures }: KindPlan): Head => ({
  ...{ home, figures, watchedBy: 'engine', isAutomation: false, confirms: false },
  ...{ list: 'full', mode: 'ai_applies', family: 'ai_applies', measure: 'share' },
});
const heads = new Map<string, Head>();

function kinds({ all }: { all: KindPlan[] }): void {
  for (const plan of all) {
    const { key, home, family } = plan;
    const head = headOf(plan);
    heads.set(key, head);
    defineTestKind(kindOf({ head, kind: key, family, subjects: [] }));
    if (home === 'platform') registerPlatformApply(key, swapFns(key, []));
    else registerTenantApply(key, swapFns(key, []));
  }
}

/** Tenants with the feature, and for each kind a whole list and the mode in which the AI applies. */
async function begin({ all, tenants }: { all: KindPlan[]; tenants: number }) {
  const by = byOf({ staffId: STAFF });
  for (const plan of all) {
    const values = listOf(headOf(plan), { test_share_most: 5000 });
    await asStaff(async (tx) => {
      const input = { kind: plan.key, values, expectedRev: 0, reason: REASON };
      const { rev } = await saveLimits(tx, input, by);
      await setMode(tx, { target: plan.key, mode: 'ai_applies', expectedRev: rev }, by);
    });
  }
  const tenantIds: string[] = [];
  for (let i = 0; i < tenants; i += 1) {
    const { tenantId } = await createTestTenant();
    await grantTenantFeature(tenantId, 'experiments.core');
    tenantIds.push(tenantId);
  }
  return { tenantIds };
}

// ---- One test, in either home

/** The row of what is in use, byte for byte as the database holds it. */
async function bytesOf({ kind, subject }: Pick<About, 'kind' | 'subject'>): Promise<string> {
  const [row] = await own<{ bytes: string }[]>`
    select encode(convert_to(t::text, 'UTF8'), 'hex') as bytes
      from things_of_tests.in_use t where kind = ${kind} and subject = ${subject}`;
  return row?.bytes ?? '';
}

type Totals = { testId: string; tenantId: string | null } & Pick<PutTotals, 'seq' | 'rows'>;
/** Hands the totals of one source in. */
function put({ testId, tenantId, seq, rows }: Totals): Promise<void> {
  const input = { testId, source: 'other', seq, rows };
  return tenantId === null
    ? asStaff((tx) => putPlatformTotals(tx, input))
    : putTenantTotals(getTenantDb(tenantId), ACTOR, input);
}

const storedTest = (tenantId: string | null, testId: string) =>
  tenantId === null
    ? readPlatformTest(authDb('admin'), testId)
    : readTenantTest(getTenantDb(tenantId), testId);

interface Open extends About {
  refs: string[];
  shares: Stage['shares'];
  /** ISO. With `appliedAt` the winner came into use then, for figures that were stored. */
  startedAt: string;
  appliedAt: string | null;
}

/**
 * Opens a test as staff do. Its winner comes into use as in the watch: the AI applies it, by the verdict of stored
 * totals. Answers what the harness has to know of it, with units that are drawn into version `b`.
 */
async function open({ kind, subject, tenantId, refs, shares, startedAt, appliedAt }: Open) {
  await putThing(runner(own), kind, subject, refs[0] as string);
  const input = inputOf({ head: heads.get(kind) as Head, kind, subject }, refs, shares);
  const staff = { staffId: STAFF };
  const started = new Date(startedAt);
  let testId: string;
  if (tenantId === null) {
    ({ testId } = await asStaff((tx) => createPlatformTest(tx, input, byOf(staff))));
    const { rev } = (await storedTest(null, testId)) as { rev: number };
    const confirm = { codes: [], rev };
    const forecast = await forecastAhead(testId, confirm, started);
    await asStaff((tx) => startPlatformTest(tx, testId, byOf(staff), confirm, started, forecast));
  } else {
    const db = getTenantDb(tenantId);
    const { actor, opts } = actsAs(staff);
    ({ testId } = await createTenantTest(db, actor, input, opts));
    const { rev } = (await storedTest(tenantId, testId)) as { rev: number };
    await startTenantTest(db, actor, testId, { ...opts, rev, now: started });
  }

  const before = await bytesOf({ kind, subject });
  let applyId: string | null = null;
  if (appliedAt !== null) {
    const rows = rowsOf('x ahead', { measure: 'share', stages: [{ no: 1, shares }], about: 'b' });
    await put({ testId, tenantId, seq: 1, rows });
    const now = new Date(appliedAt);
    const use = { kind, subject, testId, version: 'b' as const, reason: REASON };
    ({ applyId } =
      tenantId === null
        ? await asStaff((tx) => applyVersion(tx, use, { origin: 'ai' }, now))
        : await applyTenantVersion(getTenantDb(tenantId), ACTOR, { ...use, by: 'ai' }, now));
  }
  const test = await storedTest(tenantId, testId);
  if (!test) throw new Error(`the test ${testId} is not there`);
  const { stages } = test;
  const units: string[] = [];
  for (let i = 0; units.length < 4; i += 1) {
    const unit = `visitor:k${i}`;
    if (drawArm({ id: testId, stages }, unit).version === 'b') units.push(unit);
  }
  return {
    ...{ testId, applyId, before, units },
    stages: stages.map(({ no, shares: given }) => ({ no, shares: given })),
  };
}

/** Whoever stops a watched test takes its winner back. */
async function end({ tests }: { tests: { testId: string; tenantId: string | null }[] }) {
  const why = { outcome: 'stopped', code: 'by_staff' } as const;
  const { actor, opts } = actsAs({ staffId: STAFF });
  for (const { testId, tenantId } of tests) {
    const test = await storedTest(tenantId, testId);
    if (test?.state === 'ended') continue;
    if (tenantId === null) {
      await asStaff((tx) => stopPlatformTest(tx, testId, why, byOf({ staffId: STAFF })));
    } else await stopTenantTest(getTenantDb(tenantId), actor, testId, why, opts);
  }
}

// ---- What is in use, without a test

async function apply({ kind, subject, tenantId, was, ref }: About & { was: string; ref: string }) {
  await putThing(runner(own), kind, subject, was);
  const before = await bytesOf({ kind, subject });
  const version = { key: 'a' as const, ref, content: contentOf(ref) as Json };
  const thing = { ...version, droppedAt: null, dropCode: null };
  const use = { kind, subject, testId: null, version: thing, reason: REASON };
  const { actor } = actsAs({ staffId: STAFF });
  const { applyId } =
    tenantId === null
      ? await asStaff((tx) => applyVersion(tx, use, byOf({ staffId: STAFF })))
      : await applyTenantVersion(getTenantDb(tenantId), actor, use);
  return { applyId, before, after: await bytesOf({ kind, subject }) };
}

async function undo({ applyId, tenantId }: { applyId: string; tenantId: string | null }) {
  const { actor, opts } = actsAs({ staffId: STAFF });
  return tenantId === null
    ? asStaff((tx) => undoApply(tx, applyId, REASON, byOf({ staffId: STAFF })))
    : undoTenantApply(getTenantDb(tenantId), actor, applyId, REASON, opts);
}

/** Somebody changes the thing outside a test. */
async function change({ kind, subject, ref }: About & { ref: string }) {
  await putThing(runner(own), kind, subject, ref);
  return bytesOf({ kind, subject });
}

// ---- The asks

/** A test that is asked for; `no` is its number in the log. */
interface Asked extends About {
  no: number;
  units: string[];
  /** The newest stage: a tenant's unit is a known one. */
  stage: number;
}
interface Loop {
  way: 'fresh' | 'kept' | 'page';
  tests: Asked[];
  perSecond: number;
  atOnce: number;
  /** It begins so long after the call, so that the caches of the processes are not of one age. */
  delay: number;
  /** Of pages: how many each test has, and how long the slow half goes on before it asks again. */
  pages?: number;
  slowMs?: number;
}

let epoch = 0;
const moment = () => performance.timeOrigin + performance.now() - epoch;
/** A tenth of a millisecond is finer than anything that is judged. */
const short = (ms: number) => Math.round(ms * 10) / 10;

interface Log {
  way: Loop['way'];
  test: number[];
  asked: number[];
  /** -1: the answer never came. */
  came: number[];
  gave: number[];
}
let logs: Log[] = [];
/** When this process read a list of open tests: `platform` or the tenant's id, and the moment. */
let lists: { key: string; readAt: number }[] = [];
/** The calls of pages for a new answer. */
let calls: { asked: number; came: number }[] = [];
let isStopped = true;
let work: Promise<unknown>[] = [];

const askFor = (way: Loop['way'], test: Asked, unit: string, facts: Json) => {
  const { kind, subject, tenantId, stage } = test;
  const about = { kind, subject, unit, act: 'use', facts };
  return tenantId === null
    ? armFor({ ...about, fresh: way === 'fresh' })
    : tenantArmFor(getTenantDb(tenantId), { ...about, tenantId, stage });
};

/** Notes when the list that answered was read: it is the one kept now, for the asks go on without a break. */
async function noteList({ tenantId }: Asked): Promise<void> {
  const list = await (tenantId === null ? openTests() : openTenantTests(getTenantDb(tenantId)));
  const key = tenantId ?? 'platform';
  const readAt = Date.parse(list.readAt) - epoch;
  if (lists.findLast((one) => one.key === key)?.readAt !== readAt) lists.push({ key, readAt });
}

/** Starts what is due, `perSecond` of them and at most `atOnce` at a time, until this process is stopped. */
async function paced(
  { perSecond, atOnce, delay }: Loop,
  one: (i: number) => Promise<void> | undefined,
): Promise<void> {
  await sleep(delay);
  let from = moment();
  let count = 0;
  let open = 0;
  while (!isStopped) {
    const due = ((moment() - from) / 1000) * perSecond;
    while (count < due && open < atOnce && !isStopped) {
      open += 1;
      void one(count)?.finally(() => {
        open -= 1;
      });
      count += 1;
    }
    // What could not be asked in time is not made up for in one go.
    if (due - count > perSecond / 10) from = moment() - (count / perSecond) * 1000;
    await sleep(4);
  }
}

function serverLoop(loop: Loop): Promise<void> {
  const { way, tests } = loop;
  const log: Log = { way, test: [], asked: [], came: [], gave: [] };
  logs.push(log);
  return paced(loop, async (i) => {
    const test = tests[i % tests.length] as Asked;
    const round = Math.floor(i / tests.length);
    const unit = test.units[round % test.units.length] as string;
    const at = log.test.push(test.no) - 1;
    log.asked.push(short(moment()));
    log.came.push(-1);
    log.gave.push(0);
    const { version } = await askFor(way, test, unit, null);
    log.came[at] = short(moment());
    log.gave[at] = version === 'b' ? 1 : 0;
    if (way === 'kept') await noteList(test).catch(() => {});
  });
}

/**
 * Pages that keep an answer of the server and draw by themselves. One half asks again as soon as its answer is over; the
 * other half does it by a time of its own, as a copy near the visitor that does not reach the server.
 */
function pageLoop(loop: Loop): Promise<void> {
  const { tests, pages: each = 4, slowMs = 25_000 } = loop;
  const log: Log = { way: 'page', test: [], asked: [], came: [], gave: [] };
  logs.push(log);
  const pages = Array.from({ length: each }, (_, i) => i).flatMap((i) =>
    tests.map((test, j) => {
      const isSlow = i % 2 === 1;
      // The slow ones begin in turn, so that their answers are of every age.
      const askAt = isSlow ? -slowMs * ((i * tests.length + j) / (each * tests.length)) : 0;
      return { test, i, isSlow, askAt, answer: null as PageAnswer | null, isAsking: false };
    }),
  );
  /** The pages wait for each other: many connections at once would take them from the other processes. */
  let before = Promise.resolve();
  const renew = async (page: (typeof pages)[number]): Promise<void> => {
    const { kind, subject, tenantId } = page.test;
    const asked = moment();
    const call = { asked, came: -1 };
    calls.push(call);
    const about = { tenantId: tenantId as string, kind, subject };
    page.answer = await tenantArmsFor(getTenantDb(tenantId as string), about);
    call.came = moment();
    // The first time a slow one asks earlier than its turn, and keeps to it from then on.
    page.askAt = Math.min(page.askAt, 0) + asked + slowMs;
    page.isAsking = false;
  };
  return paced(loop, (i) => {
    const page = pages[i % pages.length] as (typeof pages)[number];
    const { answer, test } = page;
    const now = new Date();
    const isOver = page.isSlow
      ? moment() >= page.askAt
      : now.getTime() > Date.parse(answer?.validUntil ?? '');
    if (!page.isAsking && (answer === null || isOver)) {
      page.isAsking = true;
      before = before.then(() => (isStopped ? undefined : renew(page)));
      work.push(before);
    }
    if (answer !== null) {
      const unit = test.units[page.i % test.units.length] as string;
      const known = page.i % 4 < 2 ? { unit, stage: test.stage } : { unit };
      const { version } = pageArm(answer, known, now);
      const at = short(moment());
      log.test.push(test.no);
      log.asked.push(at);
      log.came.push(at);
      log.gave.push(version === 'b' ? 1 : 0);
    }
    return Promise.resolve();
  });
}

function run({ loops, ...at }: { loops: Loop[]; epoch: number }): void {
  epoch = at.epoch;
  isStopped = false;
  logs = [];
  lists = [];
  calls = [];
  work = loops.map((loop) => (loop.way === 'page' ? pageLoop(loop) : serverLoop(loop)));
}

/** Longer than the product takes for any answer: what has not come by then never comes. */
const LAST_ANSWERS_MS = 5_000;
async function stop() {
  isStopped = true;
  await Promise.race([Promise.all(work), sleep(LAST_ANSWERS_MS)]);
  const isOpen = () =>
    logs.some(({ came }) => came.includes(-1)) || calls.some(({ came }) => came < 0);
  for (let i = 0; i < LAST_ANSWERS_MS / 50 && isOpen(); i += 1) await sleep(50);
  return { logs, lists, calls };
}

/** An act with a price below the floor of the staff's list, by a unit of the version. */
async function touch({ way, test }: { way: Loop['way']; test: Asked }) {
  const began = moment();
  const facts = { price: { b: 100 } };
  const { version, why } = await askFor(way, test, test.units[0] as string, facts);
  return { began, answered: moment(), gave: version === 'b', why };
}

// ---- Ticks and figures

/** The time of the cron route: the shortest a tick of the product has. */
const TICK_MS = 12_000;
const CURSORS = 'ktb8';

const part = experimentsPart();
/** The same part whose connection is gone when it begins. */
const failing = experimentsPart({
  db: {
    query: () => Promise.reject(new Error('this tick has no database')),
  },
});

async function tick({ now, fails = false }: { now: number; fails?: boolean }) {
  const begun = performance.now();
  const ctx = {
    now: new Date(now),
    left: () => TICK_MS - (performance.now() - begun),
    cursorPrefix: CURSORS,
  };
  const done = await (fails ? failing : part).run(ctx).then(
    ({ detail }) => ({ failed: false, detail: detail ?? {} }),
    (error: unknown) => ({ failed: true, detail: { error: String(error) } }),
  );
  return { ...done, ms: performance.now() - begun };
}

/** The longest the queue waits before it tries a failed run again; `failed`: how often it failed. */
const retryAfter = (failed: number): number => {
  const { retryDelaySeconds, retryDelayMaxSeconds } = QUEUE_SETTINGS.automation;
  return Math.min(retryDelayMaxSeconds, retryDelaySeconds * 2 ** failed) * 1_000;
};

/**
 * One run of the hourly job of a tenant, with totals that come in while it works; as the queue does it, a run that asks
 * for another gets it and one that failed is tried again. The time between two is counted and not waited for. `ended`:
 * by test of `testIds`, when a run ended after which it was over. Without a test that is left nothing is tried again.
 */
async function job({
  tenantId,
  now,
  puts = [],
  testIds = [],
}: {
  tenantId: string;
  now: number;
  puts?: (Totals & { after: number })[];
  testIds?: string[];
}) {
  const began = performance.now();
  let waited = 0;
  const spent = () => performance.now() - began + waited;
  const committed = puts.map(async ({ after, ...totals }) => {
    await sleep(after);
    await put(totals);
    return spent();
  });
  const ended: Record<string, number> = {};
  let error: string | null = null;
  let failed = 0;
  for (let i = 0; i < 5; i += 1) {
    error = null;
    const result = await tenantTick(jobContext(tenantId).ctx, { now: new Date(now) }).catch(
      (cause: unknown) => {
        error = refusalOf(cause).message;
        failed += 1;
      },
    );
    for (const id of testIds) {
      if (ended[id] !== undefined) continue;
      if ((await storedTest(tenantId, id))?.state === 'ended') ended[id] = spent();
    }
    const isAgain = Boolean(result && 'again' in result && result.again);
    if (error === null ? !isAgain : testIds.every((id) => ended[id] !== undefined)) break;
    waited += error === null ? 1_000 : retryAfter(failed);
  }
  return { error, ended, puts: await Promise.all(committed) };
}

/** Totals that decide nothing, ticks and runs of the job by the real clock, beside the asks. */
async function disturb({
  tests,
  tenantIds,
  tickMs,
  putMs,
}: {
  tests: (Omit<Totals, 'seq'> & { goesOn: boolean })[];
  tenantIds: string[];
  tickMs: number;
  putMs: number;
}) {
  isStopped = false;
  const did = { ticks: 0, slowest: 0, puts: 0, jobs: 0, units: 0, errors: [] as string[] };
  const until = async (ms: number, one: (i: number) => Promise<void>) => {
    for (let i = 0; !isStopped; i += 1) {
      await one(i);
      await sleep(ms);
    }
  };
  await Promise.all([
    until(tickMs, async () => {
      const { ms, detail } = await tick({ now: Date.now() });
      did.ticks += 1;
      did.slowest = Math.max(did.slowest, ms);
      did.units += Number((detail as Record<string, unknown>)['due-units'] ?? 0);
      if (detail.error) did.errors.push(String(detail.error));
    }),
    until(2 * tickMs, async (i) => {
      const { error } = await job({
        ...{ tenantId: tenantIds[i % tenantIds.length] as string, now: Date.now() },
      });
      did.jobs += 1;
      if (error) did.errors.push(error);
    }),
    until(putMs, async (i) => {
      const { goesOn: _, ...test } = tests[i % tests.length] as (typeof tests)[number];
      try {
        await put({ ...test, seq: 2 + i });
        did.puts += 1;
      } catch (error) {
        // Its watch ended when the winner went back.
        if (refusalOf(error).code !== 'wrong_state') did.errors.push(refusalOf(error).message);
      }
    }),
  ]);
  return did;
}

const plant = ({ testId, tenantId, units }: Totals & { units: PlannedUnit[] }) =>
  tenantId === null
    ? plantUnits(testId, units)
    : plantPlanned({ tenantId, target: 'tenant' }, testId, units);

const WORSE: Verdict = {
  ...{ state: 'no_better', winner: null, drop: [{ key: 'b', goal: 0 }] },
  ...{ leads: {}, leadsDiffer: false },
};
let undoVerdicts = () => {};
/**
 * From now on the figure of the tests `silent` is never answered, and that of `worse` is given. Every other test is
 * decided by the product's report of its stored figures. Without either the seam is empty again.
 */
function verdicts({ silent = [], worse = [] }: { silent?: string[]; worse?: string[] }): void {
  undoVerdicts();
  undoVerdicts = () => {};
  if (silent.length + worse.length === 0) return;
  const given = (testId: string): Promise<Verdict> | null => {
    if (silent.includes(testId)) return new Promise(() => {});
    return worse.includes(testId) ? Promise.resolve(WORSE) : null;
  };
  const undos = [
    setVerdictsForTests(
      async (conn, id, now) => given(id) ?? verdictOfReport(await reportToDecide(conn, id, now)),
    ),
    setTenantVerdictsForTests(
      async (db, id, now) => given(id) ?? verdictOfReport(await tenantReportToDecide(db, id, now)),
    ),
  ];
  undoVerdicts = () => {
    for (const back of undos) back();
  };
}

const OPS: Ops = {
  ...{ setup, kinds, begin, open, end, apply, undo, change, bytesOf, run, stop, touch },
  ...{ disturb, tick, job, put, plant, verdicts },
  switch: ({
    scopes,
    off,
  }: {
    scopes: { scope: string; tenantId: string | null }[];
    off: boolean;
  }) => Promise.all(scopes.map((one) => setSwitch({ ...one, off }, STAFF))),
};

refuseOtherDatabases(process.env);
// The product reports nothing without an address to report to.
serve(OPS, () => {});
