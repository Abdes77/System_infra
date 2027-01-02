// The connection URLs of docs/ARCHITECTURE.md section 18. Only packages/db names them.
import type { DbRole } from './contract.ts';
import { isRegionalDeployment } from './regions.ts';

export type Env = Record<string, string | undefined>;

export interface DbEnv {
  platformUrl: string;
  /** Tenant database URLs by database id: `main`, and further ids such as `b`. */
  // In a regional deployment `main` may be missing (`mainOptional`).
  tenantUrls: Record<string, string>;
}

export class DbEnvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DbEnvError';
  }
}

export const dbTargets = [
  'dev',
  'test',
  'split',
  'e2e',
  'perf',
  'rehearsal',
  'jobs',
  'moved',
  'feed',
  'multi',
  'regions',
] as const;
export type MigrateTarget = (typeof dbTargets)[number];

const rolePrefix: Record<DbRole, string> = {
  client: 'CLIENT',
  admin: 'ADMIN',
  ops: 'OPS',
  migrator: 'MIGRATOR',
  dispatch: 'DISPATCH',
};
const nonEmpty = (v: string | undefined): string | undefined => (v ? v : undefined);

/**
 * Whether `role` works without a main tenant database: in a regional deployment (`APP_REGION`),
 * which reaches its databases through the registry and where a `main` would be the EU's
 * (docs/design/part-31.md 2.20). `admin` and `migrator` always need it. Asked only once `main` is
 * found missing, so the EU's request path never reads `APP_REGION` here.
 */
const mainOptional = (role: DbRole, env: Env): boolean =>
  (role === 'client' || role === 'dispatch') && isRegionalDeployment(env);

/**
 * Reads the URLs one role connects with. `<ROLE>_PLATFORM_DATABASE_URL`,
 * `<ROLE>_TENANT_DATABASE_URL` and `<ROLE>_TENANT_DATABASE_URL_<ID>` win over the plain
 * `PLATFORM_DATABASE_URL`, `TENANT_DATABASE_URL` and `TENANT_DATABASE_URL_<ID>`; an empty
 * value counts as unset. `dispatch` and `ops` read their own names only.
 * A regional deployment needs no `main` for `client` and `dispatch` (`mainOptional`).
 */
export function loadDbEnv(role: DbRole, env: Env = process.env): DbEnv {
  if (role === 'ops') return loadOpsEnv(env);
  if (role === 'dispatch') return loadDispatchEnv(env);
  const prefix = rolePrefix[role];
  const platformUrl =
    nonEmpty(env[`${prefix}_PLATFORM_DATABASE_URL`]) ?? nonEmpty(env.PLATFORM_DATABASE_URL);
  if (!platformUrl) {
    throw new DbEnvError(`${prefix}_PLATFORM_DATABASE_URL or PLATFORM_DATABASE_URL is not set`);
  }
  const main = nonEmpty(env[`${prefix}_TENANT_DATABASE_URL`]) ?? nonEmpty(env.TENANT_DATABASE_URL);
  if (!main && !mainOptional(role, env)) {
    throw new DbEnvError(`${prefix}_TENANT_DATABASE_URL or TENANT_DATABASE_URL is not set`);
  }
  const tenantUrls: Record<string, string> = main ? { main } : {};
  const plain = /^TENANT_DATABASE_URL_([A-Z0-9_]+)$/;
  const prefixed = new RegExp(`^${prefix}_TENANT_DATABASE_URL_([A-Z0-9_]+)$`);
  const names = Object.keys(env);
  // Plain names first, so the role's own form overrides them.
  for (const re of [plain, prefixed]) {
    for (const [id, value] of urlsNamed(env, names, re)) tenantUrls[id] = value;
  }
  return { platformUrl, tenantUrls };
}

/** A database id as the `_<ID>` of a variable name: upper case letters, digits and `_`. */
const ID_NAME = /^[A-Z0-9_]+$/;

/**
 * The platform URL of `role`, as `loadDbEnv(role, env).platformUrl` gives it (the same errors, ''
 * for `dispatch`), read from the few names it needs instead of a scan of every name of `env`. The
 * request path asks for it on every database call (`poolOf`, `databaseIdOf`); a scan of
 * `process.env` per call took 28 % of the API's processor time under a flood (KL1,
 * docs/DECISIONS.md T06CS11a). Nothing is memoised: a test that changes `process.env` or passes
 * its own `env` gets the answer for that environment at once.
 */
export function platformUrlOf(role: DbRole, env: Env = process.env): string {
  if (role === 'dispatch') {
    if (!nonEmpty(env.DISPATCH_TENANT_DATABASE_URL) && !mainOptional(role, env)) {
      throw new DbEnvError('DISPATCH_TENANT_DATABASE_URL is not set');
    }
    return '';
  }
  if (role === 'ops') return opsAddresses(env).platformUrl;
  return platformAndMain(role, env).platformUrl;
}

/**
 * The URL of tenant database `databaseId` (any case) for `role`, as
 * `loadDbEnv(role, env).tenantUrls[databaseId.toLowerCase()]` gives it (the same errors), or
 * undefined when none is configured; read by name, without a scan of `env` (see `platformUrlOf`).
 */
export function tenantUrlOf(
  role: DbRole,
  databaseId: string,
  env: Env = process.env,
): string | undefined {
  const id = databaseId.toLowerCase();
  const upper = id.toUpperCase();
  // Only an id that is the lowercased group of some variable name can be named by one.
  const named = ID_NAME.test(upper) && upper.toLowerCase() === id;
  if (role === 'dispatch') {
    const main = nonEmpty(env.DISPATCH_TENANT_DATABASE_URL);
    if (!main && !mainOptional(role, env)) {
      throw new DbEnvError('DISPATCH_TENANT_DATABASE_URL is not set');
    }
    const own = named ? nonEmpty(env[`DISPATCH_TENANT_DATABASE_URL_${upper}`]) : undefined;
    return own ?? (id === 'main' ? main : undefined);
  }
  if (role === 'ops') {
    const { main } = opsAddresses(env);
    const own = named ? nonEmpty(env[`${OPS_TENANT_URL}_${upper}`]) : undefined;
    return own ?? (id === 'main' ? main : undefined);
  }
  const { main } = platformAndMain(role, env);
  const prefix = rolePrefix[role];
  // The role's own form wins over the plain one, as in `loadDbEnv`.
  const own = named
    ? (nonEmpty(env[`${prefix}_TENANT_DATABASE_URL_${upper}`]) ??
      nonEmpty(env[`TENANT_DATABASE_URL_${upper}`]))
    : undefined;
  return own ?? (id === 'main' ? main : undefined);
}

/** The platform URL and the main tenant URL of an app role, with the errors of `loadDbEnv`. */
function platformAndMain(
  role: Exclude<DbRole, 'dispatch' | 'ops'>,
  env: Env,
): { platformUrl: string; main: string | undefined } {
  const prefix = rolePrefix[role];
  const platformUrl =
    nonEmpty(env[`${prefix}_PLATFORM_DATABASE_URL`]) ?? nonEmpty(env.PLATFORM_DATABASE_URL);
  if (!platformUrl) {
    throw new DbEnvError(`${prefix}_PLATFORM_DATABASE_URL or PLATFORM_DATABASE_URL is not set`);
  }
  const main = nonEmpty(env[`${prefix}_TENANT_DATABASE_URL`]) ?? nonEmpty(env.TENANT_DATABASE_URL);
  if (!main && !mainOptional(role, env)) {
    throw new DbEnvError(`${prefix}_TENANT_DATABASE_URL or TENANT_DATABASE_URL is not set`);
  }
  return { platformUrl, main };
}

/**
 * The non-empty values of the variables of `names` (the names of `env`) that `re` matches, by
 * the lowercased first group. Only matching values are read: every database handle calls
 * `loadDbEnv`, and reading every value of `process.env` (one native call each) twice per call
 * took about half of the API's processor time under load (KPI K4, docs/DECISIONS.md).
 */
function urlsNamed(env: Env, names: readonly string[], re: RegExp): [string, string][] {
  const found: [string, string][] = [];
  for (const name of names) {
    const m = re.exec(name);
    if (!m?.[1]) continue;
    const value = env[name];
    if (value) found.push([m[1].toLowerCase(), value]);
  }
  return found;
}

/**
 * The URLs of the reporting copies of the tenant databases (design part-32 2.13), by database id
 * (lower case): `main` from `REPORTING_TENANT_DATABASE_URL`, others from
 * `REPORTING_TENANT_DATABASE_URL_<ID>`; an empty value counts as unset. Each is the URL of
 * `erp_client` on a read-only copy of that database; only that role's reads use it.
 */
export function loadReportingUrls(env: Env = process.env): Record<string, string> {
  const urls: Record<string, string> = {};
  const main = nonEmpty(env.REPORTING_TENANT_DATABASE_URL);
  if (main) urls.main = main;
  const re = /^REPORTING_TENANT_DATABASE_URL_([A-Z0-9_]+)$/;
  for (const [id, value] of urlsNamed(env, Object.keys(env), re)) urls[id] = value;
  return urls;
}

/** A positive whole number from a setting's text (`TENANT_STATEMENT_TIMEOUT_MS` and the like), else `fallback`. */
export function positiveIntegerOr(text: string | undefined, fallback: number): number {
  const trimmed = (text ?? '').trim();
  const n = /^\d+$/.test(trimmed) ? Number(trimmed) : 0;
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}

/**
 * The URLs of `erp_dispatch` (tenancy.md §1.8): only `DISPATCH_TENANT_DATABASE_URL` and
 * `DISPATCH_TENANT_DATABASE_URL_<ID>`. On a host the plain names hold the URL of another role, so
 * they are never read; the role reaches no platform database, so `platformUrl` is empty.
 */
function loadDispatchEnv(env: Env): DbEnv {
  const main = nonEmpty(env.DISPATCH_TENANT_DATABASE_URL);
  if (!main && !mainOptional('dispatch', env)) {
    throw new DbEnvError('DISPATCH_TENANT_DATABASE_URL is not set');
  }
  const tenantUrls: Record<string, string> = main ? { main } : {};
  const re = /^DISPATCH_TENANT_DATABASE_URL_([A-Z0-9_]+)$/;
  for (const [id, value] of urlsNamed(env, Object.keys(env), re)) tenantUrls[id] = value;
  return { platformUrl: '', tenantUrls };
}

const OPS_PLATFORM_URL = 'OPS_PLATFORM_DATABASE_URL';
const OPS_TENANT_URL = 'OPS_TENANT_DATABASE_URL';

/**
 * Whether the addresses of `erp_ops` are set, else the names of the variables that lack: exactly
 * when `loadDbEnv('ops', env)` answers. It reads `env` as it is (no local target steps in), never
 * throws and never holds a value. Other names that start with `OPS_` (the ops store's `OPS_DIR`,
 * `OPS_S3_*`, `OPS_SIGNING_SECRET`) are no addresses.
 */
export function opsConfigured(
  env: Env = process.env,
): { ok: true } | { ok: false; missing: string[] } {
  const missing = [OPS_PLATFORM_URL, OPS_TENANT_URL].filter((name) => !nonEmpty(env[name]));
  return missing.length === 0 ? { ok: true } : { ok: false, missing };
}

/** The platform URL and the main tenant URL of `erp_ops`; `DbEnvError` naming what is not set. */
function opsAddresses(env: Env): { platformUrl: string; main: string } {
  const platformUrl = nonEmpty(env[OPS_PLATFORM_URL]);
  const main = nonEmpty(env[OPS_TENANT_URL]);
  if (!platformUrl || !main) {
    const state = opsConfigured(env);
    const missing = state.ok ? [] : state.missing;
    throw new DbEnvError(missing.map((name) => `${name} is not set`).join('; '));
  }
  return { platformUrl, main };
}

/**
 * The URLs of `erp_ops` (tenancy.md §4.1): only `OPS_PLATFORM_DATABASE_URL`,
 * `OPS_TENANT_DATABASE_URL` and `OPS_TENANT_DATABASE_URL_<ID>`. On the staff project the plain
 * names hold the URL of `erp_admin`, so they are never read: a missing address is an error, not
 * another role.
 */
function loadOpsEnv(env: Env): DbEnv {
  const { platformUrl, main } = opsAddresses(env);
  const tenantUrls: Record<string, string> = { main };
  const re = /^OPS_TENANT_DATABASE_URL_([A-Z0-9_]+)$/;
  for (const [id, value] of urlsNamed(env, Object.keys(env), re)) tenantUrls[id] = value;
  return { platformUrl, tenantUrls };
}

const localPasswords: Record<DbRole, string> = {
  client: 'erp_client_local',
  admin: 'erp_admin_local',
  ops: 'erp_ops_local',
  migrator: 'erp_migrator_local',
  dispatch: 'erp_dispatch_local',
};

/**
 * The variables of a local target: the roles and databases that `pnpm db:setup` creates (the
 * local passwords protect only a development machine). `split` and `multi` use three databases;
 * `regions` names two of its three (design part 31, 4.4).
 */
export function localDbEnv(target: MigrateTarget): Env {
  const names: Record<MigrateTarget, { platform: string; main: string; b?: string }> = {
    dev: { platform: 'erp_dev', main: 'erp_dev' },
    test: { platform: 'erp_test', main: 'erp_test' },
    split: { platform: 'erp_test_platform', main: 'erp_test_tenant', b: 'erp_test_tenant_b' },
    e2e: { platform: 'erp_e2e', main: 'erp_e2e' },
    perf: { platform: 'erp_perf', main: 'erp_perf' },
    // `pnpm rehearse:upgrade` (tools/rehearse/upgrade.mjs) drops and rebuilds it on every run.
    rehearsal: { platform: 'erp_rehearsal', main: 'erp_rehearsal' },
    // `pnpm kpi:jobs` (tools/kpi/jobs.mjs) drops and rebuilds it on every run.
    jobs: { platform: 'erp_jobs_kpi', main: 'erp_jobs_kpi' },
    // Every test that makes a generated table (`tenant.rt_m_<40 hex>`, design part 33, 2.3) runs
    // here, never on `test`: the frozen catalog tests read every table of schema `tenant` there.
    moved: { platform: 'erp_moved_platform', main: 'erp_moved_tenant' },
    // `pnpm kpi:feed` (tools/kpi/feed.mjs) drops and rebuilds it on every run, and drops it after.
    feed: { platform: 'erp_feed_kpi', main: 'erp_feed_kpi' },
    // Two tenant databases in plain `pnpm test` (design part 30, 2.8), apart from `test` and
    // `split`; the global setup migrates it once per run (packages/db/test/multi.ts).
    multi: { platform: 'erp_multi_platform', main: 'erp_multi_a', b: 'erp_multi_b' },
    // `pnpm dev:stack --regions` (tools/db/regions-target.mjs). Its North American tenant database
    // `na1` (`erp_reg_na`) is not named: as in production it is reached by its sealed credential.
    regions: { platform: 'erp_reg_platform', main: 'erp_reg_eu' },
  };
  const db = names[target];
  const out: Env = {};
  for (const role of ['client', 'admin', 'ops', 'migrator', 'dispatch'] as const) {
    const prefix = rolePrefix[role];
    const url = (name: string): string =>
      `postgres://erp_${role}:${localPasswords[role]}@localhost:5432/${name}`;
    // erp_dispatch reaches the tenant databases only (tenancy.md §1.8).
    if (role !== 'dispatch') out[`${prefix}_PLATFORM_DATABASE_URL`] = url(db.platform);
    out[`${prefix}_TENANT_DATABASE_URL`] = url(db.main);
    if (db.b) out[`${prefix}_TENANT_DATABASE_URL_B`] = url(db.b);
  }
  return out;
}

export function isMigrateTarget(value: string): value is MigrateTarget {
  return (dbTargets as readonly string[]).includes(value);
}

/**
 * The environment a command runs with: a named target, else the process environment when it
 * holds URLs, else the `dev` target.
 * A regional deployment that names a platform URL of an app role or a dispatch URL `_<ID>` holds
 * URLs too: it never gets a local `main` instead.
 * The message of an unknown target repeats what was typed only when it cannot be a URL: many
 * commands print it as it is, and a URL holds a password, with or without its scheme.
 */
export function commandEnv(target: string | undefined, env: Env = process.env): Env {
  if (target !== undefined) {
    if (!isMigrateTarget(target)) {
      if (/[:@]/.test(target)) {
        throw new DbEnvError(
          `--target is not the name of a target (its value is not repeated here); use one of ${dbTargets.join(', ')}`,
        );
      }
      throw new DbEnvError(`unknown target "${target}"; use one of ${dbTargets.join(', ')}`);
    }
    return localDbEnv(target);
  }
  const hasUrls =
    nonEmpty(env.MIGRATOR_PLATFORM_DATABASE_URL) ??
    nonEmpty(env.PLATFORM_DATABASE_URL) ??
    nonEmpty(env.DISPATCH_TENANT_DATABASE_URL) ??
    nonEmpty(env[OPS_PLATFORM_URL]) ??
    nonEmpty(env[OPS_TENANT_URL]);
  return hasUrls || holdsRegionalUrls(env) ? env : localDbEnv('dev');
}

/** A process that serves requests has a platform URL, so it never comes to the scan of names. */
function holdsRegionalUrls(env: Env): boolean {
  if (!isRegionalDeployment(env)) return false;
  return Boolean(
    nonEmpty(env.CLIENT_PLATFORM_DATABASE_URL) ??
      nonEmpty(env.ADMIN_PLATFORM_DATABASE_URL) ??
      Object.keys(loadDispatchEnv(env).tenantUrls)[0],
  );
}

/**
 * The addresses of a role with more rights than the client's (the staff side has two), of the owner's finder, and those the
 * operator's shell holds for a switch-over (`SWITCH_<TARGET>_<VARIABLE>`).
 */
const FOREIGN_URL =
  /^(?:ADMIN|OPS|MIGRATOR|DISPATCH|BACKUP|FINDER|SWITCH)_(?:[A-Z0-9]+_)*DATABASE_URL(?:_|$)/;

/**
 * The names of the database addresses set in `env` that a process of the role `client` has no use
 * for, sorted. The website server names each in its health answer (@erp/server/sites, `health.ts`):
 * it answers strangers, so an address of a stronger role has no business in it.
 */
export const foreignDbUrls = (env: Env = process.env): string[] =>
  Object.keys(env)
    .filter((name) => FOREIGN_URL.test(name) && (env[name] ?? '').trim() !== '')
    .sort();

/** The value after `--target` in a command line, or undefined. */
export function targetFromArgs(argv: string[]): string | undefined {
  const i = argv.indexOf('--target');
  if (i >= 0) {
    const value = argv[i + 1];
    if (!value) throw new DbEnvError('--target needs a value');
    return value;
  }
  const inline = argv.find((a) => a.startsWith('--target='));
  return inline?.slice('--target='.length);
}

/** The names of this machine in an address. */
const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1', '::1']);

/** Whether a database URL leads to this machine; false for a text that is no URL. */
export function isLoopbackUrl(url: string): boolean {
  try {
    return LOOPBACK_NAMES.has(new URL(url).hostname.toLowerCase().replace(/^\[(.*)\]$/, '$1'));
  } catch {
    return false;
  }
}

/**
 * Where a database URL leads, whoever signs in: server, port and database. The pooled and the direct
 * name of a Neon endpoint are one server, and so are the names of this machine.
 */
export function placeOfUrl(url: string): string {
  const u = new URL(url);
  const host = u.hostname.toLowerCase().replace(/^([^.]+)-pooler\./, '$1.');
  return JSON.stringify([
    isLoopbackUrl(url) ? 'localhost' : host,
    u.port || '5432',
    decodeURIComponent(u.pathname),
  ]);
}
