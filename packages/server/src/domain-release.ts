// The scheduled job `domain-release` (chain E, DOM-D1): takes the names of a deleted workspace off the
// hosting. The staff process that deletes has no access to the hosting, so its deletion holds, with the
// data gone and the rows of the names still there, until this job removed each of them
// (`platform_api.hostnames_leaving`, migrations 2091 and 4503; packages/server-admin/src/lifecycle/names.ts).
//
// Per name, in this order: the note that the workspace held it, if it was connected (else the record it
// left in DNS would give the name to whoever asks next: `./domain-proof.ts`), the hosting, the row. Any
// error keeps the row, so the next run tries again; the deletion shows the name and raises an alert.
// A project that cannot be used is such an error: nobody asked it, so the name may still stand there.
//
// Nothing is written to the workspace's own database: it is empty and closed by now. The work is the
// deployment's (`perDeployment`): the sweep visits active workspaces only, and these are closed.
import { appRegion, type LeavingHostname, PlatformApiError, platformApi } from '@erp/db';
import { type HostingProject, HostingUnavailableError, removeDomain } from './adapters/hosting.ts';
import { scrubError } from './adapters/scrub.ts';
import type { CronJob } from './cron.ts';
import { IN_FLIGHT_MS } from './custom-domains.ts';
import { refusalApplies } from './domain.ts';
import { holdName } from './domain-proof.ts';

export const DOMAIN_RELEASE_JOB = 'domain-release';
/** The least time between two runs of one process: the route calls the job once per workspace it visits. */
export const DOMAIN_RELEASE_EVERY_MS = 50_000;
/** At most this many names in one run. */
export const DOMAIN_RELEASE_NAMES = 10;
/** A run ends after this many errors: a hosting that does not answer costs 10 seconds a name. */
export const DOMAIN_RELEASE_ERRORS = 1;

export type DomainReleaseHosting = (hostname: string, project: HostingProject) => Promise<void>;

export interface DomainReleaseOptions {
  now?: () => Date;
  /** Takes a name off a project; default the hosting adapter's. */
  hosting?: DomainReleaseHosting;
  /** What the process remembers between runs; default the module's own. */
  memory?: { quietUntil: number | null };
  /** Only the names of these tenants (tests share one database). */
  tenantIds?: readonly string[];
}

const PROJECTS: Record<LeavingHostname['kind'], HostingProject> = {
  workspace: 'client',
  portal: 'portal',
  site: 'site',
};
const processMemory: { quietUntil: number | null } = { quietUntil: null };

/**
 * The hosting adapter's removal. In production without a token its stand-in would answer, and the last
 * row that names what still stands at the provider would go: there it is an error.
 */
const removeAtHosting: DomainReleaseHosting = async (hostname, project) => {
  if (refusalApplies() && !process.env.HOSTING_API_TOKEN)
    throw new HostingUnavailableError(project);
  await removeDomain(hostname, project);
};

/** Ends one name, which was seen to be the tenant's at `seen`; an error leaves its row. */
async function releaseName(
  leaving: LeavingHostname,
  hosting: DomainReleaseHosting,
  seen: Date,
): Promise<void> {
  const { tenantId, hostname, kind } = leaving;
  const api = platformApi();
  const rows = {
    workspace: { looked: api.domain_check_record, end: api.domain_deactivate },
    portal: { looked: api.portal_domain_check_record, end: api.portal_domain_deactivate },
    site: { looked: api.site_domain_check_record, end: api.site_domain_deactivate },
  }[kind];
  try {
    if (leaving.status === 'active') await holdName(tenantId, hostname, seen);
    await hosting(hostname, PROJECTS[kind]);
  } catch (error) {
    // Looked at now: the next run begins with another name. Its clocks mean nothing any more.
    await rows.looked(tenantId, hostname, false);
    throw error;
  }
  try {
    await rows.end(tenantId, hostname);
  } catch (error) {
    // Another run of this job ended it at the same time.
    if (!(error instanceof PlatformApiError && error.code === 'DOMAIN_NOT_FOUND')) throw error;
  }
}

export function domainReleaseJob(options: DomainReleaseOptions = {}): CronJob {
  const memory = options.memory ?? processMemory;
  const hosting = options.hosting ?? removeAtHosting;
  return {
    name: DOMAIN_RELEASE_JOB,
    perDeployment: true,
    async run(_tenantId, budget) {
      const now = (options.now ?? (() => new Date()))().getTime();
      if (memory.quietUntil !== null && now < memory.quietUntil) return;
      memory.quietUntil = now + DOMAIN_RELEASE_EVERY_MS;
      const errors: unknown[] = [];
      const tried = new Set<string>();
      while (tried.size < DOMAIN_RELEASE_NAMES && errors.length < DOMAIN_RELEASE_ERRORS) {
        // Asked again for each name: one that another run ended since may be another workspace's by now.
        const seen = new Date();
        const next = (
          await platformApi().hostnames_leaving(
            appRegion(),
            options.tenantIds ? 1000 : DOMAIN_RELEASE_NAMES * 2,
          )
        ).find(
          (n) =>
            !tried.has(n.hostname) &&
            (options.tenantIds?.includes(n.tenantId) ?? true) &&
            // A request may still be under way, and add the name after it was taken off.
            (n.status === 'active' || now - n.requestedAt.getTime() > IN_FLIGHT_MS),
        );
        if (!next) break;
        tried.add(next.hostname);
        try {
          await releaseName(next, hosting, seen);
        } catch (error) {
          errors.push(error);
          console.error(
            `domains: the hosting still holds a name of the deleted tenant ${next.tenantId}`,
            scrubError(error),
          );
        }
        if (budget.expired()) break;
      }
      if (errors.length > 0) {
        throw new Error('domains: a name of a deleted tenant is still at the hosting', {
          cause: errors[0],
        });
      }
    },
  };
}
