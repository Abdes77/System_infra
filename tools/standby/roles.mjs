// The roles logical replication needs (docs/design/part-31.md 2.3): `checkRoles(config)` reads, for
// each pair, the attributes of `erp_replicator` and `erp_migrator` on the primary and of
// `erp_replicator` on the standby, and returns every missing item as `<pair> <side> <role>:
// <attribute>`. The tool creates no role: locally the private clusters make them
// (tools/standby/pg-local.mjs), at a host the owner's admin role does. `pnpm standby:check` prints
// every missing item and exits 1, or prints `standby:check ok <pair>` for each pair. Like the
// backup's role check (`assertCanReadAll` of tools/backup/run.mjs) every message goes through the
// cleaner of the standby's environment, so no URL or password is printed (KSB5).
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import postgres from 'postgres';
import { checkOptions } from '../backup/args.mjs';
import { loadStandbyConfig } from './config.mjs';
import { cleanError, StandbyError, shownArg, standbyCleaner } from './secrets.mjs';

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

/**
 * A connection of the standby commands: one at a time, no prepared statements (a host's pooler
 * is refused by the configuration, but the statements here are mostly one-off), no notices.
 * The connect timeout is the URL's `connect_timeout` when it has one.
 */
export function connectDb(url, application = 'erp-standby') {
  return postgres(url, {
    max: 1,
    max_lifetime: null,
    idle_timeout: 0,
    prepare: false,
    onnotice: () => {},
    connection: { application_name: application },
  });
}

/** Ends a connection without waiting long and without letting an error of the end escape. */
export async function closeDb(sql) {
  await sql.end({ timeout: 1 }).catch(() => {});
}

/** Runs `run()`; after `ms` it calls `abort()` and rejects. */
export async function withDeadline(ms, label, run, abort) {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      Promise.resolve(abort?.()).catch(() => {});
      reject(new StandbyError('TIMEOUT', `${label} did not finish within ${ms / 1000} s`));
    }, ms);
  });
  try {
    return await Promise.race([run(), deadline]);
  } finally {
    clearTimeout(timer);
  }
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

export const CHECK_USAGE =
  'pnpm standby:check (no options: it reads STANDBY_URLS and the migrator database variables)';

/** `pnpm standby:check`: 0 when every pair has its roles, 1 otherwise, 2 for an unknown option. */
export async function runCheck({ argv = [], env = process.env, log = console.log } = {}) {
  const clean = standbyCleaner(env);
  if (!checkOptions(argv.map(shownArg), [], CHECK_USAGE, log)) return 2;
  try {
    const config = loadStandbyConfig(env);
    if (config.pairs.length === 0) {
      log('standby:check: no standby is configured (STANDBY_URLS is empty)');
      return 1;
    }
    let failed = false;
    for (const pair of config.pairs) {
      const items = await checkPairRoles(pair, config.clean);
      if (items.length === 0) {
        log(`standby:check ok ${pair.name}`);
        continue;
      }
      failed = true;
      for (const item of items) log(clean(item));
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
