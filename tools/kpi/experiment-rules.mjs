// `node tools/kpi/experiment-rules.mjs [--only KTB5,KTB6] [--gate] [--quick] [--fault half-bound] [--plant <name>|all]`:
// the proof of @erp/experiment-rules (docs/design/part-43.md; autobuild/archive/TAB7/SPEC.md, "KPIs"). Plain Node, no database.
//
// KTB5: with real chance (seed 4307), how often `verdictOf` names a wrong winner, drops an equal version, finds one that
// is half again as good, calls a sound split broken, and how true the lead it shows is. The rows, their numbers of runs
// and limits are in experiment-rules/rows.mjs; the work is spread over worker threads.
//
// KTB6: 100,000 random histories of tests (the same seed), each event judged by the rules of design 5.7
// (experiment-rules/histories.mjs, judge.mjs): none may break one, and every kind of event, every `why` of the guard and
// every `do` of the next move must have occurred. A history that breaks a rule is made as short as possible and added to
// packages/experiment-rules/test/histories.json, which histories.test.ts there plays.
//
// Each reading goes into autobuild/kpi.json and a row of docs/KPI_LOG.md (step from KTB_STEP, default the step that made
// the KPI). With every figure inside its limit but 300 to 600 s (KTB6: 60 to 120 s) it is missed on time only: `pass`
// false, and `--gate` still exits 0. With `--gate` a figure outside its limit, or more time, exits 1. A simulation that
// broke always does.
//
// `--quick`: a tenth of the runs, for use while repairing; no reading, nothing is written, not with `--gate`.
// `--fault half-bound`: only one row of KTB5, judged with bounds half as wide as they must be; nothing is written; it
// has to miss.
// `--plant <name>|all`: only the planted faults of KTB6 (experiment-rules/faults.mjs), whatever `--only` says; nothing is
// written; each has to be found, and with `--gate` one that is not exits 1.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { findFault, FAULTS as PLANTS } from './experiment-rules/faults.mjs';
import { HISTORIES, neverSeen, PARTS, playAll, shorten } from './experiment-rules/histories.mjs';
import { simulateAll } from './experiment-rules/pool.mjs';
import { exitCodeOf, readingOf, rowsOf, TARGET, tableOf } from './experiment-rules/reading.mjs';
import { DRAWINGS, FAULT_DRAWINGS, quick, SEED } from './experiment-rules/rows.mjs';
import { FAULTS } from './experiment-rules/simulate.mjs';
import { logRow } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

export const KPIS = ['KTB5', 'KTB6'];
const MADE_IN = { KTB5: 'TAB7S06a', KTB6: 'TAB7S06b' };

/** The options; anything unknown or contradictory throws. */
export function parseArgs(argv = process.argv.slice(2)) {
  const args = { kpis: KPIS, isGate: false, isQuick: false, fault: null, plants: null };
  const valueAfter = (name, i) => {
    const value = argv[i];
    if (value === undefined || value.startsWith('--')) throw new Error(`${name} needs a value`);
    return value;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--gate') args.isGate = true;
    else if (arg === '--quick') args.isQuick = true;
    else if (arg === '--only') {
      i += 1;
      args.kpis = valueAfter(arg, i).split(',');
      const unknown = args.kpis.filter((id) => !KPIS.includes(id));
      if (unknown.length > 0) throw new Error(`--only takes ${KPIS.join(', ')}; got "${argv[i]}"`);
    } else if (arg === '--fault') {
      i += 1;
      args.fault = valueAfter(arg, i);
      if (!Object.hasOwn(FAULTS, args.fault)) {
        throw new Error(`--fault takes ${Object.keys(FAULTS).join(', ')}; got "${args.fault}"`);
      }
    } else if (arg === '--plant') {
      i += 1;
      const name = valueAfter(arg, i);
      if (name !== 'all' && !Object.hasOwn(PLANTS, name)) {
        throw new Error(`--plant takes all, ${Object.keys(PLANTS).join(', ')}; got "${name}"`);
      }
      args.plants = name === 'all' ? Object.keys(PLANTS) : [name];
    } else throw new Error(`unknown option "${arg}"`);
  }
  if (args.fault !== null) {
    if (args.plants !== null) throw new Error('--fault is of KTB5, --plant of KTB6: not both');
    if (!args.kpis.includes('KTB5')) throw new Error('--fault is of KTB5: not without it');
    args.kpis = ['KTB5'];
  }
  if (args.isQuick && args.isGate) throw new Error('--quick is not a reading: not with --gate');
  return args;
}

const SAID = { met: 'target met', time: 'target missed on time only', missed: 'target missed' };

const VALUE = {
  KTB5: (value) => `largest wrong share ${value} %`,
  KTB6: (value) => `${value} histories broken`,
};

/** The row of docs/KPI_LOG.md. */
export const logLine = (date, step, id, { value, detail, verdict }) =>
  `| ${date} | ${step} | ${id} | ${VALUE[id](value)} | ${SAID[verdict]}; seed ${SEED}; ${detail} |`;

/** Writes the reading and its log row. */
export function keep(id, reading, step, root = repoRoot) {
  const { value, pass, detail, target = TARGET } = reading;
  record(id, { value, target, pass, detail }, [], root);
  logRow(root, logLine(new Date().toISOString().slice(0, 10), step, id, reading));
}

async function runKtb5({ isGate, isQuick, fault }) {
  const all = fault === null ? DRAWINGS : FAULT_DRAWINGS;
  const drawings = isQuick ? quick(all) : all;
  console.log(`KTB5: seed ${SEED}${fault === null ? '' : `, planted fault ${fault}`}`);
  if (isQuick) console.log('not a reading: a tenth of the runs');
  const rows = rowsOf(drawings, await simulateAll(drawings, { fault }));
  // From the start of the process.
  const reading = readingOf(rows, performance.now() / 1000);
  for (const line of [...tableOf(rows), ...reading.misses]) console.log(line);
  const isKept = !isQuick && fault === null;
  if (isKept) keep('KTB5', reading, process.env.KTB_STEP || MADE_IN.KTB5);
  const says = isQuick ? 'not a reading' : SAID[reading.verdict];
  console.log(`KTB5: ${says}; ${reading.detail}`);
  return exitCodeOf(reading.verdict, isGate);
}

// ---- KTB6

const whole = (count) => count.toLocaleString('en-US');
const countsOf = (counts) =>
  Object.entries(counts)
    .map(([name, count]) => `${name} ${whole(count)}`)
    .join(', ');

const HISTORIES_TARGET_S = 60;
const HISTORIES_LIMIT_S = 120;

/** The reading of the histories that were played in `seconds`. */
export function readingOfHistories({ histories, tally, brokenCount, found }, seconds) {
  const unseen = neverSeen(tally);
  const misses = [
    ...(brokenCount > 0 ? [`${whole(brokenCount)} of ${whole(histories)} broken`] : []),
    ...(unseen.length > 0 ? [`never occurred: ${unseen.join(', ')}`] : []),
    ...(seconds > HISTORIES_LIMIT_S ? [`${seconds.toFixed(1)} s`] : []),
  ];
  const isLate = seconds >= HISTORIES_TARGET_S;
  let verdict = isLate ? 'time' : 'met';
  if (misses.length > 0) verdict = 'missed';
  return {
    verdict,
    value: brokenCount,
    target: `0 of ${whole(HISTORIES)} histories break a rule; every event, why and do occurs; under ${HISTORIES_TARGET_S} s`,
    pass: verdict === 'met',
    detail: [
      ...misses.map((miss) => `target missed: ${miss}`),
      ...(verdict === 'time' ? [`missed on time only: ${seconds.toFixed(1)} s`] : []),
      `${whole(brokenCount)} of ${whole(histories)} broken`,
      ...found.slice(0, 1).map(({ number, rule }) => `first: history ${number}, rule ${rule}`),
      ...Object.entries(tally).map(([what, counts]) => `${what}: ${countsOf(counts)}`),
      `${seconds.toFixed(1)} s`,
    ].join('; '),
  };
}

export const HISTORIES_FILE = join('packages', 'experiment-rules', 'test', 'histories.json');

/** Adds histories that broke a rule to the named cases; one that is there already stays as it is. */
export function keepHistories(found, root = repoRoot) {
  const file = join(root, HISTORIES_FILE);
  const kept = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
  for (const { number, rule, events } of found) {
    const name = `rule ${rule}, seed ${SEED}, history ${number}`;
    if (!kept.some((one) => one.name === name)) kept.push({ name, fault: null, rule, events });
  }
  writeFileSync(file, `${JSON.stringify(kept, null, 2)}\n`);
}

function runKtb6({ isGate, isQuick }) {
  const start = performance.now();
  console.log(`KTB6: seed ${SEED}`);
  if (isQuick) console.log('not a reading: a tenth of the histories');
  const played = playAll(isQuick ? HISTORIES / 10 : HISTORIES);
  const reading = readingOfHistories(played, (performance.now() - start) / 1000);
  for (const [what, counts] of Object.entries(played.tally)) {
    console.log(`  ${what}: ${countsOf(counts)}`);
  }
  const found = played.found.map((one) => ({ ...one, events: shorten(one.events) }));
  for (const { number, rule, why, events } of found) {
    console.log(`  broken, history ${number}: rule ${rule}: ${why}: ${JSON.stringify(events)}`);
  }
  if (!isQuick) {
    keep('KTB6', reading, process.env.KTB_STEP || MADE_IN.KTB6);
    if (found.length > 0) keepHistories(found);
  }
  console.log(`KTB6: ${isQuick ? 'not a reading' : SAID[reading.verdict]}; ${reading.detail}`);
  return exitCodeOf(reading.verdict, isGate);
}

/** In how many histories a planted fault is looked for. */
const PLANT_HISTORIES = 20_000;

/** Looks for each of the planted faults `names`: what is printed, and whether all were found. */
export function findPlants(names, histories = PLANT_HISTORIES) {
  const lines = [];
  let count = 0;
  for (const name of names) {
    const { says, rule } = PLANTS[name];
    const found = findFault(name, PARTS, histories);
    if (found) count += 1;
    const answer = found
      ? `found by rule ${rule}, seed ${SEED}, history ${found.number}: ${found.why}`
      : `NOT FOUND by rule ${rule} in ${whole(histories)} histories, seed ${SEED}`;
    lines.push(`  ${name} (${says}): ${answer}`);
  }
  lines.push(`${count} of ${names.length} found`);
  return { lines, areAllFound: count === names.length };
}

function runPlants({ plants, isGate, isQuick }) {
  console.log(`KTB6: planted faults, seed ${SEED}`);
  const { lines, areAllFound } = findPlants(plants, PLANT_HISTORIES / (isQuick ? 10 : 1));
  for (const line of lines) console.log(line);
  return isGate && !areAllFound ? 1 : 0;
}

async function main() {
  let args;
  try {
    args = parseArgs();
  } catch (error) {
    console.error(`experiment-rules: ${error.message}`);
    process.exit(2);
  }
  if (args.plants !== null) {
    process.exitCode = runPlants(args);
    return;
  }
  const run = { KTB5: runKtb5, KTB6: runKtb6 };
  const codes = [];
  for (const id of KPIS.filter((one) => args.kpis.includes(one))) codes.push(await run[id](args));
  process.exitCode = Math.max(...codes);
}

if (isMain(import.meta.url)) await main();
