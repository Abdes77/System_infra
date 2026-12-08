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
 * Why the domain settings are unfit for production, or null. Only when `APP_ENV` is
 * `production` (case and spaces do not count): `TENANT_DOMAIN` must be set, differ from
 * `APP_DOMAIN`, and neither may lie under the other. Outside production any setting passes, so a
 * local stack may use `TENANT_DOMAIN=ws.localhost:<port>` under `APP_DOMAIN=localhost:<port>`.
 */
export function domainSettingsProblem(): string | null {
  if ((process.env.APP_ENV ?? '').trim().toLowerCase() !== 'production') return null;
  const app = appDomain();
  const tenant = domainOf(process.env.TENANT_DOMAIN);
  if (tenant === '') return 'TENANT_DOMAIN is not set';
  if (tenant === app) return 'TENANT_DOMAIN equals APP_DOMAIN';
  if (app !== '' && (isUnder(tenant, app) || isUnder(app, tenant))) {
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
