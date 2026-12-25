// `node tools/kpi/sites.mjs [--only KWS2[,KWS3]] [--gate]`: the KPIs of the public pages of the
// tenants (track TWS7), without `--only` all of them, one after the other.
//
// Each stands in a file of its own, `tools/kpi/sites/kws<n>.mjs`, found by its name; a new one
// needs no change here. What such a file exports:
//
//   export const kpi = { id: 'KWS<n>', target: '<the target in words>' };
//   export async function measure({ argv, root }) {
//     return { value, pass, detail, reading };
//   }
//
// - `value`: what was measured (a number or an object), never null; `pass`: whether it meets the
//   target; both go to `autobuild/kpi.json` with the target and `detail`.
// - `reading`: the value in words, for the row in `docs/KPI_LOG.md`; `detail` is the note there.
//   Null when the run is only a trial (an option of the file, such as `--frame` of KWS2): then
//   nothing is recorded, and a miss ends with exit 1 without `--gate` too.
// - What could not be measured throws an error with the reason: nothing is recorded, exit 1.
// - `argv`: the arguments of the command, for options of the file. What the file starts it ends
//   itself, also after an error and on a signal: `running` of `sites/lib.mjs`.
//
// With `--gate` a missed target ends with exit 1. The step in the log is `KWS_STEP`, else the one
// that is being built.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { logRow, stepTag } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

/**
 * The files to run, `[{ id, file }]` in the order of their number: of `names` (a folder) those
 * that `--only` asks for, else all. Throws on an id without a file.
 */
export function chooseKpis(argv, names) {
  const all = names
    .flatMap((file) => {
      const number = /^kws([1-9][0-9]*)\.mjs$/.exec(file)?.[1];
      return number ? [{ id: `KWS${number}`, file, number: Number(number) }] : [];
    })
    .sort((a, b) => a.number - b.number)
    .map(({ id, file }) => ({ id, file }));
  const at = argv.findIndex((arg) => arg === '--only' || arg.startsWith('--only='));
  if (at === -1) return all;
  const said = argv[at].startsWith('--only=') ? argv[at].slice('--only='.length) : argv[at + 1];
  const wanted = (said ?? '').split(',').map((id) => id.trim().toUpperCase());
  const unknown = wanted.filter((id) => !all.some((kpi) => kpi.id === id));
  if (unknown.length > 0) {
    const there = all.map(({ id }) => id).join(', ') || 'none';
    throw new Error(`unknown KPI "${unknown.join(', ')}"; there are: ${there}`);
  }
  return all.filter(({ id }) => wanted.includes(id));
}

const cell = (text) =>
  String(text)
    .replace(/\s*\n\s*/g, ' ')
    .replaceAll('|', '/');

/** The row of `docs/KPI_LOG.md` for a reading. */
export function readingRow(date, step, id, { pass, reading, detail }) {
  const verdict = pass ? 'target met' : 'target missed';
  return `| ${date} | ${step} | ${id} | ${cell(reading)} | ${verdict}; ${cell(detail)} |`;
}

/** Runs one KPI, records it and gives its exit code. */
async function runKpi({ id, file }, { argv, root, dir, env, date, log }) {
  const { kpi, measure } = await import(pathToFileURL(join(dir, file)).href);
  if (kpi?.id !== id) throw new Error(`${file} says it is ${kpi?.id}`);
  const { value, pass, detail, reading } = await measure({ argv, root });
  if (value === null || value === undefined) throw new Error(`${file} gave no value`);
  if (reading === null) {
    log(`${id}, a trial, nothing recorded: ${pass === true ? 'passed' : 'missed'}; ${detail}`);
    return pass === true ? 0 : 1;
  }
  const { exitCode } = record(id, { value, target: kpi.target, pass, detail }, argv, root);
  const step = env.KWS_STEP || stepTag(root, {});
  logRow(root, readingRow(date, step, id, { pass, detail, reading }));
  const words = pass === true ? 'target met' : 'target missed';
  log(`${id}: ${reading}; ${words} (${kpi.target}); ${detail}`);
  return exitCode;
}

/** The whole command; gives its exit code. One KPI without a reading does not stop the others. */
export async function runSites({
  argv = process.argv.slice(2),
  root = repoRoot,
  dir = join(repoRoot, 'tools', 'kpi', 'sites'),
  env = process.env,
  date = new Date().toISOString().slice(0, 10),
  log = console.log,
  fail = console.error,
} = {}) {
  let chosen;
  try {
    chosen = chooseKpis(argv, readdirSync(dir));
  } catch (error) {
    fail(`sites: ${error.message}`);
    return 1;
  }
  let exitCode = 0;
  for (const kpi of chosen) {
    try {
      exitCode = Math.max(exitCode, await runKpi(kpi, { argv, root, dir, env, date, log }));
    } catch (error) {
      fail(`${kpi.id}: no reading, nothing recorded: ${error.message}`);
      exitCode = 1;
    }
  }
  return exitCode;
}

if (isMain(import.meta.url)) process.exitCode = await runSites();
