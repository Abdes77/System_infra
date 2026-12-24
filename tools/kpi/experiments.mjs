// `node tools/kpi/experiments.mjs [--only KTB1,KTB2] [--part <name>] [--gate]`: what the engine for
// tests with real visitors promises (design part 43), measured on its real code (tracks TAB1, TAB2).
//
//  - KTB1, a unit never changes its version and splits are as even as chance: (a) 1,000,000 units of
//    200 tests are drawn at random moments of three stages with growing shares and asked again with
//    their stage after the last one, 10,000 of them through the database; (b) the splits of 1,000
//    tests with random shares and at least 5,000 units each against a chi-square at 0.001.
//  - KTB2, no unit is lost, doubled or changed: 1,000 histories. In each, two processes at once note
//    20 to 60 units of one test, many of them both at the same moment, while its shares grow and
//    visitors become persons; in 300 one of the two is killed with SIGKILL in a call. What a process
//    acknowledged is compared with the rows, which this process reads itself.
//  - KTB2 --part results (reading KTB2-results), no result is counted twice or lost: 1,000 histories. In
//    each, two processes at once measure slices of 10 to 20 of the 20 to 200 units of one test and keep
//    its verdicts, while a stage begins and a second source hands totals in; results come late, never, or
//    after the kind refused; in 300 one of the two is killed with SIGKILL in a slice. The totals are
//    compared with this process's own count of the planted results. A run without `--part` leaves it out.
//  - KTB10, what companies paid is right to the minor unit: tools/kpi/revenue.mjs with its own database
//    and deadline. `--histories <n>` hands the number on, and then nothing is recorded.
//
// The work is done by child processes (tools/kpi/experiments-child.ts) with NODE_ENV=test, because
// the gates of the engine open only in a software test. Database `erp_experiments_kpi` and no other:
// dropped and created at the start (so one a killed run left goes too), dropped at the end, after a
// failure, on SIGINT and on SIGTERM.
//
// `KTB_SEED` repeats the random choices of a run; the ids of `newId()` and the moments at which the
// machine runs two processes stay its own. Readings go to autobuild/kpi.json and docs/KPI_LOG.md
// (step from `KTB_STEP`). One that broke or was cut off at the deadline (1,000 s for both together;
// `KTB_DEADLINE_S` can only shorten it) is `value: null, pass: false`. Exit: 1 when a measurement
// broke or the database was not dropped; with `--gate` also 1 when a target is missed; else 0.
//
// `--fault overwrite|early-ack` (KTB2 only) plants a fault that KTB2 must find in 200 histories:
// exit 0 when it was found, 1 when not; no reading is recorded. `--fault two-transactions|no-comparison`
// does the same for the part `results`, whose run stops at the first history that broke. Histories that
// broke are written to .tmp/kpi-experiments/history-<n>.json.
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
import { measureKtb10, TARGET as REVENUE_TARGET, argsOf as revenueArgs } from './revenue.mjs';

export const DATABASE = 'erp_experiments_kpi';
export const DEADLINE_S = 1000;
export const FAULTS = ['overwrite', 'early-ack'];

export const KTB1_SIZE = { tests: 200, units: 1_000_000, asked: 10_000, splits: 1000, least: 5000 };
export const KTB1_MAX_FAILED = 5;
export const KTB2_SIZE = { histories: 1000, kills: 200, units: 20_000, raced: 1000 };
/** What a run of the part `results` must hold at least, or it says nothing. */
export const RESULTS_SIZE = {
  histories: 1000,
  kills: 200,
  // Of these kills: a kill before the write leaves nothing half done.
  writing: 100,
  overlapped: 1000,
  results: 200_000,
  late: 1000,
  missing: 1000,
  refusals: 100,
};
/** The kills inside a slice without which a planted fault that was not found says nothing. */
export const FAULT_KILLS = 40;
const FAULT_HISTORIES = 200;
const AT_ONCE = 4;
const SPARE_CHILDREN = 3;

/**
 * One entry per KPI: its target, the names `--part` takes, and what measures it. `step`: whose reading it is
 * when `KTB_STEP` says nothing. `apart`: it has a database, a deadline and seeds of its own.
 */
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
    parts: ['results'],
    measure: measureKtb2,
  },
  KTB10: {
    target: REVENUE_TARGET,
    parts: [],
    step: 'TAB2S10b',
    apart: true,
    measure: ({ histories }) =>
      measureKtb10(revenueArgs(histories === undefined ? [] : ['--histories', String(histories)])),
  },
};

/** The parts that are a reading of their own, under `<KPI>-<part>`. */
export const PART_KPIS = {
  'KTB2-results': {
    target: '0 results counted twice or lost in 1,000 histories with killed ticks and two at once',
    faults: ['two-transactions', 'no-comparison'],
    step: 'TAB2S10c',
    measure: measureResults,
  },
};
const rowOf = (id) => KPIS[id] ?? PART_KPIS[id];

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
      histories: { type: 'string' },
      gate: { type: 'boolean', default: false },
    },
  });
  const { only, part = null, fault = null, histories, gate } = values;
  const all = Object.keys(KPIS);
  const asked = only === undefined ? all : only.split(',').map((id) => id.trim().toUpperCase());
  const unknown = asked.filter((id) => !all.includes(id));
  if (unknown.length > 0) throw new Error(`--only takes ${all.join(', ')}; got "${only}"`);
  const kpis = all.filter((id) => asked.includes(id));
  if (part !== null && !(kpis.length === 1 && KPIS[kpis[0]].parts.includes(part))) {
    throw new Error(`${kpis.join(' and ')} has no part "${part}"`);
  }
  const faults = part === null ? FAULTS : (PART_KPIS[`${kpis[0]}-${part}`]?.faults ?? []);
  if (fault !== null && !(faults.includes(fault) && kpis.join() === 'KTB2')) {
    const more = part === null ? '' : ` --part ${part}`;
    throw new Error(
      `--fault takes ${faults.join(' or ')}, with --only KTB2${more}; got "${fault}"`,
    );
  }
  if (histories === undefined) return { kpis, part, fault, gate };
  if (kpis.join() !== 'KTB10') throw new Error('--histories goes with --only KTB10');
  return { kpis, part, fault, gate, histories: revenueArgs(['--histories', histories]).histories };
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

/** KTB2-results of the sums over its histories. The value is the number of results that broke. */
export function resultsReading(sum) {
  mustReach('KTB2-results', { ...sum, kills: sum.inside }, RESULTS_SIZE);
  const value = sum.twice + sum.lost + sum.wrong;
  return { value, pass: value === 0, detail: resultsDetail(sum) };
}

const resultsDetail = (sum) =>
  `${n(sum.twice)} counted twice, ${n(sum.lost)} lost, ${n(sum.wrong)} otherwise wrong in ` +
  `${n(sum.histories)} histories (${n(sum.broken)} broken); ${n(sum.results)} results of ` +
  `${n(sum.units)} units compared, ${n(sum.missing)} of them never came and ${n(sum.late)} came after ` +
  `they were asked for in vain; ${n(sum.slices)} slices ended, ${n(sum.overlapped)} of them had read a ` +
  `unit that a slice of the other process held at the same time, ${n(sum.beaten)} moved fewer units ` +
  `than they had read, ${n(sum.refusals)} were refused by the kind; ${n(sum.verdicts)} verdicts, ` +
  `${n(sum.handed)} totals handed in; ${n(sum.kills)} kills, one inside a slice in ${n(sum.inside)} ` +
  `histories (${n(sum.reading)} while it read, ${n(sum.asking)} while it asked the kind, ` +
  `${n(sum.writing)} while it wrote), ${n(sum.unheard)} results stored by slices whose end nobody heard`;

const FIGURES = ['n', 'sum', 'squares', 'hits'];

/** The totals that `values` add up to, counted here and nowhere else; `null` is a value that never came. */
function totalOf(values) {
  const total = { n: 0, sum: 0, squares: 0, hits: 0 };
  for (const value of values) {
    const y = value ?? 0;
    total.n += 1;
    total.sum += y;
    total.squares += y * y;
    if (y !== 0) total.hits += 1;
  }
  return total;
}

/**
 * What is wrong with the figures of one history. `units`, `results` and `goals` are what was planted, `handed`
 * the rows of the newest message of the second source; `totals` and `stored` (the rows of the units) what the
 * database holds at the end, `told` what the report says. Every total is counted anew from what was planted.
 */
export function judgeResults({ goals, units, results, handed, totals, stored, told }) {
  const counted = units.filter((unit) => unit.counted);
  const found = { results: 0, missing: 0, twice: 0, lost: 0, wrong: 0, problems: [] };
  const fault = (what, count, problem) => {
    found[what] += count;
    found.problems.push(`${problem} (${what})`);
  };
  const place = (row) => `${row.source} ${row.goal} ${row.stage} ${row.version}`;
  const wanted = new Map(handed.map((row) => [place({ ...row, source: 'other' }), row]));

  for (const { stage, version, group } of groupsOf(counted)) {
    for (const goal of goals) {
      const values = group.map(({ unit }) => results[goal.key][unit].value);
      const came = values.filter((value) => value !== null);
      found.results += values.length;
      found.missing += values.length - came.length;
      const want = (key, list) => {
        // No row stands for no unit.
        if (list.length === 0) return;
        wanted.set(place({ source: 'units', goal: key, stage, version }), totalOf(list));
      };
      want(
        `${goal.key}:missing`,
        values.filter((value) => value === null),
      );
      if (goal.measure !== 'amount') want(goal.key, came);
      else {
        const cutAt = (cap) => came.map((value) => Math.min(value, cap));
        want(goal.key, cutAt(goal.capMinor));
        want(`${goal.key}:uncut`, cutAt(goal.uncutCapMinor));
      }
    }
  }

  const have = new Map(totals.map((row) => [place(row), row]));
  if (have.size !== totals.length)
    fault('wrong', totals.length - have.size, 'a total stands twice');
  for (const key of new Set([...wanted.keys(), ...have.keys()])) {
    const want = wanted.get(key) ?? totalOf([]);
    const is = have.get(key) ?? totalOf([]);
    const say = `${key}: ${JSON.stringify(is)}, planted ${JSON.stringify(want)}`;
    if (is.n > want.n) fault('twice', is.n - want.n, say);
    else if (is.n < want.n) fault('lost', want.n - is.n, say);
    else if (FIGURES.some((figure) => is[figure] !== want[figure])) fault('wrong', 1, say);
  }

  const rows = new Map(stored.map((row) => [row.unit, row]));
  if (stored.length !== units.length) {
    fault('wrong', Math.abs(stored.length - units.length), `${stored.length} units are stored`);
  }
  for (const { unit, version, stage, counted: counts } of units) {
    const row = rows.get(unit);
    const done = counts ? goals.length : 0;
    if (!row || row.version !== version || row.stage !== stage || row.counted !== counts) {
      fault('wrong', 1, `${unit} is stored as ${JSON.stringify(row)}`);
    } else if (row.done > done) {
      fault('twice', row.done - done, `${unit}: ${row.done} goals are settled, not ${done}`);
    } else if (row.done < done) {
      fault('lost', done - row.done, `${unit}: ${row.done} goals are settled, not ${done}`);
    } else if (counts && row.due !== null) {
      fault('wrong', 1, `${unit} still waits, though all its goals are settled`);
    }
  }

  // The report adds the sources up and counts the results that never came.
  const { key: winner } = goals.find((goal) => goal.role === 'winner');
  const isSame = (is, want, what) => {
    if ((is ?? 0) !== want) fault('wrong', 1, `the report says ${what} ${is}, planted ${want}`);
  };
  const unitsOf = (keys, version) =>
    [...wanted]
      .filter(([key]) => keys.some((k) => key.startsWith(k)) && key.endsWith(version))
      .reduce((sum, [, row]) => sum + row.n, 0);
  for (const version of new Set(units.map((unit) => unit.version))) {
    const want = unitsOf([`units ${winner} `, `other ${winner} `], ` ${version}`);
    isSame(told.units[version], want, `units of ${version}`);
  }
  for (const { key } of goals) {
    isSame(told.missing[key], unitsOf([`units ${key}:missing `], ''), `missing for ${key}`);
  }
  return found;
}

/** The units of each stage and version. */
function groupsOf(units) {
  const groups = Map.groupBy(units, ({ stage, version }) => `${stage} ${version}`);
  return [...groups.values()].map((group) => ({
    stage: group[0].stage,
    version: group[0].version,
    group,
  }));
}

/**
 * How many of the slices that ended had read a unit in common with a slice of the other process, for the same
 * goal, at the same time: both were in it (`from` to `to`), and in one round a unit is due for a goal only
 * until a slice has written it, so the later of the two had read before the earlier one had written.
 */
export function overlappedOf(slices) {
  const meets = (x, y) =>
    x.side !== y.side &&
    x.round === y.round &&
    x.goal === y.goal &&
    x.from < y.to &&
    y.from < x.to &&
    x.units.some((unit) => y.units.includes(unit));
  return slices.filter((x) => slices.some((y) => meets(x, y))).length;
}

/** The results that came, but only after a slice of an earlier round had asked for them. */
export function lateOf(slices, results) {
  const rounds = new Map();
  for (const { round, goal, units } of slices) {
    for (const unit of units) {
      if (results[goal][unit].value === null) continue;
      const key = `${goal} ${unit}`;
      rounds.set(key, (rounds.get(key) ?? new Set()).add(round));
    }
  }
  return [...rounds.values()].filter((asked) => asked.size > 1).length;
}

/** The number and the value of an answer (the words after `DONE` or `FAIL`), or null for half a line. */
export function answerOf([no, ...words]) {
  try {
    return { no: Number(no), value: JSON.parse(words.join(' ')) };
  } catch {
    return null;
  }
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
  // A `|` or a new line would end the cell or the row.
  const detail = String(entry.detail).replaceAll('|', '/').replaceAll('\n', ' ');
  return `| ${date} | ${step} | ${id} | ${entry.value ?? 'no reading'}: ${detail} | ${verdict[kpiVerdict(entry)]}; tools/kpi/experiments.mjs, ${extra} |`;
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
  /** What the slice it is in, or was in last, asked its kind for, and whether it was answered. */
  asked = null;
  answered = false;
  killed = false;
  onCall = () => {};
  onAnswered = () => {};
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
      this.asked = null;
      this.answered = false;
      this.onCall();
    } else if (word === 'ASKED') this.asked = { goal: rest[0], units: rest.slice(1) };
    else if (word === 'ANSWERED') {
      this.answered = true;
      this.onAnswered();
    } else if (word === 'ACK') {
      this.acks.push({ unit: rest[0], version: rest[1], stage: Number(rest[2]) });
    } else if (word === 'NONE') this.none.push(rest[0]);
    else if (word === 'DONE' || word === 'FAIL') {
      const answer = answerOf(rest);
      if (answer === null) {
        // Cut off by the kill: its end was not heard. Of any other child it is an error of the run.
        if (!this.killed) this.#break(new Error(`a child process said half a line: ${word}`));
        return;
      }
      const { no, value } = answer;
      if (this.calling === no) this.calling = null;
      const asked = this.#settle(no);
      if (word === 'DONE') asked?.resolve({ value });
      else asked?.reject(new Error(value));
    } else console.log(`  [${this.proc.pid}] ${line}`);
  }

  /** Every open call fails: nobody knows whose answer was lost. */
  #break(error) {
    const open = [...this.#asked.values()];
    this.#asked.clear();
    for (const { reject } of open) reject(error);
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

/** Kills `child` `ms` from now, to a part of a millisecond; answers whether it was inside a call. */
async function killAfter(child, ms) {
  const at = performance.now() + ms;
  while (performance.now() < at) await nextTurn();
  return child.kill();
}

/** Ready children, with some more than are used: a start costs seconds. */
class Pool {
  #ready = [];
  #warm;
  /** `warm`: a call every child gets first, before anyone waits for it. */
  constructor(size, warm = null) {
    this.#warm = warm;
    for (let i = 0; i < size; i += 1) this.#more();
  }
  #more() {
    const child = new Child();
    if (this.#warm) child.ready = child.ready.then(() => child.get(this.#warm).then(() => child));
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
    const killSoon = () => killAfter(child, plan.kill.at * usual.of(home));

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
  if (fault) return { found: sum.broken > 0, detail: ktb2Detail(sum) };
  return ktb2Reading(sum);
}

/** Writes the first broken histories down, so that a fault of the engine can be followed. */
function keepBroken(index, history, count) {
  if (count > 5) return;
  const { lost, doubled, changed } = history.found;
  const what = `lost ${lost.length}, doubled ${doubled.length}, two versions ${changed.length}`;
  writeHistory('KTB2', index, history, what);
}

function writeHistory(id, index, history, what) {
  const dir = join(repoRoot, '.tmp', 'kpi-experiments');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `history-${index}.json`);
  writeFileSync(file, `${JSON.stringify(history, null, 1)}\n`);
  log(`${id}: history ${index}: ${what}: ${file}`);
}

// ---------------------------------------------------------------------------------------------
// KTB2, part results.

/** The totals of a test and the rows of its units, as they stand in the tables. */
async function figuresOf(sql, { testId, tenantId }) {
  const totals = `select goal, stage, version, source, n::float8 as n, sum::float8 as sum,
    squares::float8 as squares, hits::float8 as hits`;
  const units = 'select unit, version, stage, counted, goals_done as done, due_at::text as due';
  if (tenantId === null) {
    return {
      totals: await sql.unsafe(
        `${totals} from platform.experiment_totals where test_id = $1::uuid`,
        [testId],
      ),
      stored: await sql.unsafe(`${units} from platform.experiment_units where test_id = $1::uuid`, [
        testId,
      ]),
    };
  }
  return sql.begin(async (tx) => {
    await tx`select set_config('app.tenant_id', ${tenantId}, true)`;
    const where = 'where tenant_id = $1::uuid and test_id = $2::uuid';
    return {
      totals: await tx.unsafe(`${totals} from tenant.experiment_totals ${where}`, [
        tenantId,
        testId,
      ]),
      stored: await tx.unsafe(`${units} from tenant.experiment_units ${where}`, [tenantId, testId]),
    };
  });
}

/**
 * After so many slices of one side a round ends in any case; 200 units and three goals need 60 at most. So an
 * engine that never comes to an end is found by its figures and not waited for.
 */
const MOST_SLICES = 300;

/** Runs one history of results; answers what was planted, what is stored, and what the two processes did. */
async function runResults({ keeper, pool, usual, sql, seed, index, fault }) {
  const plan = await keeper.get('plant', { seed, index });
  const { testId, tenantId, results, rounds, middle, size, pauses, refusal, kill } = plan;
  const test = { testId, tenantId };
  const home = tenantId === null ? 'platform' : 'tenant';
  const meeting = new Meeting();
  const slices = [];
  const seen = {
    beaten: 0,
    refusals: 0,
    verdicts: 0,
    settled: 0,
    kills: 0,
    inside: 0,
    reading: 0,
    asking: 0,
    writing: 0,
  };

  /** What comes from outside in a round, while both processes measure. */
  const happens = async (round) => {
    if (round === middle) {
      const units = plan.units.filter((unit) => unit.stage === 2);
      await keeper.get('grown', { ...test, shares: plan.shares[1], now: rounds[round], units });
    }
    const puts = plan.puts.filter((put) => put.round === round);
    await Promise.all(
      puts.map(({ seq, rows }) => keeper.get('put', { ...test, source: 'other', seq, rows })),
    );
  };
  let outside = Promise.resolve();

  const runSide = async (side) => {
    const join = async () => {
      const child = await pool.take();
      await child.ask('know', { ...test, results, fault });
      return child;
    };
    let child = await join();
    let killing = null;
    let begun = 0;

    /** After a kill: counts it, and goes on with another child. */
    const replace = async () => {
      seen.kills += 1;
      if (await killing) {
        seen.inside += 1;
        seen[child.answered ? 'writing' : child.asked ? 'asking' : 'reading'] += 1;
      } else {
        // A kill that came between two slices proves nothing: the next slice gets another one.
        killing = null;
      }
      pool.give(child);
      child = await join();
    };

    /** One slice; null when the child was killed before its end was heard. */
    const slice = async (round) => {
      const mayKill = kill?.side === side && begun >= kill.after && killing === null;
      let from = 0;
      let wrote = 0;
      child.onCall = () => {
        from = performance.now();
        if (mayKill && !kill.inWrite) killing = killAfter(child, kill.at * usual.slice.of(home));
      };
      child.onAnswered = () => {
        wrote = performance.now();
        if (mayKill && kill.inWrite) killing = killAfter(child, kill.at * usual.write.of(home));
      };
      const answer = await child.ask('slice', {
        now: rounds[round],
        size,
        refuse: refusal?.round === round ? refusal.goal : null,
        pause: pauses[begun % pauses.length],
      });
      begun += 1;
      if (answer === null) return null;
      const { refused, asked, settled, postponed } = answer.value;
      if (refused) {
        seen.refusals += 1;
        return { ends: true };
      }
      const to = performance.now();
      const moved = settled + postponed;
      seen.settled += settled;
      if (asked > 0) {
        usual.slice.see(home, to - from);
        usual.write.see(home, to - wrote);
        slices.push({ side, round, ...child.asked, from, to });
        if (moved < asked) seen.beaten += 1;
      }
      return { ends: asked === 0 };
    };

    for (const round of rounds.keys()) {
      await meeting.arrive(side, round);
      if (side === 0) {
        outside = outside.then(() => happens(round));
        outside.catch(() => {});
      }
      // All that came from outside is there when the last round begins to measure.
      if (round === rounds.length - 1) await outside;
      for (let turn = 0; turn < MOST_SLICES; turn += 1) {
        if ((turn + side) % 3 === 0) {
          const kept = await child.ask('verdict', { now: rounds[round] });
          if (kept) seen.verdicts += 1;
        }
        const done = await slice(round);
        if (child.killed) await replace();
        if (done?.ends) break;
      }
    }
    // The kill may come after the last slice.
    await killing;
    if (child.killed) await replace();
    pool.give(child);
  };

  await Promise.all([runSide(0), runSide(1)]);
  const told = await keeper.get('told', { ...test, now: rounds.at(-1) });
  const { totals, stored } = await figuresOf(sql, test);
  const handed = plan.puts.find((put) => put.seq === 3).rows;
  return { ...plan, handed, slices, seen, told, totals: [...totals], stored: [...stored] };
}

async function measureResults({ seed, fault }) {
  const histories = fault ? FAULT_HISTORIES : RESULTS_SIZE.histories;
  const sum = {};
  const add = (more) => {
    for (const [what, count] of Object.entries(more)) sum[what] = (sum[what] ?? 0) + count;
  };
  const sql = postgres(env.MIGRATOR_PLATFORM_DATABASE_URL, { max: AT_ONCE, onnotice: () => {} });
  try {
    const keeper = await new Child().ready;
    const pool = new Pool(2 * AT_ONCE + SPARE_CHILDREN, 'warm');
    const usual = { slice: new Usual(), write: new Usual() };
    let next = 0;
    const slot = async () => {
      while (next < histories && !crew.closed && !(fault && sum.broken > 0)) {
        const index = next;
        next += 1;
        const history = await runResults({ keeper, pool, usual, sql, seed, index, fault });
        const { problems, ...found } = judgeResults(history);
        const { slices, seen, units, results, puts } = history;
        const { settled, ...did } = seen;
        const isBroken = problems.length > 0;
        add({
          histories: 1,
          broken: isBroken ? 1 : 0,
          units: units.length,
          handed: puts.length,
          slices: slices.length,
          overlapped: overlappedOf(slices),
          late: lateOf(slices, results),
          // Of a history that broke it would say nothing.
          unheard: isBroken ? 0 : found.results - settled,
          ...found,
          ...did,
        });
        if (isBroken && sum.broken <= 5) {
          const what = `seed ${seed}: ${problems.length} problems, ${problems[0]}`;
          writeHistory('KTB2-results', index, { seed, fault, problems, ...history }, what);
        }
        if (sum.histories % 100 === 0) {
          log(
            `KTB2-results: ${sum.histories} histories, ${sum.broken} broken, ${sum.inside} kills inside`,
          );
        }
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, slot));
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
  }
  if (!fault) return resultsReading(sum);
  if (sum.broken === 0) mustReach('KTB2-results', { kills: sum.inside }, { kills: FAULT_KILLS });
  return { found: sum.broken > 0, detail: resultsDetail(sum) };
}

// ---------------------------------------------------------------------------------------------
// The run.

function saveReading(id, reading, seed) {
  const { target, step, apart } = rowOf(id);
  const { entry } = record(id, { ...reading, target }, []);
  const date = new Date().toISOString().slice(0, 10);
  const line = logLine(
    date,
    process.env.KTB_STEP || step || 'TAB1S10',
    id,
    entry,
    // One that runs apart names its seeds itself.
    `${apart ? '' : `seed ${seed}, `}${since()}`,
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
  const { part, fault, histories, gate } = args;
  const kpis = part === null ? args.kpis : args.kpis.map((id) => `${id}-${part}`);
  const seed = process.env.KTB_SEED ? Number(process.env.KTB_SEED) : randomInt(2 ** 31);
  if (!Number.isSafeInteger(seed)) throw new Error('KTB_SEED must be a whole number');
  let limit = Math.min(DEADLINE_S, Number(process.env.KTB_DEADLINE_S) || DEADLINE_S) * 1000;
  const left = () => limit - (performance.now() - started);
  env = experimentsEnv();
  /** A measurement that runs apart now stops its own children and drops its own database at a signal. */
  let isApart = false;

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      stopAll();
      droppedAtEnd();
      if (!isApart) process.exit(1);
    });
  }

  const seeds = kpis.every((id) => rowOf(id).apart) ? 'seeds of its own' : `seed ${seed}`;
  log(`${kpis.join(', ')}${fault ? ` with the fault ${fault}` : ''}, ${seeds}`);
  const readings = {};
  let failure = null;
  let dropped = false;
  try {
    if (kpis.some((id) => !rowOf(id).apart)) await withDeadline(buildDatabase(), left());
    for (const id of kpis) {
      log(`${id}: measuring`);
      const { measure, apart } = rowOf(id);
      if (!apart) {
        readings[id] = await withDeadline(measure({ seed, fault }), left());
        continue;
      }
      const begun = performance.now();
      isApart = true;
      readings[id] = await measure({ histories });
      isApart = false;
      // Its time is not taken from the others.
      limit += performance.now() - begun;
    }
  } catch (error) {
    failure = error;
    console.error(error);
  } finally {
    stopAll();
    dropped = droppedAtEnd();
  }

  if (fault) {
    const { found, detail } = readings[kpis[0]] ?? { found: false, detail: 'measurement broke' };
    log(`fault ${fault}: ${found ? 'found' : 'NOT found'}; ${detail}`);
    process.exit(found && dropped ? 0 : 1);
  }
  const readingOf = (id) => readings[id] ?? brokenReading(failure);
  if (histories !== undefined) {
    const entries = kpis.map(readingOf);
    for (const { value, detail } of entries)
      log(`${value ?? 'no reading'}: ${detail}; not recorded`);
    process.exit(exitCodeOf(entries, gate));
  }
  const entries = kpis.map((id) => saveReading(id, readingOf(id), seed));
  process.exit(dropped ? exitCodeOf(entries, gate) : 1);
}

if (isMain(import.meta.url)) await main();
