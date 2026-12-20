// A link into a tenant's app built without a request (the jobs that mail one: the invitation and
// the notification emails). The host is the hostname provisioning stored with the organization,
// taken only while `resolveTenant` answers that hostname with this tenant, active; the scheme
// follows `secureCookies()` and the port that of `APP_DOMAIN` (a local stack).
import { createAuth } from '../auth/index.ts';
import { instanceOf, secureCookies } from '../auth/instance.ts';
import { hostOfMetadata } from '../auth/members.ts';
import type { ClientAuth } from '../auth/types.ts';
import { resolveWorkspace } from '../domain.ts';

/** A bare hostname in lower case: labels and dots only, so no port, path, user or final dot. */
const HOSTNAME = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;

/** A failure with a fixed code and text: nothing of the tenant or the host is in it. */
export class TenantLinkError extends Error {
  constructor(
    readonly code: 'no_host',
    message: string,
  ) {
    super(message);
    this.name = 'TenantLinkError';
  }
}

/** `:<port>` when `APP_DOMAIN` carries a port (a local stack), else empty. */
function appDomainPort(): string {
  const port = (process.env.APP_DOMAIN ?? '').trim().match(/:(\d+)$/)?.[1];
  return port ? `:${port}` : '';
}

/**
 * The absolute address of `path` (it starts with `/`) on the host of `tenantId`. Throws
 * `TenantLinkError` `no_host` when the organization has no stored hostname that resolves to it,
 * active; `auth` is the sign-in instance whose store holds the organization (default: shared).
 */
export async function tenantLink(
  tenantId: string,
  path: string,
  auth?: ClientAuth,
): Promise<string> {
  if (!path.startsWith('/') || path.startsWith('//')) {
    throw new TypeError('tenantLink: the path must start with a single "/"');
  }
  const { adapter } = await instanceOf(auth ?? createAuth()).$context;
  const organization = await adapter.findOne<{ id: string; metadata?: unknown }>({
    model: 'organization',
    where: [{ field: 'id', value: tenantId }],
  });
  const stored = hostOfMetadata(organization?.metadata)?.trim().toLowerCase() ?? null;
  // `resolveTenant` drops a port and a final dot before it looks the name up, so a stored value
  // such as `<host>:8443` would be confirmed as `<host>` and then mailed with the port. Only a
  // bare hostname is taken: what is confirmed is then exactly what the link names.
  const host = stored && HOSTNAME.test(stored) ? stored : null;
  const resolved = host ? await resolveWorkspace(host) : null;
  if (!host || !resolved || resolved.tenantId !== tenantId || resolved.status !== 'active') {
    throw new TenantLinkError(
      'no_host',
      'the workspace has no hostname that resolves to it; nothing was mailed',
    );
  }
  const scheme = secureCookies() ? 'https' : 'http';
  return `${scheme}://${host}${appDomainPort()}${path}`;
}
