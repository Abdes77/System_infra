// TAB3S11: the child processes of KTB7 (tools/kpi/experiments.mjs --only KTB7), started as those of
// experiments-child.ts are: `node --import tsx`, NODE_ENV=test, every database URL pointed at the measurement's own
// database. A planted fault changes the source of the product in them as it is loaded (experiments/guard-faults.mjs).
//
// It prints `READY`, then answers the calls of the harness, one JSON line each on its input:
//
//   setup   makes the table of what is in use, which the harness's own kinds change as a kind would.
//   begin   makes what one history stands on: the tenant, what is in use, the list of limits and the modes.
//   know    from now on this process works for this history: it defines its kind and forgets the one before.
//   act     what one side does in a step, one thing or several at once. Prints `CALL <no>` just before it asks the
//           product, `TOLD <no> <i> <json>` for each thing as its answer came, and `PUT` whenever the kind has
//           written what is in use, before the transaction of that write ends.
//   rest    the history is over: gives connections back.
//
// Every call ends with `DONE <no> <json>` or `FAIL <no> <why>`. The clock of a history is an argument: the caches of
// the product see it too, only the time limits of an ask run by the clock of the machine, and what the database
// stamps itself (a unit of the platform, the day of a touch). A history begins now and goes on into the future, so
// those stamps never lie after its own clock.
import { createInterface } from 'node:readline';
import postgres from 'postgres';
import { newId } from '../../packages/db/src/id.ts';
import {
  type Actor,
  authDb,
  commitChange,
  getTenantDb,
  type SqlRunner,
} from '../../packages/db/src/index.ts';
import { JSON_TYPES } from '../../packages/db/src/json-types.ts';
import { endTenantPools } from '../../packages/db/src/tenant-db.ts';
import { createTestTenant, grantTenantFeature } from '../../packages/db/src/testing.ts';
import type { Verdict } from '../../packages/experiment-rules/src/index.ts';
import type { Json, Stage, TestInput, VersionKey } from '../../packages/experiments/src/index.ts';
import {
  type ApplyFns,
  applyTenantVersion,
  armFor,
  type By,
  createTenantTest,
  declineTenantTest,
  defineTestKind,
  ExperimentError,
  type Family,
  lockSubject,
  noteTenantUnits,
  type PutTotals,
  putTenantTotals,
  registerTenantApply,
  replaceTenantDraft,
  setTenantShares,
  startTenantTest,
  stopTenantTest,
  type TestKind,
  tenantArmFor,
  tickTenantTest,
  undoTenantApply,
} from '../../packages/server/src/experiments/index.ts';
import { removeTestKindForTests } from '../../packages/server/src/experiments/kinds.ts';
import { policySeamForTests } from '../../packages/server/src/experiments/policy.ts';
import { tenantApplies } from '../../packages/server/src/experiments/tenant-applies.ts';
import { tenantTick } from '../../packages/server/src/experiments/tenant-tick.ts';
import { setTenantVerdictsForTests } from '../../packages/server/src/experiments/tenant-verdict.ts';
import { jobContext } from '../../packages/server/test/experiments/job-context.ts';
import { plantPlanned } from '../../packages/server/test/experiments/planted-tests.ts';
import { platformApplies } from '../../packages/server-admin/src/experiments/applies.ts';
import {
  applyVersion,
  createPlatformTest,
  declineWinner,
  forecastAhead,
  keepVerdict,
  measurePlatformSlice,
  PLATFORM_TICK_STEPS,
  putPlatformTotals,
  registerPlatformApply,
  replacePlatformDraft,
  saveLimits,
  setMode,
  setPlatformShares,
  startPlatformTest,
  stopPlatformTest,
  undoApply,
} from '../../packages/server-admin/src/experiments/index.ts';
import { setVerdictsForTests } from '../../packages/server-admin/src/experiments/verdict.ts';
import { swapFns, thingsTable } from '../../packages/server-admin/test/experiments/apply-kinds.ts';
import type { PlannedUnit } from '../../packages/server-admin/test/experiments/figure-stories/home.ts';
import { plantUnits } from '../../packages/server-admin/test/experiments/figures-platform-home.ts';
import { refuseOtherDatabases, writeLine } from './experiments/child-tools.mjs';
import {
  ACTS,
  CURRENCIES,
  contentOf,
  factsOf,
  goalsOf,
  limitsOf,
  listOf,
  MAX_DAYS,
  MIN_DAYS,
  plantedValue,
  SUBJECT,
} from './experiments/guard-histories.mjs';

const say = (line: string) => writeLine(line);

/** The head of a plan (`historyPlan`), as far as the kind and its rows hang on it. */
interface Head {
  home: 'platform' | 'tenant';
  figures: 'stored' | 'measured';
  watchedBy: TestKind['watchedBy'];
  isAutomation: boolean;
  confirms: boolean;
  list: 'full' | 'none' | 'part';
  mode: 'ai_applies' | 'staff_first' | 'unset';
  family: 'ai_applies' | 'staff_first';
  measure: 'share' | 'amount';
}
interface History {
  head: Head;
  /** The key of its kind, and the family whose mode it shares with nobody. */
  kind: string;
  family: Family;
  tenantId: string | null;
}

const NAME = 'A history of KTB7';
const REASON = 'a history of KTB7 says so';
const ACTOR: Actor = { userId: null, staffId: null, requestId: 'kpi-guard' };
const STOPPED = { outcome: 'stopped', code: 'by_staff' } as const;
/** The steps of the platform's tick that work on the tests of one kind, or on one tenant. */
const OF_THE_KIND = ['returns', 'recheck', 'watch'];
const OF_THE_TENANT = ['closing', 'upkeep', 'mend-index'];
const TICK_MS = 60_000;

/** The kind reads and writes its own things on connections of its own, never on those of the product. */
const own = postgres(process.env.MIGRATOR_PLATFORM_DATABASE_URL as string, {
  max: 2,
  idle_timeout: 2,
  onnotice: () => {},
  types: JSON_TYPES,
});
const runner = (sql: Pick<typeof own, 'unsafe'>): SqlRunner => ({
  query: async <R>(text: string, params: readonly unknown[] = []) =>
    [...(await sql.unsafe(text, params as never[]))] as unknown as R[],
});

const thingOf = async (kind: string, subject: string): Promise<string | null> => {
  const [row] = await own<{ ref: string }[]>`
    select ref from things_of_tests.in_use where kind = ${kind} and subject = ${subject}`;
  return row?.ref ?? null;
};
const putThing = (sql: SqlRunner, kind: string, subject: string, ref: string) =>
  sql.query(
    `insert into things_of_tests.in_use (kind, subject, ref) values ($1, $2, $3)
     on conflict (kind, subject) do update set ref = excluded.ref`,
    [kind, subject, ref],
  );

async function setup() {
  await thingsTable();
  // In production a tenant's kind changes its own thing as the role of the client.
  await own`grant usage on schema things_of_tests to erp_client`;
  await own`grant select, insert, update on things_of_tests.in_use to erp_client`;
}

const asStaff = <T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> =>
  authDb('admin').transaction(fn);
const staffOf = (staffId: string): Extract<By, { origin: 'staff' }> => ({
  origin: 'staff',
  staffId,
});

async function begin({ head, kind, family }: Omit<History, 'tenantId'>) {
  const tenantId = head.home === 'tenant' ? (await createTestTenant()).tenantId : null;
  if (tenantId) await grantTenantFeature(tenantId, 'experiments.core');
  const sql = runner(own);
  await putThing(sql, kind, SUBJECT, 'a.800.0.0');
  if (head.home === 'platform') await putThing(sql, kind, CURRENCIES, 'EUR');
  const by = staffOf(newId());
  // This process makes four histories at once, so it knows a kind only while its rows are made.
  defineTestKind(kindOf({ head, kind, family }));
  await asStaff(async (tx) => {
    if (!head.isAutomation) {
      // Its row is kept from history to history: only one of them at a time has this family.
      const target = `family:${family}`;
      const [row] = await tx.query<{ rev: number }>(
        'select rev from platform.experiment_kinds where kind = $1',
        [target],
      );
      await setMode(tx, { target, mode: head.family, expectedRev: row?.rev ?? 0 }, by);
    }
    let rev = 0;
    if (head.list !== 'none') {
      const whole = listOf(head);
      // A part of it: without the floor and the limit of a charge.
      const some = Object.entries(whole).filter(([code]) => !code.startsWith('charge_'));
      const values = head.list === 'full' ? whole : Object.fromEntries(some);
      ({ rev } = await saveLimits(tx, { kind, values, expectedRev: 0, reason: REASON }, by));
    }
    if (head.mode !== 'unset') {
      await setMode(tx, { target: kind, mode: head.mode, expectedRev: rev }, by);
    }
  }).finally(() => removeTestKindForTests(kind));
  return { tenantId };
}

// ---- The history this process works for

let known: History | null = null;
let clock = Date.now();
/** Whether the kind can put back what was in use before. */
let undoFails = false;
/** What the product reported instead of throwing it, since the call began. */
let reports: string[] = [];
let undoSeam = () => {};

const kindOf = ({ head, kind, family }: Omit<History, 'tenantId'>): TestKind => ({
  key: kind,
  family: head.isAutomation ? 'automation' : family,
  scope: head.home,
  delivery: 'drawn',
  watchedBy: head.watchedBy,
  confirmsMissing: head.confirms,
  acts: ACTS,
  limits: limitsOf(head.home) as TestKind['limits'],
  goals: () => goalsOf(head.measure) as ReturnType<TestKind['goals']>,
  minDays: MIN_DAYS,
  maxDays: MAX_DAYS,
  current: async (_read, subject) => {
    const ref = await thingOf(kind, subject);
    return ref === null ? null : { ref, content: contentOf(ref) as Json };
  },
  facts: async (_read, { ref }, _act, input) => factsOf(ref, input),
  amounts: async (_read, { ref }) => {
    const { price } = contentOf(ref);
    return { lowMinor: price, highMinor: price, currency: 'EUR' };
  },
  ...(head.home === 'platform'
    ? {
        subjects: async () => [SUBJECT],
        currencies: async () => ((await thingOf(kind, CURRENCIES)) ?? 'EUR').split(','),
      }
    : {}),
  ...(head.figures === 'measured'
    ? {
        measure: async (_read, goal, units) =>
          new Map(units.map(({ unit }) => [unit, plantedValue(unit, goal.key)])),
      }
    : {}),
});

/** From now on this process works for this history, and forgets the one before. */
function know(history: History): void {
  if (known) {
    removeTestKindForTests(known.kind);
    platformApplies.removeForTests(known.kind);
    tenantApplies.removeForTests(known.kind);
  }
  known = history;
  const { head, kind } = history;
  defineTestKind(kindOf(history));
  const fns: ApplyFns<SqlRunner> = {
    ...swapFns(kind, []),
    apply: async (tx, input) => {
      const put = await swapFns(kind, []).apply(tx, input);
      say('PUT');
      return put;
    },
    undo: async (tx, input) => {
      if (undoFails) throw new Error('the kind cannot put it back now');
      const answer = await swapFns(kind, []).undo(tx, input);
      say('PUT');
      return answer;
    },
  };
  if (head.home === 'platform') registerPlatformApply(kind, fns);
  else registerTenantApply(kind, fns);
  undoSeam();
  // It forgets all that this process kept, as a process that has just started.
  undoSeam = policySeamForTests({ clock: () => clock });
}

// ---- What a side does

type Shares = Stage['shares'];
/** One act, as `resolve` of guard-histories.mjs answers it, and the test it is about. */
type Call = {
  do: string;
  testId: string;
  staffId: string;
  rev?: number;
  by?: 'staff' | 'ai' | 'kind';
} & Record<string, unknown>;

interface Ask {
  unit: string | null;
  act: string;
  input: Json;
  fresh: boolean;
  /** The visitor who becomes this person. */
  before?: string;
  userId?: string;
  /** Of a tenant's unit that is known: the stage it was drawn in. */
  stage?: number;
}

const inputOf = (
  { head, kind }: History,
  versions: readonly string[],
  shares: Shares,
): TestInput => ({
  kind,
  subject: SUBJECT,
  name: NAME,
  versions: versions.map((ref) => ({ ref, content: contentOf(ref) as Json })),
  shares,
  goals: goalsOf(head.measure) as TestInput['goals'],
  minDays: MIN_DAYS,
  maxDays: MAX_DAYS,
});

/** Who acts in a tenant: a staff member, or the system, which says what it is. */
const actsAs = ({ by = 'staff', staffId }: Pick<Call, 'by' | 'staffId'>) =>
  by === 'staff'
    ? { actor: { ...ACTOR, staffId }, opts: {} }
    : { actor: ACTOR, opts: { by } as { by: 'ai' | 'kind' } };
const byOf = ({ by = 'staff', staffId }: Pick<Call, 'by' | 'staffId'>): By =>
  by === 'staff' ? staffOf(staffId) : { origin: by };

/** Asks as a kind of a tenant does: the version first, then the unit in the change that holds what it did. */
async function askInTenant(tenantId: string, kind: string, call: Call, now: Date) {
  const db = getTenantDb(tenantId);
  const { unit, act, input, stage: kept } = call as unknown as Ask;
  let stage = kept;
  for (;;) {
    const about = { tenantId, kind, subject: SUBJECT, unit, act, facts: input };
    const arm = await tenantArmFor(db, { ...about, ...(stage === undefined ? {} : { stage }) });
    const { testId, counts } = arm;
    if (unit === null || counts === null || testId === null) return arm;
    const row = { unit, version: counts, stage: arm.stage as number, seenAt: now.toISOString() };
    const { stored } = await commitChange(db, {
      actor: ACTOR,
      action: 'experiments.kpi_note',
      object: { kind: 'experiment', id: testId },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => noteTenantUnits(tx, testId, [row], { now }),
      audit: ({ added }) => ({ added }),
      events: ({ added }) => [{ topic: 'experiments.kpi_note', payload: { testId, added } }],
    });
    const [is] = stored;
    // Another process was first with a version of an older stage: that one holds, and it is asked for anew.
    if (is && is.version !== counts && is.stage !== stage) stage = is.stage;
    // One that is not stored was not noted: the test ended or takes no units since its list was read here.
    else return arm;
  }
}

/** The figures a call decides by, when they are given and not stored. */
function useGiven(given: unknown): () => void {
  if (!given) return () => {};
  const none: Verdict = { state: 'broken', winner: null, drop: [], leads: {}, leadsDiffer: false };
  const answer = async (): Promise<Verdict> => {
    if (given === 'throws') throw new Error('the figures cannot be read');
    if (given === 'hangs') await new Promise(() => {});
    return given === 'broken' ? none : { ...none, ...(given as Verdict) };
  };
  const undos = [setVerdictsForTests(answer), setTenantVerdictsForTests(answer)];
  return () => {
    for (const undo of undos) undo();
  };
}

const fail = (error: unknown): string =>
  error instanceof ExperimentError
    ? error.code
    : error instanceof Error
      ? error.message
      : String(error);

/** Every step of the tick in its order; one that fails is reported and keeps no other from running. */
async function tickPlatform({ kind, tenantId, head }: History, call: Call, now: Date) {
  const until = performance.now() + TICK_MS;
  const ctx = {
    now,
    left: () => until - performance.now(),
    kinds: [kind],
    tenantIds: tenantId === null ? [] : [tenantId],
    cursorPrefix: `ktb7.${kind}.${process.pid}`,
  };
  const { testId } = call;
  for (const { name, run } of PLATFORM_TICK_STEPS) {
    try {
      if (call.way === 'closing' ? OF_THE_TENANT.includes(name) : OF_THE_KIND.includes(name)) {
        await run(ctx);
      } else if (call.way === 'closing') continue;
      else if (name === 'due-units' && head.figures === 'measured') {
        // As the step does it for each test, until nothing of it is due.
        for (let asked = 1; asked > 0; ) ({ asked } = await measurePlatformSlice(testId, now));
      } else if (name === 'verdicts') await keepVerdict(testId, now);
    } catch (error) {
      reports.push(`${name}: ${fail(error)}`);
    }
  }
}

async function tickTenant(tenantId: string, call: Call, now: Date) {
  try {
    if (call.way === 'kind') await tickTenantTest(getTenantDb(tenantId), ACTOR, call.testId, now);
    else await tenantTick(jobContext(tenantId).ctx, { now });
  } catch (error) {
    // The job says that a step failed after all of them ran, and the queue tries it again.
    reports.push(`job: ${fail(error)}`);
  }
}

async function tick(history: History, call: Call, now: Date) {
  undoFails = call.undoFails === true;
  try {
    if (history.tenantId === null || call.way === 'closing') await tickPlatform(history, call, now);
    else await tickTenant(history.tenantId, call, now);
    return { reports };
  } finally {
    undoFails = false;
  }
}

/** What every process does the same way in both homes. */
async function inBothHomes(history: History, call: Call): Promise<unknown> {
  const { kind, family, tenantId } = history;
  switch (call.do) {
    case 'thing':
      // Whoever changes the thing outside a test takes the lock of its subject.
      return own.begin(async (sql) => {
        const tx = runner(sql);
        await lockSubject(tx, { kind, subject: SUBJECT }, tenantId ?? undefined);
        await putThing(tx, kind, SUBJECT, call.ref as string);
      });
    case 'currency':
      return putThing(runner(own), kind, CURRENCIES, (call.currencies as string[]).join(','));
    case 'list': {
      const { values, expectedRev } = call as unknown as {
        values: Record<string, number | null>;
        expectedRev: number;
      };
      const input = { kind, values, expectedRev, reason: REASON };
      return asStaff((tx) => saveLimits(tx, input, staffOf(call.staffId)));
    }
    case 'mode': {
      const target = call.target === 'family' ? `family:${family}` : kind;
      const { mode, expectedRev } = call as unknown as {
        mode: 'ai_applies' | 'staff_first';
        expectedRev: number;
      };
      return asStaff((tx) => setMode(tx, { target, mode, expectedRev }, staffOf(call.staffId)));
    }
    case 'switch': {
      const scope = call.scope === 'tenant' ? `tenant:${tenantId}` : `kind:${kind}`;
      const ofTenant = call.scope === 'tenant' ? tenantId : null;
      return own`insert into platform.experiment_switches (scope, tenant_id, off, reason, set_by)
        values (${scope}, ${ofTenant}, ${call.off as boolean}, ${REASON}, ${call.staffId})
        on conflict (scope) do update set off = excluded.off`;
    }
    case 'feature':
      if (call.on) return grantTenantFeature(tenantId as string, 'experiments.core');
      return own`update platform.tenant_overrides set features = features - 'experiments.core'
        where tenant_id = ${tenantId}`;
    case 'tick':
      return tick(history, call, new Date(clock));
    default:
      return tenantId === null
        ? onPlatform(history, call, new Date(clock))
        : inTenant(tenantId, history, call, new Date(clock));
  }
}

/** A thing that staff put into use without a test. */
const looseThing = (ref: string) => ({
  ...{ key: 'a' as const, ref, content: contentOf(ref) as Json },
  ...{ droppedAt: null, dropCode: null },
});

async function onPlatform(history: History, call: Call, now: Date): Promise<unknown> {
  const { kind } = history;
  const { testId, rev } = call;
  const by = byOf(call);
  const about = { kind, subject: SUBJECT, reason: REASON };
  switch (call.do) {
    case 'ask': {
      const { act, input: facts, ...who } = call as unknown as Ask;
      const { unit, before, userId, fresh } = who;
      return armFor({ kind, subject: SUBJECT, unit, act, facts, fresh, before, userId });
    }
    case 'create':
    case 'replace': {
      const input = inputOf(history, call.versions as string[], call.shares as Shares);
      if (call.do === 'create') return asStaff((tx) => createPlatformTest(tx, input, by));
      return asStaff((tx) => replacePlatformDraft(tx, testId, rev as number, input, by));
    }
    case 'start': {
      const { codes, amounts } = call as unknown as { codes: string[]; amounts?: Json };
      const confirm = { codes, rev: rev as number, ...(amounts === undefined ? {} : { amounts }) };
      const forecast = await forecastAhead(testId, confirm, now);
      return asStaff((tx) => startPlatformTest(tx, testId, by, confirm, now, forecast));
    }
    case 'shares':
      return asStaff((tx) => setPlatformShares(tx, testId, call.shares as Shares, by, now, rev));
    case 'stop':
      return asStaff((tx) => stopPlatformTest(tx, testId, STOPPED, by, now, rev));
    case 'apply': {
      const input = {
        ...about,
        testId,
        version: call.version as VersionKey,
        ...(rev === undefined ? {} : { rev }),
      };
      return asStaff((tx) => applyVersion(tx, input, by, now));
    }
    case 'loose':
      return asStaff((tx) =>
        applyVersion(
          tx,
          { ...about, testId: null, version: looseThing(call.ref as string) },
          by,
          now,
        ),
      );
    case 'decline':
      return asStaff((tx) => declineWinner(tx, testId, by, now, rev));
    case 'undo':
      return asStaff((tx) => undoApply(tx, call.applyId as string, REASON, by, now, rev));
    case 'totals': {
      const { seq, rows } = call as unknown as Pick<PutTotals, 'seq' | 'rows'>;
      return asStaff((tx) => putPlatformTotals(tx, { testId, source: 'other', seq, rows }));
    }
    case 'plant':
      return plantUnits(testId, call.units as PlannedUnit[]);
    default:
      throw new Error(`no such act: ${call.do}`);
  }
}

async function inTenant(
  tenantId: string,
  history: History,
  call: Call,
  now: Date,
): Promise<unknown> {
  const { kind } = history;
  const { testId, rev } = call;
  const db = getTenantDb(tenantId);
  const { actor, opts } = actsAs(call);
  const at = { ...opts, now, ...(rev === undefined ? {} : { rev }) };
  const about = { kind, subject: SUBJECT, reason: REASON, ...opts };
  switch (call.do) {
    case 'ask':
      return askInTenant(tenantId, kind, call, now);
    case 'create':
    case 'replace': {
      const input = inputOf(history, call.versions as string[], call.shares as Shares);
      if (call.do === 'create') return createTenantTest(db, actor, input, opts);
      return replaceTenantDraft(db, actor, testId, rev as number, input, opts);
    }
    case 'start':
      return startTenantTest(db, actor, testId, at);
    case 'shares':
      return setTenantShares(db, actor, testId, call.shares as Shares, at);
    case 'stop':
      return stopTenantTest(db, actor, testId, STOPPED, at);
    case 'apply': {
      const input = {
        ...about,
        testId,
        version: call.version as VersionKey,
        ...(rev === undefined ? {} : { rev }),
      };
      return applyTenantVersion(db, actor, input, now);
    }
    case 'loose':
      return applyTenantVersion(
        db,
        actor,
        { ...about, testId: null, version: looseThing(call.ref as string) },
        now,
      );
    case 'decline':
      return declineTenantTest(db, actor, testId, at);
    case 'undo':
      return undoTenantApply(db, actor, call.applyId as string, REASON, at);
    case 'totals': {
      const { seq, rows } = call as unknown as Pick<PutTotals, 'seq' | 'rows'>;
      return putTenantTotals(db, actor, { testId, source: 'other', seq, rows });
    }
    case 'plant':
      return plantPlanned({ tenantId, target: 'tenant' }, testId, call.units as PlannedUnit[]);
    default:
      throw new Error(`no such act: ${call.do}`);
  }
}

/** An answer as the harness hears it. `code` is null for an error the product does not name. */
const refusalOf = (error: unknown) => ({
  code: error instanceof ExperimentError ? error.code : null,
  message: error instanceof Error ? (error.stack ?? error.message) : String(error),
  detail: error instanceof ExperimentError ? (error.detail ?? error.issues ?? null) : null,
});

async function act({ now, calls }: { now: number; calls: Call[] }, no: number): Promise<void> {
  if (!known) throw new Error('no history is known');
  const history = known;
  clock = now;
  reports = [];
  const undo = useGiven(calls.find(({ given }) => given)?.given);
  say(`CALL ${no}`);
  await Promise.all(
    calls.map(async (call, i) => {
      const from = performance.now();
      const answer = await inBothHomes(history, call).then(
        (value) => ({ value: value ?? null }),
        (error: unknown) => ({ error: refusalOf(error) }),
      );
      say(`TOLD ${no} ${i} ${JSON.stringify({ answer, ms: performance.now() - from })}`);
    }),
  );
  undo();
}

/** Between two histories: the pool of the tenants' database is closed, for the server takes 100 connections in all. */
const rest = () => endTenantPools();

const OPS: Record<string, (input: never, no: number) => unknown> = {
  setup,
  begin,
  know,
  act,
  rest,
};

function main(): void {
  refuseOtherDatabases(process.env);
  // What the product reports goes into the answer of the call and not into the output of the run.
  console.error = (...said: unknown[]) =>
    void reports.push(said.map(String).join(' ').slice(0, 300));
  const input = createInterface({ input: process.stdin });
  input.on('line', async (line) => {
    const { no, op, ...rest } = JSON.parse(line) as { no: number; op: string };
    try {
      const run = OPS[op];
      if (!run) throw new Error(`no such call: ${op}`);
      say(`DONE ${no} ${JSON.stringify((await run(rest as never, no)) ?? null)}`);
    } catch (error) {
      const { message, detail } = refusalOf(error);
      say(`FAIL ${no} ${JSON.stringify(`${message} ${JSON.stringify(detail)}`)}`);
    }
  });
  input.on('close', () => process.exit(0));
  say('READY');
}

main();
