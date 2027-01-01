// Makes visits of page views (track TWS3, step TWS3S09; autobuild/SPEC.md Q45.306, "Locks"): the job
// `sites.visits`. A change takes the oldest rows of `tenant.site_beacons`, adds them to visits and
// sums, and deletes them: all of it or nothing, so a run may be killed anywhere and begin again.
//
// Its order is that of every writer: the visitors, their page views, the visits, the sums. The
// visitors are held with others (`for share`) and never changed, so a fold waits only for somebody
// who takes something back, answers anew or counts an outcome (outcome.ts), never for one it blocks.
// Who is gone by then is counted nowhere. One fold runs in a company at a time: two would open two
// visits for one visitor.
import type { BeaconSource, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobContext, JobResult } from '@erp/jobs';
import { eventOf, type SiteEvent } from '@erp/site';
import { BULK_BATCH_ROWS, SLICE_MS } from '../../limits/bulk.ts';
import { type Counted, countedOf, DaySums, takeMessage, VISIT_GAP_MS, type Visit } from './days.ts';
import { type FoldedView, visitsFolded } from './folded.ts';
import { markFirstOutcomes } from './outcome.ts';
import { sourceOf } from './source.ts';

/** A page view is not read any more, and deleted, when it is this old. */
export const BEACON_KEPT_MS = 22 * 3_600_000;

/** Why a message is dropped; `section`: nothing it tells of is on that page. */
type Reason = 'gone' | 'old' | 'page' | 'rate' | 'section' | 'version';

/** What one change did, in numbers: its audit row. */
interface Folded {
  beacons: number;
  visits: number;
  views: number;
  /** Messages, by the reason. */
  dropped: Partial<Record<Reason, number>>;
  /** Single events of parts a page does not have, also of messages that were taken. */
  strange: number;
}

/** The pages of a version and the ids of their sections; null for none of this site. */
type Outline = ReadonlyMap<string, ReadonlySet<string>> | null;

/** There is nothing to do, or somebody else does it: the change ends and nothing is written. */
class NothingToFold extends Error {}

const LOCK = `select pg_try_advisory_xact_lock(hashtextextended('sites.visits:' || $1, 0)) as mine`;
const OLDEST = `select id::text as id, visitor_id::text as visitor_id, site_id::text as site_id,
    version_id::text as version_id
  from tenant.site_beacons where tenant_id = $1::uuid order by at, id limit $2`;
const OUTLINES = `select v.site_id::text as site_id, v.id::text as id, p.page ->> 'key' as key,
    jsonb_path_query_array(p.page, 'lax $.sections[*].id') as sections
  from tenant.site_versions v
  left join lateral jsonb_path_query(v.doc, 'lax $.pages[*]') as p (page) on true
 where v.tenant_id = $1::uuid and v.id = any($2::uuid[])`;
const VISITORS = `select id::text as id, site_id::text as site_id, marketing
  from tenant.site_visitors where tenant_id = $1::uuid and id = any($2::uuid[])
 order by site_visitors.id for share`;
const BEACONS = `select id::text as id, site_id::text as site_id, visitor_id::text as visitor_id,
    version_id::text as version_id, page_key, at, events, source
  from tenant.site_beacons where tenant_id = $1::uuid and id = any($2::uuid[])
 order by site_beacons.id for update skip locked`;
const VISITS = `select s.id::text as id, s.site_id::text as site_id,
    s.visitor_id::text as visitor_id, s.started_at, s.ended_at, s.pages, s.first_page,
    s.version_id::text as version_id, s.landing_page, s.landing, s.counted, s.utm, s.platform,
    s.channel, s.referrer_host
  from jsonb_to_recordset($2::jsonb) as r (visitor_id uuid, since timestamptz, until timestamptz)
  join tenant.site_visits s on s.tenant_id = $1::uuid and s.visitor_id = r.visitor_id
   and s.ended_at >= r.since and s.started_at <= r.until
 order by s.id for update of s`;
const SAVE_VISITS = `insert into tenant.site_visits
    (tenant_id, id, site_id, visitor_id, started_at, ended_at, pages, first_page, version_id,
     landing_page, landing, counted, utm, platform, channel, referrer_host)
  select $1::uuid, r.id, r.site_id, r.visitor_id, r.started_at, r.ended_at, r.pages, r.first_page,
      r.version_id, r.landing_page, r.landing, r.counted, r.utm, r.platform, r.channel,
      r.referrer_host
    from jsonb_to_recordset($2::jsonb) as r (id uuid, site_id uuid, visitor_id uuid,
        started_at timestamptz, ended_at timestamptz, pages int, first_page text, version_id uuid,
        landing_page text, landing text, counted jsonb, utm jsonb, platform text, channel text,
        referrer_host text)
   order by r.id
  on conflict (tenant_id, id) do update set
    started_at = excluded.started_at, ended_at = excluded.ended_at, pages = excluded.pages,
    first_page = excluded.first_page, version_id = excluded.version_id,
    landing_page = excluded.landing_page, landing = excluded.landing, counted = excluded.counted,
    utm = excluded.utm, platform = excluded.platform, channel = excluded.channel,
    referrer_host = excluded.referrer_host`;
const DELETE =
  'delete from tenant.site_beacons where tenant_id = $1::uuid and id = any($2::uuid[])';

type BeaconStored = {
  id: string;
  site_id: string;
  visitor_id: string;
  version_id: string;
  page_key: string;
  at: Date;
  events: string[];
  source: BeaconSource | null;
};
type VisitStored = {
  id: string;
  site_id: string;
  visitor_id: string;
  started_at: Date;
  ended_at: Date;
  pages: number;
  first_page: string;
  version_id: string;
  landing_page: string | null;
  landing: string | null;
  counted: Partial<Counted>;
  utm: Visit['utm'];
  platform: string | null;
  channel: Visit['channel'];
  referrer_host: string | null;
};

const unique = (values: readonly string[]): string[] => [...new Set(values)];
const versionKey = (siteId: string, versionId: string): string => `${siteId} ${versionId}`;

/** Reads the outlines of the versions that `outlines` has not yet, before anything is locked. */
async function readOutlines(
  tx: TenantWriteTx,
  outlines: Map<string, Outline>,
  named: readonly { site_id: string; version_id: string }[],
): Promise<void> {
  const missing = named.filter((n) => !outlines.has(versionKey(n.site_id, n.version_id)));
  if (missing.length === 0) return;
  for (const n of missing) outlines.set(versionKey(n.site_id, n.version_id), null);
  const rows = await tx.query<{
    site_id: string;
    id: string;
    key: string | null;
    sections: string[];
  }>(OUTLINES, [tx.tenantId, unique(missing.map((n) => n.version_id))]);
  const read = new Map<string, Map<string, ReadonlySet<string>>>();
  for (const { site_id, id, key, sections } of rows) {
    const pages = read.get(versionKey(site_id, id)) ?? new Map<string, ReadonlySet<string>>();
    if (key !== null) pages.set(key, new Set(sections));
    read.set(versionKey(site_id, id), pages);
  }
  for (const [key, pages] of read) outlines.set(key, pages);
}

/** The visits of these visitors that a message of theirs can go on with, locked. */
async function visitsOf(
  tx: TenantWriteTx,
  messages: readonly { visitor_id: string; at: Date }[],
): Promise<Map<string, Visit[]>> {
  const spans = new Map<string, { since: number; until: number }>();
  for (const { visitor_id, at } of messages) {
    const time = at.getTime();
    const span = spans.get(visitor_id) ?? { since: time, until: time };
    spans.set(visitor_id, {
      since: Math.min(span.since, time),
      until: Math.max(span.until, time),
    });
  }
  const found = new Map<string, Visit[]>([...spans.keys()].map((id) => [id, []]));
  if (spans.size === 0) return found;
  const rows = await tx.query<VisitStored>(VISITS, [
    tx.tenantId,
    JSON.stringify(
      [...spans].map(([visitor_id, { since, until }]) => ({
        visitor_id,
        since: new Date(since - VISIT_GAP_MS).toISOString(),
        // A time of the database can be finer than a millisecond.
        until: new Date(until + VISIT_GAP_MS + 1).toISOString(),
      })),
    ),
  ]);
  for (const row of rows) {
    found.get(row.visitor_id)?.push({
      id: row.id,
      siteId: row.site_id,
      visitorId: row.visitor_id,
      startedAt: row.started_at.getTime(),
      endedAt: row.ended_at.getTime(),
      pages: row.pages,
      firstPage: row.first_page,
      versionId: row.version_id,
      landingPage: row.landing_page,
      landing: row.landing,
      utm: row.utm,
      platform: row.platform,
      channel: row.channel,
      referrerHost: row.referrer_host,
      counted: countedOf(row.counted),
    });
  }
  return found;
}

const saveVisits = (tx: TenantWriteTx, visits: readonly Visit[]): Promise<unknown> =>
  tx.query(SAVE_VISITS, [
    tx.tenantId,
    JSON.stringify(
      visits.map((v) => ({
        id: v.id,
        site_id: v.siteId,
        visitor_id: v.visitorId,
        started_at: new Date(v.startedAt).toISOString(),
        ended_at: new Date(v.endedAt).toISOString(),
        pages: v.pages,
        first_page: v.firstPage,
        version_id: v.versionId,
        landing_page: v.landingPage,
        landing: v.landing,
        counted: v.counted,
        utm: v.utm,
        platform: v.platform,
        channel: v.channel,
        referrer_host: v.referrerHost,
      })),
    ),
  ]);

/**
 * The most refs beside its links a page can have: each part seen, begun and sent, 4 depths, 5
 * channels, 4 ways of an outcome.
 */
const othersOn = (sections: number): number => 3 * sections + 13;

/** One change; what it did, and whether it found as many page views as it takes. */
async function fold(
  tx: TenantWriteTx,
  outlines: Map<string, Outline>,
  now: number,
  most: number,
): Promise<{ done: Folded; full: boolean }> {
  const [lock] = await tx.query<{ mine: boolean }>(LOCK, [tx.tenantId]);
  if (!lock?.mine) throw new NothingToFold();
  const named = await tx.query<{
    id: string;
    visitor_id: string;
    site_id: string;
    version_id: string;
  }>(OLDEST, [tx.tenantId, most]);
  if (named.length === 0) throw new NothingToFold();
  await readOutlines(tx, outlines, named);

  const visitors = new Map(
    (
      await tx.query<{ id: string; site_id: string; marketing: boolean }>(VISITORS, [
        tx.tenantId,
        unique(named.map((n) => n.visitor_id)),
      ])
    ).map((row) => [row.id, row]),
  );
  const beacons = await tx.query<BeaconStored>(BEACONS, [tx.tenantId, named.map((n) => n.id)]);
  // All of them are held by somebody who takes something back: the next run sees what is left.
  if (beacons.length === 0) throw new NothingToFold();
  beacons.sort((a, b) => a.at.getTime() - b.at.getTime() || (a.id < b.id ? -1 : 1));

  const done: Folded = { beacons: beacons.length, visits: 0, views: 0, dropped: {}, strange: 0 };
  const drop = (reason: Reason): void => {
    done.dropped[reason] = (done.dropped[reason] ?? 0) + 1;
  };
  const taken: (BeaconStored & { known: SiteEvent[] })[] = [];
  for (const beacon of beacons) {
    const visitor = visitors.get(beacon.visitor_id);
    const outline = outlines.get(versionKey(beacon.site_id, beacon.version_id));
    const sections = outline?.get(beacon.page_key);
    if (visitor?.site_id !== beacon.site_id) drop('gone');
    else if (now - beacon.at.getTime() > BEACON_KEPT_MS) drop('old');
    else if (!outline) drop('version');
    else if (!sections) drop('page');
    else {
      const known = beacon.events
        .map((text) => eventOf(text))
        .filter((event): event is SiteEvent => event !== null && isOn(sections, event));
      done.strange += beacon.events.length - known.length;
      if (known.length === 0) drop('section');
      else taken.push({ ...beacon, known });
    }
  }

  const visits = await visitsOf(tx, taken);
  const sums = new DaySums();
  const changed = new Set<Visit>();
  const views: FoldedView[] = [];
  for (const { site_id, visitor_id, version_id, page_key, at, source, known } of taken) {
    const who = { siteId: site_id, visitorId: visitor_id };
    const told = {
      at: at.getTime(),
      versionId: version_id,
      pageKey: page_key,
      events: known,
      source: source && sourceOf(source.from, source.ref),
      landing: visitors.get(visitor_id)?.marketing ? (source?.from ?? null) : null,
    };
    const added = takeMessage(visits.get(visitor_id) as Visit[], who, told, sums, newId);
    if (added === null) {
      drop('rate');
      continue;
    }
    changed.add(added.visit);
    if (added.fresh) done.visits += 1;
    done.views += added.views;
    for (let i = 0; i < added.views; i += 1) {
      views.push({
        ...who,
        visitId: added.visit.id,
        versionId: version_id,
        pageKey: page_key,
        at: at.toISOString(),
      });
    }
  }
  if (changed.size > 0) {
    await saveVisits(tx, [...changed]);
    // The outcomes whose job came before their visit was there. The job alone counts them.
    await markFirstOutcomes(
      tx,
      [...changed].map(({ siteId, visitorId, startedAt, endedAt }) => ({
        siteId,
        visitorId,
        from: startedAt,
        to: endedAt,
      })),
    );
  }
  await sums.write(tx, ({ site_id, version_id, page_key }) =>
    othersOn(outlines.get(versionKey(site_id, version_id))?.get(page_key)?.size ?? 0),
  );
  await tx.query(DELETE, [tx.tenantId, beacons.map((b) => b.id)]);
  await visitsFolded(tx, views);
  return { done, full: named.length === most };
}

/** Whether the page has the part an event tells of; `-` is the frame around it. */
function isOn(sections: ReadonlySet<string>, { kind, ref }: SiteEvent): boolean {
  if (kind === 'view' || kind === 'depth') return true;
  const section = kind === 'click' ? (ref.split('.')[0] ?? '') : ref;
  return (kind === 'click' && section === '-') || sections.has(section);
}

/**
 * One run of `sites.visits` at `now` (default: the current time), in changes of at most `most` page
 * views, until none is left or its time is used: then `again`. A run that finds none, or another
 * run at work, writes nothing. The audit row and the event hold numbers alone.
 */
export async function foldBeacons(
  ctx: JobContext,
  options: { now?: Date; most?: number } = {},
): Promise<JobResult> {
  const now = (options.now ?? new Date()).getTime();
  const most = options.most ?? BULK_BATCH_ROWS;
  const until = performance.now() + SLICE_MS;
  const outlines = new Map<string, Outline>();
  for (;;) {
    try {
      const { full } = await ctx.commit({
        actor: ctx.actor,
        action: 'site.visits.fold',
        object: { kind: 'tenant', id: ctx.tenantId },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) => fold(tx, outlines, now, most),
        audit: ({ done }) => ({ ...done }),
        events: ({ done: { beacons, visits } }) => [
          { topic: 'site.visits.folded', payload: { beacons, visits } },
        ],
      });
      if (!full) return;
    } catch (error) {
      if (error instanceof NothingToFold) return;
      throw error;
    }
    // A loop: with the next minute's run beside it, one of the two soon finds the other at work.
    if (ctx.signal.aborted || performance.now() >= until) {
      return { again: { afterSeconds: 0, loop: true } };
    }
  }
}
