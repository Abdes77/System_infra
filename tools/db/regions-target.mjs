// The local target `regions` (docs/design/part-31.md 4.4) for `pnpm dev:stack --regions`: one
// platform database (`erp_reg_platform`) and two tenant databases, `main` (`erp_reg_eu`, region
// `eu`) and `na1` (`erp_reg_na`, region `na`), the second one reached only through its sealed
// credentials, as in production. `pnpm db:setup` creates the three databases empty; it runs before
// any migration, so there is no registry to write to yet: `ensureRegionsTarget` does the rest on
// first use, and is safe to run again.
//   tsx tools/db/regions-target.mjs [--target regions]
//
// The pieces the scratch fixture of the tests shares (packages/db/test/regions/two-regions.ts) are
// exported: `localUrl`, `regionVars`, `registerRegionDatabase` and its two halves
// (`sealRegionDatabase`, `activateRegionDatabase`), `openRegion`. Every URL made here is one of
// `localDbEnv`, so it names `localhost` and a local password, whatever the environment of the
// process holds.
import { fileURLToPath } from 'node:url';
import { DbEnvError, loadDbEnv, localDbEnv, targetFromArgs } from '../../packages/db/src/env.ts';
import { connect, migrate, withTryLock } from '../../packages/db/src/migrate.ts';
import { loadSecretKeys } from '../../packages/db/src/seal.ts';
import { scrubUrlText } from '../../packages/db/src/url-scrub.ts';
import {
  addDatabase,
  checkCredentialUrl,
  DatabasesError,
  listDatabaseRows,
  setCredential,
  setDatabase,
} from './databases.mjs';

const TARGET = 'regions';
/** The database of `na1`, created by tools/db/lib.mjs; `localDbEnv('regions')` does not name it. */
const NA_DATABASE = 'erp_reg_na';
/** The roles whose URL of a regional database is sealed; `erp_dispatch` gets its own by name. */
const SEALED_ROLES = ['client', 'admin', 'ops', 'migrator'];
/** The maintenance database of every PostgreSQL server: where two runs wait for each other. */
const LOCK_DATABASE = 'postgres';
/** SQLSTATE invalid_catalog_name: the database does not exist. */
const NO_SUCH_DATABASE = '3D000';

/**
 * The key ring (DATABASE_SECRET_KEYS) of target `regions`: `<kid>:<base64 of 32 bytes>`. Public
 * and local only, not a secret, as LOCAL_TENANT_SECRETS_KEYS of tools/dev/lib.mjs: it seals URLs
 * that hold the local passwords. A hosted environment makes its own.
 */
export const LOCAL_DATABASE_SECRET_KEYS = 'local:bG9jYWwtb25seS1kYXRhYmFzZS1rZXktMDEyMzQ1Njc=';

/** The URL of `role` on this machine's server, naming the database `name`. */
export function localUrl(role, name) {
  const { tenantUrls } = loadDbEnv(role, localDbEnv(TARGET));
  const url = new URL(tenantUrls.main);
  url.pathname = `/${name}`;
  return url.toString();
}

const URL_NAME =
  /^(?:(?:CLIENT|ADMIN|OPS|MIGRATOR|DISPATCH)_)?(?:PLATFORM|TENANT)_DATABASE_URL(?:_[A-Z0-9_]+)?$/;

/**
 * The variables of one API process of region `eu` or `na` over the databases `names` and the key
 * ring `keys`. A name that must not be set is there as `undefined`, so `vi.stubEnv` removes it and
 * a child process started with these variables merged over `process.env` does not inherit it.
 * - `eu`, the control plane: what a deployment has today (every role's platform and `main` URL, the
 *   dispatcher's `main`; no APP_REGION) and the key ring. The addresses of `erp_ops` are among them
 *   for the staff side; a client process leaves them out (`splitOpsUrls` of tools/dev/lib.mjs);
 * - `na`: APP_REGION, the platform URLs, the key ring and the dispatcher's URL of `na1`. No tenant
 *   URL: `na1` is reached through the registry.
 */
export function regionVars(region, names, keys) {
  if (region !== 'eu' && region !== 'na') {
    throw new DbEnvError('a region with a deployment of its own is eu or na');
  }
  /** @type {Record<string, string | undefined>} */
  const vars = { APP_REGION: region === 'eu' ? undefined : region, DATABASE_SECRET_KEYS: keys };
  for (const name of ['PLATFORM_DATABASE_URL', 'TENANT_DATABASE_URL', ...Object.keys(process.env)])
    if (URL_NAME.test(name)) vars[name] = undefined;
  for (const role of SEALED_ROLES) {
    const prefix = role.toUpperCase();
    vars[`${prefix}_PLATFORM_DATABASE_URL`] = localUrl(role, names.platform);
    vars[`${prefix}_TENANT_DATABASE_URL`] =
      region === 'eu' ? localUrl(role, names.main) : undefined;
  }
  vars.DISPATCH_TENANT_DATABASE_URL =
    region === 'eu' ? localUrl('dispatch', names.main) : undefined;
  if (region === 'na') vars.DISPATCH_TENANT_DATABASE_URL_NA1 = localUrl('dispatch', names.na1);
  return vars;
}

/**
 * Registers the local database `name` as the shared tenant database `id` of `region`: its row, not
 * yet in use, and the sealed credentials of the client, the admin, the staff side's background role
 * and the migrator. The database need not be migrated; with the credentials it can be (`migrate` with `databaseId`). `sql` is the
 * migrator's connection to the platform database. Safe to run again; a row of another region, kind
 * or host is refused, because a database's region is fixed.
 */
export async function sealRegionDatabase(sql, { id, region, name, keys }) {
  const row = (await listDatabaseRows(sql)).find((r) => r.id === id);
  if (!row) {
    await addDatabase(sql, { id, region, kind: 'shared', host: 'local' });
  } else if (row.region !== region || row.kind !== 'shared' || row.host !== 'local') {
    throw new DatabasesError(
      `database ${id} is registered, but not as a shared local database of region ${region}`,
    );
  }
  for (const role of SEALED_ROLES) {
    await setCredential(sql, { id, role }, checkCredentialUrl(localUrl(role, name), role), keys);
  }
}

/**
 * Makes the registered database `id` active and accepting, which checks its own id, its migrations
 * and its two app roles through the sealed credentials: `vars` is an environment that does not name
 * `id`.
 */
export async function activateRegionDatabase(sql, { id, vars, keys }) {
  await setDatabase(sql, { id, state: 'active', acceptsNew: true }, { vars, keys, secrets: [] });
}

/** Both halves for a database that is migrated already (the fixture of the tests). */
export async function registerRegionDatabase(sql, { id, region, name, vars, keys }) {
  await sealRegionDatabase(sql, { id, region, name, keys });
  await activateRegionDatabase(sql, { id, vars, keys });
}

/** Opens `region` for new workspaces in the platform database of `sql`. */
export async function openRegion(sql, region) {
  await sql.unsafe('update platform.regions set open = true where id = $1 and not open', [region]);
}

/** The databases of the target, as `regionVars` takes them. */
function targetNames() {
  const { platformUrl, tenantUrls } = loadDbEnv('migrator', localDbEnv(TARGET));
  const nameOf = (url) => new URL(url).pathname.slice(1);
  return { platform: nameOf(platformUrl), main: nameOf(tenantUrls.main), na1: NA_DATABASE };
}

/** The variables of one API process of target `regions` (`regionVars`), under the local key. */
export function regionsTargetEnv(region) {
  return regionVars(region, targetNames(), LOCAL_DATABASE_SECRET_KEYS);
}

const missingDatabase = () =>
  new DbEnvError(`a database of target ${TARGET} does not exist; run pnpm db:setup`);

/**
 * Migrates `na1` as a release does, through its sealed credential alone. `migrate` resolves when the
 * one database it was asked for fails, so its answer is read.
 */
async function migrateSealed(id, env, log) {
  const { failed } = await migrate({ env, databaseId: id, log });
  const [failure] = failed;
  if (!failure) return;
  if (failure.message.endsWith(` (${NO_SUCH_DATABASE})`)) throw missingDatabase();
  throw new DbEnvError(`database ${id} of target ${TARGET} failed: ${failure.message}`);
}

/**
 * Migrates the platform and `main`, registers `na1`, migrates it through its credential, makes it
 * active and opens `na`; one run at a time. Nothing is opened after a failure.
 */
async function prepareTarget(vars, keys, log) {
  const sealed = { ...vars, DATABASE_SECRET_KEYS: LOCAL_DATABASE_SECRET_KEYS };
  try {
    // The registry is in the platform database, so `na1` comes after it. The phase of the generated
    // tables visits the registry's databases too: it waits until `na1` has its files.
    await migrate({ env: vars, generated: 'skip', log });
  } catch (error) {
    if (error?.code !== NO_SUCH_DATABASE) throw error;
    throw missingDatabase();
  }
  const sql = connect(loadDbEnv('migrator', vars).platformUrl);
  try {
    await sealRegionDatabase(sql, { id: 'na1', region: 'na', name: NA_DATABASE, keys });
    // `migrate` calls a database it reaches by a credential by its id only.
    log(`regions-target: the sealed credentials of na1 lead to ${NA_DATABASE}`);
    await migrateSealed('na1', sealed, log);
    await migrate({ env: sealed, generated: 'only', log });
    await activateRegionDatabase(sql, { id: 'na1', vars, keys });
    await openRegion(sql, 'na');
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Brings the local target `regions` to the state a stack starts from: every database migrated,
 * `na1` registered with its sealed credentials, active and accepting, and region `na` open in this
 * platform database. Safe to run again. Refuses any other target, and a process whose APP_ENV (or
 * VERCEL_ENV) is `production`, before any connection is made.
 */
export async function ensureRegionsTarget({
  log = (line) => console.log(line),
  target = TARGET,
  env = process.env,
} = {}) {
  if (target !== TARGET) {
    throw new DbEnvError(`regions-target works on the local target ${TARGET} only`);
  }
  for (const name of ['APP_ENV', 'VERCEL_ENV']) {
    if ((env[name] ?? '').trim().toLowerCase() === 'production') {
      throw new DbEnvError(`regions-target is for a development machine; ${name} is production`);
    }
  }
  const vars = localDbEnv(TARGET);
  const keys = loadSecretKeys({ DATABASE_SECRET_KEYS: LOCAL_DATABASE_SECRET_KEYS });
  // Two runs at once: the second waits, then finds the work done. It waits in a database no
  // migration touches: a session waiting for a lock in one that is being migrated deadlocks with
  // `create index concurrently` there, which waits for every older snapshot of its database.
  const guard = connect(localUrl('migrator', LOCK_DATABASE));
  try {
    await withTryLock(guard, 'erp:regions-target', () => prepareTarget(vars, keys, log));
  } finally {
    await guard.end({ timeout: 5 });
  }
  log('regions-target: ok, main (eu) and na1 (na) are migrated, active and accepting');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const argv = process.argv.slice(2);
    const target = targetFromArgs(argv);
    if (argv.length > (target === undefined ? 0 : argv[0] === '--target' ? 2 : 1)) {
      throw new DbEnvError('usage: tsx tools/db/regions-target.mjs [--target regions]');
    }
    await ensureRegionsTarget({ target });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'failed';
    console.error(`regions-target: ${scrubUrlText(message, []).split('\n')[0]}`);
    process.exit(1);
  }
}
