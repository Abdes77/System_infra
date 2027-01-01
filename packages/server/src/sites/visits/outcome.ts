// What a visit led to first (track TWS3, step TWS3S10; autobuild/SPEC.md Q45.308 "Before TADI",
// "Locks"). `site_visits.outcome` is the kind of the first outcome of the visitor between the
// beginning of the visit and 30 minutes after its end, and stays once it is written. The outcome and
// the page views of its visit arrive in any order: the job `sites.visit-outcome` looks for the visit
// when there is an outcome, the fold (fold.ts) for the outcome when it made a visit, by the same
// function. The sum of the day is counted by the job alone, once an event, also without a visitor.
import type { TenantWriteTx } from '@erp/db';
import type { JobContext, JobResult } from '@erp/jobs';
import { DaySums, dayOf, VISIT_GAP_MS } from './days.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GAP = `interval '${VISIT_GAP_MS} milliseconds'`;

// Of two visits that hold the time, the newer one: as a page view of that time would go to it.
const MARK_AT = `update tenant.site_visits v set outcome = $5
  where v.tenant_id = $1::uuid and v.outcome is null and v.id = (
    select n.id from tenant.site_visits n
     where n.tenant_id = $1::uuid and n.site_id = $2::uuid and n.visitor_id = $3::uuid
       and n.started_at <= $4::timestamptz and n.ended_at >= $4::timestamptz - ${GAP}
     order by n.started_at desc, n.id desc limit 1)`;
// An outcome of the visit until then that is recorded, and whose job has not run yet, came first.
const MARK = `update tenant.site_visits v set outcome = coalesce((
    select f.kind from tenant.site_outcomes f
     where f.tenant_id = $1::uuid and f.visitor_id = v.visitor_id and f.site_id = v.site_id
       and f.at >= v.started_at and f.at <= least(v.ended_at + ${GAP}, $4::timestamptz)
     order by f.at, f.id limit 1), $3)
  where v.tenant_id = $1::uuid and v.id = $2::uuid and v.outcome is null`;
const FIRST = `select v.site_id::text as "siteId", v.visitor_id::text as "visitorId",
    o.at::text as at, o.kind
  from jsonb_to_recordset($2::jsonb) as r
    (site_id uuid, visitor_id uuid, since timestamptz, until timestamptz)
  join tenant.site_visits v on v.tenant_id = $1::uuid and v.visitor_id = r.visitor_id
   and v.site_id = r.site_id and v.started_at <= r.until and v.ended_at >= r.since - ${GAP}
   and v.outcome is null
  cross join lateral (
    select f.at, f.kind from tenant.site_outcomes f
     where f.tenant_id = $1::uuid and f.visitor_id = v.visitor_id and f.site_id = v.site_id
       and f.at >= v.started_at and f.at <= v.ended_at + ${GAP}
     order by f.at, f.id limit 1) o
 order by v.id`;
const OUTCOME = `select site_id::text as site_id, visitor_id::text as visitor_id,
    version_id::text as version_id, page_key, via, at
  from tenant.site_outcomes where tenant_id = $1::uuid and id = $2::uuid`;

/**
 * Writes the kind at the visit that holds the time, unless that visit has an outcome already. The
 * caller holds the visitor's row.
 */
export async function markVisitOutcome(
  tx: TenantWriteTx,
  of: { siteId: string; visitorId: string; at: string; kind: string },
): Promise<void> {
  await tx.query(MARK_AT, [tx.tenantId, of.siteId, of.visitorId, of.at, of.kind]);
}

/**
 * The same for a step of this time, at a visit that is known by its id; one that is gone is no error.
 * An outcome of that visit that is older than the step and waits for its job goes before it.
 */
export async function markVisit(
  tx: TenantWriteTx,
  visitId: string,
  step: { at: string; kind: string },
): Promise<void> {
  await tx.query(MARK, [tx.tenantId, visitId, step.kind, step.at]);
}

/**
 * Marks the visits of these visitors that hold a time from `from` to `to` (in milliseconds), each
 * with the first of the outcomes that are there, whichever of them is told of first.
 */
export async function markFirstOutcomes(
  tx: TenantWriteTx,
  spans: readonly { siteId: string; visitorId: string; from: number; to: number }[],
): Promise<void> {
  const rows = await tx.query<{ siteId: string; visitorId: string; at: string; kind: string }>(
    FIRST,
    [
      tx.tenantId,
      JSON.stringify(
        spans.map(({ siteId, visitorId, from, to }) => ({
          site_id: siteId,
          visitor_id: visitorId,
          since: new Date(from).toISOString(),
          until: new Date(to).toISOString(),
        })),
      ),
    ],
  );
  for (const row of rows) await markVisitOutcome(tx, row);
}

type Outcome = {
  site_id: string;
  visitor_id: string | null;
  version_id: string;
  page_key: string;
  via: string;
  at: Date;
};

async function count(tx: TenantWriteTx, id: string, read: Outcome): Promise<void> {
  const { site_id, visitor_id, version_id, page_key, via, at } = read;
  if (visitor_id !== null) {
    // Alone, not with others as `visitorNow` holds it: a fold at work may have made the visit and have
    // looked for outcomes before this one was there. This waits for its end, and then sees the visit;
    // a fold that comes later waits for this, and then sees the outcome.
    await tx.query(
      `select 1 from tenant.site_visitors
        where tenant_id = $1::uuid and site_id = $2::uuid and id = $3::uuid for update`,
      [tx.tenantId, site_id, visitor_id],
    );
    const [now] = await tx.query<Outcome>(`${OUTCOME} for share`, [tx.tenantId, id]);
    if (now?.visitor_id === visitor_id) {
      const time = at.getTime();
      await markFirstOutcomes(tx, [
        { siteId: site_id, visitorId: visitor_id, from: time, to: time },
      ]);
    }
  }
  const sums = new DaySums();
  sums.add({ site_id, day: dayOf(at.getTime()), version_id, page_key }, 'outcome', via);
  await sums.write(tx, () => 0);
}

/**
 * The handler of `sites.visit-outcome`, on `site.outcome.recorded { id }`: one `outcome` in the sums
 * of its day, and its visit marked. Both, and that the event is done, are one change. An id this
 * company has no outcome of changes nothing. An outcome taken back later stays counted.
 */
export async function countOutcome(ctx: JobContext): Promise<JobResult> {
  const { id } = (ctx.event?.payload ?? {}) as { id?: unknown };
  if (typeof id !== 'string' || !UUID.test(id)) return;
  const [read] = await ctx.db.read((tx) => tx.query<Outcome>(OUTCOME, [tx.tenantId, id]));
  if (!read) return;
  await ctx.commit({
    actor: ctx.actor,
    action: 'site.visits.outcome',
    object: { kind: 'site_outcome', id },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => count(tx, id, read),
    audit: () => ({}),
    events: () => [{ topic: 'site.visits.outcome', payload: { id } }],
  });
}
