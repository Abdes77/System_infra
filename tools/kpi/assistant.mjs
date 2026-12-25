// `pnpm kpi:assistant [--gate] [--only KTAS8F,KAS1]`: the readings of the assistant (docs/design/part-46.md).
// Each KPI is one row of `KPIS`: its test file, the line `<line> {json}` that file prints, its
// target and how the line is judged. The test files of the asked KPIs run once, one after the
// other in one run of Vitest with `KAS_FULL=1` (a test may then measure in full), so nothing else
// of the suite competes with a measurement.
//
// Each reading goes to autobuild/kpi.json and as a row to docs/KPI_LOG.md (step from `KAS_STEP`,
// default `manual`). A failed run, and a line that is missing, printed twice or not readable,
// records `value: null, pass: false` in place of an older reading and exits 1. Exit 1 too with
// `--gate` when a target is missed; else 0.
import { spawnSync } from 'node:child_process';
import { logRow } from './k3.mjs';
import { isMain, kpiVerdict, record, repoRoot } from './lib.mjs';

const finite = (...numbers) => numbers.every((n) => typeof n === 'number' && Number.isFinite(n));

export const KTAS8F_MAX_MS = 5;
export const KTAS8F_MIN_QUERIES = 50;
export const KAS2_MIN_CASES = 10_000;
export const KAS1_CELLS = 16;

/** `read` gives `{ value, pass, detail }` of the line's JSON, or null when it is not complete. */
export const KPIS = {
  KTAS8F: {
    file: 'packages/server/test/assistant/find.test.ts',
    line: 'KTAS8F_RESULT',
    target: `findActions at most ${KTAS8F_MAX_MS} ms at p95 over all procedures`,
    read(r) {
      if (!finite(r?.p95Ms, r?.queries) || r.p95Ms < 0 || r.queries < KTAS8F_MIN_QUERIES) {
        return null;
      }
      return {
        value: r.p95Ms,
        pass: r.p95Ms <= KTAS8F_MAX_MS,
        detail: `findActions p95 ${r.p95Ms} ms over ${r.queries} queries`,
      };
    },
  },
  KAS2: {
    file: 'packages/server/test/assistant/decide.test.ts',
    line: 'KAS2_RESULT',
    target: `0 of at least ${KAS2_MIN_CASES.toLocaleString('en-US')} generated decisions differ`,
    read(r) {
      if (!Number.isInteger(r?.cases) || !Number.isInteger(r.wrong)) return null;
      if (r.cases < KAS2_MIN_CASES || r.wrong < 0 || r.wrong > r.cases) return null;
      return {
        value: r.wrong,
        pass: r.wrong === 0,
        detail: `${r.wrong} of ${r.cases} generated decisions differ`,
      };
    },
  },
  KAS1: {
    file: 'packages/server/test/assistant/parity.test.ts',
    line: 'KAS1_RESULT',
    target: '100 % of all procedures give the same answer through both doors',
    read(r) {
      const { procedures, cells, compared, same } = r ?? {};
      if (![procedures, cells, compared, same].every(Number.isInteger)) return null;
      // Every procedure at least once in every cell; the short run of the suite is no reading.
      if (procedures < 1 || cells !== KAS1_CELLS || compared < procedures * cells) return null;
      if (same < 0 || same > compared) return null;
      return {
        // Rounded down, so that one difference never reads as 100.
        value: Math.floor((same / compared) * 10_000) / 100,
        pass: same === compared,
        detail: `${same} of ${compared} answers the same: ${procedures} procedures in ${cells} cells`,
      };
    },
  },
};

/** `--gate` and `--only <ids>` (or `--only=<ids>`); anything else throws. */
export function parseArgs(argv, kpis = KPIS) {
  let only = null;
  let gate = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') continue;
    if (arg === '--gate') gate = true;
    else if (arg === '--only') only = argv[++i] ?? '';
    else if (arg.startsWith('--only=')) only = arg.slice('--only='.length);
    else throw new Error(`unknown argument "${arg}"`);
  }
  if (only === null) return { gate, ids: Object.keys(kpis) };
  const ids = [...new Set(only.split(',').map((id) => id.trim()))].filter(Boolean);
  if (ids.length === 0 || !ids.every((id) => Object.hasOwn(kpis, id))) {
    throw new Error(`--only takes KPI ids of ${Object.keys(kpis).join(', ')}; got "${only}"`);
  }
  return { gate, ids };
}

/** The reading of one KPI from what the run printed; without one, `value` null and why. */
export function readingOf(kpi, { status, stdout }) {
  const none = (why) => ({ value: null, pass: false, detail: `no reading: ${why}` });
  if (status !== 0) return none(`the test run failed (${status})`);
  const lines = stdout.split('\n').filter((l) => l.startsWith(`${kpi.line} `));
  if (lines.length !== 1) return none(`${lines.length} lines ${kpi.line} instead of one`);
  let parsed;
  try {
    parsed = JSON.parse(lines[0].slice(kpi.line.length + 1));
  } catch {
    return none(`the line ${kpi.line} is not JSON`);
  }
  return kpi.read(parsed) ?? none(`the line ${kpi.line} is not complete`);
}

function runTests(files) {
  // The default reporter shows what a test prints.
  const r = spawnSync('pnpm', ['test', ...files, '--no-file-parallelism', '--reporter=default'], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, KAS_FULL: '1' },
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 64 * 1024 * 1024,
  });
  process.stdout.write(r.stdout ?? '');
  return { status: r.status ?? r.error?.message ?? r.signal, stdout: r.stdout ?? '' };
}

/** Runs the test files of the asked KPIs, records every reading and answers the exit code. */
export function measure(
  argv,
  { run = runTests, kpis = KPIS, root = repoRoot, env = process.env } = {},
) {
  const { gate, ids } = parseArgs(argv, kpis);
  const result = run([...new Set(ids.map((id) => kpis[id].file))]);
  const date = new Date().toISOString().slice(0, 10);
  let exitCode = 0;
  for (const id of ids) {
    const { target } = kpis[id];
    const reading = readingOf(kpis[id], result);
    const { entry } = record(id, { ...reading, target }, argv, root);
    const verdict = { pass: 'target met', missed: 'target missed', none: 'not measured' }[
      kpiVerdict(entry)
    ];
    const detail = reading.detail.replace(/\s+/g, ' ').replaceAll('|', '/');
    logRow(
      root,
      `| ${date} | ${env.KAS_STEP || 'manual'} | ${id} | ${detail} | ${verdict}; ${target} |`,
    );
    console.log(`${id}: ${detail}; ${verdict}`);
    if (reading.value === null || (gate && !reading.pass)) exitCode = 1;
  }
  return exitCode;
}

if (isMain(import.meta.url)) {
  try {
    process.exitCode = measure(process.argv.slice(2));
  } catch (error) {
    console.error(`kpi:assistant: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
