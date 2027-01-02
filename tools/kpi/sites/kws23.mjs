// KWS23: how long a page is still seen after staff stopped one website or switched off all of them,
// and how fast the list of staff answers with 10,000 websites (docs/design/part-45.md section 12).
//
//   node tools/kpi/sites.mjs --only KWS23 [--gate]                 the measurement, about three minutes
//     [--part stop|one|all|list] [--without-index <names>]         a trial, any of these
//
// What `measure` answers and when it throws is the contract in the head of ../sites.mjs.
//
//  1. Database `kws23_one` is made and migrated; `kws23_all` and `kws23_list` are copies of it.
//  2. Two cases at the same time, each with a database, two instances of the real site app
//     (apps/site) in processes of their own, and a process with the stand-in of the network, the
//     visitors and the staff app (./kws23-case.ts): in `one` staff stop 50 of 100 websites with a
//     call each, in `all` they switch every website off. A minute passes before, so that the
//     network's memory is of every age, and 95 s after, for the target is 90.
//  3. Meanwhile, in the minute before, the 10,000 websites are put into a database by SQL. Only when
//     both cases have ended the list is asked (./kws23-list.ts).
//  4. Every process is ended and every database dropped, also after an error and on a signal. When
//     this process is killed (`SIGKILL`) the others end by themselves, and the next run drops the
//     databases.
//
// The kept times of 10, 20 and 60 s run on the real clock: one that is sped up would prove nothing
// of the network. That is why this takes longer than a minute.
//
// A trial answers `reading: null`. `--without-index` (a comma between two) drops indexes of the
// tables of the list before it is asked.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { loadavg } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { literal, psqlAsync } from '../../db/lib.mjs';
import { siteEnv } from '../../dev/lib.mjs';
import { repoRoot } from '../lib.mjs';
import { childEnv } from './kws9.mjs';
import { judge, LIST_MAX_MS, STOP_MAX_S, sumList, sumStops } from './kws23-judge.mjs';
import {
  ADDRESSES,
  COMPANIES,
  COUNTS_SQL,
  LIST_SQL,
  listTurns,
  PLAN_SQL,
  WEBSITES,
} from './kws23-list-plan.mjs';
import { running } from './lib.mjs';

const BASE = 'kws23_one';
const LIST = 'kws23_list';
/** Where the list's websites are made; the list is asked in a copy, which no memory holds yet. */
const LIST_MADE = 'kws23_list_made';
export const DATABASES = [BASE, 'kws23_all', LIST_MADE, LIST];
const DOMAIN = 'sites.kws23.example.test';
/** How long an instance may take to start, and a process to say it is ready. */
const READY_MS = 60_000;

export const kpi = {
  id: 'KWS23',
  target: `from a stop to the last page at most ${STOP_MAX_S} s, one website and all, behind the stand-in of the network's cache; list of 10,000 websites p95 at most ${LIST_MAX_MS} ms`,
};

const PARTS = { stop: ['one', 'all'], one: ['one'], all: ['all'], list: ['list'] };

/** `parts`: what is measured; `small`: not all of it or not as it is, a trial. */
export function parseArgs(argv) {
  const said = (name) => {
    const at = argv.indexOf(name);
    return at === -1 ? undefined : (argv[at + 1] ?? '');
  };
  const part = said('--part');
  if (part !== undefined && !Object.hasOwn(PARTS, part)) {
    throw new Error(`--part takes one of ${Object.keys(PARTS).join(', ')}`);
  }
  const index = said('--without-index');
  const indexes = index === undefined ? [] : index.split(',');
  if (indexes.some((name) => !/^(site_states|site_domains|tenants)_[a-z_]+$/.test(name))) {
    throw new Error('--without-index takes names of indexes of the tables of the list');
  }
  const parts = part === undefined ? ['one', 'all', 'list'] : PARTS[part];
  if (indexes.length > 0 && !parts.includes('list')) {
    throw new Error('--without-index says something of the list only');
  }
  return { parts, indexes, small: part !== undefined || index !== undefined };
}

/** The environment of a process of ours on `database`: local test roles, nothing of the shell. */
function envFor(database, more, base = process.env, root = repoRoot) {
  const env = childEnv(base, root);
  for (const name of Object.keys(env)) {
    if (!name.includes('DATABASE_URL')) continue;
    const url = new URL(env[name]);
    url.pathname = `/${database}`;
    env[name] = url.toString();
  }
  return { ...env, ...more };
}

/**
 * Throws unless every address of a database in `env` leads to one of this run, and there is one: a
 * process without any takes `erp_dev` (`commandEnv` of @erp/db), which is not ours to ask.
 */
export function assertOwnDatabases(env) {
  const addresses = Object.entries(env).filter(
    ([name, value]) => name.includes('DATABASE_URL') && (value ?? '') !== '',
  );
  for (const [name, value] of addresses) {
    const database = new URL(value).pathname.slice(1);
    if (!DATABASES.includes(database)) throw new Error(`${name} leads to ${database}, not ours`);
  }
  // The names by which that function sees that there are addresses at all.
  if (!env.PLATFORM_DATABASE_URL && !env.MIGRATOR_PLATFORM_DATABASE_URL) {
    throw new Error('a process would get no database of ours and take the one of development');
  }
}

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return port;
}

/**
 * The processes and the steps of one run. Nothing begins once it has `ended`, and `broken` rejects as
 * soon as a process ends that should not.
 */
function newRun(defer, root) {
  let ended = false;
  let breaks;
  const broken = new Promise((_, reject) => {
    breaks = reject;
  });
  broken.catch(() => {});
  const assertGoing = () => {
    if (ended) throw new Error('stopped');
  };
  /** A step that may be under way when everything ends: the end waits for it. */
  const step = (work) => {
    assertGoing();
    const done = work();
    defer(() => done.catch(() => {}));
    return Promise.race([done, broken]);
  };
  /** Starts a file of the repository in a group of its own. */
  const start = (file, args, env) => {
    assertGoing();
    assertOwnDatabases(env);
    const child = spawn(process.execPath, ['--import', 'tsx', file, ...args], {
      cwd: root,
      env,
      detached: true,
      stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
    });
    const closed = once(child, 'close').catch(() => {});
    // What a child says is for whoever watches; the site app's own line for each start is not.
    child.stdout.setEncoding('utf8').on('data', (text) => {
      if (text.startsWith('kws23')) process.stdout.write(text);
    });
    child.once('error', breaks);
    child.expected = false;
    child.once('exit', (code, signal) => {
      if (!ended && !child.expected) breaks(new Error(`${file} ended with ${code ?? signal}`));
    });
    defer(async () => {
      ended = true;
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        // Nobody of it is left.
      }
      await closed;
    });
    return child;
  };
  /** The next message of a process that holds `name`. */
  const told = async (child, name) => {
    for (;;) {
      const [message] = await Promise.race([once(child, 'message'), broken]);
      if (Object.hasOwn(message, name)) return message[name];
    }
  };
  return {
    step,
    start,
    told,
    broken,
    stop: () => {
      ended = true;
    },
  };
}

const create = (name, from, strategy = 'wal_log') => [
  `create database ${name} template ${from} strategy ${strategy} owner erp_migrator`,
  // A copy does not take the privileges of the database over by itself.
  `update pg_database set datacl = (select datacl from pg_database where datname = ${literal(from)})
    where datname = ${literal(name)}`,
];

/** Waits until the site app on `port` says that nothing is missing. */
async function siteReady(port, run) {
  const end = Date.now() + READY_MS;
  let said = 'nothing';
  while (Date.now() < end) {
    try {
      const url = `http://127.0.0.1:${port}/api/health`;
      const answer = await fetch(url, { signal: AbortSignal.timeout(5_000) });
      said = await answer.text();
      if (answer.ok) return;
    } catch {
      // Not listening yet.
    }
    await Promise.race([sleep(200), run.broken]);
  }
  throw new Error(`the site app did not get ready: ${said}`);
}

/** One of the two cases: its instances and its process, and the sums of what was seen. */
async function runCase(part, database, { run, defer, root }) {
  const folder = join(root, '.tmp', `kws23-${part}`);
  rmSync(folder, { recursive: true, force: true });
  defer(() => rmSync(folder, { recursive: true, force: true }));
  const shared = { SITES_DOMAIN: DOMAIN, FILES_DIR: folder };
  const ports = [await freePort(), await freePort()];
  // As a local stack starts it: the addresses of the client role alone, and no secret of another app.
  const env = envFor(database, shared);
  const instances = ports.map((port) =>
    run.start('tools/kpi/sites/kws23-site.ts', [], { ...env, ...siteEnv(env), PORT: `${port}` }),
  );
  const child = run.start(
    'tools/kpi/sites/kws23-case.ts',
    [JSON.stringify({ part, domain: DOMAIN })],
    env,
  );
  await Promise.all([run.told(child, 'ready'), ...ports.map((port) => siteReady(port, run))]);
  child.send({ ports });
  const seen = await run.told(child, 'result');
  for (const one of [child, ...instances]) one.expected = true;
  return sumStops(seen);
}

/** The database of the list, with what will be asked of it. */
async function makeList({ run, indexes }) {
  const sql = (text, db) => run.step(() => psqlAsync(text, db ? { db } : {}));
  await sql(LIST_SQL, LIST_MADE);
  const counts = JSON.parse(await sql(COUNTS_SQL, LIST_MADE));
  const wanted = { websites: WEBSITES, companies: COMPANIES, addresses: ADDRESSES };
  for (const [what, count] of Object.entries(wanted)) {
    if (counts[what] !== count) throw new Error(`${counts[what]} ${what}, not ${count}`);
  }
  const turns = listTurns((await sql(PLAN_SQL, LIST_MADE)).split('\n'));
  for (const name of indexes) await sql(`drop index platform.${name}`, LIST_MADE);
  // Copied as files, past the memory of PostgreSQL: the first calls find nothing there.
  await sql(create(LIST, LIST_MADE, 'file_copy'));
  return turns;
}

async function runList(turns, { run }) {
  const child = run.start('tools/kpi/sites/kws23-list.ts', [], envFor(LIST, {}));
  await run.told(child, 'ready');
  child.send({ turns });
  const calls = await run.told(child, 'result');
  child.expected = true;
  return sumList(calls);
}

/** One run at a time: its databases have fixed names. */
export async function measure({ argv, root = repoRoot }) {
  const { parts, indexes, small } = parseArgs(argv);
  const loadBefore = loadavg()[0].toFixed(2);
  const started = Date.now();
  const say = (line) =>
    console.log(`kws23: ${line} (${((Date.now() - started) / 1000).toFixed(1)} s)`);

  const result = await running(async (defer) => {
    const run = newRun(defer, root);
    // Before the listeners of `running` would begin to end things, nothing new may start.
    const onSignal = () => run.stop();
    const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
    for (const signal of SIGNALS) process.prependListener(signal, onSignal);
    defer(() => {
      for (const signal of SIGNALS) process.off(signal, onSignal);
    });
    const drop = () =>
      psqlAsync(DATABASES.map((name) => `drop database if exists ${name} with (force)`));
    defer(drop);
    try {
      await run.step(drop);
      await run.step(() => psqlAsync(`create database ${BASE} owner erp_migrator`));
      for (const file of ['packages/db/src/migrate.ts', 'tools/seed/platform.mjs']) {
        const child = run.start(file, [], envFor(BASE, {}));
        child.expected = true;
        const [code] = await Promise.race([once(child, 'exit'), run.broken]);
        if (code !== 0) throw new Error(`${file} ended with ${code}`);
      }
      if (parts.includes('all')) await run.step(() => psqlAsync(create('kws23_all', BASE)));
      if (parts.includes('list')) await run.step(() => psqlAsync(create(LIST_MADE, BASE)));
      say('the databases are there');

      const measured = {};
      let turns;
      const cases = parts
        .filter((part) => part !== 'list')
        .map(async (part) => {
          measured[part] = await runCase(part, `kws23_${part}`, { run, defer, root });
        });
      const made = parts.includes('list')
        ? makeList({ run, indexes }).then((ready) => {
            turns = ready;
            say('the 10,000 websites are made');
          })
        : null;
      await Promise.all([...cases, made]);
      if (parts.includes('list')) measured.list = await runList(turns, { run });
      return judge(measured, {
        seconds: Math.round((Date.now() - started) / 1000),
        loadBefore,
      });
    } finally {
      run.stop();
    }
  });
  say('everything is ended');
  return small ? { ...result, reading: null } : result;
}
