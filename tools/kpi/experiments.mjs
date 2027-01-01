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
//  - KTB3, the app's normal pages do not feel the engine: a list of 50 deals and the home page of a
//    CRM workspace, without any open test and with 200 of the platform and 20 of the tenant, in
//    alternating blocks. The value is the larger ratio of the two p95; the statements of a call must
//    be the same, and the check `experiments-imports` must hold and find a planted import.
//  - KTB4 `--part ask`, asking stays fast: `openTests` and `drawUnit` with 5,000 tenants, 10,000
//    tests of tenants, 200 of the platform and 10,000,000 units. The value is the larger p95 in ms of
//    5,000 calls with the kept list of open tests and 5,000 that read it anew. `--units <n>` measures
//    a smaller set, when the machine cannot hold the full one, and records nothing.
//  - KTB4 --part tick (reading KTB4-tick), the ticks at the same size, with units that fall due as if a
//    day brought a million: 60 ticks of the fleet part `experiments`, one after the other, the clock moved
//    30 seconds each, every one timed (the value is the longest); then one hourly round of the job of
//    the tenants, run by two client workers and timed by the queue's own rows. The kinds are stand-ins whose
//    answers cost nothing; what the reading of revenue costs on top is measured beside it.
//  - KTB7, the eight rules of design 5.7 (track TAB3): 1,000 random histories of one test each, decided by
//    figures that are stored through the product's own functions, or measured by it. Two processes at once ask
//    for versions, move the test, change limits, modes and what is in use, and tick; in 300 one of them is
//    killed with SIGKILL in a call. After each step a judge that calls no product function says from the answers
//    and the rows whether a rule is broken. Histories, judge, faults and the play are in tools/kpi/experiments/.
//    `--history <n>` plays that history of `KTB_SEED` alone and `--figures given` gives the verdicts instead of
//    storing totals; neither is recorded. A broken history is written to .tmp/experiments-found/<id>.json: while
//    the product files are the same every later run ends at once with exit 1, on other code the history is
//    played 20 times first and closed when it holds. `--close-found <id> "<why>"` closes one by hand that was a
//    mistake of the harness.
//  - KTB8, how fast a version goes back (track TAB3): six processes ask for 80 tests without a break while a limit
//    refuses an act of each, half of them asked with `fresh`; then worse figures are stored for 40 winners in use, or
//    fall due and are measured, and the whole platform part ticks until the undo stands; and 200 undos leave in use
//    byte for byte what was there before. The value is the largest part of its target that anything took.
//  - KTB9, no challenger after a switch or without the database: the server and pages ask 1,000 times a second while a
//    tenant, a kind and then all are switched off, and other processes while a proxy keeps the database from them for 60
//    seconds. The value is the number of challengers that came too late. KTB8 and KTB9 are one run, side by side, by
//    the clock of the machine: it waits up to 90 seconds until other processes use less than two processors, or goes on
//    with `--force`, which the reading says. Processes, plan and judge are in tools/kpi/experiments/times-*.mjs. What
//    came too late is a finding as with KTB7: red on the same code; on other code a whole run that holds closes it.
//    `--figures given` (KTB8 alone) gives the verdicts and records nothing.
//  - KTB10, what companies paid is right to the minor unit: tools/kpi/revenue.mjs with its own database
//    and deadline. `--histories <n>` hands the number on, and then nothing is recorded.
//
// The work is done by child processes (tools/kpi/experiments-child.ts, for KTB7 experiments-guard-child.ts, for KTB8
// and KTB9 experiments-times-child.ts)
// with NODE_ENV=test, so that a stand-in kind the engine refuses is an error and not left out. Its tests
// pass the real start and stage gates. Database `erp_experiments_kpi` and no other: dropped and created at
// the start (so one a killed run left goes too), dropped at the end, after a failure, on SIGINT and on
// SIGTERM.
//
// `KTB_SEED` repeats the random choices of a run; the ids of `newId()` and the moments at which the
// machine runs two processes stay its own. Readings go to autobuild/kpi.json and docs/KPI_LOG.md
// (step from `KTB_STEP`), those of KTB3 and KTB4 with their sizes and counts to
// docs/acceptance/experiments.json too. One that broke or was cut off at the deadline (1,000 s for
// KTB1 and KTB2 together, 1,500 s for KTB3, 5,000 s for KTB4, 5,400 s for its part `tick`, 600 s for KTB7,
// 400 s for KTB8 and KTB9 together;
// `KTB_DEADLINE_S` can only shorten it) is `value: null, pass: false`. Exit: 1 when a measurement broke
// or the database was not dropped; with `--gate` also 1 when a target is missed; else 0.
//
// `--fault overwrite|early-ack` (KTB2 only) plants a fault that KTB2 must find in 200 histories:
// exit 0 when it was found, 1 when not; no reading is recorded. `--fault two-transactions|no-comparison`
// does the same for the part `results`, whose run stops at the first history that broke. Histories that
// broke are written to .tmp/kpi-experiments/history-<n>.json. `--only KTB7 --fault <name>|all` plays histories
// until its judge finds each of the twelve faults of experiments/guard-faults.mjs, `all` within 800 s.
// `--only KTB8 --fault stale-cache` and `--only KTB9 --fault stale-cache|no-valid-until` measure with a cache that lives
// 30 seconds, or with pages that go on after the last moment of their answer: exit 0 when the times show it.
import { spawn, spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statfsSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createInterface } from 'node:readline';
import { setImmediate as nextTurn, setTimeout as sleep } from 'node:timers/promises';
import { parseArgs as parseOptions } from 'node:util';
import postgres from 'postgres';
import { JSON_TYPES } from '../../packages/db/src/json-types.ts';
import { literal, psql } from '../db/lib.mjs';
import { DATABASE } from './experiments/child-tools.mjs';
import { FAULTS as GUARD_FAULTS, TIMES_FAULTS } from './experiments/guard-faults.mjs';
import { closeFinding, measureGuard, openFindings } from './experiments/guard-run.mjs';
import { measureTimes, untilQuiet } from './experiments/times-run.mjs';
import { logRow } from './k3.mjs';
import { isMain, kpiVerdict, record, repoRoot } from './lib.mjs';
import { brokenReading, exitCodeOf, limitsEnv, p95, percentile } from './limits.mjs';
import { measureKtb10, TARGET as REVENUE_TARGET, argsOf as revenueArgs } from './revenue.mjs';

export { DATABASE, refuseOtherDatabases } from './experiments/child-tools.mjs';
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
/** The least that is a reading (`calls`: timed, per state and load), and what is measured. */
export const KTB3_SIZE = {
  deals: 5000,
  platformTests: 200,
  tenantTests: 20,
  blocks: 10,
  calls: 1000,
};
const KTB3_RUN = {
  ...KTB3_SIZE,
  blocks: 40,
  calls: 100,
  counted: 3,
  tasks: 300,
  settle: 5,
  warmUp: 200,
};
export const KTB3_MAX_RATIO = 1.05;
export const KTB4_SIZE = {
  tenants: 5000,
  tenantTests: 10_000,
  platformTests: 200,
  units: 10_000_000,
};
export const KTB4_CALLS = { cachedCalls: 5000, freshCalls: 5000, tenantCalls: 1000 };
export const KTB4_MAX_MS = 10;
/** What a run of the part `tick` must hold at least at the full size, or it says nothing. */
export const TICK_COUNTS = { platformTicks: 60, verdictPasses: 5, dueUnits: 10_000 };
export const TICK_MAX = { platformMs: 2000, tenantP95Ms: 1000, roundMinutes: 15 };
const TICK_WORKERS = 2;
const TICK_EVERY_S = 30;
const TICK_PERSONS = 500;
const HOUR_S = 3600;
const DAY_S = 24 * HOUR_S;
/** Units are due 14 days after they were seen; those of the ticks fall due over 10 days. */
const DUE_AFTER_S = 14 * DAY_S;
const DUE_OVER_S = 10 * DAY_S;
/** Of 5,000 calls: visitors who become persons. */
const TAKEOVERS = 200;
const ASK_AT_ONCE = 8;
/** What a seed of the full size needs on the disk. */
const DISK_GB = 15;
const SLICE = 500_000;
const SEED_MAX_S = 3600;
const FAULT_HISTORIES = 200;
const AT_ONCE = 4;
const SPARE_CHILDREN = 3;

/**
 * One entry per KPI: its target, the names `--part` takes, what measures it, the run it belongs to
 * (those of one run share a database and a deadline) and the step a reading is written under without
 * `KTB_STEP`. `apart`: a run with a database, a deadline and seeds
 * of its own, which it stops and drops itself.
 */
export const KPIS = {
  KTB1: {
    target:
      '0 of 1,000,000 units change; at most 5 of 1,000 tests fail a chi-square at 0.001 (random shares, >= 5,000 units each)',
    parts: [],
    measure: measureKtb1,
    run: 'kept',
    step: 'TAB1S10',
  },
  KTB2: {
    target:
      '0 lost, 0 doubled, 0 with two versions in 1,000 histories of two processes at once, >= 200 of them with a kill inside a call',
    parts: ['results'],
    measure: measureKtb2,
    run: 'kept',
    step: 'TAB1S10',
  },
  KTB3: {
    target:
      'p95 of a list and of the home page with 200 open platform tests and 20 of the tenant at most 1.05 times that with none; 0 statements added; a planted import is found, none stands outside the list',
    parts: [],
    measure: measureKtb3,
    run: 'pages',
    step: 'TAB1S12',
  },
  KTB4: {
    target:
      'ask: p95 at most 10 ms with 5,000 tenants, 10,000 tenant tests, 200 open platform tests and 10,000,000 units, with the kept list and with a fresh one',
    parts: ['ask', 'tick'],
    measure: measureKtb4,
    run: 'ask',
    step: 'TAB1S12',
  },
  KTB7: {
    target:
      '0 broken in 1,000 histories with the database, two ticks at once and stored figures, >= 200 of them with a process killed inside a call; 12 of 12 planted faults found',
    parts: [],
    faults: [...Object.keys(GUARD_FAULTS), 'all'],
    measure: measureKtb7,
    run: 'guard',
    step: 'TAB3S11',
  },
  KTB8: {
    target:
      'at most 1 of its target each: touch to old version for all <= 1 s with fresh, <= 10 s for the others; worse stored figure to undo <= 5 min; 100 % in use as before after 200 undos',
    parts: [],
    faults: ['stale-cache'],
    measure: measureTogether,
    run: 'times',
    step: 'TAB3S12',
  },
  KTB9: {
    target:
      '0 challengers of >= 1,000 asks in each window later than 10 s after a switch or the loss of the database, 0 at all with fresh; every answer within 2 s',
    parts: [],
    faults: Object.keys(TIMES_FAULTS),
    measure: measureTogether,
    run: 'times',
    step: 'TAB3S12',
  },
  KTB10: {
    target: REVENUE_TARGET,
    parts: [],
    run: 'revenue',
    step: 'TAB2S10b',
    apart: true,
    measure: ({ histories }) =>
      measureKtb10(revenueArgs(histories === undefined ? [] : ['--histories', String(histories)])),
  },
};
/** The seconds each run may take, from the making of its database on. */
export const DEADLINES_S = {
  ...{ kept: 1000, pages: 1500, ask: 5000, tick: 5400, guard: 600, times: 400 },
  /** All faults of KTB7. */
  'guard-faults': 800,
};

/** The deadline of a run in seconds. `KTB_DEADLINE_S` can only shorten it. */
export const deadlineOf = (run, asked) => Math.min(DEADLINES_S[run], Number(asked) || Infinity);

/** The parts that are a reading of their own, under `<KPI>-<part>`. */
export const PART_KPIS = {
  'KTB2-results': {
    target: '0 results counted twice or lost in 1,000 histories with killed ticks and two at once',
    faults: ['two-transactions', 'no-comparison'],
    run: 'kept',
    step: 'TAB2S10c',
    measure: measureResults,
  },
  'KTB4-tick': {
    target:
      'platform tick at most 2 s; tenant tick p95 at most 1 s; one hourly round of all tenants at most 15 min with two workers',
    run: 'tick',
    step: 'TAB2S11',
    measure: measureKtb4Ticks,
  },
};
const rowOf = (id) => KPIS[id] ?? PART_KPIS[id];

// ---------------------------------------------------------------------------------------------
// Pure parts (tools/kpi/test/experiments.test.ts).

const n = (value) => value.toLocaleString('en-US');

/** What to run; an unknown option, KPI, part or fault throws. */
export function parseArgs(argv = process.argv.slice(2)) {
  const { values, positionals } = parseOptions({
    args: argv,
    options: {
      only: { type: 'string' },
      part: { type: 'string' },
      fault: { type: 'string' },
      histories: { type: 'string' },
      units: { type: 'string' },
      history: { type: 'string' },
      figures: { type: 'string' },
      'close-found': { type: 'string' },
      gate: { type: 'boolean', default: false },
      force: { type: 'boolean', default: false },
    },
    allowPositionals: true,
  });
  const closing = values['close-found'];
  if (positionals.length !== (closing === undefined ? 0 : 1)) {
    throw new Error(
      closing === undefined
        ? `unknown argument "${positionals[0]}"`
        : '--close-found takes the id of a finding and the reason, in quotes',
    );
  }
  if (closing !== undefined) return { closing, why: positionals[0] };
  const { only, part = null, fault = null, histories, gate } = values;
  const all = Object.keys(KPIS);
  const asked = only === undefined ? all : only.split(',').map((id) => id.trim().toUpperCase());
  const unknown = asked.filter((id) => !all.includes(id));
  if (unknown.length > 0) throw new Error(`--only takes ${all.join(', ')}; got "${only}"`);
  const kpis = all.filter((id) => asked.includes(id));
  if (part !== null && !(kpis.length === 1 && KPIS[kpis[0]].parts.includes(part))) {
    throw new Error(`${kpis.join(' and ')} has no part "${part}"`);
  }
  const guard = guardArgs(values, kpis);
  const own = PART_KPIS[`${kpis[0]}-${part}`]?.faults;
  const faults = own ?? FAULTS;
  // Those of a KPI that has its own ones, which are planted in the sources as a child loads them.
  const planted = kpis.length === 1 ? KPIS[kpis[0]].faults : undefined;
  if (fault !== null && planted) {
    if (!planted.includes(fault)) {
      throw new Error(`--fault takes ${planted.join(', ')} with --only ${kpis[0]}; got "${fault}"`);
    }
  } else if (fault !== null && !(faults.includes(fault) && kpis.join() === 'KTB2')) {
    const more = own ? ` --part ${part}` : '';
    throw new Error(
      `--fault takes ${faults.join(' or ')}, with --only KTB2${more}; got "${fault}"`,
    );
  }
  const units = values.units === undefined ? null : Number(values.units);
  const { platformTests, units: full } = KTB4_SIZE;
  if (
    units !== null &&
    !(kpis.join() === 'KTB4' && units > 0 && units < full && units % platformTests === 0)
  ) {
    throw new Error(
      `--units takes a multiple of ${platformTests} below ${n(full)}, with --only KTB4; got "${values.units}"`,
    );
  }
  if (histories === undefined) return { kpis, part, fault, units, gate, ...guard };
  if (kpis.join() !== 'KTB10') throw new Error('--histories goes with --only KTB10');
  const { histories: count } = revenueArgs(['--histories', histories]);
  return { kpis, part, fault, units, gate, histories: count };
}

/** The KPIs of TAB3 that are measured side by side by the clock of the machine. */
const TIMED = ['KTB8', 'KTB9'];

/** One history of KTB7; whether the figures of KTB7 or KTB8 are stored; a run of KTB8 and KTB9 on a busy machine. */
function guardArgs({ history, figures, force }, kpis) {
  if (force && !kpis.every((id) => TIMED.includes(id))) {
    throw new Error('--force goes with --only KTB8, KTB9 or both');
  }
  if (history === undefined && figures === undefined) return force ? { force } : {};
  const isTimed = history === undefined && kpis.join() === 'KTB8';
  if (kpis.join() !== 'KTB7' && !isTimed) {
    throw new Error('--history goes with --only KTB7, --figures with --only KTB7 or --only KTB8');
  }
  const index = Number(history ?? 0);
  if (!/^\d+$/.test(history ?? '0') || !Number.isSafeInteger(index)) {
    throw new Error(`--history takes the number of a history; got "${history}"`);
  }
  if (!['stored', 'given'].includes(figures ?? 'stored')) {
    throw new Error(`--figures takes stored or given; got "${figures}"`);
  }
  return {
    ...(history === undefined ? {} : { history: index }),
    ...(figures === undefined ? {} : { figures }),
    ...(force ? { force } : {}),
  };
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

/** Rounded up, so that no reading looks better than it was. */
const upTo = (value, digits) => Math.ceil(value * 10 ** digits - 1e-9) / 10 ** digits;
const inMs = (value) => `${value.toFixed(2)} ms`;

/** How many statements most of the counted calls sent (`sent`: calls by number of statements). */
const usual = (sent) => Number(Object.entries(sent).sort((x, y) => y[1] - x[1])[0]?.[0]);
/**
 * KTB3 of what `pages` answered and of the import check. The value is the larger ratio of the two
 * p95. The statements are those most lists and most home pages sent, together: now and then one sends
 * more, when something that is kept for 30 seconds is read again. A statement that only came with
 * open tests, however seldom, is added to theirs, so an engine asked once in ten seconds shows.
 */
export function ktb3Reading({ size, none, open, homeCalls, plantedImportFound, importsOutside }) {
  const loads = ['list', 'home'];
  mustReach(
    'KTB3',
    {
      deals: size.deals,
      // As a request could see them at both ends of every block, not only as they were seeded.
      platformTests: Math.min(size.platformTests, ...open.platformTests),
      tenantTests: Math.min(size.tenantTests, ...open.tenantTests),
      blocks: size.blocks,
      calls: Math.min(...[none, open].flatMap(({ ms }) => loads.map((load) => ms[load].length))),
    },
    KTB3_SIZE,
  );
  if (Math.max(...none.platformTests, ...none.tenantTests) > 0) {
    throw new Error('KTB3: the state without tests had an open test');
  }

  const at = (state, load) => p95(state.ms[load]);
  const ratio = (load) => at(open, load) / at(none, load);
  const added = open.texts.filter((text) => !none.texts.includes(text));
  const statements = (state) => usual(state.sent.list) + usual(state.sent.home);
  const counts = {
    listCallsNone: none.ms.list.length,
    listCallsOpen: open.ms.list.length,
    homeCallsNone: none.ms.home.length,
    homeCallsOpen: open.ms.home.length,
    statementsNone: statements(none),
    statementsOpen: statements(open) + added.length,
    plantedImportFound,
    importsOutside,
  };
  const value = upTo(Math.max(...loads.map(ratio)), 4);
  const per = (load) =>
    `${load} ${ratio(load).toFixed(4)} (p95 ${inMs(at(open, load))} with, ${inMs(at(none, load))} ` +
    `without; p50 ${inMs(percentile(open.ms[load], 0.5))} and ${inMs(percentile(none.ms[load], 0.5))}; ` +
    `${(open.timed[load] / open.ms[load].length).toFixed(2)} and ${(none.timed[load] / none.ms[load].length).toFixed(2)} statements a timed call)`;
  return {
    value,
    pass:
      value <= KTB3_MAX_RATIO &&
      counts.statementsNone === counts.statementsOpen &&
      plantedImportFound === true &&
      importsOutside === 0,
    size,
    counts,
    detail:
      `${loads.map(per).join(', ')}; ${counts.statementsNone} statements for a list and a home page ` +
      `(${homeCalls} requests) without open tests, ${counts.statementsOpen} with ` +
      `(${added.length} that came only then${added.map((text) => `: ${text.replace(/[\s|]+/g, ' ').slice(0, 80)}`).join('')}); ` +
      `${n(size.deals)} deals, ${size.platformTests} platform tests, ${size.tenantTests} of the ` +
      `tenant, ${size.blocks} blocks, ${n(none.ms.list.length)} calls per state and load; ` +
      `${importsOutside} imports outside the list, a planted one ${plantedImportFound ? 'found' : 'NOT found'}`,
  };
}

/** KTB4 `ask` of what `ask` answered. The value is the larger p95 of the two ways to ask. */
export function ktb4Reading(
  { size, cached, fresh, tenant, lists, seed, plan },
  wanted = KTB4_SIZE,
) {
  const counts = {
    cachedCalls: cached.length,
    freshCalls: fresh.length,
    tenantCalls: tenant.length,
    tenantP95Ms: upTo(p95(tenant), 2),
  };
  mustReach('KTB4', { ...size, ...counts }, { ...wanted, ...KTB4_CALLS });
  const value = upTo(Math.max(p95(cached), p95(fresh)), 2);
  const of = (ms) =>
    `p95 ${inMs(p95(ms))} (p50 ${inMs(percentile(ms, 0.5))}, longest ${inMs(Math.max(...ms))})`;
  return {
    value,
    pass: value <= KTB4_MAX_MS,
    size,
    counts,
    detail:
      `ask, ${ASK_AT_ONCE} at a time: kept list ${of(cached)}, fresh list ${of(fresh)}, of which the ` +
      `list alone p95 ${inMs(p95(lists.fresh))}; a tenant's tests ${of(tenant)}; ` +
      `${n(size.tenants)} tenants, ${n(size.tenantTests)} tenant tests, ${size.platformTests} open ` +
      `platform tests, ${n(size.units)} units (${seed}); ${plan}`,
  };
}

/** The longest time of each step among these ticks. */
function longestSteps(ticks) {
  const longest = {};
  for (const { steps } of ticks) {
    for (const [name, { ms }] of Object.entries(steps)) {
      longest[name] = Math.max(longest[name] ?? 0, ms);
    }
  }
  return longest;
}
const stepsText = (steps) =>
  Object.entries(steps)
    .map(([name, ms]) => `${name} ${Math.round(ms)}`)
    .join(', ');

/**
 * How the passes of verdicts went over the ticks. `looks`: where the cursor of the step stood after each tick
 * (null: nowhere yet); `tests`: the ids of the open tests. A pass looks at the tests in the order of their ids up
 * to its position, and at all that are left when it is done. `lengths`: the ticks from the first to the last of
 * each pass that came to its end; `gap`: the most ticks from one look at a test to the next one at the same test.
 */
export function passesOf(looks, tests) {
  const ids = [...tests].sort();
  const seen = new Map();
  const lengths = [];
  let gap = 0;
  let from = 0;
  let was = null;
  for (const [tick, at] of looks.entries()) {
    const goesOn = at?.start === was?.start;
    if (!at || (goesOn && was.done)) continue;
    if (!goesOn) from = tick;
    const after = goesOn ? was.after : null;
    for (const id of ids) {
      if (after !== null && id <= after) continue;
      if (!at.done && (at.after === null || id > at.after)) break;
      gap = Math.max(gap, tick - (seen.get(id) ?? tick));
      seen.set(id, tick);
    }
    if (at.done) lengths.push(tick - from + 1);
    was = at;
  }
  return { lengths, gap };
}

/**
 * How the watch went round the open tests. `watched`: after each tick the test it looked at last (null: it looked at
 * all of them) and how many looks went well; it goes on behind that one, in the order of the ids, and with the first
 * after the last. `first`: the ticks until every test was looked at once, null when some never was. `longest`: the
 * most ticks from the begin or from one look at a test to its next one, or to the end.
 */
export function watchRoundsOf(watched, tests) {
  const ids = [...tests].sort();
  const last = new Map(ids.map((id) => [id, -1]));
  let first = null;
  let longest = 0;
  let at = 0;
  for (const [tick, { after, units }] of watched.entries()) {
    if (units > 0 || after === null) {
      const end = after === null ? at : (ids.indexOf(after) + 1) % ids.length;
      const looks =
        after === null ? ids.length : (end - at + ids.length) % ids.length || ids.length;
      for (let i = 0; i < looks; i += 1) {
        const id = ids[(at + i) % ids.length];
        longest = Math.max(longest, tick - last.get(id));
        last.set(id, tick);
      }
      at = end;
    }
    if (first === null && ![...last.values()].includes(-1)) first = tick + 1;
  }
  const open = watched.length - 1 - Math.min(...last.values());
  return { first, longest: Math.max(longest, open) };
}

/**
 * KTB4-tick. The value is the longest of all timed ticks of the platform. `platform` and `tenant`: what the
 * tables of each home say `before` and `after`. Every unit a tick says it moved on must stand as settled
 * and be in the totals exactly once, and the round must have settled what was due and judged every test:
 * else something else was timed.
 */
export function ktb4TickReading(
  { size, ticks, passes, looks, watched, tests, platform, tenant, round, revenue, seed, count },
  wanted = KTB4_SIZE,
) {
  const moved = ticks.reduce((sum, { steps }) => sum + (steps['due-units']?.units ?? 0), 0);
  const settled = platform.after.settled - platform.before.settled;
  const counted = platform.after.counted - platform.before.counted;
  if (settled !== moved || counted !== moved) {
    throw new Error(
      `KTB4: the ticks say ${n(moved)} units, ${n(settled)} are settled and ${n(counted)} counted`,
    );
  }
  const ofTenants = tenant.after.settled - tenant.before.settled;
  const countedThere = tenant.after.counted - tenant.before.counted;
  if (tenant.after.due > 0 || ofTenants !== tenant.before.due || countedThere !== ofTenants) {
    throw new Error(
      `KTB4: of ${n(tenant.before.due)} due units of the tenants ${n(ofTenants)} are settled and ${n(countedThere)} counted`,
    );
  }
  const times = ticks.map(({ ms }) => ms);
  const counts = {
    platformTicks: ticks.length,
    verdictPasses: passes,
    dueUnits: settled,
    tenantTicks: round.tenants,
    platformMaxMs: upTo(Math.max(...times), 2),
    tenantP95Ms: upTo(p95(round.ms), 2),
    roundMinutes: upTo(round.minutes, 2),
    workers: round.workers,
  };
  mustReach(
    'KTB4',
    { ...size, ...counts, judged: platform.after.judged, 'judged of tenants': tenant.after.judged },
    {
      ...wanted,
      ...TICK_COUNTS,
      // A smaller set has as many less due.
      dueUnits: Math.floor((TICK_COUNTS.dueUnits * wanted.units) / KTB4_SIZE.units),
      tenantTicks: wanted.tenants,
      judged: wanted.platformTests,
      'judged of tenants': wanted.tenantTests,
    },
  );
  const value = counts.platformMaxMs;
  const of = (ms) => `p50 ${inMs(percentile(ms, 0.5))}, p95 ${inMs(p95(ms))}`;
  const at = times.indexOf(Math.max(...times));
  const others = times.filter((_, i) => i !== at);
  const stopped = ticks.filter((tick) => tick.stopped).length;
  const { lengths, gap } = passesOf(looks, tests);
  const watch = watchRoundsOf(watched, tests);
  const { platformMs, tenantP95Ms, roundMinutes } = TICK_MAX;
  return {
    value,
    pass:
      value <= platformMs &&
      counts.tenantP95Ms <= tenantP95Ms &&
      counts.roundMinutes <= roundMinutes &&
      counts.workers === TICK_WORKERS,
    size,
    counts,
    detail:
      `tick, in ms: the longest of ${ticks.length} platform ticks 30 s apart is tick ${at + 1} ` +
      `(${stepsText(longestSteps([ticks[at]]))}); all of them ${of(times)}, the second longest ` +
      `${inMs(Math.max(...others))}; ` +
      `longest of each step in ms: ${stepsText(longestSteps(ticks))}; ticks their budget stopped: ` +
      `${stopped}; ${n(settled)} units settled and in the totals once, ${n(platform.after.due)} left due; ` +
      `${passes} passes of verdicts, the first over ${lengths[0]} ticks, the longest over ` +
      `${Math.max(...lengths)}, at most ${gap * TICK_EVERY_S} s between two looks at the same test; ` +
      `${count}; the watch looked at every open test within its first ${watch.first ?? 'none of the'} ticks, ` +
      `and never left one alone for longer than ${watch.longest} ticks, by its cursor; a tenant's tick ${of(round.ms)}, longest ${inMs(Math.max(...round.ms))}, ` +
      `${n(round.ms.length)} runs for ${n(round.tenants)} tenants, ${n(ofTenants)} units settled; the ` +
      `round ${counts.roundMinutes} min with ${round.workers} workers; ${n(size.tenants)} tenants, ` +
      `${n(size.tenantTests)} tenant tests, ${size.platformTests} open platform tests, ${n(size.units)} ` +
      `units (${seed}); the kinds are stand-ins whose answers cost nothing: a real reading of revenue ` +
      `takes ${inMs(revenue.ms)} for ${revenue.persons} persons on top`,
  };
}

/** The GB a seed of `units` needs, and why it is not begun with `free` GB; null: there is room. */
export function noRoom(free, units = KTB4_SIZE.units) {
  const needed = Math.max(1, Math.ceil((DISK_GB * units) / KTB4_SIZE.units));
  if (free >= needed) return null;
  // Rounded down: 14.96 is not "15.0 GB free, 15 GB needed".
  return `KTB4 not measured: ${Math.floor(free * 10) / 10} GB free, ${needed} GB needed`;
}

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

/** Every database URL of `from` with this port of this machine instead of its server. */
export function throughPort(from, port) {
  const urls = Object.entries(from).filter(([name]) => name.includes('DATABASE_URL'));
  return Object.fromEntries(
    urls.map(([name, value]) => {
      const url = new URL(value);
      url.hostname = '127.0.0.1';
      url.port = String(port);
      return [name, url.toString()];
    }),
  );
}

/** The KPI_LOG row of a reading. */
export function logLine(date, step, id, entry, extra) {
  // A `|` or a new line would end the cell or the row.
  const detail = String(entry.detail).replaceAll('|', '/').replaceAll('\n', ' ');
  const verdict = {
    pass: 'target met',
    missed: 'target missed',
    none: detail.includes('not measured') ? 'not measured' : 'measurement broke',
  };
  return `| ${date} | ${step} | ${id} | ${entry.value ?? 'no reading'}: ${detail} | ${verdict[kpiVerdict(entry)]}; tools/kpi/experiments.mjs, ${extra} |`;
}

// ---------------------------------------------------------------------------------------------
// The processes.

const STATEMENTS_FILE = join(repoRoot, 'tools', 'kpi', 'experiments-statements.mjs');
const CHILD_FILE = join(repoRoot, 'tools', 'kpi', 'experiments-child.ts');
const started = performance.now();
const since = () => `${((performance.now() - started) / 1000).toFixed(1)} s`;
const log = (line) => console.log(`kpi:experiments: ${line} (${since()})`);

let env = null;
/**
 * Every process of this run; `closed` once it stops, so that nothing starts after that. `apart`: the run
 * that is on stops its own processes, drops its own database and ends the program at a signal.
 */
const crew = { procs: new Set(), closed: false, apart: false };

function start(args, stdio, more = {}) {
  if (crew.closed) throw new Error('the run is stopping');
  const proc = spawn(process.execPath, args, { cwd: repoRoot, env: { ...env, ...more }, stdio });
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
  /** KTB7: the kind has written what is in use; the answer to one of the acts of a call. */
  onPut = () => {};
  onTold = () => {};
  #asked = new Map();
  #no = 0;

  /**
   * `load`: a module loaded before the program, `first`: those loaded before `loader`, which reads TypeScript (null:
   * the program needs none). `file`: the program. `name`: that of its connections in the database. `port`: that of a
   * proxy through which alone it reaches the database.
   */
  constructor({ load, first = [], loader = 'tsx', file = CHILD_FILE, name, port } = {}) {
    const all = [...first, loader, load].filter(Boolean);
    const loaded = all.flatMap((one) => ['--import', one]);
    this.name = name;
    const more = { ...(name ? { PGAPPNAME: name } : {}), ...(port ? throughPort(env, port) : {}) };
    this.proc = start([...loaded, file], ['pipe', 'pipe', 'inherit'], more);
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
    } else if (word === 'PUT') this.onPut();
    else if (word === 'TOLD') this.#told(rest);
    else if (word === 'ACK') {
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

  /** `TOLD <no> <i> <json>`; one that the kill cut off was not told. */
  #told([, i, ...words]) {
    const told = answerOf([i, ...words]);
    if (told) this.onTold(told.no, told.value);
    else if (!this.killed) this.#break(new Error('a child process said half a line: TOLD'));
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
      this.proc.stdin.write(`${JSON.stringify({ ...body, no, op })}\n`);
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
  #make;
  #isStack;
  /**
   * `warm`: a call every child gets first, before anyone waits for it. `make`: starts one. `isStack`: the child that
   * came back last goes first, so that the spare ones hold no connections; else each has its turn.
   */
  constructor(size, { warm = null, make = () => new Child(), isStack = false } = {}) {
    this.#warm = warm;
    this.#make = make;
    this.#isStack = isStack;
    for (let i = 0; i < size; i += 1) this.#more();
  }
  #more() {
    const child = this.#make();
    if (this.#warm) child.ready = child.ready.then(() => child.get(this.#warm).then(() => child));
    // Asked at once, so that a child that dies unused does not end this process.
    child.ready.catch(() => {});
    if (this.#isStack) this.#ready.unshift(child);
    else this.#ready.push(child);
  }
  /** `child` back for the next history, or another one in its place. */
  give(child) {
    if (child.killed) this.#more();
    else this.#ready.push(child);
  }
  take() {
    return (this.#isStack ? this.#ready.pop() : this.#ready.shift()).ready;
  }
  /** Stops the children that wait here. */
  async end() {
    await Promise.all(this.#ready.splice(0).map((child) => child.kill()));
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

/** The lines of the check `experiments-imports` for a repository: imports outside its list. */
export function importsOutside(root) {
  const check = join(repoRoot, 'tools', 'checks', 'experiments-imports.mjs');
  const { status, stderr } = spawnSync(process.execPath, [check, root], { encoding: 'utf8' });
  if (status === 0) return [];
  const found = stderr.split('\n').filter((line) => line.startsWith('  '));
  if (status !== 1 || found.length === 0) throw new Error(`experiments-imports broke: ${stderr}`);
  return found;
}

/** Whether the check finds an import of the engine planted in a page's procedure, in a copy. */
export function findsPlantedImport(root = repoRoot) {
  const file = 'packages/server/src/procedures/records.ts';
  const dir = join(repoRoot, '.tmp', 'kpi-experiments');
  mkdirSync(dir, { recursive: true });
  const copy = mkdtempSync(join(dir, 'planted-'));
  try {
    for (const folder of ['apps', 'packages']) {
      cpSync(join(root, folder), join(copy, folder), {
        recursive: true,
        filter: (path) => !['node_modules', 'dist', '.turbo'].includes(basename(path)),
      });
    }
    appendFileSync(join(copy, file), "\nimport { openTests } from '../experiments/open.ts';\n");
    return importsOutside(copy).filter((line) => line.includes(`${file}:`)).length === 1;
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

async function measureKtb3({ seed }) {
  const outside = importsOutside(repoRoot);
  for (const line of outside) log(`KTB3: import outside the list:${line}`);
  const plantedImportFound = findsPlantedImport();
  const child = new Child({ load: STATEMENTS_FILE });
  const found = await child.get('pages', { seed, ...KTB3_RUN });
  return ktb3Reading({ ...found, plantedImportFound, importsOutside: outside.length });
}

/** Free GB on the disk of the database's files. */
function freeDisk() {
  const { bavail, bsize } = statfsSync(psql('show data_directory'));
  return (bavail * bsize) / 1024 ** 3;
}

/**
 * Writes `units` units, as many for each test, in slices of at most 500,000 rows and one transaction
 * each. Half are visitors, half persons, all seen in the `over` seconds after `seenFrom` and due 14
 * days later. Answers about 20,000 of them, chosen while they are written, so that the timed calls
 * ask for rows nobody has read again to find them.
 */
async function seedUnits(sql, tests, units, { seenFrom, over }) {
  const from = performance.now();
  const each = units / tests.length;
  const slice = Math.max(1, Math.floor(SLICE / each));
  const known = [];
  for (let i = 0; i < tests.length; i += slice) {
    if (performance.now() - from > SEED_MAX_S * 1000) {
      throw new Error(`not measured: ${n(i * each)} of ${n(units)} units after ${SEED_MAX_S} s`);
    }
    const rows = await sql.begin(async (tx) => {
      await tx`set local synchronous_commit = off`;
      return tx`
        with added as (
          insert into platform.experiment_units
            (test_id, unit, version, stage, share, user_id, seen_at, due_at)
          select u.test_id, case when u.person then 'user:' else 'visitor:' end || u.id,
                 case when u.first then 'a' else 'b' end, 1, 5000,
                 case when u.person then u.id end, u.seen_at, u.seen_at + interval '336 hours'
            from (select t.id as test_id, gen_random_uuid() as id, random() < 0.5 as person,
                         random() < 0.5 as first,
                         ${seenFrom}::timestamptz + random() * ${over}::float8 * interval '1 second' as seen_at
                    from unnest(${tests.slice(i, i + slice)}::uuid[]) t(id)
                   cross join generate_series(1, ${each}::int)) u
          returning test_id, unit, version
        )
        select test_id as "testId", unit, version from added where random() < ${20_000 / units}`;
    });
    known.push(...rows);
    const done = Math.min(units, (i + slice) * each);
    log(`KTB4: ${n(done)} of ${n(units)} units`);
  }
  await sql`analyze platform.experiment_units`;
  await sql`analyze platform.experiments`;
  await sql`analyze platform.experiment_index`;
  return { known, seconds: (performance.now() - from) / 1000 };
}

/** What the database holds, by count; as its superuser, who sees the rows of every tenant. */
function countSet() {
  const count = (from) => Number(psql(`select count(*) from ${from}`, { db: DATABASE }));
  const open = `where state in ('running', 'waits', 'watching')`;
  return {
    tenants: count('platform.tenants'),
    // A test without its index row is not a whole one.
    tenantTests: Math.min(
      count(`tenant.experiments ${open}`),
      count(`platform.experiment_index ${open}`),
    ),
    platformTests: count(`platform.experiments ${open}`),
    units: count('platform.experiment_units'),
  };
}

/** How the database read the units, by the answer of an `explain (analyze, buffers, format json)`. */
function scanOf([row]) {
  const [{ Plan: plan, 'Execution Time': ms }] = row['QUERY PLAN'];
  let scan = plan;
  while (scan.Plans) scan = scan.Plans[0];
  const pages = plan['Shared Hit Blocks'] + plan['Shared Read Blocks'];
  const by = `${scan['Node Type']} on ${scan['Index Name'] ?? 'no index'}`;
  return { by, pages, ms, fetches: scan['Heap Fetches'] };
}

/** How the database looks a unit up. */
async function planOf(sql, { testId, unit }) {
  const { by, pages, ms } = scanOf(
    await sql`
      explain (analyze, buffers, format json)
      select version, stage from platform.experiment_units
       where test_id = ${testId} and unit = ${unit}`,
  );
  return `one unit is found by ${by}, ${pages} pages, ${ms} ms`;
}

/** How the database counts the units of a test as a verdict needs them, and how many rows it read in the table. */
async function countPlanOf(sql, testId) {
  const { by, pages, ms, fetches } = scanOf(
    await sql`
      explain (analyze, buffers, format json)
      select stage, goals_done, count(*), count(due_at), min(seen_at), max(seen_at)
        from platform.experiment_units
       where test_id = ${testId} and counted group by stage, goals_done`,
  );
  return `${by} (${n(pages)} pages, ${n(fetches ?? 0)} heap fetches, ${ms} ms)`;
}

/**
 * Seeds the set of KTB4 and counts it in the database, then hands it to `work`: nothing is timed on a set
 * that is too small. A reading of null when the disk has no room for it. `start`: the moment the ticks
 * begin at, for a set they work on; without it the units were all seen in the last hour.
 */
async function onSeededSet({ units, start }, work) {
  const wanted = { ...KTB4_SIZE, units: units ?? KTB4_SIZE.units };
  const refused = noRoom(freeDisk(), wanted.units);
  if (refused) return { value: null, pass: false, detail: refused };

  const { tests, tenants } = await new Child().get('plant', {
    tenants: wanted.tenants,
    perTenant: wanted.tenantTests / wanted.tenants,
    platformTests: wanted.platformTests,
    ...(start ? { start: start.toISOString() } : {}),
  });
  psql('analyze tenant.experiments, tenant.experiment_units', { db: DATABASE });
  log(`KTB4: ${n(tenants.length)} tenants and ${n(tests.length)} platform tests stand`);
  const before = (at, seconds) => new Date(at - seconds * 1000);
  const seen = start
    ? { seenFrom: before(start, DUE_AFTER_S), over: DUE_OVER_S }
    : { seenFrom: before(Date.now(), HOUR_S), over: HOUR_S };
  const sql = postgres(env.MIGRATOR_PLATFORM_DATABASE_URL, {
    max: 1,
    onnotice: () => {},
    types: JSON_TYPES,
  });
  try {
    const { known, seconds } = await seedUnits(sql, tests, wanted.units, seen);
    const size = countSet();
    const [{ bytes }] = await sql`
      select pg_total_relation_size('platform.experiment_units')::float8 as bytes`;
    const seeded = `${(bytes / 1024 ** 3).toFixed(2)} GB with indexes, written in ${Math.round(seconds)} s`;
    log(`KTB4: ${n(size.units)} units, ${seeded}, ${freeDisk().toFixed(1)} GB of disk free`);
    mustReach('KTB4', size, wanted);
    return await work({ sql, wanted, tests, tenants, known, size, seeded });
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
  }
}

async function measureKtb4({ seed, units }) {
  return onSeededSet({ units }, async ({ sql, wanted, tests, tenants, known, size, seeded }) => {
    const { cachedCalls, freshCalls, tenantCalls } = KTB4_CALLS;
    const times = await new Child().get('ask', {
      seed,
      tests,
      known,
      cachedCalls,
      freshCalls,
      takeovers: TAKEOVERS,
      tenants,
      tenantCalls,
      atOnce: ASK_AT_ONCE,
    });
    return ktb4Reading({ size, ...times, seed: seeded, plan: await planOf(sql, known[0]) }, wanted);
  });
}

/**
 * What the tables of a home say, as the database's superuser, who sees the rows of every tenant: units
 * that were settled, units in the totals, units due at `now` and tests with a verdict.
 */
function figuresIn(schema, now) {
  const text = `select jsonb_build_object(
    'settled', (select count(*) from ${schema}.experiment_units where goals_done > 0),
    'due', (select count(*) from ${schema}.experiment_units
             where counted and due_at <= ${literal(now.toISOString())}::timestamptz),
    'counted', (select coalesce(sum(n), 0) from ${schema}.experiment_totals),
    'judged', (select count(distinct test_id) from ${schema}.experiment_events where event = 'verdict'))`;
  return JSON.parse(psql(text, { db: DATABASE }));
}

/**
 * Lets the work that the seed left to the database come to its end, before the first tick and never between two:
 * its daemons that vacuum, and the write of all changed pages, which would else go on under the ticks and keep
 * their commits waiting for the disk. Answers what that took.
 */
async function afterSeed(sql) {
  const from = performance.now();
  for (;;) {
    const [{ busy }] = await sql`
      select count(*)::int as busy from pg_stat_activity
       where backend_type = 'autovacuum worker' and datname = ${DATABASE}`;
    if (busy === 0) break;
    await sleep(500);
  }
  psql('checkpoint');
  return `${((performance.now() - from) / 1000).toFixed(1)} s`;
}

/**
 * One hourly round of the tenants' job by `TICK_WORKERS` client workers: from the claim of the schedule to
 * the end of its last run, and each run from its fetch to its end, all by the rows and the clock of the
 * queue. A run that failed or was tried again breaks the measurement: its first time is gone.
 */
async function tenantRound(sql, tenants) {
  const workers = Array.from({ length: TICK_WORKERS }, () => new Child());
  const [{ schedule }] = await Promise.all(workers.map((worker) => worker.get('work')));
  for (let looks = 1; ; looks += 1) {
    const [now] = await sql`
      select count(distinct data ->> 'tenantId') filter (where state = 'completed')::int as tenants,
             count(*) filter (where state in ('created', 'retry', 'active'))::int as open,
             count(*) filter (where state in ('failed', 'cancelled') or retry_count > 0)::int as failed
        from pgboss.job where name = 'automation' and data ->> 'job' = ${schedule}`;
    if (now.failed > 0) throw new Error(`KTB4: ${now.failed} runs of the tenants' job failed`);
    if (now.tenants >= tenants && now.open === 0) break;
    if (looks % 15 === 0) log(`KTB4: the job ran for ${n(now.tenants)} of ${n(tenants)} tenants`);
    await sleep(2000);
  }
  const [round] = await sql`
    select count(distinct j.data ->> 'tenantId')::int as tenants,
           array_agg(extract(epoch from j.completed_on - j.started_on)::float8 * 1000) as ms,
           extract(epoch from max(j.completed_on)
             - (s.next_run_at - make_interval(secs => s.every_seconds)))::float8 / 60 as minutes,
           (select count(*)::int from jobs.workers) as workers
      from pgboss.job j join jobs.schedules s on s.name = j.data ->> 'job'
     where j.name = 'automation' and s.name = ${schedule}
     group by s.next_run_at, s.every_seconds`;
  return round;
}

async function measureKtb4Ticks({ units }) {
  const start = new Date();
  return onSeededSet({ units, start }, async ({ sql, wanted, tests, size, seeded }) => {
    // The rows of the seed are minutes old, those of a real set are not: the daemon that vacuums by itself has
    // been there, or comes in the middle of the ticks, as it likes. So it is done once here, and never between
    // two ticks.
    const counted = [`right after the seed by ${await countPlanOf(sql, tests[0])}`];
    const from = performance.now();
    await sql`vacuum (analyze) platform.experiment_units`;
    const vacuumed = `${((performance.now() - from) / 1000).toFixed(1)} s`;
    counted.push(`after the vacuum by ${await countPlanOf(sql, tests[0])}`);
    log(
      `KTB4: the units of one test are counted ${counted.join(', ')}; the vacuum took ${vacuumed}`,
    );
    const tenant = { before: figuresIn('tenant', start) };
    const platform = { before: figuresIn('platform', start) };
    const settled = await afterSeed(sql);
    log(`KTB4: the database wrote out what the seed left, and its daemons ended, in ${settled}`);
    const child = new Child();
    const count = TICK_COUNTS.platformTicks;
    const { ticks, passes, looks, watched } = await child.get('ticks', {
      start: start.toISOString(),
      count,
    });
    counted.push(`after the ticks by ${await countPlanOf(sql, tests[0])}`);
    platform.after = figuresIn('platform', new Date(start.getTime() + count * 30_000));
    const revenue = await child.get('revenue', {
      persons: TICK_PERSONS,
      companies: wanted.tenants,
    });
    await child.kill();
    log(`KTB4: ${count} platform ticks measured, the round of the tenants begins`);
    const round = await tenantRound(sql, wanted.tenants);
    tenant.after = figuresIn('tenant', start);
    return ktb4TickReading(
      {
        size,
        ticks,
        passes,
        looks,
        watched,
        tests,
        platform,
        tenant,
        round,
        revenue,
        seed: seeded,
        count:
          `one vacuum (analyze) of the units by the harness between the seed and the ticks (${vacuumed}), ` +
          `then the end of its vacuum daemons and one checkpoint (${settled}), none between ticks; the units of one test are counted ${counted.join(', ')}`,
      },
      wanted,
    );
  });
}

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
  const sql = postgres(env.MIGRATOR_PLATFORM_DATABASE_URL, {
    max: AT_ONCE,
    onnotice: () => {},
    types: JSON_TYPES,
  });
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

/** The run that is on, for what a deadline cuts off: the faults of KTB7 that were not found yet. */
const guard = { left: [] };

/** `work` with connections of the owner of the tables, which end with it. */
async function withOwner(work) {
  const sql = postgres(env.MIGRATOR_PLATFORM_DATABASE_URL, {
    max: 2 * AT_ONCE,
    onnotice: () => {},
    types: JSON_TYPES,
  });
  try {
    return await work(sql);
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
  }
}

function measureKtb7({ seed, fault, history = null, figures }) {
  return withOwner((sql) =>
    measureGuard(
      {
        ...{ Child, Pool, killAfter, sql, log, root: repoRoot, progress: guard },
        isClosed: () => crew.closed,
      },
      { seed, fault, history, figures, step: process.env.KTB_STEP || KPIS.KTB7.step },
    ),
  );
}

/** The run of KTB8 and KTB9 that is on: both ask for it, and it is made once. */
let together = null;

async function measureTogether({ id, ids, seed, fault, figures, forced }) {
  together ??= withOwner((sql) => {
    const { hostname: host, port } = new URL(env.MIGRATOR_PLATFORM_DATABASE_URL);
    return measureTimes(
      { ...{ Child, sql, log, root: repoRoot }, target: { host, port: Number(port || 5432) } },
      { ...{ ids, seed, fault, figures, forced }, step: process.env.KTB_STEP || KPIS[id].step },
    );
  });
  const done = await together;
  return fault ? done : done[id];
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
  const plan = await keeper.get('plantResults', { seed, index });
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
  const sql = postgres(env.MIGRATOR_PLATFORM_DATABASE_URL, {
    max: AT_ONCE,
    onnotice: () => {},
    types: JSON_TYPES,
  });
  try {
    const keeper = await new Child().ready;
    const pool = new Pool(2 * AT_ONCE + SPARE_CHILDREN, { warm: 'warm' });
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

/** Where the readings of KTB3, KTB4 and KTB4-tick stand with their sizes and counts; the gate reads it. */
export const RECORD_FILE = ['docs', 'acceptance', 'experiments.json'];

/** Puts one reading into the record and keeps the others. */
export function writeRecord(id, reading, { step, root = repoRoot, at = new Date().toISOString() }) {
  const { value, pass, detail, size = {}, counts = {} } = reading;
  const file = join(root, ...RECORD_FILE);
  const all = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const why = value === null ? { reason: detail } : {};
  all[id] = { step, at, value, target: rowOf(id).target, pass, ...why, size, counts };
  mkdirSync(join(root, 'docs', 'acceptance'), { recursive: true });
  writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`);
}

/**
 * Writes a reading down and answers its entry. One of a smaller set (`units`) is only said, never
 * written: it is no reading of the KPI.
 */
export function saveReading(id, reading, { seed, units = null, step, root = repoRoot }) {
  if (units !== null) {
    console.log(`Not measured at full size: ${id} with ${n(units)} units, ${reading.detail}`);
    return { value: reading.value, pass: false, detail: reading.detail };
  }
  const { target, run, step: own, apart } = rowOf(id);
  const by = step || own;
  const { value, pass, detail } = reading;
  const { entry } = record(id, { value, pass, detail, target }, [], root);
  // The acceptance list has no room for KTB1, KTB2, KTB7, KTB8 and KTB9.
  if (!['kept', 'guard', 'times'].includes(run) && !apart)
    writeRecord(id, reading, { step: by, root });
  const date = new Date().toISOString().slice(0, 10);
  // One that runs apart names its seeds itself.
  const extra = `${apart ? '' : `seed ${seed}, `}${since()}`;
  const line = logLine(date, by, id, entry, extra);
  logRow(root, line);
  console.log(line);
  return entry;
}

/**
 * One run: a database of its own, its KPIs, the drop. A failure ends it and keeps what was read. One
 * apart makes its database and keeps its deadline itself.
 */
async function measureRun(run, ids, options) {
  const from = performance.now();
  crew.apart = ids.every((id) => rowOf(id).apart);
  const inTime = (work) => {
    if (crew.apart) return work;
    const own = run === 'guard' && options.fault === 'all' ? 'guard-faults' : run;
    const limit = deadlineOf(own, process.env.KTB_DEADLINE_S) * 1000;
    return withDeadline(work, limit - (performance.now() - from));
  };
  const readings = {};
  let failure = null;
  crew.closed = false;
  try {
    if (!crew.apart) await inTime(buildDatabase());
    for (const id of ids) {
      log(`${id}: measuring`);
      readings[id] = await inTime(rowOf(id).measure({ ...options, id, ids }));
    }
  } catch (error) {
    failure = error;
    console.error(error);
  }
  stopAll();
  crew.apart = false;
  return { readings, failure, dropped: droppedAtEnd() };
}

async function main() {
  let args;
  try {
    args = parseArgs();
  } catch (error) {
    console.error(`kpi:experiments: ${error.message}`);
    process.exit(2);
  }
  if (args.closing !== undefined) {
    try {
      closeFinding(repoRoot, args.closing, args.why);
    } catch (error) {
      console.error(`kpi:experiments: ${error.message}`);
      process.exit(1);
    }
    log(`the finding ${args.closing} is closed: ${args.why}`);
    process.exit(0);
  }
  const { part, fault, units, histories, history, figures, force = false, gate } = args;
  // Not at full size, or not by the figures of the KPI: said, never written.
  const isTold = history !== undefined || figures === 'given';
  // A part without a reading of its own is the reading of its KPI.
  const kpis = args.kpis.map((id) => (PART_KPIS[`${id}-${part}`] ? `${id}-${part}` : id));
  const seed = process.env.KTB_SEED ? Number(process.env.KTB_SEED) : randomInt(2 ** 31);
  if (!Number.isSafeInteger(seed)) throw new Error('KTB_SEED must be a whole number');
  env = experimentsEnv();
  const kept = kpis.filter((id) => ['KTB7', ...TIMED].includes(id));
  if (kept.length > 0 && !fault && !isTold) {
    const { same } = openFindings(repoRoot, kept);
    if (same.length > 0) {
      const all = same.map(({ id, rule, why }) => `${id} (rule ${rule}: ${why})`).join(', ');
      console.error(`kpi:experiments: ${kept.join(', ')}: open findings of this code: ${all}`);
      process.exit(1);
    }
  }

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      stopAll();
      droppedAtEnd();
      if (!crew.apart) process.exit(1);
    });
  }

  const seeds = kpis.every((id) => rowOf(id).apart) ? 'seeds of its own' : `seed ${seed}`;
  log(`${kpis.join(', ')}${fault ? ` with the fault ${fault}` : ''}, ${seeds}`);
  const readings = {};
  let failure = null;
  let dropped = true;
  for (const [run, ids] of Map.groupBy(kpis, (id) => rowOf(id).run)) {
    // Work of a run that broke may still be ending: nothing is measured beside it.
    if (failure) break;
    let forced = '';
    if (run === 'times') {
      try {
        forced = await untilQuiet({ force, log });
      } catch (error) {
        failure = error;
        break;
      }
    }
    const done = await measureRun(run, ids, {
      ...{ seed, part, fault, units, histories, history, figures, forced },
    });
    Object.assign(readings, done.readings);
    failure = done.failure;
    dropped = dropped && done.dropped;
  }

  if (fault) {
    const left = guard.left.length > 0 ? `; not found yet: ${guard.left.join(', ')}` : '';
    const cut = `measurement broke: ${failure?.message}${left}`;
    const { found, detail } = readings[kpis[0]] ?? { found: false, detail: cut };
    log(`fault ${fault}: ${found ? 'found' : 'NOT found'}; ${detail}`);
    process.exit(found && dropped ? 0 : 1);
  }
  // The first line of an error: a stack does not fit in a row.
  const readingOf = (id) => readings[id] ?? brokenReading(String(failure?.message).split('\n')[0]);
  if (histories !== undefined || isTold) {
    const entries = kpis.map(readingOf);
    for (const { value, detail } of entries)
      log(`${value ?? 'no reading'}: ${detail}; not recorded`);
    process.exit(dropped ? exitCodeOf(entries, gate) : 1);
  }
  const step = process.env.KTB_STEP;
  const entries = kpis.map((id) => saveReading(id, readingOf(id), { seed, units, step }));
  process.exit(dropped ? exitCodeOf(entries, gate) : 1);
}

if (isMain(import.meta.url)) await main();
