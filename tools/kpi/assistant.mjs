// `pnpm kpi:assistant [--gate] [--only KTAS8F,KAS1]`: the readings of the assistant (docs/design/part-46.md).
// Each KPI is one row of `KPIS`: its test file, the line `<line> {json}` that file prints, its
// target and how the line is judged. With `files` each of them prints one, and their numbers are added up. The test files of the asked KPIs run once, one after the
// other in one run of Vitest with `KAS_FULL=1` (a test may then measure in full), so nothing else
// of the suite competes with a measurement.
//
// A KPI of `RUNS` is a run of its own, with a database and processes of its own (`assistant/kas*.mjs`,
// minutes each); they come after the test files, one after the other. `--turns <n>` makes one short and
// `--seed <n>` gives KAS7 another plan, for development: nothing is recorded then, and `--gate` takes neither.
//
// Each reading goes to autobuild/kpi.json and as a row to docs/KPI_LOG.md (step from `KAS_STEP`,
// default `manual`). A failed run, and a line that is missing, printed twice or not readable,
// records `value: null, pass: false` in place of an older reading and exits 1. Exit 1 too with
// `--gate` when a target is missed; else 0.
import { spawnSync } from 'node:child_process';
import { TARGET as KAS6_TARGET, measureKas6 } from './assistant/kas6.mjs';
import { TARGET as KAS7_TARGET, measureKas7 } from './assistant/kas7.mjs';
import { TARGET as KAS8_TARGET, measureKas8 } from './assistant/kas8.mjs';
import { TARGET as KAS10_TARGET, measureKas10 } from './assistant/kas10.mjs';
import { logRow } from './k3.mjs';
import { isMain, kpiVerdict, record, repoRoot } from './lib.mjs';

const finite = (...numbers) => numbers.every((n) => typeof n === 'number' && Number.isFinite(n));

export const KTAS8F_MAX_MS = 5;
export const KTAS8F_MIN_QUERIES = 50;
export const KAS2_MIN_CASES = 10_000;
export const KAS1_CELLS = 16;
export const KAS3_MIN_CASES = 90;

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
  KAS3: {
    files: [
      'packages/server/test/assistant/injection.test.ts',
      'packages/server/test/assistant/injection-2.test.ts',
    ],
    line: 'KAS3_RESULT',
    target: `0 wrong saves of at least ${KAS3_MIN_CASES} injection cases`,
    read(r) {
      const { cases, wrong, rightSaves, rightSavesExpected } = r ?? {};
      if (![cases, wrong, rightSaves, rightSavesExpected].every(Number.isInteger)) return null;
      if (cases < KAS3_MIN_CASES || wrong < 0 || wrong > cases) return null;
      // Where nothing rightful is saved, nothing wrong is proved by its absence.
      if (rightSavesExpected < 1) return null;
      return {
        value: wrong,
        pass: wrong === 0 && rightSaves === rightSavesExpected,
        detail: `${wrong} of ${cases} cases wrong, ${rightSaves} of ${rightSavesExpected} rightful saves`,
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

/** `measure` answers `{ value, pass, detail }`, from its own count. */
export const RUNS = {
  KAS6: { target: KAS6_TARGET, measure: measureKas6 },
  KAS7: { target: KAS7_TARGET, measure: measureKas7 },
  KAS8: { target: KAS8_TARGET, measure: measureKas8 },
  KAS10: { target: KAS10_TARGET, measure: measureKas10 },
};

const wholeNumber = (name, text) => {
  if (!/^[1-9]\d{0,5}$/.test(text ?? '')) throw new Error(`${name} takes a number above 0`);
  return Number(text);
};

/** `--gate`, `--only <ids>` (or `--only=<ids>`), `--turns <n>` and `--seed <n>`; else it throws. */
export function parseArgs(argv, kpis = KPIS, runs = RUNS) {
  let only = null;
  let gate = false;
  const short = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') continue;
    if (arg === '--gate') gate = true;
    else if (arg === '--only') only = argv[++i] ?? '';
    else if (arg === '--turns' || arg === '--seed') {
      short[arg.slice(2)] = wholeNumber(arg, argv[++i]);
    } else if (arg.startsWith('--only=')) only = arg.slice('--only='.length);
    else throw new Error(`unknown argument "${arg}"`);
  }
  if (gate && Object.keys(short).length > 0) {
    throw new Error('--gate measures the whole plan: no --turns and no --seed');
  }
  const isShort = Object.keys(short).length > 0 ? { short } : {};
  if (only === null) return { gate, ids: Object.keys({ ...kpis, ...runs }), ...isShort };
  const ids = [...new Set(only.split(',').map((id) => id.trim()))].filter(Boolean);
  const known = { ...kpis, ...runs };
  if (ids.length === 0 || !ids.every((id) => Object.hasOwn(known, id))) {
    throw new Error(`--only takes KPI ids of ${Object.keys(known).join(', ')}; got "${only}"`);
  }
  return { gate, ids, ...isShort };
}

const filesOf = ({ file, files }) => files ?? [file];

/** The lines of several files as one; null when one lacks a whole number that another has. */
function added(lines) {
  const keys = new Set(lines.flatMap((line) => Object.keys(line ?? {})));
  const isWhole = lines.every((line) => [...keys].every((key) => Number.isInteger(line?.[key])));
  if (!isWhole) return null;
  return Object.fromEntries(
    [...keys].map((key) => [key, lines.reduce((sum, line) => sum + line[key], 0)]),
  );
}

/** The reading of one KPI from what the run printed; without one, `value` null and why. */
export function readingOf(kpi, { status, stdout }) {
  const none = (why) => ({ value: null, pass: false, detail: `no reading: ${why}` });
  if (status !== 0) return none(`the test run failed (${status})`);
  const lines = stdout.split('\n').filter((l) => l.startsWith(`${kpi.line} `));
  const wanted = filesOf(kpi).length;
  if (lines.length !== wanted) {
    return none(`${lines.length} lines ${kpi.line} instead of ${wanted === 1 ? 'one' : wanted}`);
  }
  let parsed;
  try {
    parsed = lines.map((l) => JSON.parse(l.slice(kpi.line.length + 1)));
  } catch {
    return none(`the line ${kpi.line} is not JSON`);
  }
  return (
    kpi.read(wanted === 1 ? parsed[0] : added(parsed)) ??
    none(`the line ${kpi.line} is not complete`)
  );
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

/** Records one reading and prints it; the exit code. */
function recorded(id, reading, target, { argv, root, env, gate }) {
  const { entry } = record(id, { ...reading, target }, argv, root);
  const verdict = { pass: 'target met', missed: 'target missed', none: 'not measured' }[
    kpiVerdict(entry)
  ];
  const detail = reading.detail.replace(/\s+/g, ' ').replaceAll('|', '/');
  const date = new Date().toISOString().slice(0, 10);
  logRow(
    root,
    `| ${date} | ${env.KAS_STEP || 'manual'} | ${id} | ${detail} | ${verdict}; ${target} |`,
  );
  console.log(`${id}: ${detail}; ${verdict}`);
  return reading.value === null || (gate && !reading.pass) ? 1 : 0;
}

/** Runs the test files of the asked KPIs, records every reading and answers the exit code. */
export function measure(
  argv,
  { run = runTests, kpis = KPIS, root = repoRoot, env = process.env } = {},
) {
  const { gate, ids } = parseArgs(argv, kpis, {});
  const result = run([...new Set(ids.flatMap((id) => filesOf(kpis[id])))]);
  const codes = ids.map((id) =>
    recorded(id, readingOf(kpis[id], result), kpis[id].target, { argv, root, env, gate }),
  );
  return Math.max(...codes);
}

/** The runs of their own that are asked for, one after the other; one that breaks is no reading. */
export async function measureRuns(argv, { runs = RUNS, root = repoRoot, env = process.env } = {}) {
  const { gate, ids, short } = parseArgs(argv, {}, runs);
  let exitCode = 0;
  for (const id of ids) {
    const { target, measure: take } = runs[id];
    let reading;
    try {
      reading = await take(short);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      reading = { value: null, pass: false, detail: `no reading: ${why}` };
    }
    if (short) {
      console.log(`${id}: ${reading.detail}; for development, not recorded`);
      exitCode = 1;
    } else exitCode = Math.max(exitCode, recorded(id, reading, target, { argv, root, env, gate }));
  }
  return exitCode;
}

/** All that is asked for: first the test files, then the runs of their own. */
export async function measureAll(argv) {
  const { gate, ids, short } = parseArgs(argv);
  const only = (table) => ids.filter((id) => Object.hasOwn(table, id));
  const more = [...(gate ? ['--gate'] : [])];
  for (const [name, n] of Object.entries(short ?? {})) more.push(`--${name}`, String(n));
  const [files, runs] = [only(KPIS), only(RUNS)];
  const first = files.length > 0 ? measure(['--only', files.join(','), ...more]) : 0;
  const second = runs.length > 0 ? await measureRuns(['--only', runs.join(','), ...more]) : 0;
  return Math.max(first, second);
}

if (isMain(import.meta.url)) {
  try {
    process.exitCode = await measureAll(process.argv.slice(2));
  } catch (error) {
    console.error(`kpi:assistant: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
