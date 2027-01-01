// pnpm db:replica start|stop|status
// pnpm test:replica [vitest options]   (node tools/db/replica.mjs test)
// A real hot standby of the local PostgreSQL cluster for the suite that proves the reporting copy
// against it (docs/design/part-32.md 2.15, autobuild/SPEC.md Q32.8, KR1).
// - `start` makes it with `pg_basebackup -R -X stream` as the `postgres` system user over the
//   local socket, into `.tmp/replica` (owned by `postgres`, mode 0700), gives it a minimal
//   `postgresql.conf` of its own (port 5434; the cluster's configuration lives in /etc, not in the
//   data folder) and starts it; it returns once the standby accepts connections and
//   `pg_is_in_recovery()` is true. Already running: nothing to do.
// - `stop` stops it (`pg_ctl stop -m fast`) and removes the folder; nothing is left running.
// - `status` prints `replica: running on port 5434 (in recovery)` or `replica: not running`.
// - `test` (pnpm test:replica) starts it, runs the files of TEST_FILES with ERP_REPLICA_TESTS=1 and
//   the standby's URL as the reporting copy, one vitest run after the other (each with the options
//   given), and stops it in every case (pass, failure, error, SIGINT/SIGTERM/SIGHUP). Its exit code
//   is that of the first vitest run that failed.
//   While it runs, the test database has `synchronous_commit=on`, as a hosted database has it. The
//   local server has it off (throwaway.mjs): a commit then returns before its record is in the log,
//   and a standby that lacks the row is taken for caught up. At the end, in every case, the database
//   gets back what it had itself before (normally nothing); an error there is reported and gives a
//   non-zero exit code. Two things can leave the setting on: a hard kill (SIGKILL), and a signal
//   (Ctrl-C) that ends `psql` while it makes the setting or takes it back, such as a second one. The
//   file BEFORE_FILE then stays and says what was there before: the next run of this checkout reads
//   it and takes the setting back.
//   By hand: `alter database erp_test reset synchronous_commit`.
//   The run also holds the lock of the test databases (rebuild-grown.mjs) from before the setting to
//   its end: a grown database is made anew first, and not in between, which would lose the setting.
//   It refuses (exit 1), before it changes anything, when PGHOST, PGHOSTADDR, PGPORT or PGSERVICE
//   may lead `psql` to another server than the local one.
// Exit codes: 0 done; 1 an error or a bad command line; 3 the operating system or the permission
// system refused `runuser`, `pg_basebackup` or the standby's `pg_ctl start` itself
// (`replica: refused: <reason>`).
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  chownSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { answers, asPostgres, hasCommand, literal, psql, root } from './lib.mjs';
import { rebuildGrown, useTestDatabases } from './rebuild-grown.mjs';
import { whyNotThrowaway } from './throwaway.mjs';

export const PORT = 5434;
export const DIR = join(root, '.tmp', 'replica');
/** While a run has changed the test database: what the database had before (`commitsOn`). */
export const BEFORE_FILE = join(root, '.tmp', 'replica-synchronous-commit.json');
/**
 * The files of `pnpm test:replica`, in the order they run. The last case of reporting.replica
 * promotes the standby, so that file is always the last one.
 */
export const TEST_FILES = [
  'packages/server/test/reports/export.replica.test.ts',
  'packages/records/test/rollup/store.replica.test.ts',
  'packages/db/test/reporting.replica.test.ts',
];
export const RUNNING = `replica: running on port ${PORT} (in recovery)`;
export const NOT_RUNNING = 'replica: not running';
export const EXIT_REFUSED = 3;
/** The application name of the standby URL the test gets as its reporting copy. */
export const APPLICATION_NAME = 'erp_reporting';
const USAGE = 'usage: pnpm db:replica start|stop|status | pnpm test:replica [vitest options]';
/** Seconds `start` waits for the standby to accept connections in recovery. */
const START_LIMIT_SECONDS = 120;
/** Settings a hot standby must have at least as high as its primary. */
const AT_LEAST_PRIMARY = [
  'max_connections',
  'max_worker_processes',
  'max_wal_senders',
  'max_prepared_transactions',
  'max_locks_per_transaction',
];
const PG_BIN = '/usr/lib/postgresql/16/bin';

/** A refusal of a tool itself by the operating system or the permission system (exit 3). */
export class RefusedError extends Error {}

/** The path of a PostgreSQL program: the PostgreSQL 16 folder, else `pg_config --bindir`, else PATH. */
function pgBin(name) {
  if (existsSync(join(PG_BIN, name))) return join(PG_BIN, name);
  if (hasCommand('pg_config')) {
    const dir = spawnSync('pg_config', ['--bindir'], { encoding: 'utf8' }).stdout?.trim();
    if (dir && existsSync(join(dir, name))) return join(dir, name);
  }
  return name;
}

// ---------- child processes ----------

/** The child process running now, so a signal can be passed on to it; `group`: it leads its own. */
let current = null;
/** The first signal received (SIGINT, SIGTERM, SIGHUP), or null. */
let interrupted = null;

/**
 * Runs `cmd` and resolves (never rejects) with `{ code, signal, stdout, stderr, error }`. Output is
 * captured unless `inherit`; `cwd` is `/` by default, which `postgres` may always read. `group`
 * gives it a process group of its own, so that `passOn` reaches what it started as well.
 */
export function run(
  cmd,
  args,
  { inherit = false, cwd = '/', env = process.env, group = false } = {},
) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    const child = spawn(cmd, args, {
      cwd,
      env,
      stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'],
      detached: group,
    });
    current = { child, group };
    child.stdout?.on('data', (d) => {
      stdout += d;
    });
    child.stderr?.on('data', (d) => {
      stderr += d;
    });
    const done = (result) => {
      if (current?.child === child) current = null;
      resolve({ stdout, stderr, error: null, ...result });
    };
    child.on('error', (error) => done({ code: null, signal: null, error }));
    child.on('close', (code, signal) => done({ code, signal }));
  });
}

/** Sends `signal` to the child process running now, with `group` to its whole process group. */
export function passOn(signal) {
  if (!current) return;
  const { child, group } = current;
  if (!group || child.pid === undefined) {
    child.kill(signal);
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error; // ESRCH: it has ended
  }
}

/** Runs a PostgreSQL program as the local superuser (`runuser -u postgres` as root). */
function runPg(name, args, options) {
  const [cmd, cmdArgs] = asPostgres(pgBin(name), args);
  return run(cmd, cmdArgs, options);
}

const DENIED = /permission denied|operation not permitted|not permitted/i;

/**
 * The reason when the tool itself was refused: it could not be executed (EACCES, EPERM), it was
 * killed by the system call filter (SIGSYS), or `runuser` reported that it may not switch to
 * `postgres`. Anything else, including errors of the tool's own work, is null.
 */
export function refusalOf(tool, r) {
  if (r.error && ['EACCES', 'EPERM'].includes(r.error.code)) return `${tool}: ${r.error.message}`;
  if (r.signal === 'SIGSYS') return `${tool}: killed by SIGSYS`;
  const runuser = r.stderr
    .split('\n')
    .find((line) => line.startsWith('runuser: ') && DENIED.test(line));
  return runuser ?? null;
}

/** Throws RefusedError for a refusal of the tool, Error for any other failure. */
function check(tool, r) {
  const refused = refusalOf(tool, r);
  if (refused) throw new RefusedError(refused);
  if (r.error) throw new Error(`${tool}: ${r.error.message}`);
  if (r.code !== 0) {
    const why = r.stderr.trim() || r.stdout.trim() || `exit ${r.code ?? r.signal}`;
    throw new Error(`${tool} failed: ${why}`);
  }
  return r;
}

function stopIfInterrupted() {
  if (interrupted) throw new Error(`interrupted by ${interrupted}`);
}

// ---------- the state of the standby ----------

/** True when the standby in DIR accepts connections and is in recovery. */
export async function inRecovery() {
  if (!existsSync(join(DIR, `.s.PGSQL.${PORT}`))) return false;
  const r = await runPg('psql', [
    '-X',
    '-At',
    '-h',
    DIR,
    '-p',
    String(PORT),
    '-d',
    'postgres',
    '-c',
    'select pg_is_in_recovery()',
  ]);
  return r.code === 0 && r.stdout.trim() === 't';
}

/** True when any server answers on port 5434 (TCP on localhost, or the socket in DIR). */
export async function portAnswers() {
  const ready = (host) =>
    run(pgBin('pg_isready'), ['-q', '-h', host, '-p', String(PORT), '-t', '3']).then(
      // 0 accepting, 1 rejecting (starting or stopping): both are a server; 2 none, 3 no attempt.
      (r) => r.code === 0 || r.code === 1,
    );
  if (await ready('localhost')) return true;
  return existsSync(DIR) && (await ready(DIR));
}

/** The facts of the primary the standby needs, read as the superuser. */
function primaryFacts() {
  const names = ['unix_socket_directories', 'port', 'hba_file', 'ident_file', ...AT_LEAST_PRIMARY];
  const json = psql(
    `select json_object_agg(name, setting)::text from pg_settings
     where name in (${names.map(literal).join(', ')})`,
  );
  const facts = JSON.parse(json);
  const socket = String(facts.unix_socket_directories ?? '')
    .split(',')[0]
    .trim();
  if (!socket) throw new Error('the local cluster has no unix socket folder');
  return { ...facts, socket };
}

/** The `postgresql.conf` of the standby: only what differs from the defaults. */
export function standbyConf(facts, dir = DIR) {
  const lines = [
    '# Written by tools/db/replica.mjs: the local hot standby of pnpm test:replica.',
    `port = ${PORT}`,
    "listen_addresses = 'localhost'",
    `unix_socket_directories = ${literal(dir)}`,
    'hot_standby = on',
    `hba_file = ${literal(facts.hba_file)}`,
    `ident_file = ${literal(facts.ident_file)}`,
    ...AT_LEAST_PRIMARY.map((name) => `${name} = ${Number(facts[name])}`),
    // A throw-away copy: no fsync, and the log in the folder itself.
    'fsync = off',
    'logging_collector = on',
    "log_directory = 'log'",
    "log_filename = 'replica.log'",
  ];
  return `${lines.join('\n')}\n`;
}

/** The uid and gid of the `postgres` system user, or null when not running as root. */
function postgresOwner() {
  const asRoot = typeof process.getuid === 'function' && process.getuid() === 0;
  if (!asRoot) return null;
  const id = (flag) => Number(spawnSync('id', [flag, 'postgres'], { encoding: 'utf8' }).stdout);
  const uid = id('-u');
  const gid = id('-g');
  if (!Number.isInteger(uid) || !Number.isInteger(gid) || uid <= 0) {
    throw new Error('no postgres system user');
  }
  return { uid, gid };
}

/** The end of the standby's logs, for an error message. */
function logTail() {
  const parts = [];
  for (const file of [join(DIR, 'startup.log'), join(DIR, 'log', 'replica.log')]) {
    try {
      const text = readFileSync(file, 'utf8').trim().split('\n').slice(-8).join('\n');
      if (text) parts.push(text);
    } catch {
      // not written
    }
  }
  return parts.length > 0 ? `\n${parts.join('\n')}` : '';
}

// ---------- the commands ----------

/** Starts the standby, or does nothing when it runs. Throws RefusedError or Error. */
export async function start() {
  if (await inRecovery()) {
    console.log(RUNNING);
    return;
  }
  const started = Date.now();
  // Leftovers of an interrupted run go first.
  if (existsSync(DIR)) await stop({ quiet: true });
  if (await portAnswers()) throw new Error(`another server answers on port ${PORT}`);
  if (!answers() && hasCommand('pg_ctlcluster')) {
    spawnSync('pg_ctlcluster', ['16', 'main', 'start'], { stdio: 'ignore' });
  }
  if (!answers()) throw new Error('the local PostgreSQL cluster does not answer');
  const facts = primaryFacts();

  mkdirSync(join(root, '.tmp'), { recursive: true });
  mkdirSync(DIR, { mode: 0o700 });
  const owner = postgresOwner();
  if (owner) chownSync(DIR, owner.uid, owner.gid);
  chmodSync(DIR, 0o700);

  try {
    console.log(`replica: base backup of the local cluster into ${DIR}`);
    check(
      'pg_basebackup',
      await runPg(
        'pg_basebackup',
        [
          '-D',
          DIR,
          '-R',
          '-X',
          'stream',
          '-c',
          'fast',
          '--no-sync',
          '-h',
          facts.socket,
          '-p',
          String(facts.port),
        ],
        // It forks a process that streams the log. A signal to the first alone leaves that one
        // behind with our pipes open, and the run would wait for it without end.
        { group: true },
      ),
    );
    stopIfInterrupted();
    const conf = join(DIR, 'postgresql.conf');
    writeFileSync(conf, standbyConf(facts), { mode: 0o600 });
    if (owner) chownSync(conf, owner.uid, owner.gid);

    const r = await runPg('pg_ctl', [
      'start',
      '-D',
      DIR,
      '-w',
      '-t',
      String(START_LIMIT_SECONDS),
      '-l',
      join(DIR, 'startup.log'),
    ]);
    const refused = refusalOf('pg_ctl start', r);
    if (refused) throw new RefusedError(refused);
    if (r.error || r.code !== 0) {
      const why = r.error?.message ?? (r.stderr.trim() || `exit ${r.code ?? r.signal}`);
      throw new Error(`pg_ctl start failed: ${why}${logTail()}`);
    }
    stopIfInterrupted();
    const deadline = started + START_LIMIT_SECONDS * 1000;
    while (!(await inRecovery())) {
      stopIfInterrupted();
      if (Date.now() > deadline) {
        throw new Error(
          `the standby is not in recovery after ${START_LIMIT_SECONDS} s${logTail()}`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  } catch (error) {
    await stop({ quiet: true }).catch((e) => console.error(`replica: ${e.message}`));
    throw error;
  }
  console.log(`replica: started in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  console.log(RUNNING);
}

/** True while the process `pid` exists. */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/** Stops the standby and removes its folder; safe to repeat. Throws when something is left. */
export async function stop({ quiet = false } = {}) {
  if (!existsSync(DIR)) {
    if (!quiet) console.log(NOT_RUNNING);
    return;
  }
  const pidFile = join(DIR, 'postmaster.pid');
  if (existsSync(pidFile)) {
    const pid = Number(readFileSync(pidFile, 'utf8').split('\n')[0]);
    const r = await runPg('pg_ctl', ['stop', '-D', DIR, '-m', 'fast', '-w', '-t', '60']);
    if (r.code !== 0 && Number.isInteger(pid) && pid > 0 && alive(pid)) {
      // pg_ctl could not stop it: an immediate shutdown of the postmaster of this folder.
      let cmdline = '';
      try {
        cmdline = readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ');
      } catch {
        // gone meanwhile
      }
      if (cmdline.includes(DIR)) process.kill(pid, 'SIGQUIT');
      for (let i = 0; i < 100 && alive(pid); i++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      if (alive(pid)) throw new Error(`the standby (pid ${pid}) did not stop: ${r.stderr.trim()}`);
    }
  }
  rmSync(DIR, { recursive: true, force: true });
  if (await portAnswers()) throw new Error(`a server still answers on port ${PORT}`);
  if (!quiet) console.log('replica: stopped');
}

export async function status() {
  console.log((await inRecovery()) ? RUNNING : NOT_RUNNING);
}

/**
 * The standby's URL as the reporting copy: the `erp_client` URL of `.env.test` (its tenant
 * database) on port 5434 with `application_name=erp_reporting`. Built at run time; never printed.
 */
export function standbyUrl(envFile = join(root, '.env.test')) {
  const base = parseEnv(readFileSync(envFile, 'utf8')).CLIENT_TENANT_DATABASE_URL;
  if (!base) throw new Error('.env.test has no CLIENT_TENANT_DATABASE_URL');
  const url = new URL(base);
  url.port = String(PORT);
  url.searchParams.set('application_name', APPLICATION_NAME);
  return url.toString();
}

/** The database the suite writes to: every URL of `.env.test` names this one. */
export function testDatabase(envFile) {
  return decodeURIComponent(new URL(standbyUrl(envFile)).pathname.slice(1));
}

// ---------- synchronous_commit of the test database ----------

/** Throws when `env` may lead `psql` to another server than the one of this machine, port 5432. */
export function assertLocalServer(env = process.env) {
  // The databases of the server do not matter here: only the test database is changed.
  const why = whyNotThrowaway({ env, databases: [] });
  if (why !== null) throw new Error(`the test database is not touched: ${why}`);
}

/** The `synchronous_commit` set for the database itself (`alter database ... set`), or null. */
export function ownCommitSetting(database) {
  const value = psql(
    `select split_part(c, '=', 2)
       from pg_db_role_setting s join pg_database d on d.oid = s.setdatabase, unnest(s.setconfig) c
      where s.setrole = 0 and d.datname = ${literal(database)} and c like 'synchronous_commit=%'`,
  );
  return value || null;
}

/** What a run that was killed wrote to `file` for `database`: `{ before }`, or null. */
function leftBehind(database, file) {
  try {
    const left = JSON.parse(readFileSync(file, 'utf8'));
    return left.database === database ? left : null;
  } catch {
    return null; // no file
  }
}

/**
 * Sets `synchronous_commit=on` for `database`; sessions opened from now on have it. Returns the
 * function that takes it back to what the database had itself before, and throws when it cannot.
 */
export function commitsOn(database, file = BEFORE_FILE) {
  assertLocalServer();
  const now = ownCommitSetting(database);
  // An `on` beside the file of a killed run is that run's, not the database's own.
  const left = now === 'on' ? leftBehind(database, file) : null;
  const before = left ? left.before : now;
  mkdirSync(dirname(file), { recursive: true });
  // First the file, whole or not at all, then the setting: a kill in between loses nothing.
  writeFileSync(`${file}.new`, JSON.stringify({ database, before }));
  renameSync(`${file}.new`, file);
  const alter = `alter database "${database.replaceAll('"', '""')}"`;
  psql(`${alter} set synchronous_commit = 'on'`);
  return () => {
    psql(
      before === null
        ? `${alter} reset synchronous_commit`
        : `${alter} set synchronous_commit = ${literal(before)}`,
    );
    rmSync(file, { force: true });
  };
}

/**
 * Makes sure the server and its databases are there and holds the lock of the test databases, as
 * every test run does. Resolves to the function that gives the lock back.
 */
async function claimTestDatabases() {
  const ensure = async () => {
    const r = await run(process.execPath, ['tools/db/ensure.mjs'], { inherit: true, cwd: root });
    if (r.error || r.code !== 0) throw new Error('node tools/db/ensure.mjs failed');
  };
  await ensure();
  const { failure, end } = await useTestDatabases((lock) => rebuildGrown('test', lock));
  if (failure !== undefined) {
    console.warn(`replica: test databases not rebuilt: ${failure?.message ?? failure}`);
    try {
      await ensure();
    } catch (error) {
      await end();
      throw error;
    }
  }
  return end;
}

const SIGNAL_CODES = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 };

/**
 * Runs `runFile(file)` (resolves to its exit code) for each of `files`, one after the other, the
 * later ones after a failure too. Resolves to the first exit code that is not 0, else 0.
 */
export async function runInOrder(files, runFile) {
  let code = 0;
  for (const file of files) {
    stopIfInterrupted();
    const result = await runFile(file);
    if (code === 0) code = result;
  }
  return code;
}

/**
 * Runs every one of `ends`, one after the other, the later ones after an error too. Each error is
 * reported and makes the exit code 1 when `code` is 0. Resolves to the exit code.
 */
export async function finish(code, ends) {
  let result = code;
  for (const end of ends) {
    try {
      await end();
    } catch (error) {
      console.error(`replica: ${error.message}`);
      if (result === 0) result = 1;
    }
  }
  return result;
}

/**
 * pnpm test:replica: the setting and the standby, the suite, both taken back in every case.
 * Resolves to the exit code.
 */
export async function testReplica(vitestArgs) {
  let code = 1;
  const ends = [() => stop()];
  try {
    assertLocalServer();
    ends.push(await claimTestDatabases());
    stopIfInterrupted();
    // Taken back first, before the lock is given back.
    ends.unshift(commitsOn(testDatabase()));
    stopIfInterrupted();
    await start();
    const vitest = join(root, 'node_modules', '.bin', 'vitest');
    const env = {
      ...process.env,
      ERP_REPLICA_TESTS: '1',
      REPORTING_TENANT_DATABASE_URL: standbyUrl(),
    };
    code = await runInOrder(TEST_FILES, async (file) => {
      const r = await run(vitest, ['run', file, ...vitestArgs], { inherit: true, cwd: root, env });
      if (r.error) throw new Error(`vitest: ${r.error.message}`);
      return r.code ?? SIGNAL_CODES[r.signal] ?? 1;
    });
  } catch (error) {
    code = error instanceof RefusedError ? EXIT_REFUSED : 1;
    console.error(`replica: ${error instanceof RefusedError ? 'refused: ' : ''}${error.message}`);
  }
  code = await finish(code, ends);
  if (interrupted && code === 0) code = SIGNAL_CODES[interrupted];
  return code;
}

/** The signals that end a run: passed on to the running child; the run then takes back what it made. */
function onSignals() {
  for (const signal of Object.keys(SIGNAL_CODES)) {
    process.on(signal, () => {
      interrupted ??= signal;
      passOn(signal);
    });
  }
}

async function main(argv) {
  const [command, ...rest] = argv;
  if (command === 'test') return testReplica(rest);
  if (rest.length > 0 || !['start', 'stop', 'status'].includes(command)) {
    // Never repeated: it can be a database URL.
    console.error(command ? `unknown command; ${USAGE}` : USAGE);
    return 1;
  }
  if (command === 'status') {
    await status();
    return 0;
  }
  try {
    if (command === 'start') await start();
    else await stop();
    return interrupted ? SIGNAL_CODES[interrupted] : 0;
  } catch (error) {
    if (error instanceof RefusedError) {
      console.error(`replica: refused: ${error.message}`);
      return EXIT_REFUSED;
    }
    console.error(`replica: ${error.message}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  onSignals();
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    // `status` and the reading of the arguments are outside the try of `main`.
    (error) => {
      console.error(`replica: ${error?.message ?? error}`);
      process.exit(1);
    },
  );
}
