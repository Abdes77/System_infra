// `node tools/kpi/revenue.mjs [--gate] [--histories <n>] [--seed <n>] [--fault <name>|all]`: KTB 10, whether what
// is stored of what companies paid, and what a unit of a test is worth by it, is right to the minor unit
// (docs/design/part-43.md; the rules are in autobuild/archive/TAB2/steps/TAB2-money.md).
//
//  1. Database `erp_revenue_kpi` is dropped, created and migrated; it is dropped at the end, whatever happens.
//  2. Child processes (tools/kpi/revenue-run.ts) play the histories of revenue-histories.ts, seeds `--seed`
//     (default 1) and the numbers after it: Stripe is a stand-in for each history; the companies, the
//     webhook's events (`onBillingEvent`), the daily reading (`revenuePart`) and the deletions
//     (`deleteTenant`) come in the order of the history. In every fifth history one delivery is cut off
//     at a write, and the event comes again or the daily reading has to find it.
//  3. When all are played, every row of `platform.revenue_entries` is compared with the generated ones, field by
//     field and both ways, and so is the value of every unit. An error nobody planted counts as a
//     difference too: the daily reading would hide a webhook that always fails.
//
// The reading is the number of histories with any difference; the target is 0. It is written into
// autobuild/kpi.json and docs/KPI_LOG.md (step from KTB_STEP, default TAB2S10b), only for 1,000 histories
// or more and without a fault. `--fault <name>` compares with the answer of a wrong arithmetic instead, `all`
// with those of all of them; it passes when each was found, and nothing else was wrong.
// Exit: 1 when the measurement broke or a fault was not found; with `--gate` also when the target is
// missed; 2 for wrong arguments; else 0. The whole command has 900 seconds.
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { psql } from '../db/lib.mjs';
import { logRow } from './k3.mjs';
import { isMain, kpiVerdict, record, repoRoot } from './lib.mjs';
import { brokenReading, exitCodeOf, limitsEnv, percentile } from './limits.mjs';

export const DATABASE = 'erp_revenue_kpi';
export const TARGET =
  'stored revenue and counted value equal the generated ones to the minor unit in 1,000 histories';
export const HISTORIES = 1000;
export const DEADLINE_MS = 900_000;
/** One history of so many has a delivery that is cut off. */
export const CUT_EVERY = 5;
/** The histories a child plays side by side. */
const AT_ONCE = 3;
const RUN_FILE = join(repoRoot, 'tools', 'kpi', 'revenue-run.ts');

// ---------- the pure parts (tools/kpi/test/revenue.test.ts) ----------

const isDatabaseUrl = (name) => name.includes('DATABASE_URL');

/** Throws unless there are database addresses and every one names the measurement's own database. */
export function assertOwnDatabase(env) {
  const names = Object.keys(env).filter((name) => isDatabaseUrl(name) && env[name]);
  if (names.length === 0) throw new Error('no database address is set');
  for (const name of names) {
    if (new URL(env[name]).pathname !== `/${DATABASE}`) {
      throw new Error(
        `${name} does not name ${DATABASE}: this measurement touches no other database`,
      );
    }
  }
}

/** The environment of the tests, pointed at the measurement's database; without a key of Stripe. */
export function revenueEnv(base = process.env) {
  const env = limitsEnv(base);
  for (const name of Object.keys(env)) {
    if (name.startsWith('STRIPE_')) delete env[name];
    else if (isDatabaseUrl(name)) {
      const url = new URL(env[name]);
      url.pathname = `/${DATABASE}`;
      env[name] = url.toString();
    }
  }
  env.FAKE_INBOX_DIR = join('.tmp', 'kpi-revenue', 'inbox');
  env.FAKE_EGRESS_DIR = join('.tmp', 'kpi-revenue', 'egress');
  return env;
}

/** The arguments of the command; throws for one that is unknown or no number. */
export function argsOf(argv = process.argv.slice(2)) {
  const { values } = parseArgs({
    args: argv,
    options: {
      gate: { type: 'boolean', default: false },
      histories: { type: 'string', default: String(HISTORIES) },
      seed: { type: 'string', default: '1' },
      fault: { type: 'string' },
    },
  });
  const whole = (name, min) => {
    if (!/^\d{1,8}$/.test(values[name]) || Number(values[name]) < min) {
      throw new Error(`--${name} takes a whole number from ${min}; got "${values[name]}"`);
    }
    return Number(values[name]);
  };
  const args = {
    gate: values.gate,
    histories: whole('histories', 1),
    seed: whole('seed', 0),
    ...(values.fault === undefined ? {} : { fault: values.fault }),
  };
  if (args.seed + args.histories > 100_000_000) throw new Error('a seed has at most eight digits');
  return args;
}

/** True when the run is the reading of the KPI, which is recorded. */
export const isReading = ({ histories, fault }) => fault === undefined && histories >= HISTORIES;

/** The reading of what the children answered. Throws when the run did not measure what it says. */
export function revenueReading({ seeds, fault, played, compared, seconds }) {
  if (new Set(played.map((p) => p.seed)).size !== seeds.length || played.length !== seeds.length) {
    throw new Error(`${played.length} histories were played, not ${seeds.length}`);
  }
  const sum = (field) => played.reduce((total, p) => total + p[field], 0);
  const cut = played.filter((p) => p.cut).length;
  const webhook = sum('webhook');
  const daily = sum('daily');
  // What neither of them stored came with the last reading before a deletion.
  const beforeDelete = compared.rows - webhook - daily;
  if (isReading({ histories: seeds.length, fault })) {
    if (cut < Math.floor(seeds.length / CUT_EVERY)) {
      throw new Error(`only ${cut} histories had a delivery that was cut off`);
    }
    if (webhook <= 0 || daily <= 0 || beforeDelete <= 0) {
      throw new Error(
        `not every way stored rows: webhook ${webhook}, daily reading ${daily}, before a deletion ${beforeDelete}`,
      );
    }
  }

  const wrong = new Map(compared.differences.map(({ seed, found }) => [seed, [...found]]));
  for (const { seed, problems } of played) {
    if (problems.length > 0) wrong.set(seed, [...(wrong.get(seed) ?? []), ...problems]);
  }
  // A row of no history belongs to none: it counts as one more.
  const strays = compared.stray.length > 0 ? 1 : 0;
  const different = wrong.size + strays;
  const examples = [...wrong]
    .slice(0, 5)
    .map(([seed, found]) => `seed ${seed}: ${found.slice(0, 3).join('; ')} (${found.length})`);
  if (strays) examples.push(`${compared.stray.length} rows of no history: ${compared.stray[0]}`);
  const ms = played.map((p) => p.ms);
  const detail =
    `${different} of ${seeds.length} histories (seeds ${seeds[0]} to ${seeds.at(-1)}) differ; ` +
    `${compared.rows} rows (webhook ${webhook}, daily reading ${daily}, before a deletion ${beforeDelete}) ` +
    `and ${compared.units} values compared; ${cut} deliveries cut off; one history p50 ` +
    `${Math.round(percentile(ms, 0.5))} ms, p95 ${Math.round(percentile(ms, 0.95))} ms; whole run ` +
    `${Math.round(seconds)} s${examples.length > 0 ? `; ${examples.join(' | ')}` : ''}`;
  if (fault === undefined) return { value: different, pass: different === 0, detail };

  const names = Object.entries(compared.faults);
  const missed = names.filter(([, n]) => n === 0).map(([name]) => name);
  return {
    value: compared.faulty,
    pass: names.length > 0 && missed.length === 0 && different === 0,
    detail:
      `${names.length - missed.length} of ${names.length} faults found (histories: ` +
      `${names.map(([name, n]) => `${name} ${n}`).join(', ')})` +
      `${missed.length > 0 ? `; NOT found: ${missed.join(', ')}` : ''}; without a fault ${detail}`,
  };
}

/** The row of docs/KPI_LOG.md. */
export function logLine(date, step, entry) {
  const verdict = { none: 'measurement broke', pass: 'target met', missed: 'target missed' };
  const detail = String(entry.detail).replaceAll('|', '/').replaceAll('\n', ' ');
  return `| ${date} | ${step} | KTB10 | ${entry.value ?? 'no reading'}: ${detail} | ${verdict[kpiVerdict(entry)]}; node tools/kpi/revenue.mjs |`;
}

// ---------- the run ----------

function dropDatabase() {
  psql(`drop database if exists ${DATABASE} with (force)`);
}

/** The children of one measurement: each is stopped at its end, or when its time is over. */
function childrenOf(env, end) {
  const running = new Set();
  let stopped = false;
  function run(args) {
    if (stopped) return Promise.reject(new Error('the measurement was stopped'));
    const child = spawn(process.execPath, args, {
      cwd: repoRoot,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    running.add(child);
    let out = '';
    let errors = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.stderr.on('data', (chunk) => {
      errors = (errors + chunk).slice(-4000);
    });
    return new Promise((resolve, reject) => {
      let isLate = false;
      const timer = setTimeout(
        () => {
          isLate = true;
          child.kill('SIGKILL');
        },
        Math.max(1, end - Date.now()),
      );
      child.once('error', reject);
      child.once('close', (code, signal) => {
        clearTimeout(timer);
        running.delete(child);
        if (code === 0) return resolve(out);
        if (!isLate && !stopped) console.error(errors);
        const why = isLate
          ? `not done within ${DEADLINE_MS / 1000} s`
          : `ended with ${code ?? signal}`;
        reject(new Error(`${args.slice(-2)[0]}: ${why}`));
      });
    });
  }
  return {
    run,
    /** One mode of revenue-run.ts, and what it answers. */
    async mode(name, config) {
      const out = await run(['--import', 'tsx', RUN_FILE, name, JSON.stringify(config)]);
      const line = out.split('\n').find((l) => l.startsWith('RESULT '));
      if (!line) throw new Error(`revenue-run ${name} answered nothing`);
      return JSON.parse(line.slice('RESULT '.length));
    },
    stop() {
      stopped = true;
      for (const child of running) child.kill('SIGKILL');
    },
  };
}

/** The numbers of `list` in `count` hands, dealt one by one. */
const dealt = (list, count) =>
  Array.from({ length: count }, (_, hand) => list.filter((_, i) => i % count === hand)).filter(
    (hand) => hand.length > 0,
  );

/** Plays and compares; see the top of this file. A run that breaks answers `value: null`. */
export async function measureKtb10({ histories, seed, fault }) {
  const started = Date.now();
  const env = revenueEnv();
  assertOwnDatabase(env);
  const children = childrenOf(env, started + DEADLINE_MS);
  const interrupted = (signal) => {
    children.stop();
    try {
      dropDatabase();
    } finally {
      process.exit(signal === 'SIGINT' ? 130 : 143);
    }
  };
  process.once('SIGINT', interrupted);
  process.once('SIGTERM', interrupted);
  try {
    await children.run([join(repoRoot, 'tools/db/ensure.mjs')]);
    dropDatabase();
    psql(`create database ${DATABASE} owner erp_migrator`);
    await children.run(['--import', 'tsx', join(repoRoot, 'packages/db/src/migrate.ts')]);
    await children.mode('prepare', { fault });
    const seeds = Array.from({ length: histories }, (_, i) => seed + i);
    const cuts = seeds.filter((_, i) => i % CUT_EVERY === 0);
    const played = await Promise.all(
      dealt(seeds, Math.min(4, availableParallelism())).map((hand) =>
        children.mode('play', { seeds: hand, cuts, atOnce: AT_ONCE }),
      ),
    );
    const compared = await children.mode('compare', { seeds, fault });
    const seconds = (Date.now() - started) / 1000;
    return revenueReading({ seeds, fault, played: played.flat(), compared, seconds });
  } catch (error) {
    return brokenReading(error);
  } finally {
    children.stop();
    process.off('SIGINT', interrupted);
    process.off('SIGTERM', interrupted);
    try {
      dropDatabase();
    } catch (error) {
      console.error(`KTB10: ${DATABASE} was not dropped: ${error?.message ?? error}`);
    }
  }
}

async function main() {
  let args;
  try {
    args = argsOf();
  } catch (error) {
    console.error(`KTB10: ${error.message}`);
    process.exit(2);
  }
  let entry = { ...(await measureKtb10(args)), target: TARGET };
  if (isReading(args)) {
    entry = record('KTB10', entry, []).entry;
    const date = new Date().toISOString().slice(0, 10);
    logRow(repoRoot, logLine(date, process.env.KTB_STEP || 'TAB2S10b', entry));
  }
  const verdict = { none: 'measurement broke', pass: 'passed', missed: 'not passed' };
  console.log(
    `KTB10: ${entry.value ?? 'no reading'}; ${entry.detail}; ${verdict[kpiVerdict(entry)]}`,
  );
  process.exit(exitCodeOf([entry], args.gate || args.fault !== undefined));
}

if (isMain(import.meta.url)) await main();
