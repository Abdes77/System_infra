// The harness of `pnpm kpi:totals` (tools/kpi/totals.mjs, which starts it and judges what it
// prints): one part of the measurement of stored totals per process, on the volume data set of
// tools/perf (database `erp_perf`). Always started as `node --import tsx tools/kpi/totals-run.ts
// <mode> [<argument>]` with a pipe as standard input: it ends when that pipe closes, so neither it
// nor its worker outlives a tool that was killed.
//
//   ready         one line `TOTALS_READY {marker, records}`, or `TOTALS_REFUSED <reason>`.
//   part <name>   measures one part of `PARTS` and prints `TOTALS_RESULT {json}`; when that is not
//                 possible to the full size `TOTALS_REFUSED <reason>` with how far it got, exit 1.
//   clean         removes what the parts need and leave: the feature override of the tenant, its
//                 stored totals with their members and rows, its queue jobs; then vacuums.
//   worker <json> the background worker of a part, its child process.
//
// The worker defines only `totals.sync` and `totals.check`, with the schema of the data set (the
// tenant has no published configuration), and runs the product's `startWorker`. Its options name
// the tenant, else every schedule would queue for the 1,001 tenants of the data set while `bulk`
// has two places, and the schedule, else no schedule would run at all. It prints one line per run.
//
// The parts leave their rollups in place, so the next part, or the next call after a stop, goes on
// with them; a part that needs a rollup which is missing builds it first, untimed.
import { type ChildProcess, spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { isDeepStrictEqual } from 'node:util';
import { newId } from '../../packages/db/src/id.ts';
import {
  type Actor,
  assertSafeDbRole,
  commitChange,
  getTenantDb,
  setTransactionLimitMs,
  type TenantDb,
  type TenantWriteTx,
} from '../../packages/db/src/index.ts';
import { openQueue, type Queue } from '../../packages/db/src/queue.ts';
import { grantTenantFeature, withConn } from '../../packages/db/src/testing.ts';
import {
  defineJob,
  jobEvent,
  type StartWorkerOptions,
  startWorker,
  stopOnSignal,
} from '../../packages/jobs/src/index.ts';
import { buildAccessPolicy } from '../../packages/permissions/src/index.ts';
import {
  createRecordStore,
  type Expr,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  type TotalsQuery,
  type TotalsResult,
} from '../../packages/records/src/index.ts';
import {
  defHash,
  type PlannedRollup,
  type RollupDefinition,
  TOTALS_BATCH,
} from '../../packages/records/src/rollup/index.ts';
import {
  insertRollup,
  lockTotals,
  rebuildRollups,
  type StoredRollup,
  storedRollups,
} from '../../packages/records/src/store/rollup/index.ts';
import { checkTotals, TOTALS_CHECK_JOB } from '../../packages/server/src/jobs/totals-check.ts';
import {
  registerTotalsSyncJob,
  TOTALS_SYNC_JOB,
  type TotalsRun,
} from '../../packages/server/src/jobs/totals-sync.ts';
import { notMeasuredReason } from '../perf/k3-run.ts';
import {
  indexReadiness,
  type PerfState,
  readMarker,
  schemaOf,
  usePerfEnv,
  warmDataSet,
} from '../perf/model.ts';
import { isMain, repoRoot } from './lib.mjs';

export const READY_LINE = 'TOTALS_READY ';
export const RESULT_LINE = 'TOTALS_RESULT ';
export const REFUSED_LINE = 'TOTALS_REFUSED ';
/** The worker's lines: one per run of `totals.sync`, one per run of `totals.check`. */
const RUN_LINE = 'TOTALS_RUN ';
const CHECK_LINE = 'TOTALS_CHECK ';

/** Why a part has no result, with how far it got. */
export class Refused extends Error {}

export type RollupName = 'A' | 'B' | 'C' | 'D';
const ANSWERING = ['A', 'B', 'C'] as const;
const CHECKED = ['A', 'B', 'C', 'D'] as const;

/** How much each part does; a test makes it smaller. The judge (totals.mjs) wants these sizes. */
export const SIZES = {
  warmup: 5,
  calls: 200,
  /** Part 1 of the lag. */
  steady: 300,
  /** Part 2: saves while rollup A is built anew. */
  whileBuilt: 100,
  /** Part 3: saves as fast as the store takes them, then one at a time. */
  burst: 10_000,
  afterBurst: 100,
  /** Between two saves, and between two polls. */
  everyMs: 1000,
  /** A build that takes longer is given up: three times the target. */
  buildLimitMs: 3_600_000,
  /** How long the last saves may take to be in. */
  drainLimitMs: 900_000,
  checkLimitMs: 3_600_000,
};
export type Sizes = typeof SIZES;
/** The saves of the burst under way at once: as many as a tenant's cap on database work lets through. */
const BURST_WRITERS = 4;

const ACTOR: Actor = { userId: null, staffId: null, requestId: 'kpi:totals' };
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const round = (n: number, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits;
const codeOf = (e: unknown): string => {
  const { code, name } = (e ?? {}) as { code?: unknown; name?: unknown };
  return String(typeof code === 'string' ? code : (name ?? 'error'));
};

// ---------- what is measured ----------

const typeOf = (state: PerfState): RecordTypeDef => schemaOf(state).types[0] as RecordTypeDef;

/** The four rollups of the measurement, by name. */
export function rollupDefs(state: PerfState): Record<RollupName, PlannedRollup> {
  const { fields: f, typeId } = state;
  const def = (d: Omit<RollupDefinition, 'typeId'>): PlannedRollup => {
    const whole = { typeId, ...d };
    return { ...whole, defHash: defHash(whole, typeOf(state)) };
  };
  return {
    A: def({ dateField: f.moment, grain: 'hour', dims: [], measures: [] }),
    B: def({ dateField: null, grain: 'none', dims: [f.assignee, f.status], measures: [f.price] }),
    C: def({ dateField: f.day, grain: 'day', dims: [f.assignee], measures: [f.price] }),
    D: def({ dateField: null, grain: 'none', dims: [], measures: [f.price] }),
  };
}

export interface Question {
  name: string;
  /** Whose question it is: a person who reads every record, or one who reads only their own. */
  reads: 'all' | 'own';
  query: TotalsQuery;
}

/** The four questions of TS9B-KT1. The lag part asks the second: a new one goes to the end. */
export function questions(state: PerfState): Question[] {
  const { fields: f, typeId } = state;
  const year: Expr = {
    v: 1,
    root: {
      op: 'and',
      args: [
        { op: 'gte', left: { field: f.moment }, right: { value: '2022-01-01T00:00:00.000Z' } },
        { op: 'lt', left: { field: f.moment }, right: { value: '2023-01-01T00:00:00.000Z' } },
      ],
    },
  };
  return [
    {
      name: 'count by month over 12 months',
      reads: 'all',
      query: {
        typeId,
        filter: year,
        groupBy: { field: f.moment, period: 'month' },
        measures: [{ fn: 'count' }],
      },
    },
    {
      name: 'sum of price by status',
      reads: 'all',
      query: { typeId, groupBy: { field: f.status }, measures: [{ fn: 'sum', field: f.price }] },
    },
    {
      name: 'own records: sum of price by month',
      reads: 'own',
      query: {
        typeId,
        groupBy: { field: f.day, period: 'month' },
        measures: [{ fn: 'sum', field: f.price }],
      },
    },
    {
      name: 'sum by two keys',
      reads: 'all',
      query: {
        typeId,
        groupBy: { field: f.status },
        thenBy: { field: f.assignee },
        measures: [{ fn: 'sum', field: f.price }],
      },
    },
  ];
}

/** The store of a person of the data set, with a compiled policy as a request has it. */
function storeOf(
  state: PerfState,
  reads: Question['reads'] | 'all and writes',
  stored: boolean,
): RecordStore {
  const userId = state.userIds[0] as string;
  const own: Expr = {
    v: 1,
    root: { op: 'eq', left: { field: state.fields.assignee }, right: { var: 'user.id' } },
  };
  const read = reads === 'own' ? { allow: true, when: own } : { allow: true };
  const rules = reads === 'all and writes' ? { read, update: { allow: true } } : { read };
  const role = { id: newId(), grants: {}, rules: { [state.typeId]: rules } };
  return createRecordStore({
    db: getTenantDb(state.bigTenantId, 'client'),
    schema: schemaOf(state),
    policy: buildAccessPolicy([role], { id: userId }),
    actor: { userId, staffId: null, requestId: 'kpi:totals' },
    // The reason of a live answer costs nothing on a stored one.
    ...(stored ? { rollups: true, explainTotals: true } : {}),
  });
}

// ---------- the worker process ----------

interface WorkerConfig {
  state: PerfState;
  schema?: string;
}

/** The options of the worker; with a scratch queue (tests) no schedule runs, as the table is shared. */
export function workerOptions(tenantId: string, schema?: string): StartWorkerOptions {
  return {
    role: 'client',
    kind: 'worker',
    queues: ['interactive', 'automation', 'bulk', 'pdf'],
    dispatch: true,
    build: null,
    tenantIds: [tenantId],
    scheduleNames: schema === undefined ? [TOTALS_SYNC_JOB] : [],
    ...(schema === undefined ? {} : { schema, databaseIds: ['main'] }),
  };
}

/** One comparison of the daily check: the rollup, its time, and the code when it failed. */
export interface Slice {
  rollup: string;
  ms: number;
  code?: string;
}

/** One run of `totals.check`, as the worker tells it. */
interface CheckRun {
  slices: Slice[];
  ended: 'again' | 'done' | 'failed';
}

/**
 * `db` that notes the time of every read which compares a rollup. The id is the second parameter of
 * the statements that read members (`checkRows`, `checkMembers`).
 */
function notingSlices(db: TenantDb, slices: Slice[]): TenantDb {
  return {
    tenantId: db.tenantId,
    async read(fn) {
      let rollup: string | undefined;
      let code: string | undefined;
      const began = performance.now();
      try {
        return await db.read((tx) =>
          fn({
            ...tx,
            query: (text, params) => {
              if (text.includes('totals_rollup_members')) rollup = String(params?.[1]);
              return tx.query(text, params);
            },
          }),
        );
      } catch (e) {
        code = codeOf(e);
        throw e;
      } finally {
        if (rollup) {
          const ms = round(performance.now() - began);
          slices.push({ rollup, ms, ...(code === undefined ? {} : { code }) });
        }
      }
    },
  };
}

const say = (line: string, value: unknown) => console.log(`${line}${JSON.stringify(value)}`);

/** Defines the two jobs of this process, on the schema of the data set. */
function defineTotalsJobs(state: PerfState): void {
  const schema = async (): Promise<SchemaView> => schemaOf(state);
  registerTotalsSyncJob({ schemaOf: schema, onRun: (run) => say(RUN_LINE, run) });
  defineJob({
    name: TOTALS_CHECK_JOB,
    queue: 'bulk',
    feature: 'core',
    async handler(ctx) {
      const run: CheckRun = { slices: [], ended: 'failed' };
      try {
        const db = notingSlices(ctx.db, run.slices);
        const result = await checkTotals({ ...ctx, db }, { schemaOf: schema });
        run.ended = result ? 'again' : 'done';
        return result;
      } finally {
        say(CHECK_LINE, run);
      }
    },
  });
}

/** Calls `end` once the pipe this process has as standard input closes: its parent is gone. */
function endWithParent(end: () => void): void {
  let ended = false;
  const once = () => {
    if (!ended) end();
    ended = true;
  };
  process.stdin.on('end', once).on('close', once).on('error', once);
  process.stdin.resume();
}

async function worker({ state, schema }: WorkerConfig): Promise<void> {
  setTransactionLimitMs(30_000); // a worker's transaction limit, as `pnpm worker`
  await assertSafeDbRole('client');
  defineTotalsJobs(state);
  stopOnSignal(await startWorker(workerOptions(state.bigTenantId, schema)));
  endWithParent(() => process.kill(process.pid, 'SIGTERM'));
  console.log(`ready ${process.pid}`);
}

/** The worker of a part and what it told. */
interface Worker {
  proc: ChildProcess;
  runs: (TotalsRun & { at: number })[];
  checks: CheckRun[];
  gone: () => boolean;
  stop(): Promise<void>;
}

export async function spawnWorker(config: WorkerConfig): Promise<Worker> {
  // The ids of the small tenants are not needed, and too many for a command line.
  const text = JSON.stringify({ ...config, state: { ...config.state, smallTenantIds: [] } });
  const proc = spawn(
    process.execPath,
    ['--import', 'tsx', 'tools/kpi/totals-run.ts', 'worker', text],
    { cwd: repoRoot, env: process.env, stdio: ['pipe', 'pipe', 'inherit'] },
  );
  const gone = () => proc.exitCode !== null || proc.signalCode !== null;
  const exited = new Promise<void>((resolve) => proc.once('exit', () => resolve()));
  let ready = false;
  const w: Worker = {
    proc,
    runs: [],
    checks: [],
    gone,
    async stop() {
      if (gone()) return;
      proc.kill('SIGTERM');
      const timer = setTimeout(() => proc.kill('SIGKILL'), 40_000);
      await exited;
      clearTimeout(timer);
    },
  };
  let rest = '';
  proc.stdout?.on('data', (chunk) => {
    const lines = (rest + chunk.toString('utf8')).split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) {
      if (line.startsWith(RUN_LINE)) {
        w.runs.push({ ...JSON.parse(line.slice(RUN_LINE.length)), at: Date.now() });
      } else if (line.startsWith(CHECK_LINE)) {
        w.checks.push(JSON.parse(line.slice(CHECK_LINE.length)));
      } else if (line.startsWith('ready ')) ready = true;
    }
  });
  const until = Date.now() + 60_000;
  while (!ready) {
    if (gone() || Date.now() > until) {
      await w.stop();
      throw new Refused('the worker did not start');
    }
    await sleep(100);
  }
  return w;
}

// ---------- a part ----------

/** What a part works with. */
export interface Bench {
  state: PerfState;
  db: TenantDb;
  defs: Record<RollupName, PlannedRollup>;
  worker: Worker;
  queue: Queue;
  sizes: Sizes;
}

export interface BenchOptions {
  sizes?: Partial<Sizes>;
  /** A scratch queue (tests). */
  schema?: string;
}

/** Waits until `probe` gives something; undefined after `limitMs`. Throws when the worker is gone. */
async function until<T>(
  bench: Bench,
  limitMs: number,
  probe: () => T | undefined | false | Promise<T | undefined | false>,
): Promise<T | undefined> {
  const end = Date.now() + limitMs;
  for (;;) {
    const found = await probe();
    if (found) return found;
    if (bench.worker.gone()) throw new Refused('the worker ended by itself');
    if (Date.now() > end) return undefined;
    await sleep(Math.min(250, bench.sizes.everyMs));
  }
}

/** One change of the tenant's rollups under their lock; as staff do it, it wakes the upkeep. */
const change = (bench: Bench, apply: (tx: TenantWriteTx) => Promise<unknown>): Promise<unknown> =>
  commitChange(bench.db, {
    actor: ACTOR,
    action: 'kpi.totals',
    object: { kind: 'totals', id: bench.db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await lockTotals(tx);
      return apply(tx);
    },
    audit: () => ({}),
    events: () => [jobEvent(TOTALS_SYNC_JOB, {})],
  });

/** Queues a job of the tenant as its schedule does. */
const sendJob = (bench: Bench, job: string) =>
  bench.queue.send('bulk', { v: 1, job, tenantId: bench.db.tenantId, ref: null, n: 0 });

/** The newest rollup of each of `names`, whatever its state. */
async function rollupsNamed(
  bench: Bench,
  names: readonly RollupName[],
): Promise<Map<RollupName, StoredRollup>> {
  const all = await bench.db.read((tx) => storedRollups(tx, { typeId: bench.state.typeId }));
  const found = new Map<RollupName, StoredRollup>();
  const rank = (r: StoredRollup) =>
    (r.state === 'building' || r.state === 'live' ? 1e15 : 0) + r.createdAt.getTime();
  for (const name of names) {
    const [newest] = all
      .filter((r) => r.defHash === bench.defs[name].defHash)
      .sort((a, b) => rank(b) - rank(a));
    if (newest) found.set(name, newest);
  }
  return found;
}

const insert = (bench: Bench, names: readonly RollupName[]) =>
  change(bench, async (tx) => {
    for (const name of names) await insertRollup(tx, bench.defs[name], 'staff');
  });

/** Waits until `names` are live; for each the rollup and the time it was seen live. */
async function untilLive(
  bench: Bench,
  names: readonly RollupName[],
): Promise<Map<RollupName, { rollup: StoredRollup; at: number }>> {
  const live = new Map<RollupName, { rollup: StoredRollup; at: number }>();
  let last = new Map<RollupName, StoredRollup>();
  const done = await until(bench, bench.sizes.buildLimitMs, async () => {
    last = await rollupsNamed(bench, names);
    for (const [name, rollup] of last) {
      if (rollup.state === 'live') {
        if (!live.has(name)) live.set(name, { rollup, at: Date.now() });
      } else if (rollup.state !== 'building') {
        throw new Refused(`rollup ${name} ended ${rollup.state} (${rollup.reason ?? 'no reason'})`);
      }
    }
    return live.size === names.length;
  });
  if (!done) {
    const far = names
      .filter((n) => !live.has(n))
      .map((n) => `rollup ${n} held ${count(last.get(n)?.memberCount ?? 0)}`)
      .join(', ');
    const seconds = Math.round(bench.sizes.buildLimitMs / 1000);
    throw new Refused(`${far} of ${count(bench.state.bigRecords)} records after ${seconds} s`);
  }
  return live;
}

const count = (n: number) => n.toLocaleString('en-US');

/** Builds those of `names` that are not there, untimed, and waits until all are live. */
async function ensureLive(bench: Bench, names: readonly RollupName[]) {
  const there = await rollupsNamed(bench, names);
  const missing = names.filter((n) => !['building', 'live'].includes(there.get(n)?.state ?? ''));
  if (missing.length > 0) await insert(bench, missing);
  return untilLive(bench, names);
}

/** The records that each of these rollups holds at least: what a part was measured on. */
const membersOf = (live: ReadonlyMap<RollupName, { rollup: StoredRollup }>): number =>
  Math.min(...[...live.values()].map(({ rollup }) => rollup.memberCount));

/** The runs of `totals.sync` the worker told of since `from`, once one of them made a rollup live. */
async function buildRuns(bench: Bench, from: number) {
  const since = () => bench.worker.runs.filter((r) => r.at >= from);
  // The line of the last run comes after its commit.
  await until(bench, 15_000, () => since().some((r) => r.changes.some((c) => c.live)));
  return since();
}

export interface Built {
  rollup: RollupName;
  seconds: number;
  records: number;
  rows: number;
  /** The median, over the runs that built, of a run's time divided by its batches. */
  batchMs: number;
  /** The share of the time in which the job ran. */
  worked: number;
}

/** `--build`: one rollup from its insert to `live`. It is not there when the part begins. */
export async function buildPart(bench: Bench, name: RollupName): Promise<Built> {
  const from = Date.now();
  await insert(bench, [name]);
  const { rollup, at } = (await untilLive(bench, [name])).get(name) as {
    rollup: StoredRollup;
    at: number;
  };
  const runs = await buildRuns(bench, from);
  const perBatch = runs
    .map((r) => ({ ms: r.ms, built: r.changes.reduce((n, c) => n + (c.built ?? 0), 0) }))
    .filter((r) => r.built > 0)
    .map((r) => r.ms / Math.ceil(r.built / TOTALS_BATCH))
    .sort((a, b) => a - b);
  return {
    rollup: name,
    seconds: round((at - from) / 1000),
    records: rollup.memberCount,
    rows: rollup.rowCount,
    batchMs: round(perBatch[Math.floor(perBatch.length / 2)] ?? 0),
    worked: round(Math.min(1, runs.reduce((n, r) => n + r.ms, 0) / (at - from)), 3),
  };
}

/** `--together`: A, B and C inserted at once. */
export async function togetherPart(bench: Bench) {
  const from = Date.now();
  await insert(bench, ANSWERING);
  const live = await untilLive(bench, ANSWERING);
  const seconds = Object.fromEntries(
    [...live].map(([name, { at }]) => [name, round((at - from) / 1000)]),
  );
  return { seconds, records: membersOf(live) };
}

export interface Answered {
  name: string;
  ms: number[];
}

/** `--answers`: every question asked `calls` times, one after the other; a test gives its own. */
export async function answersPart(
  bench: Bench,
  tables: readonly string[] = [],
  asked: readonly Question[] = questions(bench.state),
): Promise<{ records: number; shapes: Answered[] }> {
  const { state, sizes } = bench;
  const live = await ensureLive(bench, ANSWERING);
  // The live answers below read every record: from memory, as K3 does.
  if (tables.length > 0) await warmDataSet(tables, state.bigTenantId);
  const shapes: Answered[] = [];
  for (const { name, reads, query } of asked) {
    const stored = storeOf(state, reads, true);
    const ms: number[] = [];
    let last: TotalsResult | undefined;
    for (let i = 0; i < sizes.warmup + sizes.calls; i++) {
      const began = performance.now();
      last = await stored.totals(query);
      const took = performance.now() - began;
      if (last.computedAt === undefined) {
        const why = last.advice?.reason ?? 'no reason given';
        throw new Refused(
          `"${name}": call ${i + 1} was computed on the records (${why}), ${ms.length} of ${sizes.calls} calls timed`,
        );
      }
      if (i >= sizes.warmup) ms.push(round(took, 2));
    }
    const { computedAt: _at, ...answer } = last as TotalsResult;
    const computed = await storeOf(state, reads, false).totals(query);
    if (computed.groups.length === 0) throw new Refused(`"${name}": the answer has no group`);
    if (!isDeepStrictEqual(answer, computed)) {
      throw new Refused(`"${name}": the stored answer is not the one computed on the records`);
    }
    shapes.push({ name, ms });
  }
  return { records: membersOf(live), shapes };
}

export type LagPart = 'steady' | 'rebuild' | 'burst';

export interface Lagged {
  part: LagPart;
  records: number;
  /** The lags in ms of the saves made one at a time, and of those of the burst. */
  paced: number[];
  burst: number[];
  burstSeconds: number;
  /** How often rollup A was built anew, so that it was being built during every save. */
  rebuilds: number;
}

/** One save: when it was committed (at the latest), and how long until an answer held it. */
interface Save {
  at: number;
  burst: boolean;
  lag?: number;
}

/** `--lag`: saves of titles, each timed to the first answer that is complete up to its commit. */
export async function lagPart(bench: Bench, part: LagPart): Promise<Lagged> {
  const { state, sizes } = bench;
  const { typeId, fields } = state;
  const live = await ensureLive(bench, ANSWERING);
  // The loop must be on its way, as a tenant's always is: a new worker waits for the schedule, up to
  // a minute, and that wait is none of a save. A run that left no work sleeps for 15 s.
  const from = Date.now() - 20_000;
  const awake = () => bench.worker.runs.some((r) => r.at >= from && r.active && !r.left);
  if (!(await until(bench, 180_000, awake))) throw new Refused('the upkeep loop did not run');

  const store = storeOf(state, 'all and writes', false);
  const burst = part === 'burst' ? sizes.burst : 0;
  const paced = { steady: sizes.steady, rebuild: sizes.whileBuilt, burst: sizes.afterBurst }[part];
  const records: { id: string; version: number }[] = [];
  for (let cursor: string | undefined; records.length < burst + paced; ) {
    const page = await store.list({ typeId, limit: 200, ...(cursor ? { cursor } : {}) });
    records.push(...page.rows.map((r) => ({ id: r.id, version: r.version })));
    if (page.nextCursor === null) break;
    cursor = page.nextCursor;
  }
  if (records.length < burst + paced) throw new Refused(`only ${records.length} records to save`);

  const saves: Save[] = [];
  const open = new Set<Save>();
  const save = async (inBurst: boolean) => {
    const record = records.pop() as (typeof records)[number];
    await store.update(typeId, record.id, {
      expectedVersion: record.version,
      values: { [fields.title]: `Saved ${newId()}` },
    });
    const made: Save = { at: Date.now(), burst: inBurst };
    saves.push(made);
    open.add(made);
  };

  // The question that rollup B answers: it stays live in every part.
  const asked = storeOf(state, 'all', true);
  const { query } = questions(state)[1] as Question;
  let over = false;
  const polling = (async () => {
    for (let next = Date.now(); !over; next += sizes.everyMs) {
      await sleep(Math.max(0, next - Date.now()));
      // A refused or slow question holds no save; the next one asks again.
      const told = await asked.totals(query).then(
        (a) => a.computedAt,
        () => undefined,
      );
      const now = Date.now();
      if (told === undefined) continue;
      for (const s of open) {
        if (s.at > Date.parse(told)) continue;
        s.lag = now - s.at;
        open.delete(s);
      }
    }
  })();

  let rebuilds = 0;
  let saving = true;
  /** Replaces rollup A when it is live, as staff do, and goes on until the last save. */
  const rebuildA = async () => {
    const a = (await rollupsNamed(bench, ['A'])).get('A');
    if (a?.state !== 'live') return;
    await change(bench, async (tx) => {
      rebuilds += (await rebuildRollups(tx, [a.id], 'staff', schemaOf(state))).inserted;
    });
  };
  let burstSeconds = 0;
  let building: Promise<void> = Promise.resolve();
  try {
    if (part === 'rebuild') {
      await rebuildA();
      building = (async () => {
        while (saving) {
          await rebuildA();
          await sleep(250);
        }
      })();
      // Judged below; an early failure must not end the process.
      building.catch(() => {});
    }
    if (burst > 0) {
      const began = Date.now();
      let begun = 0;
      await Promise.all(
        Array.from({ length: BURST_WRITERS }, async () => {
          while (begun < burst) {
            begun += 1;
            await save(true);
          }
        }),
      );
      burstSeconds = round((Date.now() - began) / 1000);
    }
    const began = Date.now();
    for (let i = 0; i < paced; i++) {
      await sleep(Math.max(0, began + i * sizes.everyMs - Date.now()));
      await save(false);
    }
    saving = false;
    await building;
    if (!(await until(bench, sizes.drainLimitMs, () => open.size === 0))) {
      const waited = Math.round(sizes.drainLimitMs / 1000);
      throw new Refused(
        `${count(saves.length - open.size)} of ${count(saves.length)} saves were in an answer ${waited} s after the last save`,
      );
    }
  } catch (e) {
    if (e instanceof Refused) throw e;
    throw new Refused(
      `it failed after ${count(saves.length)} of ${count(burst + paced)} saves (${codeOf(e)})`,
    );
  } finally {
    saving = false;
    over = true;
    await polling;
  }
  const lags = (inBurst: boolean) =>
    saves.filter((s) => s.burst === inBurst).map((s) => s.lag as number);
  return {
    part,
    records: membersOf(live),
    paced: lags(false),
    burst: lags(true),
    burstSeconds,
    rebuilds,
  };
}

export interface Checked {
  records: number;
  seconds: number;
  slices: { rollup: RollupName; ms: number; code?: string }[];
  /** The rollups the comparison did not finish, or found wrong, with what became of them. */
  unchecked: { rollup: RollupName; why: string }[];
}

/** `--check`: one daily comparison of A to D from its start to its end, or to where it cannot go on. */
export async function checkPart(bench: Bench): Promise<Checked> {
  const { state, sizes, db } = bench;
  const live = await ensureLive(bench, CHECKED);
  const ids = new Map([...live].map(([name, { rollup }]) => [rollup.id, name]));
  // Compared from the start, whatever an earlier run stored.
  await asOwner(state.bigTenantId, (query) =>
    query(
      `update tenant.totals_rollups set checked_at = null, check_after = null, check_bucket = null,
         check_kh = null where tenant_id = $1::uuid`,
      [state.bigTenantId],
    ),
  );
  const began = Date.now();
  await sendJob(bench, TOTALS_CHECK_JOB);
  const slices = () =>
    bench.worker.checks.flatMap((c) =>
      c.slices.flatMap((s) => {
        const rollup = ids.get(s.rollup);
        return rollup ? [{ ...s, rollup }] : [];
      }),
    );
  const states = () => db.read((tx) => storedRollups(tx, { ids: [...ids.keys()] }));
  // Over when each is compared, replaced or has failed: the queue tries a failed one again hours on.
  const settled = (r: StoredRollup) =>
    r.checkedAt !== null ||
    r.state !== 'live' ||
    slices().some((s) => s.rollup === ids.get(r.id) && s.code !== undefined);
  await until(
    bench,
    sizes.checkLimitMs,
    async () => (await states()).every(settled) && bench.worker.checks.at(-1)?.ended !== 'again',
  );
  const seconds = round((Date.now() - began) / 1000);
  const unchecked = (await states())
    .filter((r) => r.checkedAt === null || r.state !== 'live')
    .map((r) => {
      const rollup = ids.get(r.id) as RollupName;
      const failed = slices().findLast((s) => s.rollup === rollup && s.code !== undefined);
      const why =
        r.state !== 'live'
          ? `${r.state} (${r.reason ?? 'no reason'})`
          : failed
            ? `a slice failed after ${failed.ms} ms (${failed.code})`
            : `not finished after ${seconds} s`;
      return { rollup, why };
    });
  return { records: membersOf(live), seconds, slices: slices(), unchecked };
}

// ---------- before and after a part ----------

type Query = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

/**
 * One change of the tenant's stored totals as the migrator, which no time limit ends. Under their
 * lock, as every write to them: the worker of a call that was killed may still be in a batch, and
 * what that commits after the deletion would belong to no rollup.
 */
async function asOwner(tenantId: string, work: (query: Query) => Promise<unknown>): Promise<void> {
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const query: Query = (text, params) => c.query(text, params);
    await lockTotals({ tenantId, query } as TenantWriteTx);
    await work(query);
    await c.query('commit');
  });
}

const TABLES = ['totals_rollup_members', 'totals_rollup_rows', 'totals_rollups'] as const;

/**
 * Removes the tenant's rollups with these hashes (without: all of them, and members and rows that
 * belong to none) and vacuums after that. Not
 * beside a scratch queue: the database is then one that tests share, and while statistics are
 * gathered the horizon of its change feed stands still for all of them.
 */
async function removeRollups(
  tenantId: string,
  schema: string | undefined,
  hashes?: readonly string[],
): Promise<number> {
  let removed = 0;
  await asOwner(tenantId, async (query) => {
    const ids = (
      await query(
        `select id::text as id from tenant.totals_rollups
          where tenant_id = $1::uuid and ($2::text[] is null or def_hash = any($2::text[]))`,
        [tenantId, hashes ?? null],
      )
    ).map((r) => r.id);
    removed = ids.length;
    for (const table of TABLES) {
      const column = table === 'totals_rollups' ? 'id' : 'rollup_id';
      await query(
        `delete from tenant.${table}
          where tenant_id = $1::uuid and ($2::uuid[] is null or ${column} = any($2::uuid[]))`,
        [tenantId, hashes ? ids : null],
      );
    }
  });
  if ((removed > 0 || !hashes) && schema === undefined) await vacuum();
  return removed;
}

const vacuum = () =>
  withConn('migrator', 'tenant', async (c) => {
    for (const table of TABLES) await c.query(`vacuum (analyze) tenant.${table}`);
  });

/** Queue jobs a stopped worker left: one marked as running would hold the tenant's place for minutes. */
const removeJobs = (tenantId: string, schema = 'pgboss') =>
  withConn('migrator', 'tenant', (c) =>
    c.query(`delete from ${schema}.job where data ->> 'tenantId' = $1`, [tenantId]),
  );

/** `clean`: leaves the data set as `pnpm kpi:k3` knows it. */
export async function clean(state: PerfState, schema?: string): Promise<number> {
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.tenant_overrides where tenant_id = $1::uuid', [
      state.bigTenantId,
    ]),
  );
  await removeJobs(state.bigTenantId, schema);
  return removeRollups(state.bigTenantId, schema);
}

/** Runs `work` with the features on, a worker and the queue, and ends the worker whatever happens. */
export async function withBench<T>(
  state: PerfState,
  options: BenchOptions,
  work: (bench: Bench) => Promise<T>,
): Promise<T> {
  const { schema, sizes } = options;
  const at = schema === undefined ? {} : { schema };
  for (const key of ['core', 'totals.rollups']) await grantTenantFeature(state.bigTenantId, key);
  await removeJobs(state.bigTenantId, schema);
  const queue = await openQueue(at);
  try {
    const own = await spawnWorker({ state, ...at });
    try {
      const bench: Bench = {
        state,
        db: getTenantDb(state.bigTenantId, 'client'),
        defs: rollupDefs(state),
        worker: own,
        queue,
        sizes: { ...SIZES, ...sizes },
      };
      // No schedule on a scratch queue: the loop is started here.
      if (schema !== undefined) await sendJob(bench, TOTALS_SYNC_JOB);
      return await work(bench);
    } finally {
      await own.stop();
    }
  } finally {
    await queue.close({ timeoutMs: 1000 });
  }
}

/** The parts by name, in the order they are measured. What each removes first is not there yet. */
export const PARTS: Record<
  string,
  { fresh?: readonly RollupName[]; run(bench: Bench, tables: readonly string[]): Promise<object> }
> = {
  'build.A': { fresh: ['A'], run: (b) => buildPart(b, 'A') },
  'build.B': { fresh: ['B'], run: (b) => buildPart(b, 'B') },
  'build.C': { fresh: ['C'], run: (b) => buildPart(b, 'C') },
  together: { fresh: ANSWERING, run: togetherPart },
  answers: { run: answersPart },
  'lag.steady': { run: (b) => lagPart(b, 'steady') },
  'lag.rebuild': { run: (b) => lagPart(b, 'rebuild') },
  'lag.burst': { run: (b) => lagPart(b, 'burst') },
  check: { run: checkPart },
};

/** Measures one part. */
export async function runPart(
  state: PerfState,
  name: string,
  options: BenchOptions = {},
  tables: readonly string[] = [],
): Promise<object> {
  const part = PARTS[name];
  if (!part) throw new Refused(`there is no part "${name}"`);
  const defs = rollupDefs(state);
  if (part.fresh) {
    await removeRollups(
      state.bigTenantId,
      options.schema,
      part.fresh.map((n) => defs[n].defHash),
    );
  }
  return withBench(state, options, (bench) => part.run(bench, tables));
}

/** The data set, when it is complete, split and indexed; the tables that hold the big tenant. */
async function dataSet(): Promise<{ state: PerfState; tables: string[] }> {
  const state = await readMarker();
  if (!state) throw new Refused('the data set is not seeded (no marker row in erp_perf)');
  // Every record of the seed has an entry for each indexed field, so a missing record shows here.
  const readiness = await indexReadiness(state);
  const reason = notMeasuredReason(false, readiness);
  if (reason) throw new Refused(reason);
  return { state, tables: readiness.tables };
}

async function main(mode: string | undefined, argument: string | undefined): Promise<void> {
  if (mode === 'worker') return worker(JSON.parse(argument ?? '{}'));
  endWithParent(() => process.exit(1));
  usePerfEnv();
  if (mode === 'clean') {
    const state = await readMarker();
    console.log(`kpi:totals: ${state ? await clean(state) : 0} rollups removed`);
  } else if (mode === 'ready') {
    const { state } = await dataSet();
    say(READY_LINE, {
      marker: `${state.bigTenantId} ${state.typeId} ${state.seededAt}`,
      records: state.bigRecords,
    });
  } else if (mode === 'part') {
    const { state, tables } = await dataSet();
    say(RESULT_LINE, await runPart(state, argument ?? '', {}, tables));
  } else throw new Refused(`there is no mode "${mode}"`);
  process.exit(0);
}

if (isMain(import.meta.url)) {
  main(process.argv[2], process.argv[3]).catch((e: unknown) => {
    // The reason is written into files, and the message of a database error can quote a value.
    const why = e instanceof Refused ? e.message : `it failed (${codeOf(e)})`;
    console.log(`${REFUSED_LINE}${why}`);
    if (!(e instanceof Refused)) console.error(e);
    process.exit(1);
  });
}
