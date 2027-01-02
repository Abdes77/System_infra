// The jobs of the websites (track TWS1), listed in `registerServerJobs()` of
// packages/server/src/jobs/index.ts.
import { platformApi, type TenantWriteTx } from '@erp/db';
import {
  defineJob,
  defineSchedule,
  type JobContext,
  type JobResult,
  jobByName,
  onEvent,
} from '@erp/jobs';
import { registerRecordReaction } from '../assistant/reactions.ts';
import { releaseSiteSubdomain } from './domains.ts';
import { forgetOutcomeRecord, hasOutcomeOf } from './outcomes.ts';
import { SITES_FEATURE } from './serve.ts';

/** Empties a deleted record out of the outcomes that name it. */
export const SITES_FORGET_JOB = 'sites.forget';

// Never a reason to ask before a save: `sites.forget` takes `record.deleted` only, which no save
// writes.
registerRecordReaction(SITES_FORGET_JOB, async () => false);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The handler of `sites.forget`, on `record.deleted { typeId, id, version }`: the pair of the record
 * goes from the tenant's outcomes, as their record and as their lead; counts and sums stay. A
 * tenant without an outcome of the record, as nearly every one is, costs one read and nothing is
 * written. The audit row and the event hold ids and a number only.
 */
export async function forgetDeletedRecord(ctx: JobContext): Promise<JobResult> {
  const payload = ctx.event?.payload as { typeId?: unknown; id?: unknown } | null | undefined;
  const { typeId, id } = payload ?? {};
  if (typeof typeId !== 'string' || !UUID.test(typeId)) return;
  if (typeof id !== 'string' || !UUID.test(id)) return;
  if (!(await ctx.db.read((tx) => hasOutcomeOf(tx, typeId, id)))) return;
  await ctx.commit({
    actor: ctx.actor,
    action: 'site.outcomes.forget',
    object: { kind: 'record', id },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => forgetOutcomeRecord(tx, typeId, id),
    audit: (outcomes) => ({ typeId, outcomes }),
    events: () => [{ topic: 'site.outcomes.forgotten', payload: { typeId, id } }],
  });
}

/** Removes the versions nobody decided about, the private links that are over, and lost addresses. */
export const SITES_CLEAN_JOB = 'sites.clean';
/** The most rows, and the most addresses, one run removes. */
export const CLEAN_SLICE = 200;
/** A version without a decision and without a flag is kept this long, and while a private link runs. */
export const VERSION_KEPT_DAYS = 180;
/** An address is asked about when it is this old: `createSite` claims it before it makes the site. */
export const ADDRESS_WAIT_MS = 3_600_000;

const DAY_MS = 86_400_000;

/** Versions `v` before $2 with no decision, no flag and no link that runs, but the newest of a site. */
const OLD_VERSION = `v.tenant_id = $1::uuid and v.created_at < $2::timestamptz
  and not exists (select from tenant.site_approvals a
                   where a.tenant_id = v.tenant_id and a.version_id = v.id)
  and not exists (select from tenant.site_flags f
                   where f.tenant_id = v.tenant_id and f.version_id = v.id)
  and not exists (select from tenant.site_previews r
                   where r.tenant_id = v.tenant_id and r.version_id = v.id
                     and r.expires_at > now())
  and exists (select from tenant.site_versions n
               where n.tenant_id = v.tenant_id and n.site_id = v.site_id and n.number > v.number)`;
/** Private links `p` that ended before $2, or whose version is gone. */
const OLD_PREVIEW = `p.tenant_id = $1::uuid and (p.expires_at <= $2::timestamptz
  or not exists (select from tenant.site_versions v
                  where v.tenant_id = p.tenant_id and v.id = p.version_id))`;

async function removeVersions(tx: TenantWriteTx, before: string): Promise<number> {
  // Locked first and judged again after: a decision, flag or link that was being written holds the
  // row and is passed over; one that comes later finds the row taken and is refused (4504, 4508, and
  // `judgePreview`).
  const locked = await tx.query<{ id: string }>(
    `select v.id::text as id from tenant.site_versions v where ${OLD_VERSION}
      order by v.id limit $3 for update of v skip locked`,
    [tx.tenantId, before, CLEAN_SLICE],
  );
  if (locked.length === 0) return 0;
  const gone = await tx.query(
    `delete from tenant.site_versions v where ${OLD_VERSION} and v.id = any($3::uuid[])
      returning 1`,
    [tx.tenantId, before, locked.map((row) => row.id)],
  );
  return gone.length;
}

async function removePreviews(tx: TenantWriteTx, now: string, most: number): Promise<number> {
  const gone = await tx.query(
    `delete from tenant.site_previews
      where tenant_id = $1::uuid
        and token_hash in (select p.token_hash from tenant.site_previews p
                            where ${OLD_PREVIEW} limit $3)
      returning 1`,
    [tx.tenantId, now, most],
  );
  return gone.length;
}

/**
 * The sites that are not there though they have a free address, of a stopped `createSite`. Only when the
 * same statement finds the company itself: its first configuration, which provisioning writes last
 * (`provisionState`) and nothing ever deletes. Of a database that is empty or lacks one of the two tables
 * nothing is known, and no address is given back: without the table the read fails, and with it the run.
 */
async function sitesNotMade(ctx: JobContext, now: number): Promise<string[]> {
  const claimed = (await platformApi().site_domain_list(ctx.tenantId)).filter(
    (d) => d.kind === 'subdomain' && new Date(d.requestedAt).getTime() < now - ADDRESS_WAIT_MS,
  );
  if (claimed.length === 0) return [];
  const [found] = await ctx.db.read((tx) =>
    tx.query<{ provisioned: boolean; sites: string[] }>(
      `select exists (select from tenant.config_versions c where c.tenant_id = $1::uuid) as provisioned,
              array(select s.id::text from tenant.sites s
                     where s.tenant_id = $1::uuid and s.id = any($2::uuid[])) as sites`,
      [tx.tenantId, claimed.map((d) => d.siteId)],
    ),
  );
  if (!found?.provisioned) return [];
  const made = new Set(found.sites);
  return claimed.map((d) => d.siteId).filter((id) => !made.has(id));
}

/**
 * One run of `sites.clean` at `now` (default: the current time): one slice, `again` when it was full.
 * A run that finds nothing writes nothing. Whatever ends a run, the next one goes on: each finds what
 * is left by itself. The addresses are platform rows and go before the change that records them.
 */
export async function cleanSites(
  ctx: JobContext,
  options: { now?: Date } = {},
): Promise<JobResult> {
  const now = options.now ?? new Date();
  const until = now.toISOString();
  const before = new Date(now.getTime() - VERSION_KEPT_DAYS * DAY_MS).toISOString();

  const lost = await sitesNotMade(ctx, now.getTime());
  const released = lost.slice(0, CLEAN_SLICE);
  for (const siteId of released) await releaseSiteSubdomain(ctx.tenantId, siteId);

  const [found] = await ctx.db.read((tx) =>
    tx.query<{ versions: boolean; previews: boolean }>(
      `select exists (select from tenant.site_versions v where ${OLD_VERSION}) as versions,
              exists (select from tenant.site_previews p
                       where ${OLD_PREVIEW.replaceAll('$2', '$3')}) as previews`,
      [tx.tenantId, before, until],
    ),
  );
  if (released.length === 0 && !found?.versions && !found?.previews) return;

  const gone = await ctx.commit({
    actor: ctx.actor,
    action: 'site.clean',
    object: { kind: 'tenant', id: ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const versions = await removeVersions(tx, before);
      return { versions, previews: await removePreviews(tx, until, CLEAN_SLICE - versions) };
    },
    audit: (counts) => ({ ...counts, addresses: released }),
    events: () => [{ topic: 'site.cleaned', payload: {} }],
  });
  const full = gone.versions + gone.previews >= CLEAN_SLICE || lost.length > CLEAN_SLICE;
  return full ? { again: { afterSeconds: 1 } } : undefined;
}

/**
 * Defines the jobs of the websites, unless this process knows them already. `sites.forget` runs
 * under `core`, not under `sites.core`: the outcomes of a site that was switched off name the
 * deleted record too. `sites.clean` runs daily for the tenants that have `sites.core`.
 */
export function registerSitesJobs(): void {
  if (jobByName(SITES_FORGET_JOB)) return;
  const job = defineJob({
    name: SITES_FORGET_JOB,
    queue: 'automation',
    feature: 'core',
    // Deletes personal data: a promise kept for an account that does not pay too.
    account: 'records',
    handler: (ctx) => forgetDeletedRecord(ctx),
  });
  onEvent('record.deleted', job);
  const clean = defineJob({
    name: SITES_CLEAN_JOB,
    queue: 'bulk',
    feature: SITES_FEATURE,
    // Only deletes: retention by date goes on in every stage (as `lifecycle.sweep`).
    account: 'records',
    handler: (ctx) => cleanSites(ctx),
  });
  defineSchedule({ name: SITES_CLEAN_JOB, job: clean, everySeconds: 86_400 });
}
