// How a website was used, in sums that tell nothing of one person (track TWS3, step TWS3S12;
// autobuild/SPEC.md Q45.316). Read from `tenant.site_days`, which names no visitor, the answers by
// their basis, and of a version its number and the titles of its pages; each table by an index.
//
// Few visits are somebody: where he came from, what he read and what he sent. So everything but the
// numbers of visits and views is told only of whole groups of days with at least `VISITS_LEAST` visits.
// The groups are always the same, whatever is asked and whenever: a group begins with the first day
// after the one before it on which anything was counted, and ends with the day on which it has enough.
// So two answers differ by whole groups, and taking one from the other tells of no fewer visits than
// one answer does. Two things would undo that:
//
// - A day that still grows: asked twice, its one new visit would stand alone. A day belongs to a group
//   only when it is over and every page view of it is counted (`settledBefore`).
// - A day that is left over: a group that is not full yet is not told of at all.
//
// A new member of the answer goes into what `of` a stretch of days is read, and so keeps both.
import type { TenantDb, TenantReadTx } from '@erp/db';
import type { Channel } from '@erp/site';
import { dayOf } from './days.ts';

/** Of fewer visits only their number and that of the views is told. */
export const VISITS_LEAST = 5;
/** The most pages of one answer. */
export const PAGES_MOST = 200;
/** A page view that arrived just before midnight is written by then. */
const ARRIVING_MS = 5 * 60_000;
const DAY_MS = 86_400_000;

/** Days (UTC), both included. */
export interface Days {
  from: string;
  to: string;
}

export interface PageFigures {
  pageKey: string;
  title: Record<string, string> | null;
  versionId: string;
  versionNumber: number | null;
  visits: number;
  views: number;
  read: { 25: number; 50: number; 75: number; 100: number };
  partsSeen: number;
  clicks: number;
  formsBegun: number;
  formsSent: number;
}

export interface SiteFigures {
  totals: {
    visits: number;
    views: number;
    arrivals: { channel: Channel; n: number }[];
    outcomes: { via: 'form' | 'booking' | 'shop' | 'chat'; n: number }[];
    forms: { begun: number; sent: number; givenUp: number };
  };
  answers: { yes: number; no: number; notAsked: number };
  tooFew: boolean;
  /** The days everything but `totals.visits` and `totals.views` is of. */
  told: Days | null;
  pages: PageFigures[];
  more: boolean;
}

const nextDay = (day: string): string => dayOf(Date.parse(day) + DAY_MS);

/**
 * The first day whose sums can still change: today, or an earlier one while page views of it wait to
 * be counted. The fold deletes them in the change that counts them, so this is read before the sums.
 */
async function settledBefore(tx: TenantReadTx, now: Date): Promise<string> {
  const [row] = await tx.query<{ at: Date | null }>(
    'select min(at) as at from tenant.site_beacons where tenant_id = $1::uuid',
    [tx.tenantId],
  );
  const over = now.getTime() - ARRIVING_MS;
  return dayOf(Math.min(over, row?.at?.getTime() ?? over));
}

type DayRow = { day: string; visits: string; views: string };

// The last day before `from` that is a group's end whatever came before it, because it has enough
// visits by itself. A busy site has it a day or two back, and a site without one has few rows. Asked
// by itself: inside the next statement it hides from the planner how few days that one is about, and
// every row of every company is read instead.
const GROUP_END = `select day::text as day from tenant.site_days
  where tenant_id = $1::uuid and site_id = $2::uuid and kind = 'visit' and day < $3::date
  group by site_days.day having sum(n) >= $4::int
  order by site_days.day desc limit 1`;
const DAYS = `select day::text as day,
    coalesce(sum(n) filter (where kind = 'visit'), 0)::text as visits,
    coalesce(sum(n) filter (where kind = 'view'), 0)::text as views
  from tenant.site_days
 where tenant_id = $1::uuid and site_id = $2::uuid and day between $3::date and $4::date and n > 0
 group by site_days.day`;
const ANSWERS = `select (at at time zone 'UTC')::date::text as day, basis, count(*)::text as n
    from tenant.site_consents
   where tenant_id = $1::uuid and site_id = $2::uuid
     and at >= $3::timestamptz and at < $4::timestamptz
   group by 1, 2`;

/** What each basis of `tenant.site_consents` is as an answer; `on_request` was none. */
const SAID: Readonly<Record<string, keyof SiteFigures['answers']>> = {
  yes: 'yes',
  yes_over_signal: 'yes',
  no: 'no',
  signal: 'no',
  not_asked: 'notAsked',
};

/** A day on which anything was counted. */
interface CountedDay {
  day: string;
  visits: number;
  views: number;
  answers: SiteFigures['answers'];
}

/** The days until `to` on which anything was counted, from where the groups can be told from. */
async function daysFor(
  tx: TenantReadTx,
  siteId: string,
  { from, to }: Days,
): Promise<CountedDay[]> {
  const of = [tx.tenantId, siteId];
  const [end] = await tx.query<{ day: string }>(GROUP_END, [...of, from, VISITS_LEAST]);
  const since = end?.day;
  const days = new Map<string, CountedDay>();
  const on = (day: string): CountedDay => {
    const known = days.get(day);
    if (known) return known;
    const made = { day, visits: 0, views: 0, answers: { yes: 0, no: 0, notAsked: 0 } };
    days.set(day, made);
    return made;
  };
  for (const row of await tx.query<DayRow>(DAYS, [...of, since ?? '-infinity', to])) {
    Object.assign(on(row.day), { visits: Number(row.visits), views: Number(row.views) });
  }
  const answers = await tx.query<{ day: string; basis: string; n: string }>(ANSWERS, [
    ...of,
    since === undefined ? '-infinity' : `${since}T00:00:00Z`,
    `${nextDay(to)}T00:00:00Z`,
  ]);
  for (const { day, basis, n } of answers) {
    const said = SAID[basis];
    if (said !== undefined) on(day).answers[said] += Number(n);
  }
  return [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

/**
 * From the first to the last day of the whole groups within `asked`, which follow each other; null for
 * none. `days` are those on which anything was counted, in their order, from a group's end or from the
 * first one on.
 */
export function wholeGroups(
  days: readonly { day: string; visits: number }[],
  asked: Days,
): Days | null {
  const told: Days[] = [];
  let begins: string | null = null;
  let visits = 0;
  for (const one of days) {
    begins ??= one.day;
    visits += one.visits;
    if (visits < VISITS_LEAST) continue;
    if (begins >= asked.from && one.day <= asked.to) told.push({ from: begins, to: one.day });
    begins = null;
    visits = 0;
  }
  const [first, last] = [told[0], told.at(-1)];
  return first && last ? { from: first.from, to: last.to } : null;
}

// One reading of the rows for both. Of a page and version at most 200 refs a day: what is told as one
// number is added up first.
const SUMS = `with s as materialized (
    select version_id, page_key, kind,
           case when kind in ('arrival', 'outcome', 'depth') then ref else '' end as ref, sum(n) as n
      from tenant.site_days
     where tenant_id = $1::uuid and site_id = $2::uuid and day between $3::date and $4::date
     group by 1, 2, 3, 4)
  select
    (select jsonb_agg(t order by t.n desc, t.ref) from (
       select kind, ref, sum(n) as n from s where kind in ('arrival', 'outcome', 'form', 'sent')
        group by kind, ref having sum(n) > 0) t) as totals,
    (select jsonb_agg(p order by p.views desc, p.visits desc, p.page_key, p.version_id) from (
       select page_key, version_id, coalesce(sum(n) filter (where kind = 'visit'), 0) as visits,
              coalesce(sum(n) filter (where kind = 'view'), 0) as views,
              coalesce(sum(n) filter (where kind = 'depth' and ref = '25'), 0) as d25,
              coalesce(sum(n) filter (where kind = 'depth' and ref = '50'), 0) as d50,
              coalesce(sum(n) filter (where kind = 'depth' and ref = '75'), 0) as d75,
              coalesce(sum(n) filter (where kind = 'depth' and ref = '100'), 0) as d100,
              coalesce(sum(n) filter (where kind = 'seen'), 0) as seen,
              coalesce(sum(n) filter (where kind = 'click'), 0) as clicks,
              coalesce(sum(n) filter (where kind = 'form'), 0) as begun,
              coalesce(sum(n) filter (where kind = 'sent'), 0) as sent
         from s where kind not in ('arrival', 'outcome')
        group by page_key, version_id having sum(n) > 0
        order by views desc, visits desc, page_key, version_id limit $5::int) p) as pages`;

type TotalRow = { kind: string; ref: string; n: number };
type PageRow = {
  page_key: string;
  version_id: string;
  visits: number;
  views: number;
  d25: number;
  d50: number;
  d75: number;
  d100: number;
  seen: number;
  clicks: number;
  begun: number;
  sent: number;
};

/** The rest of the totals, and the pages. */
async function sumsOf(
  tx: TenantReadTx,
  siteId: string,
  of: Days,
): Promise<{
  totals: Pick<SiteFigures['totals'], 'arrivals' | 'outcomes' | 'forms'>;
  pages: PageFigures[];
  more: boolean;
}> {
  const [row] = await tx.query<{ totals: TotalRow[] | null; pages: PageRow[] | null }>(SUMS, [
    ...[tx.tenantId, siteId, of.from, of.to],
    PAGES_MOST + 1,
  ]);
  const totals = row?.totals ?? [];
  const found = row?.pages ?? [];
  const pages = found.slice(0, PAGES_MOST);
  const named = await namesOf(tx, siteId, pages);
  const kind = (name: string) => totals.filter((total) => total.kind === name);
  const begun = kind('form')[0]?.n ?? 0;
  const sent = kind('sent')[0]?.n ?? 0;
  return {
    totals: {
      arrivals: kind('arrival').map(({ ref, n }) => ({ channel: ref as Channel, n })),
      outcomes: kind('outcome').map(({ ref, n }) => ({
        via: ref as SiteFigures['totals']['outcomes'][number]['via'],
        n,
      })),
      forms: { begun, sent, givenUp: Math.max(0, begun - sent) },
    },
    pages: pages.map((page) => {
      const version = named.get(page.version_id);
      return {
        pageKey: page.page_key,
        title: version?.titles.get(page.page_key) ?? null,
        versionId: page.version_id,
        versionNumber: version?.number ?? null,
        visits: page.visits,
        views: page.views,
        read: { 25: page.d25, 50: page.d50, 75: page.d75, 100: page.d100 },
        partsSeen: page.seen,
        clicks: page.clicks,
        formsBegun: page.begun,
        formsSent: page.sent,
      };
    }),
    more: found.length > PAGES_MOST,
  };
}

const NAMES = `select v.id::text as id, v.number, p.page ->> 'key' as key, p.page -> 'title' as title
    from tenant.site_versions v
    left join lateral jsonb_path_query(v.doc, 'lax $.pages[*]') as p (page)
      on p.page ->> 'key' = any($4::text[])
   where v.tenant_id = $1::uuid and v.site_id = $2::uuid and v.id = any($3::uuid[])`;

/** The numbers of the versions these pages are of, and the titles of the pages. */
async function namesOf(
  tx: TenantReadTx,
  siteId: string,
  pages: readonly PageRow[],
): Promise<Map<string, { number: number; titles: Map<string, Record<string, string>> }>> {
  const rows = await tx.query<{
    id: string;
    number: number;
    key: string | null;
    title: Record<string, string> | null;
  }>(NAMES, [
    ...[tx.tenantId, siteId],
    [...new Set(pages.map((page) => page.version_id))],
    [...new Set(pages.map((page) => page.page_key))],
  ]);
  const named = new Map<string, { number: number; titles: Map<string, Record<string, string>> }>();
  for (const { id, number, key, title } of rows) {
    const version = named.get(id) ?? { number: Number(number), titles: new Map() };
    if (key !== null && title !== null) version.titles.set(key, title);
    named.set(id, version);
  }
  return named;
}

/** How a site of this tenant was used in the days `asked`; whether there is such a site asks the caller. */
export function siteFigures(
  db: TenantDb,
  { siteId, from, to }: Days & { siteId: string },
  now: Date,
): Promise<SiteFigures> {
  return db.read(async (tx) => {
    const settled = await settledBefore(tx, now);
    const days = await daysFor(tx, siteId, { from, to });
    const sum = (of: Days | null, take: (day: CountedDay) => number): number =>
      days.reduce(
        (all, day) => all + (of && day.day >= of.from && day.day <= of.to ? take(day) : 0),
        0,
      );
    const asked = { from, to };
    const counted = {
      visits: sum(asked, (day) => day.visits),
      views: sum(asked, (day) => day.views),
    };
    const told = wholeGroups(
      days.filter(({ day }) => day < settled),
      asked,
    );
    const answers = {
      yes: sum(told, (day) => day.answers.yes),
      no: sum(told, (day) => day.answers.no),
      notAsked: sum(told, (day) => day.answers.notAsked),
    };
    if (told === null) {
      return {
        totals: {
          ...counted,
          arrivals: [],
          outcomes: [],
          forms: { begun: 0, sent: 0, givenUp: 0 },
        },
        answers,
        tooFew: true,
        told,
        pages: [],
        more: false,
      };
    }
    const { totals, pages, more } = await sumsOf(tx, siteId, told);
    return {
      totals: { ...counted, ...totals },
      answers,
      tooFew: false,
      told,
      pages,
      more,
    };
  });
}

/**
 * How many visits these websites of a tenant had since `days` days ago, today included: for staff, who
 * see sums alone. One question for all of them. A site nobody was counted at is not in the answer: then
 * nobody came, or nothing counts there, and the sums do not say which.
 */
export async function visitsOfSites(
  tx: TenantReadTx,
  siteIds: readonly string[],
  days: number,
): Promise<Map<string, number>> {
  const rows = await tx.query<{ id: string; n: string }>(
    `select d.site_id::text as id, sum(d.n)::text as n
       from unnest($2::uuid[]) as s (id)
       join tenant.site_days d on d.tenant_id = $1::uuid and d.site_id = s.id and d.kind = 'visit'
        and d.day > (now() at time zone 'UTC')::date - $3::int
      group by d.site_id having sum(d.n) > 0`,
    [tx.tenantId, siteIds, days],
  );
  return new Map(rows.map(({ id, n }) => [id, Number(n)]));
}
