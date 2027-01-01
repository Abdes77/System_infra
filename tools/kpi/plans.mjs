// `node tools/kpi/plans.mjs [--only KOF3] [--gate]`: the KPIs of part 42, plans, prices and offers
// (autobuild/specs/TOF2/SPEC.md; docs/design/part-42.md). On the pattern of tools/kpi/billing.mjs: a
// database of its own, the product's own procedures and the Stripe stand-in; nothing is asked of Stripe.
//
//   KOF3  200 signups while the price of their plan changes 20 times: payment pages with the amount,
//         currency, interval, tax and total that `signup.terms` told last. A third without an offer, a
//         third with a trial with a card, a third with a trial without one, which pays when all have
//         begun and its trial is over. For 20 of them the price changes between the terms and the
//         start: each must be refused with `terms_changed`, read the new terms and start again. Target
//         200 of 200. What is charged is read from the stand-in's payment page, never from our tables.
//
// Writes the reading into autobuild/kpi.json and a row into docs/KPI_LOG.md (step from KOF_STEP, default
// TOF2S06). Exits 0 once measured; with `--gate`, 1 when the target is missed. Exits 1 without a reading
// when the measurement is no reading: a signup lost, fewer than 20 signups refused with `terms_changed`
// of those whose price was changed, or fewer than 5 different prices met. Removes its database, inbox
// and process at the end, also on SIGINT and SIGTERM.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { psql } from '../db/lib.mjs';
import { logRow } from './k3.mjs';
import { gateExit, isMain, repoRoot, writeReading } from './lib.mjs';

export const DATABASE = 'erp_plans_kpi';
export const SIGNUPS = 200;
export const CHANGES = 20;
export const MIN_PRICES = 5;
/** How many visitors at the same time. */
const LANES = 4;
export const KPIS = ['KOF3'];
export const TARGETS = {
  KOF3: '200 of 200 payment pages with the amount that was shown, over 20 changes of the price',
};

const FIELDS = ['amount', 'currency', 'interval', 'tax', 'total'];

/**
 * KOF3 from the rows of tools/kpi/plans-worker.ts: how many were charged exactly what they were shown
 * last. Throws when the run says nothing about it.
 */
export function kof3Reading({ rows, changes }) {
  if (rows.length !== SIGNUPS) throw new Error(`KOF3 had ${rows.length} signups, not ${SIGNUPS}`);
  if (changes !== CHANGES)
    throw new Error(`KOF3 changed the price ${changes} times, not ${CHANGES}`);
  const between = rows.filter((row) => row.between);
  const refused = between.filter((row) => row.changed > 0).length;
  if (refused < CHANGES) {
    throw new Error(
      `KOF3: ${refused} signups whose price changed after their terms got terms_changed, fewer than ${CHANGES}`,
    );
  }
  const prices = new Set(rows.map((row) => row.shown?.amount).filter((a) => a !== undefined));
  if (prices.size < MIN_PRICES) {
    throw new Error(`KOF3 met ${prices.size} different prices, fewer than ${MIN_PRICES}`);
  }
  const right = ({ shown, charged }) =>
    !!shown && !!charged && FIELDS.every((field) => shown[field] === charged[field]);
  const value = rows.filter(right).length;
  const kinds = ['none', 'card', 'cardless'].map((kind) => {
    const of = rows.filter((row) => row.kind === kind);
    if (of.length === 0) throw new Error(`KOF3 had no signup of the kind ${kind}`);
    return `${of.filter(right).length}/${of.length}`;
  });
  const again = rows.reduce((sum, row) => sum + row.changed, 0);
  const detail =
    `${value} of ${SIGNUPS} payment pages ask for what signup.terms told last, over ${changes} changes ` +
    `of the price and ${prices.size} prices: without an offer ${kinds[0]}, a trial with a card ` +
    `${kinds[1]}, one without that pays after it ${kinds[2]}; terms_changed ${again} times, for all ` +
    `${refused} whose price changed between the terms and the start`;
  return { value, pass: value === SIGNUPS, detail };
}

/** Which KPIs the arguments name; throws for one that is not here. */
export function wanted(argv) {
  const at = argv.indexOf('--only');
  if (at < 0) return KPIS;
  const id = argv[at + 1];
  if (!KPIS.includes(id)) throw new Error(`--only takes one of ${KPIS.join(', ')}, not ${id}`);
  return [id];
}

/** The local environment, pointed at the measurement's database; without a key for anything. */
export function plansEnv(base = {}) {
  const env = { ...base };
  for (const role of ['client', 'admin', 'migrator']) {
    const url = `postgres://erp_${role}:erp_${role}_local@localhost:5432/${DATABASE}`;
    env[`${role.toUpperCase()}_PLATFORM_DATABASE_URL`] = url;
    env[`${role.toUpperCase()}_TENANT_DATABASE_URL`] = url;
  }
  env.DISPATCH_TENANT_DATABASE_URL = `postgres://erp_dispatch:erp_dispatch_local@localhost:5432/${DATABASE}`;
  delete env.STRIPE_SECRET_KEY;
  delete env.RESEND_API_KEY;
  return env;
}

// ---------------------------------------------------------------------------------------------
// The run.

const started = Date.now();
const since = () => `${((Date.now() - started) / 1000).toFixed(1)} s`;
const children = new Set();
let inbox;

/** Runs a command to its end and answers its standard output; the rest is passed on. */
function run(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: repoRoot,
      env,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    children.add(child);
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.once('exit', (code) => {
      children.delete(child);
      if (code === 0) resolve(out);
      else reject(new Error(`${command} ${args[0]} ended with ${code}: ${out.slice(-2000)}`));
    });
  });
}

function cleanUp() {
  for (const child of children) child.kill('SIGKILL');
  try {
    psql(`drop database if exists ${DATABASE} with (force)`);
  } catch (error) {
    console.error(`kpi:plans: could not drop ${DATABASE}: ${error.message}`);
  }
  if (inbox) rmSync(inbox, { recursive: true, force: true });
}

async function measureKof3() {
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
  const config = JSON.stringify({ signups: SIGNUPS, changes: CHANGES, lanes: LANES });
  const worker = join(repoRoot, 'tools', 'kpi', 'plans-worker.ts');
  const out = await run(process.execPath, ['--import', 'tsx', worker, config], env);
  const line = out.split('\n').find((l) => l.startsWith('PLANS_ROWS '));
  if (!line) throw new Error('the worker gave no rows');
  return kof3Reading(JSON.parse(line.slice('PLANS_ROWS '.length)));
}

const MEASURES = { KOF3: measureKof3 };

async function main() {
  const step = process.env.KOF_STEP || 'TOF2S06';
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      cleanUp();
      process.exit(1);
    });
  }
  let exit = 0;
  for (const id of wanted(process.argv)) {
    let reading;
    try {
      reading = await MEASURES[id]();
    } catch (error) {
      console.error(`kpi:plans: ${error instanceof Error ? error.message : error}; no reading`);
      cleanUp();
      process.exit(1);
    }
    cleanUp();
    const verdict = reading.pass ? 'target met' : 'target missed';
    console.log(`${id}: ${reading.value}; ${reading.detail}; ${verdict}`);
    const entry = writeReading(id, { ...reading, target: TARGETS[id] });
    const date = new Date().toISOString().slice(0, 10);
    logRow(
      repoRoot,
      `| ${date} | ${step} | ${id} | ${reading.detail} | ${verdict}; node tools/kpi/plans.mjs --only ${id} (whole run ${since()}) |`,
    );
    exit ||= gateExit(entry);
  }
  process.exit(exit);
}

if (isMain(import.meta.url)) await main();
