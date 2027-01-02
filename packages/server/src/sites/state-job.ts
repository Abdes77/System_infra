// The copy of every website in the list of staff (track TWS12, autobuild/SPEC.md Q45.1208): its state
// and whether it waits for staff, in `platform.site_states` (migration 4566). The truth is the
// tenant's rows; no page and nothing that decides whether a website is shown reads the copy.
//
// `sites.state` copies the site an event names, as it is now and not as the event says, so late,
// doubled and swapped events end right. `sites.states` compares every site once a day and repairs what
// an event that was lost left wrong. Two of them at once are settled by the time of the reading
// (`readAt`), never by who writes last. Both are listed in `registerServerJobs()`.
import { PlatformApiError, platformApi, type SiteStateReading, type TenantDb } from '@erp/db';
import {
  defineJob,
  defineSchedule,
  type JobContext,
  type JobResult,
  jobByName,
  onEvent,
} from '@erp/jobs';
import { NotFoundError } from '@erp/records';
import { YES_HOLDS } from './holds.ts';
import { SITES_FEATURE } from './serve.ts';
import { listSites, readSite, WAITS_FOR_STAFF } from './store.ts';

/** Copies one site after a change of it. */
export const SITE_STATE_JOB = 'sites.state';
/** Compares the copies of all sites of a tenant, once a day. */
export const SITE_STATES_JOB = 'sites.states';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The site as it is now; null when the tenant has none of this id. The time is asked first, by a
 * statement of its own: every row is read after it, so the reading is at least as new as `readAt`
 * says. What changes while it reads writes an event of its own, whose reading is later.
 */
export async function readSiteState(
  db: TenantDb,
  siteId: string,
): Promise<SiteStateReading | null> {
  const found = await db.read(async (tx) => {
    // In the statement's own words: `now()` would be the start of the transaction.
    const [clock] = await tx.query<{ at: string }>(
      `select to_char(statement_timestamp() at time zone 'UTC',
                      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at`,
    );
    const [site] = await tx.query<{ live_at: Date | null; waits: boolean }>(
      `select (select l.at from tenant.site_approvals l
                where l.tenant_id = s.tenant_id and l.site_id = s.id
                  and l.id = s.live_approval_id) as live_at,
              exists (
                select from tenant.site_versions v
                  join tenant.site_approvals a
                    on a.tenant_id = v.tenant_id and a.version_id = v.id
                 where v.tenant_id = s.tenant_id and v.site_id = s.id
                   and ${YES_HOLDS} and ${WAITS_FOR_STAFF}) as waits
         from tenant.sites s
        where s.tenant_id = $1::uuid and s.id = $2::uuid`,
      [tx.tenantId, siteId],
    );
    return clock && site ? { readAt: clock.at, liveAt: site.live_at, waits: site.waits } : null;
  });
  if (!found) return null;
  try {
    const { status, stoppedCode, waitsForStaff } = await readSite(db, siteId);
    return {
      status,
      stoppedCode,
      // `readSite` asks about the newest, the live and the previous version only; one that is shown
      // in a test is none of them.
      flagged: waitsForStaff || found.waits,
      liveAt: found.liveAt && new Date(found.liveAt),
      readAt: found.readAt,
    };
  } catch (error) {
    // The rows of a deleted tenant went meanwhile.
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}

/** Stores a reading; false when a later one stands there, or the tenant was deleted meanwhile. */
async function putSiteState(
  tenantId: string,
  siteId: string,
  reading: SiteStateReading,
): Promise<boolean> {
  try {
    return await platformApi().site_state_put(tenantId, siteId, reading);
  } catch (error) {
    if (error instanceof PlatformApiError && error.code === 'TENANT_NOT_FOUND') return false;
    throw error;
  }
}

/** Reads a site of the tenant and copies it; a site the tenant does not have leaves no row. */
export async function copySiteState(db: TenantDb, siteId: string): Promise<boolean> {
  const reading = await readSiteState(db, siteId);
  return reading !== null && (await putSiteState(db.tenantId, siteId, reading));
}

/** The handler of `sites.state`: of the event only the id of the site is used. */
export async function copyChangedSite(ctx: JobContext): Promise<JobResult> {
  const { siteId } = (ctx.event?.payload ?? {}) as { siteId?: unknown };
  if (typeof siteId !== 'string' || !UUID.test(siteId)) return;
  await copySiteState(ctx.db, siteId);
}

/**
 * The handler of `sites.states`: writes the sites whose copy is missing or says something else, and
 * nothing when all are right. A tenant has a handful of sites (`sites.max`), so one run does all.
 */
export async function repairSiteStates(ctx: JobContext): Promise<JobResult> {
  const copies = new Map(
    (await platformApi().site_states_of(ctx.tenantId)).map((copy) => [copy.siteId, copy]),
  );
  for (const { id } of await listSites(ctx.db)) {
    const now = await readSiteState(ctx.db, id);
    if (now === null) continue;
    const copy = copies.get(id);
    const same =
      copy !== undefined &&
      copy.status === now.status &&
      copy.stoppedCode === now.stoppedCode &&
      copy.flagged === now.flagged &&
      copy.liveAt?.getTime() === now.liveAt?.getTime();
    if (!same) await putSiteState(ctx.tenantId, id, now);
  }
}

/**
 * Defines the two jobs, unless this process knows them already. `sites.state` runs under `core`: a
 * site whose company lost `sites.core` can still be stopped. Both keep a derived value true, so they
 * go on for a company that does not pay.
 */
export function registerSiteStateJobs(): void {
  if (jobByName(SITE_STATE_JOB)) return;
  const copy = defineJob({
    name: SITE_STATE_JOB,
    queue: 'automation',
    feature: 'core',
    account: 'records',
    handler: (ctx) => copyChangedSite(ctx),
  });
  onEvent('site.state.changed', copy);
  // A clean version saved over a flagged one changes what waits and writes this event alone.
  onEvent('site.version.saved', copy);
  const repair = defineJob({
    name: SITE_STATES_JOB,
    queue: 'bulk',
    feature: SITES_FEATURE,
    account: 'records',
    handler: (ctx) => repairSiteStates(ctx),
  });
  // It has nothing to do unless somebody wrote to the tenant's data since its last run.
  defineSchedule({ name: SITE_STATES_JOB, job: repair, everySeconds: 86_400, mayWait: true });
}
