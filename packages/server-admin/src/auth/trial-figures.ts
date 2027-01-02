// Running trials and the figures of an offer (TOF3S01, requirements Q42.301 and Q42.302), for
// `trials.running` and `trials.offers.figures`. Only the auth folders may name the `auth` tables; a
// subscription's `reference_id` is the tenant id. Both read over all companies in one statement, so
// neither asks `billing_state` company by company: the conditions below are its own for `trialing`
// (docs/design/part-06.md 2.13), and a test compares the two answers.
import type { OfferFigures, RunningTrial } from '@erp/api-contract-admin';
import { authDb, type SqlRunner, storedMap } from '@erp/db';
import { MICRO_TIME, microTimeExists } from '../keyset.ts';

/** Trials in one page. */
export const RUNNING_PAGE = 50;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The place after a row: its last day to the microsecond (`infinity`: none) and its company. */
export interface TrialPlace {
  day: string;
  tenantId: string;
}
const validDay = (day: string): boolean =>
  day === 'infinity' || (MICRO_TIME.test(day) && microTimeExists(day));

const encodeTrialCursor = (place: TrialPlace): string =>
  Buffer.from(`${place.day}|${place.tenantId}`, 'utf8').toString('base64url');

/** The place a cursor names, or null when it is not one of ours. */
export function decodeTrialCursor(cursor: string): TrialPlace | null {
  const buffer = Buffer.from(cursor, 'base64url');
  // Not base64url when the text does not come back the same.
  if (cursor === '' || buffer.toString('base64url') !== cursor) return null;
  const [day, tenantId, ...rest] = buffer.toString('utf8').split('|');
  if (day === undefined || tenantId === undefined || rest.length > 0) return null;
  return validDay(day) && UUID.test(tenantId) ? { day, tenantId } : null;
}

/**
 * $1, $2 the place to go on after, $3 a family or null, $4 with a card, without, or null for both.
 * Each half is cut to one page and one row before the two are put together. Without a card: the rule of
 * the trial's own end. With one: the company's current subscription, chosen as `billing_state` does.
 */
const RUNNING = `
  select r.tenant_id::text as tenant_id, r.name, r.plan_key, r.card,
         case when isfinite(r.ends)
              then to_char(r.ends at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
              else 'infinity' end as day,
         o.id::text as offer_id, o.family::text as family, o.code, o.title
    from (
      (select t.id as tenant_id, t.name, t.plan_key, false as card, b.trial_ends_at as ends,
              b.trial_offer_id as offer_id
         from platform.tenant_billing b
         join platform.tenants t on t.id = b.tenant_id
        where b.trial_ends_at > now()
          and (b.trial_ends_at, b.tenant_id) > ($1::timestamptz, $2::uuid)
          and b.past_due_since is null
          and t.status <> 'closed'
          and not exists (
                select 1 from auth.subscription s
                 where s.reference_id = b.tenant_id
                   and s.status not in ('incomplete', 'incomplete_expired', 'paused'))
          and ($3::uuid is null or exists (
                select 1 from platform.trial_offers f
                 where f.id = b.trial_offer_id and f.family = $3::uuid))
          and ($4::boolean is null or not $4::boolean)
        order by b.trial_ends_at, b.tenant_id
        limit ${RUNNING_PAGE + 1})
      union all
      (select t.id, t.name, t.plan_key, true, coalesce(s.trial_end, 'infinity'::timestamptz),
              b.trial_offer_id
         from auth.subscription s
         join platform.tenants t on t.id = s.reference_id
         left join platform.tenant_billing b on b.tenant_id = t.id
        where s.status = 'trialing'
          and (coalesce(s.trial_end, 'infinity'::timestamptz), t.id) > ($1::timestamptz, $2::uuid)
          and s.id = (
                select c.id from auth.subscription c
                 where c.reference_id = s.reference_id
                   and c.status in ('active', 'trialing', 'past_due')
                 order by coalesce(c.period_start, c.trial_start) desc nulls last, c.id desc
                 limit 1)
          and b.past_due_since is null
          and t.status <> 'closed'
          and ($3::uuid is null or exists (
                select 1 from platform.trial_offers f
                 where f.id = b.trial_offer_id and f.family = $3::uuid))
          and ($4::boolean is null or $4::boolean)
        order by 5, 1
        limit ${RUNNING_PAGE + 1})
    ) r
    left join platform.trial_offers o on o.id = r.offer_id
   order by r.ends, r.tenant_id
   limit ${RUNNING_PAGE + 1}`;

type RunningRow = {
  tenant_id: string;
  name: string;
  plan_key: string;
  card: boolean;
  day: string;
  offer_id: string | null;
  family: string | null;
  code: string | null;
  title: unknown;
};

function offerOf(row: RunningRow): RunningTrial['offer'] {
  if (row.offer_id === null || row.family === null) return null;
  const title =
    row.title === null
      ? null
      : storedMap<string>(row.title, 'trial_offers.title', row.offer_id).map;
  return { id: row.offer_id, family: row.family, code: row.code, title };
}

export interface RunningQuery {
  after?: TrialPlace;
  offerFamily?: string | undefined;
  cardRequired?: boolean | undefined;
}

/** One page of the trials that run, the nearest last day first, then by company. */
export async function runningTrials(
  query: RunningQuery,
  conn: SqlRunner = authDb('admin'),
): Promise<{ trials: RunningTrial[]; next: string | null }> {
  const after = query.after ?? {
    day: '-infinity',
    tenantId: '00000000-0000-0000-0000-000000000000',
  };
  const rows = await conn.query<RunningRow>(RUNNING, [
    after.day,
    after.tenantId,
    query.offerFamily ?? null,
    query.cardRequired ?? null,
  ]);
  const page = rows.slice(0, RUNNING_PAGE);
  const last = page[page.length - 1];
  return {
    trials: page.map((row) => ({
      tenantId: row.tenant_id,
      name: row.name,
      planKey: row.plan_key,
      offer: offerOf(row),
      cardRequired: row.card,
      lastDay: row.day === 'infinity' ? null : new Date(row.day).toISOString(),
    })),
    next:
      rows.length > RUNNING_PAGE && last
        ? encodeTrialCursor({ day: last.day, tenantId: last.tenant_id })
        : null,
  };
}

/**
 * A row per version, the newest offer first. A company counts where it exists and has a use of the
 * version; for the whole offer once, however many versions it used. A use of a deleted company stays in
 * `trial_uses` and finds no company. `held` and `waiting`: the places taken by signups, by the conditions
 * of `platform.offer_places_left` (4242), and a test compares the two.
 */
const FIGURES = `
  with versions as (
    select o.id, o.family, o.created_at,
           o.card_required and o.max_uses is not null as takes_places,
           min(o.created_at) over (partition by o.family) as family_since
      from platform.trial_offers o
     where $1::uuid[] is null or o.family = any($1::uuid[])),
  tenants_used as (
    select distinct v.family, v.id, u.tenant_id
      from versions v
      join platform.trial_uses u on u.offer_id = v.id
      join platform.tenants t on t.id = u.tenant_id),
  paying as (
    select distinct s.reference_id as tenant_id
      from auth.subscription s
     where s.status in ('active', 'past_due')),
  counted as (
    select c.family, c.id, count(distinct c.tenant_id)::int as workspaces,
           count(distinct p.tenant_id)::int as paying
      from tenants_used c
      left join paying p on p.tenant_id = c.tenant_id
     group by grouping sets ((c.family, c.id), (c.family))),
  started as (
    select g.trial_offer_id as id, count(*)::int as signups,
           (count(*) filter (where v.takes_places and g.status = 'started'
                               and g.offer_held_until > now()))::int as held,
           (count(*) filter (where v.takes_places and g.status = 'paid'))::int as waiting
      from platform.signups g
      join versions v on v.id = g.trial_offer_id
     group by g.trial_offer_id)
  select v.family::text as family, v.id::text as id, coalesce(s.signups, 0) as signups,
         coalesce(s.held, 0) as held, coalesce(s.waiting, 0) as waiting,
         coalesce(one.workspaces, 0) as workspaces, coalesce(one.paying, 0) as paying,
         coalesce(whole.workspaces, 0) as all_workspaces, coalesce(whole.paying, 0) as all_paying
    from versions v
    left join started s on s.id = v.id
    left join counted one on one.family = v.family and one.id = v.id
    left join counted whole on whole.family = v.family and whole.id is null
   order by v.family_since desc, v.family, v.created_at, v.id`;

type FiguresRow = {
  family: string;
  id: string;
  signups: number;
  held: number;
  waiting: number;
  workspaces: number;
  paying: number;
  all_workspaces: number;
  all_paying: number;
};

/** The figures of every offer, or of these families; one that is not there is left out. */
export async function offerFigures(
  families?: string[],
  conn: SqlRunner = authDb('admin'),
): Promise<OfferFigures[]> {
  const rows = await conn.query<FiguresRow>(FIGURES, [
    families?.filter((family) => UUID.test(family)) ?? null,
  ]);
  const offers = new Map<string, OfferFigures>();
  for (const row of rows) {
    const offer = offers.get(row.family) ?? {
      family: row.family,
      versions: [],
      all: { signups: 0, workspaces: row.all_workspaces, paying: row.all_paying },
      held: 0,
      waiting: 0,
    };
    offer.versions.push({
      id: row.id,
      signups: row.signups,
      workspaces: row.workspaces,
      paying: row.paying,
    });
    // A signup has one version, so the offer's signups are the sum, and so are its places.
    offer.all.signups += row.signups;
    offer.held += row.held;
    offer.waiting += row.waiting;
    offers.set(row.family, offer);
  }
  return [...offers.values()];
}
