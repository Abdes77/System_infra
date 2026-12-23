// KWS9: how many robots get something stored through the door of the websites, and how many people
// are bothered (docs/design/part-45.md section 13; autobuild/SPEC.md "KPIs of this track").
//
//   node tools/kpi/sites.mjs --only KWS9 [--gate]
//   node tools/kpi/sites/kws9.mjs [--gate] [--sendings <n>] [--proof-after <n>]
//
//  1. Database `erp_kws9_kpi` is dropped, created and migrated.
//  2. A child (./kws9-child.ts) runs the real `openDoor` with its real counters in that database.
//     One simulated hour at one site, mixed (./kws9-hour.ts): 200 people, a tenth without script;
//     (a) 10,000 sendings straight to the address; (b) 10,000 by programs without a browser from
//     50 addresses; an office of ten behind the address of one of those programs. At a second site
//     of the tenant (./kws9-robots.ts): (c) 1,000 sendings by real Chromium from 25 addresses, at
//     the same time, then 500 by a program that solves from 10. One seed fixes who sends what and
//     when (./kws9-plan.mjs).
//  3. What counts is what the database holds afterwards: a ticket's single use is the caller's.
//  4. The database is dropped, with everything in it.
//
// Targets: people refused 0, suspect at most 1 %, the same words of a person stored twice 0; (a)
// 0 stored; (b) at most 1 % stored and not suspect; (c) and the solving program no more than the
// lanes of their addresses let through, 20 each, the only thing that holds them. A run without
// Chromium is a miss. The office behind a robot's address is reported. `--sendings` (for (a) and
// (b); (c) and the solving program shrink with it) and `--proof-after` make a run that says its
// verdict and writes nothing.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { psql } from '../../db/lib.mjs';
import { isMain, repoRoot } from '../lib.mjs';
import { KWS9_RULE, planOf } from './kws9-plan.mjs';

export const DATABASE = 'erp_kws9_kpi';
const SENDINGS = 10_000;
/** All commands of a run together; with their ending and the last drop under 9 minutes. */
const RUN_MAX_MS = 8 * 60_000;

export const kpi = {
  id: 'KWS9',
  target:
    "(a) 0 of 10,000 stored; (b) at most 1 % of 10,000 stored as not suspect; people refused 0, suspect at most 1 % of 200, the same words stored twice 0; (c) and a program that solves: at most 20 stored from each address; people behind a robot's address reported",
};

/** `small`: a run with other numbers than the measurement's, which writes nothing. */
export function parseArgs(argv) {
  const number = (name, otherwise, from, to) => {
    const i = argv.indexOf(name);
    if (i < 0) return otherwise;
    const value = Number(argv[i + 1]);
    if (!Number.isInteger(value) || value < from || value > to) {
      throw new Error(`${name} takes a whole number from ${from} to ${to}`);
    }
    return value;
  };
  return {
    sendings: number('--sendings', SENDINGS, 100, SENDINGS),
    proofAfter: number('--proof-after', KWS9_RULE.proofAfter, 0, KWS9_RULE.perAddress.max),
    small: argv.includes('--sendings') || argv.includes('--proof-after'),
  };
}

const sum = (counts) => Object.values(counts ?? {}).reduce((all, n) => all + n, 0);
const listed = (counts) =>
  Object.entries(counts ?? {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([what, n]) => `${what} ${n}`)
    .join(', ');
const tallied = (list) => {
  const out = {};
  for (const what of list) out[what] = (out[what] ?? 0) + 1;
  return out;
};
/** The nearest-rank percentile in whole milliseconds. */
const percentile = (values, p) =>
  Math.round(values.toSorted((a, b) => a - b)[Math.max(0, Math.ceil(values.length * p) - 1)] ?? 0);
const sums = (values) =>
  `${values.length} sums, middle ${percentile(values, 0.5)} ms, 95th percentile ${percentile(values, 0.95)} ms`;

/**
 * The reading of what the child measured. Throws when a group did not send what the plan has: a
 * measurement that is too small says nothing.
 */
export function judge(result, plan) {
  const { made, answers, stored, browsers, solver } = result;
  const { sizes } = plan;
  const sent = [
    ['people', sum(made.people), plan.people.length],
    ['office', sum(made.office), plan.office.length],
    ['(a)', sum(made.straight), sizes.straight],
    ['(b)', sum(made.programs), sizes.programs],
    ['(c)', browsers ? browsers.answers.length : sizes.browsers, sizes.browsers],
    ['solving', solver.answers.length, sizes.solver],
  ];
  for (const [group, got, want] of sent) {
    if (got !== want) throw new Error(`${group}: ${got} sent, not ${want}`);
  }
  const { people, office, straight, programs } = stored;
  const most = {
    suspect: Math.floor(people.count / 100),
    programs: Math.floor(sizes.programs / 100),
    browsers: sizes.browserAddresses * KWS9_RULE.perAddress.max,
    solver: sizes.solverAddresses * KWS9_RULE.perAddress.max,
  };
  const missed = [
    straight.stored > 0 && '(a)',
    programs.stored > most.programs && '(b)',
    people.refused > 0 && 'people refused',
    people.suspect > most.suspect && 'people suspect',
    people.twice > 0 && 'the same words twice',
    !browsers && '(c) not measured',
    stored.browsers.stored > most.browsers && '(c)',
    stored.solver.stored > most.solver && 'the solving program',
  ].filter(Boolean);
  const direct = {};
  for (const [group, codes] of Object.entries(answers)) {
    if (!group.startsWith('straight ')) continue;
    for (const [code, n] of Object.entries(codes)) direct[code] = (direct[code] ?? 0) + n;
  }
  const held = (list) => listed(tallied(list.filter((what) => what !== 'stored')));
  return {
    value: `(a) ${straight.stored} stored; (b) ${programs.stored} stored and not suspect; people refused ${people.refused}, suspect ${people.suspect}, same words twice ${people.twice}`,
    pass: missed.length === 0,
    detail: [
      ...(missed.length > 0 ? [`missed: ${missed.join(', ')}`] : []),
      `${people.count} people (${made.people.plain} without script): refused ${people.refused} (target 0), suspect ${people.suspect} (at most ${most.suspect}), same words twice ${people.twice} (0)`,
      `(a) ${straight.stored} of ${sizes.straight} stored (0); answers: ${listed(direct)}`,
      `(b) from ${sizes.programAddresses} addresses ${programs.stored} of ${sizes.programs} stored and not suspect (at most ${most.programs}), ${programs.suspect} stored as suspect; answers: ${listed(answers.programs)}`,
      browsers
        ? `(c) real Chromium from ${sizes.browserAddresses} addresses: ${stored.browsers.stored} of ${sizes.browsers} stored (at most ${most.browsers}), held: ${held(browsers.answers) || 'none'}; ${sums(browsers.sums)}`
        : `(c) not measured: ${result.noBrowser}`,
      `a program that solves from ${sizes.solverAddresses} addresses: ${stored.solver.stored} of ${sizes.solver} stored (at most ${most.solver}), held: ${held(solver.answers) || 'none'}; ${sums(solver.sums)}`,
      `office of ${office.count} behind a robot's address: refused ${office.refused}, suspect ${office.suspect}`,
      'met by no robot here, held by the unit tests of the door: the 2 seconds, the limits of a site and over all sites',
      `${result.seconds} s`,
    ].join('; '),
    reading: result,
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

/** One run at a time: it has one database and one child. Never throws. */
export async function measure({ argv, root = repoRoot }) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    return { value: null, pass: false, detail: error.message, reading: null, record: false };
  }
  const { sendings, proofAfter, small } = args;
  const end = Date.now() + RUN_MAX_MS;
  let child;
  let stopped = false;
  const signal = (how) => {
    try {
      // Its whole group; Chromium ends by itself when its pipe to the child closes.
      if (child?.exitCode === null && child.signalCode === null) process.kill(-child.pid, how);
    } catch {
      // It ended in this moment.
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
      child.once('error', fail);
      child.once('close', (code, how) => {
        clearTimeout(late);
        clearTimeout(never);
        if (code !== 0)
          return fail(new Error(`${mark} ended with ${code ?? how}\n${text.slice(-2_000)}`));
        done(text);
      });
    });
  const onSignal = () => {
    stopped = true;
    signal('SIGTERM');
    setTimeout(() => signal('SIGKILL'), 5_000).unref();
  };
  for (const name of ['SIGINT', 'SIGTERM']) process.on(name, onSignal);
  let result;
  try {
    await run(process.execPath, ['tools/db/ensure.mjs'], 'the check of PostgreSQL');
    drop();
    psql(`create database ${DATABASE} owner erp_migrator`);
    const tsx = ['--import', 'tsx'];
    await run(process.execPath, [...tsx, 'packages/db/src/migrate.ts'], 'the migration');
    await run(process.execPath, [...tsx, 'tools/seed/platform.mjs'], 'the platform seed');
    const config = JSON.stringify({ run: randomBytes(4).toString('hex'), sendings, proofAfter });
    const text = await run(
      process.execPath,
      [...tsx, 'tools/kpi/sites/kws9-child.ts', config],
      'the child',
    );
    const line = text.split('\n').find((one) => one.startsWith('KWS9_RESULT '));
    if (!line) throw new Error('the child printed no result');
    result = judge(JSON.parse(line.slice('KWS9_RESULT '.length)), planOf({ sendings }));
  } catch (error) {
    const why = stopped ? 'stopped by a signal' : error instanceof Error ? error.message : error;
    result = { value: null, pass: false, detail: `measurement broke: ${why}`, reading: null };
  } finally {
    signal('SIGKILL');
    try {
      drop();
    } catch (error) {
      // Not thrown: it would hide the result, and a small run would then be written.
      console.error(`kws9: ${DATABASE} not dropped: ${error.message}`);
    }
    for (const name of ['SIGINT', 'SIGTERM']) process.off(name, onSignal);
  }
  return small ? { ...result, record: false } : result;
}

if (isMain(import.meta.url)) {
  const { runKpi } = await import('../sites.mjs');
  process.exit(await runKpi({ kpi, measure }, process.argv.slice(2)));
}
