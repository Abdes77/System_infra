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
// `./domain-rules.ts`. It also activates the pending domains whose record now verifies. The same
// rules run on the portal's names (T20ES03b), whatever the tenant's features are, so that a name
// always ends; only the activation asks for the surface's feature. Audit actions
// `portal.domain.expire`, `portal.domain.warn`, `portal.domain.deactivate`, the same three event
// topics with `scope: 'portal'`, and an expired or deactivated name's sessions end with it.
//
// A name that another workspace held before needs a proof tied to the workspace that asks for it
// (`./domain-proof.ts`): asked when the name is requested and again before it is activated.
//
// The third surface, the websites' names, and its path of the job are in `./sites/domains.ts`
// (track TWS1); this module knows nothing of them and is handed the path (`DomainJobOptions.more`).
import type { FeatureKey } from '@erp/config';
import {
  type Actor,
  appRegion,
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
  HostingConflictError,
  type HostingProject,
  HostingUnavailableError,
  hostingAvailable,
  hostingFor,
  removeDomain,
} from './adapters/hosting.ts';
import { scrubError } from './adapters/scrub.ts';
import type { Budget, CronJob } from './cron.ts';
import { appDomain, tenantDomain } from './domain.ts';
import { type HostingCall, hostingCall, IN_FLIGHT_MS, notAsked } from './domain-calls.ts';
import { DomainProofError, holdName, missingProof } from './domain-proof.ts';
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
import { sitesDomain } from './sites/host.ts';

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
export async function audit(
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
  // (T20E) or the websites' (TWS1). `domain_request` compares with one of the tenant's subdomain
  // rows only, which is not enough once a tenant has a row under each domain.
  reserved: () => [appDomain(), tenantDomain(), portalDomain(), sitesDomain()],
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
  reserved: () => [appDomain(), tenantDomain(), portalDomain(), sitesDomain()],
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
 * (the surface's project is unavailable: it is not asked then). A proof that is missing comes first.
 */
async function recordOf(
  surface: DomainSurface,
  tenantId: string,
  hostname: string,
): Promise<DnsRecord | null> {
  if (!hostingAvailable(surface.project)) return null;
  const proof = await missingProof(tenantId, hostname);
  if (proof) return proof;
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
      viewOf(d, d.status === 'pending' ? await recordOf(surface, tenantId, d.hostname) : null),
    ),
  );
}

/** The tenant's custom domains, each pending one with the record to create. */
export const listDomains = (tenantId: string): Promise<DomainView[]> =>
  listDomainsOn(WORKSPACE_DOMAINS, tenantId);

/**
 * Adds a pending name of the surface and registers it with the surface's hosting project; throws
 * `PlatformApiError` (`RESERVED_HOSTNAME` before the platform is asked for a name at or under a
 * reserved domain), `DomainProofError` when another workspace held the name before and the proof is
 * not there, `HostingConflictError` when the hosting already holds the name (after both the row is
 * removed again), or `HostingUnavailableError` before anything is asked when the project cannot
 * be used.
 *
 * Any other failure takes the name off the hosting again, then the row. Whether the hosting took it
 * is not always known (its answer may be lost), so it is asked first whether it holds the name
 * already: what stood there before is never taken off. When the hosting cannot take the name off,
 * the pending row stays: it keeps the name from everybody else, the tenant can remove it, and the
 * job ends it after 7 days (`endDomain`).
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
  /** When this request's row was made: the tenant may remove the name and ask again meanwhile. */
  let since: number | null = null;
  const ownRow = async () =>
    (await platform.list(tenantId)).find(
      (d) =>
        d.hostname === created.hostname &&
        (since ?? d.requestedAt.getTime()) === d.requestedAt.getTime(),
    );
  // From before the name is added until the last answer about it (`domain-calls.ts`).
  let under: HostingCall | null = null;
  try {
    since = (await ownRow())?.requestedAt.getTime() ?? Number.NaN;
    // Only now, with the row in place: nobody else can take the name or give it up meanwhile.
    const proof = await missingProof(tenantId, created.hostname);
    if (proof) throw new DomainProofError(proof);
    if (await hostingFor(appRegion(), surface.project).holds(created.hostname)) {
      throw new HostingConflictError(created.hostname);
    }
    under = await hostingCall(tenantId, created.hostname);
    // Removed already, and somebody else's since.
    if (!under) throw new PlatformApiError('DOMAIN_NOT_FOUND');
    const { record } = await under.ask(() => addDomain(created.hostname, surface.project));
    // Removed while the hosting was adding it: what was added now belongs to no row.
    const still = await ownRow();
    if (!still) throw new PlatformApiError('DOMAIN_NOT_FOUND');
    await audit(surface, tenantId, actor, surface.actions.request, created.hostname);
    await under.over();
    return viewOf(still, record);
  } catch (error) {
    // Nothing is left half done: first the hosting, then the row that says whose the name is. A hosting
    // that was never asked to add it has nothing of this request, and the name may be another's by now.
    const asked = !(error instanceof HostingConflictError || notAsked(error));
    if (under && asked) {
      try {
        await under.ask(() => removeDomain(created.hostname, surface.project));
      } catch (left) {
        console.error(
          `${surface.label}: the hosting still holds a domain whose request failed; its pending row stays until the job ends both`,
          scrubError(left),
        );
        throw error;
      }
    }
    await under?.over();
    try {
      // Only the row of this request: a later one of the same name goes its own way.
      if (await ownRow()) await platform.withdraw(tenantId, created.hostname);
    } catch (gone) {
      // The tenant removed it meanwhile; what the caller learns is why the request failed.
      if (!(gone instanceof PlatformApiError && gone.code === 'DOMAIN_NOT_FOUND')) throw gone;
    }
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
 * (nothing is asked then). A name another workspace held before stays pending without the proof, and
 * the answer names that record. From its activation on the name counts as held by the tenant.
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
  // Only for a name that would be activated now: the periodic check looks nothing up for the others.
  const proof = await missingProof(tenantId, name);
  if (proof) return viewOf(found, proof);
  // Before the name answers for the tenant: a crash in between leaves no name that nobody noted.
  await holdName(tenantId, name);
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
 *
 * A pending name resolves nowhere, so there the hosting comes first and its error is thrown: the row
 * stays, and with it the knowledge that the hosting may still hold the name. A young one is taken
 * off once more after its row is gone: its request may still have been under way, and added the
 * name after the first time. (`requestDomainOn` looks for its row after it added the name, so one of
 * the two always finds it.) No other workspace gets the name before the hosting answered
 * (`domain-calls.ts`).
 */
export async function removeDomainOn(
  surface: DomainSurface,
  tenantId: string,
  actor: Actor,
  hostname: string,
): Promise<boolean> {
  const name = normaliseHostname(hostname);
  const seen = new Date();
  const found = (await surface.platform().list(tenantId)).find((d) => d.hostname === name);
  if (!found) return false;
  if (found.status === 'active') await holdName(tenantId, name, seen);
  // While the row still keeps the name from everybody else; null: it went meanwhile.
  const call = hostingAvailable(surface.project) ? await hostingCall(tenantId, name) : undefined;
  if (call === null) return false;
  if (found.status === 'pending') {
    await call?.ask(() => removeDomain(name, surface.project));
  }
  try {
    await surface.platform().deactivate(tenantId, name);
  } catch (error) {
    await call?.over();
    if (error instanceof PlatformApiError && error.code === 'DOMAIN_NOT_FOUND') return false;
    throw error;
  }
  await surface.afterRemove(tenantId, actor, name);
  if (!call) {
    console.error(
      `${surface.label}: the ${surface.project} hosting project is not configured; the hosting was not asked to remove a domain`,
    );
    return true;
  }
  if (found.status === 'pending' && seen.getTime() - found.requestedAt.getTime() > IN_FLIGHT_MS) {
    await call.over();
    return true;
  }
  try {
    await call.ask(() => removeDomain(name, surface.project));
    await call.over();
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
 * `skip` (requests that have expired and wait for the job to end them) are never activated. An
 * expired `budget` ends the work after the name at hand.
 */
export async function recheckPendingDomains(
  tenantId: string,
  skip: ReadonlySet<string> = new Set(),
  surface: DomainSurface = WORKSPACE_DOMAINS,
  budget?: Budget,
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
    // What is left has its turn in the next call; the other tenants of this one come first.
    if (budget?.expired()) break;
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

/**
 * At most this many names of one kind (the workspace's, the portal's) of one tenant are worked on
 * in one call of the job; each kind has its own count.
 */
export const DOMAINS_PER_CALL = 5;

/** The hosting as the job uses it, on one hosting project: the check and the removal of a name. */
export interface DomainJobHosting {
  check(hostname: string): Promise<{ verified: boolean }>;
  remove(hostname: string): Promise<void>;
}

/** The platform functions of the job's portal path (T20ES03b). */
export type PortalDomainJobPlatform = Pick<
  PlatformApi,
  'portal_domain_due' | 'portal_domain_check_record' | 'portal_domain_deactivate'
>;

/**
 * The path of a further kind of name, run for one tenant; returns the failures of its names. An
 * expired `budget` ends its activations, as in `recheckPendingDomains`.
 */
export type DomainRules = (tenantId: string, now: Date, budget?: Budget) => Promise<unknown[]>;

/**
 * What the job needs from outside, replaced in tests: the clock, and for each kind of name its
 * platform functions and its hosting. `platform` and `hosting` are the workspace's names (the
 * client hosting project); `portalPlatform` and `portalHosting` the portal's (the portal hosting
 * project), so a test drives each kind alone. `more` runs after those two, its failures counted as
 * theirs.
 */
export interface DomainJobOptions {
  now?: () => Date;
  platform?: Pick<PlatformApi, 'domain_due' | 'domain_check_record' | 'domain_deactivate'>;
  hosting?: DomainJobHosting;
  portalPlatform?: PortalDomainJobPlatform;
  portalHosting?: DomainJobHosting;
  more?: readonly DomainRules[];
}

/**
 * The scope of the job's events (`domains.expired`, `domains.failing`, `domains.deactivated`):
 * absent for the workspace's names, `portal` for the portal's (the emails then speak of the
 * "portal address"), `site` for a website's (of the "website address").
 */
export type DomainEventScope = 'portal' | 'site';

/**
 * One kind of name as the job works on it: its due rows, its check record and its deactivation,
 * its hosting, the object kind and actions of its audit rows, the scope its events carry, and what
 * ends with a name the job expired or deactivated once its platform row is gone.
 */
export interface DomainJobPath {
  /** The prefix of log lines. */
  label: string;
  object: string;
  actions: { expire: string; warn: string; deactivate: string };
  scope: { scope?: DomainEventScope };
  due(tenantId: string): Promise<DueDomain[]>;
  checkRecord(tenantId: string, hostname: string, ok: boolean): Promise<unknown>;
  deactivate(tenantId: string, hostname: string): Promise<unknown>;
  hosting: DomainJobHosting;
  afterEnd?: (tenantId: string, hostname: string, action: 'expire' | 'deactivate') => Promise<void>;
}

/** The workspace's names (T01A): `domain_*` on the client hosting project. */
function workspaceJobPath(options: DomainJobOptions): DomainJobPath {
  const platform = options.platform ?? platformApi();
  return {
    label: WORKSPACE_DOMAINS.label,
    object: WORKSPACE_DOMAINS.object,
    actions: { expire: 'domain.expire', warn: 'domain.warn', deactivate: 'domain.deactivate' },
    scope: {},
    due: (tenantId) => platform.domain_due(tenantId),
    checkRecord: (tenantId, hostname, ok) => platform.domain_check_record(tenantId, hostname, ok),
    // `domain_deactivate` also ends every session of the tenant created on that name.
    deactivate: (tenantId, hostname) => platform.domain_deactivate(tenantId, hostname),
    hosting: options.hosting ?? { check: checkDomain, remove: removeDomain },
  };
}

/**
 * The portal's names (T20ES03b, design part 20, 2.23 and 3.3): `portal_domain_*` on the portal
 * hosting project; an expired or deactivated name's sessions end in the `portal.domain.removed`
 * `commitChange` of `endPortalSessions`, after its platform row is gone. An error of the portal
 * project (its unavailable rule included) is an error of the hosting: a check records nothing.
 */
function portalJobPath(
  options: DomainJobOptions,
  platform: PortalDomainJobPlatform,
): DomainJobPath {
  return {
    label: PORTAL_DOMAINS.label,
    object: PORTAL_DOMAINS.object,
    actions: {
      expire: 'portal.domain.expire',
      warn: 'portal.domain.warn',
      deactivate: 'portal.domain.deactivate',
    },
    scope: { scope: 'portal' },
    due: (tenantId) => platform.portal_domain_due(tenantId),
    checkRecord: (tenantId, hostname, ok) =>
      platform.portal_domain_check_record(tenantId, hostname, ok),
    deactivate: (tenantId, hostname) => platform.portal_domain_deactivate(tenantId, hostname),
    hosting: options.portalHosting ?? {
      check: (hostname) => checkDomain(hostname, PORTAL_DOMAINS.project),
      remove: (hostname) => removeDomain(hostname, PORTAL_DOMAINS.project),
    },
    afterEnd: async (tenantId, hostname, action) => {
      await endPortalSessions(tenantId, JOB_ACTOR, hostname, {
        action: PORTAL_DOMAIN_REMOVED,
        topic: PORTAL_DOMAIN_REMOVED,
        detail: { reason: action === 'expire' ? 'expired' : 'deactivated' },
      });
    },
  };
}

/**
 * The audit row and the outbox event of a rule of the job, in one transaction; the payload
 * carries the path's scope. The event topic is handled by `./domain-events.ts`.
 */
async function noteChange(
  tenantId: string,
  path: DomainJobPath,
  action: string,
  topic: 'domains.expired' | 'domains.failing' | 'domains.deactivated',
  payload: { hostname: string } & Record<string, string | null>,
): Promise<void> {
  await commitChange(getTenantDb(tenantId), {
    actor: JOB_ACTOR,
    action,
    object: { kind: path.object, id: payload.hostname },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => ({ ...payload, ...path.scope }),
    audit: (result) => result,
    events: (result) => [{ topic, payload: result }],
  });
}

/**
 * Deactivation: the audit row and the event first, then the hosting, then the platform row, then
 * what ends with the name (`afterEnd`: a portal name's sessions). If a later call throws, the next
 * run does it all again, including the audit row and the email (accepted, docs/DECISIONS.md). A
 * hosting that cannot take the name off does not keep it connected: the platform row goes anyway, as
 * in `removeDomainOn`. A row the tenant removed meanwhile is done: its removal ended what ends with it.
 *
 * Expiry: a pending name resolves nowhere, so the hosting comes first, and its error keeps the row
 * for the next run, before anybody is told. A project that cannot be used was never asked for
 * anything and keeps no row.
 *
 * Several runs may work on the same name at once: each notes its own call (`domain-calls.ts`), and the
 * name is somebody else's only after the last of them was answered.
 */
async function endDomain(
  tenantId: string,
  hostname: string,
  path: DomainJobPath,
  action: 'expire' | 'deactivate',
  note: () => Promise<void>,
): Promise<void> {
  if (action === 'deactivate') await note();
  const call = await hostingCall(tenantId, hostname);
  // Another run ended it, and it is somebody else's since.
  if (!call) return;
  try {
    await call.ask(() => path.hosting.remove(hostname));
    await call.over();
  } catch (error) {
    if (error instanceof HostingUnavailableError) await call.over();
    // Never asked: the row stays for the next run, also of a name that was connected.
    else if (action === 'expire' || notAsked(error)) throw error;
    console.error(`${path.label}: the hosting did not remove a domain`, scrubError(error));
  }
  if (action === 'expire') await note();
  try {
    await path.deactivate(tenantId, hostname);
  } catch (error) {
    // The tenant removed it in the meantime: nothing is left to do.
    if (error instanceof PlatformApiError && error.code === 'DOMAIN_NOT_FOUND') return;
    throw error;
  }
  await path.afterEnd?.(tenantId, hostname, action);
}

async function applyAction(
  tenantId: string,
  row: DueDomain,
  action: Exclude<DomainAction, 'none'>,
  now: Date,
  path: DomainJobPath,
): Promise<void> {
  const hostname = row.hostname;
  // The rows were read before the names worked on first: one the tenant gave up since may be another
  // tenant's by now, and neither a note nor the hosting may be touched for it.
  const seen = new Date();
  if (action !== 'check' && !(await path.due(tenantId)).some((d) => d.hostname === hostname)) {
    return;
  }
  if (action === 'expire') {
    return endDomain(tenantId, hostname, path, action, () =>
      noteChange(tenantId, path, path.actions.expire, 'domains.expired', { hostname }),
    );
  }
  if (action === 'deactivate') {
    await holdName(tenantId, hostname, seen);
    return endDomain(tenantId, hostname, path, action, () =>
      noteChange(tenantId, path, path.actions.deactivate, 'domains.deactivated', {
        hostname,
        failingSince: row.failingSince ? row.failingSince.toISOString() : null,
      }),
    );
  }
  const outcome = await checkOutcomeOf(() => path.hosting.check(hostname));
  const ok = checkRecordArgument(outcome);
  if (ok === null) {
    // The hosting could not be asked: that is not a failure, the clocks stay as they are.
    if ('error' in outcome) {
      console.error(`${path.label}: the hosting could not be asked`, scrubError(outcome.error));
    }
    return;
  }
  // Only the first failure warns (no `failing_since` before); the audit row and the event come
  // before the record, so a crash in between repeats the warning instead of losing it.
  if (!ok && row.failingSince === null) {
    await noteChange(tenantId, path, path.actions.warn, 'domains.failing', {
      hostname,
      deactivatesAt: deactivatesAt(now).toISOString(),
    });
  }
  try {
    await path.checkRecord(tenantId, hostname, ok);
  } catch (error) {
    // The tenant removed it in the meantime: nothing is left to check.
    if (error instanceof PlatformApiError && error.code === 'DOMAIN_NOT_FOUND') return;
    throw error;
  }
  // The names that were connected before anybody kept a note of it get theirs here.
  await holdName(tenantId, hostname, seen);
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
  const now = (options.now ?? (() => new Date()))();
  return (await runDomainRules(tenantId, workspaceJobPath(options), now)).failures;
}

/**
 * The rules on one kind of name, also returning every pending name that has expired, those beyond
 * the limit and those whose expiry failed included: the job must not activate them meanwhile.
 */
export async function runDomainRules(
  tenantId: string,
  path: DomainJobPath,
  now: Date,
): Promise<{ failures: unknown[]; expired: Set<string> }> {
  // The limit counts after `domainAction`: the due rows also hold pending rows that need no action.
  const due = (await path.due(tenantId))
    .map((row) => ({ row, action: domainAction(row, now) }))
    .filter(
      (w): w is { row: DueDomain; action: Exclude<DomainAction, 'none'> } => w.action !== 'none',
    );
  const expired = new Set(due.filter((w) => w.action === 'expire').map((w) => w.row.hostname));
  // What the hosting answers with an error stays due. So that neither kind keeps the other from its
  // turn for good, the connected names come first but leave one place to the expired requests.
  const ending = due.filter((w) => w.action === 'expire');
  const connected = due
    .filter((w) => w.action !== 'expire')
    .slice(0, DOMAINS_PER_CALL - Math.min(ending.length, 1));
  const work = [...connected, ...ending].slice(0, DOMAINS_PER_CALL);
  const failures: unknown[] = [];
  for (const { row, action } of work) {
    try {
      await applyAction(tenantId, row, action, now, path);
    } catch (error) {
      failures.push(error);
      console.error(
        `${path.label}: ${action} of a domain failed for tenant ${tenantId}`,
        scrubError(error),
      );
    }
  }
  return { failures, expired };
}

/**
 * The portal path of the job: the clock rules on the portal's names whatever the tenant's features
 * are (a name must always end, or nobody else could ever have it), then the activation of its
 * pending names that verify (not the expired ones), which asks for `portal.domains` itself.
 */
async function runPortalDomainRules(
  tenantId: string,
  options: DomainJobOptions,
  now: Date,
  budget?: Budget,
): Promise<unknown[]> {
  const platform = options.portalPlatform ?? platformApi();
  const { failures, expired } = await runDomainRules(
    tenantId,
    portalJobPath(options, platform),
    now,
  );
  await recheckPendingDomains(tenantId, expired, PORTAL_DOMAINS, budget);
  return failures;
}

/**
 * The job of the scheduled route: the route walks the tenants, the job applies the rules to one
 * of them (expiry, the hourly check, the warning, deactivation) and activates the pending
 * domains that verify, first on the workspace's names, then on the portal's, then the paths of
 * `options.more`. It throws after the whole tenant is done when a domain failed, so the route
 * counts the failure and the next call tries again.
 */
export function domainRecheckJob(options: DomainJobOptions = {}): CronJob {
  return {
    name: 'domain-recheck',
    async run(tenantId, budget) {
      const now = (options.now ?? (() => new Date()))();
      const { failures, expired } = await runDomainRules(tenantId, workspaceJobPath(options), now);
      await recheckPendingDomains(tenantId, expired, WORKSPACE_DOMAINS, budget);
      failures.push(...(await runPortalDomainRules(tenantId, options, now, budget)));
      for (const rules of options.more ?? [])
        failures.push(...(await rules(tenantId, now, budget)));
      if (failures.length > 0) {
        throw new Error(`domains: ${failures.length} domain(s) of tenant ${tenantId} failed`, {
          cause: failures[0],
        });
      }
    },
  };
}
