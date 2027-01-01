// Every night again (track TWS12, autobuild/SPEC.md Q45.1204): the job `sites.look` looks, with the
// lists of the day, at what is online and at what can come online by one press: the live version and
// the one before it, of every site in every state, every version somebody agreed to for a test, and
// every version a private link still opens (it is saved once and can be linked to again and again).
// A site it flags stays as it is; staff are told by the alerts over `platform.site_states`.
//
// How far a site has come stands in that row (`looked_on`, `look_after`, `look_failed`): one place a
// company and site, so nobody moves another's. It is written after each version and only from where
// it was read, under a lock of the site: of two runs at once the slower one goes on from where the
// faster one is, and a note never goes back. Listed in `registerServerJobs()`.
import { platformApi, type SiteStateRow, type TenantDb } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { NotFoundError } from '@erp/records';
import { YES_HOLDS } from './holds.ts';
import { LookFailedError, lookAtVersion } from './night-look.ts';
import { siteRisk } from './risk.ts';
import { type SiteLook, siteHosts } from './risk-look.ts';
import { SITES_FEATURE } from './serve.ts';
import { copySiteState } from './state-job.ts';
import { listSites } from './store.ts';

export const SITE_LOOK_JOB = 'sites.look';
/** The most documents one run looks at. */
export const LOOK_SLICE = 20;
/** After so many milliseconds a run begins no other document. */
export const LOOK_RUN_MS = 5_000;

/** How far the look of a day is with a site: after which version, and how many failed. */
interface Progress {
  after: string | null;
  failed: number;
  done: boolean;
}

/** What the row says of the day; null when it is already about a later one. */
function progressOf(row: SiteStateRow, day: string): Progress | null {
  if (row.lookedOn !== null && row.lookedOn > day) return null;
  if (row.lookedOn !== day) return { after: null, failed: 0, done: false };
  return { after: row.lookAfter, failed: row.lookFailed, done: row.lookAfter === null };
}

const rowOf = async (tenantId: string, siteId: string): Promise<SiteStateRow | undefined> =>
  (await platformApi().site_states_of(tenantId)).find((row) => row.siteId === siteId);

/** The next versions after `after`, in the order of their ids: at most two, to know the last one. */
const nextVersions = (db: TenantDb, siteId: string, after: string | null): Promise<string[]> =>
  db.read(async (tx) => {
    const rows = await tx.query<{ id: string }>(
      `select v.id::text as id
         from tenant.site_versions v
        where v.tenant_id = $1::uuid and v.site_id = $2::uuid
          and ($3::uuid is null or v.id > $3::uuid)
          and (exists (
            select from tenant.site_approvals a
             where a.tenant_id = v.tenant_id and a.site_id = v.site_id and a.version_id = v.id
               and ((a.purpose = 'test' and ${YES_HOLDS})
                    or exists (select from tenant.sites s
                                where s.tenant_id = a.tenant_id and s.id = a.site_id
                                  and a.id in (s.live_approval_id, s.previous_approval_id))))
            -- A private link shows a version on the web without any yes, for seven days.
            or exists (
            select from tenant.site_previews p
             where p.tenant_id = v.tenant_id and p.version_id = v.id and p.expires_at > now()))
        order by v.id limit 2`,
      [tx.tenantId, siteId, after],
    );
    return rows.map((row) => row.id);
  });

/** Notes `to`, if the row is still as `from` was read; false when somebody else went on. */
const noteFrom = (
  db: TenantDb,
  siteId: string,
  day: string,
  from: Progress,
  to: { after: string | null; failed: number },
): Promise<boolean> =>
  db.read(async (tx) => {
    await tx.query(`select pg_advisory_xact_lock(hashtextextended('tenant.site_look:' || $1, 0))`, [
      `${tx.tenantId}:${siteId}`,
    ]);
    const row = await rowOf(tx.tenantId, siteId);
    const now = row && progressOf(row, day);
    const same =
      now && now.after === from.after && now.failed === from.failed && now.done === from.done;
    return same
      ? await platformApi().site_look_note(tx.tenantId, siteId, day, to.after, to.failed)
      : false;
  });

export interface LookOptions {
  now?: Date;
  look?: SiteLook;
  /** Milliseconds, as `performance.now()` counts them. */
  clock?: () => number;
}

/**
 * The handler of `sites.look`: at most `LOOK_SLICE` documents and no new one after `LOOK_RUN_MS`, then
 * `again`. It always looks at one, so a slow document delays the night and never ends it. A look that
 * fails is counted and logged with ids only, the others go on, and the next night asks again.
 */
export async function lookAtSites(ctx: JobContext, options: LookOptions = {}): Promise<JobResult> {
  const { look = siteRisk, clock = () => performance.now() } = options;
  const day = (options.now ?? new Date()).toISOString().slice(0, 10);
  const until = clock() + LOOK_RUN_MS;
  const { db, tenantId } = ctx;
  let looked = 0;
  for (const { id: siteId } of await listSites(db)) {
    let hosts: string[] | undefined;
    for (;;) {
      if (!(await rowOf(tenantId, siteId))) await copySiteState(db, siteId);
      const row = await rowOf(tenantId, siteId);
      const from = row && progressOf(row, day);
      // Without a row the company was deleted meanwhile.
      if (!from || from.done) break;
      const [versionId, more] = await nextVersions(db, siteId, from.after);
      let { failed } = from;
      if (versionId !== undefined) {
        if (looked >= LOOK_SLICE || (looked > 0 && clock() >= until)) {
          return { again: { afterSeconds: 1 } };
        }
        looked += 1;
        hosts ??= await siteHosts(tenantId, siteId);
        try {
          await lookAtVersion(db, ctx.actor, { siteId, versionId, hosts }, look);
        } catch (error) {
          // Deleted while it was looked at: nothing of it can come online.
          if (!(error instanceof NotFoundError)) {
            if (!(error instanceof LookFailedError)) throw error;
            failed += 1;
            const { cause } = error;
            const name = cause instanceof Error ? cause.name : 'no document';
            console.error('sites.look_failed', { tenantId, siteId, versionId, error: name });
          }
        }
      }
      const after = more === undefined ? null : (versionId ?? null);
      await noteFrom(db, siteId, day, from, { after, failed });
    }
  }
}

/** Defines `sites.look`, once a day, unless this process knows it already. */
export function registerSiteLookJob(): void {
  if (jobByName(SITE_LOOK_JOB)) return;
  const job = defineJob({
    name: SITE_LOOK_JOB,
    queue: 'bulk',
    feature: SITES_FEATURE,
    // The website of a company that does not pay may be online, or come back.
    account: 'records',
    handler: (ctx) => lookAtSites(ctx),
  });
  // No `mayWait`: the lists change without anybody writing to the company's data.
  defineSchedule({ name: SITE_LOOK_JOB, job, everySeconds: 86_400 });
}
