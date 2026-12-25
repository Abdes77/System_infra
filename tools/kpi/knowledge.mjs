// `node tools/kpi/knowledge.mjs [--only KWS14,KWS15] [--gate]`: the KPIs of the knowledge base
// (track TWS5). One file per KPI in `tools/kpi/knowledge/`, named as the id in lower case, each
// exporting `{ id, target, measure }`; `measure()` resolves to `{ value, pass, detail }`. The
// folder is read, so a KPI is added by adding its file. TWS5-SPEED takes minutes and gigabytes:
// name the others with `--only` when it is not wanted.
//
// Each reading goes into autobuild/kpi.json and a row of docs/KPI_LOG.md (step from KWS_STEP).
// Exit: 2 for an unknown id (the known ones are printed); 1 when a measurement broke (recorded as
// `value: null`), or with `--gate` when a reading misses its target; else 0.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { logRow } from './k3.mjs';
import { isMain, record, repoRoot, writeReading } from './lib.mjs';
import { defaultRun, runSuite } from './suite.mjs';

export const KPI_DIR = join(repoRoot, 'tools', 'kpi', 'knowledge');
/** The step a reading is written under without KWS_STEP. */
export const DEFAULT_STEP = 'TWS5S11';
const KPI_FILE = /^([a-z]+\d+(?:-[a-z]+)?)\.mjs$/;

/** The ids of the folder's files, by letters and then by number. */
export function knownKpis(dir = KPI_DIR) {
  return readdirSync(dir)
    .map((name) => KPI_FILE.exec(name)?.[1].toUpperCase())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

/** The KPIs `--only A,B` (or `--only=A,B`) names, all without it; an unknown id throws. */
export function selectKpis(argv, known) {
  let only = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--only') only = argv[++i] ?? '';
    else if (argv[i].startsWith('--only=')) only = argv[i].slice('--only='.length);
  }
  if (only === null) return [...known];
  const ids = only
    .split(',')
    .map((id) => id.trim().toUpperCase())
    .filter(Boolean);
  if (ids.length === 0 || ids.some((id) => !known.includes(id))) {
    throw new Error(`--only takes KPI ids of ${known.join(', ')}; got "${only}"`);
  }
  return known.filter((id) => ids.includes(id));
}

/**
 * A measurement by test files: the value is the number of failed cases. Fewer than `minCases`, a
 * case that did not run, or a run that failed outside its cases is no measurement (it throws).
 * `run` is the seam of `runSuite`.
 */
export function measureSuite(paths, { minCases, run = defaultRun }) {
  let report = null;
  const summary = runSuite(paths, {
    minCases,
    run: (given, outFile) => {
      run(given, outFile);
      if (existsSync(outFile)) report = JSON.parse(readFileSync(outFile, 'utf8'));
    },
  });
  const { total, passed, failed } = summary;
  if (passed + failed < total) {
    throw new Error(`${total - passed - failed} of ${total} cases did not run`);
  }
  if (failed === 0 && report?.success === false) {
    throw new Error('the test run failed outside its cases');
  }
  return { value: failed, pass: failed === 0, detail: `${total} cases, ${failed} failed` };
}

async function loadKpi(dir, id) {
  const kpi = await import(pathToFileURL(join(dir, `${id.toLowerCase()}.mjs`)).href);
  if (kpi.id !== id || typeof kpi.target !== 'string' || typeof kpi.measure !== 'function') {
    throw new Error(`${id.toLowerCase()}.mjs must export id "${id}", target and measure`);
  }
  return kpi;
}

/** Runs the selected measurements and returns the exit code. */
export async function runKpis(
  argv = process.argv.slice(2),
  { dir = KPI_DIR, root = repoRoot, log = console.log, step = process.env.KWS_STEP } = {},
) {
  let ids;
  try {
    ids = selectKpis(argv, knownKpis(dir));
  } catch (error) {
    log(String(error.message));
    return 2;
  }
  let exitCode = 0;
  const row = (id, reading, note) => {
    const date = new Date().toISOString().slice(0, 10);
    const cell = (text) => String(text).replace(/\s+/g, ' ').replaceAll('|', '/');
    logRow(
      root,
      `| ${date} | ${step || DEFAULT_STEP} | ${id} | ${cell(reading)} | ${cell(note)} |`,
    );
  };
  for (const id of ids) {
    let target;
    try {
      const kpi = await loadKpi(dir, id);
      target = kpi.target;
      const { value, pass, detail } = await kpi.measure();
      if (typeof value !== 'number') throw new Error('the measurement gave no value');
      const result = record(id, { value, target, pass, detail }, argv, root);
      exitCode = Math.max(exitCode, result.exitCode);
      const verdict = result.verdict === 'pass' ? 'target met' : 'target missed';
      row(id, value, `${verdict}; ${detail}`);
      log(`${id}: ${value} (${verdict}; ${detail})`);
    } catch (error) {
      const why = String(error?.message ?? error);
      writeReading(id, { value: null, target, pass: false, detail: why }, root);
      row(id, 'no reading', why);
      log(`${id}: not measured: ${why}`);
      exitCode = 1;
    }
  }
  return exitCode;
}

// No top-level await: the files of the folder import `measureSuite` from here.
if (isMain(import.meta.url)) {
  runKpis().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error);
      process.exitCode = 1;
    },
  );
}
