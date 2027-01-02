// The main domain for the owner's own website (Q45.1209): the platform's own domain and `www.` before it,
// and no other name. Who may have it is decided by `platform_api.site_domain_give_main` (migration 4567)
// from the platform's own rows. No surface can request these names: `reserved()` refuses them.
//
// Connecting the names to the hosting project of the websites is done by hand (docs/HUMAN_TODO.md,
// 12.TWS12-2): here that is asked, and nothing is connected, removed or changed at a DNS.
import {
  type Actor,
  commitChange,
  PlatformApiError,
  type PlatformErrorCode,
  platformApi,
  type TenantDb,
} from '@erp/db';
import { NotFoundError } from '@erp/records';
import { checkDomain, HostingUnavailableError } from '@erp/server/adapters';
import { appDomain, isHostname } from '@erp/server/domain';
import { dropSiteHost } from '@erp/server/sites';

/** The main domain and its `www.`; none when the deployment's domain is not set or no hostname. */
export function mainDomainNames(): readonly string[] {
  const domain = appDomain();
  return isHostname(domain) ? [domain, `www.${domain}`] : [];
}

export type MainDomainRefusal =
  | 'hosting_unavailable'
  | 'not_connected'
  | 'not_the_owner'
  | 'more_than_one_owner'
  | 'hostname_taken';

/** The names are not given; nothing was changed. */
export class MainDomainError extends Error {
  readonly reason: MainDomainRefusal;
  constructor(reason: MainDomainRefusal) {
    super(`sites: the main domain is not given: ${reason}`);
    this.name = 'MainDomainError';
    this.reason = reason;
  }
}

const REFUSALS: Partial<Record<PlatformErrorCode, MainDomainRefusal>> = {
  NOT_THE_OWNER: 'not_the_owner',
  MORE_THAN_ONE_OWNER: 'more_than_one_owner',
  HOSTNAME_TAKEN: 'hostname_taken',
  // A name the hosting takes and the platform does not (`localhost`).
  INVALID_HOSTNAME: 'not_connected',
};

/** Refuses unless the hosting project of the websites says that both names are connected to it. */
async function assertConnected(): Promise<void> {
  const names = mainDomainNames();
  try {
    const checks = await Promise.all(names.map((name) => checkDomain(name, 'site')));
    if (names.length > 0 && checks.every((check) => check.verified)) return;
  } catch (error) {
    if (error instanceof HostingUnavailableError) throw new MainDomainError('hosting_unavailable');
    throw error;
  }
  throw new MainDomainError('not_connected');
}

/**
 * Gives the two names to the website, or takes them from it; whether anything changed. Taking asks
 * neither the hosting nor the company's right. `MainDomainError`, or `NotFoundError` when the company
 * has no such website.
 */
export async function giveMainDomain(input: {
  tenantId: string;
  siteId: string;
  on: boolean;
}): Promise<boolean> {
  const { tenantId, siteId, on } = input;
  if (on) await assertConnected();
  const domain = appDomain();
  try {
    return await platformApi('admin').site_domain_give_main(tenantId, siteId, domain, on);
  } catch (error) {
    if (!(error instanceof PlatformApiError)) throw error;
    if (error.code === 'SITE_NOT_FOUND') throw new NotFoundError();
    const reason = REFUSALS[error.code];
    throw reason ? new MainDomainError(reason) : error;
  } finally {
    // Every kept name goes, this one's `www.` too: the website's other names know it as their main one.
    dropSiteHost(domain);
  }
}

/** Says in the company's own log that its website got the two names, or lost them. */
export async function logMainDomain(
  db: TenantDb,
  actor: Actor,
  input: { siteId: string; on: boolean },
): Promise<void> {
  const action = input.on ? 'site.domain.give_main' : 'site.domain.take_main';
  const detail = { siteId: input.siteId, hostnames: [...mainDomainNames()] };
  await commitChange(db, {
    actor,
    action,
    object: { kind: 'site_domain', id: appDomain() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => detail,
    audit: (result) => result,
    events: (result) => [{ topic: action, payload: result }],
  });
}
