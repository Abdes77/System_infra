// The two domains of the platform (docs/design/part-01.md section 2.8, item 1.11):
//   APP_DOMAIN     the platform's own addresses, `app.<APP_DOMAIN>` and `admin.<APP_DOMAIN>`;
//   TENANT_DOMAIN  the workspaces, `<name>.<TENANT_DOMAIN>`, exactly one label.
// Both are read lower case, without a port and without a trailing dot. A local stack sets
// `localhost:3000`, while request hostnames never carry a port, so every comparison with a
// hostname (`app.<domain>`, secure cookies on `localhost`) uses the domain without it.
// `packages/db/src/resolve-tenant.ts` reads the same two variables with the same rule (`@erp/db`
// cannot import this file).
import { HOSTING_CNAME_MISSING, hostingSettingsProblem } from './adapters/hosting.ts';

/** A domain setting as hostnames are compared with it: trimmed, lower case, no port, no trailing dot. */
function domainOf(value: string | undefined): string {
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

/** Whether `inner` is a name under `outer` (`a.b.c` is under `b.c`). */
const isUnder = (inner: string, outer: string): boolean => inner.endsWith(`.${outer}`);

/**
 * A domain setting that is a hostname: labels of letters, digits and hyphens, joined by dots. A
 * value with a scheme, a path, a second port, an empty label or any other character is not one;
 * no hostname of a request ever equals it or lies under it.
 */
const HOSTNAME =
  /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?([.][a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/;

const isProduction = (value: string | undefined): boolean =>
  (value ?? '').trim().toLowerCase() === 'production';

/**
 * Whether the refusal applies: `APP_ENV` is `production` (case and spaces do not count), or the
 * host itself says this is its production deployment (`VERCEL_ENV`, as F-15 reads it for the
 * preview tenant), so a missing or mistyped `APP_ENV` on the hosted production does not switch
 * the refusal off. An unset `APP_ENV` alone is not production here: suites and local entries
 * that leave it empty keep working.
 */
function refusalApplies(): boolean {
  return isProduction(process.env.APP_ENV) || isProduction(process.env.VERCEL_ENV);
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

/** Why the client API refuses to serve: the reason `/api/health` gives, and a line for the log. */
export interface SettingsRefusal {
  reason: string;
  problem: string;
}

/**
 * The first unfit setting of the client API, or null: the tenant domain (`tenant-domain-invalid`),
 * then the hosting's CNAME target (`hosting-cname-missing`).
 */
export function settingsRefusal(): SettingsRefusal | null {
  const domain = domainSettingsProblem();
  if (domain !== null) return { reason: TENANT_DOMAIN_INVALID, problem: domain };
  const hosting = hostingSettingsProblem();
  if (hosting !== null) return { reason: HOSTING_CNAME_MISSING, problem: hosting };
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
