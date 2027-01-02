// The second way of counting of KWS12 (./kws12.mjs): what the visits, the sums of the day and the audit
// rows must say, worked out by SQL over the saved input alone, and compared with what the product
// wrote. It shares nothing with the fold but the limits, which are written here once more by hand from
// autobuild/SPEC.md Q45.306. Plain sets, no memory and no order of arrival: a visit is a run of messages
// with at most 30 minutes between two.
//
// Every page view is accounted for in three ways: the audit rows say how many were taken and dropped,
// by reason; `counted.minutes` of a visit says how many messages it is made of; and each event that
// counts stands in the sums. One that is lost or counted twice shows in at least one of them.
import { AUDIT_ALL } from '../lib.mjs';
import { PAGES, SOURCES } from './kws12-rows.ts';

const LIMITS = { perMinute: 60, views: 200, clicks: 20, once: 200, minutes: 60 } as const;
/** The links a page, version and day keeps, in SQL over its parts: room is left for all else it can have. */
const LINKS_KEPT = '200 - 13 - 3 * count(*)';
/** The rows of a page, version and day: 200 refs, `other`, and the two kinds without a ref. */
export const CEILING = 203;

/** What a comparison found: how much was compared, how much is wrong, and the first few. */
export interface Judged {
  input: number;
  visits: number;
  sums: number;
  views: number;
  dropped: Record<string, number>;
  /** Wrong visits, wrong sums, companies whose audit rows say something else. */
  wrong: { visits: number; sums: number; audit: number };
  examples: string[];
  /** The most rows of a page, version and day. */
  most: number;
  /** Pages, versions and days with more links than there is room for. */
  full: number;
}

const text = (value: string | null): string =>
  value === null ? 'null' : `'${value.replaceAll("'", "''")}'`;

const SOURCE_ROWS = SOURCES.map(
  ({ from, ref, mark, channel, platform, utm }) =>
    `(${text(`^${from.replace(/[?.]/g, '\\$&').replace('%', '(.+)')}$`)}, ${text(ref)}, ${text(mark)},
      ${text(channel)}, ${text(platform)}, ${text(JSON.stringify(utm))}::jsonb)`,
)
  // The flood has click ids of its own.
  .concat(`('^/\\?gclid=Flood(.+)$', null, 'flood%', 'ads', 'google', '{}'::jsonb)`)
  .join(', ');

const SECTION = '[A-Za-z0-9][A-Za-z0-9_-]{0,63}';

/** The statements that build the truth for the companies `from` to `to` in temporary tables. */
function truthSql(from: number, to: number): string[] {
  const mine = `select tenant_id from kws12.company where n between ${from} and ${to}`;
  return [
    `set work_mem = '192MB'`,
    `set enable_nestloop = off`,
    `create temp table source_of (pattern text, ref text, mark text, channel text, platform text, utm jsonb)`,
    `insert into source_of values ${SOURCE_ROWS}`,
    // Each message with the first reason it is dropped for.
    `create temp table message as
       select i.company, i.id, i.tenant_id, i.site_id, i.visitor_id, i.version_id, i.page_key, i.at,
              i.events, i.source, p.kind as version, v.marketing,
              case when v.id is null then 'gone'
                   when i.at < (select t1 from kws12.clock) - interval '20 hours' then 'old'
                   when p.kind is null then 'version'
                   when not exists (select from kws12.part q where q.kind = p.kind and q.page = i.page_key)
                     then 'page' end as reason
         from kws12.input i
         left join tenant.site_visitors v
           on v.tenant_id = i.tenant_id and v.id = i.visitor_id and v.site_id = i.site_id
         left join (select site_id, a as id, 'a' as kind from kws12.company
                    union all select site_id, b, 'b' from kws12.company) p
           on p.site_id = i.site_id and p.id = i.version_id
        where i.company between ${from} and ${to}`,
    // The events a page can have. `strange`: the others.
    `create temp table told as
       select m.id, e.ord, split_part(e.text, ':', 1) as kind,
              case when e.text like '%:%' then substr(e.text, strpos(e.text, ':') + 1) else '' end as ref,
              case when e.text = 'view' or e.text ~ '^depth:(25|50|75|100)$' then true
                   when e.text ~ '^(seen|form|sent):${SECTION}$' then exists (
                     select from kws12.part q where q.kind = m.version and q.page = m.page_key
                        and q.section = split_part(e.text, ':', 2))
                   when e.text ~ '^click:(-|${SECTION})[.]([1-9]|[1-4][0-9]|50)[.](page|mail|phone|web)$'
                     then e.text like 'click:-.%' or exists (
                       select from kws12.part q where q.kind = m.version and q.page = m.page_key
                          and q.section = split_part(split_part(e.text, ':', 2), '.', 1))
                   else false end as good
         from message m, jsonb_array_elements_text(m.events) with ordinality e (text, ord)
        where m.reason is null`,
    `update message m set reason = 'section'
      where m.reason is null and not exists (select from told t where t.id = m.id and t.good)`,
    `analyze message`,
    `analyze told`,
    // Runs of messages without a silence of more than 30 minutes; of each minute the first 60 count.
    `create temp table kept as
       select *, row_number() over (partition by visitor_id, visit, minute order by at, id) as in_minute
         from (select *, sum(fresh) over (partition by visitor_id order by at, id) as visit,
                      floor(extract(epoch from at) / 60) as minute
                 from (select m.*, case when at - lag(at) over (partition by visitor_id order by at, id)
                                             <= interval '30 minutes' then 0 else 1 end as fresh
                         from message m where reason is null) a) b`,
    `update message m set reason = 'rate' from kept k where k.id = m.id and k.in_minute > ${LIMITS.perMinute}`,
    `delete from kept where in_minute > ${LIMITS.perMinute}`,
    `analyze kept`,
    `create temp table arrival as
       select * from (
         select *, row_number() over (partition by visitor_id, visit order by at, id) as place,
                row_number() over (partition by visitor_id, visit, mark order by at, id) as of_mark
           from (select k.id, k.tenant_id, k.site_id, k.visitor_id, k.visit, k.at, k.version_id, k.page_key,
                        k.marketing, k.source ->> 'from' as address, k.source ->> 'ref' as host,
                        replace(s.mark, '%', coalesce((regexp_match(k.source ->> 'from', s.pattern))[1], ''))
                          as mark, s.channel, s.platform, s.utm
                   from kept k join source_of s on k.source ->> 'from' ~ s.pattern
                    and k.source ->> 'ref' is not distinct from s.ref
                  where k.source is not null) a) b
        where place = 1 or (mark <> '' and of_mark = 1)`,
    // What counts once a visit stands at its first message; of views and clicks the first ones count.
    `create temp table event as
       select k.tenant_id, k.site_id, k.visitor_id, k.visit, k.at, k.version_id, k.page_key, t.kind, t.ref,
              k.id, t.ord,
              case when t.kind in ('view', 'click')
                then row_number() over (partition by k.visitor_id, k.visit, t.kind order by k.at, k.id, t.ord)
                else row_number() over (partition by k.visitor_id, k.visit, t.kind, k.version_id, k.page_key,
                       t.ref order by k.at, k.id, t.ord) end as place
         from kept k join told t on t.id = k.id and t.good`,
    `delete from event where place > case kind when 'view' then ${LIMITS.views}
       when 'click' then ${LIMITS.clicks} else 1 end`,
    // Of everything that counts once, arrivals too, a visit takes the first 200 in order; the
    // arrival of a message comes before its events.
    `create temp table beyond as
       select id, ord from (
         select id, ord, row_number() over (partition by visitor_id, visit order by at, id, ord) as n
           from (select visitor_id, visit, at, id, 0 as ord from arrival
                 union all select visitor_id, visit, at, id, ord from event where kind not in ('view', 'click')) a) b
        where n > ${LIMITS.once}`,
    `delete from arrival a using beyond b where b.id = a.id and b.ord = 0`,
    `delete from event e using beyond b where b.id = e.id and b.ord = e.ord`,
    `create temp table visit as
       select k.tenant_id, k.site_id, k.visitor_id, k.visit, min(k.at) as started_at, max(k.at) as ended_at,
              count(distinct (k.version_id, k.page_key))::int as pages,
              (array_agg(k.page_key order by k.at, k.id))[1] as first_page,
              (array_agg(k.version_id order by k.at, k.id))[1] as version_id
         from kept k group by 1, 2, 3, 4`,
    `create temp table want_visit as
       select v.tenant_id, v.site_id, v.visitor_id, v.started_at, v.ended_at, v.pages, v.first_page,
              v.version_id, a.channel, a.platform, coalesce(a.utm, '{}') as utm, a.host as referrer_host,
              case when a.marketing then a.address end as landing,
              split_part(a.address, '?', 1) as landing_page,
              coalesce(e.views, 0) as views, coalesce(e.clicks, 0) as clicks, m.messages
         from visit v
         left join (select distinct on (visitor_id, visit) * from arrival order by visitor_id, visit, at desc, id desc) a
           using (visitor_id, visit)
         left join (select visitor_id, visit, count(*) filter (where kind = 'view')::int as views,
                           count(*) filter (where kind = 'click')::int as clicks
                      from event group by 1, 2) e using (visitor_id, visit)
         join (select visitor_id, visit, sum(n)::int as messages
                 from (select visitor_id, visit, minute, count(*) as n,
                              row_number() over (partition by visitor_id, visit order by minute desc) as newest
                         from kept group by 1, 2, 3) a
                where newest <= ${LIMITS.minutes} group by 1, 2) m using (visitor_id, visit)`,
    // At a flooded site the links beyond the ceiling become `other`, and which ones depends on the order of
    // folding: here only how many clicks there are; `clicked` below looks at the links.
    `create temp table want_sum as
       select x.tenant_id, x.site_id, (x.at at time zone 'UTC')::date as day, x.version_id, x.page_key, x.kind,
              case when x.kind = 'click' and c.flooded then '*' else x.ref end as ref, count(*) as n
         from (select tenant_id, site_id, started_at as at, version_id, first_page as page_key, 'visit' as kind,
                      '' as ref from visit
               union all select tenant_id, site_id, at, version_id, page_key, 'arrival', channel from arrival
               union all select tenant_id, site_id, at, version_id, page_key, kind, ref from event) x
         join kws12.company c using (tenant_id) group by 1, 2, 3, 4, 5, 6, 7`,
    `create temp table got_sum as
       select d.tenant_id, d.site_id, d.day, d.version_id, d.page_key, d.kind,
              case when d.kind = 'click' and c.flooded then '*' else d.ref end as ref, sum(d.n) as n
         from tenant.site_days d join kws12.company c using (tenant_id)
        where d.tenant_id in (${mine}) and d.n <> 0 group by 1, 2, 3, 4, 5, 6, 7`,
    // Each link of a flooded site, what was clicked beside what is in the sums, and how many of a page are kept.
    `create temp table clicked as
       select coalesce(w.tenant_id, g.tenant_id) as tenant_id, coalesce(w.day, g.day) as day,
              coalesce(w.version_id, g.version_id) as version_id, coalesce(w.page_key, g.page_key) as page_key,
              coalesce(w.ref, g.ref) as ref, w.n as want, g.n as got
         from (select tenant_id, (at at time zone 'UTC')::date as day, version_id, page_key, ref, count(*) as n
                 from event join kws12.company using (tenant_id) where flooded and kind = 'click'
                group by 1, 2, 3, 4, 5) w
         full join (select d.* from tenant.site_days d join kws12.company using (tenant_id)
                     where flooded and kind = 'click' and d.tenant_id in (${mine})) g
           using (tenant_id, day, version_id, page_key, ref)`,
    `create temp table filled as
       select c.tenant_id, c.day, c.version_id, c.page_key, count(c.want) as links,
              count(c.got) filter (where c.ref <> 'other') as kept, count(*) filter (where c.ref = 'other') as other,
              (select ${LINKS_KEPT} from kws12.part q where q.page = c.page_key
                  and q.kind = (select case when k.a = c.version_id then 'a' else 'b' end
                                  from kws12.company k where k.tenant_id = c.tenant_id)) as room
         from clicked c group by 1, 2, 3, 4`,
    `create temp table got_visit as
       select s.*, (select sum((m ->> 1)::int)::int from jsonb_array_elements(s.counted -> 'minutes') m)
                as messages
         from tenant.site_visits s where s.tenant_id in (${mine})`,
    `create temp table want_audit as
       select tenant_id, count(*) as beacons,
              count(*) filter (where reason = 'gone') as gone, count(*) filter (where reason = 'old') as old,
              count(*) filter (where reason = 'version') as version,
              count(*) filter (where reason = 'page') as page,
              count(*) filter (where reason = 'section') as section,
              count(*) filter (where reason = 'rate') as rate,
              (select count(*) from visit v where v.tenant_id = m.tenant_id) as visits,
              (select count(*) from event e where e.tenant_id = m.tenant_id and e.kind = 'view') as views,
              (select count(*) from told t join message o using (id)
                where o.tenant_id = m.tenant_id and not t.good) as strange
         from message m group by tenant_id`,
    `create temp table got_audit as
       select tenant_id, sum((detail ->> 'beacons')::bigint) as beacons,
              ${['gone', 'old', 'version', 'page', 'section', 'rate']
                .map((r) => `coalesce(sum((detail -> 'dropped' ->> '${r}')::bigint), 0) as ${r}`)
                .join(', ')},
              sum((detail ->> 'visits')::bigint) as visits, sum((detail ->> 'views')::bigint) as views,
              sum((detail ->> 'strange')::bigint) as strange
         from ${AUDIT_ALL} a where action = 'site.visits.fold' and tenant_id in (${mine}) group by tenant_id`,
    `create temp table wrong (what text, example text)`,
    `insert into wrong select 'visits', concat_ws(' ', 'visit of', coalesce(w.visitor_id, g.visitor_id),
           'wanted', to_jsonb(w) - 'tenant_id' - 'site_id', 'found', to_jsonb(g) - 'tenant_id' - 'site_id' - 'counted')
       from want_visit w full join got_visit g
         on g.tenant_id = w.tenant_id and g.visitor_id = w.visitor_id and g.started_at = w.started_at
      where (w.site_id, w.ended_at, w.pages, w.first_page, w.version_id, w.channel, w.platform, w.utm,
             w.referrer_host, w.landing, w.landing_page, w.views, w.clicks, w.messages)
        is distinct from
            (g.site_id, g.ended_at, g.pages, g.first_page, g.version_id, g.channel, g.platform, g.utm,
             g.referrer_host, g.landing, g.landing_page, (g.counted ->> 'views')::int,
             (g.counted ->> 'clicks')::int, g.messages)
         or w.visitor_id is null or g.visitor_id is null`,
    `insert into wrong select 'sums', concat_ws(' ', 'sum', coalesce(w.day, g.day),
           coalesce(w.page_key, g.page_key), coalesce(w.kind, g.kind), coalesce(w.ref, g.ref),
           'wanted', coalesce(w.n, 0), 'found', coalesce(g.n, 0), 'in', coalesce(w.tenant_id, g.tenant_id))
       from want_sum w full join got_sum g using (tenant_id, site_id, day, version_id, page_key, kind, ref)
      where w.n is distinct from g.n`,
    `insert into wrong select 'sums', concat_ws(' ', 'link', ref, 'of', page_key, day, 'clicked', coalesce(want, 0),
           'found', got, 'in', tenant_id)
       from clicked where ref <> 'other' and got > coalesce(want, 0)`,
    `insert into wrong select 'sums', concat_ws(' ', 'links of', page_key, day, links, 'with room for', room,
           'kept', kept, 'other', other, 'in', tenant_id)
       from filled where kept <> least(links, room) or (other > 0) <> (links > room)`,
    `insert into wrong select 'audit', concat_ws(' ', 'audit wanted', to_jsonb(w), 'found', to_jsonb(g))
       from want_audit w full join got_audit g using (tenant_id)
      where to_jsonb(w) is distinct from to_jsonb(g)`,
  ];
}

const ANSWER = `select json_build_object(
  'input', (select count(*) from message), 'visits', (select count(*) from want_visit),
  'sums', (select count(*) from want_sum), 'views', (select count(*) from event where kind = 'view'),
  'dropped', (select coalesce(json_object_agg(reason, n), '{}') from
     (select reason, count(*) as n from message where reason is not null group by 1) r),
  'wrong', (select json_build_object('visits', count(*) filter (where what = 'visits'),
     'sums', count(*) filter (where what = 'sums'), 'audit', count(*) filter (where what = 'audit')) from wrong),
  'examples', (select coalesce(json_agg(example), '[]') from (select example from wrong limit 5) e),
  'most', (select coalesce(max(n), 0) from (select count(*) as n from tenant.site_days
     where tenant_id in (select tenant_id from want_audit)
     group by tenant_id, site_id, day, version_id, page_key) d),
  'full', (select count(*) from filled where links > room))`;

/** The truth of the companies `from` to `to`, compared; for one session. */
export const judgeSql = (from: number, to: number): string[] => [...truthSql(from, to), ANSWER];

/** Several answers as one. */
export function together(parts: readonly Judged[]): Judged {
  const all: Judged = {
    input: 0,
    visits: 0,
    sums: 0,
    views: 0,
    dropped: {},
    wrong: { visits: 0, sums: 0, audit: 0 },
    examples: [],
    most: 0,
    full: 0,
  };
  for (const part of parts) {
    for (const key of ['input', 'visits', 'sums', 'views', 'full'] as const) all[key] += part[key];
    for (const key of ['visits', 'sums', 'audit'] as const) all.wrong[key] += part.wrong[key];
    for (const [reason, n] of Object.entries(part.dropped)) {
      all.dropped[reason] = (all.dropped[reason] ?? 0) + n;
    }
    all.examples.push(...part.examples);
    all.most = Math.max(all.most, part.most);
  }
  all.examples = all.examples.slice(0, 5);
  return all;
}

/** Throws with the numbers when a page view was lost or counted twice, or the sums have no ceiling. */
export function mustBeExact(judged: Judged): void {
  const { visits, sums, audit } = judged.wrong;
  if (visits + sums + audit > 0) {
    throw new Error(
      `not every page view was counted exactly once: ${visits} of ${judged.visits} visits, ${sums} of ` +
        `${judged.sums} sums and the audit rows of ${audit} companies are wrong; ${judged.examples.join('; ')}`,
    );
  }
  if (judged.most > CEILING) {
    throw new Error(`${judged.most} rows of one page, version and day; the ceiling is ${CEILING}`);
  }
}

/** The pages there are; for the senders of the route. */
export const PAGE_KEYS = Object.keys(PAGES.b);
