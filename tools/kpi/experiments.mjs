// `node tools/kpi/experiments.mjs [--only KTB1,KTB2] [--part <name>] [--gate]`: what the engine for
// tests with real visitors promises (design part 43), measured on its real code (track TAB1).
//
//  - KTB1, a unit never changes its version and splits are as even as chance: (a) 1,000,000 units of
//    200 tests are drawn at random moments of three stages with growing shares and asked again with
//    their stage after the last one, 10,000 of them through the database; (b) the splits of 1,000
//    tests with random shares and at least 5,000 units each against a chi-square at 0.001.
//  - KTB2, no unit is lost, doubled or changed: 1,000 histories. In each, two processes at once note
//    20 to 60 units of one test, many of them both at the same moment, while its shares grow and
//    visitors become persons; in 300 one of the two is killed with SIGKILL in a call. What a process
//    acknowledged is compared with the rows, which this process reads itself.
//
// The work is done by child processes (tools/kpi/experiments-child.ts) with NODE_ENV=test, so that a
// stand-in kind the engine refuses is an error and not left out. Its tests pass the real start and
// stage gates. Database `erp_experiments_kpi` and no other: dropped and created at the start (so one
// a killed run left goes too), dropped at the end, after a failure, on SIGINT and on SIGTERM.
//
// `KTB_SEED` repeats the random choices of a run; the ids of `newId()` and the moments at which the
// machine runs two processes stay its own. Readings go to autobuild/kpi.json and docs/KPI_LOG.md
// (step from `KTB_STEP`). One that broke or was cut off at the deadline (1,000 s for both together;
// `KTB_DEADLINE_S` can only shorten it) is `value: null, pass: false`. Exit: 1 when a measurement
// broke or the database was not dropped; with `--gate` also 1 when a target is missed; else 0.
//
// `--fault overwrite|early-ack` (KTB2 only) plants a fault that KTB2 must find in 200 histories:
// exit 0 when it was found, 1 when not; no reading is recorded. Histories that broke are written to
// .tmp/kpi-experiments/history-<n>.json.
import { spawn } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createInterface } from 'node:readline';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { parseArgs as parseOptions } from 'node:util';
import postgres from 'postgres';
import { psql } from '../db/lib.mjs';
import { logRow } from './k3.mjs';
import { isMain, kpiVerdict, record, repoRoot } from './lib.mjs';
import { brokenReading, exitCodeOf, limitsEnv } from './limits.mjs';

export const DATABASE = 'erp_experiments_kpi';
export const DEADLINE_S = 1000;
export const FAULTS = ['overwrite', 'early-ack'];

export const KTB1_SIZE = { tests: 200, units: 1_000_000, asked: 10_000, splits: 1000, least: 5000 };
export const KTB1_MAX_FAILED = 5;
export const KTB2_SIZE = { histories: 1000, kills: 200, units: 20_000, raced: 1000 };
const FAULT_HISTORIES = 200;
const AT_ONCE = 4;
const SPARE_CHILDREN = 3;

/** One entry per KPI: its target, the names `--part` takes, and what measures it. */
export const KPIS = {
  KTB1: {
    target:
      '0 of 1,000,000 units change; at most 5 of 1,000 tests fail a chi-square at 0.001 (random shares, >= 5,000 units each)',
    parts: [],
    measure: measureKtb1,
  },
  KTB2: {
    target:
      '0 lost, 0 doubled, 0 with two versions in 1,000 histories of two processes at once, >= 200 of them with a kill inside a call',
    parts: [],
    measure: measureKtb2,
  },
};

// ---------------------------------------------------------------------------------------------
// Pure parts (tools/kpi/test/experiments.test.ts).

const n = (value) => value.toLocaleString('en-US');

/** What to run; an unknown option, KPI, part or fault throws. */
export function parseArgs(argv = process.argv.slice(2)) {
  const { values } = parseOptions({
    args: argv,
    options: {
      only: { type: 'string' },
      part: { type: 'string' },
      fault: { type: 'string' },
      gate: { type: 'boolean', default: false },
    },
  });
  const { only, part = null, fault = null, gate } = values;
  const all = Object.keys(KPIS);
  const asked = only === undefined ? all : only.split(',').map((id) => id.trim().toUpperCase());
  const unknown = asked.filter((id) => !all.includes(id));
  if (unknown.length > 0) throw new Error(`--only takes ${all.join(', ')}; got "${only}"`);
  const kpis = all.filter((id) => asked.includes(id));
  if (part !== null && !(kpis.length === 1 && KPIS[kpis[0]].parts.includes(part))) {
    throw new Error(`${kpis.join(' and ')} has no part "${part}"`);
  }
  if (fault !== null && !(FAULTS.includes(fault) && kpis.join() === 'KTB2')) {
    throw new Error(`--fault takes ${FAULTS.join(' or ')}, with --only KTB2; got "${fault}"`);
  }
  return { kpis, part, fault, gate };
}

/** Throws when a measurement did less than it must: a small number of errors would mean nothing. */
function mustReach(id, found, least) {
  for (const [what, count] of Object.entries(least)) {
    if (!(found[what] >= count)) {
      throw new Error(`${id}: ${what} ${n(found[what] ?? 0)}, fewer than ${n(count)}`);
    }
  }
}

/** KTB1 of what `stable` and `even` answered. The value is the number of units that changed. */
export function ktb1Reading({ stable, even }) {
  mustReach(
    'KTB1',
    {
      tests: stable.tests,
      units: stable.compared,
      asked: stable.dbCompared,
      splits: even.tests,
      least: even.fewest,
    },
    KTB1_SIZE,
  );
  mustReach(
    'KTB1',
    { 'units in a stage': Math.min(...stable.perStage) },
    { 'units in a stage': 1 },
  );
  // Else an engine that forgot the stage of a unit would pass too.
  mustReach(
    'KTB1',
    { 'units a new draw would move': stable.moved },
    { 'units a new draw would move': 1 },
  );
  const value = stable.changed + stable.dbChanged;
  return {
    value,
    pass: value === 0 && even.failed <= KTB1_MAX_FAILED,
    detail:
      `${n(stable.changed)} of ${n(stable.compared)} units of ${n(stable.tests)} tests changed ` +
      `(${stable.perStage.map(n).join(', ')} drawn in the three stages; ${n(stable.moved)} would ` +
      `get another version if drawn anew), ${n(stable.dbChanged)} of ${n(stable.dbCompared)} asked ` +
      `through the database; ${n(even.failed)} of ${n(even.tests)} splits fail at 0.001 ` +
      `(at least ${n(even.fewest)} units each)`,
  };
}

/** KTB2 of the sums over its histories. The value is the number of units that broke. */
export function ktb2Reading(sum) {
  mustReach(
    'KTB2',
    { histories: sum.histories, kills: sum.inside, units: sum.compared, raced: sum.raced },
    KTB2_SIZE,
  );
  const value = sum.lost + sum.doubled + sum.changed;
  return { value, pass: value === 0, detail: ktb2Detail(sum) };
}

const ktb2Detail = (sum) =>
  `${n(sum.lost)} lost, ${n(sum.doubled)} doubled, ${n(sum.changed)} with two versions in ` +
  `${n(sum.histories)} histories (${n(sum.broken)} broken); ${n(sum.compared)} acknowledged units ` +
  `compared, ${n(sum.acks)} answers, ${n(sum.raced)} units asked by both processes at the same ` +
  `moment, ${n(sum.people)} visitors became persons, ${n(sum.grown)} new stages; ` +
  `${n(sum.kills)} kills, one inside a call in ${n(sum.inside)} histories (${n(sum.unheard)} units stored without ` +
  `an answer)`;

/**
 * What is wrong with one history, by unit. `acks`: every answer a process gave; `none`: units the
 * engine refused, though the test takes units all the time; `cut`: units of a call that was killed
 * before their answer; `rows`: what is stored at the end; `people`: the visitors who became persons.
 */
export function judge({ acks, none, cut, rows, people }) {
  const lost = new Set(none);
  const doubled = new Set();
  const changed = new Set();
  const stored = Map.groupBy(rows, (row) => row.unit);
  const answers = Map.groupBy(acks, (ack) => ack.unit);
  const what = ({ version, stage }) => `${version} ${stage}`;

  for (const [unit, heard] of answers) {
    const own = stored.get(unit) ?? [];
    if (own.length === 0) lost.add(unit);
    if (own.length > 1) doubled.add(unit);
    if (new Set([...heard, ...own].map(what)).size > 1) changed.add(unit);
  }
  // Stored by a call that was cut off before its answer: no fault, but proof of where kills land.
  // Any other row without an answer is one nobody asked for: a second row of some unit.
  const unheard = [...stored.keys()].filter((unit) => !answers.has(unit));
  const cutOff = new Set(cut);
  for (const unit of unheard) if (!cutOff.has(unit)) doubled.add(unit);
  // Whoever has a row counts exactly once: a visitor who became a person, with that person.
  const partOf = new Map(
    people.flatMap(({ visitor, person }) => [
      [visitor, person],
      [person, person],
    ]),
  );
  for (const [who, own] of Map.groupBy(rows, (row) => partOf.get(row.unit) ?? row.unit)) {
    const counted = own.filter((row) => row.counted).length;
    if (counted === 0) lost.add(who);
    if (counted > 1) doubled.add(who);
    // The person keeps the version the visitor saw.
    if (new Set(own.map(what)).size > 1) changed.add(who);
  }
  return {
    compared: answers.size,
    unheard: unheard.length,
    lost: [...lost],
    doubled: [...doubled],
    changed: [...changed],
  };
}

/** `work`, or a throw after `ms`. The caller then stops what is still running. */
export async function withDeadline(work, ms) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('stopped at the deadline')), Math.max(0, ms));
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** The test environment with every database URL pointed at the measurement's database. */
export function experimentsEnv(base = process.env) {
  const out = { ...limitsEnv(base), NODE_ENV: 'test' };
  for (const [name, value] of Object.entries(out)) {
    if (!name.includes('DATABASE_URL')) continue;
    const url = new URL(value);
    url.pathname = `/${DATABASE}`;
    out[name] = url.toString();
  }
  out.FAKE_INBOX_DIR = join('.tmp', 'kpi-experiments', 'inbox');
  out.FAKE_EGRESS_DIR = join('.tmp', 'kpi-experiments', 'egress');
  return out;
}

/** Throws unless every database URL of `env` names the measurement's own database. */
export function refuseOtherDatabases(env) {
  const urls = Object.entries(env).filter(([name]) => name.includes('DATABASE_URL'));
  const other = urls.find(([, url]) => new URL(url).pathname !== `/${DATABASE}`);
  if (other) throw new Error(`${other[0]} does not name ${DATABASE}`);
  if (urls.length === 0) throw new Error(`no database URL names ${DATABASE}`);
}

/** The KPI_LOG row of a reading. */
export function logLine(date, step, id, entry, extra) {
  const verdict = { pass: 'target met', missed: 'target missed', none: 'measurement broke' };
  return `| ${date} | ${step} | ${id} | ${entry.value ?? 'no reading'}: ${entry.detail} | ${verdict[kpiVerdict(entry)]}; tools/kpi/experiments.mjs, ${extra} |`;
}

// ---------------------------------------------------------------------------------------------
// The processes.

const CHILD_FILE = join(repoRoot, 'tools', 'kpi', 'experiments-child.ts');
const started = performance.now();
const since = () => `${((performance.now() - started) / 1000).toFixed(1)} s`;
const log = (line) => console.log(`kpi:experiments: ${line} (${since()})`);

let env = null;
/** Every process of this run; `closed` once it stops, so that nothing starts after that. */
const crew = { procs: new Set(), closed: false };

function start(args, stdio) {
  if (crew.closed) throw new Error('the run is stopping');
  const proc = spawn(process.execPath, args, { cwd: repoRoot, env, stdio });
  crew.procs.add(proc);
  proc.once('close', () => crew.procs.delete(proc));
  return proc;
}

function stopAll() {
  crew.closed = true;
  for (const proc of crew.procs) proc.kill('SIGKILL');
}

/**
 * A child that answers calls. `ask` gives its answer, or null when `kill` ended the child before
 * the answer came; any other end of a child is an error. `calling` is the call it is in, from the
 * line it prints before it asks the engine to the end of that call.
 */
class Child {
  acks = [];
  none = [];
  calling = null;
  killed = false;
  onCall = () => {};
  #asked = new Map();
  #no = 0;

  constructor() {
    this.proc = start(['--import', 'tsx', CHILD_FILE], ['pipe', 'pipe', 'inherit']);
    // The answer of a call that was sent to a killed child is `null`, not a broken pipe.
    this.proc.stdin.on('error', () => {});
    this.ready = new Promise((resolve, reject) => {
      this.#asked.set('ready', { resolve, reject });
    });
    createInterface({ input: this.proc.stdout }).on('line', (line) => this.#take(line));
    this.closed = new Promise((resolve) => {
      this.proc.once('close', (code, signal) => {
        const open = [...this.#asked.values()];
        this.#asked.clear();
        for (const { resolve: answer, reject } of open) {
          if (this.killed) answer(null);
          else reject(new Error(`a child process ended by itself (${signal ?? code})`));
        }
        resolve();
      });
    });
  }

  #take(line) {
    const [word, ...rest] = line.split(' ');
    if (word === 'READY') this.#settle('ready')?.resolve(this);
    else if (word === 'CALL') {
      this.calling = Number(rest[0]);
      this.onCall();
    } else if (word === 'ACK') {
      this.acks.push({ unit: rest[0], version: rest[1], stage: Number(rest[2]) });
    } else if (word === 'NONE') this.none.push(rest[0]);
    else if (word === 'DONE' || word === 'FAIL') {
      const no = Number(rest[0]);
      if (this.calling === no) this.calling = null;
      const value = JSON.parse(rest.slice(1).join(' '));
      const asked = this.#settle(no);
      if (word === 'DONE') asked?.resolve({ value });
      else asked?.reject(new Error(value));
    } else console.log(`  [${this.proc.pid}] ${line}`);
  }

  #settle(no) {
    const asked = this.#asked.get(no);
    this.#asked.delete(no);
    return asked;
  }

  ask(op, body) {
    if (this.killed) return Promise.resolve(null);
    this.#no += 1;
    const no = this.#no;
    return new Promise((resolve, reject) => {
      if (this.proc.exitCode !== null || this.proc.signalCode !== null) {
        reject(new Error('a child process ended by itself'));
        return;
      }
      this.#asked.set(no, { resolve, reject });
      this.proc.stdin.write(`${JSON.stringify({ no, op, ...body })}\n`);
    });
  }

  /** The value of a call to a child that is never killed. */
  async get(op, body) {
    return (await this.ask(op, body)).value;
  }

  /** SIGKILL; answers whether the child was inside a call when it died. */
  async kill() {
    this.killed = true;
    this.proc.kill('SIGKILL');
    // Everything it had printed was read by then.
    await this.closed;
    return this.calling !== null;
  }
}

/** Ready children, with some more than are used: a start costs seconds. */
class Pool {
  #ready = [];
  constructor(size) {
    for (let i = 0; i < size; i += 1) this.#more();
  }
  #more() {
    const child = new Child();
    // Asked at once, so that a child that dies unused does not end this process.
    child.ready.catch(() => {});
    this.#ready.push(child);
  }
  /** `child` back for the next history, or another one in its place. */
  give(child) {
    if (child.killed) this.#more();
    else this.#ready.push(child);
  }
  take() {
    return this.#ready.shift().ready;
  }
}

// ---------------------------------------------------------------------------------------------
// The database.

function dropDatabase() {
  psql(`drop database if exists ${DATABASE} with (force)`);
}

/**
 * The drop at the end of a run. One that fails (the server is gone) is said and answered with false:
 * thrown, it would keep the readings from being written, and the last good ones would stay.
 */
export function droppedAtEnd(drop = dropDatabase) {
  try {
    drop();
    return true;
  } catch (error) {
    console.error(`kpi:experiments: ${DATABASE} not dropped: ${error.message}`);
    return false;
  }
}

function run(file) {
  return new Promise((resolve, reject) => {
    const proc = start(['--import', 'tsx', join(repoRoot, file)], ['ignore', 'ignore', 'inherit']);
    proc.once('close', (code) => (code === 0 ? resolve() : reject(new Error(`${file} failed`))));
  });
}

async function buildDatabase() {
  await run('tools/db/ensure.mjs');
  dropDatabase();
  psql(`create database ${DATABASE} owner erp_migrator`);
  await run('packages/db/src/migrate.ts');
}

/** The fault `overwrite`: a second insert of a unit writes its own draw over the first. */
async function plantOverwrite(sql) {
  const name = 'platform_api.experiment_unit_note';
  const [{ text }] = await sql`select pg_get_functiondef(${name}::regproc) as text`;
  const clause = 'on conflict do nothing';
  // The first one is of the takeover of a visitor; the last one stores a new unit.
  const at = text.lastIndexOf(clause);
  if (at < 0) throw new Error(`${name} has no "${clause}"`);
  await sql.unsafe(
    `${text.slice(0, at)}on conflict (test_id, unit) do update set version = excluded.version,
       stage = excluded.stage, share = excluded.share${text.slice(at + clause.length)}`,
  );
}

function rowsOf(sql, { testId, tenantId }) {
  if (tenantId === null) {
    return sql`select unit, version, stage, counted from platform.experiment_units
                where test_id = ${testId}`;
  }
  return sql.begin(async (tx) => {
    await tx`select set_config('app.tenant_id', ${tenantId}, true)`;
    return tx`select unit, version, stage, counted from tenant.experiment_units
               where tenant_id = ${tenantId} and test_id = ${testId}`;
  });
}

// ---------------------------------------------------------------------------------------------
// The measurements.

async function measureKtb1({ seed }) {
  const { tests, units, asked, splits, least } = KTB1_SIZE;
  const [stable, even] = await Promise.all([
    new Child().get('stable', { seed, tests, units: units / tests, asked: asked / tests }),
    new Child().get('even', { seed: seed + 1, tests: splits, units: least }),
  ]);
  return ktb1Reading({ stable, even });
}

/** How long a call takes, per home: the moment of a kill is a part of it. */
class Usual {
  #ms = { platform: 2, tenant: 8 };
  see(home, ms) {
    this.#ms[home] += (ms - this.#ms[home]) / 20;
  }
  of(home) {
    return this.#ms[home];
  }
}

/** Two sides that wait for each other at a step both have, unless the other one is dead. */
class Meeting {
  #at = [-1, -1];
  #down = [false, false];
  #wake = [null, null];
  down(side, is) {
    this.#down[side] = is;
    if (is) this.#wake[1 - side]?.();
  }
  async arrive(side, step) {
    const other = 1 - side;
    this.#at[side] = step;
    if (this.#at[other] <= step) this.#wake[other]?.();
    if (this.#at[other] >= step || this.#down[other]) return;
    await new Promise((resolve) => {
      this.#wake[side] = resolve;
    });
    this.#wake[side] = null;
  }
}

/** Runs one history and answers what it was and what is stored. */
async function runHistory({ keeper, pool, usual, sql, seed, index, early }) {
  const plan = await keeper.get('begin', { seed, index });
  const { testId, tenantId, steps, people } = plan;
  const home = tenantId === null ? 'platform' : 'tenant';
  const meeting = new Meeting();
  const acks = [];
  const none = [];
  const cut = [];
  const acked = new Set();
  /** The units each side is asking the engine for now. */
  const inCall = [[], []];
  const seen = { raced: 0, kills: 0, inside: 0 };
  const grows = [...plan.grows];
  let growing = Promise.resolve();

  const growUpTo = (step) => {
    while (grows.length > 0 && grows[0].step <= step) {
      const { shares } = grows.shift();
      growing = growing.then(() => keeper.get('grow', { testId, tenantId, shares }));
      growing.catch(() => {});
    }
  };

  const runSide = async (side) => {
    let child = await pool.take();
    let killing = null;

    /** Kills the child at a random moment of the call it has just begun, or shortly after it. */
    const killSoon = async () => {
      const at = performance.now() + plan.kill.at * usual.of(home);
      while (performance.now() < at) await nextTurn();
      return child.kill();
    };

    /** One call, to its answer or to the kill. */
    const send = async ({ asks, fresh }, mayKill) => {
      child.acks = [];
      child.none = [];
      let begun = 0;
      child.onCall = () => {
        begun = performance.now();
        inCall[side] = asks.map((ask) => ask.unit);
        seen.raced += inCall[side].filter((unit) => inCall[1 - side].includes(unit)).length;
        if (mayKill && killing === null) killing = killSoon();
      };
      const answer = await child.ask('note', { testId, tenantId, asks, fresh, early });
      inCall[side] = [];
      if (answer) usual.see(home, performance.now() - begun);
      const heard = new Set([...child.acks.map((ack) => ack.unit), ...child.none]);
      acks.push(...child.acks);
      none.push(...child.none);
      for (const { unit } of child.acks) acked.add(unit);
      const left = asks.filter((ask) => !heard.has(ask.unit));
      if (answer && left.length > 0) throw new Error('a call ended without an answer for a unit');
      cut.push(...left.map((ask) => ask.unit));
      return left;
    };

    /** After a kill: counts it, and goes on with another child. */
    const replace = async () => {
      meeting.down(side, true);
      seen.kills += 1;
      // A kill that came between two calls proves nothing: the next call gets another one.
      if (await killing) seen.inside += 1;
      else killing = null;
      pool.give(child);
      child = await pool.take();
      meeting.down(side, false);
    };

    /** One call as its caller makes it; after a kill what was not answered may be asked again. */
    const call = async (what, mayKill) => {
      const wasKilled = child.killed;
      const left = await send(what, mayKill);
      if (!child.killed) return;
      await replace();
      // A child killed between two calls never got this one.
      if (left.length > 0 && (wasKilled || plan.kill.again)) {
        await call({ asks: left, fresh: false }, false);
      }
    };

    for (const [i, step] of steps.entries()) {
      const mine = step[side];
      growUpTo(i);
      if (mine === null) continue;
      // A visitor becomes a person after an answer for the visitor, never before.
      const first = mine.asks.filter((ask) => ask.before && !acked.has(ask.before));
      if (first.length > 0) {
        await call({ asks: first.map((ask) => ({ unit: ask.before })), fresh: mine.fresh }, false);
      }
      if (step[1 - side] !== null) await meeting.arrive(side, i);
      await call(mine, plan.kill?.side === side && plan.kill.step <= i);
    }
    // The kill may come after the last answer.
    await killing;
    if (child.killed) await replace();
    meeting.down(side, true);
    pool.give(child);
  };

  await Promise.all([runSide(0), runSide(1)]);
  await growing;
  const rows = [...(await rowsOf(sql, plan))];
  await keeper.get('end', { testId, tenantId });
  return { plan, seen, acks, none, cut, rows, people };
}

async function measureKtb2({ seed, fault }) {
  const histories = fault ? FAULT_HISTORIES : KTB2_SIZE.histories;
  const sum = {
    histories: 0,
    broken: 0,
    lost: 0,
    doubled: 0,
    changed: 0,
    compared: 0,
    unheard: 0,
    acks: 0,
    raced: 0,
    people: 0,
    grown: 0,
    kills: 0,
    inside: 0,
  };
  const sql = postgres(env.MIGRATOR_PLATFORM_DATABASE_URL, { max: AT_ONCE, onnotice: () => {} });
  try {
    if (fault === 'overwrite') await plantOverwrite(sql);
    const keeper = await new Child().ready;
    const pool = new Pool(2 * AT_ONCE + SPARE_CHILDREN);
    const usual = new Usual();
    let next = 0;
    const slot = async () => {
      while (next < histories && !crew.closed) {
        const index = next;
        next += 1;
        const early = fault === 'early-ack';
        const history = await runHistory({ keeper, pool, usual, sql, seed, index, early });
        const found = judge(history);
        sum.histories += 1;
        for (const what of ['lost', 'doubled', 'changed']) sum[what] += found[what].length;
        for (const what of ['raced', 'kills', 'inside']) sum[what] += history.seen[what];
        for (const what of ['compared', 'unheard']) sum[what] += found[what];
        sum.acks += history.acks.length;
        sum.people += history.people.length;
        sum.grown += history.plan.grows.length;
        if (found.lost.length + found.doubled.length + found.changed.length > 0) {
          sum.broken += 1;
          keepBroken(index, { seed, fault, found, ...history }, sum.broken);
        }
        if (sum.histories % 100 === 0) {
          log(`KTB2: ${sum.histories} histories, ${sum.broken} broken, ${sum.inside} kills inside`);
        }
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, slot));
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
  }
  if (fault) return sum;
  return ktb2Reading(sum);
}

/** Writes the first broken histories down, so that a fault of the engine can be followed. */
function keepBroken(index, history, count) {
  if (count > 5) return;
  const dir = join(repoRoot, '.tmp', 'kpi-experiments');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `history-${index}.json`);
  writeFileSync(file, `${JSON.stringify(history, null, 1)}\n`);
  const { lost, doubled, changed } = history.found;
  log(
    `KTB2: history ${index}: lost ${lost.length}, doubled ${doubled.length}, two versions ${changed.length}: ${file}`,
  );
}

// ---------------------------------------------------------------------------------------------
// The run.

function saveReading(id, reading, seed) {
  const { entry } = record(id, { ...reading, target: KPIS[id].target }, []);
  const date = new Date().toISOString().slice(0, 10);
  const line = logLine(
    date,
    process.env.KTB_STEP || 'TAB1S10',
    id,
    entry,
    `seed ${seed}, ${since()}`,
  );
  logRow(repoRoot, line);
  console.log(line);
  return entry;
}

async function main() {
  let args;
  try {
    args = parseArgs();
  } catch (error) {
    console.error(`kpi:experiments: ${error.message}`);
    process.exit(2);
  }
  const { kpis, part, fault, gate } = args;
  const seed = process.env.KTB_SEED ? Number(process.env.KTB_SEED) : randomInt(2 ** 31);
  if (!Number.isSafeInteger(seed)) throw new Error('KTB_SEED must be a whole number');
  const limit = Math.min(DEADLINE_S, Number(process.env.KTB_DEADLINE_S) || DEADLINE_S) * 1000;
  const left = () => limit - (performance.now() - started);
  env = experimentsEnv();

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      stopAll();
      droppedAtEnd();
      process.exit(1);
    });
  }

  log(`${kpis.join(', ')}${fault ? ` with the fault ${fault}` : ''}, seed ${seed}`);
  const readings = {};
  let failure = null;
  let dropped = false;
  try {
    await withDeadline(buildDatabase(), left());
    for (const id of kpis) {
      log(`${id}: measuring`);
      readings[id] = await withDeadline(KPIS[id].measure({ seed, part, fault }), left());
    }
  } catch (error) {
    failure = error;
    console.error(error);
  } finally {
    stopAll();
    dropped = droppedAtEnd();
  }

  if (fault) {
    const sum = readings.KTB2;
    const found = sum?.broken > 0;
    log(`fault ${fault}: ${found ? 'found' : 'NOT found'}${sum ? `; ${ktb2Detail(sum)}` : ''}`);
    process.exit(found && dropped ? 0 : 1);
  }
  const entries = kpis.map((id) => saveReading(id, readings[id] ?? brokenReading(failure), seed));
  process.exit(dropped ? exitCodeOf(entries, gate) : 1);
}

if (isMain(import.meta.url)) await main();
