// Private, throwaway PostgreSQL 16 clusters for the standby tests (docs/design/part-31.md 2.11).
// The shared local cluster has `wal_level = replica` and cannot be restarted under the other
// tests, so each standby test starts clusters of its own under `.tmp/standby/<random>/`, with
// `wal_level = logical`, the roles of `pnpm db:setup` plus `erp_replicator` and `erp_backup`
// (design 2.3), and removes them again. Binaries come from `PG_BINDIR`, else `pg_config --bindir`,
// else /usr/lib/postgresql/16/bin; none found is a failure, never a skip. As root (the build
// machine) every server command runs as the `postgres` user through `runuser`, since `initdb`,
// `pg_ctl` and `postgres` refuse root. The shared cluster is never touched.
import { execFile, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  accessSync,
  appendFileSync,
  chownSync,
  constants,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import postgres from 'postgres';
import { hasCommand, literal, roles, root } from '../db/lib.mjs';

export const DEFAULT_BINDIR = '/usr/lib/postgresql/16/bin';
/** Every private cluster lives below this folder; the leftover checks look for `.tmp/standby/`. */
export const STANDBY_TMP = join(root, '.tmp', 'standby');
const OWNER_FILE = 'owner.json';
const PG_MAJOR = 16;
const START_TRIES = 5;
/** A folder without an owner file younger than this may be one another process is creating. */
const ORPHAN_GRACE_MS = 60_000;
const SERVER_BINARIES = ['initdb', 'pg_ctl', 'postgres'];

/** The short role names of `url(db, role)` and the roles they stand for. */
export const ROLE_NAMES = {
  migrator: 'erp_migrator',
  client: 'erp_client',
  admin: 'erp_admin',
  ops: 'erp_ops',
  dispatch: 'erp_dispatch',
  replicator: 'erp_replicator',
  backup: 'erp_backup',
};

// ---------- binaries ----------

function pgConfigBindirOfPath() {
  if (!hasCommand('pg_config')) return undefined;
  const r = spawnSync('pg_config', ['--bindir'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() || undefined : undefined;
}

/** Why `dir` is not a PostgreSQL 16 server folder, or undefined when it is one. */
function binDirProblem(dir) {
  for (const name of SERVER_BINARIES) {
    try {
      accessSync(join(dir, name), constants.X_OK);
    } catch {
      return `no executable ${name}`;
    }
  }
  const r = spawnSync(join(dir, 'postgres'), ['--version'], { encoding: 'utf8' });
  const major = Number(/\(PostgreSQL\)\s+(\d+)/.exec(r.stdout ?? '')?.[1]);
  if (r.status !== 0 || !major) return 'postgres --version gave no version';
  if (major !== PG_MAJOR) return `postgres is major version ${major}, not ${PG_MAJOR}`;
  return undefined;
}

/**
 * The folder of the PostgreSQL 16 server binaries: `PG_BINDIR`, else `pg_config --bindir`, else
 * the default folder; the first that holds `initdb`, `pg_ctl` and `postgres` of major version 16.
 * `options` replaces the last two candidates (tests).
 */
export function findBinDir(
  env = process.env,
  { pgConfigBindir = pgConfigBindirOfPath, defaultDir = DEFAULT_BINDIR } = {},
) {
  const candidates = [
    ['PG_BINDIR', env.PG_BINDIR || undefined],
    ['pg_config --bindir', pgConfigBindir()],
    [`the default folder ${defaultDir}`, defaultDir],
  ];
  const tried = [];
  for (const [source, dir] of candidates) {
    if (!dir) {
      tried.push(`${source}: not set`);
      continue;
    }
    const problem = binDirProblem(dir);
    if (!problem) return dir;
    tried.push(`${source} (${dir}): ${problem}`);
  }
  throw new Error(
    `PostgreSQL ${PG_MAJOR} server binaries (${SERVER_BINARIES.join(', ')}) not found; set ` +
      `PG_BINDIR to their folder. Tried ${tried.join('; ')}.`,
  );
}

// ---------- running server commands ----------

const asRoot = typeof process.getuid === 'function' && process.getuid() === 0;

/** The environment of a server command: without the libpq variables of the caller. */
function commandEnv() {
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (/^PG[A-Z]+$/.test(name)) delete env[name];
  return env;
}

function commandLine(binDir, bin, args) {
  if (!asRoot) return [join(binDir, bin), args];
  if (!hasCommand('runuser')) {
    throw new Error('running as root needs runuser to start PostgreSQL as the postgres user');
  }
  return ['runuser', ['-u', 'postgres', '--', join(binDir, bin), ...args]];
}

function runSync(binDir, bin, args) {
  const [cmd, cmdArgs] = commandLine(binDir, bin, args);
  const r = spawnSync(cmd, cmdArgs, { cwd: '/', encoding: 'utf8', env: commandEnv() });
  return { ok: !r.error && r.status === 0, output: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

function runAsync(binDir, bin, args) {
  const [cmd, cmdArgs] = commandLine(binDir, bin, args);
  return new Promise((resolve) => {
    execFile(cmd, cmdArgs, { cwd: '/', encoding: 'utf8', env: commandEnv() }, (error, out, err) =>
      resolve({ ok: !error, output: `${out ?? ''}${err ?? ''}` }),
    );
  });
}

function postgresIds() {
  const id = (flag) => Number(spawnSync('id', [flag, 'postgres'], { encoding: 'utf8' }).stdout);
  const uid = id('-u');
  const gid = id('-g');
  if (!Number.isInteger(uid) || !Number.isInteger(gid) || uid <= 0) {
    throw new Error('running as root needs an operating-system user named postgres');
  }
  return { uid, gid };
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// ---------- owners and the sweep ----------

/** The start time of process `pid` in clock ticks since boot (Linux), or null. */
function startTimeOf(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] ?? null;
  } catch {
    return null;
  }
}

/** True while `pid` runs; a zombie (ended, not reaped yet) counts as ended. */
export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
  } catch (error) {
    if (error.code !== 'EPERM') return false;
  }
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) !== 'Z';
  } catch {
    return !existsSync('/proc/self');
  }
}

/** True while the process that wrote the owner file runs (the same pid and the same start). */
function ownerAlive(owner) {
  if (!pidAlive(owner.pid)) return false;
  const start = startTimeOf(owner.pid);
  return !(owner.start && start && owner.start !== start);
}

function postmasterPid(data) {
  try {
    return Number(readFileSync(join(data, 'postmaster.pid'), 'utf8').split('\n')[0]);
  } catch {
    return undefined;
  }
}

/** True when `pid` is a server of `data` (its command line names the folder) or /proc is absent. */
function isServerOf(pid, data) {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(data);
  } catch {
    return !existsSync('/proc/self');
  }
}

/**
 * Stops whatever server runs in the cluster folder `dir`, synchronously: `pg_ctl stop` in `mode`,
 * then the signals to the pid of `postmaster.pid` when the server still runs.
 */
function haltSync(binDir, dir, mode) {
  const data = join(dir, 'data');
  if (!existsSync(join(data, 'postmaster.pid'))) return;
  if (binDir) runSync(binDir, 'pg_ctl', ['-D', data, '-m', mode, '-w', '-t', '30', 'stop']);
  const pid = postmasterPid(data);
  if (!pid || !pidAlive(pid) || !isServerOf(pid, data)) return;
  for (const signal of ['SIGQUIT', 'SIGKILL']) {
    try {
      process.kill(pid, signal);
    } catch {
      return;
    }
    for (let i = 0; i < 50 && pidAlive(pid); i++) sleepSync(100);
    if (!pidAlive(pid)) return;
  }
}

function readOwner(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, OWNER_FILE), 'utf8'));
  } catch {
    return undefined;
  }
}

/**
 * Removes the clusters of dead owners: every folder under `.tmp/standby` whose owner process has
 * ended (or that has no owner file and is older than a minute) is stopped and removed. A folder
 * of a live owner (another test worker, or a killed cluster waiting for `restart()`) is left.
 */
export function sweep(binDir = findBinDirOrUndefined()) {
  let names;
  try {
    names = readdirSync(STANDBY_TMP);
  } catch {
    return [];
  }
  const removed = [];
  for (const name of names) {
    const dir = join(STANDBY_TMP, name);
    const owner = readOwner(dir);
    if (owner) {
      if (ownerAlive(owner)) continue;
    } else {
      let age = 0;
      try {
        age = Date.now() - statSync(dir).mtimeMs;
      } catch {
        continue;
      }
      if (age < ORPHAN_GRACE_MS) continue;
    }
    try {
      haltSync(binDir, dir, 'immediate');
      rmSync(dir, { recursive: true, force: true });
      removed.push(dir);
    } catch {
      // Another process sweeps it at the same time, or it cannot be removed now; the next start tries again.
    }
  }
  return removed;
}

function findBinDirOrUndefined() {
  try {
    return findBinDir();
  } catch {
    return undefined;
  }
}

// ---------- the clusters this process started ----------

/** Clusters started by this process and not stopped yet, by folder. */
const live = new Map();
let exitHandlerAdded = false;

function rememberCluster(dir, haltNow) {
  live.set(dir, haltNow);
  if (exitHandlerAdded) return;
  exitHandlerAdded = true;
  // Synchronous: an `exit` listener cannot wait. The sweep of the next start is the last resort.
  process.on('exit', () => {
    for (const haltNow of [...live.values()]) {
      try {
        haltNow();
      } catch {
        // keep stopping the others
      }
    }
  });
}

/** Stops every cluster this process started and has not stopped yet. */
export async function stopAll() {
  for (const haltNow of [...live.values()]) haltNow();
}

// ---------- starting a cluster ----------

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const quoteIdent = (name) => `"${String(name).replaceAll('"', '""')}"`;
const newPassword = () => randomBytes(18).toString('base64url');

/** The password of every role: the local ones of `pnpm db:setup`, new ones for the other two. */
function passwordsFor(given = {}) {
  const out = {
    ...roles,
    erp_replicator: newPassword(),
    erp_backup: newPassword(),
  };
  for (const [key, value] of Object.entries(given)) {
    const role = ROLE_NAMES[key] ?? key;
    if (!Object.values(ROLE_NAMES).includes(role)) throw new Error(`unknown role "${key}"`);
    out[role] = value;
  }
  return out;
}

function rolesSql(passwords) {
  const plain = 'nosuperuser nocreaterole nocreatedb';
  const lines = [];
  for (const name of Object.keys(roles)) {
    lines.push(
      `create role ${name} with login ${plain} nobypassrls noreplication password ${literal(passwords[name])};`,
    );
  }
  lines.push(
    `create role erp_replicator with login ${plain} replication bypassrls password ${literal(passwords.erp_replicator)};`,
    'grant pg_read_all_data, pg_write_all_data, pg_create_subscription, pg_monitor to erp_replicator;',
    `create role erp_backup with login ${plain} bypassrls noreplication password ${literal(passwords.erp_backup)};`,
    'grant pg_read_all_data to erp_backup;',
    'grant pg_signal_backend to erp_migrator;',
  );
  return lines.join('\n');
}

function logTail(logFile, from = 0) {
  try {
    return readFileSync(logFile, 'utf8').slice(from).trim().split('\n').slice(-20).join('\n');
  } catch {
    return '';
  }
}

const sizeOf = (file) => {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
};

/**
 * Starts a private PostgreSQL 16 cluster. `options.passwords` sets the password of any role (by
 * `erp_*` name or short name); `options.binDir` the binaries (default `findBinDir()`).
 */
export async function startCluster(options = {}) {
  const binDir = options.binDir ?? findBinDir();
  sweep(binDir);
  const passwords = passwordsFor(options.passwords);

  mkdirSync(STANDBY_TMP, { recursive: true });
  let dir;
  for (;;) {
    dir = join(STANDBY_TMP, randomBytes(4).toString('hex'));
    try {
      mkdirSync(dir, { mode: 0o700 });
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  const data = join(dir, 'data');
  const logFile = join(dir, 'postgres.log');
  if (join(dir, '.s.PGSQL.65535').length > 100) {
    rmSync(dir, { recursive: true, force: true });
    throw new Error(
      `the socket path under ${dir} is too long; move the repository to a shorter path`,
    );
  }
  // The owner file comes first, so a sweep never takes a folder of a live process for a leftover.
  writeFileSync(
    join(dir, OWNER_FILE),
    `${JSON.stringify({ pid: process.pid, start: startTimeOf(process.pid) })}\n`,
  );
  mkdirSync(data, { mode: 0o700 });

  let port = 0;
  let state = 'down';
  const haltNow = () => {
    live.delete(dir);
    haltSync(binDir, dir, 'immediate');
    rmSync(dir, { recursive: true, force: true });
    state = 'removed';
  };
  rememberCluster(dir, haltNow);

  const fail = (message) => {
    haltNow();
    throw new Error(message);
  };

  if (asRoot) {
    const { uid, gid } = postgresIds();
    chownSync(dir, uid, gid);
    chownSync(data, uid, gid);
  }
  const init = await runAsync(binDir, 'initdb', [
    '-D',
    data,
    '-U',
    'postgres',
    '-E',
    'UTF8',
    '--locale=C',
    '--auth-local=trust',
    '--auth-host=scram-sha-256',
    '--no-sync',
    '--no-instructions',
  ]);
  if (!init.ok) fail(`initdb failed in ${dir}: ${init.output.trim()}`);
  appendFileSync(
    join(data, 'postgresql.conf'),
    [
      '',
      '# tools/standby/pg-local.mjs',
      "listen_addresses = '127.0.0.1'",
      `unix_socket_directories = '${dir.replaceAll("'", "''")}'`,
      'wal_level = logical',
      'max_replication_slots = 10',
      'max_wal_senders = 10',
      'shared_buffers = 32MB',
      // Throwaway data: a crash of the server (kill()) loses nothing written; only the machine's would.
      'fsync = off',
      '',
    ].join('\n'),
  );

  const pgCtlStart = (p) =>
    runAsync(binDir, 'pg_ctl', [
      '-D',
      data,
      '-l',
      logFile,
      '-w',
      '-t',
      '60',
      '-o',
      `-p ${p}`,
      'start',
    ]);

  for (let attempt = 1; ; attempt++) {
    port = await freePort();
    const before = sizeOf(logFile);
    const started = await pgCtlStart(port);
    if (started.ok) break;
    const log = logTail(logFile, before);
    const bindFailure = /could not bind|Address already in use/i.test(`${started.output}\n${log}`);
    if (!bindFailure || attempt >= START_TRIES) {
      fail(`PostgreSQL did not start in ${dir}: ${started.output.trim()}\n${log}`);
    }
  }
  state = 'up';

  const superClient = (db) =>
    postgres({
      host: dir,
      port,
      user: 'postgres',
      database: db,
      max: 1,
      onnotice: () => {},
      connection: { application_name: 'pg-local' },
    });

  /** Runs `text` as the cluster's superuser over the socket; the rows of the result. */
  const query = async (db, text) => {
    const sql = superClient(db);
    try {
      return await sql.unsafe(text).simple();
    } finally {
      await sql.end({ timeout: 5 });
    }
  };

  try {
    await query('postgres', rolesSql(passwords));
  } catch (error) {
    fail(`creating the roles failed in ${dir}: ${error.message}`);
  }

  const cluster = {
    get port() {
      return port;
    },
    dir,
    /** The URL of `role` (`migrator`, `client`, `admin`, `dispatch`, `replicator`, `backup`). */
    url(db, role) {
      const name = ROLE_NAMES[role];
      if (!name) throw new Error(`unknown role "${role}"`);
      return `postgres://${name}:${encodeURIComponent(passwords[name])}@127.0.0.1:${port}/${encodeURIComponent(db)}`;
    },
    /** A database owned by erp_migrator, with `CREATE` on it for erp_replicator. */
    async createDatabase(db) {
      await query('postgres', `create database ${quoteIdent(db)} owner erp_migrator`);
      await query('postgres', `grant create on database ${quoteIdent(db)} to erp_replicator`);
    },
    query,
    /** Stops the server and removes its folder; also after `kill()`; safe to call again. */
    async stop() {
      if (state === 'removed') return;
      haltNow();
    },
    /** `pg_ctl stop -m immediate`: the server is gone, its folder stays (the loss of a region). */
    async kill() {
      if (state !== 'up') throw new Error(`kill(): the cluster in ${dir} is ${state}`);
      const r = await runAsync(binDir, 'pg_ctl', ['-D', data, '-m', 'immediate', '-w', 'stop']);
      if (!r.ok) throw new Error(`pg_ctl stop failed in ${dir}: ${r.output.trim()}`);
      state = 'down';
    },
    /** Starts a killed or stopped server again on the same port. */
    async restart() {
      if (state === 'removed') throw new Error(`restart(): the cluster in ${dir} was removed`);
      if (state === 'up') {
        const r = await runAsync(binDir, 'pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
        if (!r.ok) throw new Error(`pg_ctl stop failed in ${dir}: ${r.output.trim()}`);
        state = 'down';
      }
      const before = sizeOf(logFile);
      const r = await pgCtlStart(port);
      if (!r.ok) {
        throw new Error(
          `PostgreSQL did not restart in ${dir}: ${r.output.trim()}\n${logTail(logFile, before)}`,
        );
      }
      state = 'up';
    },
  };
  return cluster;
}

// ---------- waiting ----------

/**
 * Polls `condition` (sync or async) until it returns a truthy value, which it returns. A throw
 * counts as "not yet". After `timeoutMs` it throws an Error naming `label` (and the last throw).
 */
export async function waitFor(
  condition,
  { timeoutMs = 30_000, intervalMs = 100, label = 'condition' } = {},
) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  for (;;) {
    try {
      const value = await condition();
      if (value) return value;
      lastError = undefined;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() >= deadline) {
      const why = lastError ? ` (last error: ${lastError.message})` : '';
      throw new Error(`timed out after ${timeoutMs} ms waiting for ${label}${why}`);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

// ---------- a migrated pair ----------

/** The platform and tenant URL variables of `migrator`, `client`, `admin` and `ops` on `db` of `cluster`. */
export function envOf(cluster, db = 'erp') {
  const env = {};
  for (const role of ['migrator', 'client', 'admin', 'ops']) {
    const prefix = role.toUpperCase();
    env[`${prefix}_PLATFORM_DATABASE_URL`] = cluster.url(db, role);
    env[`${prefix}_TENANT_DATABASE_URL`] = cluster.url(db, role);
  }
  return env;
}

/**
 * Two clusters, `a` (primary) and `b` (standby), each with database `erp` (platform and tenant
 * data in one database, the launch layout), both migrated with `migrate()` of @erp/db. On a
 * failure half-way it stops what it started. `options`: those of `startCluster`, and `log`
 * (the lines of `migrate`; default: none).
 */
export async function startPair(options = {}) {
  const { log = () => {}, ...clusterOptions } = options;
  const results = await Promise.allSettled([
    startCluster(clusterOptions),
    startCluster(clusterOptions),
  ]);
  const started = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  try {
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) throw failed.reason;
    const [a, b] = started;
    await Promise.all([a.createDatabase('erp'), b.createDatabase('erp')]);
    // Loaded here, not at the top: startCluster alone runs under plain node, without TypeScript.
    const { migrate } = await import('../../packages/db/src/migrate.ts');
    const primaryEnv = envOf(a);
    const standbyEnv = envOf(b);
    await Promise.all([migrate({ env: primaryEnv, log }), migrate({ env: standbyEnv, log })]);
    const standbyVars = {
      STANDBY_URLS: `main=${b.url('erp', 'migrator')}`,
      STANDBY_REPLICATOR_URLS: `main=${b.url('erp', 'replicator')}`,
      STANDBY_SOURCE_URLS: `main=${a.url('erp', 'replicator')}`,
    };
    return {
      a,
      b,
      primaryEnv,
      standbyEnv,
      standbyVars,
      async stop() {
        await Promise.all([a.stop(), b.stop()]);
      },
    };
  } catch (error) {
    await Promise.all(started.map((c) => c.stop()));
    throw error;
  }
}
