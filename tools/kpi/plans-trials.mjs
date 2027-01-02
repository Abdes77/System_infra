// KPI TOF3-KOF4 of part 42 (autobuild/archive/TOF3/SPEC.md, "KPIs of this track"), started by
// `node tools/kpi/plans.mjs --only KOF4 [--gate]`:
//
//         5,000 companies on trials, half with a card, 5,000 more that pay, 50 offers of two versions with a
//         limit, and since TOF3S05 1,000 signups whose payment page is open or that wait for their company:
//         `trials.running`, the first page and the last one (reached by the cursors of the pages before
//         it), and `trials.offers.figures` of all offers, 100 calls each through the staff's API. Target:
//         p95 of a page at most 50 ms, of the figures at most 150 ms.
//
// A database of its own, made, migrated and dropped here. Writes the reading as `TOF3-KOF4` into autobuild/kpi.json and a
// row into docs/KPI_LOG.md (step from KOF_STEP, default TOF3S01). Exits 0 once measured; with `--gate`, 1
// when the target is missed. Exits 1 without a reading when the measurement is no reading: pages or
// figures that do not hold what was stored, or too few calls. Run it alone: a busy machine is measured,
// not the code.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { psql } from '../db/lib.mjs';
import { logRow } from './k3.mjs';
import { gateExit, repoRoot, writeReading } from './lib.mjs';
import { p95 } from './limits.mjs';
import { DATABASE, plansEnv } from './plans-price.mjs';

/** With the track: `KOF4` alone is a reading of the offline track (T21C). */
export const KPI = 'TOF3-KOF4';
export const KOF4_COMPANIES = 5_000;
export const KOF4_OFFERS = 50;
export const KOF4_CALLS = 100;
export const KOF4_PAGE_MAX_MS = 50;
export const KOF4_FIGURES_MAX_MS = 150;
export const TARGET =
  'at 5,000 companies on trials and 50 offers of two versions: p95 of a page of trials.running <= 50 ms, first and last; p95 of the figures of all offers <= 150 ms';

const round = (value) => Math.round(value * 10) / 10;

/**
 * KOF4 from the result of tools/kpi/plans-figures.ts. The value is the slowest p95 as a share of its own
 * target, so that one number says whether both are met. Throws when the run says nothing about it.
 */
export function kof4Reading({ first, last, figures, trials, pages, offers, totals }) {
  for (const [name, times] of Object.entries({ first, last, figures })) {
    if (times.length < KOF4_CALLS) {
      throw new Error(`KOF4: ${name} was called ${times.length} times, fewer than ${KOF4_CALLS}`);
    }
  }
  if (trials !== KOF4_COMPANIES || pages !== KOF4_COMPANIES / 50) {
    throw new Error(
      `KOF4: the pages hold ${trials} trials on ${pages} pages, not ${KOF4_COMPANIES}`,
    );
  }
  if (offers !== KOF4_OFFERS)
    throw new Error(`KOF4: figures of ${offers} offers, not ${KOF4_OFFERS}`);
  if (totals.workspaces !== 2 * KOF4_COMPANIES || totals.paying !== KOF4_COMPANIES) {
    throw new Error(
      `KOF4: the figures count ${totals.workspaces} workspaces and ${totals.paying} paying`,
    );
  }
  const ms = { first: p95(first), last: p95(last), figures: p95(figures) };
  const shares = [
    ms.first / KOF4_PAGE_MAX_MS,
    ms.last / KOF4_PAGE_MAX_MS,
    ms.figures / KOF4_FIGURES_MAX_MS,
  ];
  const value = Math.round(Math.max(...shares) * 1000) / 1000;
  const detail =
    `${trials} running trials: p95 of the first page ${round(ms.first)} ms, of the last (${pages}) ` +
    `${round(ms.last)} ms; figures of ${offers} offers of two versions over ${totals.workspaces} ` +
    `companies ${round(ms.figures)} ms; ${KOF4_CALLS} calls each`;
  // Judged unrounded.
  return { value, pass: shares.every((share) => share <= 1), detail };
}

// ---------------------------------------------------------------------------------------------
// The run.

const started = Date.now();
const since = () => `${((Date.now() - started) / 1000).toFixed(1)} s`;
let child = null;

/** Runs a command to its end and answers its standard output. */
function run(command, args, env) {
  return new Promise((resolve, reject) => {
    child = spawn(command, args, { cwd: repoRoot, env, stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.once('error', reject);
    child.once('exit', (code) => {
      child = null;
      if (code === 0) resolve(out);
      else reject(new Error(`${command} ${args[0]} ended with ${code}: ${out.slice(-2000)}`));
    });
  });
}

function cleanUp() {
  child?.kill('SIGKILL');
  try {
    psql(`drop database if exists ${DATABASE} with (force)`);
  } catch (error) {
    console.error(`kpi:plans: could not drop ${DATABASE}: ${error.message}`);
  }
}

async function measureKof4() {
  await run(process.execPath, [join(repoRoot, 'tools/db/ensure.mjs')], process.env);
  psql(`drop database if exists ${DATABASE} with (force)`);
  psql(`create database ${DATABASE} owner erp_migrator`);
  await run('pnpm', ['db:migrate'], plansEnv(process.env));
  console.log(`kpi:plans: ${DATABASE} is ready (${since()})`);
  const env = {
    ...plansEnv({ ...process.env, ...parseEnv(readFileSync(join(repoRoot, '.env.test'), 'utf8')) }),
    TSX_TSCONFIG_PATH: join(repoRoot, 'tools/dev/tsconfig.json'),
  };
  const config = JSON.stringify({
    companies: KOF4_COMPANIES,
    offers: KOF4_OFFERS,
    calls: KOF4_CALLS,
  });
  const worker = join(repoRoot, 'tools', 'kpi', 'plans-figures.ts');
  const out = await run(process.execPath, ['--import', 'tsx', worker, config], env);
  for (const line of out.split('\n')) if (line.startsWith('PLAN ')) console.log(line);
  const line = out.split('\n').find((l) => l.startsWith('KOF4_RESULT '));
  if (!line) throw new Error('the worker gave no result');
  return kof4Reading(JSON.parse(line.slice('KOF4_RESULT '.length)));
}

/** Measures, writes the reading and answers the exit code: 1 without a reading, or with `--gate` on a miss. */
export async function measureTrials(argv) {
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      cleanUp();
      process.exit(1);
    });
  }
  let reading;
  try {
    reading = await measureKof4();
  } catch (error) {
    console.error(`kpi:plans: ${error instanceof Error ? error.message : error}; no reading`);
    return 1;
  } finally {
    cleanUp();
  }
  const verdict = reading.pass ? 'target met' : 'target missed';
  console.log(`${KPI}: ${reading.value}; ${reading.detail}; ${verdict}`);
  const entry = writeReading(KPI, { ...reading, target: TARGET });
  const date = new Date().toISOString().slice(0, 10);
  logRow(
    repoRoot,
    `| ${date} | ${process.env.KOF_STEP || 'TOF3S01'} | ${KPI} | ${reading.detail} | ${verdict}; node tools/kpi/plans.mjs --only KOF4 (whole run ${since()}) |`,
  );
  return gateExit(entry, argv);
}
