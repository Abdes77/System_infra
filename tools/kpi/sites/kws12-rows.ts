// The page views of KWS12 (./kws12.mjs), made in the database by SQL: companies with a website of two
// versions, their visitors, and every page view with the wave it arrives in. Everything follows from
// numbers and their hashes, so a run can be made again. The saved input `kws12.input` is never
// changed: it is what ./kws12-truth.ts counts.
//
// Like life: visitors come back after hours (each has one to three visits, hours apart), a visit is
// some seconds to minutes between its messages and now and then a silence of 20 to 26 minutes, which
// is one visit, or of 31 to 34, which is two; some messages come two waves late, in the middle of a
// visit or before its beginning; one visitor in 140 is gone; some page views are a day old, name a
// version or page nobody has, or a part the page does not have.
//
// **The order of folding must not matter**, or no second way of counting could be right. So late
// messages are only where they join no two visits, and what they tell stands in no other message of
// the visit; the source of a visit is told by its first message, and a later one is always a campaign
// of its own. Where the order decides (a flood above the limits), all of a visitor comes in order.
import { createHash } from 'node:crypto';
import { EXAMPLE_SITES } from '../../../packages/site/src/examples/index.ts';
import { canonicalSite, type SiteDoc, type SitePage } from '../../../packages/site/src/index.ts';
import { lastWave, type Plan, RANGE_MINUTES } from './kws12-plan.ts';

export const PLAN_KEY = 'kpi-visits';
const FEATURES = ['core', 'sites.core', 'sites.tracking'];
/** Where the flood at the route knocks. */
export const ROUTE_HOST = 'kws12.sites.example.test';

/** The parts of each page, in the first version (`a`) and the one put online half-way (`b`). */
export const PAGES: Readonly<Record<'a' | 'b', Readonly<Record<string, readonly string[]>>>> = {
  a: {
    home: ['hero', 'offer', 'contact', 'late'],
    about: ['hero', 'team'],
    prices: ['hero', 'table', 'contact'],
  },
  b: {
    home: ['hero', 'offer', 'contact', 'late'],
    about: ['hero', 'team'],
    prices: ['hero', 'contact'],
  },
};

function documentOf(version: 'a' | 'b'): { doc: string; sha256: string } {
  const example = structuredClone(
    EXAMPLE_SITES.find(({ key }) => key === 'consultancy')?.doc,
  ) as SiteDoc;
  const [page] = example.pages;
  const [section] = page?.sections ?? [];
  if (!page || !section) throw new Error('no such example');
  const pages = Object.entries(PAGES[version]).map(
    ([key, ids]): SitePage => ({
      ...page,
      key,
      path: key === 'home' ? '/' : `/${key}`,
      sections: ids.map((id) => ({ ...section, id })),
    }),
  );
  const doc = canonicalSite({ ...example, pages });
  return { doc, sha256: createHash('sha256').update(doc, 'utf8').digest('hex') };
}

const text = (value: string): string => `'${value.replaceAll("'", "''")}'`;
const list = (values: readonly string[], type = 'text'): string =>
  `array[${values.map(text).join(', ')}]::${type}[]`;
/** An event list as one line of SQL's array of JSON. */
const says = (sets: readonly (readonly string[])[]): string =>
  list(
    sets.map((set) => JSON.stringify(set)),
    'jsonb',
  );

/** What a page says when it opens, and what it says later. `seen:table` is missing in version `b`. */
const OPENING = [
  ['view', 'seen:hero'],
  ['view', 'seen:hero', 'depth:25'],
  ['view'],
  ['view', 'seen:hero', 'seen:contact', 'depth:25', 'depth:50'],
  ['view', 'seen:table'],
];
const LATER = [
  ['depth:25', 'depth:50'],
  ['seen:offer', 'seen:team', 'seen:table'],
  ['seen:contact', 'depth:75', 'depth:100'],
  ['click:hero.1.page'],
  ['click:-.2.mail'],
  ['click:contact.3.phone', 'seen:contact'],
  ['form:contact'],
  ['form:contact', 'sent:contact'],
  ['click:offer.4.web', 'click:offer.4.web'],
  ['seen:team'],
  ['seen:invented'],
  ['seen:hero', 'nonsense', 'click:hero.77.page'],
];

/**
 * Where visits come from. `%` is replaced by something of the visit's own. `mark` tells two arrivals
 * of one visit apart; without one it is an arrival only as the first. What the fold reads out of each
 * (`channel`, `platform`, `utm`) is written here by hand and not asked of the product.
 */
export const SOURCES = [
  {
    from: '/?gclid=Ad%',
    ref: 'www.google.com',
    mark: 'click%',
    channel: 'ads',
    platform: 'google',
    utm: {},
  },
  {
    from: '/prices?gclid=Bd%&utm_source=google&utm_medium=cpc',
    ref: null,
    mark: 'click%',
    channel: 'ads',
    platform: 'google',
    utm: { source: 'google', medium: 'cpc' },
  },
  {
    from: '/?utm_source=paper',
    ref: 'news.example.test',
    mark: 'paper',
    channel: 'campaign',
    platform: null,
    utm: { source: 'paper' },
  },
  {
    from: '/',
    ref: 'www.google.se',
    mark: '',
    channel: 'search',
    platform: null,
    utm: {},
  },
  {
    from: '/about',
    ref: 'friends.example.test',
    mark: '',
    channel: 'link',
    platform: null,
    utm: {},
  },
  { from: '/', ref: null, mark: '', channel: 'direct', platform: null, utm: {} },
  // Only in the middle of a visit: a second advertisement or letter that brought the visitor back.
  {
    from: '/prices?utm_source=letter',
    ref: null,
    mark: 'letter',
    channel: 'campaign',
    platform: null,
    utm: { source: 'letter' },
  },
] as const;
/** How many of them a visit can begin with. */
const FIRST_SOURCES = 6;

/** A number from 0 on that follows from `n` and `salt`. */
const HASH = `create function kws12.h(n bigint, salt bigint) returns bigint language sql immutable
  parallel safe as $$ select hashint8extended(n, salt) & 9223372036854775807 $$`;
/** An id in the order of time, as the product makes them, that follows from `n`. */
const ID = `create function kws12.id(at timestamptz, n bigint) returns uuid language sql immutable
  parallel safe as $$ select (lpad(to_hex(floor(extract(epoch from at) * 1000)::bigint), 12, '0')
    || '7' || substr(md5(n::text), 1, 3) || '8' || substr(md5(n::text), 4, 15))::uuid $$`;

/** The schema of the measurement and the companies. */
export function seedSql(plan: Plan): string[] {
  const shares = plan.shares.map(({ from, to, each }) => `(${from}, ${to}, ${each})`).join(', ');
  const versions = (['a', 'b'] as const).map((kind) => ({ kind, ...documentOf(kind) }));
  const parts = versions.flatMap(({ kind }) =>
    Object.entries(PAGES[kind]).flatMap(([page, ids]) =>
      ids.map((id) => `('${kind}', '${page}', '${id}')`),
    ),
  );
  return [
    `set session_replication_role = replica`,
    `create schema kws12`,
    HASH,
    ID,
    // The time everything is counted from, to the millisecond, as the product reads times.
    `create table kws12.clock as select date_trunc('milliseconds', now()) as t1,
       date_trunc('milliseconds', now()) - interval '${RANGE_MINUTES} minutes' as t0`,
    `create table kws12.company as
       select n, kws12.id(now() - n * interval '1 minute', n) as tenant_id,
              kws12.id(now(), 1000000 + n) as site_id, kws12.id(now(), 2000000 + n) as a,
              kws12.id(now(), 3000000 + n) as b, kws12.id(now(), 4000000 + n) as yes,
              s.each, n in (${plan.flooded.join(', ')}) as flooded
         from (values ${shares}) s (n1, n2, each), generate_series(s.n1, s.n2) n`,
    `alter table kws12.company add primary key (n)`,
    `create unique index on kws12.company (tenant_id)`,
    `create table kws12.part (kind text, page text, section text)`,
    `insert into kws12.part values ${parts.join(', ')}`,
    `insert into platform.plans (key, name) values ('${PLAN_KEY}', 'Visits')`,
    `insert into platform.features (key) select unnest(${list(FEATURES)}) on conflict do nothing`,
    `insert into platform.plan_features (plan_key, feature_key)
       select '${PLAN_KEY}', unnest(${list(FEATURES)})`,
    `insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
       select c.tenant_id, 'Company ' || c.n, 'kws12-' || c.n, d.region, d.id, '${PLAN_KEY}'
         from kws12.company c, platform.databases d where d.id = 'main'`,
    `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
       select 'kws12-' || n || '.localhost', tenant_id, 'subdomain', 'active', now() from kws12.company`,
    `insert into platform.tenant_billing (tenant_id) select tenant_id from kws12.company
       on conflict do nothing`,
    `insert into tenant.sites (tenant_id, id, name, status, live_approval_id)
       select tenant_id, site_id, 'Company ' || n, 'live', yes from kws12.company`,
    ...versions.map(
      ({ kind, doc, sha256 }, i) =>
        `insert into tenant.site_versions (tenant_id, id, site_id, number, origin, doc, sha256)
           select tenant_id, ${kind}, site_id, ${i + 1}, 'person', ${text(doc)}::jsonb, '${sha256}'
             from kws12.company`,
    ),
    `insert into tenant.site_approvals
         (tenant_id, id, site_id, version_id, sha256, decision, purpose, user_id)
       select tenant_id, yes, site_id, b, '${versions[1]?.sha256}', 'yes', 'go_live',
              kws12.id(now(), 5000000 + n) from kws12.company`,
    `insert into platform.site_domains (hostname, tenant_id, site_id, kind, status, verified_at)
       select '${ROUTE_HOST}', tenant_id, site_id, 'subdomain', 'active', now()
         from kws12.company where n = ${plan.flooded[0]}`,
    // The saved input, by the wave it arrives in. -1: written by the product while it was running.
    `create unlogged table kws12.input (company int, id uuid, tenant_id uuid, site_id uuid,
       visitor_id uuid, version_id uuid, page_key text, at timestamptz, events jsonb, source jsonb,
       wave int) partition by list (wave)`,
    ...Array.from(
      { length: lastWave(plan) + 2 },
      (_, i) =>
        `create unlogged table kws12.input_${i} partition of kws12.input for values in (${i - 1})`,
    ),
    // What the product itself writes is copied in the same transaction; what this file releases is not
    // (it does so with the triggers off).
    `create function kws12.keep() returns trigger language plpgsql security definer as $$
       begin
         insert into kws12.input select c.n, new.id, new.tenant_id, new.site_id, new.visitor_id,
             new.version_id, new.page_key, new.at, new.events, new.source, -1
           from kws12.company c where c.tenant_id = new.tenant_id;
         return null;
       end $$`,
    // Each tick of a schedule: when it was due and when a worker claimed it.
    `create table kws12.tick (name text, due timestamptz, claimed timestamptz)`,
    `create function kws12.tick() returns trigger language plpgsql security definer as $$
       begin
         insert into kws12.tick values (new.name, new.last_run_at, now());
         return null;
       end $$`,
    `create trigger kws12_tick after update of last_run_at on jobs.schedules
       for each row execute function kws12.tick()`,
    `create trigger kws12_keep after insert on tenant.site_beacons for each row execute function kws12.keep()`,
  ];
}

/** About how many messages a visit has. */
const MESSAGES = 5;
/** The visits of one company are numbered from `n * VISITS_OF`. */
const VISITS_OF = 10_000_000;
const HOUR = 3_600_000;

/** The wave of a time, `at` milliseconds into the range. */
function waveOf(plan: Plan, at: string): string {
  const range = RANGE_MINUTES * 60_000;
  const steady = range - plan.steady * 60_000;
  const night = Math.round(range * plan.night);
  const step = Math.ceil((steady - night) / plan.storm);
  return `(case when ${at} < ${night} then 0 when ${at} < ${steady}
    then 1 + (${at} - ${night}) / ${step} else ${plan.storm + 1} + (${at} - ${steady}) / 60000 end)::int`;
}

/** The visitors and page views of the companies `from` to `to`; to be run for several ranges at once. */
export function rowsSql(plan: Plan, from: number, to: number): string[] {
  const range = RANGE_MINUTES * 60_000;
  const last = lastWave(plan);
  const first = SOURCES.slice(0, FIRST_SOURCES);
  const sourceJson = (source: (typeof SOURCES)[number]) =>
    JSON.stringify({ from: source.from, ref: source.ref });
  const visitorOf = (company: string, visitor: string) =>
    `md5('visitor ' || ${company} || ' ' || ${visitor})::uuid`;
  const h = (salt: number, of: number | string) => `kws12.h(v.key, ${salt}) % ${of}`;
  return [
    `set session_replication_role = replica`,
    `set work_mem = '128MB'`,
    // Of six visits three are of one visitor, two of another and one of a third.
    `create temp table visit as
       select c.n, c.tenant_id, c.site_id, c.a, c.b, c.n::bigint * ${VISITS_OF} + i as key,
              i / 6 * 3 + (array[0, 0, 0, 1, 1, 2])[1 + i % 6] as visitor,
              (array[0, 1, 2, 0, 1, 0])[1 + i % 6] as slot
         from kws12.company c, generate_series(0, ceil(c.each::numeric / ${MESSAGES})::int - 1) i
        where c.n between ${from} and ${to}`,
    // Each visitor's day begins at another time, and its visits are four hours apart. Together with the
    // longest visit (80 minutes) at least 40 minutes lie between two.
    `create temp table plan as
       select v.*, ${visitorOf('v.n', 'v.visitor')} as visitor_id,
              (v.slot * ${4 * HOUR} + ${h(1, 1.9 * HOUR)}
                + kws12.h(v.n::bigint * ${VISITS_OF} + v.visitor, 2) % ${range}) % ${range} as start,
              1 + least(25, floor(-4.5 * ln((1 + ${h(3, 1_000_000)}) / 1000000.0)))::int as messages,
              (8000 + ${h(4, 102_000)})::bigint as gap,
              case when ${h(5, 100)} < 5 then 1200000 + ${h(6, 360_000)}
                   when ${h(5, 100)} < 8 then 1860000 + ${h(6, 180_000)} else 0 end as silence,
              1 + ${h(7, 8)} as silent_after,
              ${h(8, 1000)} = 0 as old,
              ${h(9, 50)} = 0 as late,
              ${h(10, first.length)} as source
         from visit v`,
    // One visitor in 140 is gone; what is left of it is its page views.
    `insert into tenant.site_visitors
         (tenant_id, id, site_id, token_hash, basis, scripted, marketing, landed_at, created_at)
       select tenant_id, visitor_id, site_id, encode(sha256(visitor_id::text::bytea), 'hex'), 'yes', true,
              kws12.h(v.n::bigint * ${VISITS_OF} + v.visitor, 11) % 3 > 0, made, made
         from (select distinct on (tenant_id, visitor_id) *,
                      (select t0 from kws12.clock)
                        - kws12.h(n::bigint * ${VISITS_OF} + visitor, 12) % 300 * interval '1 day' as made
                 from plan order by tenant_id, visitor_id) v
        where kws12.h(v.n::bigint * ${VISITS_OF} + v.visitor, 13) % 140 > 0`,
    `insert into kws12.input
       select n, kws12.id(at, key * 100 + i), tenant_id, site_id, visitor_id, version_id, page_key, at,
              events, source, wave
         from (
           select v.n, v.key, i, v.tenant_id, v.site_id, v.visitor_id,
                  case when kws12.h(v.key * 100 + i, 20) % 1000 = 0 then md5('version ' || v.key)::uuid
                       when ms < ${range / 2} then v.a else v.b end as version_id,
                  case when kws12.h(v.key * 100 + i, 21) % 500 = 0 then 'nowhere'
                       else (array['home', 'about', 'home', 'prices'])[1 + (i / 2 + v.key) % 4] end as page_key,
                  clock.t0 + ms * interval '1 millisecond'
                    - case when v.old then interval '24 hours' else interval '0' end as at,
                  case when i % 2 = 0 then (${says(OPENING)})[1 + kws12.h(v.key * 100 + i, 22) % ${OPENING.length}]
                       else (${says(LATER)})[1 + kws12.h(v.key * 100 + i, 23) % ${LATER.length}] end as events,
                  case
                    -- A page loaded anew tells its source again.
                    when i = 0 or (i = 2 and v.key % 20 = 0)
                      then replace((${list(first.map(sourceJson))})[1 + v.source], '%', v.key::text)::jsonb
                    when i > 2 and kws12.h(v.key * 100 + i, 24) % 50 = 0
                      then ${text(sourceJson(SOURCES[6]))}::jsonb
                  end as source,
                  ${waveOf(plan, 'ms')} as wave
             from kws12.clock, plan v, lateral generate_series(0, v.messages - 1) i,
                  lateral (select ((v.start + i * v.gap + kws12.h(v.key * 100 + i, 25) % (v.gap * 4 / 5)
                     + case when i >= v.silent_after then v.silence else 0 end) % ${range})::bigint as ms) t
         ) m`,
    // Late ones: half in the middle of the visit, half before its beginning.
    `insert into kws12.input
       select v.n, kws12.id(at, v.key * 100 + 99), v.tenant_id, v.site_id, v.visitor_id,
              case when ms < ${range / 2} then v.a else v.b end, 'home', at, '["view", "seen:late"]',
              null, least(${last}, ${waveOf(plan, 'ms')} + 2)
         from kws12.clock, plan v,
              lateral (select case when v.key % 2 = 0 then v.start + v.messages * v.gap / 2
                                   else v.start - 60000 - ${h(26, 480_000)} end as ms) t,
              lateral (select clock.t0 + ms * interval '1 millisecond' as at) x
        where v.late and not v.old and v.silence = 0 and v.messages > 2 and v.start > 600000
          and v.start + v.messages * 2 * v.gap < ${range}`,
  ];
}

/**
 * The hostile page views: at each flooded site visitors who send all they can, some twice the 60 a
 * minute that count: every link there can be, parts, pages and versions nobody has, versions of
 * another company's site, and page views of visitors who are gone. All of it is there in order.
 */
export function floodSql(plan: Plan): string[] {
  const { visitors, minutes } = plan.flood;
  const range = RANGE_MINUTES * 60_000;
  const ids = [...new Set(Object.values(PAGES.a).flat())];
  return [
    `set session_replication_role = replica`,
    `create temp table hostile as
       select c.*, g, md5('hostile ' || c.n || ' ' || g)::uuid as visitor_id,
              case when g % 4 = 0 then 120 else 60 end as rate
         from kws12.company c, generate_series(1, ${visitors}) g where c.flooded`,
    `insert into tenant.site_visitors
         (tenant_id, id, site_id, token_hash, basis, scripted, marketing, created_at)
       select tenant_id, visitor_id, site_id, encode(sha256(visitor_id::text::bytea), 'hex'), 'yes', true,
              true, now() - interval '2 days' from hostile where g % 10 > 0`,
    `insert into kws12.input
       select n, kws12.id(at, 5000000000000000 + n * 100000000::bigint + g * 1000000 + i), tenant_id, site_id,
              visitor_id,
              case when i % 7 = 3 then md5('invented ' || g || ' ' || i)::uuid
                   when i % 11 = 5 then (select o.b from kws12.company o where o.n = hostile.n % ${plan.companies} + 1)
                   else a end,
              case when i % 13 = 4 then 'made-' || g || '-' || i
                   else (array['home', 'about', 'prices'])[1 + i / rate % 3] end,
              at,
              jsonb_build_array('view',
                'click:' || (${list(['-', ...ids])})[1 + (i + g) % ${ids.length + 1}] || '.'
                  || 1 + (i * 7 + g) % 50 || '.' || (array['page', 'mail', 'phone', 'web'])[1 + (i + g) % 4],
                'seen:made' || i, 'form:made' || g, 'depth:' || (array[25, 50, 75, 100])[1 + i % 4]),
              case when i % 5 = 0 then jsonb_build_object('from', '/?gclid=Flood' || i, 'ref', null) end,
              ${waveOf(plan, 'ms')}
         from kws12.clock, hostile, generate_series(0, ${minutes} * rate - 1) i,
              lateral (select (${Math.round(range * plan.night)} - ${Math.floor(minutes / 2)} * 60000
                + n % 7 * 1000 + i * (60000 / rate))::bigint as ms) t,
              lateral (select t0 + ms * interval '1 millisecond' as at) x`,
  ];
}

/** Lets a wave arrive: in the order of its time, as page views come. */
export const releaseSql = (wave: number): string[] => [
  `set session_replication_role = replica`,
  `set work_mem = '256MB'`,
  `insert into tenant.site_beacons
     (tenant_id, id, site_id, visitor_id, version_id, page_key, at, events, source)
   select tenant_id, id, site_id, visitor_id, version_id, page_key, at, events, source
     from kws12.input where wave = ${wave} order by at`,
];
