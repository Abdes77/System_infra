// What the measures of the websites' server share (KWS4 in ./kws4.mjs, KWS6 in ./kws6.mjs): a
// database of their own, the environment that leads to it, and children that end with the measure.
// Nothing here touches the databases of the tests or of development.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { parseEnv } from 'node:util';
import { answers, dropDatabase, psqlAsync } from '../../db/lib.mjs';

/** The value after `name`; `otherwise` when `argv` does not have it. A whole number of the range. */
export function numberOf(argv, name, otherwise, from, to) {
  const at = argv.indexOf(name);
  if (at === -1) return otherwise;
  const text = argv[at + 1] ?? '';
  const value = Number(text);
  if (!/^\d+$/.test(text) || value < from || value > to) {
    throw new Error(`${name} takes a whole number from ${from} to ${to}`);
  }
  return value;
}

/**
 * The environment of the tests (.env.test) with every database address pointed at `database`; with
 * `at` (`{ host, port }`) through that address instead of the server's own. An address of a
 * database that .env.test does not name is left out, so that no child reaches another one.
 */
export function envOf(root, database, more = {}, at = null, base = process.env) {
  const test = parseEnv(readFileSync(join(root, '.env.test'), 'utf8'));
  const out = { ...base, ...test, TSX_TSCONFIG_PATH: join(root, 'tools/dev/tsconfig.json') };
  for (const name of Object.keys(out)) {
    if (!name.includes('DATABASE_URL')) continue;
    if (!Object.hasOwn(test, name)) {
      delete out[name];
      continue;
    }
    const url = new URL(test[name]);
    url.pathname = `/${database}`;
    if (at !== null) url.host = `${at.host}:${at.port}`;
    out[name] = url.toString();
  }
  // The product's own limits of a transaction, not the wide ones of the tests.
  delete out.TENANT_TX_LIMIT_MS;
  delete out.NODE_ENV;
  return { ...out, ...more };
}

/**
 * Starts `node --import tsx <args>` in a process group of its own; `defer` ends the whole group.
 * `line` is told of each line it prints, beside `output`, the last 200 of them. `ended` gives the
 * exit code or the signal and never rejects.
 */
export function startNode(defer, { root, env, args, line = () => {} }) {
  // Without one of these @erp/db takes the database of development (`commandEnv`), whatever else is set.
  if (!env.PLATFORM_DATABASE_URL && !env.MIGRATOR_PLATFORM_DATABASE_URL) {
    throw new Error(`${args[0]}: no database of its own in the environment`);
  }
  const child = spawn(process.execPath, ['--import', 'tsx', ...args], {
    cwd: root,
    env,
    detached: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const output = [];
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: stream }).on('line', (text) => {
      output.push(text);
      if (output.length > 200) output.shift();
      line(text);
    });
  }
  // A child that is gone says so by `ended`, not by an error of the pipe to it.
  child.stdin.on('error', () => {});
  let over = false;
  const ended = new Promise((done) => {
    const end = (how) => {
      over = true;
      done(how);
    };
    child.once('error', (error) => end(error.message));
    child.once('close', (code, signal) => end(code ?? signal));
  });
  defer(async () => {
    if (over || child.pid === undefined) return;
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      // Nobody of it is left.
    }
    await ended;
  });
  return { child, output, ended };
}

/** Runs one program to its end; throws with its last words when it fails. */
export async function runNode(defer, options) {
  const { output, ended } = startNode(defer, options);
  const how = await ended;
  if (how !== 0) {
    throw new Error(`${options.args[0]} ended with ${how}\n${output.slice(-30).join('\n')}`);
  }
}

/** Makes the database `name` with the platform's own rows; `defer` drops it. Anew each time. */
export async function ownDatabase(defer, root, name) {
  if (!answers()) throw new Error('PostgreSQL is not running: pg_ctlcluster 16 main start');
  await dropDatabase(name);
  defer(() => dropDatabase(name));
  await psqlAsync(`create database ${name} owner erp_migrator`);
  const env = envOf(root, name);
  await runNode(defer, { root, env, args: ['packages/db/src/migrate.ts'] });
  await runNode(defer, { root, env, args: ['tools/seed/platform.mjs'] });
}

/** Closes a server with all it holds open, once it listens. */
export async function closeServer(server) {
  if (!server.listening) return;
  const closed = once(server, 'close');
  server.close();
  server.closeAllConnections?.();
  await closed;
}
