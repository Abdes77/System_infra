// pnpm db:ops-reach --state | --check [--target dev|test|split|e2e|perf|rehearsal|...]
// Which login role does the background work of the staff side in each tenant database (track T12H,
// packages/db/src/ops-reach.ts). Reads only, as the migrator, and never prints a URL.
// `--state`: a line `<target> <database id>: A` (or `: B`, or `: B (rights lost)`) for each tenant
//   database; exits 0.
// `--check`: the same lines, then each difference between `erp_ops` and `erp_admin` (state A), or what
//   `erp_admin` still holds and what `erp_ops` lacks of its list, with the statement that would give
//   it (state B); why `erp_ops` is no safe role, each default privilege another role planted, and each
//   table on which `erp_ops` holds a right while none of its policies names it or PUBLIC. A platform
//   database of its own is checked against the fixed list of functions. Exits 1 on any of them, and in
//   state A. In state B it also names, without failing for it, each tenant file applied since the
//   change that names `erp_admin`.
// With STANDBY_URLS set and no `--target`, both commands read the standby of each pair too (track T12H,
// T12HS15c): a line `<target> <id> standby: A`, the findings of `--check` under the same name, and one
// line for each pair whose sides differ, with the way out. `--check` exits 1 on such a pair: a switch
// to that standby would change which role holds the rights. A side that could not be read, the
// primary too, is a line with the code of the error alone: the other side is told, and either command
// exits 1.
// Exits 1 with the reason on a bad command line or an error of a database.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { commandEnv, loadDbEnv, targetFromArgs } from '../../packages/db/src/env.ts';
import {
  connect,
  defaultMigrationsDir,
  namesAdmin,
  reachStates,
  readMigrationFiles,
  targetName,
} from '../../packages/db/src/migrate.ts';
import {
  formatReachDifference,
  plantedDefaults,
  reachDifference,
  reachState,
  stateBProblems,
  tablesWithoutPolicy,
} from '../../packages/db/src/ops-reach.ts';
import { unsafeRoleReason } from '../../packages/db/src/role-safety.ts';
import { loadStandbyConfig } from '../standby/config.mjs';
import { closeDb, connectDb } from '../standby/roles.mjs';
import { StandbyError, standbyCleaner } from '../standby/secrets.mjs';

const USAGE = 'usage: pnpm db:ops-reach --state | --check [--target <t>]';

/** Reads the command line: `{ command: 'state' | 'check', target }`; throws with the reason. */
export function parseOpsReachArgs(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      target: { type: 'string' },
      state: { type: 'boolean' },
      check: { type: 'boolean' },
    },
    allowPositionals: true,
    strict: true,
  });
  if (positionals.length > 0) throw new Error(`unexpected argument "${positionals[0]}"; ${USAGE}`);
  if (Boolean(values.state) === Boolean(values.check)) throw new Error(USAGE);
  return { command: values.check ? 'check' : 'state', target: targetFromArgs(argv) };
}

/** What `--check` says of the database of `sql`, one line each; empty when nothing is wrong. */
export async function checkLines(sql) {
  const lines = [];
  if ((await reachState(sql)) === 'B') {
    const { admin, lost, platform } = await stateBProblems(sql);
    lines.push(...admin, ...lost, ...platform);
  } else lines.push(...(await reachDifference(sql)).map(formatReachDifference));
  // The check of a role reads one that does not exist as `superuser`: the line above says what is.
  const missing = lines.includes('the role erp_ops does not exist');
  const reason = missing ? null : await unsafeRoleReason(sql, 'erp_ops', 'ops');
  if (reason) lines.push(`erp_ops is not a safe role (${reason})`);
  lines.push(...(await plantedDefaults(sql)));
  for (const table of await tablesWithoutPolicy(sql)) {
    lines.push(`erp_ops holds a right on table ${table}, and no policy names it or PUBLIC`);
  }
  return lines;
}

/**
 * The tenant files of this build that name `erp_admin` and were applied to the database of `sql` since
 * it is in state B, one line each: what such a file takes from `erp_admin`, `erp_ops` keeps until a
 * later file takes it from `staff_reach.staff_role()`.
 */
export async function namedSinceLines(sql) {
  if ((await reachState(sql)) !== 'B') return [];
  const rows = await sql.unsafe(
    `select m.name from meta.schema_migrations m, staff_reach.record r
      where m.kind = 'tenant' and m.applied_at > r.since order by m.name`,
  );
  const since = new Set(rows.map((row) => row.name));
  return readMigrationFiles(defaultMigrationsDir, 'tenant')
    .filter((file) => since.has(file.name) && namesAdmin(file))
    .map((file) => `tenant/${file.name}, applied in state B, names erp_admin (told, no failure)`);
}

// ---------- both sides of a pair ----------

/** The tenant database id of a pair (`b-2` is `b_2`), or null for the platform's, which has no state. */
export function pairDatabaseId(name) {
  return name === 'platform' ? null : name.replaceAll('-', '_');
}

/** What may be shown of an error of a side: its code, or its name. Its message can hold an address. */
function codeOf(e) {
  const code = typeof e?.code === 'string' ? e.code : '';
  if (/^[A-Z0-9_]{1,40}$/.test(code)) return code;
  return e instanceof Error ? e.name : 'error';
}

/** The state of the database at `url`: `{ state }` (null without a record) or `{ error }`, a code. */
async function sideState(url, { connect: open, timeoutMs }) {
  let sql;
  let timer;
  try {
    sql = open(url, 'erp-ops-reach');
    const read = reachState(sql);
    if (timeoutMs === undefined) return { state: await read };
    const late = new Promise((done) => {
      timer = setTimeout(() => done({ error: 'TIMEOUT' }), timeoutMs);
    });
    // The read that lost the race ends when its connection is closed below.
    read.catch(() => {});
    return await Promise.race([read.then((state) => ({ state })), late]);
  } catch (e) {
    return { error: codeOf(e) };
  } finally {
    clearTimeout(timer);
    if (sql) await closeDb(sql);
  }
}

/**
 * The state of both sides of each pair (`loadStandbyConfig`) but the platform's:
 * `[{ name, id, primary, standby }]`, each side `{ state }` or `{ error }`. Reads only, as the
 * migrator, and never throws for a side. `connect` opens a connection; `timeoutMs` is the longest wait
 * for one side.
 */
export async function pairStates(pairs, { connect: open = connectDb, timeoutMs } = {}) {
  const out = [];
  for (const pair of pairs) {
    const id = pairDatabaseId(pair.name);
    if (id === null) continue;
    const [primary, standby] = await Promise.all([
      sideState(pair.primaryUrl, { connect: open, timeoutMs }),
      sideState(pair.standbyUrl, { connect: open, timeoutMs }),
    ]);
    out.push({ name: pair.name, id, primary, standby });
  }
  return out;
}

/**
 * Why a pair of `pairStates` may not be made or switched, with the way out, or null: a side that could
 * not be read or has no record, or sides in different states.
 */
export function pairProblem({ name, id, primary, standby }) {
  const sides = [
    ['primary', primary],
    ['standby', standby],
  ];
  const unread = sides.filter(([, side]) => side.error);
  if (unread.length > 0) {
    const which = unread.map(([side, { error }]) => `the ${side} of "${name}" (${error})`);
    const read = sides.filter(([, side]) => side.state);
    const known = read.map(([side, { state }]) => `; its ${side} is in state ${state}`).join('');
    return `which role holds the staff rights could not be read on ${which.join(' and ')}${known}`;
  }
  const bare = sides.filter(([, side]) => side.state === null).map(([side]) => side);
  if (bare.length > 0) {
    return (
      `the ${bare.join(' and the ')} of "${name}" ${bare.length > 1 ? 'have' : 'has'} no record of ` +
      'which role holds the staff rights: run pnpm standby:migrate first'
    );
  }
  if (primary.state === standby.state) return null;
  return primary.state === 'B'
    ? `the primary of "${name}" is in state B and its standby in state A, so a switch would give ` +
        `erp_admin its rights back: run pnpm db:ops-reach --revoke ${id}`
    : `the standby of "${name}" is in state B and its primary in state A: run pnpm db:ops-reach ` +
        `--revoke ${id} again, or --give-back ${id}`;
}

/**
 * Refuses, with every problem, unless both sides of each pair are in one state: before
 * `standby:init` fences anything and before stage 1 of a planned switch.
 */
export async function assertPairStates(pairs, options) {
  const problems = (await pairStates(pairs, options)).map(pairProblem).filter(Boolean);
  if (problems.length > 0) throw new StandbyError('REACH', problems.join('; '));
}

/** The pairs `--state` and `--check` read: those of the environment itself, never of a `--target`. */
function pairsOf(target, env) {
  const named = typeof env.STANDBY_URLS === 'string' && env.STANDBY_URLS.trim() !== '';
  return target === undefined && named ? loadStandbyConfig(env).pairs : [];
}

/**
 * The states of the primaries `tenantUrls`, each asked by itself: `{ states, unread }`, `unread` the
 * ids that could not be read. One that is gone hides no other, its own standby least of all.
 */
async function primaryStates(name, tenantUrls) {
  const states = [];
  const unread = new Set();
  for (const [id, url] of Object.entries(tenantUrls)) {
    try {
      states.push(...(await reachStates(name, { [id]: url })));
    } catch (e) {
      states.push({ line: `${name} ${id}: not read (${codeOf(e)})`, state: null });
      unread.add(id);
    }
  }
  return { states, unread };
}

/** The standbys of `pairs`: their lines, those of `--check` with `check`; the exit code. */
async function standbyLines(name, pairs, { check, out }) {
  let code = 0;
  const readable = new Set();
  for (const pair of pairs) {
    const id = pairDatabaseId(pair.name);
    const label = `${id ?? 'platform'} standby`;
    try {
      if (id !== null) {
        const [{ line }] = await reachStates(name, { [label]: pair.standbyUrl });
        out(line);
      }
      readable.add(pair.name);
    } catch (e) {
      out(`${name} ${label}: not read (${codeOf(e)})`);
      code = 1;
    }
  }
  if (!check) return code;
  for (const pair of pairs) {
    if (!readable.has(pair.name)) continue;
    const label = `${pairDatabaseId(pair.name) ?? 'platform'} standby`;
    const sql = connect(pair.standbyUrl);
    try {
      const lines = await checkLines(sql);
      if (lines.length > 0) code = 1;
      for (const line of lines) out(`${name} ${label}: ${line}`);
      if (pair.name !== 'platform') {
        for (const line of await namedSinceLines(sql)) out(`${name} ${label}: ${line}`);
      }
    } catch (e) {
      out(`${name} ${label}: not read (${codeOf(e)})`);
      code = 1;
    } finally {
      await sql.end({ timeout: 5 });
    }
  }
  return code;
}

/** Runs the command; resolves to its exit code. `io` takes the lines; `env` the process env. */
export async function main(argv, io = {}, env = process.env) {
  const out = io.out ?? ((line) => console.log(line));
  const err = io.err ?? ((line) => console.error(line));
  try {
    const { command, target } = parseOpsReachArgs(argv);
    const { platformUrl, tenantUrls } = loadDbEnv('migrator', commandEnv(target, env));
    const name = targetName(target, env);
    const pairs = pairsOf(target, env);
    const { states, unread } =
      pairs.length > 0
        ? await primaryStates(name, tenantUrls)
        : { states: await reachStates(name, tenantUrls), unread: new Set() };
    for (const { line } of states) out(line);
    const check = command === 'check';
    const standbyCode = pairs.length > 0 ? await standbyLines(name, pairs, { check, out }) : 0;
    let unlike = false;
    for (const pair of await pairStates(pairs)) {
      // A side that could not be read has its own line above.
      const problem = pair.primary.error || pair.standby.error ? null : pairProblem(pair);
      if (!problem) continue;
      unlike = true;
      out(`${name} ${pair.id}: ${problem}`);
    }
    if (!check) return unread.size > 0 ? 1 : standbyCode;

    let code = standbyCode === 0 && !unlike && states.every(({ state }) => state === 'B') ? 0 : 1;
    const places = Object.entries(tenantUrls).filter(([id]) => !unread.has(id));
    if (!Object.values(tenantUrls).includes(platformUrl)) places.push(['platform', platformUrl]);
    for (const [id, url] of places) {
      const sql = connect(url);
      try {
        for (const line of await checkLines(sql)) {
          out(`${name} ${id}: ${line}`);
          code = 1;
        }
        if (id !== 'platform') {
          for (const line of await namedSinceLines(sql)) out(`${name} ${id}: ${line}`);
        }
      } catch (e) {
        if (pairs.length === 0) throw e;
        out(`${name} ${id}: not read (${codeOf(e)})`);
        code = 1;
      } finally {
        await sql.end({ timeout: 5 });
      }
    }
    return code;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    err(`db:ops-reach: ${standbyCleaner(env)(message)}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
