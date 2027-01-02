// pnpm db:ops-reach --state | --check | --revoke <database id | all> [--dry-run] | --give-back <database id>
//   [--target dev|test|split|e2e|perf|rehearsal|...]; --help
// Which login role does the background work of the staff side in each tenant database (track T12H,
// packages/db/src/ops-reach.ts), and the two commands that change it in a hosted database. As the
// migrator, and never prints a URL. Without `--target` every command knows the databases of the
// registry too, with their sealed `migrator` credential (needs DATABASE_SECRET_KEYS); one that cannot
// be opened is a line with its id and the reason, and exit 1.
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
// `--revoke`: takes `erp_admin` its rights in the tenant schemas (`flipToOps`, state A to B), the standby
//   of a pair first and then its primary, by the evidence of the side that says it is the primary. It
//   refuses, with every reason and exit 1, while a host may still work there as `erp_admin` (`judge`),
//   while either role is not what the flip asks, and while the database, the platform or a side of the
//   pair is not as it has to be. `all`: every database, one after the other; one that is refused stops
//   none of the others. `--dry-run` runs the same transaction and undoes it, and names what would go.
// `--give-back`: state B to A (`giveBack`), the primary first and then its standby; asks no evidence.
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
  isSealedTarget,
  migrationTarget,
  migrationTargets,
  registryEnv,
  TARGET_PROBLEMS,
} from '../../packages/db/src/migrate-targets.ts';
import {
  flipToOps,
  formatReachDifference,
  giveBack,
  ownDatabaseId,
  plantedDefaults,
  ReachRefusedError,
  reachDifference,
  reachState,
  rehearseFlip,
  stateBProblems,
  tablesWithoutPolicy,
} from '../../packages/db/src/ops-reach.ts';
import { environmentDatabaseIds } from '../../packages/db/src/reach.ts';
import { SERVED_KINDS, SERVED_STATES } from '../../packages/db/src/registry.ts';
import { DatabasesError } from '../../packages/db/src/registry-write.ts';
import { unsafeRoleReason } from '../../packages/db/src/role-safety.ts';
import { loadStandbyConfig } from '../standby/config.mjs';
import { closeDb, connectDb } from '../standby/roles.mjs';
import { StandbyError, standbyCleaner } from '../standby/secrets.mjs';

const USAGE =
  'usage: pnpm db:ops-reach --state | --check | --revoke <database id | all> [--dry-run] | ' +
  '--give-back <database id> | --help [--target <t>]';

const COMMANDS = ['state', 'check', 'revoke', 'give-back', 'help'];

/**
 * Reads the command line: `{ command, target }`, with `id` and `dryRun` for `revoke` and `id` for
 * `give-back`; throws with the reason, which repeats no value (it could be a URL).
 */
export function parseOpsReachArgs(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      target: { type: 'string' },
      state: { type: 'boolean' },
      check: { type: 'boolean' },
      revoke: { type: 'string' },
      'give-back': { type: 'string' },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean' },
    },
    allowPositionals: true,
    strict: true,
  });
  if (positionals.length > 0) throw new Error(`unexpected argument "${positionals[0]}"; ${USAGE}`);
  const given = COMMANDS.filter((name) => values[name] !== undefined);
  const [command] = given;
  if (given.length !== 1 || (values['dry-run'] && command !== 'revoke')) throw new Error(USAGE);
  const parsed = { command, target: targetFromArgs(argv) };
  if (command !== 'revoke' && command !== 'give-back') return parsed;
  const id = values[command];
  if (!/^[a-z0-9_]{1,63}$/.test(id) || (command === 'give-back' && id === 'all')) {
    throw new Error(`--${command} needs the id of a tenant database; ${USAGE}`);
  }
  return command === 'revoke'
    ? { ...parsed, id, dryRun: values['dry-run'] === true }
    : { ...parsed, id };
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

/** The standbys of `pairs`: their lines, those of `--check` with `check`; the exit code. */
async function standbyLines(name, pairs, { check, out }) {
  let code = 0;
  const readable = new Set();
  for (const pair of pairs) {
    const id = pairDatabaseId(pair.name);
    const label = `${id ?? 'platform'} standby`;
    try {
      if (id !== null) {
        const [{ line }] = await answers(reachStates(name, { [label]: pair.standbyUrl }));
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
      const lines = await answers(checkLines(sql));
      if (lines.length > 0) code = 1;
      for (const line of lines) out(`${name} ${label}: ${line}`);
      if (pair.name !== 'platform') {
        for (const line of await answers(namedSinceLines(sql))) out(`${name} ${label}: ${line}`);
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

// ---------- the databases of a command ----------

/** The longest wait for one answer of a database, as the registry's own (`REGISTRY_LIMIT_MS`). */
const ANSWER_MS = 35_000;

/** `work`, or an error of code `NO_ANSWER` after `ANSWER_MS`; whoever asks closes the connection then. */
async function answers(work, ms = ANSWER_MS) {
  let timer;
  const late = new Promise((_, reject) => {
    const error = Object.assign(new Error('no answer'), { code: 'NO_ANSWER' });
    timer = setTimeout(() => reject(error), ms);
  });
  work.catch(() => {});
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** `work(sql)` on a connection of its own as the migrator, closed afterwards. */
async function withDb(url, work) {
  const sql = connectDb(url, 'erp-ops-reach');
  try {
    return await work(sql);
  } finally {
    await closeDb(sql);
  }
}

/**
 * The tenant databases these commands are about, by the rule of `staffDatabaseIds`: every id the
 * environment names for any role, and every database of the registry in service, with the migrator's
 * address of each (`migrationTargets`). One without an address has a `problem`, a sentence.
 */
async function staffDatabases(env) {
  const byOthers = environmentDatabaseIds(['client', 'admin', 'ops', 'dispatch'], env);
  const targets = (await migrationTargets(env))
    .filter((t) => t.kind !== 'platform')
    .map((t) => ({ ...t, sealed: isSealedTarget(t, env) }))
    .filter(
      (t) =>
        !t.sealed ||
        byOthers.includes(t.id) ||
        (SERVED_KINDS.includes(t.kind) && SERVED_STATES.includes(t.state)),
    );
  const known = new Set(targets.map((t) => t.id));
  const named = byOthers
    .filter((id) => !known.has(id))
    .map((id) => ({ id, url: null, sealed: false }));
  return [...targets, ...named].map(withProblem);
}

/**
 * The databases of the registry but `databases`, by id: not in service, so no host works there and no
 * evidence could be asked. One that is `disabled` can be enabled again, in the state it is in now.
 */
function outOfService(env, databases) {
  return withDb(loadDbEnv('migrator', env).platformUrl, (sql) =>
    answers(
      (async () => {
        const [columns] = await sql`
          select count(*)::int as n from pg_catalog.pg_attribute
           where attrelid = pg_catalog.to_regclass('platform.databases')
             and attname in ('kind', 'state')`;
        if (columns.n !== 2) return [];
        const rows = await sql`
          select id, kind, state from platform.databases where state <> 'retired' order by id`;
        return rows.filter((row) => !databases.some((t) => t.id === row.id));
      })(),
    ),
  );
}

const withProblem = ({ id, url, problem, sealed }) => ({
  id,
  url,
  sealed,
  ...(url === null
    ? {
        problem: problem
          ? TARGET_PROBLEMS[problem]
          : 'the environment names it for other roles and holds no address of the migrator',
      }
    : {}),
});

/** The one database `id` of a command, or null when neither the environment nor the registry has it. */
async function oneDatabase(id, env) {
  const target = await migrationTarget(id, env);
  if (target) return withProblem({ ...target, sealed: isSealedTarget(target, env) });
  return (await staffDatabases(env)).find((t) => t.id === id) ?? null;
}

// ---------- which side of a pair serves ----------

/** What a side says of itself: its id, its role in a pair, and whether it copies from or to another. */
async function readSide(url) {
  return withDb(url, (sql) =>
    answers(
      (async () => {
        const [there] = await sql`
          select pg_catalog.to_regclass('standby.state') is not null as states,
                 pg_catalog.to_regclass('staff_reach.record') is not null as records,
                 exists (select from pg_catalog.pg_publication where pubname = 'erp_standby') as publishes,
                 exists (select from pg_catalog.pg_subscription s
                          join pg_catalog.pg_database d on d.oid = s.subdbid
                         where d.datname = pg_catalog.current_database()) as subscribes`;
        const [own] = there.states ? await sql`select role from standby.state where id = 1` : [];
        return {
          role: own?.role ?? 'none',
          publishes: there.publishes,
          subscribes: there.subscribes,
          state: await reachState(sql),
          own: await ownDatabaseId(sql),
        };
      })(),
    ),
  );
}

/** `readSide`, or `{ error }` with a code. */
const sideOf = (url) =>
  readSide(url).then(
    (side) => ({ url, ...side }),
    (e) => ({ url, error: codeOf(e) }),
  );

const neverSetUp = (side) => side.role === 'none' && !side.publishes && !side.subscribes;

/**
 * Which side of `pair` is the primary, read from `standby.state` of each and never from the variable
 * that names it: after a switch the variables have the old names still. `{ primary, standby }`, or
 * `{ refused }`. While neither was ever set up as a pair no side says what it is. That refuses, unless
 * the database the environment serves is in state B (`fresh`): then a new, empty standby only has to
 * follow it, and no evidence is asked.
 */
function orient(pair, a, b) {
  const silent = [
    ['primary', a],
    ['standby', b],
  ].filter(([, side]) => side.error);
  if (silent.length > 0) {
    const which = silent.map(([side, { error }]) => `the address of its ${side} (${error})`);
    // The side that answers, when it says it serves: enough for a give-back, never for a revoke.
    const serves = [a, b].find((side) => side.role === 'primary');
    return { refused: `no answer from ${which.join(' and ')}`, serves };
  }
  const primaries = [a, b].filter((side) => side.role === 'primary');
  if (primaries.length === 2) {
    return { refused: `both sides of "${pair.name}" say they are the primary` };
  }
  if (primaries.length === 1) {
    const standby = primaries[0] === a ? b : a;
    if (standby.role === 'standby' || neverSetUp(standby))
      return { primary: primaries[0], standby };
    return { refused: `the other side of "${pair.name}" copies, and does not say it is a standby` };
  }
  if (neverSetUp(a) && neverSetUp(b)) {
    return a.state === 'B'
      ? { primary: a, standby: b, fresh: true }
      : {
          refused: `neither side of "${pair.name}" says it is the primary: run pnpm standby:init first`,
          unset: { primary: a, standby: b },
        };
  }
  return { refused: `no side of "${pair.name}" says it is the primary` };
}

/** Why a database without a pair in STANDBY_URLS cannot be done alone, or null. */
function aloneProblem(side) {
  if (side.role === 'standby' || side.subscribes) {
    return 'this address leads to a standby, not to the primary that serves';
  }
  if (side.role === 'primary' || side.publishes) {
    return 'it has a standby (standby.state), and STANDBY_URLS does not name it';
  }
  return null;
}

/**
 * The sides of the database `target`: `{ primary, standby? }` or `{ refused }`. `hasStandby` tells a
 * database whose standby no variable names.
 */
async function sidesOf(target, pairs) {
  const pair = pairs.find((p) => pairDatabaseId(p.name) === target.id);
  if (pair) {
    return orient(pair, ...(await Promise.all([sideOf(pair.primaryUrl), sideOf(pair.standbyUrl)])));
  }
  const side = await sideOf(target.url);
  if (side.error) return { refused: `it does not answer (${side.error})` };
  const refused = aloneProblem(side);
  return refused
    ? { refused, hasStandby: side.role === 'standby' ? null : side }
    : { primary: side };
}

/**
 * The platform database that serves, for the evidence: `{ url }` or `{ refused }`. In a pair it is the
 * side that says `primary`. Where there are pairs but none of the platform, it is `main` as well
 * (`loadStandbyConfig` compares the places, for two addresses can write one database in two ways).
 */
async function platformOf(env, pairs) {
  const { platformUrl } = loadDbEnv('migrator', env);
  const pair = pairs.find((p) => p.name === 'platform') ?? pairs.find((p) => p.name === 'main');
  if (pair) {
    const sides = orient(
      pair,
      ...(await Promise.all([sideOf(pair.primaryUrl), sideOf(pair.standbyUrl)])),
    );
    return sides.refused
      ? { refused: `the platform: ${sides.refused}`, serves: sides.serves?.url }
      : { url: sides.primary.url };
  }
  const side = await sideOf(platformUrl);
  if (side.error) return { refused: `the platform database does not answer (${side.error})` };
  return side.role === 'standby' || side.subscribes
    ? { refused: 'the address of the platform database leads to a standby' }
    : { url: platformUrl };
}

// ---------- the evidence ----------

/** The evidence of `erp_ops` counts this long: a database that sleeps is not looked at for an hour. */
const OPS_SEEN_MINUTES = 75;
/** The old role must not have worked there for this long, and a host's own word counts this long. */
const DAY_MINUTES = 24 * 60;
/** A worker whose heartbeat is not older than this counts as alive. */
const ALIVE_SECONDS = 300;
/** How far the clock of a host may be off that of the database. */
const CLOCK_MS = 5 * 60_000;

/** Why a host worked as `erp_admin`: the words of the reach (`ReachWhy`, `LookWhy` of the staff side). */
const WHY = /^[a-z][a-z _-]{0,40}$/;
/** The name of a host or a build as a line may show it. Anybody may have written it. */
const shown = (text) =>
  typeof text === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(text) ? text : '(unnamed)';
const minutes = (n) => `${n} minute${n === 1 ? '' : 's'}`;

/** What the platform database holds about `id`; `null` of `uses` where it has no such table. */
async function readEvidence(sql, id) {
  const [there] = await sql`
    select pg_catalog.to_regclass('platform.staff_reach_use') is not null as uses,
           pg_catalog.to_regclass('platform.database_credentials') is not null as credentials`;
  if (!there.uses) return { uses: null, hosts: [], opsCredential: false };
  const uses = await sql`
    select role, first_at as "firstAt", last_at as "lastAt",
           pg_catalog.floor(extract(epoch from pg_catalog.now() - last_at) / 60)::int as minutes
      from platform.staff_reach_use where database_id = ${id} and role in ('erp_ops', 'erp_admin')`;
  const rows = await sql`
    select pg_catalog.substr(name, 12) as name, cursor, pg_catalog.now() as now
      from platform.job_cursors
     where pg_catalog.starts_with(name, 'reach.host.')
       and updated_at > pg_catalog.now() - interval '1 day'
     order by name`;
  const [credential] = there.credentials
    ? await sql`
        select 1 from platform.database_credentials where database_id = ${id} and role = 'ops'`
    : [];
  return {
    uses: Object.fromEntries(uses.map((row) => [row.role, row])),
    hosts: rows.flatMap((row) => hostRow(row, id)),
    opsCredential: credential !== undefined,
  };
}

/** What one row `reach.host.<name>` says of `id`; nothing when it is not one of ours. */
function hostRow({ name, cursor, now }, id) {
  let row;
  try {
    row = JSON.parse(cursor);
  } catch {
    return [];
  }
  if (typeof row !== 'object' || row === null) return [];
  const found = Object.entries(row.databases ?? {}).find(([key]) => key.toLowerCase() === id)?.[1];
  const at = Date.parse(found?.at);
  return [
    {
      name,
      build: typeof row.build === 'string' && row.build !== '' ? row.build : null,
      role: ['ops', 'admin', 'off'].includes(found?.role) ? found.role : null,
      why: typeof found?.why === 'string' && WHY.test(found.why) ? found.why : null,
      at,
      minutes: Number.isFinite(at) ? Math.max(0, Math.floor((new Date(now) - at) / 60_000)) : null,
    },
  ];
}

/** The staff workers that are alive in the database of `sql`, and the sessions of `erp_admin` there. */
async function readLive(sql) {
  const [there] = await sql`
    select pg_catalog.to_regclass('jobs.workers') is not null as workers,
           pg_catalog.to_regnamespace('platform') is not null as platform`;
  const workers = there.workers
    ? await sql`
        select kind, nullif(build, '') as build,
               pg_catalog.floor(extract(epoch from pg_catalog.now() - seen_at))::int as seconds
          from jobs.workers
         where kind in ('staff', 'drain')
           and seen_at > pg_catalog.now() - pg_catalog.make_interval(secs => ${ALIVE_SECONDS})
         order by kind, build, id`
    : [];
  const [sessions] = await sql`
    select count(*)::int as n from pg_catalog.pg_stat_activity
     where datname = pg_catalog.current_database() and usename = 'erp_admin'`;
  // Beside the platform side the role has work of its own there.
  return { workers: [...workers], adminSessions: there.platform ? null : sessions.n };
}

/**
 * What of the evidence holds and what lacks, a sentence each. The rows `reach.host.*` are cursors, which
 * SQL run as `erp_client` can write too: they refuse and inform, and none of them lets a revoke pass
 * that `platform.staff_reach_use` does not bear out, a table which each login writes for itself only.
 * So the word of the staff API counts only for a time at which `erp_ops` did work there.
 */
function judge(target, { uses, hosts, opsCredential }, { workers }) {
  const { id } = target;
  const holds = [];
  const lacks = [];
  const ops = uses.erp_ops;
  const admin = uses.erp_admin;
  if (target.sealed && !opsCredential) {
    lacks.push(
      `the registry holds no credential of role ops for ${id}, so every host works there as erp_admin: ` +
        `pnpm db:databases set-credential --id ${id} --role ops, then ` +
        `pnpm db:databases set --id ${id} --state active`,
    );
  }
  if (!ops)
    lacks.push(`no host has worked here as erp_ops yet: every staff host needs OPS_* first`);
  else if (ops.minutes > OPS_SEEN_MINUTES) {
    lacks.push(
      `erp_ops last worked here ${minutes(ops.minutes)} ago, and it has to be ${OPS_SEEN_MINUTES} at most`,
    );
  } else holds.push(`erp_ops worked here ${minutes(ops.minutes)} ago`);

  const asAdmin = hosts.filter(
    (host) => host.role === 'admin' && (host.minutes === null || host.minutes < DAY_MINUTES),
  );
  for (const host of asAdmin) {
    const when = host.minutes === null ? '' : ` ${minutes(host.minutes)} ago`;
    lacks.push(
      `${shown(host.name)} worked here as erp_admin${when}: ${host.why ?? 'no reason given'}`,
    );
  }
  if (admin && admin.minutes < DAY_MINUTES) {
    if (asAdmin.length === 0) {
      lacks.push(
        `erp_admin worked here ${minutes(admin.minutes)} ago, and no host says it was the one: ` +
          'it has to be 24 hours',
      );
    }
  } else {
    holds.push(
      admin
        ? `erp_admin last worked here ${minutes(admin.minutes)} ago`
        : 'erp_admin has not worked here since this is noted',
    );
  }

  const borneOut = (host) =>
    ops !== undefined &&
    host.role === 'ops' &&
    host.at >= new Date(ops.firstAt) - CLOCK_MS &&
    host.at <= Number(new Date(ops.lastAt)) + CLOCK_MS;
  const api = hosts.filter((host) => ['cron', 'api'].includes(host.name) && borneOut(host));
  if (api.length === 0) {
    lacks.push(
      `the staff API has not reported its reach for ${id}: deploy this build there with OPS_* first ` +
        '(one without the cron route says it at its start alone: start it again within the last 24 hours)',
    );
  } else holds.push(`the staff API reaches it as erp_ops (${api.map((h) => h.name).join(', ')})`);

  const told = new Set(hosts.map((host) => host.build).filter(Boolean));
  const mute = new Set(workers.filter((w) => !told.has(w.build)).map((w) => w.build));
  for (const build of mute) {
    lacks.push(
      build === null
        ? 'a staff worker without a build is alive here, so nobody knows what it does'
        : `a staff worker of build ${shown(build)} reports nothing`,
    );
  }
  if (mute.size === 0) holds.push(`every live staff worker reports its reach (${workers.length})`);
  return { holds, lacks };
}

/** The tenant files of this build that the database of `sql` does not have. */
async function missingFiles(sql) {
  const [there] = await sql`
    select pg_catalog.to_regclass('meta.schema_migrations') is not null as present`;
  const rows = there.present
    ? await sql`select name from meta.schema_migrations where kind = 'tenant'`
    : [];
  const applied = new Set(rows.map((row) => row.name));
  return readMigrationFiles(defaultMigrationsDir, 'tenant').filter((f) => !applied.has(f.name));
}

/** `; its owner runs there: ...` when a refusal says `may-create`, for what PUBLIC may make there. */
async function ownersStatement(sql, refusal) {
  if (!refusal.includes('(may-create)')) return '';
  const [row] = await sql`
    select pg_catalog.quote_ident(pg_catalog.current_database()) as db,
           pg_catalog.has_database_privilege('public', pg_catalog.current_database(), 'TEMP') as temp,
           pg_catalog.has_database_privilege('public', pg_catalog.current_database(), 'CREATE') as make`;
  const rights = [row.temp ? 'TEMPORARY' : '', row.make ? 'CREATE' : ''].filter(Boolean);
  if (rights.length === 0) return '';
  return `; the owner of the database runs there: REVOKE ${rights.join(', ')} ON DATABASE ${row.db} FROM PUBLIC`;
}

// ---------- --revoke and --give-back ----------

const ORDER = [
  'the order: first every staff host, the staff project with its cron route included, gets OPS_* and',
  'this build; then, 24 hours after the last of them worked as erp_admin, --revoke. They keep OPS_*',
  'until all databases are in state B, and only then does ADMIN_TENANT_* leave the staff project: a',
  'host without OPS_* works as erp_admin every minute, and the revoke would never pass.',
];

const HELP = [
  USAGE,
  '',
  '--state      which role holds the staff rights in each tenant database: A erp_admin, B erp_ops',
  '--check      the same, and everything that is wrong with the rights; exits 1 in state A too',
  '--revoke     takes erp_admin its rights in one database or in all (state A to B), the standby of a',
  '             pair first, and refuses while any host may still need them; with --dry-run it changes',
  '             nothing and says what holds, what lacks and which rights would go',
  '--give-back  gives erp_admin its rights back in one database (state B to A), asking no evidence',
  '',
  ...ORDER,
  '',
  'No pnpm db:migrate changes the state of a hosted database, whichever flag it has. With --all and',
  '--database it names the state of each, and one in state B whose erp_ops is not safe, or whose state',
  'cannot be read, is a failed one: a release stops there.',
];

/** What would go, one line for each kind, schema and set of rights, with every object. */
function goesLines(goes) {
  const objects = new Map();
  for (const { kind, object, right } of goes) {
    const key = JSON.stringify([kind, object]);
    objects.set(key, [...(objects.get(key) ?? []), right]);
  }
  const groups = new Map();
  for (const [key, rights] of objects) {
    const [kind, object] = JSON.parse(key);
    const at = kind === 'default' || kind === 'schema' ? -1 : object.indexOf('.');
    const where = at < 0 ? '' : ` in schema ${object.slice(0, at)}`;
    const head = `${rights.sort().join(', ')} on ${kind}${where}`;
    groups.set(head, [...(groups.get(head) ?? []), object.slice(at + 1)]);
  }
  return [...groups].map(([head, names]) => `would go: ${head}: ${names.join('; ')}`);
}

/**
 * Whether PostgreSQL itself refused, so that the transaction is undone. A connection that is lost (or
 * ended by the server) may have been lost after its commit.
 */
const undone = (e) => /^(?!08|57P)[0-9A-Z]{5}$/.test(codeOf(e));

/** The text of an error a line may show: a refusal's own, else a code. */
const reasonOf = (e) => {
  if (e instanceof ReachRefusedError) return e.message;
  return undone(e)
    ? `it failed (${codeOf(e)}); nothing was changed there`
    : `the connection was lost (${codeOf(e)}), and whether it was changed is not known: --state says it`;
};
/** `{ error }`, and `unsure` when nobody knows whether the change was made. */
const failed = (e) => ({
  error: reasonOf(e),
  unsure: !(e instanceof ReachRefusedError) && !undone(e),
});

const administratorsLine = (names) =>
  `${names.map(shown).join(', ')} manage${names.length === 1 ? 's' : ''} the role erp_ops and can ` +
  'take it at any time (told, no failure)';

/** Flips one side; `{ error }` with the reason, or the answer of `flipToOps`. */
const flipSide = (url, id, log) =>
  migratorDb(url, async (sql) => {
    try {
      return await flipToOps(sql, id, { log });
    } catch (e) {
      const { error, unsure } = failed(e);
      return { error: `${error}${await ownersStatement(sql, error).catch(() => '')}`, unsure };
    }
  });

/** As `withDb`, on the connection the changes of the state are made for (`connect` of migrate.ts). */
async function migratorDb(url, work) {
  const sql = connect(url);
  try {
    return await work(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** `--revoke` of one database; answers whether it is in state B on every side (or would be). */
async function revokeOne(target, ctx) {
  const say = (line) => ctx.out(`${ctx.name} ${target.id}: ${line}`);
  const refuse = (...reasons) => {
    for (const reason of reasons) say(`refused: ${reason}`);
    return false;
  };
  if (target.problem) return refuse(target.problem);
  const sides = await sidesOf(target, ctx.pairs);
  if (sides.refused) return refuse(sides.refused);
  const { primary, standby } = sides;
  // The standby first: a stop between the two leaves the side that serves as it was.
  const all = [
    ...(standby ? [{ ...standby, label: 'the standby' }] : []),
    { ...primary, label: standby ? 'the primary' : '' },
  ];
  const of = (side, line) => (side.label ? `${side.label}: ${line}` : line);
  for (const side of all) {
    const lacks =
      side.state === null
        ? 1
        : (await withDb(side.url, (sql) => answers(missingFiles(sql)))).length;
    if (lacks > 0) return refuse(of(side, 'migrate it with this build first'));
    // Also of a side in state B, which nothing below would ask: it may be another database's.
    if (side.own !== target.id) {
      const says = side.own === null ? 'none yet' : shown(side.own);
      return refuse(
        of(side, `this database says it is ${says}, not ${target.id}: nothing was changed`),
      );
    }
  }
  const open = all.filter((side) => side.state !== 'B');
  if (open.length === 0) {
    say('done already: state B');
    return true;
  }

  const lacks = [];
  // Of a pair both are tried before either is changed; so is every one of a dry run.
  if (ctx.dryRun || all.length > 1) {
    for (const side of open) {
      const found = await migratorDb(side.url, async (sql) => {
        const rehearsed = await rehearseFlip(sql, target.id, { log: say });
        const { refusal } = rehearsed;
        return { ...rehearsed, owner: refusal ? await ownersStatement(sql, refusal) : '' };
      });
      for (const line of found.stays) lacks.push(of(side, `${line}, which no revoke takes`));
      if (found.refusal && found.stays.length === 0) {
        lacks.push(of(side, `${found.refusal}${found.owner}`));
      }
      if (!ctx.dryRun) continue;
      if (found.administrators.length > 0) say(of(side, administratorsLine(found.administrators)));
      for (const line of goesLines(found.goes)) say(of(side, line));
    }
  }
  // The primary in state B has lost them already: its standby only follows, whatever the evidence.
  let asked = false;
  if (primary.state !== 'B') {
    const platform = await ctx.platform();
    if (platform.refused) return refuse(...lacks, platform.refused);
    const evidence = await withDb(platform.url, (sql) => answers(readEvidence(sql, target.id)));
    if (evidence.uses === null) {
      return refuse(
        ...lacks,
        'the platform database has no platform.staff_reach_use: migrate it with this build first',
      );
    }
    const live = await withDb(primary.url, (sql) => answers(readLive(sql)));
    const judged = judge(target, evidence, live);
    if (ctx.dryRun) {
      for (const line of judged.holds) say(`holds: ${line}`);
      for (const host of evidence.hosts) {
        const when = host.minutes === null ? '' : `, ${minutes(host.minutes)} ago`;
        const what =
          host.role === null ? 'says nothing of this database' : `reaches it as ${host.role}`;
        say(
          `host ${shown(host.name)}: build ${host.build ? shown(host.build) : 'none'}, ${what}` +
            `${host.why ? ` (${host.why})` : ''}${when}`,
        );
      }
      for (const w of live.workers) {
        say(
          `live ${w.kind} worker: build ${w.build ? shown(w.build) : 'none'}, seen ${w.seconds} s ago`,
        );
      }
    }
    if (live.adminSessions > 0) {
      say(
        `open sessions of erp_admin here now: ${live.adminSessions} (the health check opens some)`,
      );
    }
    asked = judged.lacks.length > 0;
    lacks.push(...judged.lacks);
  }
  if (ctx.dryRun) {
    for (const lack of lacks) say(`lacks: ${lack}`);
    say(
      lacks.length === 0
        ? '--revoke would pass; nothing was changed'
        : '--revoke would refuse; nothing was changed',
    );
  } else if (lacks.length > 0) refuse(...lacks);
  if (asked) ctx.order = true;
  if (lacks.length > 0) return false;
  if (ctx.dryRun) return true;

  for (const side of open) {
    const done = await flipSide(side.url, target.id, say);
    if (done.error) {
      refuse(of(side, done.error));
      if (side !== open[0]) {
        say(
          `its standby is in state B now and the primary ${done.unsure ? 'may not be' : 'is not'}: run --revoke ${target.id} again, or --give-back ${target.id}`,
        );
      }
      return false;
    }
    if (done.administrators.length > 0) say(of(side, administratorsLine(done.administrators)));
    say(
      of(
        side,
        done.changed
          ? 'state B now: erp_ops holds the rights, and erp_admin none'
          : 'done already: state B',
      ),
    );
  }
  return true;
}

async function runRevoke({ id, dryRun }, { name, env, pairs, out }) {
  let platform;
  const ctx = {
    name,
    pairs,
    out,
    dryRun,
    order: false,
    platform: () => (platform ??= platformOf(env, pairs)),
  };
  // The registry is read where the evidence is: on the side that serves.
  const serving = pairs.length > 0 ? await ctx.platform() : {};
  const at = serving.url ? { ...env, MIGRATOR_PLATFORM_DATABASE_URL: serving.url } : env;
  const targets = id === 'all' ? await staffDatabases(at) : [await oneDatabase(id, at)];
  const left = id === 'all' ? await outOfService(at, targets) : [];
  for (const { id: other, kind, state } of left) {
    out(
      `${name} ${other}: left out (${kind}, ${state}): no host works there; revoke it once it is in service`,
    );
  }
  if (targets[0] === null) {
    out(`${name} ${id}: refused: neither the environment nor the registry has this database`);
    return 1;
  }
  let code = 0;
  for (const target of targets) {
    let ok = false;
    try {
      ok = await revokeOne(target, ctx);
    } catch (e) {
      out(`${name} ${target.id}: refused: it does not answer as it has to (${codeOf(e)})`);
    }
    if (!ok) code = 1;
  }
  if (ctx.order) for (const line of ORDER) out(line);
  return code;
}

async function runGiveBack({ id }, { name, env, pairs, out }) {
  const say = (line) => out(`${name} ${id}: ${line}`);
  const pair = pairs.find((p) => pairDatabaseId(p.name) === id);
  let sides;
  if (pair) {
    const [a, b] = await Promise.all([sideOf(pair.primaryUrl), sideOf(pair.standbyUrl)]);
    sides = orient(pair, a, b);
    // The way back must be open while the standby is gone, and before the pair was ever set up.
    if (sides.serves) sides = { primary: sides.serves, unread: a.error ?? b.error };
    else if (sides.unset) sides = sides.unset;
  } else {
    // The registry of the side that serves: after a switch the variables may name one that is gone.
    const serving = pairs.length > 0 ? await platformOf(env, pairs) : {};
    const platformUrl = serving.url ?? serving.serves;
    const at = platformUrl ? { ...env, MIGRATOR_PLATFORM_DATABASE_URL: platformUrl } : env;
    const target = await oneDatabase(id, at);
    if (target === null || target.problem) {
      say(
        `refused: ${target?.problem ?? 'neither the environment nor the registry has this database'}`,
      );
      return 1;
    }
    sides = await sidesOf(target, pairs);
    if (sides.hasStandby) sides = { primary: sides.hasStandby, unnamed: true };
  }
  if (sides.refused) {
    say(`refused: ${sides.refused}`);
    return 1;
  }
  // The primary first: a stop between the two leaves the pair a stopped --revoke leaves.
  for (const [label, side] of [
    ['the primary', sides.primary],
    ['the standby', sides.standby],
  ]) {
    if (!side) continue;
    const of = (line) => (sides.standby ? `${label}: ${line}` : line);
    const done = await migratorDb(side.url, (sql) => giveBack(sql, id, { log: say }).catch(failed));
    if (done.error) {
      say(`refused: ${of(done.error)}`);
      if (side === sides.standby)
        say(
          `its primary is in state A, and its standby ${done.unsure ? 'may not be' : 'is not'}: run --give-back ${id} again`,
        );
      return 1;
    }
    say(of(done.changed ? 'state A now: erp_admin has its rights again' : 'done already: state A'));
  }
  if (sides.unread) {
    say(
      `its standby did not answer (${sides.unread}) and may still be in state B: run --give-back ${id} again`,
    );
    return 1;
  }
  if (sides.unnamed) {
    say('its standby is still in state B, as far as it was: set STANDBY_URLS and run this again');
    return 1;
  }
  return 0;
}

/** The databases `--state` and `--check` read: of a named target its own, else `staffDatabases`. */
async function readable(target, env) {
  if (target === undefined) {
    const all = registryEnv(undefined, env);
    try {
      return { ...loadDbEnv('migrator', all), databases: await staffDatabases(all) };
    } catch (e) {
      if (!(e instanceof DatabasesError)) throw e;
      return { ...ofEnvironment(all), registry: e.message };
    }
  }
  return ofEnvironment(commandEnv(target, env));
}

function ofEnvironment(env) {
  const { platformUrl, tenantUrls } = loadDbEnv('migrator', env);
  const databases = Object.entries(tenantUrls).map(([id, url]) => ({ id, url, sealed: false }));
  return { platformUrl, tenantUrls, databases };
}

/** `--state` and `--check`. */
async function runLook({ command, target }, env, out) {
  const { platformUrl, tenantUrls, databases, registry } = await readable(target, env);
  const name = targetName(target, env);
  const pairs = pairsOf(target, env);
  let code = 0;
  /** A look at one database; what it cannot answer is a line, but of a named target an error. */
  const look = async (id, work) => {
    try {
      return await answers(work());
    } catch (e) {
      if (target !== undefined) throw e;
      out(`${name} ${id}: not read (${codeOf(e)})`);
      code = 1;
      return undefined;
    }
  };
  const states = [];
  const read = [];
  for (const { id, url, sealed, problem } of databases) {
    if (problem) {
      out(`${name} ${id}: not read (${problem})`);
      code = 1;
      continue;
    }
    const own = target === undefined ? await look(id, () => withDb(url, ownDatabaseId)) : id;
    if (own === undefined) continue;
    // One of the environment that has no id yet was never migrated, and its state says so.
    if (own !== id && (sealed || own !== null)) {
      const says = own === null ? 'none yet' : shown(own);
      out(`${name} ${id}: not read (its address leads to a database that says it is ${says})`);
      code = 1;
      continue;
    }
    const answer = await look(id, () => reachStates(name, { [id]: url }));
    if (!answer) continue;
    out(answer[0].line);
    states.push(answer[0].state);
    read.push([id, url]);
  }
  const check = command === 'check';
  if (pairs.length > 0 && (await standbyLines(name, pairs, { check, out })) !== 0) code = 1;
  let unlike = false;
  for (const pair of await pairStates(pairs, { timeoutMs: ANSWER_MS })) {
    // A side that could not be read has its own line above.
    const problem = pair.primary.error || pair.standby.error ? null : pairProblem(pair);
    if (!problem) continue;
    unlike = true;
    out(`${name} ${pair.id}: ${problem}`);
  }
  if (registry) {
    out(`${name} registry: not read (${registry})`);
    code = 1;
  }
  if (!check) return code;

  if (unlike || states.some((state) => state !== 'B')) code = 1;
  if (!Object.values(tenantUrls).includes(platformUrl)) read.push(['platform', platformUrl]);
  for (const [id, url] of read) {
    const found = await look(id, () =>
      migratorDb(url, async (sql) => ({
        lines: await checkLines(sql),
        named: id === 'platform' ? [] : await namedSinceLines(sql),
      })),
    );
    if (!found) continue;
    if (found.lines.length > 0) code = 1;
    for (const line of [...found.lines, ...found.named]) out(`${name} ${id}: ${line}`);
  }
  return code;
}

/** What a message may say: that of an error of our own, of any other the code alone. */
function messageOf(e) {
  const own = e instanceof StandbyError || typeof e?.code !== 'string' || e.code.startsWith('ERR_');
  return own && e instanceof Error ? e.message : codeOf(e);
}

/** Runs the command; resolves to its exit code. `io` takes the lines; `env` the process env. */
export async function main(argv, io = {}, env = process.env) {
  const out = io.out ?? ((line) => console.log(line));
  const err = io.err ?? ((line) => console.error(line));
  try {
    const args = parseOpsReachArgs(argv);
    if (args.command === 'help') {
      for (const line of HELP) out(line);
      return 0;
    }
    if (args.command === 'state' || args.command === 'check') return await runLook(args, env, out);
    const clean = standbyCleaner(env);
    const ctx = {
      name: targetName(args.target, env),
      env: registryEnv(args.target, env),
      pairs: pairsOf(args.target, env),
      out: (line) => out(clean(line)),
    };
    return await (args.command === 'revoke' ? runRevoke(args, ctx) : runGiveBack(args, ctx));
  } catch (e) {
    err(`db:ops-reach: ${standbyCleaner(env)(messageOf(e))}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
