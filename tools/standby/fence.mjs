// The fence of a database (docs/design/part-31.md 2.7 stage 2, 2.9): no application role may connect,
// and no connection of one is left. The one place that holds its statements. Three callers:
// `standby:init` fences the standby (setup.mjs), stage `fence` of `standby:switch` and the cleanup of
// an old primary fence the old primary (switch.mjs). It imports neither of them, so both can use it.
import { waitFor } from './pg-local.mjs';
import { StandbyError } from './secrets.mjs';
import { quoteIdent } from './sync.mjs';

/** The roles that may connect to a fenced database (design 2.9). */
export const FENCE_ALLOWED = Object.freeze(['erp_migrator', 'erp_replicator', 'erp_backup']);
/** The application roles every database has. */
export const APPLICATION_ROLES = Object.freeze(['erp_client', 'erp_admin', 'erp_dispatch']);
/** The application roles the fence keeps out: those, and erp_ops where it exists. */
export const SWITCH_APPLICATION_ROLES = Object.freeze([...APPLICATION_ROLES, 'erp_ops']);
/** How long `endApplicationBackends` waits for the connections to be gone, unless told otherwise. */
export const DEFAULT_TERMINATE_MS = 10_000;

/**
 * The fence of the database of `tx` (a transaction as its owner, erp_migrator): `CONNECT` revoked
 * from `public` and from every holder but FENCE_ALLOWED, granted to those of them that exist, then
 * a refusal (which rolls it all back) when an application role could still connect, through a
 * membership or as a superuser.
 */
export async function fenceDatabase(tx, label) {
  const [{ db }] = await tx`select pg_catalog.current_database() as db`;
  const database = quoteIdent(db);
  await tx.unsafe(`revoke connect on database ${database} from public`);
  const holders = await tx`
    select a.rolname as role
      from pg_catalog.pg_database d
      cross join lateral pg_catalog.aclexplode(d.datacl) x
      join pg_catalog.pg_roles a on a.oid = x.grantee
     where d.datname = pg_catalog.current_database() and x.privilege_type = 'CONNECT'`;
  for (const { role } of holders) {
    if (!FENCE_ALLOWED.includes(role)) {
      await tx.unsafe(`revoke connect on database ${database} from ${quoteIdent(role)}`);
    }
  }
  const allowed = await tx`
    select rolname from pg_catalog.pg_roles where rolname = any(${[...FENCE_ALLOWED]}::pg_catalog.text[])`;
  if (allowed.length > 0) {
    await tx.unsafe(
      `grant connect on database ${database} to ${allowed.map((r) => quoteIdent(r.rolname)).join(', ')}`,
    );
  }
  const open = await openApplicationRoles(tx);
  if (open.length > 0) {
    throw new StandbyError(
      'FENCE',
      `the fence of ${label} leaves ${open.join(', ')} able to connect (through a membership, as a superuser, or because erp_migrator does not own the database)`,
    );
  }
}

/**
 * Takes `EXECUTE` on `standby.beat()` from erp_replicator on a standby (`tx` as erp_migrator);
 * `standby:init` grants it on the primary. A watcher that still beats here, with the variables of
 * before a switch, would raise the heartbeat of the standby itself: a copy that stands still would
 * look current, and the final beat of a planned switch would seem to have arrived before it did.
 */
export async function stopBeats(tx) {
  await tx`revoke execute on function standby.beat() from erp_replicator`;
}

/** The application roles that may connect to the database of `sql`. */
export async function openApplicationRoles(sql) {
  const rows = await sql`
    select rolname from pg_catalog.pg_roles
     where rolname = any(${[...SWITCH_APPLICATION_ROLES]}::pg_catalog.text[])
       and pg_catalog.has_database_privilege(oid, pg_catalog.current_database(), 'CONNECT')
     order by rolname`;
  return rows.map((r) => r.rolname);
}

/**
 * The backends of the application roles on the database of `sql`, ended; how many were ended. With
 * none open it signals nothing, so the role needs `pg_signal_backend` only when there is one.
 */
export async function endApplicationBackends(sql, label, timeoutMs = DEFAULT_TERMINATE_MS) {
  const ended = new Set();
  try {
    await waitFor(
      async () => {
        const rows = await sql`
          select pid, pg_catalog.pg_terminate_backend(pid) as signalled
            from pg_catalog.pg_stat_activity
           where datname = pg_catalog.current_database()
             and usename = any(${[...SWITCH_APPLICATION_ROLES]}::pg_catalog.name[])
             and pid <> pg_catalog.pg_backend_pid()`;
        for (const r of rows) ended.add(r.pid);
        return rows.length === 0;
      },
      { timeoutMs, intervalMs: 100, label: `the application connections of ${label} to end` },
    );
  } catch (e) {
    throw new StandbyError('FENCE', e instanceof Error ? e.message : String(e));
  }
  return ended.size;
}

/**
 * The errors of a connection no server answered: the socket's and the name lookup's of Node, and
 * the driver's own connect timeout. A connection that was accepted and then closed
 * (`CONNECTION_CLOSED`) is none of them: something is there.
 */
const NO_ANSWER = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ECONNABORTED',
  'EPIPE',
  'ETIMEDOUT',
  'EHOSTDOWN',
  'EHOSTUNREACH',
  'ENETDOWN',
  'ENETUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  'CONNECT_TIMEOUT',
]);

/** Whether `error`, raised while a connection was being opened, says that no server answered. */
export function noServerAnswered(error) {
  return error instanceof Error && NO_ANSWER.has(error.code);
}
