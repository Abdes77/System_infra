// `node tools/kpi/plans.mjs [--only KOF1,KOF2] [--gate]`: KOF1 and KOF2, what an offer costs a normal
// request (docs/design/part-42.md section 7, "Scale and switching off"; TOF1S07b).
//
//  1. Database `erp_plans_kpi` is dropped, created, migrated and given the platform seed.
//  2. Each KPI runs in a child process (`node --import tsx tools/kpi/plans-child.ts <kpi>`) with the
//     test environment pointed at that database, against the real app:
//     - KOF1 the kinds of record: `records.list` of a company whose offer names two kinds and of one
//       without an offer, interleaved, 1,000 calls each: the p95 with them is at most 1 ms more. And
//       `tenant_offer_kinds` of 1,000 different companies among 5,000: p95 at most 2 ms.
//     - KOF2 the exact count: `countLiveUpTo` at 5,000 records, 1,000 times: p95 at most 5 ms. And 50
//       creates at once at 499 of 500: they pass the limit by at most 49, the next one is refused.
//  3. The database is dropped.
//
// Each KPI is written into autobuild/kpi.json (with its target text) and a row of docs/KPI_LOG.md
// (step from KOF_STEP, default TOF1S07b), and one line is printed. A measurement that broke records
// `value: null, pass: false`. Exit: 1 when a measurement broke; with `--gate` also 1 when a reading
// misses its target; else 0. Run it alone on the machine: a busy one is measured, not the code.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { psql } from '../db/lib.mjs';
import { logRow } from './k3.mjs';
import { isMain, kpiVerdict, record, repoRoot } from './lib.mjs';
import { brokenReading, exitCodeOf, p95, percentile } from './limits.mjs';

export const DATABASE = 'erp_plans_kpi';
export const KPIS = ['KOF1', 'KOF2'];
export const MEASURE_MAX_MS = 5 * 60_000;

export const KOF1_MORE_MAX_MS = 1;
export const KOF1_READ_MAX_MS = 2;
export const KOF1_COMPANIES = 5_000;
export const KOF2_COUNT_MAX_MS = 5;
export const KOF2_RECORDS = 5_000;
export const KOF2_AT_ONCE = 50;
export const KOF2_LIMIT = 500;
/** The fewest samples a p95 is taken of. */
export const MIN_SAMPLES = 1_000;

export const TARGETS = {
  KOF1: 'records.list p95 with the kinds of an offer <= 1 ms more than without, interleaved; reading the kinds at 5,000 companies p95 <= 2 ms',
  KOF2: 'the exact count at 5,000 records p95 <= 5 ms; 50 creates at once at 499 of 500 pass the limit by at most 49, the next one is refused',
};

const round = (value) => Math.round(value * 1000) / 1000;

/** `--only KOF1,KOF2` (or `--only=KOF1`) and `--gate`. */
export function parseArgs(argv = process.argv.slice(2)) {
  const at = argv.findIndex((arg) => arg === '--only' || arg.startsWith('--only='));
  if (at < 0) return { gate: argv.includes('--gate'), kpis: KPIS };
  const given = argv[at] === '--only' ? (argv[at + 1] ?? '') : argv[at].slice('--only='.length);
  const ids = given.split(',').map((id) => id.trim().toUpperCase());
  if (ids.some((id) => !KPIS.includes(id))) {
    throw new Error(`--only takes KPI ids of ${KPIS.join(', ')}; got "${given}"`);
  }
  return { gate: argv.includes('--gate'), kpis: KPIS.filter((id) => ids.includes(id)) };
}

function enough(id, ...lists) {
  const fewest = Math.min(...lists.map((list) => list.length));
  if (fewest < MIN_SAMPLES)
    throw new Error(`${id} took ${fewest} samples, fewer than ${MIN_SAMPLES}`);
}

/** KOF1: the value is the p95 of the list with kinds less the one without. */
export function kof1Reading(r) {
  enough('KOF1', r.withMs, r.withoutMs, r.readMs);
  if (r.notOk > 0) throw new Error(`KOF1: ${r.notOk} calls did not answer 200`);
  if (r.companies < KOF1_COMPANIES) throw new Error(`KOF1 had ${r.companies} companies`);
  const more = round(p95(r.withMs) - p95(r.withoutMs));
  const read = round(p95(r.readMs));
  return {
    value: more,
    pass: more <= KOF1_MORE_MAX_MS && read <= KOF1_READ_MAX_MS,
    detail:
      `records.list p95 ${round(p95(r.withMs))} ms with kinds, ${round(p95(r.withoutMs))} ms without ` +
      `(p50 ${round(percentile(r.withMs, 0.5))} / ${round(percentile(r.withoutMs, 0.5))}), ` +
      `${r.withMs.length} interleaved calls each; reading the kinds p95 ${read} ms ` +
      `(p50 ${round(percentile(r.readMs, 0.5))}) over ${r.readMs.length} of ${r.companies} companies`,
  };
}

/** KOF2: the value is the p95 of the count. */
export function kof2Reading(r) {
  enough('KOF2', r.countMs);
  if (r.counted !== KOF2_RECORDS) throw new Error(`KOF2 counted ${r.counted} records`);
  if (r.made + r.refused !== KOF2_AT_ONCE) {
    throw new Error(
      `KOF2: ${KOF2_AT_ONCE - r.made - r.refused} creates answered neither 200 nor 402`,
    );
  }
  const value = round(p95(r.countMs));
  const most = KOF2_LIMIT + KOF2_AT_ONCE - 1;
  const held = r.live <= most && r.live === KOF2_LIMIT - 1 + r.made && r.nextRefused;
  return {
    value,
    pass: value <= KOF2_COUNT_MAX_MS && held,
    detail:
      `the count at ${r.counted} records p95 ${value} ms (p50 ${round(percentile(r.countMs, 0.5))}), ` +
      `${r.countMs.length} times; ${KOF2_AT_ONCE} creates at once at ${KOF2_LIMIT - 1} of ${KOF2_LIMIT}: ` +
      `${r.made} made, ${r.refused} refused, ${r.live} records (at most ${most}), ` +
      `the next one ${r.nextRefused ? 'refused' : 'NOT refused'}`,
  };
}

/** The KPI_LOG row of a reading. */
export function logLine(date, step, id, entry) {
  const verdict = { none: 'measurement broke', pass: 'target met', missed: 'target missed' };
  return (
    `| ${date} | ${step} | ${id} | ${entry.value ?? 'no reading'}: ${entry.detail} | ` +
    `${verdict[kpiVerdict(entry)]}; node tools/kpi/plans.mjs |`
  );
}

/** The test environment (.env.test) with every database URL pointed at `DATABASE`. */
export function plansEnv(base = process.env, root = repoRoot) {
  const test = parseEnv(readFileSync(join(root, '.env.test'), 'utf8'));
  const kept = Object.entries(base).filter(([name]) => !name.includes('DATABASE_URL'));
  const out = { ...Object.fromEntries(kept), ...test };
  for (const [name, value] of Object.entries(test)) {
    if (!name.includes('DATABASE_URL')) continue;
    const url = new URL(value);
    url.pathname = `/${DATABASE}`;
    out[name] = url.toString();
  }
  out.FAKE_INBOX_DIR = join('.tmp', 'kpi-plans', 'inbox');
  out.FAKE_EGRESS_DIR = join('.tmp', 'kpi-plans', 'egress');
  // The test domain counts as a local run, so the sign-ins of the workspaces share no count.
  out.NODE_ENV = 'test';
  // The product's transaction limits, not the test value; the installation only observes.
  delete out.TENANT_TX_LIMIT_MS;
  delete out.LIMITS_ENFORCE;
  out.TSX_TSCONFIG_PATH = join(root, 'tools/dev/tsconfig.json');
  return out;
}

const children = new Set();

/** Runs a command to its end; its output when `capture`, else shown. Fails on another code than 0. */
function run(command, args, env, { capture = false, timeout = 10 * 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const stdio = ['ignore', capture ? 'pipe' : 'inherit', 'inherit'];
    const child = spawn(command, args, {
      cwd: repoRoot,
      env,
      stdio,
      timeout,
      killSignal: 'SIGKILL',
    });
    children.add(child);
    let out = '';
    child.stdout?.on('data', (chunk) => {
      out += chunk;
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      children.delete(child);
      if (code === 0) resolve(out);
      else reject(new Error(`${[command, ...args].join(' ')} ended with ${code ?? signal}`));
    });
  });
}

async function buildDatabase(env) {
  await run(process.execPath, ['tools/db/ensure.mjs'], env);
  psql(`drop database if exists ${DATABASE} with (force)`);
  psql(`create database ${DATABASE} owner erp_migrator`);
  await run('pnpm', ['exec', 'tsx', 'packages/db/src/migrate.ts'], env);
  await run('pnpm', ['exec', 'tsx', 'tools/seed/platform.mjs'], env);
}

/** Runs the child of one KPI and answers the JSON of its `KOF_RESULT {json}` line. */
async function measured(id, env) {
  const args = ['--import', 'tsx', 'tools/kpi/plans-child.ts', id];
  const out = await run(process.execPath, args, env, { capture: true, timeout: MEASURE_MAX_MS });
  const line = out.split('\n').find((l) => l.startsWith('KOF_RESULT '));
  if (!line) throw new Error(`plans-child ${id} printed no result`);
  return JSON.parse(line.slice('KOF_RESULT '.length));
}

async function main() {
  let args;
  try {
    args = parseArgs();
  } catch (error) {
    console.error(`kpi plans: ${error.message}`);
    process.exit(2);
  }
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      for (const child of children) child.kill('SIGKILL');
      process.exit(1);
    });
  }
  const env = plansEnv();
  const readings = {};
  try {
    await buildDatabase(env);
    for (const id of args.kpis) {
      try {
        readings[id] = { KOF1: kof1Reading, KOF2: kof2Reading }[id](await measured(id, env));
      } catch (error) {
        readings[id] = brokenReading(error);
      }
    }
  } catch (error) {
    for (const id of args.kpis) readings[id] ??= brokenReading(error);
  } finally {
    psql(`drop database if exists ${DATABASE} with (force)`);
  }
  const date = new Date().toISOString().slice(0, 10);
  const step = process.env.KOF_STEP || 'TOF1S07b';
  const entries = args.kpis.map((id) => {
    const { entry } = record(id, { ...readings[id], target: TARGETS[id] }, []);
    logRow(repoRoot, logLine(date, step, id, entry));
    console.log(`${id}: ${entry.value ?? 'no reading'}; ${entry.detail}; ${kpiVerdict(entry)}`);
    return entry;
  });
  process.exit(exitCodeOf(entries, args.gate));
}

if (isMain(import.meta.url)) await main();
