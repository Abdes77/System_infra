// pnpm portal:end-links --database <id> [--confirm <host>/<database> --staff <email>]
// Ends every open public link of the portal in one tenant database, for every workspace that lives in
// it (finding T20D-F10; docs/RUNBOOK.md, "Restore a backup or a point in time", "Switch to the
// standby (lost region)", "Come back at another host from the nightly copy"). A database that went back
// to an earlier moment holds links as they were then: one revoked since, because its address leaked
// say, would open again. Nothing runs this by itself.
//
// `--database` is the id of the tenant database (`main`, ...). Its address and that of the platform
// database come from MIGRATOR_TENANT_DATABASE_URL (`_<ID>`) and MIGRATOR_PLATFORM_DATABASE_URL alone:
// no other variable, no local default and no registry stands in for them. Without `--confirm` it
// only counts, and prints the `<host>/<database>` to confirm. With it, it writes only when that is
// the database it is about to change.
//
// One transaction a workspace, as erp_migrator through `commitChange`: its links end, and one audit row
// names their number and the staff member. A workspace without an open link gets no row. A run that was
// cut off is simply run again: what it ended stays ended, the rest follows. A closed workspace has its
// links ended too: it may open again. Each workspace is written under its lock against a move to
// another database (packages/db/src/move-guard.ts). One in the window of a move (`read_only`,
// `verifying`, `switching`) is refused, because what is written there then may not come along; one
// that is only being copied has its links ended, and the move takes that along. One that is refused or
// fails is named and counts as failed, the others go on. Exit 0 when no open link is left (or
// when it only counted), 1 when a workspace failed or the command line is wrong. No address with its
// password is ever printed.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { newId } from '../../packages/db/src/id.ts';
import { commitChange } from '../../packages/db/src/index.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { WINDOW_STATES, withToolLocks } from '../../packages/db/src/move-guard.ts';
import { tenantDbFor } from '../../packages/db/src/tenant-db.ts';
import { openLinks, revokeOpenLinks } from '../../packages/server-admin/src/restore/links.ts';

const USAGE =
  'usage: pnpm portal:end-links --database <id> [--confirm <host>/<database> --staff <email>]';
const PLATFORM = 'MIGRATOR_PLATFORM_DATABASE_URL';

/** Reads the command line; throws with the reason on anything it does not know. */
export function readArgs(argv) {
  const { values } = parseArgs({
    args: argv.filter((a) => a !== '--'),
    options: {
      database: { type: 'string' },
      confirm: { type: 'string' },
      staff: { type: 'string' },
    },
    strict: true,
  });
  const { database, confirm, staff } = values;
  if (!database || !/^[a-z0-9_]+$/i.test(database)) throw new Error(USAGE);
  if ((confirm === undefined) !== (staff === undefined)) {
    throw new Error(`--confirm and --staff go together; ${USAGE}`);
  }
  return { database: database.toLowerCase(), confirm, staff };
}

/** The variable that holds the address of a tenant database. */
const variableOf = (database) =>
  database === 'main'
    ? 'MIGRATOR_TENANT_DATABASE_URL'
    : `MIGRATOR_TENANT_DATABASE_URL_${database.toUpperCase()}`;

function addressIn(env, name) {
  const url = String(env[name] ?? '').trim();
  if (url === '') throw new Error(`${name} is not set`);
  return url;
}

/** `<host>/<database>` of an address: what tells two copies apart, without a name or a password. */
export function placeOf(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('a database URL is not a valid URL');
  }
  return `${parsed.host}${parsed.pathname}`;
}

/** Nothing to end: the transaction leaves no row. */
class NoneOpen extends Error {}

/** Ends the links of one workspace; answers how many. */
async function endOf(db, staffId, runId) {
  try {
    return await commitChange(db, {
      actor: { userId: null, staffId, requestId: runId },
      action: 'portal.link.revoke',
      object: { kind: 'tenant', id: db.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const links = await revokeOpenLinks(tx);
        if (links === 0) throw new NoneOpen();
        return links;
      },
      audit: (links) => ({ links, reason: 'database_restored' }),
      events: (links) => [{ topic: 'portal.links.revoked', payload: { links } }],
    });
  } catch (error) {
    if (error instanceof NoneOpen) return 0;
    throw error;
  }
}

/**
 * Throws when the platform names another database for the workspace by now: a move ended since the
 * list was read, and the links to end are there. Asked under the workspace's lock, so it stays true.
 */
async function requireStillIn(platform, id, database) {
  const [row] = await platform.unsafe(
    'select lower(database_id) as at from platform.tenants where id = $1::uuid',
    [id],
  );
  if (row && row.at !== database) {
    throw new Error(`it was moved to the database ${row.at} meanwhile; run this for that one`);
  }
}

/** The staff member with this address who may still sign in; throws when there is none. */
async function staffIdOf(platform, email) {
  const [row] = await platform.unsafe(
    `select id::text as id from staff."user"
      where lower(btrim(email)) = lower(btrim($1)) and banned is not true limit 1`,
    [email],
  );
  if (!row) throw new Error('--staff names no active staff member of this platform database');
  return row.id;
}

const reason = (e) => (e instanceof Error ? e.message : String(e));

/**
 * Whether the database has the table (one from before public links holds none). Throws when it says
 * itself that it is another tenant database than the one named.
 */
async function holdsLinks(url, database, variable) {
  const sql = connect(url);
  try {
    const [has] = await sql.unsafe(
      `select to_regclass('tenant.portal_links') is not null as links,
              to_regclass('hosting.settings') is not null as settings`,
    );
    const [own] = has?.settings
      ? await sql.unsafe(`select value from hosting.settings where key = 'database_id'`)
      : [];
    if (own && own.value !== database) {
      throw new Error(`the database of ${variable} is "${own.value}", not "${database}"`);
    }
    return has?.links === true;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Runs the command; resolves to its exit code. `io` takes the lines, and in `lockMs` how long to try
 * for a workspace's lock (tests).
 */
export async function main(argv, io = {}, env = process.env) {
  const out = io.out ?? ((line) => console.log(line));
  const err = io.err ?? ((line) => console.error(line));
  let platform;
  try {
    const { database, confirm, staff } = readArgs(argv);
    const variable = variableOf(database);
    const url = addressIn(env, variable);
    const platformUrl = addressIn(env, PLATFORM);
    const place = placeOf(url);
    // Nothing but the two addresses named here, whatever else the shell holds.
    const vars = { [PLATFORM]: platformUrl, MIGRATOR_TENANT_DATABASE_URL: url, [variable]: url };
    out(`database ${database}: ${place}; platform: ${placeOf(platformUrl)}`);
    if (confirm !== undefined && confirm !== place) {
      throw new Error(
        `--confirm is not ${place}, the database of ${variable}; nothing was changed`,
      );
    }
    platform = connect(platformUrl);
    const staffId = staff === undefined ? undefined : await staffIdOf(platform, staff);
    // Whatever their status: a closed workspace may be opened again, and its links with it.
    const tenants = await platform.unsafe(
      'select id::text as id from platform.tenants where lower(database_id) = $1 order by id',
      [database],
    );
    if (tenants.length === 0) {
      throw new Error(`the platform database knows no workspace in the database ${database}`);
    }
    // One run is one database; this line says for which others it has to be run as well.
    const databases = await platform.unsafe(
      'select distinct lower(database_id) as id from platform.tenants order by id',
    );
    out(`tenant databases that hold workspaces: ${databases.map(({ id }) => id).join(', ')}`);
    if (!(await holdsLinks(url, database, variable))) {
      out('portal:end-links: this database is older than public links; it holds none');
      return 0;
    }
    const runId = newId();
    let links = 0;
    let having = 0;
    let failed = 0;
    const count = async (id) => ({
      refused: null,
      result: await tenantDbFor(id, 'migrator', vars).read((tx) =>
        openLinks((text, params) => tx.query(text, params), id),
      ),
    });
    const locks = { refusing: WINDOW_STATES, lockMs: io.lockMs };
    await withToolLocks(vars, locks, async (guarded) => {
      const end = (id) =>
        guarded(id, async () => {
          await requireStillIn(platform, id, database);
          return endOf(tenantDbFor(id, 'migrator', vars), staffId, runId);
        });
      for (const { id } of tenants) {
        try {
          const { refused, result: n } = await (staffId === undefined ? count(id) : end(id));
          if (refused) {
            failed += 1;
            err(`workspace ${id}: refused: ${refused.reason}`);
            continue;
          }
          if (n === 0) continue;
          links += n;
          having += 1;
          out(`workspace ${id}: ${n} ${staffId === undefined ? 'open' : 'ended'}`);
        } catch (error) {
          failed += 1;
          err(`workspace ${id}: failed: ${reason(error)}`);
        }
      }
    });
    const of = `${links} links of ${having} workspaces (${tenants.length} looked at)`;
    if (staffId === undefined) {
      out(`portal:end-links: ${of} would end; nothing was changed`);
      out(`to end them: --database ${database} --confirm ${place} --staff <your email>`);
    } else {
      out(`portal:end-links: ${of} ended`);
    }
    if (failed > 0) {
      err(`portal:end-links: ${failed} workspace(s) failed; their links may still open`);
      return 1;
    }
    return 0;
  } catch (error) {
    err(`portal:end-links: ${reason(error)}`);
    return 1;
  } finally {
    await platform?.end({ timeout: 5 });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
