// `node tools/kpi/experiment-rules.mjs [--only KTB5] [--gate] [--quick] [--fault half-bound]`: the proof of
// @erp/experiment-rules (docs/design/part-43.md; autobuild/SPEC.md, "KPIs"). Plain Node, no database.
//
// KTB5: with real chance (seed 4307), how often `verdictOf` names a wrong winner, drops an equal version, finds one that
// is half again as good, calls a sound split broken, and how true the lead it shows is. The rows, their numbers of runs
// and limits are in experiment-rules/rows.mjs; the work is spread over worker threads.
//
// The reading goes into autobuild/kpi.json and a row of docs/KPI_LOG.md (step from KTB_STEP, default TAB7S06a). With every
// figure inside its limit but 300 to 600 s it is missed on time only: `pass` false, and `--gate` still exits 0. With
// `--gate` a figure outside its limit, or more than 600 s, exits 1. A simulation that broke always does.
//
// `--quick`: a tenth of the runs, for use while repairing; no reading, nothing is written, not with `--gate`.
// `--fault half-bound`: one row judged with bounds half as wide as they must be; nothing is written; it has to miss.

import { simulateAll } from './experiment-rules/pool.mjs';
import { exitCodeOf, readingOf, rowsOf, TARGET, tableOf } from './experiment-rules/reading.mjs';
import { DRAWINGS, FAULT_DRAWINGS, quick, SEED } from './experiment-rules/rows.mjs';
import { FAULTS } from './experiment-rules/simulate.mjs';
import { logRow } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

export const KPIS = ['KTB5'];

/** The options; anything unknown or contradictory throws. */
export function parseArgs(argv = process.argv.slice(2)) {
  const args = { kpis: KPIS, isGate: false, isQuick: false, fault: null };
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
    } else throw new Error(`unknown option "${arg}"`);
  }
  if (args.isQuick && args.isGate) throw new Error('--quick is not a reading: not with --gate');
  return args;
}

const SAID = { met: 'target met', time: 'target missed on time only', missed: 'target missed' };

/** The row of docs/KPI_LOG.md. */
export const logLine = (date, step, id, { value, detail, verdict }) =>
  `| ${date} | ${step} | ${id} | largest wrong share ${value} % | ${SAID[verdict]}; seed ${SEED}; ${detail} |`;

/** Writes the reading and its log row. */
export function keep(id, reading, step, root = repoRoot) {
  const { value, pass, detail } = reading;
  record(id, { value, target: TARGET, pass, detail }, [], root);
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
  if (isKept) keep('KTB5', reading, process.env.KTB_STEP || 'TAB7S06a');
  const says = isQuick ? 'not a reading' : SAID[reading.verdict];
  console.log(`KTB5: ${says}; ${reading.detail}`);
  return exitCodeOf(reading.verdict, isGate);
}

async function main() {
  let args;
  try {
    args = parseArgs();
  } catch (error) {
    console.error(`experiment-rules: ${error.message}`);
    process.exit(2);
  }
  process.exitCode = await runKtb5(args);
}

if (isMain(import.meta.url)) await main();
