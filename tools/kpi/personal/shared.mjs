// What the measures of this folder share (no measure itself): the database `erp_jobs_kpi`, made
// anew for each and dropped after it, and child processes that are asked by name (child-io.ts).
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { psql } from '../../db/lib.mjs';
import { DATABASE, jobsDbEnv } from '../jobs.mjs';
import { repoRoot } from '../lib.mjs';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** One digit after the point, for a text. */
export const tenth = (n) => Math.round(n * 10) / 10;

/**
 * The environment of the tests (.env.test) on the measure's own database, with the product's limits.
 * `NODE_ENV=test`, as the tests have it: the members of a measure sign in without a client address,
 * and outside a software test all such sign-ins share one count (packages/server/src/auth/rate-limit.ts).
 */
function kpiEnv() {
  const kept = Object.entries(process.env).filter(([name]) => !name.includes('DATABASE_URL'));
  const env = {
    ...Object.fromEntries(kept),
    ...parseEnv(readFileSync(join(repoRoot, '.env.test'), 'utf8')),
    ...jobsDbEnv(),
    NODE_ENV: 'test',
    FAKE_INBOX_DIR: join('.tmp', 'kpi-personal', 'inbox'),
    FAKE_EGRESS_DIR: join('.tmp', 'kpi-personal', 'egress'),
    TSX_TSCONFIG_PATH: join(repoRoot, 'tools/dev/tsconfig.json'),
  };
  delete env.TENANT_TX_LIMIT_MS;
  delete env.LIMITS_ENFORCE;
  return env;
}

/**
 * Runs `work` on a new database and answers what it answers. Whatever happens, no process started
 * through `k` is left and the database is gone afterwards. `k`:
 *
 * - `say(line)`: one line a stage, with the seconds since the start.
 * - `sql(text)`: psql as the local superuser on the database.
 * - `child(file)`: a process of a file of this folder. `ask(name, input)` answers what its command
 *   of that name does and throws when it fails, takes over five minutes or the process ends;
 *   `notes` is what it told of itself, `[{ kind, ... }]`; `ended` its exit, `{ code, signal }`.
 * - `run(command, args)`: a command of the repository; answers its exit code.
 */
export async function onDatabase(id, work) {
  const started = Date.now();
  const env = kpiEnv();
  const running = new Set();
  const say = (line) =>
    console.log(`${id}: ${line} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  const sql = (text) => psql(text, { db: DATABASE });

  // Each in a group of its own, which is ended whole: `pnpm` starts further processes.
  const start = (command, args, stdio) => {
    const proc = spawn(command, args, { cwd: repoRoot, env, stdio, detached: true });
    const ended = new Promise((resolve) => {
      proc.once('error', (error) => resolve({ code: 1, signal: null, error }));
      proc.once('exit', (code, signal) => resolve({ code, signal }));
    });
    const entry = { proc, ended };
    running.add(entry);
    void ended.then(() => running.delete(entry));
    return entry;
  };
  const run = async (command, args) =>
    (await start(command, args, ['ignore', 'ignore', 'inherit']).ended).code ?? 1;

  const child = (file) => {
    const path = join('tools', 'kpi', 'personal', file);
    const { proc, ended } = start(process.execPath, ['--import', 'tsx', path], 'pipe');
    // A question to a process that is gone is answered by its end, not by the broken pipe.
    proc.stdin.on('error', () => {});
    const notes = [];
    const waiting = new Map();
    let asked = 0;
    let gone = null;
    let rest = '';
    proc.stdout.setEncoding('utf8').on('data', (chunk) => {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop() ?? '';
      for (const line of lines) {
        const [, mark, json] = /^(KUP_ANSWER|KUP_NOTE) (.*)$/.exec(line) ?? [];
        if (mark === 'KUP_NOTE') notes.push(JSON.parse(json));
        if (mark !== 'KUP_ANSWER') continue;
        const { n, value, error } = JSON.parse(json);
        const settle = waiting.get(n);
        waiting.delete(n);
        if (error === undefined) settle?.resolve(value);
        else settle?.reject(new Error(`${file}: ${error}`));
      }
    });
    proc.stderr.setEncoding('utf8').on('data', (chunk) => {
      process.stderr.write(chunk.replace(/^(?=.)/gm, `  [${file} ${proc.pid}] `));
    });
    void ended.then((end) => {
      gone = new Error(`${file} ended (${end.signal ?? end.code}) before it answered`);
      for (const { reject } of waiting.values()) reject(gone);
      waiting.clear();
    });
    const ask = (name, input = {}, withinMs = 300_000) =>
      new Promise((resolve, reject) => {
        if (gone) return reject(gone);
        const n = ++asked;
        const timer = setTimeout(() => {
          waiting.delete(n);
          reject(new Error(`${file}: ${name} took over ${withinMs / 1000} s`));
        }, withinMs);
        const settle = (then) => (value) => {
          clearTimeout(timer);
          then(value);
        };
        waiting.set(n, { resolve: settle(resolve), reject: settle(reject) });
        proc.stdin.write(`${JSON.stringify({ n, name, input })}\n`);
      });
    /** Lets the process end by itself: its input is closed. */
    const end = async () => {
      proc.stdin.end();
      return ended;
    };
    return { pid: proc.pid, ask, notes, ended, end };
  };

  const killAll = () => {
    for (const { proc } of running) {
      try {
        if (proc.pid !== undefined) process.kill(-proc.pid, 'SIGKILL');
      } catch (error) {
        if (error.code !== 'ESRCH') throw error;
      }
    }
  };
  const stopAll = async () => {
    const all = [...running];
    killAll();
    await Promise.all(all.map(({ ended }) => ended));
  };
  const drop = () => psql(`drop database if exists ${DATABASE} with (force)`);
  const interrupted = () => {
    killAll();
    process.exit(1);
  };
  const signals = ['SIGINT', 'SIGTERM'];
  for (const signal of signals) process.once(signal, interrupted);
  try {
    say(`building ${DATABASE}`);
    if ((await run(process.execPath, ['tools/db/ensure.mjs'])) !== 0) {
      throw new Error('tools/db/ensure.mjs failed');
    }
    drop();
    psql(`create database ${DATABASE} owner erp_migrator`);
    if ((await run('pnpm', ['db:migrate', '--target', 'jobs'])) !== 0) {
      throw new Error('`pnpm db:migrate --target jobs` failed');
    }
    return await work({ say, sql, child, run });
  } finally {
    await stopAll();
    drop();
    for (const signal of signals) process.off(signal, interrupted);
  }
}

/** Asks `probe` every quarter of a second until it answers something true; throws after `ms`. */
export async function until(what, probe, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > end) throw new Error(`${what}: not within ${ms / 1000} s`);
    await sleep(250);
  }
}
