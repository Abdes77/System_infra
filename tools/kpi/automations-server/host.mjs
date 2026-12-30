// The database of the measurement and its child processes. Both are gone when `cleanUp` returns.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { asPostgres, psql } from '../../db/lib.mjs';
import { localUrlsProblem } from '../../seed/index.mjs';
import { repoRoot } from '../lib.mjs';

export const DATABASE = 'erp_automations_kpi';

/** The connection variables of the measurement's database: the local roles on this machine. */
export function ownUrls() {
  const url = (role) => `postgres://erp_${role}:erp_${role}_local@localhost:5432/${DATABASE}`;
  const out = { DISPATCH_TENANT_DATABASE_URL: url('dispatch') };
  for (const role of ['client', 'admin', 'migrator']) {
    for (const part of ['PLATFORM', 'TENANT']) {
      out[`${role.toUpperCase()}_${part}_DATABASE_URL`] = url(role);
    }
  }
  return out;
}

/**
 * Why this shell may not measure, or null. The script only ever uses its own local database; a shell
 * that holds a hosted address, for the apps or for `psql`, is refused all the same, before anything
 * is dropped or made.
 */
export function hostedProblem(env) {
  const wrong = localUrlsProblem({ ...ownUrls(), ...env });
  if (wrong) return wrong;
  if (env.PGSERVICE) return 'PGSERVICE is set';
  for (const name of ['PGHOST', 'PGHOSTADDR']) {
    const host = env[name];
    if (host && !/^(localhost|127\.0\.0\.1|::1|\/.*)$/.test(host)) {
      return `${name} does not point at this machine`;
    }
  }
  return null;
}

/** The environment of every child: no database address of the shell, only the own ones. */
function childEnv() {
  const kept = Object.entries(process.env).filter(([name]) => !name.includes('DATABASE_URL'));
  const env = { ...Object.fromEntries(kept), ...ownUrls(), APP_ENV: 'test' };
  // The product's limit, not one of a test shell.
  delete env.TENANT_TX_LIMIT_MS;
  return env;
}

const processes = new Set();
/** What the children logged about automations (`automations.<event>`), by event. */
export const faults = new Map();
const said = new Set();

function start(command, args, stdio, options = {}) {
  const proc = spawn(command, args, { cwd: repoRoot, env: childEnv(), stdio, ...options });
  const exited = new Promise((resolve) => {
    proc.once('error', () => resolve({ code: 1, signal: null }));
    proc.once('exit', (code, signal) => resolve({ code, signal }));
  });
  const one = { proc, exited };
  processes.add(one);
  void exited.then(() => processes.delete(one));
  return one;
}

async function run(what, command, args) {
  const { proc, exited } = start(command, args, ['ignore', 'pipe', 'pipe']);
  let output = '';
  for (const stream of [proc.stdout, proc.stderr]) stream.on('data', (chunk) => (output += chunk));
  const { code } = await exited;
  if (code !== 0) throw new Error(`${what} failed: ${output.slice(-1500)}`);
}

/** Makes the database anew and migrates it. */
export async function buildDatabase() {
  await run('tools/db/ensure.mjs', process.execPath, [join(repoRoot, 'tools/db/ensure.mjs')]);
  psql(`drop database if exists ${DATABASE} with (force)`);
  psql(`create database ${DATABASE} owner erp_migrator`);
  await run(`migrating ${DATABASE}`, 'pnpm', ['exec', 'tsx', 'packages/db/src/migrate.ts']);
}

/**
 * What a database that has run for a while has behind it, and one just filled has not: statistics,
 * hint bits, and its pages on the disk. Else the first part measured would pay for the set-up.
 */
export function settleDatabase() {
  psql('vacuum analyze', { db: DATABASE });
  psql('checkpoint', { db: DATABASE });
}

/** The rows of a query as the superuser, whom no row policy stops; it does not hold up this process. */
export async function rows(text) {
  const query = `select coalesce(json_agg(q), '[]') from (${text}) q`;
  const [command, args] = asPostgres('psql', ['-X', '-q', '-At', '-d', DATABASE, '-c', query]);
  const { proc, exited } = start(command, args, ['ignore', 'pipe', 'inherit'], { cwd: '/' });
  let output = '';
  proc.stdout.on('data', (chunk) => (output += chunk));
  const closed = new Promise((resolve) => proc.stdout.once('close', resolve));
  const { code } = await exited;
  await closed;
  if (code !== 0) throw new Error('a query of the measurement failed');
  return JSON.parse(output);
}

/**
 * A child process: `node --import tsx automations-server/<file>`, so that a SIGKILL reaches the
 * process itself. `ask` answers what `serve` of child.ts replies and rejects when the process ends
 * before; `lines` are what it wrote to its output.
 */
export async function startChild(file, onLine = () => {}) {
  const path = join(repoRoot, 'tools', 'kpi', 'automations-server', file);
  const { proc, exited } = start(
    process.execPath,
    ['--import', 'tsx', path],
    ['ignore', 'pipe', 'pipe', 'ipc'],
  );
  const lines = [];
  const take = (stream, line) => {
    let rest = '';
    stream.on('data', (chunk) => {
      const parts = (rest + chunk).split('\n');
      rest = parts.pop() ?? '';
      for (const one of parts) line(one);
    });
  };
  take(proc.stdout, (line) => {
    lines.push(line);
    onLine(line);
  });
  take(proc.stderr, (line) => {
    const event = /^automations\.([a-z_]+) /.exec(line)?.[1];
    if (event) faults.set(event, (faults.get(event) ?? 0) + 1);
    // Sixty processes of one file say the same: once is enough.
    else if (line && !said.has(line)) {
      said.add(line);
      console.error(`  [${file} ${proc.pid}] ${line.slice(0, 400)}`);
    }
  });
  const read = Promise.all(
    [proc.stdout, proc.stderr].map((stream) => new Promise((r) => stream.once('close', r))),
  );
  /** Ended, and everything it wrote has been read. */
  const gone = Promise.all([exited, read]).then(([end]) => end);

  const waiting = new Map();
  let ready;
  let failed;
  const isReady = new Promise((resolve, reject) => {
    ready = resolve;
    failed = reject;
  });
  isReady.catch(() => {});
  proc.on('message', (message) => {
    if (message.ready) return ready();
    const asked = waiting.get(message.id);
    waiting.delete(message.id);
    if (message.error) asked?.reject(new Error(`${file}: ${message.error}`));
    else asked?.resolve(message.reply);
  });
  void exited.then(({ code, signal }) => {
    const error = new Error(`${file} ended (${code ?? signal})`);
    failed(error);
    for (const { reject } of waiting.values()) reject(error);
    waiting.clear();
  });
  await isReady;
  let last = 0;
  return {
    pid: proc.pid,
    lines,
    gone,
    ask: (request) =>
      new Promise((resolve, reject) => {
        last += 1;
        waiting.set(last, { resolve, reject });
        proc.send({ id: last, request }, (error) => error && reject(error));
      }),
    kill: () => proc.kill('SIGKILL'),
    /** Ends it from this side; a child ends by itself when its channel closes. */
    async stop() {
      if (proc.connected) proc.disconnect();
      const timer = setTimeout(() => proc.kill('SIGKILL'), 5_000);
      await gone;
      clearTimeout(timer);
    },
  };
}

/** Ends every process and drops the database. Without a wait, so that a signal handler can use it. */
export function cleanUp() {
  for (const { proc } of processes) proc.kill('SIGKILL');
  try {
    psql(`drop database if exists ${DATABASE} with (force)`);
  } catch (error) {
    console.error(`automations-server: ${DATABASE} was not dropped: ${error.message}`);
  }
}
