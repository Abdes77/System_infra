// pnpm staff:owner -- --email <e> --name <n> [--another] [--target dev|test|e2e]
// Creates the first staff owner of the platform (docs/design/part-12.md 2.4). It replaces the
// one-off of docs/HUMAN_TODO.md item 7.1. Run with tsx because it imports TypeScript sources.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { commandEnv, DbEnvError, loadDbEnv, targetFromArgs } from '../../packages/db/src/env.ts';
import { adminHost, deployModeTest } from '../../packages/server/src/domain.ts';
import { LOCAL_ADMIN_AUTH_SECRET } from '../dev/lib.mjs';

const LOCAL_APP_DOMAIN = 'localhost:3000';

export const USAGE =
  'usage: pnpm staff:owner -- --email <e> --name <n> [--another] [--target dev|test|e2e]';

export const HELP = `${USAGE}

Creates a staff user with the role owner. The authenticator app is set up at the first sign-in.

  --email <e>    the address of the owner (required)
  --name <n>     the name of the owner (required)
  --another      add an owner although one exists already. With an address that is already a
                 staff user this is also the recovery when no manager is left: that user is
                 brought to the role owner and is no longer banned, their staff sessions end
                 and the authenticator they enrolled is removed, so the person enrols a new one
                 at the next sign-in.
  --target <t>   write to the local databases of dev, test or e2e. Without it the command uses
                 the environment (PLATFORM_DATABASE_URL and the others of docs/HUMAN_TODO.md
                 item 7.1, with ADMIN_AUTH_SECRET and APP_DOMAIN), and the dev databases when
                 that has no database URLs.`;

/** The arguments of the command line, or `{ problem }` when they cannot be used. */
export function parseArgs(argv) {
  const out = { email: undefined, name: undefined, another: false, help: false };
  const args = argv.filter((a) => a !== '--');
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    const eq = arg.indexOf('=');
    const flag = arg.startsWith('--') && eq > 0 ? arg.slice(0, eq) : arg;
    const inline = flag === arg ? undefined : arg.slice(eq + 1);
    // A flag is never the value of another one: `--name --another` has no name.
    const value = () => {
      if (inline !== undefined) return inline;
      const next = args[i + 1];
      if (next === undefined || next.startsWith('--')) return undefined;
      i += 1;
      return next;
    };
    if (flag === '--email') out.email = value();
    else if (flag === '--name') out.name = value();
    else if (flag === '--target')
      value(); // read again by targetFromArgs
    else if (flag === '--another') out.another = true;
    else if (flag === '--help' || flag === '-h') out.help = true;
    else return { problem: `unknown argument ${arg}` };
  }
  return out;
}

/**
 * The environment this command works with (a new object, never `process.env`): the local
 * databases of `--target`, else `env` when it holds database URLs, else the dev databases. A
 * local environment gets the domain, the app environment and the staff secret of `pnpm seed`
 * where `env` has none.
 *
 * `commandEnv` looks at `PLATFORM_DATABASE_URL` (or the migrator's) to see whether `env` holds
 * URLs. An `env` without it that still names a platform database for the admin role would have
 * that URL replaced by the dev one without a word: it is refused instead.
 */
export function ownerEnv(argv, env) {
  const target = targetFromArgs(argv.filter((a) => a !== '--'));
  const base = commandEnv(target, env);
  if (base === env) return { ...env };
  const named = env.ADMIN_PLATFORM_DATABASE_URL;
  if (target === undefined && named && named !== base.ADMIN_PLATFORM_DATABASE_URL) {
    throw new DbEnvError(
      'ADMIN_PLATFORM_DATABASE_URL is set but PLATFORM_DATABASE_URL is not, so the dev databases would be used: set PLATFORM_DATABASE_URL too (docs/HUMAN_TODO.md item 7.1) or give --target',
    );
  }
  const out = { ...env, ...base };
  if (!out.APP_DOMAIN) out.APP_DOMAIN = LOCAL_APP_DOMAIN;
  if (!out.APP_ENV) out.APP_ENV = 'development';
  if (!out.ADMIN_AUTH_SECRET) out.ADMIN_AUTH_SECRET = LOCAL_ADMIN_AUTH_SECRET;
  return out;
}

/**
 * The address of the admin app, as the staff instance builds its fallback base URL: in test
 * hosting (`DEPLOY_MODE=test` honoured, decided by `deployModeTest`) `https://<ADMIN_HOST>`.
 */
export function adminAddress(env) {
  if (deployModeTest(env)) return `https://${adminHost(env)}`;
  const raw = (env.APP_DOMAIN ?? '').trim().toLowerCase();
  const domain = raw.replace(/:\d+$/, '') || 'localhost';
  const local = domain === 'localhost' || domain.endsWith('.localhost');
  if (!local) return `https://admin.${domain}`;
  const port = /:(\d+)$/.exec(raw)?.[1];
  return `http://admin.${domain}${port ? `:${port}` : ''}`;
}

/** The host and database name of the platform database the command writes to (no password). */
export function databaseOf(env) {
  const url = new URL(loadDbEnv('admin', env).platformUrl);
  return { host: url.host, name: decodeURIComponent(url.pathname.replace(/^\//, '')) };
}

/**
 * The number of staff users who hold the role owner and are not banned, read on `db` (the
 * command's transaction, which holds the lock of staff changes; default: the admin pool of `env`).
 */
export async function countActiveOwners(env, db) {
  const { authDb } = await import('../../packages/db/src/index.ts');
  const rows = await (db ?? authDb('admin', env)).query(
    `select count(*)::int as n from staff."user" where role_key = 'owner' and coalesce(banned, false) = false`,
  );
  return Number(rows[0]?.n ?? 0);
}

/** The platform URL the admin role gets from `env` (as `authDb` reads it), or undefined. */
function adminPlatformUrl(env) {
  try {
    return loadDbEnv('admin', commandEnv(undefined, env)).platformUrl;
  } catch (e) {
    if (!(e instanceof DbEnvError)) throw e;
    return undefined;
  }
}

/**
 * Runs the command; returns the exit code. `env` is read and never written. The staff user is
 * written through `ensureStaffUser`, whose sign-in instance reads `process.env`: the entry point
 * applies the environment first, and an environment of the command (`env`, or the databases of
 * `--target`) that names another database or secret than `process.env` is refused.
 */
export async function runStaffOwner(argv, deps = {}) {
  const env = deps.env ?? process.env;
  const log = deps.log ?? ((line) => console.log(line));
  const error = deps.error ?? ((line) => console.error(line));
  const ownerCount = deps.ownerCount ?? countActiveOwners;

  const args = parseArgs(argv);
  if (args.problem) {
    error(`${args.problem}; ${USAGE}`);
    return 1;
  }
  if (args.help) {
    log(HELP);
    return 0;
  }
  const email = (args.email ?? '').trim();
  const name = (args.name ?? '').trim();
  if (email === '' || name === '') {
    error(USAGE);
    return 1;
  }
  // No address holds a control character (the staff procedures refuse one too); the line that
  // says so shows it escaped, never raw on the terminal.
  if (!/^[^\s@]+@[^\s@]+$/.test(email) || /\p{Cc}/u.test(email)) {
    error(`${JSON.stringify(email)} is not an email address; ${USAGE}`);
    return 1;
  }

  let effective;
  let database;
  try {
    effective = ownerEnv(argv, env);
    database = databaseOf(effective);
  } catch (e) {
    if (!(e instanceof DbEnvError)) throw e;
    error(e.message);
    return 1;
  }
  const { adminSecretProblem } = await import('../../packages/server-admin/src/auth/secret.ts');
  const problem = adminSecretProblem(effective);
  if (problem) {
    error(problem);
    return 1;
  }
  // Also for the default `env`: `--target` alone makes the command's environment another one
  // than `process.env` when the entry point did not apply it (a call in-process).
  const same =
    adminPlatformUrl(process.env) === adminPlatformUrl(effective) &&
    process.env.ADMIN_AUTH_SECRET === effective.ADMIN_AUTH_SECRET;
  if (!same) {
    error('the given environment differs from process.env; apply it before the command runs');
    return 1;
  }

  const staff = await import('../../packages/server-admin/src/auth/index.ts');
  const { authDb } = await import('../../packages/db/src/index.ts');
  const { newId } = await import('../../packages/db/src/id.ts');
  // The count and the write are decided under the lock every staff change takes first
  // (`lockStaffChanges`), held until the commit: two runs at once, or a run and a staff
  // procedure, are decided one after the other, so a second run sees the owner the first made.
  // An address that was a staff user already gets another role and loses its authenticator: its
  // staff sessions end here, as they do when a staff procedure changes a role (design 2.3), so
  // no session opened before the run goes on as an owner's.
  // One transaction and one commit: `ensureStaffUser` writes on `tx` too, so the user, the end of
  // the sessions and the audit row show together or not at all. Were the user committed first, a
  // session of the earlier role would be an owner's until the rest committed, and would stay one,
  // with no audit row, when the rest failed.
  const id = await authDb('admin', effective).transaction(async (tx) => {
    await staff.lockStaffChanges(tx);
    if (!args.another && (await ownerCount(effective, tx)) > 0) return null;
    const created = await staff.ensureStaffUser(
      { email, name, roleKey: 'owner', totpSecret: null },
      undefined,
      tx,
    );
    await staff.endStaffSessions(tx, created);
    await tx.query(
      `insert into platform.staff_audit (id, staff_id, action, target, detail)
       values ($1, null, 'staff:owner', $2, $3::text::jsonb)`,
      [newId(), `staff:${created}`, JSON.stringify({ another: args.another })],
    );
    return created;
  });
  if (id === null) {
    error('a staff owner exists already; use --another to add one more');
    return 1;
  }

  log(`staff id: ${id}`);
  log(`admin address: ${adminAddress(effective)}`);
  log('The authenticator app is set up at the first sign-in.');
  log(`database: ${database.host}/${database.name}`);
  return 0;
}

async function main() {
  const argv = process.argv.slice(2);
  let code;
  try {
    // ensureStaffUser reads process.env: apply the environment of the command first.
    Object.assign(process.env, ownerEnv(argv, process.env));
    code = await runStaffOwner(argv);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    code = 1;
  }
  process.exit(code);
}

const entry = process.argv[1];
if (entry && realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))) await main();
