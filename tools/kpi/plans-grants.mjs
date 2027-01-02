// KPI TOF3-KOF6 of part 42 (autobuild/archive/TOF3/SPEC.md, "KPIs of this track"), started by
// `node tools/kpi/plans.mjs --only TOF3-KOF6 [--gate]`:
//
//         200 companies that pay and are given another price by staff, half of them a higher one. The
//         sweep is stopped for each after each of its parts and run again; two periods go by. Target: the
//         bills of both periods have the right amount for 200 of 200, each was told by one mail, and
//         nothing is billed, credited or prorated in between. What is right is reckoned from the days
//         alone: a lower price from the next bill on, a higher one from the first period that begins 14
//         days or more after the mail.
//
// The sweep and its job with the Stripe stand-in, in a database of its own, made, migrated and dropped here.
// Writes the reading as `TOF3-KOF6` into autobuild/kpi.json and a row into docs/KPI_LOG.md (step from
// KOF_STEP, default TOF3S07). Exits 0 once measured; with `--gate`, 1 when the target is missed. Exits 1 without
// a reading when the measurement is no reading: a company lost, or a group that is missing.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { psql } from '../db/lib.mjs';
import { logRow } from './k3.mjs';
import { gateExit, repoRoot, writeReading } from './lib.mjs';
import { DATABASE, plansEnv } from './plans-price.mjs';

/** With the track: every KPI of it has the track's id (autobuild/COORDINATION.md section 7). */
export const KPI = 'TOF3-KOF6';
export const COMPANIES = 200;
/** The sweep is stopped at no fewer places than this. */
export const STOPS = 15;
export const TARGET =
  '200 of 200 companies with another price billed the right amount in both periods, with 0 charges or credits in between, the sweep stopped after each of its parts';

/** The reading from the companies of tools/kpi/plans-grants.ts. Throws when the run says nothing about it. */
export function kof6Reading({ stops, companies }) {
  if (companies.length !== COMPANIES) {
    throw new Error(`KOF6 had ${companies.length} companies, not ${COMPANIES}`);
  }
  if (stops < STOPS) throw new Error(`KOF6 stopped the sweep at ${stops} places, not ${STOPS}`);
  const higher = companies.filter((c) => c.higher);
  const waits = higher.filter((c) => c.bills.length === 2 && c.expected[0] !== c.expected[1]);
  if (higher.length !== COMPANIES / 2 || waits.length === 0 || waits.length === higher.length) {
    throw new Error('KOF6 lacks a group: higher, lower, told in time and told too late');
  }
  if (companies.some((c) => c.bills.length !== 2)) {
    throw new Error('KOF6: a company without its two bills');
  }
  const billed = ({ bills, expected }) => bills.every((amount, i) => amount === expected[i]);
  const value = companies.filter((c) => billed(c) && c.mails === 1).length;
  const between = companies.reduce((n, c) => n + c.between, 0);
  const detail =
    `${value} of ${COMPANIES} companies were told once and billed the right amount twice ` +
    `(${higher.length} a higher price, of them ${waits.length} told less than 14 days before a period and billed the old one for it); ` +
    `${between} charges, credits or prorations in between; the sweep was stopped at ${stops} places`;
  return { value, pass: value === COMPANIES && between === 0, detail };
}

// ---------------------------------------------------------------------------------------------
// The run.

const started = Date.now();
const since = () => `${((Date.now() - started) / 1000).toFixed(1)} s`;
let child = null;
let inbox;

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
  if (inbox) rmSync(inbox, { recursive: true, force: true });
}

async function measureKof6() {
  await run(process.execPath, [join(repoRoot, 'tools/db/ensure.mjs')], process.env);
  psql(`drop database if exists ${DATABASE} with (force)`);
  psql(`create database ${DATABASE} owner erp_migrator`);
  await run('pnpm', ['db:migrate'], plansEnv(process.env));
  console.log(`kpi:plans: ${DATABASE} is ready (${since()})`);
  inbox = mkdtempSync(join(tmpdir(), 'kpi-plans-'));
  const env = {
    ...plansEnv({ ...process.env, ...parseEnv(readFileSync(join(repoRoot, '.env.test'), 'utf8')) }),
    FAKE_INBOX_DIR: inbox,
    TSX_TSCONFIG_PATH: join(repoRoot, 'tools/dev/tsconfig.json'),
  };
  const worker = join(repoRoot, 'tools', 'kpi', 'plans-grants.ts');
  const config = JSON.stringify({ companies: COMPANIES });
  const out = await run(process.execPath, ['--import', 'tsx', worker, config], env);
  const line = out.split('\n').find((l) => l.startsWith('KOF6_RESULT '));
  if (!line) throw new Error('the worker gave no result');
  return kof6Reading(JSON.parse(line.slice('KOF6_RESULT '.length)));
}

/** Measures, writes the reading and answers the exit code: 1 without a reading, or with `--gate` on a miss. */
export async function measureGrants(argv) {
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      cleanUp();
      process.exit(1);
    });
  }
  let reading;
  try {
    reading = await measureKof6();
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
    `| ${date} | ${process.env.KOF_STEP || 'TOF3S07'} | ${KPI} | ${reading.detail} | ${verdict}; node tools/kpi/plans.mjs --only ${KPI} (whole run ${since()}) |`,
  );
  return gateExit(entry, argv);
}
