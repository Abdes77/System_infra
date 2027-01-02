// KPI TOF3-KOF5 of part 42 (autobuild/archive/TOF3/SPEC.md, "KPIs of this track"), started by
// `node tools/kpi/plans.mjs --only TOF3-KOF5 [--gate]`:
//
//         50 people at once at the last place of an offer, 20 rounds. 25 of them proved their address on
//         a version without a card, 25 start on the version with a card that staff offered since; every
//         payment page that was handed out is paid. Target: exactly one of the 50 has the offer, in 20
//         of 20 rounds, and it is counted once.
//
// The app's own procedures and the Stripe stand-in, in a database of its own, made, migrated and dropped
// here. Writes the reading as `TOF3-KOF5` into autobuild/kpi.json and a row into docs/KPI_LOG.md (step from
// KOF_STEP, default TOF3S03b). Exits 0 once measured; with `--gate`, 1 when the target is missed. Exits 1
// without a reading when the measurement is no reading: a round lost, or a person without an answer.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { psql } from '../db/lib.mjs';
import { logRow } from './k3.mjs';
import { gateExit, repoRoot, writeReading } from './lib.mjs';
import { DATABASE, plansEnv } from './plans-price.mjs';

/** With the track: `KOF5` alone is a reading of the offline track (T21C). */
export const KPI = 'TOF3-KOF5';
export const ROUNDS = 20;
export const PEOPLE = 50;
export const TARGET =
  'of 50 people at once at the last place of an offer, with and without a card, exactly 1 has it, in 20 of 20 rounds';

/**
 * The reading from the rounds of tools/kpi/plans-places.ts: in how many exactly one person has the offer and
 * it is counted once. Throws when the run says nothing about it.
 */
export function kof5Reading({ rounds }) {
  if (rounds.length !== ROUNDS) throw new Error(`KOF5 had ${rounds.length} rounds, not ${ROUNDS}`);
  for (const { card, cardless, refused } of rounds) {
    if (card + cardless + refused !== PEOPLE) {
      throw new Error(`KOF5: ${card + cardless + refused} answers in a round, not ${PEOPLE}`);
    }
  }
  const right = ({ card, cardless, uses }) => card + cardless === 1 && uses === 1;
  const value = rounds.filter(right).length;
  const sum = (key) => rounds.reduce((n, round) => n + round[key], 0);
  const detail =
    `${value} of ${ROUNDS} rounds with exactly one of ${PEOPLE} people at the last place; ` +
    `${sum('card')} got it with a card and paid, ${sum('cardless')} without; ${sum('refused')} were told that it is gone`;
  return { value, pass: value === ROUNDS, detail };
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

async function measureKof5() {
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
  const config = JSON.stringify({ rounds: ROUNDS, people: PEOPLE });
  const worker = join(repoRoot, 'tools', 'kpi', 'plans-places.ts');
  const out = await run(process.execPath, ['--import', 'tsx', worker, config], env);
  const line = out.split('\n').find((l) => l.startsWith('KOF5_RESULT '));
  if (!line) throw new Error('the worker gave no result');
  return kof5Reading(JSON.parse(line.slice('KOF5_RESULT '.length)));
}

/** Measures, writes the reading and answers the exit code: 1 without a reading, or with `--gate` on a miss. */
export async function measurePlaces(argv) {
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      cleanUp();
      process.exit(1);
    });
  }
  let reading;
  try {
    reading = await measureKof5();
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
    `| ${date} | ${process.env.KOF_STEP || 'TOF3S03b'} | ${KPI} | ${reading.detail} | ${verdict}; node tools/kpi/plans.mjs --only ${KPI} (whole run ${since()}) |`,
  );
  return gateExit(entry, argv);
}
