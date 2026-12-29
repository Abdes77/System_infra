// `node tools/kpi/finder-money.mjs --only model [--gate]`: the money of lead finding (KLF1,
// docs/design/part-39.md section 10).
//
// The model half plays 100,000 random histories of the money model of @erp/finder
// (packages/finder/test/histories.ts, which names the rules) and counts those that break a rule.
// The first broken one is printed whole. The database half, 1,000 histories with killed jobs, comes
// with TLFM; until then `--only model` has to be said, so that nobody takes one half for both.
//
// The reading goes to autobuild/kpi.json and a row of docs/KPI_LOG.md. Exit: 0 measured, 1 with
// `--gate` when a history is broken, 2 when the command is wrong.
import { parseArgs } from 'node:util';
import { runHistories } from '../../packages/finder/test/histories.ts';
import { logRow, stepTag } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

export const SEED = 39109;
export const HISTORIES = 100_000;
export const TARGET = `0 of ${HISTORIES} histories of the model break a rule`;

/** Why these arguments cannot be run, or null. */
export function refusalOf(argv) {
  try {
    const options = { only: { type: 'string' }, gate: { type: 'boolean' } };
    const { only } = parseArgs({ args: argv, options }).values;
    if (only === 'model') return null;
    if (only === undefined) return 'the database half comes with TLFM; run it with --only model';
    return `--only ${only} is not known; run it with --only model`;
  } catch (error) {
    return error.message;
  }
}

/** The reading of a run of `runHistories`; passes only when all were played and none is broken. */
export function readingOf({ histories, events, refused, broken }, seconds) {
  const names = [...new Set(broken.map((one) => one.name))].join(', ');
  const detail =
    `model half: ${broken.length} of ${histories} histories broken` +
    `${names && ` (${names}; first seed ${broken[0].seed})`}; ${events} events, ${refused} of them ` +
    `refused; seed ${SEED}; ${seconds.toFixed(1)} s; accounts outside UTC and killed jobs come with TLFM`;
  const pass = broken.length === 0 && histories === HISTORIES && events > histories;
  return { value: broken.length, target: TARGET, pass, detail };
}

/** The docs/KPI_LOG.md row. */
export function rowOf(date, tag, { detail, pass }) {
  const verdict = pass ? 'target met' : 'target missed';
  return `| ${date} | ${tag} | KLF1 | ${detail} | ${verdict}; node tools/kpi/finder-money.mjs --only model |`;
}

function main() {
  const refusal = refusalOf(process.argv.slice(2));
  if (refusal) {
    console.error(`finder-money: ${refusal}`);
    process.exit(2);
  }
  const start = performance.now();
  const result = runHistories(SEED, HISTORIES);
  const reading = readingOf(result, (performance.now() - start) / 1000);
  const [first] = result.broken;
  if (first) console.error(`the first broken history: ${JSON.stringify(first, null, 2)}`);
  const { exitCode } = record('KLF1', reading);
  logRow(repoRoot, rowOf(new Date().toISOString().slice(0, 10), stepTag(repoRoot), reading));
  console.log(`KLF1: ${reading.detail}; target ${reading.pass ? 'met' : 'missed'}`);
  process.exit(exitCode);
}

if (isMain(import.meta.url)) main();
