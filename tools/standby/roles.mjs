// The roles logical replication needs (docs/design/part-31.md 2.3): `checkRoles(config)` reads, for
// each pair, the attributes of `erp_replicator` and `erp_migrator` on the primary and of
// `erp_replicator` on the standby, and returns every missing item as `<pair> <side> <role>:
// <attribute>`. The tool creates no role: locally the private clusters make them
// (tools/standby/pg-local.mjs), at a host the owner's admin role does. `pnpm standby:check` prints
// every missing item and exits 1, or prints `standby:check ok <pair>` for each pair. Like the
// backup's role check (`assertCanReadAll` of tools/backup/run.mjs) every message goes through the
// cleaner of the loaded configuration, so no URL or password is printed (KSB5).
// It also fails while a switch-over would leave a region behind (part 31 2.20): the primary's
// `platform.regions` or `platform.tenants` say a region is in use, but the variable of its optional
// target (tools/standby/targets.json) or the key of its database credentials is not in the
// operator's shell (`regionItems`).
//
// With `--registry` (or `--region`) the pairs of the registry are checked as well, and for each of
// them the sealed credentials of its standby are proven by a login (`checkStandbyLogins`) and its roles
// are judged as the gate of the registry judges them (`standbyRoleItems`); a `dispatch` credential that
// the registry has and the standby lacks is an item too, because no jobs would run after a switch.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { credentialUrlProblem, standbyRoleProblems } from '../../packages/db/src/registry-write.ts';
import { checkOptions } from '../backup/args.mjs';
import { pgEnv } from '../backup/pg.mjs';
import { closeDb, connectDb, withDeadline } from './connect.mjs';
import { commandConfig, noStandby, takeRegistryArgs } from './registry.mjs';
import { cleanError, StandbyError, shownArg, standbyCleaner } from './secrets.mjs';
import { readTargets } from './targets.mjs';

export { closeDb, connectDb, withDeadline };

/**
 * What each side needs, by role. A membership counts when the role has the privileges of the
 * group without `SET ROLE` (`pg_has_role(..., 'USAGE')`), which is how PostgreSQL checks
 * `pg_read_all_data`, `pg_create_subscription` and `pg_signal_backend` when they are used.
 */
export const ROLE_REQUIREMENTS = Object.freeze({
  primary: {
    erp_replicator: {
      login: true,
      replication: true,
      bypassrls: true,
      memberOf: ['pg_read_all_data'],
    },
    erp_migrator: { memberOf: ['pg_signal_backend'] },
  },
  standby: {
    erp_replicator: {
      login: true,
      bypassrls: true,
      memberOf: ['pg_create_subscription', 'pg_read_all_data', 'pg_write_all_data', 'pg_monitor'],
      createOnDatabase: true,
    },
  },
});

/**
 * The missing items of one side, from the rows of `readRoles`: `<pair> <side> <role>: <attribute>`
 * in the order of ROLE_REQUIREMENTS. A role that does not exist is one item, `does not exist`.
 * Pure, so the wording is tested without a server.
 */
export function missingItems(pair, side, rows) {
  const needs = ROLE_REQUIREMENTS[side];
  if (!needs) throw new Error(`unknown side "${side}"`);
  const byRole = new Map(rows.map((r) => [r.role, r]));
  const out = [];
  for (const [role, need] of Object.entries(needs)) {
    const item = (attribute) => out.push(`${pair} ${side} ${role}: ${attribute}`);
    const row = byRole.get(role);
    if (!row?.exists) {
      item('does not exist');
      continue;
    }
    if (need.login && !row.login) item('LOGIN');
    if (need.replication && !row.replication) item('REPLICATION');
    if (need.bypassrls && !row.bypassrls) item('BYPASSRLS');
    const memberOf = new Set(row.memberOf ?? []);
    for (const group of need.memberOf ?? []) {
      if (!memberOf.has(group)) item(`member of ${group}`);
    }
    if (need.createOnDatabase && !row.createOnDatabase) item('CREATE on the database');
  }
  return out;
}

/** The rows `missingItems` reads, for the roles of `side`, from the database of `sql`. */
export async function readRoles(sql, side) {
  const needs = ROLE_REQUIREMENTS[side];
  const names = Object.keys(needs);
  const groups = [...new Set(Object.values(needs).flatMap((n) => n.memberOf ?? []))];
  const rows = await sql`
    select n.name as role,
           r.oid is not null as exists,
           coalesce(r.rolcanlogin, false) as login,
           coalesce(r.rolreplication, false) as replication,
           coalesce(r.rolbypassrls, false) as bypassrls,
           case when r.oid is null then '{}'::pg_catalog.text[]
                else array(select g.rolname::pg_catalog.text from pg_catalog.pg_roles g
                            where g.rolname = any(${groups}::pg_catalog.text[])
                              and pg_catalog.pg_has_role(r.oid, g.oid, 'USAGE')
                            order by g.rolname) end as "memberOf",
           case when r.oid is null then false
                else pg_catalog.has_database_privilege(r.oid, pg_catalog.current_database(), 'CREATE')
           end as "createOnDatabase"
      from pg_catalog.unnest(${names}::pg_catalog.text[]) as n(name)
      left join pg_catalog.pg_roles r on r.rolname = n.name`;
  return rows.map((r) => ({ ...r }));
}

/**
 * The item of a side whose database erp_migrator does not own: on either side the fence and the
 * opening grant and revoke `CONNECT`, which PostgreSQL answers with a warning only, and no change,
 * when the role is not the owner (at Neon the project's owner role is, until it is changed).
 */
async function ownerItems(pairName, side, sql) {
  const [row] = await sql`
    select pg_catalog.pg_has_role(r.oid, d.datdba, 'USAGE') as owns
      from pg_catalog.pg_database d, pg_catalog.pg_roles r
     where d.datname = pg_catalog.current_database() and r.rolname = 'erp_migrator'`;
  return row?.owns === false ? [`${pairName} ${side} erp_migrator: owner of the database`] : [];
}

async function sideItems(pairName, side, url, clean) {
  const sql = connectDb(url, 'erp-standby-check');
  try {
    const missing = missingItems(pairName, side, await readRoles(sql, side));
    return [...missing, ...(await ownerItems(pairName, side, sql))];
  } catch (e) {
    return [`${pairName} ${side}: not reachable or not readable (${cleanError(e, clean).message})`];
  } finally {
    await closeDb(sql);
  }
}

/**
 * The missing items of one pair: the primary read as erp_migrator (`primaryUrl`), the standby as
 * erp_migrator (`standbyUrl`). A side that cannot be read is one item naming the side.
 */
export async function checkPairRoles(pair, clean = standbyCleaner()) {
  const [primary, standby] = await Promise.all([
    sideItems(pair.name, 'primary', pair.primaryUrl, clean),
    sideItems(pair.name, 'standby', pair.standbyUrl, clean),
  ]);
  return [...primary, ...standby];
}

/** Every missing item of every pair of `config` (empty when all is in place). */
export async function checkRoles(config) {
  const clean = config.clean ?? standbyCleaner();
  const out = [];
  for (const pair of config.pairs) out.push(...(await checkPairRoles(pair, clean)));
  return out;
}

const NO_TENANT = '00000000-0000-0000-0000-000000000000';

/**
 * The own id of the database of `sql` for an application role, which may not read `hosting.settings`:
 * `hosting.enter`, asked for a read under an id no database has, names the own one in its refusal.
 * Null when the database holds none.
 */
async function ownIdOf(sql) {
  try {
    await sql`select hosting.enter(${NO_TENANT}::pg_catalog.uuid, '', false)`;
    return null;
  } catch (e) {
    if (e?.message === 'DATABASE_MISMATCH' && typeof e.detail === 'string') return e.detail;
    throw e;
  }
}

/** The roles that may ask `hosting.enter`; of any other the swap proves which database it reaches. */
const LOGINS_WITH_ID = ['client', 'admin'];

/** Why `written`, the parts of a login's URL, names another database than the standby's, or null. */
const namesSameDatabase = (written, pair) =>
  written.PGDATABASE === pgEnv(pair.standbyUrl).PGDATABASE
    ? null
    : 'its credential names another database than that of erp_migrator';

/** Why the sealed URL of `login` is wrong for the standby of `pair`, or null; `opened` as below. */
async function loginProblem(pair, { role, url, problem }, clean, opened) {
  if (problem !== undefined) return problem;
  // Read from the URL first: a closed standby refuses both application roles alike, so the URL of
  // the other role would pass there for the right one.
  let written;
  try {
    written = pgEnv(url);
  } catch {
    return 'its credential is not a database URL';
  }
  // Before anything is sent to a server whose certificate nobody would check.
  const rule = credentialUrlProblem(url);
  if (rule !== null) return `its credential ${rule}`;
  if (written.PGUSER !== `erp_${role}`) return 'its credential logs in as another role';
  const sql = connectDb(url, 'erp-standby-check');
  try {
    const [{ user }] = await sql`select current_user::pg_catalog.text as user`;
    if (user !== `erp_${role}`) return 'its credential logs in as another role';
    if (!LOGINS_WITH_ID.includes(role)) return namesSameDatabase(written, pair);
    const own = await ownIdOf(sql);
    if (own === pair.databaseId) return null;
    return own === null
      ? 'its credential reaches a database that holds no id of its own'
      : `its credential reaches the database ${own}`;
  } catch (e) {
    // The server checks the password before the right to connect, which a closed standby gives to
    // no application role: this refusal proves the host and the password, and that the database is
    // there; which one it is, only its name tells.
    if (!opened && e?.code === '42501' && e.severity === 'FATAL') {
      return namesSameDatabase(written, pair);
    }
    return `its credential does not log in (${cleanError(e, clean).message})`;
  } finally {
    await closeDb(sql);
  }
}

/**
 * Proves by a login the sealed credentials of a registered standby that nobody uses before a switch: `pair.logins` (`loadRegistryConfig` with `logins`) holds `{ role, url }`,
 * or `{ role, problem }` for one that is missing or does not open. Returns the wrong ones as items
 * like those of `checkPairRoles`; none for a pair of the environment, which has no sealed credential.
 * With `opened` the side was opened as the primary: there a refused `CONNECT` is a wrong item too, and
 * only the database's own id proves a login.
 */
export async function checkStandbyLogins(pair, clean = standbyCleaner(), { opened = false } = {}) {
  const problems = await Promise.all(
    (pair.logins ?? []).map(async (login) => {
      const problem = await loginProblem(pair, login, clean, opened);
      return problem === null ? [] : [`${pair.name} standby erp_${login.role}: ${problem}`];
    }),
  );
  return problems.flat();
}

/**
 * What the gate of the registry would say of the login roles at the closed standby of a registered
 * `pair`, read from its catalog over `sql`, the migrator's connection there (`standbyRoleProblems`), as
 * items: a closed standby cannot be asked by a login of the application roles, and a switch must not
 * find out after it has opened it. None for a pair of the environment.
 */
export async function standbyRoleItems(pair, sql) {
  if (pair.logins === undefined) return [];
  // One whose credential is missing or does not open is an item of `checkStandbyLogins` already.
  const stored = pair.logins.filter((l) => l.problem === undefined).map((l) => l.role);
  const problems = await standbyRoleProblems(sql, ['migrator', 'replicator', ...stored]);
  return problems.map(
    ({ role, problem }) => `${pair.name} standby erp_${role}: its credential ${problem}`,
  );
}

/** `standbyRoleItems` on a connection of its own; a standby that cannot be read is an item too. */
async function readStandbyRoles(pair, clean) {
  if (pair.logins === undefined) return [];
  const sql = connectDb(pair.standbyUrl, 'erp-standby-check');
  try {
    return await standbyRoleItems(pair, sql);
  } catch (e) {
    const { message } = cleanError(e, clean);
    return [`${pair.name} standby: its login roles could not be read (${message})`];
  } finally {
    await closeDb(sql);
  }
}

/**
 * What a switch-over of `env` would miss for the regions of the `optional` targets that have a project
 * of their own (not the job workers, whose region has other targets), one item each:
 * the target's `project` variable when its region is open or has tenants, and DATABASE_SECRET_KEYS
 * when it has tenants (`feed:reset` of the stage `after` opens their databases' credentials with it).
 * `sql` reads the platform database as erp_migrator; tenants of a region another one serves (`ca`)
 * count for the serving one. A database without `platform.regions` has no region to miss.
 */
export async function regionItems(sql, { targets, env }) {
  const isSet = (name) => typeof env[name] === 'string' && env[name].trim() !== '';
  const optional = targets.filter((t) => t.optional && t.project && t.region);
  if (optional.length === 0) return [];
  const [table] = await sql`select pg_catalog.to_regclass('platform.regions') is not null as there`;
  if (!table?.there) return [];
  const out = [];
  for (const { region, project } of optional) {
    const [row] = await sql`
      select coalesce(bool_or(r.open), false) as open,
             coalesce(bool_or(exists (select 1 from platform.tenants t where t.region = r.id)), false)
               as tenants
        from platform.regions r
       where r.serving_region = ${region}`;
    if (!isSet(project) && (row.open || row.tenants)) {
      out.push(`${project} is not set, but region ${region} is open or has tenants`);
    }
    if (!isSet('DATABASE_SECRET_KEYS') && row.tenants) {
      out.push(`DATABASE_SECRET_KEYS is not set, but region ${region} has tenants`);
    }
  }
  return out;
}

/** `regionItems` of the primary platform database at `url` (`main` when both are one database). */
async function platformRegionItems(url, { env, clean }) {
  const sql = connectDb(url, 'erp-standby-check');
  try {
    return await regionItems(sql, { targets: readTargets(), env });
  } catch (e) {
    return [`the regions of the primary could not be read (${cleanError(e, clean).message})`];
  } finally {
    await closeDb(sql);
  }
}

export const CHECK_USAGE =
  'pnpm standby:check [--registry] [--region <region>] (without them it reads STANDBY_URLS and the migrator database variables)';

/**
 * `pnpm standby:check`: 0 when every pair has its roles (and, of the registry, its logins) and no region
 * would be left behind, 1 otherwise, 2 for an unknown option. `load` replaces `commandConfig` and
 * `pairItems` `checkPairRoles` in tests.
 */
export async function runCheck({
  argv = [],
  env = process.env,
  log = console.log,
  load = commandConfig,
  pairItems = checkPairRoles,
} = {}) {
  let clean = standbyCleaner(env);
  const from = takeRegistryArgs(argv, CHECK_USAGE, log);
  if (!from) return 2;
  if (!checkOptions(from.rest.map(shownArg), [], CHECK_USAGE, log)) return 2;
  try {
    const config = await load(env, { ...from.selection, logins: true });
    clean = config.clean;
    if (config.pairs.length === 0) {
      log(`standby:check: ${noStandby(config)}`);
      return 1;
    }
    let failed = false;
    let platformRead = true;
    // Of the environment the first pair is the platform database's: `platform`, or `main` when both are
    // one database. With the registry it is the side that was read, whichever pairs the region has.
    const [first] = config.pairs;
    const platformUrl = config.platform?.url ?? first.primaryUrl;
    for (const pair of config.pairs) {
      const items = (
        await Promise.all([
          pairItems(pair, clean),
          checkStandbyLogins(pair, clean),
          readStandbyRoles(pair, clean),
        ])
      ).flat();
      if (
        pair === first &&
        platformUrl === first.primaryUrl &&
        items.some((i) => i.startsWith(`${pair.name} primary: not reachable`))
      ) {
        platformRead = false;
      }
      if (items.length === 0) {
        log(`standby:check ok ${pair.name}`);
        continue;
      }
      failed = true;
      for (const item of items) log(clean(item));
    }
    // A primary that does not answer is named above already.
    const missing = platformRead ? await platformRegionItems(platformUrl, { env, clean }) : [];
    for (const item of missing) {
      failed = true;
      log(clean(item));
    }
    return failed ? 1 : 0;
  } catch (e) {
    log(`standby:check failed: ${cleanError(e, clean).message}`);
    return 1;
  }
}

/** A refusal of `standby:init` because roles are missing; the message lists every item. */
export class StandbyRoleError extends StandbyError {
  constructor(items) {
    super(
      'ROLES',
      `roles are missing or could not be read (pnpm standby:check lists them):\n${items.join('\n')}`,
    );
    this.name = 'StandbyRoleError';
    this.items = items;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exit(await runCheck({ argv: process.argv.slice(2) }));
}
