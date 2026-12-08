// Custom domains of a workspace (SPEC R61): the platform row lives in `platform.tenant_domains`
// and is reached only through `platform_api.domain_request` and `domain_activate`; the DNS check
// goes through the hosting adapter. Every change writes an audit row and an outbox row in the
// tenant's database (`domain.request`, `domain.activate`, `domain.remove`). The job
// `domainRecheckJob` re-checks the pending domains of a tenant on the scheduled route and
// activates those whose record now verifies.
import {
  type Actor,
  type CustomDomain,
  commitChange,
  getTenantDb,
  PlatformApiError,
  platformApi,
} from '@erp/db';
import { addDomain, checkDomain, type DnsRecord, removeDomain } from './adapters/hosting.ts';
import { scrubError } from './adapters/scrub.ts';
import type { CronJob } from './cron.ts';
import { appDomain, tenantDomain } from './domain.ts';

/** A domain as the API shows it. */
export interface DomainView {
  hostname: string;
  status: 'pending' | 'active';
  verifiedAt: string | null;
  record: DnsRecord | null;
}

/** The system actor of the scheduled job. */
const JOB_ACTOR: Actor = { userId: null, staffId: null, requestId: 'domains-recheck' };

/** The name as the platform function wants it: no spaces, lower case, no final dot. */
export const normaliseHostname = (hostname: string): string =>
  hostname.trim().toLowerCase().replace(/\.$/, '');

async function audit(
  tenantId: string,
  actor: Actor,
  action: 'domain.request' | 'domain.activate' | 'domain.remove',
  hostname: string,
): Promise<void> {
  await commitChange(getTenantDb(tenantId), {
    actor,
    action,
    object: { kind: 'domain', id: hostname },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => ({ hostname }),
    audit: (result) => result,
    events: (result) => [{ topic: action, payload: result }],
  });
}

const viewOf = (d: CustomDomain, record: DnsRecord | null): DomainView => ({
  hostname: d.hostname,
  status: d.status,
  verifiedAt: d.verifiedAt ? d.verifiedAt.toISOString() : null,
  record: d.status === 'pending' ? record : null,
});

/** The record of a pending domain; null when the hosting cannot be asked right now. */
async function recordOf(hostname: string): Promise<DnsRecord | null> {
  try {
    return (await checkDomain(hostname)).record;
  } catch (error) {
    console.error('domains: the hosting could not be asked', scrubError(error));
    return null;
  }
}

/** The tenant's custom domains. */
export async function domainsOf(tenantId: string): Promise<CustomDomain[]> {
  return platformApi().domain_activate(tenantId, null);
}

/** The tenant's custom domains, each pending one with the record to create. */
export async function listDomains(tenantId: string): Promise<DomainView[]> {
  const all = await domainsOf(tenantId);
  return Promise.all(
    all.map(async (d) => viewOf(d, d.status === 'pending' ? await recordOf(d.hostname) : null)),
  );
}

/**
 * Adds a pending domain and registers it with the hosting; throws `PlatformApiError`, or
 * `HostingConflictError` when the hosting already holds the name (the row is removed again).
 */
export async function requestDomain(
  tenantId: string,
  actor: Actor,
  hostname: string,
): Promise<DomainView> {
  const name = normaliseHostname(hostname);
  // The client app takes a host whose first label is `app` for the shared address
  // (apps/client/src/host.ts) and would show the tenant picker there, so such a name is refused.
  if (name.split('.')[0] === 'app') throw new PlatformApiError('RESERVED_HOSTNAME');
  // No custom name at or under either of the platform's domains (item 1.11). `domain_request`
  // compares with one of the tenant's subdomain rows only, which is not enough once a tenant has
  // a row under each domain.
  for (const domain of [appDomain(), tenantDomain()]) {
    if (domain !== '' && (name === domain || name.endsWith(`.${domain}`))) {
      throw new PlatformApiError('RESERVED_HOSTNAME');
    }
  }
  const created = await platformApi().domain_request(tenantId, name);
  try {
    const { record } = await addDomain(created.hostname);
    await audit(tenantId, actor, 'domain.request', created.hostname);
    return viewOf(created, record);
  } catch (error) {
    // Nothing is left half done: the pending row goes again when the hosting refused it.
    await platformApi().domain_activate(tenantId, created.hostname, true);
    throw error;
  }
}

/**
 * Checks the DNS of one of the tenant's domains and activates it when it verifies. Null when the
 * tenant has no such custom domain.
 */
export async function verifyDomain(
  tenantId: string,
  actor: Actor,
  hostname: string,
): Promise<DomainView | null> {
  const name = normaliseHostname(hostname);
  const found = (await domainsOf(tenantId)).find((d) => d.hostname === name);
  if (!found) return null;
  if (found.status === 'active') return viewOf(found, null);
  const check = await checkDomain(name);
  if (!check.verified) return viewOf(found, check.record);
  const after = (await platformApi().domain_activate(tenantId, name)).find(
    (d) => d.hostname === name,
  );
  if (!after) return null;
  if (after.status === 'active') await audit(tenantId, actor, 'domain.activate', name);
  return viewOf(after, check.record);
}

/**
 * Removes one of the tenant's domains and ends the sessions created on it; false when it has no
 * such custom domain.
 */
export async function removeCustomDomain(
  tenantId: string,
  actor: Actor,
  hostname: string,
): Promise<boolean> {
  const name = normaliseHostname(hostname);
  // The platform row first: from here on the name no longer resolves, whatever the hosting does.
  // `domain_deactivate` also ends every session of the tenant created on that name (design 2.7),
  // so a cookie of it is refused even if the name is connected again.
  try {
    await platformApi().domain_deactivate(tenantId, name);
  } catch (error) {
    if (error instanceof PlatformApiError && error.code === 'DOMAIN_NOT_FOUND') return false;
    throw error;
  }
  await audit(tenantId, actor, 'domain.remove', name);
  try {
    await removeDomain(name);
  } catch (error) {
    console.error('domains: the hosting did not remove a domain', scrubError(error));
  }
  return true;
}

/** Re-checks the pending domains of one tenant; returns the hostnames it activated. */
export async function recheckPendingDomains(tenantId: string): Promise<string[]> {
  const activated: string[] = [];
  const pending = (await domainsOf(tenantId)).filter((d) => d.status === 'pending');
  if (pending.length === 0) return activated;
  // A workspace that no longer has the feature keeps its pending rows but they do not activate.
  const runtime = await platformApi().tenant_runtime(tenantId);
  if (!runtime?.features.includes('domains.custom')) return activated;
  for (const d of pending) {
    try {
      if ((await verifyDomain(tenantId, JOB_ACTOR, d.hostname))?.status === 'active') {
        activated.push(d.hostname);
      }
    } catch (error) {
      console.error(
        `domains: re-check of a domain failed for tenant ${tenantId}`,
        scrubError(error),
      );
    }
  }
  return activated;
}

/** The job of the scheduled route: the route walks the tenants, the job re-checks one of them. */
export function domainRecheckJob(): CronJob {
  return {
    name: 'domain-recheck',
    async run(tenantId) {
      await recheckPendingDomains(tenantId);
    },
  };
}
