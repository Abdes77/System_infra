// The two domains of the platform (docs/design/part-01.md section 2.8, item 1.11):
//   APP_DOMAIN     the platform's own addresses, `app.<APP_DOMAIN>` and `admin.<APP_DOMAIN>`;
//   TENANT_DOMAIN  the workspaces, `<name>.<TENANT_DOMAIN>`, exactly one label.
// Both are read lower case, without a port and without a trailing dot. A local stack sets
// `localhost:3000`, while request hostnames never carry a port, so every comparison with a
// hostname (`app.<domain>`, secure cookies on `localhost`) uses the domain without it.
// `packages/db/src/resolve-tenant.ts` reads the same two variables with the same rule (`@erp/db`
// cannot import this file).
//
// Test hosting (QDEP.2, `DEPLOY_MODE=test`): a free test deployment on a shared platform domain
// (`PLATFORM_DOMAINS`, fixed here, never read from the environment): `TENANT_DOMAIN` is that
// domain, the client project's host `APP_DOMAIN` and the admin project's host `ADMIN_HOST` are each
// one label under it. The mode is decided here only (`deployModeProblem`, `deployModeTest`); every
// other place asks these functions. A `DEPLOY_MODE` that is not honoured makes both APIs serve
// nothing (`deploy-mode-invalid`), and while `DEPLOY_MODE` is set at all the platform's own hosts
// never resolve to a workspace (`resolveWorkspace`). With `DEPLOY_MODE` unset nothing changes.
import {
  appRegionProblem,
  hostChanges,
  isRegionalDeployment,
  loadSecretKeys,
  platformApi,
  RESERVED_SUBDOMAINS,
  type ResolveTenantOptions,
  resolvableHost,
  resolveTenant,
  type TenantRef,
} from '@erp/db';
import { HOSTING_CNAME_MISSING, hostingSettingsProblem } from './adapters/hosting.ts';
import { aiTaskOverridesProblem } from './ai/tasks.ts';
import { ttlCache } from './middleware/cache.ts';

type Env = Record<string, string | undefined>;

/** A domain setting as hostnames are compared with it: trimmed, lower case, no port, no trailing dot. */
export function domainOf(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/:\d*$/, '').replace(/\.$/, '');
}

/** `APP_DOMAIN` trimmed, in lower case and without a port; `fallback` when it is unset or blank. */
export function appDomain(fallback = ''): string {
  const domain = domainOf(process.env.APP_DOMAIN);
  return domain === '' ? fallback : domain;
}

/**
 * The domain the workspaces live under: `TENANT_DOMAIN` trimmed, in lower case and without a
 * port. Unset or blank, it is `appDomain(fallback)`, in every environment: a production API with
 * that setting refuses to serve (`domainSettingsProblem`), resolution never refuses.
 */
export function tenantDomain(fallback = ''): string {
  const domain = domainOf(process.env.TENANT_DOMAIN);
  return domain === '' ? appDomain(fallback) : domain;
}

/**
 * The origin of a tenant's own endpoints, `https://<subdomain>.<tenantDomain()>`: the host the
 * open routes (workflow hooks, Calendly deliveries) resolve the tenant from. The subdomain is the
 * tenant's registered one (`email_tenant_info` of the platform), never a request's host, which
 * may be a custom domain.
 */
export async function tenantOrigin(tenantId: string): Promise<string> {
  const { subdomain } = await platformApi().email_tenant_info(tenantId);
  return `https://${subdomain}.${tenantDomain()}`;
}

/** Whether `inner` is a name under `outer` (`a.b.c` is under `b.c`). */
const isUnder = (inner: string, outer: string): boolean => inner.endsWith(`.${outer}`);

/**
 * A domain setting that is a hostname: labels of letters, digits and hyphens, joined by dots. A
 * value with a scheme, a path, a second port, an empty label or any other character is not one;
 * no hostname of a request ever equals it or lies under it.
 */
export const HOSTNAME =
  /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?([.][a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/;

/** Whether a normalised value is a hostname by the rule of the domain settings (`HOSTNAME`). */
export const isHostname = (value: string): boolean => HOSTNAME.test(value);

const isProduction = (value: string | undefined): boolean =>
  (value ?? '').trim().toLowerCase() === 'production';

/**
 * Whether the refusal applies: `APP_ENV` is `production` (case and spaces do not count), or the
 * host itself says this is its production deployment (`VERCEL_ENV`, as F-15 reads it for the
 * preview tenant), so a missing or mistyped `APP_ENV` on the hosted production does not switch
 * the refusal off. An unset `APP_ENV` alone is not production here: suites and local entries
 * that leave it empty keep working. `env` (default `process.env`) lets the readiness facts read
 * the environment they were given.
 */
export function refusalApplies(env: NodeJS.ProcessEnv = process.env): boolean {
  return isProduction(env.APP_ENV) || isProduction(env.VERCEL_ENV);
}

/**
 * Whether this process is a local run or a software test, where no proxy names the client and a
 * request without an address is not counted. Never in production, and never on a host that only
 * says or forgot what it is: the app must serve `localhost`, in a test also a reserved `.test` name.
 */
export function localRun(): boolean {
  const mode = (process.env.NODE_ENV ?? '').trim().toLowerCase();
  if (mode === 'production' || refusalApplies()) return false;
  const domain = `.${appDomain()}`;
  return domain.endsWith('.localhost') || (mode === 'test' && domain.endsWith('.test'));
}

/**
 * Why the domain settings are unfit for production, or null. Only in production (`APP_ENV` is
 * `production`, or `VERCEL_ENV` is): both `APP_DOMAIN` and `TENANT_DOMAIN` must be set and be
 * hostnames, they must differ, and neither may lie under the other. A missing or malformed
 * `APP_DOMAIN` is refused like a missing `TENANT_DOMAIN`: resolution keeps the platform's
 * addresses apart from the workspaces by comparing hostnames with both values, and a value no
 * hostname can match (`https://example.com`, `.example.com`) would switch that rule off without
 * a sign. Outside production any setting passes, so a local stack may use
 * `TENANT_DOMAIN=ws.localhost:<port>` under `APP_DOMAIN=localhost:<port>`.
 */
export function domainSettingsProblem(): string | null {
  // The honoured test shape lies one under the other by design (QDEP.2); `deployModeProblem`
  // checked it more narrowly than this rule would.
  if (deployModeTest()) return null;
  if (!refusalApplies()) return null;
  const app = appDomain();
  const tenant = domainOf(process.env.TENANT_DOMAIN);
  if (tenant === '') return 'TENANT_DOMAIN is not set';
  if (app === '') return 'APP_DOMAIN is not set';
  if (!HOSTNAME.test(app)) return 'APP_DOMAIN is not a hostname';
  if (!HOSTNAME.test(tenant)) return 'TENANT_DOMAIN is not a hostname';
  if (tenant === app) return 'TENANT_DOMAIN equals APP_DOMAIN';
  if (isUnder(tenant, app) || isUnder(app, tenant)) {
    return 'TENANT_DOMAIN and APP_DOMAIN lie one under the other';
  }
  return null;
}

/** The reason `/api/health` gives while `domainSettingsProblem()` is not null. */
export const TENANT_DOMAIN_INVALID = 'tenant-domain-invalid';

/** The reason `/api/health` gives while `deployModeProblem()` is not null. */
export const DEPLOY_MODE_INVALID = 'deploy-mode-invalid';

/**
 * The shared platform domains a test deployment may live under: fixed in code, never read from
 * the environment, so no setting can widen the test mode to another domain.
 */
export const PLATFORM_DOMAINS: readonly string[] = Object.freeze(['vercel.app']);

/** `DEPLOY_MODE` trimmed and in lower case; an empty string when unset or blank. */
export function deployMode(env: Env = process.env): string {
  return (env.DEPLOY_MODE ?? '').trim().toLowerCase();
}

/** `ADMIN_HOST` (the admin project's own host in test mode) as domains are compared. */
export function adminHost(env: Env = process.env): string {
  return domainOf(env.ADMIN_HOST);
}

/** The listed reserved names (tenancy.md §3), which no platform host of test hosting may be. */
const RESERVED_NAMES: ReadonlySet<string> = new Set(RESERVED_SUBDOMAINS);

/**
 * The `APP_ENV` values that switch on local-only defaults (a public sign-in secret, fixtures):
 * never on a hosted test, which uses `staging`.
 */
const LOCAL_APP_ENVS = new Set(['development', 'test']);

/** An `APP_ENV` value test hosting takes (trimmed, lower case): letters, digits, `-` and `_`. */
const APP_ENV_NAME = /^[a-z0-9][a-z0-9_-]*$/;

/** The one label of `host` directly under `domain`, or null when it is not exactly one label. */
function labelUnder(host: string, domain: string): string | null {
  if (!isUnder(host, domain)) return null;
  const label = host.slice(0, -(domain.length + 1));
  return label === '' || label.includes('.') ? null : label;
}

/**
 * Why `DEPLOY_MODE` cannot be honoured, or null (also when it is unset). It is honoured only when
 * all hold: it is `test`; `APP_ENV` is set, a plain name (letters, digits, `-`, `_`), not
 * `production` (case, spaces, quotes and other characters around or inside it do not count) and
 * not a local one (`development`, `test`); `TENANT_DOMAIN` is exactly one of `PLATFORM_DOMAINS`;
 * `APP_DOMAIN` and `ADMIN_HOST` are hostnames, each exactly one label under it, not a listed
 * reserved name (`app`, `admin`, `www`, ...; a look-alike such as `erp-test-admin` is allowed, and
 * never resolves to a workspace anyway), and different from each other. `VERCEL_ENV=production`
 * alone does not refuse it: every production deployment of a free Vercel project carries it.
 */
export function deployModeProblem(env: Env = process.env): string | null {
  const mode = deployMode(env);
  if (mode === '') return null;
  if (mode !== 'test') return 'DEPLOY_MODE is not a known mode (only test)';
  const appEnv = (env.APP_ENV ?? '').trim().toLowerCase();
  if (appEnv === '') return 'DEPLOY_MODE=test needs APP_ENV (staging)';
  // `production` behind quotes, inner spaces, dots or invisible characters (`"production"`,
  // `production` and a zero-width space) is production too; any other value must be a plain name.
  if (appEnv.replace(/[^a-z0-9]/g, '') === 'production') {
    return 'DEPLOY_MODE=test is refused with APP_ENV=production';
  }
  if (!APP_ENV_NAME.test(appEnv)) {
    return 'DEPLOY_MODE=test needs APP_ENV to be a plain name (staging)';
  }
  if (LOCAL_APP_ENVS.has(appEnv)) {
    return 'DEPLOY_MODE=test is refused with a local APP_ENV (development, test): use staging';
  }
  const tenant = domainOf(env.TENANT_DOMAIN);
  if (!PLATFORM_DOMAINS.includes(tenant)) {
    return `DEPLOY_MODE=test needs TENANT_DOMAIN to be a shared platform domain (${PLATFORM_DOMAINS.join(', ')})`;
  }
  const app = domainOf(env.APP_DOMAIN);
  const admin = adminHost(env);
  for (const [name, host] of [
    ['APP_DOMAIN', app],
    ['ADMIN_HOST', admin],
  ] as const) {
    if (host === '') return `DEPLOY_MODE=test needs ${name}`;
    if (!HOSTNAME.test(host)) return `${name} is not a hostname`;
    const label = labelUnder(host, tenant);
    if (label === null) return `DEPLOY_MODE=test needs ${name} to be one label under TENANT_DOMAIN`;
    if (RESERVED_NAMES.has(label)) return `${name} is a reserved name`;
  }
  if (app === admin) return 'DEPLOY_MODE=test needs APP_DOMAIN and ADMIN_HOST to differ';
  return null;
}

/** Whether the test hosting mode is on: `DEPLOY_MODE=test` and `deployModeProblem()` is null. */
export function deployModeTest(env: Env = process.env): boolean {
  return deployMode(env) === 'test' && deployModeProblem(env) === null;
}

/**
 * The client's platform address: `APP_DOMAIN` itself in test mode, else `app.<APP_DOMAIN>`; an
 * empty string when `APP_DOMAIN` is unset and `fallback` is empty.
 */
export function platformAppHost(fallback = ''): string {
  const domain = appDomain(fallback);
  if (domain === '') return '';
  return deployModeTest() ? domain : `app.${domain}`;
}

/**
 * The platform's own hosts that lie where a workspace could: `APP_DOMAIN` and `ADMIN_HOST` while
 * `DEPLOY_MODE` is set (honoured or not); none while it is unset, where the rules of
 * `resolveTenant` already keep the platform's addresses apart.
 */
export function platformHosts(env: Env = process.env): string[] {
  if (deployMode(env) === '') return [];
  return [domainOf(env.APP_DOMAIN), adminHost(env)].filter((h) => h !== '');
}

/** Whether `hostname` (any case, a port, a trailing dot) is one of `platformHosts()`. */
export function isPlatformHost(hostname: string): boolean {
  const hosts = platformHosts();
  return hosts.length > 0 && hosts.includes(domainOf(hostname));
}

/** Whether a workspace named `subdomain` would take one of `platformHosts()`. */
export function isPlatformSubdomain(subdomain: string): boolean {
  const domain = tenantDomain();
  return domain !== '' && isPlatformHost(`${subdomain.trim().toLowerCase()}.${domain}`);
}

/** Whether `resolveTenant` honours a preview name (tenancy.md §4.2, the same rule). */
const previewHonoured = (): boolean => {
  const env = (process.env.APP_ENV ?? '').trim().toLowerCase();
  return env !== '' && env !== 'production';
};

/**
 * `resolveTenant`, except that a platform host (`platformHosts()`) is never a workspace, by its
 * hostname or by an honoured preview name. Every caller in this package that turns a hostname
 * into a tenant goes through it: a `tenant_domains` row for a platform host changes nothing.
 */
export async function resolveWorkspace(
  hostname: string,
  opts: ResolveTenantOptions = {},
): Promise<TenantRef | null> {
  if (platformHosts().length > 0) {
    const preview =
      opts.previewTenant && previewHonoured()
        ? `${opts.previewTenant.trim().toLowerCase()}.${tenantDomain()}`
        : null;
    if (isPlatformHost(preview ?? hostname)) return null;
  }
  return resolveTenant(hostname, opts);
}

/**
 * Whether `host` is the platform's own: a workspace's host or custom domain, or (test hosting)
 * one of `platformHosts()`, which never resolve to a workspace. No call of tenant configuration
 * may go to such a host.
 */
export async function isOwnHost(host: string): Promise<boolean> {
  return isPlatformHost(host) || (await resolveWorkspace(host)) !== null;
}

/**
 * How long the request path keeps a hostname's tenant (`workspaceResolver`): a few seconds, far
 * below the 30 s of the tenant-state cache (`RUNTIME_TTL_MS`), so a host that moved in another
 * process answers its new tenant within this time at most.
 */
export const HOST_CACHE_MS = 2_000;

/** `resolveWorkspace` with a short cache of found tenants; one per app (`createApp`). */
export interface WorkspaceResolver {
  resolve(hostname: string, opts?: ResolveTenantOptions): Promise<TenantRef | null>;
}

/**
 * `resolveWorkspace` for the request path, which asks it on every request: a found tenant is kept
 * for `HOST_CACHE_MS` (KL1, docs/DECISIONS.md T06CS11a), so a flood of one tenant does not queue
 * every other tenant's lookup behind its own on the platform pool. The rules of isolation:
 * - the key is the hostname `resolveTenant` would look up (normalised, after the preview
 *   substitution: `resolvableHost`), nothing else of the request; the platform-host rule of
 *   `resolveWorkspace` is applied before the cache, on every request;
 * - no tenant (null) is never kept, so a new tenant or domain resolves at once;
 * - the whole cache is dropped when this process changed a hostname's tenant (`hostChanges` of
 *   `@erp/db`: a tenant provisioned, a custom domain requested, activated, checked or ended), and
 *   a lookup that started before such a change is not kept;
 * - a closed tenant is kept with its status, so the host stage refuses it; the tenant-state stage
 *   still reads the state of every admitted request.
 */
export function workspaceResolver(now: () => number = Date.now): WorkspaceResolver {
  let cache = ttlCache<TenantRef>(HOST_CACHE_MS, now);
  let seen = hostChanges();
  return {
    async resolve(hostname, opts = {}) {
      if (platformHosts().length > 0) {
        const preview =
          opts.previewTenant && previewHonoured()
            ? `${opts.previewTenant.trim().toLowerCase()}.${tenantDomain()}`
            : null;
        if (isPlatformHost(preview ?? hostname)) return null;
      }
      const host = resolvableHost(hostname, opts);
      if (host === null) return null;
      const changes = hostChanges();
      if (changes !== seen) {
        cache = ttlCache<TenantRef>(HOST_CACHE_MS, now);
        seen = changes;
      }
      const cached = cache.get(host);
      if (cached) return cached;
      const ref = await platformApi().resolve_host(host);
      // Kept only when no hostname changed in this process since the read began (a later lookup
      // may have started a fresh cache meanwhile: this answer must not land in it).
      if (ref && hostChanges() === changes) cache.set(host, ref);
      return ref;
    },
  };
}

/** Why the client API refuses to serve: the reason `/api/health` gives, and a line for the log. */
export interface SettingsRefusal {
  reason: string;
  problem: string;
}

/**
 * The first unfit setting of the staff API, or null: the test hosting mode
 * (`deploy-mode-invalid`), then the tenant domain (`tenant-domain-invalid`).
 */
export function staffSettingsRefusal(): SettingsRefusal | null {
  const mode = deployModeProblem();
  if (mode !== null) return { reason: DEPLOY_MODE_INVALID, problem: mode };
  const domain = domainSettingsProblem();
  if (domain !== null) return { reason: TENANT_DOMAIN_INVALID, problem: domain };
  return null;
}

/** The reason `/api/health` gives while `aiTaskOverridesProblem()` is not null. */
export const AI_TASK_OVERRIDES_INVALID = 'ai-task-overrides-invalid';

/** The reason `/api/health` gives while `appRegionProblem()` is not null. */
export const APP_REGION_INVALID = 'app-region-invalid';

/** Whether this regional deployment has no key that could open a credential of its databases. */
export function databaseKeysMissing(): boolean {
  if (!isRegionalDeployment()) return false;
  try {
    return loadSecretKeys().length === 0;
  } catch {
    // Malformed: it opens nothing either. The error would name the entry; the reason is enough.
    return true;
  }
}

/**
 * The first unfit setting of the client API, or null: the test hosting mode
 * (`deploy-mode-invalid`), the tenant domain (`tenant-domain-invalid`), the hosting's CNAME
 * target (`hosting-cname-missing`), then the AI task overrides (`ai-task-overrides-invalid`,
 * in every environment: a malformed `AI_TASK_OVERRIDES` would fail every model call), then the
 * region (`app-region-invalid`, in every environment: a deployment of no region serves nobody).
 */
export function settingsRefusal(): SettingsRefusal | null {
  const mode = deployModeProblem();
  if (mode !== null) return { reason: DEPLOY_MODE_INVALID, problem: mode };
  const domain = domainSettingsProblem();
  if (domain !== null) return { reason: TENANT_DOMAIN_INVALID, problem: domain };
  const hosting = hostingSettingsProblem();
  if (hosting !== null) return { reason: HOSTING_CNAME_MISSING, problem: hosting };
  const overrides = aiTaskOverridesProblem();
  if (overrides !== null) return { reason: AI_TASK_OVERRIDES_INVALID, problem: overrides };
  const region = appRegionProblem();
  if (region !== null) return { reason: APP_REGION_INVALID, problem: region };
  return null;
}

/** The answer of every route of an API whose settings are unfit (503), naming the `reason`. */
export function domainSettingsResponse(
  requestId?: string,
  reason: string = TENANT_DOMAIN_INVALID,
): Response {
  return new Response(JSON.stringify({ ok: false, reason }), {
    status: 503,
    headers: {
      'content-type': 'application/json',
      ...(requestId ? { 'x-request-id': requestId } : {}),
    },
  });
}
