// KSI 3, KSI 5 and KSI 11: what the versions of automations cost a run and what they survive (design
// part 44, "KPIs"), with the real tables, separate processes, and processes that are killed.
//
//   node tools/kpi/automations-server.mjs              every part, printed
//     --only KSI5 | KSI11 | KSI3                        one of them
//     --part pick | units                               with --only: the part of KSI5 or of KSI3
//     --gate                exit 1 on a missed target, and when a part measured less than it says
//     --record --step <id>  writes autobuild/kpi.json and a row of docs/KPI_LOG.md per part
//
//   KSI5 pick    5,000 tenants, 10 automations with 20 versions, 500 tenant switches: the time until
//                `withVersion` calls the run, over 5,000 picks, 8 at once. Target: p95 <= 10 ms.
//                Beside it, without a target: cold contents, and `putTotals`.
//   KSI11        1,000 times one process changes something and another begins a run after the commit
//                (by the database's clock). Target: 0 runs that do not follow.
//   KSI3 units   500 runs killed with SIGKILL at four points, each unit run twice, then the job
//                `automations.results` once. Target: units and totals equal the committed acts.
//
// The database `erp_automations_kpi` is made and migrated here, serves all parts of one call and is
// dropped at the end, also on SIGINT and SIGTERM. KSI5 has the machine to itself; KSI11 runs beside
// KSI3. The database is on this machine: a hosted one adds its distance to every pick, one round
// trip each (two with cold contents). Every part ends within about a minute.
// Exit 2: the arguments, or a shell with a hosted address. Exit 1 without --gate: a part broke or
// measured less than it says. A reading that missed its target is recorded as missed; one that fell
// short is not recorded.

import {
  buildDatabase,
  cleanUp,
  DATABASE,
  faults,
  hostedProblem,
  settleDatabase,
  startChild,
} from './automations-server/host.mjs';
import { measureUnits, planUnits } from './automations-server/ksi3.mjs';
import { measurePick } from './automations-server/ksi5.mjs';
import { measureSwitches } from './automations-server/ksi11.mjs';
import { brokenReading, gateProblems, IDS, PICK, UNITS } from './automations-server/verdicts.mjs';
import { logRow } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

const PARTS = { KSI5: 'pick', KSI11: null, KSI3: 'units' };
/** After this long everything is stopped: something hangs. */
const MOST_MS = 10 * 60_000;

export function parseArgs(argv) {
  const args = { kpis: Object.keys(PARTS), gate: false, record: false, step: null };
  let part = null;
  const values = [...argv];
  const textOf = (name) => {
    const value = values.shift();
    if (value === undefined || value.startsWith('--')) throw new Error(`${name} needs a value`);
    return value;
  };
  while (values.length > 0) {
    const arg = values.shift();
    if (arg === '--gate') args.gate = true;
    else if (arg === '--record') args.record = true;
    else if (arg === '--step') args.step = textOf(arg);
    else if (arg === '--part') part = textOf(arg);
    else if (arg === '--only') {
      const only = textOf(arg).toUpperCase();
      if (!Object.hasOwn(PARTS, only)) {
        throw new Error(`--only takes ${Object.keys(PARTS).join(', ')}, not "${only}"`);
      }
      args.kpis = [only];
    } else throw new Error(`unknown argument "${arg}"`);
  }
  if (part !== null && args.kpis.length > 1) throw new Error('--part belongs to --only');
  if (part !== null && PARTS[args.kpis[0]] !== part) {
    throw new Error(`${args.kpis[0]} has no part "${part}"`);
  }
  if (args.record && args.step === null) throw new Error('--record needs --step');
  if (args.step !== null && !args.record) throw new Error('--step belongs to --record');
  return args;
}

/** Writes each reading that measured what it says, met or missed; answers the ids left out. */
export function writeRecord(readings, step, root = repoRoot) {
  const left = [];
  const date = new Date().toISOString().slice(0, 10);
  for (const [id, { value, pass, target, detail, short }] of Object.entries(readings)) {
    if (short.length > 0) {
      left.push(id);
      continue;
    }
    record(id, { value, pass, target, detail }, [], root);
    const shown = {
      [IDS.pick]: `p95 ${value} ms`,
      [IDS.switches]: `${value} runs differ`,
      [IDS.units]: `${value} units right`,
    }[id];
    const verdict = pass ? 'target met' : 'target missed';
    logRow(
      root,
      `| ${date} | ${step} | ${id} | ${shown} | ${verdict}; ${detail.replaceAll('|', '/')} |`,
    );
  }
  return left;
}

const secondsSince = (start) => ((performance.now() - start) / 1000).toFixed(1);

async function measure({ kpis }) {
  const readings = {};
  const setUp = performance.now();
  await buildDatabase();
  const units = planUnits();
  const seed = await startChild('seed.ts');
  const seeded = await seed.ask({
    ...(kpis.includes('KSI5') ? { pick: PICK } : {}),
    ...(kpis.includes('KSI11') ? { switches: { tenants: UNITS.tenants } } : {}),
    ...(kpis.includes('KSI3')
      ? { units: { tenants: UNITS.tenants, old: units.filter((unit) => unit.old) } }
      : {}),
  });
  await seed.stop();
  settleDatabase();
  const took = { 'set-up': secondsSince(setUp) };
  const part = async (id, work) => {
    const start = performance.now();
    readings[id] = await work().catch((error) => brokenReading(id, error));
    took[id] = secondsSince(start);
    console.log(`${id}: ${readings[id].detail || 'no reading'} (${took[id]} s)`);
  };
  if (kpis.includes('KSI5')) await part(IDS.pick, () => measurePick(seeded.pick));
  await Promise.all([
    kpis.includes('KSI11') && part(IDS.switches, () => measureSwitches(seeded.switches)),
    kpis.includes('KSI3') && part(IDS.units, () => measureUnits(seeded.units, units)),
  ]);
  return { readings, took };
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
    const hosted = hostedProblem(process.env);
    if (hosted) throw new Error(`refused: ${hosted}`);
  } catch (error) {
    console.error(`automations-server: ${error.message}`);
    process.exit(2);
  }
  const stop = (why) => {
    console.error(`automations-server: ${why}; stopping`);
    cleanUp();
    process.exit(1);
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => stop(signal));
  setTimeout(() => stop(`not done after ${MOST_MS / 60_000} minutes`), MOST_MS).unref();
  const start = performance.now();
  console.log(`making ${DATABASE}`);
  let result;
  try {
    result = await measure(args);
  } catch (error) {
    stop(error.stack ?? error.message);
  }
  cleanUp();
  const { readings, took } = result;
  const { 'set-up': setUp, ...measuring } = took;
  if (faults.size > 0) {
    const logged = [...faults].map(([event, n]) => `${event} ${n}`).join(', ');
    console.log(`logged by the processes: ${logged}`);
  }
  for (const [id, { value, pass, target }] of Object.entries(readings)) {
    console.log(`${id}: ${value ?? 'no reading'}; target ${target}: ${pass ? 'met' : 'NOT MET'}`);
  }
  const spent = Object.entries(measuring).map(([id, seconds]) => `${id} ${seconds} s`);
  console.log(`set-up ${setUp} s; measuring ${spent.join(', ')}; ${secondsSince(start)} s in all`);
  const problems = gateProblems(readings);
  for (const problem of problems) console.log(`GATE: ${problem}`);
  if (args.record) {
    const left = writeRecord(readings, args.step);
    console.log(`recorded${left.length > 0 ? `, but not ${left.join(', ')}` : ''}`);
  }
  const short = Object.values(readings).some((one) => one.short.length > 0);
  process.exit(short || (args.gate && problems.length > 0) ? 1 : 0);
}

if (isMain(import.meta.url)) await main();
