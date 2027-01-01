// The scheduled job `domain-release` (chain E, DOM-D1): takes the names of a deleted workspace off the
// hosting. The staff process that deletes has no access to the hosting, so its deletion holds, with the
// data gone and the rows of the names still there, until this job removed each of them
// (`platform_api.hostnames_leaving`, migrations 2091 and 4503; packages/server-admin/src/lifecycle/names.ts).
//
// Several processes run it. A run leases the name before it asks the hosting, and only a lease that
// still stands ends the row (migration 6003): until then nobody else can have the name. A lease is not
// given back after an error, because what was asked may still be carried out: the next run asks when
// nobody has waited for a request of this one for minutes, and no sooner is the row gone.
//
// Per name, in this order: the note that the workspace held it, if it was connected (else the record it
// left in DNS would give the name to whoever asks next: `./domain-proof.ts`), the hosting, the row. Any
// error keeps the row, so the next run tries again; the deletion shows the name and raises an alert.
// A project that cannot be used is such an error: nobody asked it, so the name may still stand there.
//
// The platform's own main domain is none of a workspace's own: staff give it to a website and take it back
// (`staff.sites.giveMainDomain`), and it is connected to the hosting by hand. Of it only the row goes.
//
// Nothing is written to the workspace's own database: it is empty and closed by now. The work is the
// deployment's (`perDeployment`): the sweep visits active workspaces only, and these are closed.
import { appRegion, type LeavingHostname, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { type HostingProject, HostingUnavailableError, removeDomain } from './adapters/hosting.ts';
import { scrubError } from './adapters/scrub.ts';
import type { CronJob } from './cron.ts';
import { IN_FLIGHT_MS } from './custom-domains.ts';
import { appDomain, isHostname, refusalApplies } from './domain.ts';
import { holdName } from './domain-proof.ts';

export const DOMAIN_RELEASE_JOB = 'domain-release';
/** The least time between two runs of one process: the route calls the job once per workspace it visits. */
export const DOMAIN_RELEASE_EVERY_MS = 50_000;
/** At most this many names in one run. */
export const DOMAIN_RELEASE_NAMES = 10;
/** A run ends after this many errors: a hosting that does not answer costs 10 seconds a name. */
export const DOMAIN_RELEASE_ERRORS = 1;
/**
 * How long a name is one run's. The hosting is asked within the first `DOMAIN_RELEASE_ASK_MS` or not at
 * all, and a request ends after 10 seconds: the rest is for one that is carried out after nobody waits
 * for it any more.
 */
export const DOMAIN_RELEASE_LEASE_SECONDS = IN_FLIGHT_MS / 1000;
export const DOMAIN_RELEASE_ASK_MS = 20_000;

/** Milliseconds since this call, by the clock that counts more: one of them may stand still or be set. */
function stopwatch(): () => number {
  const [steady, wall] = [performance.now(), Date.now()];
  return () => Math.max(performance.now() - steady, Date.now() - wall);
}

export type DomainReleaseHosting = (hostname: string, project: HostingProject) => Promise<void>;

export interface DomainReleaseOptions {
  now?: () => Date;
  /** Takes a name off a project; default the hosting adapter's. */
  hosting?: DomainReleaseHosting;
  /** Measures how long a run has had its name; default the process's clocks. */
  watch?: () => () => number;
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

/** The main domain or `www.` before it, as a website has them (`site_domain_give_main`, migration 4567). */
function isMainDomain({ kind, hostname }: LeavingHostname): boolean {
  const domain = appDomain();
  return kind === 'site' && isHostname(domain) && [domain, `www.${domain}`].includes(hostname);
}

/**
 * Ends one name, which was seen to be the tenant's at `seen`; an error leaves its row. Does nothing for
 * a name that another run has, or has ended.
 */
async function releaseName(
  leaving: LeavingHostname,
  hosting: DomainReleaseHosting,
  seen: Date,
  watch: () => () => number,
): Promise<void> {
  const { tenantId, hostname, kind } = leaving;
  const api = platformApi();
  const looked = {
    workspace: api.domain_check_record,
    portal: api.portal_domain_check_record,
    site: api.site_domain_check_record,
  }[kind];
  const lease = newId();
  const since = watch();
  if (!(await api.hostname_release_begin(leaving, lease, DOMAIN_RELEASE_LEASE_SECONDS))) return;
  try {
    if (!isMainDomain(leaving)) {
      if (leaving.status === 'active') await holdName(tenantId, hostname, seen);
      if (since() > DOMAIN_RELEASE_ASK_MS) throw new Error('domains: too late to ask');
      await hosting(hostname, PROJECTS[kind]);
    }
    if (!(await api.hostname_release_end(leaving, lease)))
      throw new Error(
        'domains: the name was no longer leased to this run when its removal came back',
      );
  } catch (error) {
    // Looked at now: the next run begins with another name. Its clocks mean nothing any more.
    // What is told is the error itself, also when the row is gone by now.
    await looked(tenantId, hostname, false).catch(() => {});
    throw error;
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
          await releaseName(next, hosting, seen, options.watch ?? stopwatch);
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
