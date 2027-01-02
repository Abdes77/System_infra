// How long the traces of visitors are kept (track TWS3, step TWS3S11; autobuild/SPEC.md Q45.308,
// Q45.310, "Locks"): the job `sites.visits-clean`, once an hour. The times stand here and nowhere
// else; the text on data protection of every website (`legal.visits.time`, `visits.time` of
// `@erp/site`) and docs/contracts/tenancy.md 5.1 promise the same ones, and keep.test.ts compares them.
//
// Each kind of row is looked for without a lock and then removed in changes of its own, at most 1,000
// rows each, which judge every row again under its lock: a run may be killed anywhere, and the next
// one finds what is left. The locks come in the order of every writer: the visitor first. What
// somebody else holds is passed over, and the run comes again for it.
import type { TenantReadTx, TenantWriteTx } from '@erp/db';
import type { JobContext, JobResult } from '@erp/jobs';
import { BULK_BATCH_ROWS, SLICE_MS } from '../../limits/bulk.ts';
import { BEACON_KEPT_MS } from './fold.ts';
import { markFirstOutcomes } from './outcome.ts';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * What is promised as "at most" goes this much earlier. On a database that sleeps a pass can come
 * just under two hours after the last one (`mayWaitDue` of `@erp/jobs`), and it takes its time.
 */
export const LATE_MS = 3 * HOUR_MS;

/** How long what is kept. */
export const KEPT = {
  /** A page view, whoever failed to make a visit of it: with `LATE_MS` the 25 hours promised. */
  beaconMs: BEACON_KEPT_MS,
  visitDays: 90,
  /** A visit that led to something. */
  ledVisitDays: 400,
  /** The whole landing address and the host before it, from the arrival. */
  arrivalDays: 90,
  /** The landing address of an outcome. */
  outcomeLandingDays: 30,
  /** What a visit remembers of what it has counted, from its end. */
  countedDays: 1,
  /** At most: with `LATE_MS` before. */
  visitorDays: 400,
  /** As the trigger of `tenant.site_consents` has it. */
  consentMonths: 25,
} as const;

/**
 * A visitor our script made this long ago, who left nothing, is taken for one no browser knows: of two
 * tabs that answered at once, of a yes whose reply was lost or that a refusal overtook. Never an older
 * one: the visits of somebody who was here have an end too, and the next page view of a visitor who is
 * gone ends as a refusal.
 */
export const LOST = { fromMs: HOUR_MS, toMs: DAY_MS } as const;

/** From this age on a page view is one that nobody reads in time; a pass sees each at such an age. */
const UNREAD_MS = BEACON_KEPT_MS - 2 * HOUR_MS;

/** The time `ms` before the run, which is $2 of every statement here. */
const before = (ms: number): string => `$2::timestamptz - interval '${ms / 1000} seconds'`;

interface Cleaned {
  rows: number;
  /** Somebody else held one of them. */
  passed: boolean;
}
interface Kind {
  what: string;
  /** The ids of at most `most` rows whose time is over. */
  find(tx: TenantReadTx, now: string, most: number): Promise<string[]>;
  clean(tx: TenantWriteTx, now: string, ids: readonly string[]): Promise<Cleaned>;
}

async function idsOf(
  tx: TenantReadTx,
  table: string,
  due: string,
  now: string,
  most: number,
): Promise<string[]> {
  const rows = await tx.query<{ id: string }>(
    `select id::text as id from tenant.${table}
      where tenant_id = $1::uuid and ${due} limit $3`,
    [tx.tenantId, now, most],
  );
  return rows.map((row) => row.id);
}

/** Locks those of the rows nobody else holds, in the order of their ids, without waiting. */
async function hold(tx: TenantWriteTx, table: string, ids: readonly string[]): Promise<string[]> {
  const rows = await tx.query<{ id: string }>(
    `select id::text as id from tenant.${table} where tenant_id = $1::uuid and id = any($2::uuid[])
      order by ${table}.id for update skip locked`,
    [tx.tenantId, ids],
  );
  return rows.map((row) => row.id);
}

/** Rows that are changed or removed for what they and the tables beside them say. */
const single = (what: string, table: string, due: string, act: string): Kind => ({
  what,
  find: (tx, now, most) => idsOf(tx, table, due, now, most),
  async clean(tx, now, ids) {
    const held = await hold(tx, table, ids);
    // A statement of its own, which sees what was written until the lock was ours.
    const rows = await tx.query(
      `${act} where tenant_id = $1::uuid and ${due} and id = any($3::uuid[]) returning 1 as done`,
      [tx.tenantId, now, held],
    );
    return { rows: rows.length, passed: held.length < ids.length };
  },
});

const OF_LOST = `scripted and created_at > ${before(LOST.toMs)}`;
const nothingIn = (table: string): string => `not exists (select from tenant.${table} n
  where n.tenant_id = site_visitors.tenant_id and n.visitor_id = site_visitors.id)`;

const VISITOR_DUE = `created_at <= ${before(KEPT.visitorDays * DAY_MS - LATE_MS)}`;
const VISIT_DUE = `started_at <= ${before(KEPT.visitDays * DAY_MS)}
  and (outcome is null or started_at <= ${before(KEPT.ledVisitDays * DAY_MS)})`;

type VisitSpan = {
  id: string;
  site_id: string;
  visitor_id: string;
  started_at: Date;
  ended_at: Date;
  outcome: string | null;
};
const SPAN = `s.id::text as id, s.site_id::text as site_id, s.visitor_id::text as visitor_id,
  s.started_at, s.ended_at, s.outcome`;

/**
 * Writes at these visits what they led to. Their job may never have come: it does not run while the
 * feature is off.
 */
async function markLed(tx: TenantWriteTx, visits: readonly VisitSpan[]): Promise<void> {
  const open = visits.filter((visit) => visit.outcome === null);
  if (open.length === 0) return;
  await markFirstOutcomes(
    tx,
    open.map((visit) => ({
      siteId: visit.site_id,
      visitorId: visit.visitor_id,
      from: visit.started_at.getTime(),
      to: visit.ended_at.getTime(),
    })),
  );
}

/**
 * Removes visitors by their age. That takes nothing back: outcomes, steps and the visits that have
 * time left stay as they are, but none of them names the visitor any more. A visit, whose column
 * takes no null, gets its own id there, which is nobody's. Nobody could ask for it to be forgotten
 * from now on, so what might still tell a person goes with the name: the whole address.
 */
const agedVisitors: Kind = {
  what: 'visitors',
  find: (tx, now, most) => idsOf(tx, 'site_visitors', VISITOR_DUE, now, most),
  async clean(tx, _now, ids) {
    const held = await hold(tx, 'site_visitors', ids);
    const of = [tx.tenantId, held];
    const theirs = 'tenant_id = $1::uuid and visitor_id = any($2::uuid[])';
    await tx.query(`delete from tenant.site_beacons where ${theirs}`, of);
    await tx.query(
      `select 1 as held from tenant.site_outcomes where ${theirs} order by id for update`,
      of,
    );
    await tx.query(`update tenant.site_steps set visitor_id = null where ${theirs}`, of);
    await markLed(
      tx,
      await tx.query<VisitSpan>(
        `select ${SPAN} from tenant.site_visits s where s.${theirs} order by s.id for update`,
        of,
      ),
    );
    await tx.query(`update tenant.site_outcomes set visitor_id = null where ${theirs}`, of);
    await tx.query(
      `update tenant.site_visits set visitor_id = id, landing = null, counted = '{}' where ${theirs}`,
      of,
    );
    const gone = await tx.query(
      `delete from tenant.site_visitors where tenant_id = $1::uuid and id = any($2::uuid[])
        returning 1 as done`,
      of,
    );
    return { rows: gone.length, passed: held.length < ids.length };
  },
};

/**
 * Removes visits by their age. The visitor is held alone first: whoever writes what a visit led to
 * holds it too, so nothing points at a visit that goes in the same moment.
 */
const agedVisits: Kind = {
  what: 'visits',
  find: (tx, now, most) => idsOf(tx, 'site_visits', VISIT_DUE, now, most),
  async clean(tx, now, ids) {
    const visitors = await tx.query<{ id: string }>(
      `select v.id::text as id from tenant.site_visitors v
        where v.tenant_id = $1::uuid and v.id in (
          select s.visitor_id from tenant.site_visits s
           where s.tenant_id = $1::uuid and s.id = any($2::uuid[]))
        order by v.id for update skip locked`,
      [tx.tenantId, ids],
    );
    const held = await tx.query<VisitSpan>(
      `select ${SPAN} from tenant.site_visits s
        where s.tenant_id = $1::uuid and s.id = any($2::uuid[])
          and (s.visitor_id = any($3::uuid[]) or not exists (
            select from tenant.site_visitors v
             where v.tenant_id = s.tenant_id and v.id = s.visitor_id))
        order by s.id for update of s skip locked`,
      [tx.tenantId, ids, visitors.map((visitor) => visitor.id)],
    );
    await markLed(tx, held);
    const gone = await tx.query(
      `delete from tenant.site_visits
        where tenant_id = $1::uuid and ${VISIT_DUE} and id = any($3::uuid[]) returning 1 as done`,
      [tx.tenantId, now, held.map((visit) => visit.id)],
    );
    return { rows: gone.length, passed: held.length < ids.length };
  },
};

/** In this order: what is promised to the hour comes first. */
const KINDS: readonly Kind[] = [
  // Whoever has a page view that nobody reads in time is no lost visitor, and nothing tells so once it
  // is deleted. Said while it is there, by an age at which nobody is judged.
  single(
    'unread',
    'site_visitors',
    `${OF_LOST} and exists (select from tenant.site_beacons b
       where b.tenant_id = site_visitors.tenant_id and b.visitor_id = site_visitors.id
         and b.at <= ${before(UNREAD_MS)})`,
    `update tenant.site_visitors set created_at = ${before(LOST.toMs)}`,
  ),
  single(
    'beacons',
    'site_beacons',
    `at <= ${before(KEPT.beaconMs)}`,
    'delete from tenant.site_beacons',
  ),
  // Whoever writes a trace holds the visitor's row: what was there before the lock is seen by the
  // second look, and what comes after it finds nobody.
  single(
    'lost',
    'site_visitors',
    `${OF_LOST} and created_at <= ${before(LOST.fromMs)}
      and ${['site_beacons', 'site_outcomes', 'site_steps', 'site_visits'].map(nothingIn).join(' and ')}`,
    'delete from tenant.site_visitors',
  ),
  agedVisitors,
  agedVisits,
  single(
    'visitor_arrivals',
    'site_visitors',
    `landed_at <= ${before(KEPT.arrivalDays * DAY_MS)}
      and (landing is not null or referrer_host is not null)`,
    'update tenant.site_visitors set landing = null, referrer_host = null',
  ),
  single(
    'visit_arrivals',
    'site_visits',
    `started_at <= ${before(KEPT.arrivalDays * DAY_MS)}
      and (landing is not null or referrer_host is not null)`,
    'update tenant.site_visits set landing = null, referrer_host = null',
  ),
  // From the end of the visit: one that goes on for longer than a day would count everything again.
  single(
    'counted',
    'site_visits',
    `ended_at <= ${before(KEPT.countedDays * DAY_MS)} and counted <> '{}'::jsonb`,
    `update tenant.site_visits set counted = '{}'`,
  ),
  single(
    'outcome_landings',
    'site_outcomes',
    `at <= ${before(KEPT.outcomeLandingDays * DAY_MS)} and landing is not null`,
    'update tenant.site_outcomes set landing = null',
  ),
  // By the clock of the database where it is behind ours: its trigger refuses a younger one.
  single(
    'consents',
    'site_consents',
    `at <= least($2::timestamptz, now()) - interval '${KEPT.consentMonths} months'`,
    'delete from tenant.site_consents',
  ),
];

/**
 * One run of `sites.visits-clean` at `now` (default: the current time), in changes of at most `most`
 * rows, until nothing is left or its time is used: then `again`. A run that finds nothing writes
 * nothing. The audit row names the kind of row and how many there were.
 */
export async function cleanVisits(
  ctx: JobContext,
  options: { now?: Date; most?: number } = {},
): Promise<JobResult> {
  const now = (options.now ?? new Date()).toISOString();
  const most = options.most ?? BULK_BATCH_ROWS;
  const until = performance.now() + SLICE_MS;
  let passed = false;
  for (const kind of KINDS) {
    for (let more = true; more; ) {
      const ids = await ctx.db.read((tx) => kind.find(tx, now, most));
      if (ids.length === 0) break;
      const done = await ctx.commit({
        actor: ctx.actor,
        action: 'site.visits.clean',
        object: { kind: 'tenant', id: ctx.tenantId },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) => kind.clean(tx, now, ids),
        audit: ({ rows }) => ({ what: kind.what, rows }),
        events: () => [{ topic: 'site.visits.cleaned', payload: {} }],
      });
      passed ||= done.passed;
      // What was passed over would be found again at once.
      more = ids.length === most && !done.passed;
      if (ctx.signal.aborted || performance.now() >= until) {
        return { again: { afterSeconds: 0, loop: true } };
      }
    }
  }
  return passed ? { again: { afterSeconds: 60, loop: true } } : undefined;
}
