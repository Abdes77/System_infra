// Custom domains of a workspace (SPEC R61): the platform row lives in `platform.tenant_domains`
// and is reached only through `platform_api.domain_request` and `domain_activate`; the DNS check
// goes through the hosting adapter. Every change writes an audit row and an outbox row in the
// tenant's database (`domain.request`, `domain.activate`, `domain.remove`). The job
// `domainRecheckJob` is the scheduled route's part of custom-domain safety (docs/design/part-01.md
// 2.7 and 4.4, item 1.10): it expires pending requests after 7 days, checks active domains again
// every hour, warns the tenant's admins at the first failure and disconnects a domain after 48
// hours of unbroken failure; the rules are `domainAction` of `./domain-rules.ts`. It also
// activates the pending domains whose record now verifies.
import {
  type Actor,
  type CustomDomain,
  commitChange,
  type DueDomain,
  getTenantDb,
  type ListedDomain,
  type PlatformApi,
  PlatformApiError,
  platformApi,
} from '@erp/db';
import { addDomain, checkDomain, type DnsRecord, removeDomain } from './adapters/hosting.ts';
import { scrubError } from './adapters/scrub.ts';
import type { CronJob } from './cron.ts';
import { appDomain, tenantDomain } from './domain.ts';
import {
  checkOutcomeOf,
  checkRecordArgument,
  type DomainAction,
  deactivatesAt,
  domainAction,
  pendingExpiresAt,
} from './domain-rules.ts';

/** A domain as the API shows it. */
export interface DomainView {
  hostname: string;
  status: 'pending' | 'active';
  verifiedAt: string | null;
  failingSince: string | null;
  expiresAt: string | null;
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

const viewOf = (d: ListedDomain, record: DnsRecord | null): DomainView => ({
  hostname: d.hostname,
  status: d.status,
  verifiedAt: d.verifiedAt ? d.verifiedAt.toISOString() : null,
  failingSince: d.status === 'active' && d.failingSince ? d.failingSince.toISOString() : null,
  expiresAt: d.status === 'pending' ? pendingExpiresAt(d.requestedAt).toISOString() : null,
  record: d.status === 'pending' ? record : null,
});

/** The tenant's custom domains with their clocks (`platform_api.domain_list`). */
const listedOf = (tenantId: string): Promise<ListedDomain[]> => platformApi().domain_list(tenantId);

/** `d` with its clocks; the row is read again, as `domain_request` and `domain_activate` give none. */
async function withClocks(tenantId: string, d: CustomDomain): Promise<ListedDomain> {
  const found = (await listedOf(tenantId)).find((x) => x.hostname === d.hostname);
  return found ?? { ...d, requestedAt: new Date(), checkedAt: null, failingSince: null };
}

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
  const all = await listedOf(tenantId);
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
    return viewOf(await withClocks(tenantId, created), record);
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
  if (found.status === 'active') return viewOf(await withClocks(tenantId, found), null);
  const check = await checkDomain(name);
  if (!check.verified) return viewOf(await withClocks(tenantId, found), check.record);
  const after = (await platformApi().domain_activate(tenantId, name)).find(
    (d) => d.hostname === name,
  );
  if (!after) return null;
  if (after.status === 'active') await audit(tenantId, actor, 'domain.activate', name);
  return viewOf(await withClocks(tenantId, after), check.record);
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

/**
 * Re-checks the pending domains of one tenant; returns the hostnames it activated. The names in
 * `skip` (requests that have expired and wait for the job to end them) are never activated.
 */
export async function recheckPendingDomains(
  tenantId: string,
  skip: ReadonlySet<string> = new Set(),
): Promise<string[]> {
  const activated: string[] = [];
  const pending = (await domainsOf(tenantId)).filter(
    (d) => d.status === 'pending' && !skip.has(d.hostname),
  );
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

/** At most this many domains of one tenant are worked on in one call of the job. */
export const DOMAINS_PER_CALL = 5;

/** What the job needs from outside, replaced in tests: the clock, the platform and the hosting. */
export interface DomainJobOptions {
  now?: () => Date;
  platform?: Pick<PlatformApi, 'domain_due' | 'domain_check_record' | 'domain_deactivate'>;
  hosting?: {
    check(hostname: string): Promise<{ verified: boolean }>;
    remove(hostname: string): Promise<void>;
  };
}

/**
 * The audit row and the outbox event of a rule of the job, in one transaction. The event topic
 * is handled by `./domain-events.ts`.
 */
async function noteChange(
  tenantId: string,
  action: 'domain.expire' | 'domain.warn' | 'domain.deactivate',
  topic: 'domains.expired' | 'domains.failing' | 'domains.deactivated',
  payload: { hostname: string } & Record<string, string | null>,
): Promise<void> {
  await commitChange(getTenantDb(tenantId), {
    actor: JOB_ACTOR,
    action,
    object: { kind: 'domain', id: payload.hostname },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => payload,
    audit: (result) => result,
    events: (result) => [{ topic, payload: result }],
  });
}

/**
 * Expiry and deactivation: the audit row and the event first, then the hosting, then the
 * platform row. If a later call throws, the next run does it all again, including the audit row
 * and the email (accepted, docs/DECISIONS.md). A hosting that cannot take the name off does not
 * keep it connected: the platform row goes anyway, as in `removeCustomDomain`.
 */
async function endDomain(
  tenantId: string,
  hostname: string,
  options: Required<DomainJobOptions>,
  note: () => Promise<void>,
): Promise<void> {
  await note();
  try {
    await options.hosting.remove(hostname);
  } catch (error) {
    console.error('domains: the hosting did not remove a domain', scrubError(error));
  }
  try {
    await options.platform.domain_deactivate(tenantId, hostname);
  } catch (error) {
    // The tenant removed it in the meantime: nothing is left to do.
    if (!(error instanceof PlatformApiError && error.code === 'DOMAIN_NOT_FOUND')) throw error;
  }
}

async function applyAction(
  tenantId: string,
  row: DueDomain,
  action: Exclude<DomainAction, 'none'>,
  now: Date,
  options: Required<DomainJobOptions>,
): Promise<void> {
  const hostname = row.hostname;
  if (action === 'expire') {
    return endDomain(tenantId, hostname, options, () =>
      noteChange(tenantId, 'domain.expire', 'domains.expired', { hostname }),
    );
  }
  if (action === 'deactivate') {
    return endDomain(tenantId, hostname, options, () =>
      noteChange(tenantId, 'domain.deactivate', 'domains.deactivated', {
        hostname,
        failingSince: row.failingSince ? row.failingSince.toISOString() : null,
      }),
    );
  }
  const outcome = await checkOutcomeOf(() => options.hosting.check(hostname));
  const ok = checkRecordArgument(outcome);
  if (ok === null) {
    // The hosting could not be asked: that is not a failure, the clocks stay as they are.
    if ('error' in outcome) {
      console.error('domains: the hosting could not be asked', scrubError(outcome.error));
    }
    return;
  }
  // Only the first failure warns (no `failing_since` before); the audit row and the event come
  // before the record, so a crash in between repeats the warning instead of losing it.
  if (!ok && row.failingSince === null) {
    await noteChange(tenantId, 'domain.warn', 'domains.failing', {
      hostname,
      deactivatesAt: deactivatesAt(now).toISOString(),
    });
  }
  try {
    await options.platform.domain_check_record(tenantId, hostname, ok);
  } catch (error) {
    // The tenant removed it in the meantime: nothing is left to check.
    if (!(error instanceof PlatformApiError && error.code === 'DOMAIN_NOT_FOUND')) throw error;
  }
}

/**
 * Applies the clock rules to the due domains of one tenant: the rows `domain_due` returns, those
 * `domainAction` has something to do with, at most `DOMAINS_PER_CALL` of them (oldest first).
 * Every domain is tried; the errors are returned, not thrown.
 */
export async function applyDomainRules(
  tenantId: string,
  options: DomainJobOptions = {},
): Promise<unknown[]> {
  return (await runDomainRules(tenantId, options)).failures;
}

/**
 * `applyDomainRules`, also returning every pending name that has expired, those beyond the limit
 * and those whose expiry failed included: the job must not activate them meanwhile.
 */
async function runDomainRules(
  tenantId: string,
  options: DomainJobOptions,
): Promise<{ failures: unknown[]; expired: Set<string> }> {
  const resolved: Required<DomainJobOptions> = {
    now: options.now ?? (() => new Date()),
    platform: options.platform ?? platformApi(),
    hosting: options.hosting ?? { check: checkDomain, remove: removeDomain },
  };
  const now = resolved.now();
  // The limit counts after `domainAction`: `domain_due` also returns pending rows that need no action.
  const due = (await resolved.platform.domain_due(tenantId))
    .map((row) => ({ row, action: domainAction(row, now) }))
    .filter(
      (w): w is { row: DueDomain; action: Exclude<DomainAction, 'none'> } => w.action !== 'none',
    );
  const expired = new Set(due.filter((w) => w.action === 'expire').map((w) => w.row.hostname));
  const work = due.slice(0, DOMAINS_PER_CALL);
  const failures: unknown[] = [];
  for (const { row, action } of work) {
    try {
      await applyAction(tenantId, row, action, now, resolved);
    } catch (error) {
      failures.push(error);
      console.error(
        `domains: ${action} of a domain failed for tenant ${tenantId}`,
        scrubError(error),
      );
    }
  }
  return { failures, expired };
}

/**
 * The job of the scheduled route: the route walks the tenants, the job applies the rules to one
 * of them (expiry, the hourly check, the warning, deactivation) and activates the pending
 * domains that verify. It throws after the whole tenant is done when a domain failed, so the
 * route counts the failure and the next call tries again.
 */
export function domainRecheckJob(options: DomainJobOptions = {}): CronJob {
  return {
    name: 'domain-recheck',
    async run(tenantId) {
      const { failures, expired } = await runDomainRules(tenantId, options);
      await recheckPendingDomains(tenantId, expired);
      if (failures.length > 0) {
        throw new Error(`domains: ${failures.length} domain(s) of tenant ${tenantId} failed`, {
          cause: failures[0],
        });
      }
    },
  };
}
