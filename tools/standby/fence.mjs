// The fence of a database (docs/design/part-31.md 2.7 stage 2, 2.9): only the roles of FENCE_ALLOWED
// may connect, and no connection of another is left. The one place that holds its statements. Three callers:
// `standby:init` fences the standby (setup.mjs), stage `fence` of `standby:switch` and the cleanup of
// an old primary fence the old primary (switch.mjs). It imports neither of them, so both can use it.
import { waitFor } from './pg-local.mjs';
import { StandbyError } from './secrets.mjs';
import { quoteIdent } from './sync.mjs';

/** The roles that may connect to a fenced database (design 2.9). */
export const FENCE_ALLOWED = Object.freeze(['erp_migrator', 'erp_replicator', 'erp_backup']);
/** The application roles every database has. */
export const APPLICATION_ROLES = Object.freeze(['erp_client', 'erp_admin', 'erp_dispatch']);
/** The application roles the fence names: those, and erp_ops where it exists. It keeps out every other role too. */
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

/**
 * The roles the fence keeps out that may connect to the database of `sql`: the application roles,
 * and every other login role that is not in FENCE_ALLOWED. Of those others two are left out, which
 * no fence binds and a host's own admin role is: a superuser, and a member of erp_migrator, which
 * could open the fence itself.
 */
export async function openApplicationRoles(sql) {
  const rows = await sql`
    select r.rolname from pg_catalog.pg_roles r
     where (r.rolname = any(${[...SWITCH_APPLICATION_ROLES]}::pg_catalog.text[])
            or (r.rolcanlogin and not r.rolsuper
                and r.rolname <> all(${[...FENCE_ALLOWED]}::pg_catalog.text[])
                and not exists (
                  select 1 from pg_catalog.pg_roles m
                   where m.rolname = 'erp_migrator'
                     and pg_catalog.pg_has_role(r.oid, m.oid, 'member'))))
       and pg_catalog.has_database_privilege(r.oid, pg_catalog.current_database(), 'CONNECT')
     order by r.rolname`;
  return rows.map((r) => r.rolname);
}

/**
 * Every session on the database of `sql` whose role is not in FENCE_ALLOWED, ended; how many were
 * ended. By the allowed list and not by the names of the application roles: a role that came later
 * (erp_finder_import) or a dropped one would otherwise write on past the fence. A superuser's
 * session, which erp_migrator may not end, is left (the host's own; the applications have none).
 * With none open it signals nothing, so the role needs `pg_signal_backend` only when there is one.
 */
export async function endApplicationBackends(sql, label, timeoutMs = DEFAULT_TERMINATE_MS) {
  const ended = new Set();
  try {
    await waitFor(
      async () => {
        const rows = await sql`
          select pid, pg_catalog.pg_terminate_backend(pid) as signalled
            from pg_catalog.pg_stat_activity a
            left join pg_catalog.pg_roles r on r.oid = a.usesysid
           where a.datname = pg_catalog.current_database()
             and a.usesysid is not null
             and (r.rolname is null
                  or r.rolname = any(${[...SWITCH_APPLICATION_ROLES]}::pg_catalog.text[])
                  or (not r.rolsuper
                      and r.rolname <> all(${[...FENCE_ALLOWED]}::pg_catalog.text[])))
             and pid <> pg_catalog.pg_backend_pid()`;
        for (const r of rows) ended.add(r.pid);
        return rows.length === 0;
      },
      {
        timeoutMs,
        intervalMs: 100,
        label: `the connections the fence of ${label} keeps out to end`,
      },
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
