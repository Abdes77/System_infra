// `pnpm kpi:move [--gate] [--log] [--records n]`: KDB5 to KDB7 (docs/design/part-30.md section 9), a big
// tenant moved to another database while people work, measured with the product's own processes.
//
//  1. The three databases of target `multi` are dropped, created and migrated, and `b` is registered;
//     both tenant databases are in region `eu` and APP_REGION is not set. The lock of the test
//     databases is held alone from here to the end: a test run that starts meanwhile waits, and with
//     one at work this command ends without touching anything.
//  2. Three workspaces (move-run.ts): `big` with n records (default 1,000,000) in `main`, written by the
//     statements of tools/perf/seed.ts, with one version, audit row, event, run of a subscriber and
//     command per record; `near` in `main` and `far` in `b`, which stay where they are.
//  3. A client API process and the client worker, which serves both databases. Once the first
//     schedules of the worker are done, every row of `near` and `far` is noted, and the load begins
//     (move-load.mjs): reads and writes for all three, at 60 requests a second (`KDB_RATE`).
//  4. `db:move schedule --notice-hours 0`, `plan`, `run --now`, each a child process. As soon as the move
//     has copied `command_log` and `jobs_done`, an old slice of both is deleted from the source, as the
//     daily jobs do. The announced window is half a day ahead: the last comparison before the window is
//     made only while there is time until then, and `--now` opens the window all the same.
//  5. The load goes on until the other two tenants have had 5,000 answers. Then every write of its
//     ledger is read back through the API by its id, the processes stop, and the rows are compared.
//
// It then judges (`kdb5Reading`, `kdb6Reading`, `kdb7Reading`), writes KDB5, KDB6 and KDB7 to
// autobuild/kpi.json and, with `--log`, a row each to docs/KPI_LOG.md (step from `KDB_STEP`). Exits 0 when
// it measured; with `--gate`, 1 when a reading misses its target. A move that did not end in its
// switch, or a run that broke, has no reading: it says why and exits 1.
//
// However it ends, by a failure or a signal too, its processes are stopped and the three databases are
// dropped and migrated again, so no big tenant stays where `pnpm test` works. The times of the parts of
// the window are those at which the lines of `db:move` arrived here.
//
// Runs with `node --import tsx`: the `tsx` command would put a process in front of it that takes the
// signals.
import { fork, spawn } from 'node:child_process';
import { mkdirSync, openSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { isDeepStrictEqual } from 'node:util';
import { literal, psql, psqlAsync, whyNotLocal } from '../db/lib.mjs';
import { hostRequest } from '../rehearse/lib.mjs';
import { logRow, stepTag } from './k3.mjs';
import { gateExit, isMain, moveTargets, repoRoot, writeReading } from './lib.mjs';

export const FULL_RECORDS = 1_000_000;
export const MAX_RECORDS = 2_000_000;
export const MIN_RECORDS = 1_000;
export const MIN_REQUESTS = 5_000;
const FULL_WINDOW_S = 300;
const SMALL_WINDOW_S = 60;
export const DATABASES = { platform: 'erp_multi_platform', main: 'erp_multi_a', b: 'erp_multi_b' };
/** The two tables whose old slice is deleted while the move runs. */
export const SWEPT_TABLES = ['tenant.command_log', 'tenant.jobs_done'];
const USAGE = `usage: pnpm kpi:move [--gate] [--log] [--records <${MIN_RECORDS}..${MAX_RECORDS}>]`;

/** `{ records, gate, log }` of the command line; throws for anything else. */
export function moveArgs(argv) {
  const out = { records: FULL_RECORDS, gate: false, log: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--gate') out.gate = true;
    else if (argv[i] === '--log') out.log = true;
    else if (argv[i] === '--records') {
      const text = argv[++i] ?? '';
      const records = /^\d{1,8}$/.test(text) ? Number(text) : 0;
      if (records < MIN_RECORDS || records > MAX_RECORDS) throw new Error(USAGE);
      out.records = records;
    } else throw new Error(USAGE);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// The verdicts.

const isGood = (status) => status >= 200 && status < 300;
const tenths = (n) => Math.round(n * 10) / 10;

/** The longest window for `records` records, in seconds. */
export const windowLimit = (records) =>
  records >= FULL_RECORDS
    ? FULL_WINDOW_S
    : Math.max(SMALL_WINDOW_S, (FULL_WINDOW_S * records) / FULL_RECORDS);

/**
 * The answers of the load. `answers`: `{ tenant, op, write, at, end, status, code }` with times in
 * milliseconds; `moving`: the name of the tenant that moves; `window`: `{ from, to }`, when it was
 * read-only. An answer is right when it is 2xx, or `TENANT_MOVING` for a write of the moving tenant that
 * was under way at some moment of the window: the server decided between `at` and `end`, and nothing
 * outside tells when. Any other answer, and none, is a failed request.
 */
export function judgeAnswers(answers, { moving, window }) {
  const none = () => ({ total: 0, failed: 0 });
  const out = {
    others: none(),
    movingReads: none(),
    movingWrites: { ...none(), refused: 0 },
    failures: [],
  };
  for (const answer of answers) {
    const { tenant, write, at, end, status, code } = answer;
    const own = tenant === moving;
    const group = own ? (write ? out.movingWrites : out.movingReads) : out.others;
    group.total++;
    if (isGood(status)) continue;
    const inWindow = end >= window.from && at <= window.to;
    if (own && write && code === 'TENANT_MOVING' && inWindow) {
      out.movingWrites.refused++;
      continue;
    }
    group.failed++;
    if (out.failures.length < 20) out.failures.push(answer);
  }
  return out;
}

/** Whether the row holds every value the write sent. */
const holds = (row, values) =>
  Object.entries(values).every(([field, value]) => isDeepStrictEqual(row.values?.[field], value));

/**
 * The ledger of the load against what the API answers for its records afterwards. `ledger`: the
 * writes, `{ tenant, id, op, version, values, outcome }`; `found`: `{ tenant, id, status, row }` per record,
 * `row` null when there is none. Per record: a stored write is lost when the row is gone, could not be
 * read or has an earlier version; the last stored write is wrong when the row has its version and
 * another value; a refused write must not be there.
 */
export function judgeLedger(ledger, found) {
  const rows = new Map(found.map((f) => [`${f.tenant} ${f.id}`, f]));
  const out = {
    stored: 0,
    refused: 0,
    unknown: 0,
    lost: 0,
    wrong: 0,
    refusedThere: 0,
    problems: [],
  };
  const problem = (kind, { tenant, id, op, version }, row) => {
    out[kind]++;
    if (out.problems.length < 20) {
      out.problems.push({ kind, tenant, id, op, version, found: row ? row.version : null });
    }
  };
  const last = new Map();
  for (const write of ledger) {
    out[write.outcome]++;
    if (write.outcome !== 'stored') continue;
    const key = `${write.tenant} ${write.id}`;
    if (!(last.get(key)?.version > write.version)) last.set(key, write);
  }
  for (const write of ledger) {
    const key = `${write.tenant} ${write.id}`;
    const answer = rows.get(key);
    if (!answer) throw new Error(`the record ${key} of the ledger was not read back`);
    const { row } = answer;
    if (write.outcome === 'stored') {
      if (!row || row.version < write.version) problem('lost', write, row);
      else if (last.get(key) === write && row.version === write.version) {
        if (!holds(row, write.values)) problem('wrong', write, row);
      }
    } else if (write.outcome === 'refused') {
      // A read that failed shows nothing about a refused write either.
      if (!isGood(answer.status) && answer.status !== 404) problem('refusedThere', write, row);
      else if (row && (write.op === 'records.create' || holds(row, write.values))) {
        problem('refusedThere', write, row);
      }
    }
  }
  return out;
}

/** The sums over the tables of one comparison (`TableResult` of move-run.ts). */
export function totalOf(tables) {
  const sum = (key) => tables.reduce((n, table) => n + table[key], 0);
  return {
    tables: tables.length,
    rows: sum('rows'),
    leftOut: sum('leftOut'),
    differing: sum('differing'),
  };
}

const startOf = ({ records, measuredAt }) => `${records} records, measured ${measuredAt}`;
const named = (tables) =>
  tables
    .filter(({ differing }) => differing > 0)
    .map(({ table, differing }) => `${table} ${differing}`)
    .join(', ');

/**
 * KDB5. `moved`: the comparison of source and target; `stayed`: that of each other tenant, by name;
 * `ledger`: `judgeLedger`. Throws when there was nothing to compare.
 */
export function kdb5Reading({ records, measuredAt, moved, stayed, ledger }) {
  const sides = totalOf(moved);
  const neighbours = Object.values(stayed).map(totalOf);
  // Records, versions and the rest: far more rows than records.
  if (sides.rows < records) {
    throw new Error(`${sides.rows} rows compared, fewer than the ${records} records of the tenant`);
  }
  if (neighbours.length === 0 || neighbours.some(({ rows }) => rows === 0)) {
    throw new Error('no row of a tenant that stays was compared');
  }
  if (!(ledger.stored > 0)) throw new Error('the load stored nothing');
  const value = {
    differing: sides.differing,
    neighbours: neighbours.reduce((n, { differing }) => n + differing, 0),
    lost: ledger.lost,
    wrong: ledger.wrong + ledger.refusedThere,
  };
  const pass = Object.values(value).every((n) => n === 0);
  const where = [
    ['', moved],
    ...Object.entries(stayed).map(([name, tables]) => [`${name}: `, tables]),
  ].flatMap(([name, tables]) => (named(tables) ? [`${name}${named(tables)}`] : []));
  const detail =
    `${startOf({ records, measuredAt })}; ${sides.differing} differing of ${sides.rows} rows in ` +
    `${sides.tables} tables (${sides.leftOut} written since the switch left out); other tenants: ` +
    `${value.neighbours} differing of ${neighbours.reduce((n, { rows }) => n + rows, 0)} rows; ` +
    `${ledger.stored} stored writes: ${ledger.lost} lost, ${ledger.wrong} wrong; ` +
    `${ledger.refused} refused: ${ledger.refusedThere} there; ${ledger.unknown} without an answer` +
    (where.length > 0 ? `; differing: ${where.join('; ')}` : '');
  return { value, pass, detail };
}

/**
 * KDB6. `window`: `{ from, to }` in milliseconds; `copiedAgain`: the tables the window copied again after
 * its comparison. None of `SWEPT_TABLES` may be among them: their old slice went before the window.
 */
export function kdb6Reading({ records, measuredAt, window, copiedAgain }) {
  const seconds = (window.to - window.from) / 1_000;
  if (!(seconds > 0)) throw new Error('the move has no read-only window to measure');
  const limit = windowLimit(records);
  const again = SWEPT_TABLES.filter((table) => copiedAgain.includes(table));
  const pass = seconds <= limit && again.length === 0;
  const detail =
    `${startOf({ records, measuredAt })}; read-only for ${tenths(seconds)} s of at most ` +
    `${tenths(limit)} s; tables copied again in the window: ${copiedAgain.join(', ') || 'none'}`;
  return { value: tenths(seconds), pass, detail };
}

/**
 * How long the answers of the tenants that stay took, in whole milliseconds: `inside`, those under way at
 * some moment of the window, and `outside`, all others, each `{ median, slowest, count }` or null
 * without an answer. A request that was made in the window and answered after it is the one that
 * waited, so it is inside; so is one that the window found under way.
 */
export function waitsOf(answers, { moving, window }) {
  const took = { inside: [], outside: [] };
  for (const { tenant, at, end } of answers) {
    if (tenant === moving) continue;
    took[end >= window.from && at <= window.to ? 'inside' : 'outside'].push(end - at);
  }
  const describe = (list) => {
    if (list.length === 0) return null;
    list.sort((a, b) => a - b);
    return {
      median: Math.round(list[Math.ceil(list.length / 2) - 1]),
      slowest: Math.round(list[list.length - 1]),
      count: list.length,
    };
  };
  return { inside: describe(took.inside), outside: describe(took.outside) };
}

const waited = (where, waits) =>
  `other tenants ${where} the window: ` +
  (waits
    ? `median ${waits.median} ms, slowest ${waits.slowest} ms of ${waits.count} answers`
    : 'no answer to time');

/**
 * KDB7. `answers`: `judgeAnswers`; `during`: how many requests of the others the move itself saw; `waits`:
 * `waitsOf`, and `rate`, the requests a second of the load, are shown and not judged.
 */
export function kdb7Reading({ records, measuredAt, answers, during, waits, rate }) {
  const { others, movingReads, movingWrites } = answers;
  if (movingReads.total === 0 || movingWrites.total === 0) {
    throw new Error('the load made no reads or no writes for the tenant that moves');
  }
  const value = {
    others: others.failed,
    movingReads: movingReads.failed,
    movingWrites: movingWrites.failed,
  };
  const pass = Object.values(value).every((n) => n === 0) && others.total >= MIN_REQUESTS;
  const detail =
    `${startOf({ records, measuredAt })}; ${others.failed} failed of ${others.total} requests of the ` +
    `other tenants (at least ${MIN_REQUESTS} wanted), ${during} of them while the move ran and ` +
    `${others.total - during} before or after it; moving tenant: ` +
    `${movingReads.failed} failed of ${movingReads.total} reads, ${movingWrites.failed} failed of ` +
    `${movingWrites.total} writes, ${movingWrites.refused} refused in the window; ` +
    `${waited('inside', waits.inside)}; ${waited('outside', waits.outside)}; ${rate} requests a second`;
  return { value, pass, detail };
}

/** One event of the engine in a line of `db:move`: `{ event, detail }`, or null. */
export function eventOf(line) {
  const found = /^(db\.move_[a-z_]+) (\{.*\})$/.exec(line);
  if (!found) return null;
  try {
    return { event: found[1], detail: JSON.parse(found[2]) };
  } catch {
    return null;
  }
}

/**
 * The parts of the run from the engine's events, `{ event, detail, at }` in milliseconds by the clock of this
 * process: seconds, or null for a part whose lines did not come.
 */
export function partsOf(events) {
  const last = (name, test = () => true) =>
    events.findLast((e) => e.event === name && test(e.detail));
  const between = (a, b) => (a && b ? (b.at - a.at) / 1_000 : null);
  const finalRound = last('db.move_round', (detail) => detail.final === true);
  const verified = last('db.move_verified');
  return {
    bulk: between(last('db.move_copying'), last('db.move_table')),
    finalRound: between(last('db.move_read_only'), finalRound),
    verification: between(finalRound, verified),
    copiedAgain: verified?.detail.repaired ?? null,
  };
}

// ---------------------------------------------------------------------------------------------
// The run.

const RATE = Number(process.env.KDB_RATE || 60);
const WORK = join(repoRoot, '.tmp', 'kpi-move');
const INBOX = join(WORK, 'inbox');
const MOVING = 'big';
const HALF_A_DAY = 12 * 60 * 60_000;
/** The load runs alone for so long before the move is scheduled, and at least so long after it. */
const AROUND_MS = 5_000;
/** How long the queue may take to empty: a fresh database has the first run of every schedule due. */
const QUIET_MS = 10 * 60_000;
/** How long the jobs of the load may take to end after it. */
const SETTLE_MS = 90_000;
/** How long a child may take to end after SIGTERM: at the end of a run, and when it is given up. */
const STOP_MS = 40_000;
const GIVE_UP_MS = 10_000;

const started = Date.now();
const log = (line) =>
  console.log(`kpi:move: ${line} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const children = new Set();
/** Why the run is given up, once it is: every wait and every new child ends with it. */
let stopped;
const assertGoing = () => {
  if (stopped) throw new Error(stopped);
};

/** From then on a signal changes nothing: the run ends by itself, with its databases put back. */
let puttingBack = false;
/** Ends the connections of the seed in this process, once there are any. */
let closePools = async () => {};

const isRunning = ({ proc }) => proc.exitCode === null && proc.signalCode === null;

function track(name, proc) {
  const child = { name, proc };
  child.exited = new Promise((resolve) => {
    proc.once('error', (error) => resolve(error.message));
    proc.once('exit', (code, signal) => resolve(code ?? signal));
  }).then((how) => {
    children.delete(child);
    return how;
  });
  children.add(child);
  return child;
}

const TSX = ['--import', 'tsx'];

/** A child `node --import tsx <args>` whose lines go to `onLine`, to the file `log`, or are printed. */
function startNode(name, args, { env = process.env, onLine, file } = {}) {
  assertGoing();
  const to = file ? openSync(join(WORK, file), 'a') : 'pipe';
  const proc = spawn(process.execPath, [...TSX, ...args], {
    cwd: repoRoot,
    env,
    stdio: ['ignore', to, to],
  });
  const child = track(name, proc);
  if (!file) {
    const print = (line) => {
      // The move names every table of the product; those that held nothing are not repeated here.
      const { event, detail } = eventOf(line) ?? {};
      if (event !== 'db.move_table' || detail.rows > 0) console.log(`  [${name}] ${line}`);
      onLine?.(line);
    };
    createInterface({ input: proc.stdout }).on('line', print);
    createInterface({ input: proc.stderr }).on('line', print);
  }
  return child;
}

/** Runs such a child to its end; rejects when it fails. */
async function runNode(name, args, options) {
  const child = startNode(name, args, options);
  // `close` and not `exit`: every line has been read then.
  const closed = new Promise((resolve) => child.proc.once('close', resolve));
  const how = await child.exited;
  await closed;
  assertGoing();
  if (how !== 0) throw new Error(`${name} failed (${how})`);
}

/** SIGTERM to each, and SIGKILL to those that are still there after `ms`. */
async function stopChildren(list, ms) {
  const running = [...list].filter(isRunning);
  for (const { proc } of running) proc.kill('SIGTERM');
  const timer = setTimeout(() => {
    for (const child of running) {
      if (!isRunning(child)) continue;
      log(`${child.name} did not end within ${ms / 1000} s of SIGTERM and is killed`);
      child.proc.kill('SIGKILL');
    }
  }, ms);
  await Promise.all(running.map((child) => child.exited));
  clearTimeout(timer);
}

async function until(what, probe, ms, every = 500) {
  const end = Date.now() + ms;
  for (;;) {
    assertGoing();
    const value = await probe();
    if (value) return value;
    if (Date.now() > end) throw new Error(`${what}: not within ${ms / 1000} s`);
    await sleep(every);
  }
}

/** Throws when a process that must go on has ended. */
function assertRunning(list) {
  for (const child of list) {
    if (!isRunning(child)) {
      throw new Error(`${child.name} ended (${child.proc.exitCode ?? child.proc.signalCode})`);
    }
  }
}

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

const ask = async (name, text) =>
  JSON.parse((await psqlAsync(text, { db: DATABASES[name] })) || 'null');

/** Drops, creates and migrates the three databases and registers `b`, as the tests find them. */
async function buildDatabases() {
  for (const name of Object.values(DATABASES)) {
    psql(`drop database if exists ${name} with (force)`);
    psql(`create database ${name} owner erp_migrator`);
  }
  // Its lines are many and all alike; a failure shows them.
  const lines = [];
  const proc = spawn(
    process.execPath,
    [...TSX, 'packages/db/src/migrate.ts', '--target', 'multi'],
    // A group of its own: a second Ctrl-C does not leave the databases without their tables.
    { cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'], detached: true },
  );
  const child = track('db:migrate', proc);
  for (const input of [proc.stdout, proc.stderr]) {
    createInterface({ input }).on('line', (line) => lines.push(line));
  }
  const how = await child.exited;
  if (how !== 0) {
    throw new Error(`db:migrate --target multi failed (${how}): ${lines.slice(-20).join('\n')}`);
  }
  // As `prepareMultiTarget` of tools/db/global-setup.mjs, which also sets the log flag of a test run.
  psql(
    `insert into platform.databases (id, region, note)
     select 'b', region, 'the second tenant database of target multi' from platform.databases
      where id = 'main' on conflict (id) do nothing`,
    { db: DATABASES.platform },
  );
}

/**
 * Waits until both databases have no due pointer and no queued job, twice in a row. After `ms` it says
 * what is left and goes on: no reading needs an empty queue, a busy one only makes the load slower.
 */
async function quiet(what, running, { ms }) {
  const text = `select json_build_object(
    'due', (select count(*) from jobs.due where run_at <= now()),
    'jobs', (select count(*) from pgboss.job where state in ('created', 'retry', 'active')),
    'done', (select count(*) from pgboss.job where state = 'completed'))`;
  let still = 0;
  let left = '';
  let said = Date.now();
  await until(
    what,
    async () => {
      assertRunning(running);
      const both = [await ask('main', text), await ask('b', text)];
      left = both.map(({ due, jobs }) => `${due} due, ${jobs} queued`).join('; ');
      const empty = both.every(({ due, jobs, done }) => due + jobs === 0 && done > 0);
      still = empty ? still + 1 : 0;
      if (Date.now() - said > 15_000) {
        said = Date.now();
        log(`${what}: main and b: ${left}`);
      }
      return still >= 2;
    },
    ms,
    1_000,
  ).catch((error) => {
    assertGoing();
    assertRunning(running);
    log(`${error.message}; main and b: ${left || 'not read'}; going on`);
  });
}

/** The load as a child: `answered()` per tenant, and its messages asked for one after the other. */
async function startLoad(options) {
  assertGoing();
  const child = track(
    'the load',
    fork(join(repoRoot, 'tools/kpi/move-load.mjs'), [JSON.stringify(options)], {
      cwd: repoRoot,
      execArgv: TSX,
    }),
  );
  const { proc, exited } = child;
  let answered = {};
  proc.on('message', (message) => {
    if (message?.type === 'progress') answered = message.answered;
  });
  const next = (type) =>
    new Promise((resolve, reject) => {
      const take = (message) => {
        if (message?.type !== type) return;
        proc.off('message', take);
        resolve(message);
      };
      proc.on('message', take);
      exited.then((how) => reject(new Error(`the load ended (${how}) before "${type}"`)));
    });
  await next('ready');
  return {
    ...child,
    answered: () => answered,
    tell(type, answer) {
      const reply = next(answer);
      proc.send({ type });
      return reply;
    },
  };
}

/** Everything between the build of the databases and the readings; answers what was measured. */
async function measure({ records }) {
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(INBOX, { recursive: true });
  const port = await freePort();
  // Read by the seed in this process too, before any module of the product is loaded.
  Object.assign(process.env, {
    APP_DOMAIN: `localhost:${port}`,
    APP_ENV: 'development',
    TENANT_DOMAIN: '',
    BUILD_ID: 'kpi-move',
    FAKE_INBOX_DIR: INBOX,
    MIN_CLIENT_BUILD: '',
    RESEND_API_KEY: '',
    STRIPE_SECRET_KEY: '',
  });
  const run = await import('./move-run.ts');
  closePools = run.closePools;

  log(`writing ${records} records and their history`);
  const { workspaces, history } = await run.seedWorkspaces({
    records,
    domain: 'localhost',
    log: (line) => log(`seed: ${line}`),
  });
  const moving = workspaces.find(({ name }) => name === MOVING);
  const staying = workspaces.filter(({ name }) => name !== MOVING);

  const env = {
    ...process.env,
    PORT: String(port),
    TSX_TSCONFIG_PATH: join(repoRoot, 'tools/dev/tsconfig.json'),
  };
  const api = startNode('the API', ['apps/client/server/index.ts'], { env, file: 'api.log' });
  const worker = startNode('the worker', ['apps/worker/src/main.ts'], { env, file: 'worker.log' });
  const serving = [api, worker];
  const healthy = async () => {
    assertRunning(serving);
    try {
      const path = '/api/health';
      return isGood(
        (await hostRequest(port, `localhost:${port}`, path, { timeoutMs: 2_000 })).status,
      );
    } catch {
      return false;
    }
  };
  await until('the API answers', healthy, 120_000);
  const beats = `select json_build_object('n', (select count(*) from jobs.workers))`;
  await until(
    'the worker serves both databases',
    async () => {
      assertRunning(serving);
      return (await ask('main', beats)).n > 0 && (await ask('b', beats)).n > 0;
    },
    120_000,
  );
  log('the API and the worker run');

  const load = await startLoad({
    port,
    inboxDir: INBOX,
    rate: RATE,
    users: workspaces.map(({ name, email, host, listKey }) => ({
      name,
      email,
      host: `${host}:${port}`,
      listKey,
    })),
  });
  serving.push(load);
  await quiet('the first schedules of the worker', serving, { ms: QUIET_MS });
  const before = {};
  for (const stays of staying) before[stays.name] = await run.snapshotOf(stays);
  await load.tell('start', 'started');
  log(
    `the load runs at ${RATE} requests a second; every row of ${Object.keys(before).join(' and ')} is noted`,
  );
  await sleep(AROUND_MS);

  // The move.
  const events = [];
  const texts = [];
  const move = (command, ...args) =>
    runNode('db:move', ['tools/db/move.mjs', command, ...args, '--target', 'multi'], {
      onLine(line) {
        texts.push(line);
        const event = eventOf(line);
        if (event) events.push({ ...event, at: Date.now() });
      },
    });
  const moveStarted = Date.now();
  await move(
    'schedule',
    ...['--tenant', moving.tenantId, '--to', 'b', '--notice-hours', '0'],
    ...['--window', new Date(moveStarted + HALF_A_DAY).toISOString()],
    ...['--reason', 'the measurement of pnpm kpi:move'],
  );
  const moveId = /^move ([0-9a-f-]{36}) scheduled/m.exec(texts.join('\n'))?.[1];
  if (!moveId) throw new Error('db:move schedule named no move');
  await move('plan', '--id', moveId);
  const estimate = /read-only for about (\d+) min$/;
  const planned = Number(estimate.exec(texts.findLast((t) => estimate.test(t)) ?? '')?.[1]) || null;

  let ended;
  const sweeping = run.sweepAfterCopy(moveId, moving.tenantId, () => stopped ?? ended);
  // Looked at after the move, which tells more when both fail.
  sweeping.catch(() => {});
  const showing = setInterval(() => {
    const answered = Object.values(load.answered()).reduce((sum, n) => sum + n, 0);
    log(`the move goes on; ${answered} requests answered`);
  }, 30_000);
  try {
    await move('run', '--id', moveId, '--now');
  } finally {
    ended = 'the move ended first';
    clearInterval(showing);
  }
  const moveEnded = Date.now();
  assertRunning(serving);
  const row = await ask(
    'platform',
    `select row_to_json(m) from (
       select state, error, stats, read_only_started_at as "from", read_only_ended_at as "to",
              switched_at as "switchedAt", expected_minutes as minutes
         from platform.tenant_moves where id = ${literal(moveId)}) m`,
  );
  if (row?.state !== 'switched' || !row.from || !row.to || !row.switchedAt) {
    throw new Error(`the move ended ${row?.state ?? 'without a row'}, ${row?.error ?? 'no error'}`);
  }
  const swept = await sweeping;
  log(`the move is switched; the old slice was ${JSON.stringify(swept)}`);
  // The comparison before the window, which finds the slice gone, begins after the first round.
  const round = events.find(({ event }) => event === 'db.move_round');
  if (!(swept.commandLog > 0 && swept.jobsDone > 0) || !round || swept.endedAt > round.at) {
    throw new Error('the old slice did not go between the copy of its tables and the first round');
  }
  const window = { from: Date.parse(row.from), to: Date.parse(row.to) };

  // The load goes on on the new route.
  const others = () => staying.reduce((n, { name }) => n + (load.answered()[name] ?? 0), 0);
  await until(
    'the requests of the other tenants',
    async () => {
      assertRunning(serving);
      return others() >= MIN_REQUESTS + RATE && Date.now() - moveEnded >= AROUND_MS;
    },
    30 * 60_000,
  );
  const { answers, ledger } = await load.tell('stop', 'stopped');
  log(`the load ended: ${answers.length} answers, ${ledger.length} writes; reading each back`);
  const { found } = await load.tell('readBack', 'found');
  await load.exited;
  serving.pop();
  // What is left then is written later or never, and only the target's rows since the switch are
  // the worker's: the comparison leaves those out.
  await quiet('the jobs of the load', serving, { ms: SETTLE_MS });
  await stopChildren(serving, STOP_MS);

  log('comparing every row');
  const writtenSince = (name, since) => [
    ...new Set(
      ledger
        .filter((w) => w.tenant === name && w.outcome !== 'refused' && w.end >= since.getTime())
        .map(({ id }) => id),
    ),
  ];
  const say = (line) => log(`compare: ${line}`);
  const since = new Date(row.switchedAt);
  const moved = await run.compareSides(
    {
      tenantId: moving.tenantId,
      sourceId: 'main',
      targetId: 'b',
      cut: { since, ids: writtenSince(MOVING, since) },
    },
    say,
  );
  const stayed = {};
  for (const stays of staying) {
    const noted = before[stays.name];
    const ids = writtenSince(stays.name, noted.at);
    stayed[stays.name] = await run.compareStaying(stays, noted, ids, say);
  }

  const parts = partsOf(events);
  if (!parts.copiedAgain) throw new Error('db:move did not say what its last comparison found');
  const judged = {
    answers: judgeAnswers(answers, { moving: MOVING, window }),
    ledger: judgeLedger(ledger, found),
  };
  for (const failure of judged.answers.failures) log(`failed: ${JSON.stringify(failure)}`);
  for (const problem of judged.ledger.problems) log(`ledger: ${JSON.stringify(problem)}`);
  for (const [name, tables] of Object.entries({ [MOVING]: moved, ...stayed })) {
    const left = tables.filter(({ leftOut }) => leftOut > 0);
    const list = left.map((t) => `${t.table} ${t.leftOut} (${t.replaced} were there before)`);
    log(`${name}: written meanwhile and not compared: ${list.join(', ') || 'nothing'}`);
  }
  sayParts({ parts, stats: row.stats, history, planned: planned ?? row.minutes, window });
  const during = answers.filter(
    ({ tenant, at }) => tenant !== MOVING && at >= moveStarted && at <= moveEnded,
  ).length;
  const all = { records, measuredAt: new Date(moveEnded).toISOString() };
  return {
    KDB5: kdb5Reading({ ...all, moved, stayed, ledger: judged.ledger }),
    KDB6: kdb6Reading({ ...all, window, copiedAgain: parts.copiedAgain }),
    KDB7: kdb7Reading({
      ...all,
      answers: judged.answers,
      during,
      waits: waitsOf(answers, { moving: MOVING, window }),
      rate: RATE,
    }),
  };
}

/** The numbers that have no target; `not seen` for one that was not measured. */
function sayParts({ parts, stats, history, planned, window }) {
  const shown = (seconds) => (seconds === null ? 'not seen' : `${tenths(seconds)} s`);
  const { rowsCopied, rounds } = stats ?? {};
  const rows = Object.entries(history).map(([table, n]) => `${table} ${n}`);
  log(`history rows of the big tenant: ${rows.join(', ')}`);
  log(
    `bulk copy ${shown(parts.bulk)}, ${rowsCopied ?? 'not seen'} rows` +
      (parts.bulk > 0 && rowsCopied > 0
        ? `, ${Math.round(rowsCopied / parts.bulk)} rows a second`
        : '') +
      ` (the engine holds itself to 20000 a second); ${rounds ?? 'not seen'} rounds, the last one ` +
      'in the window included',
  );
  const real = (window.to - window.from) / 1_000;
  const share =
    parts.verification === null
      ? 'not seen'
      : `${tenths(parts.verification)} s, ${Math.round((parts.verification / real) * 100)}% of it`;
  log(
    `window ${tenths(real)} s: last round ${shown(parts.finalRound)}, verification ${share}; ` +
      `the plan said about ${planned ?? 'not seen'} min`,
  );
}

/** Stops what still runs and puts the databases back; true when that worked. */
async function putBack() {
  try {
    await stopChildren(children, stopped ? GIVE_UP_MS : STOP_MS);
    puttingBack = true;
    await Promise.race([closePools().catch(() => {}), sleep(GIVE_UP_MS)]);
    log('dropping the databases and migrating them again');
    await buildDatabases();
    log('the databases of target multi are migrated and empty');
    return true;
  } catch (error) {
    console.error(
      `kpi:move: the databases of target multi were not put back: ${error?.message ?? error}; run ` +
        '`node tools/db/ensure.mjs && pnpm db:migrate --target multi`, or `pnpm kpi:move` again',
    );
    return false;
  }
}

function sayReadings(readings, { log: withRow }) {
  const date = new Date().toISOString().slice(0, 10);
  const step = process.env.KDB_STEP || stepTag(repoRoot);
  for (const [id, reading] of Object.entries(readings)) {
    const { value, pass, detail } = reading;
    const shown = typeof value === 'object' ? JSON.stringify(value) : `${value} s`;
    const verdict = `target ${pass ? 'met' : 'missed'}`;
    console.log(`${id}: ${shown}; ${detail}; ${verdict}`);
    writeReading(id, { ...reading, target: moveTargets[id] });
    if (!withRow) continue;
    const text = `${shown}; ${detail}`.replaceAll('|', '/');
    logRow(repoRoot, `| ${date} | ${step} | ${id} | ${text} | ${verdict}; pnpm kpi:move |`);
  }
}

/** The last lines of the API and the worker, which are not printed while they run. */
function sayLogs() {
  for (const file of ['api.log', 'worker.log']) {
    let text = '';
    try {
      text = readFileSync(join(WORK, file), 'utf8').trim();
    } catch {
      // It had not begun.
    }
    if (text) console.error(`${file}, its last lines:\n${text.split('\n').slice(-20).join('\n')}`);
  }
}

async function main(argv) {
  const args = moveArgs(argv);
  if (!(RATE >= 1 && RATE <= 1_000)) throw new Error('KDB_RATE is a number from 1 to 1000');
  const notLocal = whyNotLocal(process.env);
  if (notLocal) throw new Error(`this command drops local databases: ${notLocal}`);
  const { localDbEnv } = await import('../../packages/db/src/env.ts');
  const { useTestDatabases } = await import('../db/rebuild-grown.mjs');
  // Nothing of the shell leads elsewhere: neither a URL nor a region of a deployment.
  for (const name of Object.keys(process.env)) {
    if (name.includes('DATABASE_URL') || name === 'APP_REGION') delete process.env[name];
  }
  Object.assign(process.env, localDbEnv('multi'));

  let code = 0;
  for (const [signal, exit] of Object.entries({ SIGHUP: 129, SIGINT: 130, SIGTERM: 143 })) {
    process.on(signal, () => {
      if (puttingBack) log(`${signal}: the databases are being put back; this ends by itself`);
      if (stopped || puttingBack) return;
      stopped = `stopped by ${signal}`;
      code = exit;
      log(`${stopped}: the processes are ended and the databases are put back`);
      // Whoever waits for one of them goes on at once.
      void stopChildren(children, GIVE_UP_MS);
    });
  }

  await runNode('ensure', ['tools/db/ensure.mjs']);
  const { alone, failure, end } = await useTestDatabases(async () => {
    let readings;
    try {
      log('dropping, creating and migrating the databases of target multi');
      await buildDatabases();
      assertGoing();
      readings = await measure(args);
    } catch (error) {
      console.error(`kpi:move: ${error?.message ?? error}; no reading recorded`);
      if (!stopped) sayLogs();
      code ||= 1;
    }
    const back = await putBack();
    if (stopped) return true;
    if (readings) {
      sayReadings(readings, args);
      // `gateExit` reads the flag, and a reading that is not a pass.
      if (Object.values(readings).some((r) => gateExit(r, argv) !== 0)) code = 1;
    }
    if (!back) code = 1;
    return true;
  });
  await end();
  if (failure !== undefined) throw failure;
  if (alone !== true) {
    throw new Error('a test run uses the databases of target multi; nothing was changed');
  }
  if (code === 0) rmSync(WORK, { recursive: true, force: true });
  else log(`the lines of the API and the worker are in ${WORK}`);
  log('done');
  return code;
}

if (isMain(import.meta.url)) {
  let code = 1;
  try {
    code = await main(process.argv.slice(2));
  } catch (error) {
    console.error(`kpi:move: ${error?.message ?? error}`);
  }
  // The pools of the seed still hold connections to databases that are gone.
  process.exit(code);
}
