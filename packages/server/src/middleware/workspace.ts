// The staff workspace's address (docs/design/part-19.md 2.36): with `createApp`'s option
// `workspace`, the app serves one extra hostname, `host`, as an alias of one tenant's own host,
// `tenantHost`, and nothing else. Only the workspace deployment sets the option (from its
// variables WORKSPACE_HOST and WORKSPACE_TENANT_HOST, read there and never here); without it no
// stage of this file runs and nothing changes.
//   - every other hostname answers 404 on every path, before the open routes (`otherHostRefusal`);
//   - of the open routes only `/api/health` is mounted (`servesOpenRoute`);
//   - the host stage resolves `host` as `tenantHost` (`host.ts`);
//   - every route after the host stage answers 404 unless the tenant is active and its features
//     hold `staff` (`staffGate`), read through the same tenant-state reader as the oRPC stage.
import { normaliseHost } from '@erp/db';
import type { MiddlewareHandler } from 'hono';
import { adminHost, appDomain, isHostname, platformAppHost } from '../domain.ts';
import type { RouteModule } from '../routes/types.ts';
import type { AppEnv } from './context.ts';
import { fail } from './errors.ts';
import { hostnameOf } from './host.ts';
import type { RuntimeReader } from './tenant-state.ts';

/** `createApp`'s option: the workspace hostname and the tenant host it stands for. */
export interface WorkspaceOption {
  host: string;
  tenantHost: string;
}

/** The option as it is compared: both hostnames by `normaliseHost`. */
export interface WorkspaceAlias {
  host: string;
  tenantHost: string;
}

/** The feature key a tenant needs to be served on the workspace host. */
export const STAFF_FEATURE = 'staff';

/** The one open route served on the workspace host: the deployment's health check. */
const WORKSPACE_OPEN_ROUTE = 'health';

/** The platform's own addresses, which the workspace host may never be. */
function platformAddresses(): string[] {
  const domain = appDomain();
  return [platformAppHost(), domain === '' ? '' : `admin.${domain}`, adminHost(), domain].filter(
    (h) => h !== '',
  );
}

/**
 * The option, normalised and checked; throws when either name is blank or not a hostname, when
 * both are the same host, or when `host` is a platform address.
 */
export function workspaceAlias(option: WorkspaceOption): WorkspaceAlias {
  const host = normaliseHost(option.host ?? '');
  const tenantHost = normaliseHost(option.tenantHost ?? '');
  for (const [name, value] of [
    ['host', host],
    ['tenantHost', tenantHost],
  ] as const) {
    if (value === '') throw new Error(`createApp: workspace.${name} is blank`);
    if (!isHostname(value)) throw new Error(`createApp: workspace.${name} is not a hostname`);
  }
  if (host === tenantHost) {
    throw new Error('createApp: workspace.host and workspace.tenantHost are the same host');
  }
  if (platformAddresses().includes(host)) {
    throw new Error('createApp: workspace.host is a platform address');
  }
  return { host, tenantHost };
}

/** Whether the request's hostname is the workspace host. */
export const onWorkspaceHost = (request: Request, alias: WorkspaceAlias): boolean =>
  normaliseHost(hostnameOf(request)) === alias.host;

/** Every hostname but the workspace host answers 404, on every path. */
export function otherHostRefusal(alias: WorkspaceAlias): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!onWorkspaceHost(c.req.raw, alias)) return fail(c, 'NOT_FOUND');
    return next();
  };
}

/** Whether an open route module is mounted: all without the option, only health with it. */
export const servesOpenRoute = (m: RouteModule, alias: WorkspaceAlias | null): boolean =>
  m.stage === 'open' && (alias === null || m.name === WORKSPACE_OPEN_ROUTE);

/**
 * After the host stage, before usage: the tenant is active and its features hold `staff`, else
 * 404 on every route but the sign-out (`leaving`), which ends its session whatever the tenant holds.
 * `runtime` is the reader of the oRPC stage, so both see one state.
 */
export function staffGate(
  runtime: RuntimeReader,
  leaving: readonly string[] = [],
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const tenant = c.get('host')?.tenant;
    if (!tenant) return fail(c, 'NOT_FOUND');
    if (leaving.includes(`${c.req.method} ${c.req.path}`)) return next();
    const state = await runtime.get(tenant.id);
    if (state?.status !== 'active' || !state.features.includes(STAFF_FEATURE)) {
      return fail(c, 'NOT_FOUND');
    }
    return next();
  };
}
