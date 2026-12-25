// `pnpm kpi:feed [--gate]`: KFD1 to KFD5, the five promises of the change feed (docs/design/
// part-06.md section 9, rows KF1 to KF5; the ids are KFD1 to KFD5 because KF1 and KF2 are the
// fleet KPIs of part 11, docs/DECISIONS.md), measured on a synthetic tenant of its own database.
//
//  1. Database `erp_feed_kpi` (target `feed` of @erp/db) is dropped, created and migrated.
//  2. One harness process, `node --import tsx --import ./tools/kpi/feed-hooks.mjs
//     tools/kpi/feed-run.ts`, seeds a tenant on the CRM template with `changes.feed`, 50 users of
//     one role, a user of another role and a writer, signs them in through the real sign-in (the
//     fake inbox of `.tmp/kpi-feed-inbox`), measures in phases and prints `KFD_RESULT {json}`:
//     KFD1 freshness, KFD5 shared totals, KFD3 idle poll, KFD2 nothing skipped, KFD4 large import
//     (feed-run.ts says how each is measured).
//  3. The readings below turn the raw result into KFD1 to KFD5 (they throw when the measurement
//     is too small or broke), each written into autobuild/kpi.json (`record`) and a row of
//     docs/KPI_LOG.md (step from KFD_STEP, default T06AS10).
//  4. The database and the inbox folder are removed, in a `finally` and on SIGTERM and SIGINT
//     (which stop the harness first): nothing of the run is left.
//
// Exits 0 once measured; with `--gate`, 1 when a reading misses its target. Exits 1 without a
// reading when the measurement itself broke (a harness error, fewer polls or changes than
// stated, a poller error, an answer that cannot be counted).
import { spawn } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { psql } from '../db/lib.mjs';
import { logRow } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

export const DATABASE = 'erp_feed_kpi';
export const INBOX_DIR = '.tmp/kpi-feed-inbox';

export const KFD1_CHANGES = 240;
export const KFD1_MIN_CHANGES = 200;
/** Time between two commits of KFD1, and between the starts of two of its polls. */
export const KFD1_GAP_MS = 100;
export const KFD1_POLL_MS = 100;
/** A change must be in the answer of the next poll that starts this long after its commit. */
export const KFD1_AFTER_MS = 1500;
/** The share of KFD1's changes that must be on time (p99). */
export const KFD1_SHARE = 0.99;

export const KFD2_CHANGES = 20000;
export const KFD2_WRITERS = 8;
export const KFD2_HELD = 40;
export const KFD2_HELD_MIN_MS = 1000;
export const KFD2_HELD_MAX_MS = 20000;
export const KFD2_POLLERS = 50;
/**
 * Commits per second of all writers together. A reader answers at most 2,000 rows (more give
 * `all: true`, which names no row); a transaction held 20 s holds back the rows of everything
 * committed meanwhile, so 80 per second keeps every answer countable (at most 1,600 rows).
 */
export const KFD2_RATE = 80;

export const KFD3_POLLS = 1000;
export const KFD3_PARALLEL = 10;

export const KFD4_ROWS = 50000;
export const KFD4_POLLS = 25;
export const KFD4_MIN_POLLS = 20;
export const KFD4_P95_MAX_MS = 150;

export const KFD5_REQUESTS = 500;
export const KFD5_USERS = 50;
export const KFD5_WINDOW_MS = 10000;
export const KFD5_MAX_COMPUTATIONS = 3;
export const KFD5_OTHER_REQUESTS = 10;

export const TARGETS = {
  KFD1: 'p99: a committed change is in the answer of the next poll that starts 1.5 s after the commit (>= 200 changes)',
  KFD2: '0 missed, 0 delivered twice: 20,000 changes by 8 writers, 40 transactions held 1 to 20 s, 50 pollers',
  KFD3: '0 statements on the tenant database and 0 writes over 1,000 polls with nothing new',
  KFD4: 'p95 <= 150 ms for a poll over 50,000 new rows (>= 20 polls)',
  KFD5: '<= 3 computations for 500 equal totals requests in 10 s by 50 users of one rule; 0 shared with another rule',
};

/** The harness's result line. */
export const RESULT_PREFIX = 'KFD_RESULT ';

/** The `p`-th percentile (0 < p <= 100, nearest rank) of a list of numbers; null when empty. */
export function percentile(values, p) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((sorted.length * p) / 100) - 1))];
}

const seconds = (ms) => Math.round(ms / 10) / 100;
const tenth = (ms) => Math.round(ms * 10) / 10;

/**
 * What one poller of KFD2 got: `expected` the ids of the changes written (one change-log row
 * each), `seen` a map of each delivered id to how often it was delivered. Missed: expected ids
 * never delivered; twice: every delivery beyond the first; unexpected: delivered ids nobody wrote.
 */
export function countDeliveries(expected, seen) {
  const want = expected instanceof Set ? expected : new Set(expected);
  let missed = 0;
  let twice = 0;
  let unexpected = 0;
  for (const id of want) if (!seen.has(id)) missed++;
  for (const [id, n] of seen) {
    if (!want.has(id)) unexpected += n;
    else if (n > 1) twice += n - 1;
  }
  return { missed, twice, unexpected };
}

/**
 * KFD1. `changes`: per committed change `{ commitAt, seenAt, nextPollAt }` (ms): `seenAt` the
 * start of the first poll whose answer named it (null: none), `nextPollAt` the start of the first
 * poll that started `KFD1_AFTER_MS` or more after the commit. A change is on time when a poll
 * that started no later than `nextPollAt` named it. Throws when fewer than 200 changes were made
 * or the poller stopped before the next poll of a change.
 */
export function kfd1Reading({ changes, pollMs = KFD1_POLL_MS, waitedMs }) {
  if (changes.length < KFD1_MIN_CHANGES) {
    throw new Error(`KFD1 made ${changes.length} changes, fewer than ${KFD1_MIN_CHANGES}`);
  }
  let onTime = 0;
  let unseen = 0;
  const delays = [];
  for (const c of changes) {
    if (typeof c.nextPollAt !== 'number') {
      throw new Error('KFD1: the poller stopped before the next poll of a change');
    }
    if (typeof c.seenAt !== 'number') {
      unseen++;
      delays.push(waitedMs);
      continue;
    }
    if (c.seenAt <= Math.max(c.nextPollAt, c.commitAt + KFD1_AFTER_MS)) onTime++;
    delays.push(Math.max(0, c.seenAt - c.commitAt));
  }
  const share = onTime / changes.length;
  const p99 = percentile(delays, 99);
  const detail =
    `${onTime} of ${changes.length} changes (${(share * 100).toFixed(1)} %) were in the answer of ` +
    `the next poll that started 1.5 s after their commit or of an earlier one (target >= 99 %); ` +
    `p99 ${seconds(p99)} s, p50 ${seconds(percentile(delays, 50))} s, max ${seconds(Math.max(...delays))} s ` +
    `from the commit to the start of the first poll that named the change` +
    `${unseen ? ` (${unseen} never named, counted as ${seconds(waitedMs)} s)` : ''}; ` +
    `each change a record created through the record store, one every ${KFD1_GAP_MS} ms, no ` +
    `transaction held; one poller through the HTTP request path of the real app (testApp, ` +
    `app.fetch with a real session cookie from signInAs, middleware, session check and lazy ` +
    `access included), a poll started every ${pollMs} ms from its last cursor`;
  return { value: seconds(p99), pass: share >= KFD1_SHARE, detail };
}

/**
 * KFD2. `pollers`: per poller `{ polls, missed, twice, unexpected, overflow }` (`countDeliveries`
 * of its deliveries); `held`: the hold of each held transaction in ms; `logRows` and
 * `logRecords`: the change-log rows of the written records and their distinct record ids (equal
 * to `changes` when each change is one row). Throws when the run is smaller than stated or an
 * answer could not be counted.
 */
export function kfd2Reading({ changes, writers, held, pollers, logRows, logRecords, tookMs }) {
  if (changes < KFD2_CHANGES) {
    throw new Error(`KFD2 committed ${changes} changes, fewer than ${KFD2_CHANGES}`);
  }
  if (writers < KFD2_WRITERS) throw new Error(`KFD2 had ${writers} writers, fewer than 8`);
  const inRange = held.filter((ms) => ms >= KFD2_HELD_MIN_MS && ms <= KFD2_HELD_MAX_MS + 1000);
  if (inRange.length < KFD2_HELD) {
    throw new Error(`KFD2 held ${inRange.length} transactions 1 to 20 s, fewer than ${KFD2_HELD}`);
  }
  if (pollers.length < KFD2_POLLERS) {
    throw new Error(`KFD2 had ${pollers.length} pollers, fewer than ${KFD2_POLLERS}`);
  }
  if (pollers.some((p) => !(p.polls > 0))) throw new Error('KFD2: a poller never polled');
  const overflow = pollers.reduce((n, p) => n + p.overflow, 0);
  if (overflow > 0) {
    throw new Error(`KFD2: ${overflow} answers held more than 2,000 rows (all), not countable`);
  }
  const unexpected = pollers.reduce((n, p) => n + p.unexpected, 0);
  if (unexpected > 0) throw new Error(`KFD2: ${unexpected} deliveries of rows nobody wrote`);
  if (logRows !== changes || logRecords !== changes) {
    throw new Error(
      `KFD2: ${logRows} change-log rows of ${logRecords} records for ${changes} changes, not one each`,
    );
  }
  const missed = pollers.reduce((n, p) => n + p.missed, 0);
  const twice = pollers.reduce((n, p) => n + p.twice, 0);
  const polls = pollers.reduce((n, p) => n + p.polls, 0);
  const longest = Math.max(...held);
  const detail =
    `${missed} missed, ${twice} delivered twice over ${pollers.length} pollers (${polls} polls); ` +
    `${changes} changes (each a record created through the record store, one change-log row each: ` +
    `${logRows} rows of ${logRecords} distinct records) by ${writers} concurrent writers at most ` +
    `${KFD2_RATE} per second, ${held.length} of them in transactions held ` +
    `${seconds(Math.min(...held))} to ${seconds(longest)} s (a transaction number taken, then an ` +
    `awaited timer, then the write; transaction limit of the process 30 s); each poller reads ` +
    `as the procedure's database way does (readChanges in a read transaction of the tenant ` +
    `through getTenantDb) and always continues from the returned cursor, counted per poller by ` +
    `record id, which names its one change-log row; run ${seconds(tookMs)} s`;
  return { value: missed + twice, pass: missed === 0 && twice === 0, detail };
}

/**
 * KFD3. `statements`: read transactions and statements on the tenant database and write
 * transactions of tenants, counted by the wrapper of `@erp/db`; `dbWrites`: rows inserted,
 * updated and deleted in the measurement's database (`pg_stat_all_tables`); `warmupStatements`:
 * what the counter saw for the database answers before the memory answer. Throws below 1,000
 * polls, when a poll was not the memory answer, or when the counter saw nothing at all.
 */
export function kfd3Reading({
  polls,
  statements,
  writes,
  dbWrites,
  headsReads,
  notMemory,
  warmupStatements,
}) {
  if (polls < KFD3_POLLS) throw new Error(`KFD3 made ${polls} polls, fewer than ${KFD3_POLLS}`);
  if (notMemory > 0) throw new Error(`KFD3: ${notMemory} answers were not "nothing new"`);
  if (!(warmupStatements > 0) || !(headsReads > 0)) {
    throw new Error('KFD3: the counter saw no database answer or no heads read: it does not count');
  }
  const value = statements + writes + dbWrites;
  const detail =
    `${statements} statements on the tenant database, ${writes} tenant write transactions, ` +
    `${dbWrites} rows written anywhere in the database over ${polls} polls with nothing new ` +
    `(${KFD3_PARALLEL} at a time) through the HTTP request path of the real app (testApp, ` +
    `app.fetch with a real session cookie from signInAs); statements counted by a wrapper ` +
    `around @erp/db's getTenantDb (each read transaction and each statement in it) and ` +
    `commitChange, as memory.test.ts of T06AS05 does (a resolve hook gives the harness the ` +
    `wrapper for every import of @erp/db); the feed's heads read of the whole database ` +
    `(feed.ticks, no tenant set, at most once a second) is no tenant statement: ${headsReads} ` +
    `in the run; writes are the delta of PostgreSQL's statistics (n_tup_ins + n_tup_upd + ` +
    `n_tup_del of pg_stat_all_tables, every schema but the system catalogs) of the ` +
    `measurement's database, which holds the platform and the tenant schemas, read after the ` +
    `statistics were flushed; the same counter saw ${warmupStatements} statements of the ` +
    `database answers before the memory answer`;
  return { value, pass: value === 0, detail };
}

/** KFD4. `timesMs`: each poll's time through the request path; `allAnswers`: how many said all. */
export function kfd4Reading({ rows, timesMs, allAnswers }) {
  if (rows < KFD4_ROWS) throw new Error(`KFD4 wrote ${rows} rows, fewer than ${KFD4_ROWS}`);
  if (timesMs.length < KFD4_MIN_POLLS) {
    throw new Error(`KFD4 made ${timesMs.length} polls, fewer than ${KFD4_MIN_POLLS}`);
  }
  if (allAnswers !== timesMs.length) {
    throw new Error(`KFD4: ${timesMs.length - allAnswers} answers were not all: true`);
  }
  const p95 = tenth(percentile(timesMs, 95));
  const detail =
    `p95 ${p95} ms, p50 ${tenth(percentile(timesMs, 50))} ms, max ${tenth(Math.max(...timesMs))} ms ` +
    `over ${timesMs.length} polls, each from the cursor before ${rows} new change-log rows ` +
    `(records created through the record store), every answer all: true; each poll through the ` +
    `HTTP request path of the real app with a real session`;
  return { value: p95, pass: p95 <= KFD4_P95_MAX_MS, detail };
}

/**
 * KFD5. `computations`: totals computed for the users of one rule; `memoryRuns`: their requests
 * that reached the totals memory; `other`: the requests of the user of another rule, how many of
 * them were answered under a key of the first rule (`shared`), how often that user's totals were
 * computed and how many reached the memory. Throws when the run is smaller than stated or a
 * request did not reach the memory (its total computed where the counter does not see it, so 0
 * computations would read as a pass).
 */
export function kfd5Reading({ requests, users, spanMs, errors, computations, memoryRuns, other }) {
  if (requests < KFD5_REQUESTS) {
    throw new Error(`KFD5 made ${requests} requests, fewer than ${KFD5_REQUESTS}`);
  }
  if (users < KFD5_USERS) throw new Error(`KFD5 had ${users} users, fewer than ${KFD5_USERS}`);
  if (spanMs > KFD5_WINDOW_MS)
    throw new Error(`KFD5 sent its requests over ${spanMs} ms, not 10 s`);
  if (errors > 0) throw new Error(`KFD5: ${errors} requests failed`);
  if (!(other.requests > 0)) throw new Error('KFD5: the user of another rule made no request');
  if (memoryRuns !== requests || other.memoryRuns !== other.requests) {
    throw new Error(
      `KFD5: ${memoryRuns} of ${requests} and ${other.memoryRuns} of ${other.requests} requests ` +
        'reached the totals memory: the computations are not counted',
    );
  }
  const pass = computations <= KFD5_MAX_COMPUTATIONS && other.shared === 0;
  const detail =
    `${computations} computations for ${requests} equal records.totals requests sent over ` +
    `${seconds(spanMs)} s by ${users} users of one role (one read rule), through the HTTP request ` +
    `path with real sessions; the user of another role (a hidden field) made ${other.requests} ` +
    `equal requests in the same window: ${other.shared} answered from a total of the first ` +
    `rule, ${other.computations} computed for its own rule; counted around the process's ` +
    `totals memory (setTotalsMemoryForTests), each request's key tied to its user`;
  return { value: computations, pass, detail };
}

/** The reading column of the KPI_LOG row. */
export function logText(id, r) {
  switch (id) {
    case 'KFD1':
      return `p99 ${r.value} s from commit to the poll that named the change`;
    case 'KFD2':
      return `${r.value} missed or delivered twice`;
    case 'KFD3':
      return `${r.value} tenant statements and writes over 1,000 idle polls`;
    case 'KFD4':
      return `p95 ${r.value} ms over 50,000 new rows`;
    case 'KFD5':
      return `${r.value} computations for 500 equal requests`;
    default:
      return String(r.value);
  }
}

/** 1 with `--gate` when a reading misses its target, else 0. */
export function gateCode(readings, argv = process.argv) {
  return argv.includes('--gate') && Object.values(readings).some((r) => r.pass !== true) ? 1 : 0;
}

/** The readings of a harness result (`KFD_RESULT` JSON); throws when one cannot be judged. */
export function readingsOf(result) {
  return {
    KFD1: kfd1Reading(result.kfd1),
    KFD2: kfd2Reading(result.kfd2),
    KFD3: kfd3Reading(result.kfd3),
    KFD4: kfd4Reading(result.kfd4),
    KFD5: kfd5Reading(result.kfd5),
  };
}

/** The harness's result in its output, or null when there is none or it is not JSON. */
export function parseResult(out) {
  const line = out.split('\n').find((l) => l.startsWith(RESULT_PREFIX));
  if (!line) return null;
  try {
    return JSON.parse(line.slice(RESULT_PREFIX.length));
  } catch {
    return null;
  }
}

const PASSWORDS = {
  client: 'erp_client_local',
  admin: 'erp_admin_local',
  ops: 'erp_ops_local',
  migrator: 'erp_migrator_local',
};

/** The connection variables of the measurement's database (the `feed` target of @erp/db). */
export function feedDbEnv() {
  const out = {};
  for (const [role, password] of Object.entries(PASSWORDS)) {
    const url = `postgres://erp_${role}:${password}@localhost:5432/${DATABASE}`;
    out[`${role.toUpperCase()}_PLATFORM_DATABASE_URL`] = url;
    out[`${role.toUpperCase()}_TENANT_DATABASE_URL`] = url;
  }
  out.DISPATCH_TENANT_DATABASE_URL = `postgres://erp_dispatch:erp_dispatch_local@localhost:5432/${DATABASE}`;
  return out;
}

// ---------------------------------------------------------------------------------------------
// The run.

/** The harness may run this long; the whole command stays inside `timeout 900`. */
const HARNESS_MS = 780_000;
const HARNESS = join(repoRoot, 'tools', 'kpi', 'feed-run.ts');
const HOOKS = pathToFileURL(join(repoRoot, 'tools', 'kpi', 'feed-hooks.mjs')).href;

const started = Date.now();
const since = () => `${((Date.now() - started) / 1000).toFixed(1)} s`;
const log = (line) => console.log(`kpi:feed: ${line} (${since()})`);
const children = new Set();

/** The harness's environment: the test settings, the measurement's database, its own inbox. */
function harnessEnv() {
  const test = parseEnv(readFileSync(join(repoRoot, '.env.test'), 'utf8'));
  const env = { ...process.env, ...test, ...feedDbEnv() };
  // The harness sets its own transaction limit (30 s) for KFD2's held transactions; the
  // variable would win over it.
  delete env.TENANT_TX_LIMIT_MS;
  env.FAKE_INBOX_DIR = INBOX_DIR;
  env.TSX_TSCONFIG_PATH = join(repoRoot, 'tools/dev/tsconfig.json');
  return env;
}

function runCommand(command, args, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: repoRoot, stdio: 'inherit', ...options });
    children.add(child);
    child.once('exit', (code) => {
      children.delete(child);
      resolve(code ?? 1);
    });
  });
}

async function buildDatabase() {
  const ensure = await runCommand(process.execPath, [join(repoRoot, 'tools/db/ensure.mjs')]);
  if (ensure !== 0) throw new Error('tools/db/ensure.mjs failed');
  psql(`drop database if exists ${DATABASE} with (force)`);
  psql(`create database ${DATABASE} owner erp_migrator`);
  const migrate = await runCommand('pnpm', ['db:migrate', '--target', 'feed']);
  if (migrate !== 0) throw new Error('`pnpm db:migrate --target feed` failed');
}

function removeAll() {
  try {
    psql(`drop database if exists ${DATABASE} with (force)`);
  } catch (error) {
    console.error(`kpi:feed: could not drop ${DATABASE}: ${error.message}`);
  }
  rmSync(join(repoRoot, INBOX_DIR), { recursive: true, force: true });
}

/** Runs the harness; resolves to its output. Rejects when it fails or takes too long. */
function runHarness() {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['--import', 'tsx', '--import', HOOKS, HARNESS], {
      cwd: repoRoot,
      env: harnessEnv(),
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    children.add(proc);
    let out = '';
    let rest = '';
    proc.stdout.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      out += text;
      const parts = (rest + text).split('\n');
      rest = parts.pop() ?? '';
      for (const line of parts)
        if (line && !line.startsWith(RESULT_PREFIX)) console.log(`  ${line}`);
    });
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error(`the harness took longer than ${HARNESS_MS / 1000} s`));
    }, HARNESS_MS);
    proc.once('exit', (code, signal) => {
      clearTimeout(timer);
      children.delete(proc);
      if (code !== 0) reject(new Error(`the harness failed (${code ?? signal})`));
      else resolve(out);
    });
  });
}

function stopChildren() {
  for (const proc of children) {
    if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL');
  }
}

async function main() {
  const step = process.env.KFD_STEP || 'T06AS10';
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      console.error(`kpi:feed: ${signal}: stopping; no reading recorded`);
      stopChildren();
      removeAll();
      process.exit(1);
    });
  }
  let readings;
  try {
    log(`building ${DATABASE}`);
    await buildDatabase();
    log('measuring');
    const result = parseResult(await runHarness());
    if (!result) throw new Error('the harness printed no result');
    readings = readingsOf(result);
  } catch (error) {
    console.error(
      `kpi:feed: ${error instanceof Error ? error.message : error}; no reading recorded`,
    );
    stopChildren();
    removeAll();
    process.exit(1);
  }
  removeAll();
  const total = since();
  const date = new Date().toISOString().slice(0, 10);
  let code = 0;
  for (const [id, r] of Object.entries(readings)) {
    console.log(`${id}: ${r.value}; ${r.detail}; target ${r.pass ? 'met' : 'missed'}`);
    code = Math.max(code, record(id, { ...r, target: TARGETS[id] }).exitCode);
    logRow(
      repoRoot,
      `| ${date} | ${step} | ${id} | ${logText(id, r)} | ${r.pass ? 'target met' : 'target missed'}; pnpm kpi:feed (whole run ${total}) |`,
    );
  }
  log('done');
  process.exit(Math.max(code, gateCode(readings)));
}

if (isMain(import.meta.url)) await main();
