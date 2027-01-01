// `node tools/kpi/plans.mjs [--only KOF1,KOF2] [--gate]`: the KPIs of part 42, plans, prices and
// offers (docs/design/part-42.md section 7). What KOF1 and KOF2 are is `tools/kpi/offer-cost.mjs`.
//
//  1. Database `erp_plans_kpi` is dropped, created, migrated and given the platform seed.
//  2. Each KPI runs in a child process (`node --import tsx tools/kpi/plans-child.ts <kpi>`) with the
//     test environment pointed at that database, against the real app.
//  3. The database is dropped.
//
// Each KPI is written into autobuild/kpi.json (with its target text) and a row of docs/KPI_LOG.md
// (step from KOF_STEP, default TOF1S07b), and one line is printed. In both files its id carries the
// track (`TOF1-KOF1`): KOF1 to KOF5 alone are the KPIs of the offline track (autobuild/
// COORDINATION.md, section 7). A measurement that broke records `value: null, pass: false`. Exit: 1
// when a measurement broke; with `--gate` also 1 when a reading misses its target; else 0. Run it
// alone on the machine: a busy one is measured, not the code.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { psql } from '../db/lib.mjs';
import { logRow } from './k3.mjs';
import { isMain, kpiVerdict, record, repoRoot } from './lib.mjs';
import { brokenReading, exitCodeOf } from './limits.mjs';
import { READINGS, TARGETS } from './offer-cost.mjs';

export const DATABASE = 'erp_plans_kpi';
export const KPIS = ['KOF1', 'KOF2'];
export const MEASURE_MAX_MS = 5 * 60_000;
/** The id under which a reading is kept. */
export const recordId = (id) => `TOF1-${id}`;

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

/** The KPI_LOG row of a reading. */
export function logLine(date, step, id, entry) {
  const verdict = { none: 'measurement broke', pass: 'target met', missed: 'target missed' };
  return (
    `| ${date} | ${step} | ${recordId(id)} | ${entry.value ?? 'no reading'}: ${entry.detail} | ` +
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
        readings[id] = READINGS[id](await measured(id, env));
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
    const { entry } = record(recordId(id), { ...readings[id], target: TARGETS[id] }, []);
    logRow(repoRoot, logLine(date, step, id, entry));
    console.log(`${id}: ${entry.value ?? 'no reading'}; ${entry.detail}; ${kpiVerdict(entry)}`);
    return entry;
  });
  process.exit(exitCodeOf(entries, args.gate));
}

if (isMain(import.meta.url)) await main();
