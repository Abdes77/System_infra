// The databases and processes of the assistant's KPIs that run by themselves (`kas7.mjs`; TAS1S10b
// uses the same). As `tools/kpi/jobs.mjs` does it: a database of its own, dropped, made and migrated,
// and child processes that get a signal themselves, not a wrapper of theirs. Never the development
// or the test database: every name begins with `erp_assistant_kpi`.
//
// The child is bundled once (`bundleChild`), so that a process that takes the place of a killed one is
// ready in about a second and not in ten. The bundle is the product's source as it stands; a test may
// change a line of it to see that the measurement finds the fault (`faults`).
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { build } from 'esbuild';
import { psql } from '../../db/lib.mjs';
import { repoRoot } from '../lib.mjs';

export const DATABASE = 'erp_assistant_kpi';

function own(name) {
  if (!/^erp_assistant_kpi[a-z0-9_]*$/.test(name)) throw new Error(`"${name}" is not ours`);
  return name;
}

/** The test environment (.env.test) with every database URL pointed at `name`. */
export function databaseEnv(name, base = process.env, root = repoRoot) {
  own(name);
  const test = parseEnv(readFileSync(join(root, '.env.test'), 'utf8'));
  const kept = Object.entries(base).filter(([key]) => !key.includes('DATABASE_URL'));
  const out = { ...Object.fromEntries(kept), ...test };
  for (const [key, value] of Object.entries(test)) {
    if (!key.includes('DATABASE_URL')) continue;
    const url = new URL(value);
    url.pathname = `/${name}`;
    out[key] = url.toString();
  }
  out.FAKE_INBOX_DIR = join('.tmp', 'kpi-assistant', name, 'inbox');
  out.FAKE_EGRESS_DIR = join('.tmp', 'kpi-assistant', name, 'egress');
  // The product's own limit of a transaction, not the test value.
  delete out.TENANT_TX_LIMIT_MS;
  // Set by vitest, which may run this: a child is no test of it.
  delete out.NODE_OPTIONS;
  delete out.VITEST;
  out.TSX_TSCONFIG_PATH = join(root, 'tools/dev/tsconfig.json');
  return out;
}

const runs = new Set();
/** Runs a command to its end; throws when it fails. */
function run(what, command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: repoRoot,
      env,
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    runs.add(child);
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      runs.delete(child);
      if (code === 0) resolve();
      else reject(new Error(`${what} failed (${code ?? signal})`));
    });
  });
}

export const dropDatabase = (name) => psql(`drop database if exists ${own(name)} with (force)`);

/** The database `name`, empty and migrated. */
export async function makeDatabase(name = DATABASE) {
  await run('tools/db/ensure.mjs', process.execPath, [join(repoRoot, 'tools/db/ensure.mjs')]);
  dropDatabase(name);
  psql(`create database ${own(name)} owner erp_migrator`);
  const migrate = ['--import', 'tsx', join(repoRoot, 'packages/db/src/migrate.ts')];
  await run(`the migration of ${name}`, process.execPath, migrate, databaseEnv(name));
}

/**
 * `name` as a copy of `from`, to which nobody may be connected; `alter database` rights go with it. The
 * files of a `large` one are copied as they are, not written to the log of the server page by page.
 */
export function copyDatabase(from, name, { large = false } = {}) {
  dropDatabase(name);
  const how = large ? ' strategy file_copy' : '';
  psql(`create database ${own(name)} template ${own(from)}${how} owner erp_migrator`);
  psql(`update pg_database set datacl = (select datacl from pg_database where datname = '${from}')
         where datname = '${name}'`);
}

/**
 * From the next connection on, `name` sends the plan of every statement as a notice, those inside its
 * functions too (`wire.ts` hears them). No value of a parameter is in one.
 */
export function explainDatabase(name) {
  const settings = {
    session_preload_libraries: 'auto_explain',
    'auto_explain.log_min_duration': '0',
    'auto_explain.log_analyze': 'on',
    'auto_explain.log_timing': 'off',
    // The schema of each table: two schemas have a table `tenants`.
    'auto_explain.log_verbose': 'on',
    'auto_explain.log_nested_statements': 'on',
    'auto_explain.log_format': 'json',
    'auto_explain.log_level': 'notice',
    'auto_explain.log_parameter_max_length': '0',
  };
  for (const [key, value] of Object.entries(settings)) {
    psql(`alter database ${own(name)} set ${key} = '${value}'`);
  }
}

/** Rows of one statement as the superuser, who sees every tenant. */
export const rowsOf = (name, sql) =>
  JSON.parse(psql(`select coalesce(json_agg(x), '[]') from (${sql}) x`, { db: own(name) }));

// ---------- processes ----------

/** The files whose text a bundle may take: our own, not those of a package. */
const OURS = /\.(?:ts|mjs)$/;
const isPackage = (path) => /[\\/]node_modules[\\/]/.test(path);

/**
 * Bundles a child into `outfile`. `faults`: `{ file, from, to }`, each replaced in that file of the
 * repository; one whose `from` does not stand there exactly once is an error, so that a test of a fault
 * never runs without it.
 */
export async function bundleChild(entry, outfile, faults = []) {
  const left = new Set(faults);
  await build({
    entryPoints: [join(repoRoot, entry)],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    // What fails is thrown.
    logLevel: 'silent',
    // Beside it: inside, a process reads 90 MB before it starts, which takes it 2 s more.
    sourcemap: 'linked',
    sourcesContent: false,
    tsconfig: join(repoRoot, 'tools/dev/tsconfig.json'),
    external: ['*.node'],
    banner: {
      js: "import { createRequire as requireOf } from 'node:module';const require = requireOf(import.meta.url);",
    },
    plugins: [
      {
        name: 'as-it-stands',
        setup(b) {
          b.onLoad({ filter: OURS }, ({ path }) => {
            if (isPackage(path)) return undefined;
            let contents = readFileSync(path, 'utf8');
            for (const fault of faults) {
              if (path !== join(repoRoot, fault.file)) continue;
              if (contents.split(fault.from).length !== 2) {
                throw new Error(`the fault in ${fault.file} is not found once`);
              }
              contents = contents.replace(fault.from, () => fault.to);
              left.delete(fault);
            }
            // Files beside a module are found where the module stands, not beside the bundle.
            const url = JSON.stringify(pathToFileURL(path).href);
            contents = contents.replaceAll('import.meta.url', () => url);
            return { contents, loader: path.endsWith('.ts') ? 'ts' : 'js' };
          });
        },
      },
    ],
  });
  if (left.size > 0) throw new Error('a fault names a file that is not in the bundle');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Whether the system has stopped the process (`T` in /proc); one that is gone is not. */
function isStopped(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2).startsWith('T');
  } catch {
    return false;
  }
}

/**
 * A child that answers one line of JSON with one line of JSON, one question at a time. `ask(op)`
 * resolves with its answer, or with `{ at, killed }` when it killed or stopped itself at a point: it
 * writes `AT <point> kill` or `AT <point> stop` right before. A stopped one goes on with `goOn()`, which
 * resolves as `ask` does. A child that dies in any other way rejects. What it says in between, `NOTE` and
 * a JSON, goes to `noted`.
 */
export class Child {
  static all = new Set();
  /** What waits for the next line. */
  #next = null;
  #at = null;
  noted = () => {};

  /** `first`: what it is asked before anything else, once it has started. */
  constructor(bundle, env, first) {
    this.proc = spawn(process.execPath, ['--enable-source-maps', bundle], {
      cwd: repoRoot,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    Child.all.add(this);
    this.errors = '';
    // `close`, not `exit`: every line it wrote has arrived.
    this.closed = new Promise((resolve) => {
      this.proc.once('close', (code, signal) => {
        Child.all.delete(this);
        this.gone = true;
        const next = this.#take();
        if (this.#at !== null && signal === 'SIGKILL')
          next?.resolve({ at: this.#at, killed: true });
        else next?.reject(new Error(`a child died (${code ?? signal}): ${this.errors}`));
        resolve();
      });
    });
    this.proc.stdin.on('error', () => {});
    this.proc.stderr.on('data', (chunk) => {
      this.errors = (this.errors + chunk).slice(-4000);
    });
    createInterface({ input: this.proc.stdout }).on('line', (line) => this.#line(line));
    this.ready = this.#wait().then(() => first && this.#write(first));
    this.ready.catch(() => {});
  }

  #wait() {
    return new Promise((resolve, reject) => {
      this.#next = { resolve, reject };
    });
  }

  #write(op) {
    const answer = this.#wait();
    this.proc.stdin.write(`${JSON.stringify(op)}\n`);
    return answer;
  }

  #take() {
    const next = this.#next;
    this.#next = null;
    return next;
  }

  #line(line) {
    if (line.startsWith('{')) this.#take()?.resolve(JSON.parse(line));
    if (line.startsWith('NOTE ')) this.noted(JSON.parse(line.slice('NOTE '.length)));
    if (!line.startsWith('AT ')) return;
    const [, at, how] = line.split(' ');
    this.#at = at;
    if (how === 'stop') void this.#stopped(at);
  }

  async #stopped(at) {
    while (!this.gone && !isStopped(this.proc.pid)) await sleep(2);
    if (!this.gone) this.#take()?.resolve({ at, killed: false });
  }

  async ask(op) {
    await this.ready;
    return this.#write(op);
  }

  goOn() {
    this.#at = null;
    const answer = this.#wait();
    this.proc.kill('SIGCONT');
    return answer;
  }

  /** Ends it by its own id, whatever it does. */
  async stop() {
    if (!this.gone) this.proc.kill('SIGKILL');
    await this.closed;
  }
}

/** Ends every process this one has started, when it ends early. */
export async function stopAll() {
  for (const child of runs) child.kill('SIGTERM');
  await Promise.all([...Child.all].map((child) => child.stop()));
}
