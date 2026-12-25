// KWS9: how many robots get something stored through the door of the websites, how many people are
// bothered, whether anything is done twice, and what a flood does to the sign-in
// (docs/design/part-45.md section 13; autobuild/SPEC.md "KPIs of this track").
//
//   node tools/kpi/sites.mjs --only KWS9 [--gate]                      the measurement, 75 minutes
//     [--parts <letters>] [--load-minutes <n>] [--sendings <n>]        a trial, any of these
//     [--address-trust <n>] [--rule form] [--quiet]
//
// What `measure` answers and when it throws is the contract in the head of ../sites.mjs.
//
//  1. Database `erp_kws9_kpi` is dropped, created and migrated.
//  2. A child (./kws9-child.ts) runs the real `openDoor` with its real counters in that database.
//     One simulated hour at one site, mixed (./kws9-hour.ts): 200 people, a tenth without script;
//     (a) 10,000 sendings straight to the address; (b) 10,000 by programs without a browser from
//     50 addresses; an office of ten behind the address of one of those programs. At a second site
//     of the tenant (./kws9-robots.ts): (c) 1,000 sendings by real Chromium from 25 addresses, at
//     the same time, then 500 by a program that solves from 10. One seed fixes who sends what and
//     when (./kws9-plan.mjs).
//  3. (d) A child (./kws9-double.ts) sends a ticket twice, five ways, to every endpoint there is.
//  4. (e) A child (./kws9-load.ts) keeps signing people in, 24 a second, for 69 minutes: for 50 of
//     them 200 sendings a second reach the door's table in turns of 1.5 seconds, a turn with and a
//     turn without, and for 10 in the middle without a pause. In the turns without, the door's
//     process works all the same but asks no table; in 7.5 more minutes nothing is sent at all.
//  5. What counts is what the database holds afterwards; of (e) also the time of the sign-ins.
//  6. The database is dropped, with everything in it.
//
// Targets: people refused 0, suspect at most 1 %, the same words of a person stored twice 0; (a)
// 0 stored; (b) at most 1 % stored and not suspect; (c) and the solving program no more than the
// lanes of their addresses let through, 20 each, the only thing that holds them; (d) nothing done
// or noted twice, nobody locked out; (e) at least 200 a second for ten minutes, and the 95th
// percentile of both requests of a sign-in at most 1.05 times that without load, no row of the door
// in `auth.verification`, under 1,000 expired rows two minutes after they expired. Both ratios come
// from the turns with their 95 % interval (./kws9-ratio.mjs); one that reaches more than 0.03 to
// either side is *not measured*, no pass whatever the ratio is, and is recorded as that. A run without
// Chromium is a miss, and so is one that cannot send 200 a second. The office behind a robot's
// address is reported.
//
// A trial answers `reading: null`, so the runner says its verdict and writes nothing. `--parts`:
// the letters of the parts, and `p` for the people alone, who come with (a), (b) and (c) anyway.
// `--load-minutes`: a shorter (e), of which the ratios and the number of sign-ins are only said.
// `--quiet`: (e) without any load; both states are the same, so both ratios are to be 1, give or
// take 0.03.
// `--sendings`: for (a) and (b), the rest of them shrinks with it. `--rule form`: the hour with the
// limits of TWS8's form (Q45.811) in place of the measurement's.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { psql } from '../../db/lib.mjs';
import { repoRoot } from '../lib.mjs';
import { judge } from './kws9-judge.mjs';
import { LOAD_MINUTES } from './kws9-load-plan.mjs';
import { planOf, RULES } from './kws9-plan.mjs';

export const DATABASE = 'erp_kws9_kpi';
const SENDINGS = 10_000;
/** Of each way in (d), for each endpoint. */
const DOUBLES = 500;
/** All commands of a run together; it takes some 75 minutes. */
const RUN_MAX_MS = 80 * 60_000;

export const kpi = {
  id: 'KWS9',
  target:
    "(a) 0 of 10,000 stored; (b) at most 1 % of 10,000 stored as not suspect; people refused 0, suspect at most 1 % of 200, the same words stored twice 0; (c) and a program that solves: at most 20 stored from each address; people behind a robot's address reported; (d) the same ticket twice at every endpoint: 0 done or noted twice, 0 that never get through; (e) 200 valid sendings a second for ten minutes from 100,000 addresses to 100 sites: 95th percentile of a code asked for and of a code entered at most 1.05 times that without load, each with a 95 % interval of at most 0.03 to either side, 0 rows in auth.verification, under 1,000 expired rows left after two minutes",
};

const TRIAL = ['--parts', '--load-minutes', '--sendings', '--address-trust', '--rule', '--quiet'];

/** `small`: a run with other numbers than the measurement's, a trial. */
export function parseArgs(argv) {
  const said = (name, otherwise) => {
    const i = argv.indexOf(name);
    return i < 0 ? otherwise : (argv[i + 1] ?? '');
  };
  const number = (name, otherwise, from, to) => {
    const text = said(name, String(otherwise));
    const value = Number(text);
    if (text === '' || !Number.isInteger(value) || value < from || value > to) {
      throw new Error(`${name} takes a whole number from ${from} to ${to}`);
    }
    return value;
  };
  const parts = said('--parts', 'abcde');
  if (!/^[a-ep]+$/.test(parts)) throw new Error('--parts takes letters of "abcde", or "p"');
  const name = said('--rule', 'kws9');
  if (!Object.hasOwn(RULES, name)) {
    throw new Error(`--rule takes one of ${Object.keys(RULES).join(', ')}`);
  }
  const rule = RULES[name];
  const most = rule.perAddress.max;
  const addressTrust = number('--address-trust', rule.addressTrust ?? most, 0, most);
  return {
    parts,
    loadMinutes: number('--load-minutes', LOAD_MINUTES, 1, LOAD_MINUTES),
    sendings: number('--sendings', SENDINGS, 100, SENDINGS),
    quiet: argv.includes('--quiet'),
    // A rule without `addressTrust` stays without: it is not the same as one with its number.
    limits:
      rule.addressTrust === undefined && !argv.includes('--address-trust')
        ? rule
        : { ...rule, addressTrust },
    small: TRIAL.some((one) => argv.includes(one)),
  };
}

/** The test environment (.env.test) with every database URL pointed at `DATABASE`. */
export function childEnv(base = process.env, root = repoRoot) {
  const test = parseEnv(readFileSync(join(root, '.env.test'), 'utf8'));
  const out = { ...base, ...test, TSX_TSCONFIG_PATH: join(root, 'tools/dev/tsconfig.json') };
  for (const name of Object.keys(out)) {
    if (!name.includes('DATABASE_URL')) continue;
    if (!Object.hasOwn(test, name)) {
      delete out[name];
      continue;
    }
    const url = new URL(test[name]);
    url.pathname = `/${DATABASE}`;
    out[name] = url.toString();
  }
  // The product's transaction limit, and the address from `x-forwarded-for` as on the host.
  for (const name of ['TENANT_TX_LIMIT_MS', 'TRUSTED_PROXY_HOPS', 'CLIENT_IP_HEADER']) {
    delete out[name];
  }
  return out;
}

const drop = () => psql(`drop database if exists ${DATABASE} with (force)`);

/**
 * One run at a time: it has one database and one child at a time. Throws on a wrong argument, when
 * the measurement broke; the database is dropped either way. A run that is not sure enough is no
 * pass (./kws9-judge.mjs).
 */
export async function measure({ argv, root = repoRoot }) {
  const { parts, loadMinutes: minutes, sendings, quiet, limits, small } = parseArgs(argv);
  const loadBefore = loadavg()[0].toFixed(2);
  const started = Date.now();
  const end = started + RUN_MAX_MS;
  let child;
  let stopped = false;
  const signal = (how) => {
    try {
      // Its whole group, also when only the child itself has ended; Chromium ends by itself when
      // its pipe to the child closes.
      if (child?.pid) process.kill(-child.pid, how);
    } catch {
      // Nobody of it is left.
    }
  };
  /** Runs one command in a process group of its own and answers its output. */
  const run = (command, args, mark) =>
    new Promise((done, fail) => {
      if (stopped) return fail(new Error('stopped'));
      child = spawn(command, args, {
        cwd: root,
        env: childEnv(process.env, root),
        detached: true,
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      const late = setTimeout(() => signal('SIGTERM'), end - Date.now());
      const never = setTimeout(() => signal('SIGKILL'), end + 10_000 - Date.now());
      let text = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        text += chunk;
      });
      const over = () => {
        clearTimeout(late);
        clearTimeout(never);
      };
      child.once('error', (error) => {
        over();
        fail(error);
      });
      child.once('exit', () => signal('SIGKILL'));
      child.once('close', (code, how) => {
        over();
        if (code !== 0) {
          return fail(new Error(`${mark} ended with ${code ?? how}\n${text.slice(-2_000)}`));
        }
        done(text);
      });
    });
  const node = (args, mark) => run(process.execPath, args, mark);
  /** The line `KWS9_<name> <json>` of a child of this folder. */
  const answerOf = async (file, options, name) => {
    const path = `tools/kpi/sites/${file}`;
    const text = await node(['--import', 'tsx', path, JSON.stringify(options)], file);
    const line = text.split('\n').find((one) => one.startsWith(`KWS9_${name} `));
    if (!line) throw new Error(`${file} printed no result`);
    return JSON.parse(line.slice(`KWS9_${name} `.length));
  };
  const onSignal = () => {
    stopped = true;
    signal('SIGTERM');
    setTimeout(() => signal('SIGKILL'), 8_000).unref();
  };
  const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  for (const name of SIGNALS) process.on(name, onSignal);
  let result;
  try {
    await node(['tools/db/ensure.mjs'], 'the check of PostgreSQL');
    drop();
    psql(`create database ${DATABASE} owner erp_migrator`);
    await node(['--import', 'tsx', 'packages/db/src/migrate.ts'], 'the migration');
    await node(['--import', 'tsx', 'tools/seed/platform.mjs'], 'the platform seed');
    const id = randomBytes(4).toString('hex');
    const robots = [...'abc'].filter((part) => parts.includes(part)).join('');
    const measured = {};
    if (robots !== '' || parts.includes('p')) {
      const options = { run: id, sendings, limits, parts: robots };
      measured.hour = await answerOf('kws9-child.ts', options, 'HOUR');
    }
    if (parts.includes('d')) {
      measured.double = await answerOf('kws9-double.ts', { times: DOUBLES }, 'DOUBLE');
    }
    if (parts.includes('e')) {
      measured.load = await answerOf('kws9-load.ts', { run: id, minutes, quiet }, 'LOAD');
    }
    result = judge(measured, {
      plan: planOf({ sendings, parts: robots }),
      rule: limits,
      minutes,
      seconds: Math.round((Date.now() - started) / 1000),
      loadBefore,
    });
  } catch (error) {
    const why = stopped ? 'stopped by a signal' : error instanceof Error ? error.message : error;
    throw new Error(`measurement broke: ${why}`, { cause: error });
  } finally {
    signal('SIGKILL');
    try {
      drop();
    } catch (error) {
      // Not thrown: it would take the place of the result, or of the reason it broke.
      console.error(`kws9: ${DATABASE} not dropped: ${error.message}`);
    }
    for (const name of SIGNALS) process.off(name, onSignal);
  }
  return small ? { ...result, reading: null } : result;
}
