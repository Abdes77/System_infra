// Custom domains of a workspace (SPEC R61) and of its portal (docs/design/part-20.md 2.23, T20E):
// one implementation serves both, each described by a `DomainSurface`. The workspace's platform
// row lives in `platform.tenant_domains` and is reached only through `platform_api.domain_*`; the
// portal's lives in `platform.portal_domains`, reached only through `platform_api.portal_domain_*`.
// The DNS check goes through the hosting adapter, on the surface's hosting project (`client` or
// `portal`). Every change writes an audit row and an outbox row in the tenant's database
// (`domain.request`, `domain.activate`, `domain.remove`; `portal.domain.request`,
// `portal.domain.activate`, `portal.domain.removed`). A portal name's sessions
// (`tenant.portal_sessions`) end with the name, in a `commitChange` of their own after the
// platform row: no SQL names platform and tenant tables together (design 3.3).
//
// The job `domainRecheckJob` is the scheduled route's part of custom-domain safety
// (docs/design/part-01.md 2.7 and 4.4, item 1.10): it expires pending requests after 7 days,
// checks active domains again every hour, warns the tenant's admins at the first failure and
// disconnects a domain after 48 hours of unbroken failure; the rules are `domainAction` of
// `./domain-rules.ts`. It also activates the pending domains whose record now verifies.
import type { FeatureKey } from '@erp/config';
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
  type TenantWriteTx,
} from '@erp/db';
import {
  addDomain,
  checkDomain,
  type DnsRecord,
  type HostingProject,
  HostingUnavailableError,
  hostingAvailable,
  removeDomain,
} from './adapters/hosting.ts';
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
import { portalDomain } from './portal/domain.ts';
import { dropPortalDomain } from './portal/host.ts';
import { sessionHostOf } from './portal/session.ts';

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

/** Whether `name` is `domain` or lies under it; an empty `domain` holds nothing. */
const atOrUnder = (name: string, domain: string): boolean =>
  domain !== '' && (name === domain || name.endsWith(`.${domain}`));

/** The platform functions of one kind of custom name. */
export interface DomainPlatform {
  /** The tenant's names with their clocks, oldest first. */
  list(tenantId: string): Promise<ListedDomain[]>;
  /** Adds a pending name and returns it; throws `PlatformApiError` as the function raises. */
  request(tenantId: string, hostname: string): Promise<CustomDomain>;
  /**
   * Activates the tenant's pending name (its DNS verified) and returns the tenant's names; a name
   * the tenant does not have is not among them.
   */
  activate(tenantId: string, hostname: string): Promise<CustomDomain[]>;
  /** Takes back a pending name whose request the hosting refused. */
  withdraw(tenantId: string, hostname: string): Promise<void>;
  /** Deletes the tenant's name; `PlatformApiError` `DOMAIN_NOT_FOUND` when it has no such name. */
  deactivate(tenantId: string, hostname: string): Promise<void>;
}

/**
 * One kind of custom name: its platform functions, its hosting project, its feature key, its
 * audit actions and object kind, the domains no name may lie at or under, and what happens when a
 * name becomes active and after a name ends.
 */
export interface DomainSurface {
  /** The prefix of log lines. */
  readonly label: string;
  readonly platform: () => DomainPlatform;
  readonly project: HostingProject;
  readonly feature: FeatureKey;
  /** The `object.kind` of the audit rows. */
  readonly object: string;
  /** The action and event topic of a request and of an activation. */
  readonly actions: { readonly request: string; readonly activate: string };
  /** The domains a name may not equal or lie under; refused before the platform is asked. */
  readonly reserved: () => string[];
  /** A further rule of the surface: true refuses the name as reserved. */
  readonly refuses?: (name: string) => boolean;
  /**
   * Work inside the activation's `commitChange`, after the platform row became active; its
   * result joins the audit detail and the event payload.
   */
  readonly onActivate?: (tx: TenantWriteTx, hostname: string) => Promise<Record<string, number>>;
  /**
   * What happens once the tenant removed a name and its platform row is gone, before the hosting
   * is asked (the audit row and whatever else must end with the name).
   */
  readonly afterRemove: (tenantId: string, actor: Actor, hostname: string) => Promise<void>;
}

/** The audit row and outbox event of a change of the surface, in one transaction. */
async function audit(
  surface: DomainSurface,
  tenantId: string,
  actor: Actor,
  action: string,
  hostname: string,
  apply: (tx: TenantWriteTx) => Promise<Record<string, number>> = async () => ({}),
): Promise<void> {
  await commitChange(getTenantDb(tenantId), {
    actor,
    action,
    object: { kind: surface.object, id: hostname },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => ({ hostname, ...(await apply(tx)) }),
    audit: (result) => result,
    events: (result) => [{ topic: action, payload: result }],
  });
}

/** The action and event of a portal name the tenant removed (design 3.3). */
export const PORTAL_DOMAIN_REMOVED = 'portal.domain.removed';

/** How a deletion of a portal name's sessions is recorded: its action and event, and more detail. */
export interface PortalSessionsEnd {
  action: string;
  topic: string;
  detail?: Record<string, string | null>;
}

/** The `tenant.portal_sessions` rows of the tenant made on `hostname`; how many went. */
async function deletePortalSessionsOn(tx: TenantWriteTx, hostname: string): Promise<number> {
  const gone = await tx.query(
    `delete from tenant.portal_sessions where tenant_id = $1::uuid and host = $2 returning id`,
    [tx.tenantId, sessionHostOf(`https://${hostname}/`)],
  );
  return gone.length;
}

/**
 * Ends every portal session of the tenant made on `hostname` (stored as `sessionHostOf` gives it)
 * in one `commitChange`: by default action and event `portal.domain.removed`, audit detail and
 * payload `{ hostname, sessionsEnded, ...detail }`. The name's platform row must already be gone
 * (or inactive), so no new session is made on it meanwhile. Returns how many sessions ended. Also
 * for the job's expiry and deactivation of a portal name (T20ES03b).
 */
export async function endPortalSessions(
  tenantId: string,
  actor: Actor,
  hostname: string,
  end: PortalSessionsEnd = { action: PORTAL_DOMAIN_REMOVED, topic: PORTAL_DOMAIN_REMOVED },
): Promise<number> {
  const name = normaliseHostname(hostname);
  return commitChange(getTenantDb(tenantId), {
    actor,
    action: end.action,
    object: { kind: 'portal_domain', id: name },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => deletePortalSessionsOn(tx, name),
    audit: (sessionsEnded) => ({ hostname: name, sessionsEnded, ...end.detail }),
    events: (sessionsEnded) => [
      { topic: end.topic, payload: { hostname: name, sessionsEnded, ...end.detail } },
    ],
  });
}

/** The workspace's own names: `platform.tenant_domains` on the client hosting project (T01A). */
export const WORKSPACE_DOMAINS: DomainSurface = {
  label: 'domains',
  platform: () => {
    const api = platformApi();
    return {
      list: (tenantId) => api.domain_list(tenantId),
      request: (tenantId, hostname) => api.domain_request(tenantId, hostname),
      activate: (tenantId, hostname) => api.domain_activate(tenantId, hostname),
      withdraw: async (tenantId, hostname) => {
        await api.domain_activate(tenantId, hostname, true);
      },
      // `domain_deactivate` also ends every session of the tenant created on that name (design
      // 2.7), so a cookie of it is refused even if the name is connected again.
      deactivate: async (tenantId, hostname) => {
        await api.domain_deactivate(tenantId, hostname);
      },
    };
  },
  project: 'client',
  feature: 'domains.custom',
  object: 'domain',
  actions: { request: 'domain.request', activate: 'domain.activate' },
  // No custom name at or under the platform's domains (item 1.11), nor at or under the portals'
  // (T20E). `domain_request` compares with one of the tenant's subdomain rows only, which is not
  // enough once a tenant has a row under each domain.
  reserved: () => [appDomain(), tenantDomain(), portalDomain()],
  // The client app takes a host whose first label is `app` for the shared address
  // (apps/client/src/host.ts) and would show the tenant picker there, so such a name is refused.
  refuses: (name) => name.split('.')[0] === 'app',
  afterRemove: (tenantId, actor, hostname) =>
    audit(WORKSPACE_DOMAINS, tenantId, actor, 'domain.remove', hostname),
};

/**
 * The portal's own names (docs/design/part-20.md 2.23 and 3.3): `platform.portal_domains` on the
 * portal hosting project. Activation ends the sessions already made on the name (a name connected
 * again never revives an old cookie); removal drops the name from this process's resolve cache
 * (other processes keep it at most 30 s, without sessions) and ends its sessions.
 */
export const PORTAL_DOMAINS: DomainSurface = {
  label: 'portal domains',
  platform: () => {
    const api = platformApi();
    return {
      list: (tenantId) => api.portal_domain_request(tenantId, null),
      request: async (tenantId, hostname) => {
        const all = await api.portal_domain_request(tenantId, hostname);
        const created = all.find((d) => d.hostname === hostname);
        if (!created) throw new PlatformApiError('DOMAIN_NOT_FOUND');
        return created;
      },
      activate: async (tenantId, hostname) => {
        try {
          return await api.portal_domain_activate(tenantId, hostname);
        } catch (error) {
          if (error instanceof PlatformApiError && error.code === 'DOMAIN_NOT_FOUND') {
            return api.portal_domain_request(tenantId, null);
          }
          throw error;
        }
      },
      withdraw: (tenantId, hostname) => api.portal_domain_deactivate(tenantId, hostname),
      deactivate: (tenantId, hostname) => api.portal_domain_deactivate(tenantId, hostname),
    };
  },
  project: 'portal',
  feature: 'portal.domains',
  object: 'portal_domain',
  actions: { request: 'portal.domain.request', activate: 'portal.domain.activate' },
  reserved: () => [appDomain(), tenantDomain(), portalDomain()],
  onActivate: async (tx, hostname) => ({
    sessionsEnded: await deletePortalSessionsOn(tx, hostname),
  }),
  afterRemove: async (tenantId, actor, hostname) => {
    dropPortalDomain(hostname);
    await endPortalSessions(tenantId, actor, hostname);
  },
};

/** Whether the portal's own names can be used: the portal hosting project is (`hostingAvailable`). */
export const portalDomainsAvailable = (): boolean => hostingAvailable(PORTAL_DOMAINS.project);

const viewOf = (d: ListedDomain, record: DnsRecord | null): DomainView => ({
  hostname: d.hostname,
  status: d.status,
  verifiedAt: d.verifiedAt ? d.verifiedAt.toISOString() : null,
  failingSince: d.status === 'active' && d.failingSince ? d.failingSince.toISOString() : null,
  expiresAt: d.status === 'pending' ? pendingExpiresAt(d.requestedAt).toISOString() : null,
  record: d.status === 'pending' ? record : null,
});

/** `d` with its clocks; the row is read again, as the request and the activation give none. */
async function withClocks(
  surface: DomainSurface,
  tenantId: string,
  d: CustomDomain,
): Promise<ListedDomain> {
  const found = (await surface.platform().list(tenantId)).find((x) => x.hostname === d.hostname);
  return found ?? { ...d, requestedAt: new Date(), checkedAt: null, failingSince: null };
}

/**
 * The record of a pending domain; null when the hosting cannot be asked right now, or not at all
 * (the surface's project is unavailable: it is not asked then).
 */
async function recordOf(surface: DomainSurface, hostname: string): Promise<DnsRecord | null> {
  if (!hostingAvailable(surface.project)) return null;
  try {
    return (await checkDomain(hostname, surface.project)).record;
  } catch (error) {
    console.error(`${surface.label}: the hosting could not be asked`, scrubError(error));
    return null;
  }
}

/** The tenant's custom domains. */
export async function domainsOf(tenantId: string): Promise<CustomDomain[]> {
  return platformApi().domain_activate(tenantId, null);
}

/** The tenant's names of the surface, each pending one with the record to create. */
export async function listDomainsOn(
  surface: DomainSurface,
  tenantId: string,
): Promise<DomainView[]> {
  const all = await surface.platform().list(tenantId);
  return Promise.all(
    all.map(async (d) =>
      viewOf(d, d.status === 'pending' ? await recordOf(surface, d.hostname) : null),
    ),
  );
}

/** The tenant's custom domains, each pending one with the record to create. */
export const listDomains = (tenantId: string): Promise<DomainView[]> =>
  listDomainsOn(WORKSPACE_DOMAINS, tenantId);

/**
 * Adds a pending name of the surface and registers it with the surface's hosting project; throws
 * `PlatformApiError` (`RESERVED_HOSTNAME` before the platform is asked for a name at or under a
 * reserved domain), `HostingConflictError` when the hosting already holds the name (the row is
 * removed again), or `HostingUnavailableError` before anything is asked when the project cannot
 * be used.
 */
export async function requestDomainOn(
  surface: DomainSurface,
  tenantId: string,
  actor: Actor,
  hostname: string,
): Promise<DomainView> {
  if (!hostingAvailable(surface.project)) throw new HostingUnavailableError(surface.project);
  const name = normaliseHostname(hostname);
  if (surface.refuses?.(name)) throw new PlatformApiError('RESERVED_HOSTNAME');
  for (const domain of surface.reserved()) {
    if (atOrUnder(name, domain)) throw new PlatformApiError('RESERVED_HOSTNAME');
  }
  const platform = surface.platform();
  const created = await platform.request(tenantId, name);
  try {
    const { record } = await addDomain(created.hostname, surface.project);
    await audit(surface, tenantId, actor, surface.actions.request, created.hostname);
    return viewOf(await withClocks(surface, tenantId, created), record);
  } catch (error) {
    // Nothing is left half done: the pending row goes again when the hosting refused it.
    await platform.withdraw(tenantId, created.hostname);
    throw error;
  }
}

/**
 * Adds a pending domain and registers it with the hosting; throws `PlatformApiError`, or
 * `HostingConflictError` when the hosting already holds the name (the row is removed again).
 */
export const requestDomain = (
  tenantId: string,
  actor: Actor,
  hostname: string,
): Promise<DomainView> => requestDomainOn(WORKSPACE_DOMAINS, tenantId, actor, hostname);

/**
 * Checks the DNS of one of the tenant's names of the surface and activates it when it verifies.
 * Null when the tenant has no such name, or when the surface's hosting project cannot be used
 * (nothing is asked then).
 */
export async function verifyDomainOn(
  surface: DomainSurface,
  tenantId: string,
  actor: Actor,
  hostname: string,
): Promise<DomainView | null> {
  if (!hostingAvailable(surface.project)) return null;
  const name = normaliseHostname(hostname);
  const platform = surface.platform();
  const found = (await platform.list(tenantId)).find((d) => d.hostname === name);
  if (!found) return null;
  if (found.status === 'active') return viewOf(found, null);
  const check = await checkDomain(name, surface.project);
  if (!check.verified) return viewOf(found, check.record);
  const after = (await platform.activate(tenantId, name)).find((d) => d.hostname === name);
  if (!after) return null;
  if (after.status === 'active') {
    await audit(surface, tenantId, actor, surface.actions.activate, name, (tx) =>
      surface.onActivate ? surface.onActivate(tx, name) : Promise.resolve({}),
    );
  }
  return viewOf(await withClocks(surface, tenantId, after), check.record);
}

/**
 * Checks the DNS of one of the tenant's domains and activates it when it verifies. Null when the
 * tenant has no such custom domain.
 */
export const verifyDomain = (
  tenantId: string,
  actor: Actor,
  hostname: string,
): Promise<DomainView | null> => verifyDomainOn(WORKSPACE_DOMAINS, tenantId, actor, hostname);

/**
 * Removes one of the tenant's names of the surface and ends what ends with it; false when it has
 * no such name. The platform row first: from here on the name no longer resolves, whatever the
 * hosting does. Then the surface's `afterRemove` (the audit row; for a portal name the drop from
 * this process's cache and the end of its sessions), then the hosting: an error there is logged,
 * and a project that cannot be used is not asked (logged too).
 */
export async function removeDomainOn(
  surface: DomainSurface,
  tenantId: string,
  actor: Actor,
  hostname: string,
): Promise<boolean> {
  const name = normaliseHostname(hostname);
  try {
    await surface.platform().deactivate(tenantId, name);
  } catch (error) {
    if (error instanceof PlatformApiError && error.code === 'DOMAIN_NOT_FOUND') return false;
    throw error;
  }
  await surface.afterRemove(tenantId, actor, name);
  if (!hostingAvailable(surface.project)) {
    console.error(
      `${surface.label}: the ${surface.project} hosting project is not configured; the hosting was not asked to remove a domain`,
    );
    return true;
  }
  try {
    await removeDomain(name, surface.project);
  } catch (error) {
    console.error(`${surface.label}: the hosting did not remove a domain`, scrubError(error));
  }
  return true;
}

/**
 * Removes one of the tenant's domains and ends the sessions created on it; false when it has no
 * such custom domain.
 */
export const removeCustomDomain = (
  tenantId: string,
  actor: Actor,
  hostname: string,
): Promise<boolean> => removeDomainOn(WORKSPACE_DOMAINS, tenantId, actor, hostname);

/**
 * Re-checks the pending domains of one tenant; returns the hostnames it activated. The names in
 * `skip` (requests that have expired and wait for the job to end them) are never activated.
 */
export async function recheckPendingDomains(
  tenantId: string,
  skip: ReadonlySet<string> = new Set(),
  surface: DomainSurface = WORKSPACE_DOMAINS,
): Promise<string[]> {
  const activated: string[] = [];
  const pending = (await surface.platform().list(tenantId)).filter(
    (d) => d.status === 'pending' && !skip.has(d.hostname),
  );
  if (pending.length === 0) return activated;
  // A workspace that no longer has the feature keeps its pending rows but they do not activate.
  const runtime = await platformApi().tenant_runtime(tenantId);
  if (!runtime?.features.includes(surface.feature)) return activated;
  for (const d of pending) {
    try {
      if ((await verifyDomainOn(surface, tenantId, JOB_ACTOR, d.hostname))?.status === 'active') {
        activated.push(d.hostname);
      }
    } catch (error) {
      console.error(
        `${surface.label}: re-check of a domain failed for tenant ${tenantId}`,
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
