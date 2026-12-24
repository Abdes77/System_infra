// KSI 1 and KSI 2: the proof of the guards of @erp/automations (design part 44, sections 5.4 to 5.7).
//
//   node tools/kpi/automations-kernel.mjs                  both, printed
//     --only KSI1 | KSI2                                   one of them
//     --gate         exit 1 on a broken rule, a missed cell, a cell not measured, or above 60 s
//     --gate-known   the same, but a miss that automations-kernel/misses.json lists is accepted
//     --plant <name> | all     runs with a planted fault; with --gate exit 1 when one is not found
//     --record [--step <id>]   KSI 1, all faults and KSI 2; writes autobuild/kpi.json and
//                              docs/KPI_LOG.md when --gate-known would exit 0
//     --seed <n>, --trials <n>   another seed; so many trials and histories (for the test)
//
// Without --record no file changes. The same seed gives the same numbers on every run.
import { readFileSync } from 'node:fs';
import { FAULTS } from './automations-kernel/faults.mjs';
import { MUST_HAPPEN, makeHistory, RULES, shorten } from './automations-kernel/histories.mjs';
import { cut, kernelOf, MOST_WORKERS, runJobs } from './automations-kernel/jobs.mjs';
import {
  errorOf,
  gateKnownProblems,
  gateProblems,
  HISTORIES,
  KINDS,
  ksi1Problems,
  ksi1Reading,
  ksi2Reading,
  missesOf,
  notMeasured,
  readingsOf,
  SECONDS_MOST,
  SIMULATIONS,
  spoken,
  trialName,
  upperLimit,
} from './automations-kernel/verdicts.mjs';
import { logRow } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

export const SEED = 20_261_214;
/** Trials per cell of equal versions, of a halved result, and histories of days. */
export const COUNTS_PER_CELL = { equal: 3334, halved: 1000, days: 300 };
const KPIS = ['KSI1', 'KSI2'];

export function parseArgs(argv) {
  const args = {
    kpis: KPIS,
    gate: false,
    gateKnown: false,
    plant: null,
    record: false,
    step: null,
    seed: SEED,
    trials: null,
  };
  const values = [...argv];
  const textOf = (name) => {
    const value = values.shift();
    if (value === undefined || value.startsWith('--')) throw new Error(`${name} needs a value`);
    return value;
  };
  const wholeOf = (name, least) => {
    const value = Number(textOf(name));
    if (!Number.isSafeInteger(value) || value < least) {
      throw new Error(`${name} takes a whole number from ${least}`);
    }
    return value;
  };
  while (values.length > 0) {
    const arg = values.shift();
    if (arg === '--gate') args.gate = true;
    else if (arg === '--gate-known') args.gateKnown = true;
    else if (arg === '--record') args.record = true;
    else if (arg === '--step') args.step = textOf(arg);
    else if (arg === '--seed') args.seed = wholeOf(arg, 0);
    else if (arg === '--trials') args.trials = wholeOf(arg, 1);
    else if (arg === '--only') {
      const only = textOf(arg).toUpperCase();
      if (!KPIS.includes(only)) throw new Error(`--only takes KSI1 or KSI2, not "${only}"`);
      args.kpis = [only];
    } else if (arg === '--plant') {
      const name = textOf(arg);
      if (name !== 'all' && !Object.hasOwn(FAULTS, name)) {
        throw new Error(`--plant takes all or one of ${Object.keys(FAULTS).join(', ')}`);
      }
      args.plant = name === 'all' ? Object.keys(FAULTS) : [name];
    } else throw new Error(`unknown argument "${arg}"`);
  }
  if (args.record && (args.plant || args.kpis.length < 2 || args.trials !== null)) {
    throw new Error('--record measures everything: not with --plant, --only or --trials');
  }
  if (args.record && args.seed !== SEED) throw new Error('--record measures with the fixed seed');
  if (args.step !== null && !args.record) throw new Error('--step belongs to --record');
  return args;
}

const secondsSince = (start) => (performance.now() - start) / 1000;

/** KSI 1: the histories, and what no history did. */
export async function measureKsi1({ seed = SEED, trials = null, workers = MOST_WORKERS } = {}) {
  const start = performance.now();
  const jobs = cut({ sim: 'histories', cell: 0, seed }, trials ?? HISTORIES, 500);
  const sum = (await runJobs(jobs, workers)).get(0);
  const neverHappened = MUST_HAPPEN.filter((what) => !sum.seen[what]);
  return { sum, neverHappened, seconds: secondsSince(start) };
}

/** About half a second of work each. */
const sizeOf = ({ sim, traffic, mean, times }) => {
  if (sim === 'trials') return traffic === 'busy' ? 500 : 900;
  if (mean < 1) return 300;
  return times === 1 || mean === 1 ? 300 : 150;
};
const countOf = ({ sim, halved }, trials) =>
  trials ?? COUNTS_PER_CELL[sim === 'days' ? 'days' : halved ? 'halved' : 'equal'];

/** KSI 2: the reading of every cell of these simulations. */
export async function measureKsi2({
  seed = SEED,
  trials = null,
  workers = MOST_WORKERS,
  simulations = SIMULATIONS,
  fault = null,
} = {}) {
  const start = performance.now();
  const jobs = simulations.flatMap((simulation) =>
    cut({ ...simulation, seed, fault }, countOf(simulation, trials), sizeOf(simulation)),
  );
  const readings = readingsOf(await runJobs(jobs, workers));
  return { readings, seconds: secondsSince(start) };
}

/** The simulations in which a fault has to miss a target that the package meets. */
const PLANTED_AT = {
  trials: ({ sim, rate, offset, halved }) =>
    sim === 'trials' && rate === 20 && offset === 2 && !halved,
  days: ({ sim, mean, tenants, times }) =>
    sim === 'days' && times === 1 && mean >= 5 && (tenants === 1 || tenants === 20),
};
const PLANTED_KIND = { trials: 'figures', days: 'burst' };

/** Runs with one planted fault. It is found when each rule it has to break is broken, and when the
 * target it has to miss is missed. */
export async function measureFault(
  name,
  { seed = SEED, trials = null, workers = MOST_WORKERS } = {},
) {
  const start = performance.now();
  const { rules, target } = FAULTS[name];
  const by = [];
  let found = true;
  if (rules.length > 0) {
    const count = trials ?? 5000;
    const jobs = cut({ sim: 'histories', cell: 0, seed, fault: name }, count, 250);
    const sum = (await runJobs(jobs, workers)).get(0);
    for (const rule of rules) {
      const broken = sum.byRule[rule] ?? 0;
      const example = sum.examples.find((one) => one.rule === rule);
      found &&= broken > 0;
      by.push({ rule, broken, of: count, example });
    }
  }
  if (target) {
    const { readings } = await measureKsi2({
      seed,
      trials: trials ?? (target === 'trials' ? 1000 : 100),
      workers,
      simulations: SIMULATIONS.filter(PLANTED_AT[target]),
      fault: name,
    });
    const own = readings.filter((one) => one.kind === PLANTED_KIND[target]);
    const worst = own.reduce((a, b) => (b.reading > a.reading ? b : a));
    found &&= !worst.met;
    by.push({ ...worst, missed: own.filter((one) => !one.met).length, cells: own.length });
  }
  return { name, found, by, seconds: secondsSince(start) };
}

// Printing.

const say = (line = '') => console.log(line);

function printKsi1({ sum, neverHappened, seconds }, args) {
  say(
    `KSI1: ${sum.n} histories, ${sum.events} events; ${sum.broken} break a rule; ${seconds.toFixed(1)} s`,
  );
  for (const [rule, text] of Object.entries(RULES)) {
    say(`  rule ${rule}: ${sum.byRule[rule] ?? 0} broken (${text})`);
  }
  say(`  happened: ${MUST_HAPPEN.map((what) => `${what} ${sum.seen[what] ?? 0}`).join('; ')}`);
  if (neverHappened.length > 0) say(`  never happened: ${neverHappened.join('; ')}`);
  printExamples(null, args.seed, sum.examples);
}

/** The first history that breaks each rule, shortened: to be kept in the package's histories.json. */
function printExamples(fault, seed, examples) {
  const functions = kernelOf(fault);
  const shown = new Set();
  for (const { rule, index } of examples) {
    if (shown.has(rule)) continue;
    shown.add(rule);
    const { history } = makeHistory(functions, seed, index);
    const short = shorten(functions, history, rule);
    say(`  rule ${rule}, ${short.events.length} events: ${JSON.stringify({ rule, ...short })}`);
  }
}

function printKsi2({ readings, seconds }) {
  const of = new Map(readings.map((one) => [one.cell, one]));
  const cell = (name) => {
    const one = of.get(name);
    if (!one) return '-';
    if (one.kind === 'breakdown') return String(Math.round(one.reading * 10) / 10);
    return `${one.reading.toFixed(2)}${one.judged && !one.met ? '*' : ''}`;
  };
  const error = (one) => (one ? errorOf(one.reading, one.of).toFixed(2) : '-');
  say('KSI2, sent back in % of equal versions (* misses its target; +- 1.96 standard errors)');
  say('  rate offset traffic | figures +- | failures most quiet1 quiet2 +- | burst | all +- | of');
  for (const simulation of SIMULATIONS.filter((one) => one.sim === 'trials' && !one.halved)) {
    const name = trialName(simulation);
    const [figures, most, all] = ['figures', 'most', 'all'].map((key) => of.get(`${name}: ${key}`));
    if (!figures) continue;
    const counts = ['failures', 'most', 'quiet1', 'quiet2'].map((key) => cell(`${name}: ${key}`));
    say(
      `  ${name} | ${cell(`${name}: figures`)} ${error(figures)} | ${counts.join(' ')} ${error(most)} | ${cell(`${name}: burst`)} | ${cell(`${name}: all`)} ${error(all)} | ${figures.of}`,
    );
  }
  for (const [kind, { say: title, target, side }] of Object.entries(KINDS)) {
    if (['figures', 'count', 'all'].includes(kind)) continue;
    const own = readings.filter((one) => one.kind === kind);
    if (own.length === 0) continue;
    const sign = side === 'least' ? '>=' : '<=';
    say(`${title} (target ${sign} ${target}${side === 'median' ? ' min' : ' %'})`);
    for (const one of own) {
      let beside = '';
      if (side === 'least') beside = ` +- ${error(one)}`;
      else if (side === 'most')
        beside = `, upper 95 % limit ${upperLimit(one.count, one.of).toFixed(1)}`;
      const verdict = one.judged ? (one.met ? '' : ' *') : ' (not judged)';
      say(`  ${one.cell}: ${spoken(kind, one.reading)}${beside}, of ${one.of}${verdict}`);
    }
  }
  const misses = missesOf(readings);
  say(
    `KSI2: ${misses.length} cells missed of ${readings.filter((one) => one.judged).length}; ${seconds.toFixed(1)} s`,
  );
}

function printFault({ name, found, by, seconds }) {
  const how = by.map((one) =>
    one.rule
      ? `rule ${one.rule} broken in ${one.broken} of ${one.of} histories`
      : `${one.cell} ${spoken(one.kind, one.reading)}, ${one.missed} of ${one.cells} cells missed`,
  );
  say(`${name}: ${found ? 'found' : 'NOT FOUND'} by ${how.join('; ')} (${seconds.toFixed(1)} s)`);
}

// The command.

const missesFile = new URL('./automations-kernel/misses.json', import.meta.url);
export const readMisses = () => JSON.parse(readFileSync(missesFile, 'utf8'));

/** Writes both readings and their rows; `results` are those of a run that passed `--gate-known`. */
export function writeRecord({ ksi1, faults, ksi2 }, step, root = repoRoot) {
  const found = faults.filter((one) => one.found).length;
  const readings = {
    KSI1: ksi1Reading(ksi1, found, Object.keys(FAULTS).length),
    KSI2: ksi2Reading(ksi2),
  };
  const date = new Date().toISOString().slice(0, 10);
  for (const [id, reading] of Object.entries(readings)) {
    const { entry } = record(id, reading, [], root);
    const note = `${entry.pass ? 'target met' : 'target missed'}; ${entry.detail}`;
    const what = id === 'KSI1' ? 'histories that break a rule' : 'cells missed';
    logRow(root, `| ${date} | ${step ?? ''} | ${id} | ${entry.value} ${what} | ${note} |`);
  }
  return readings;
}

/** The measurements the arguments ask for, and what stands against exit 0. Without a gate only a cell
 * or a rule that was not tested does. */
async function measure(args) {
  const problems = [];
  const gated = args.gate || args.gateKnown || args.record;
  if (args.plant) {
    const start = performance.now();
    for (const name of args.plant) {
      const result = await measureFault(name, args);
      printFault(result);
      if (!result.found && args.gate) problems.push(`not found: ${name}`);
      if (args.plant.length === 1) {
        const examples = result.by.flatMap((one) => (one.example ? [one.example] : []));
        printExamples(name, args.seed, examples);
      }
    }
    const seconds = secondsSince(start);
    say(`planted faults: ${seconds.toFixed(1)} s`);
    if (args.gate && seconds > SECONDS_MOST) problems.push(`more than ${SECONDS_MOST} s`);
    return { problems };
  }
  const results = {};
  if (args.kpis.includes('KSI1')) {
    results.ksi1 = await measureKsi1(args);
    printKsi1(results.ksi1, args);
    if (gated) problems.push(...ksi1Problems(results.ksi1));
    else if (args.trials === null && results.ksi1.neverHappened.length > 0) {
      problems.push('not everything was tested');
    }
  }
  if (args.record) {
    results.faults = [];
    for (const name of Object.keys(FAULTS)) {
      const result = await measureFault(name, args);
      printFault(result);
      results.faults.push(result);
      if (!result.found) problems.push(`not found: ${name}`);
    }
  }
  if (args.kpis.includes('KSI2')) {
    results.ksi2 = await measureKsi2(args);
    printKsi2(results.ksi2);
    if (args.gate) problems.push(...gateProblems(results.ksi2));
    else if (gated) problems.push(...gateKnownProblems(results.ksi2, readMisses()));
    else if (args.trials === null) {
      problems.push(...notMeasured(results.ksi2.readings).map((cell) => `not measured: ${cell}`));
    }
  }
  return { problems, results };
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`automations-kernel: ${error.message}`);
    process.exit(2);
  }
  const start = performance.now();
  say(`seed ${args.seed}, ${MOST_WORKERS} workers`);
  const { problems, results } = await measure(args);
  for (const problem of problems) say(`GATE: ${problem}`);
  if (args.record) {
    if (problems.length === 0) {
      writeRecord(results, args.step);
      say('recorded in autobuild/kpi.json and docs/KPI_LOG.md');
    } else say('nothing recorded');
  }
  say(`${secondsSince(start).toFixed(1)} s in all; ${problems.length} problems`);
  process.exitCode = problems.length > 0 ? 1 : 0;
}

if (isMain(import.meta.url)) await main();
