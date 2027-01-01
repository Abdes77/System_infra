// The list of KWS23 (./kws23.mjs): its 10,000 websites as SQL, and what is asked of it. Pure.
//
// 5,000 companies: an agency with 400 websites, the others with one or two. 13,000 addresses: a free
// one for every website, and an own one for 3,000, of which 300 are still pending. 78 % are live,
// 12 % new, 6 % paused, 4 % stopped; one in 50 of each waits for staff. The changes lie within the
// last year, 20 websites at each time, as one look at many of them leaves it.
import { LIST_CALLS } from './kws23-judge.mjs';

export const COMPANIES = 5_000;
export const WEBSITES = 10_000;
export const ADDRESSES = 13_000;
const AGENCY = 'Example Agency';
const OWN_ADDRESSES = ADDRESSES - WEBSITES;
/** Each own address takes a lock until its statement ends (6007), and the locks have little room. */
const OWN_BATCH = 500;

export const LIST_SQL = [
  `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
   select gen_random_uuid(), case when n = 0 then '${AGENCY}' else 'Example Company ' || n end,
          'company-' || n, 'active', d.region, d.id, 'standard'
     from generate_series(0, ${COMPANIES - 1}) n, platform.databases d where d.id = 'main'`,
  // The company of website n: each has one, then the agency 399 more, then one after the other.
  `create temp table made as
   select n, gen_random_uuid() as site_id, t.id as tenant_id,
          (array['live','new','paused','stopped'])[
            1 + (n % 50 > 38)::int + (n % 50 > 44)::int + (n % 50 > 47)::int] as status,
          (n / 50) % 50 = 7 as flagged,
          now() - ((n * 7919 % ${WEBSITES}) / 20) * interval '17 hours 3 minutes 7.000123 seconds'
            as changed_at
     from generate_series(0, ${WEBSITES - 1}) n
     join platform.tenants t on t.subdomain = 'company-' || case
       when n < ${COMPANIES} then n
       when n < ${COMPANIES + 399} then 0
       else (n - ${COMPANIES + 399}) % ${COMPANIES - 1} + 1 end`,
  `insert into platform.site_states
     (tenant_id, site_id, status, stopped_code, flagged, live_at, changed_at, read_at)
   select tenant_id, site_id, status, case when status = 'stopped' then 'fraud' end, flagged,
          case when status <> 'new' then changed_at end, changed_at, changed_at from made`,
  `insert into platform.site_domains
     (hostname, tenant_id, site_id, kind, status, requested_at, verified_at)
   select 'site-' || n || '.sites.kws23.example.test', tenant_id, site_id, 'subdomain', 'active',
          changed_at, changed_at from made`,
  ...Array.from(
    { length: OWN_ADDRESSES / OWN_BATCH },
    (_, batch) => `insert into platform.site_domains
     (hostname, tenant_id, site_id, kind, status, requested_at, verified_at)
   select 'www.own-' || n || '.example.test', tenant_id, site_id, 'custom',
          case when n % 100 = 7 or n % 100 = 31 or n % 100 = 64 then 'pending' else 'active' end,
          changed_at, case when n % 100 in (7, 31, 64) then null else changed_at end
     from made where n % 10 in (1, 4, 7)
      and (n / 10 * 3 + n % 10 / 3) / ${OWN_BATCH} = ${batch}`,
  ),
  'analyze platform.tenants',
  'analyze platform.site_states',
  'analyze platform.site_domains',
];

/** How many rows there are, as one line of JSON. */
export const COUNTS_SQL = `select jsonb_build_object(
  'websites', (select count(*) from platform.site_states),
  'companies', (select count(distinct tenant_id) from platform.site_states),
  'addresses', (select count(*) from platform.site_domains))`;

const AGENCY_ID = `(select id from platform.tenants where name = '${AGENCY}')`;
/** What pages are turned of: a name, the same as SQL, and what the procedure is told. */
const TURNED = [
  ['all', 'true', {}],
  ['live', `status = 'live'`, { status: 'live' }],
  ['new', `status = 'new'`, { status: 'new' }],
  ['paused', `status = 'paused'`, { status: 'paused' }],
  ['stopped', `status = 'stopped'`, { status: 'stopped' }],
  ['flagged', 'flagged', { flagged: true }],
  ['not flagged', 'not flagged', { flagged: false }],
  ['stopped and flagged', `status = 'stopped' and flagged`, { status: 'stopped', flagged: true }],
  ['live, not flagged', `status = 'live' and not flagged`, { status: 'live', flagged: false }],
  ['company, many', `tenant_id = ${AGENCY_ID}`, { company: true }],
  [
    'company, live',
    `tenant_id = ${AGENCY_ID} and status = 'live'`,
    { company: true, status: 'live' },
  ],
];
/** What finds one website or a few: another one each time. */
const FOUND = [
  // Not the agency: a website of its later pages is none of its first page.
  ['company', `s.tenant_id <> ${AGENCY_ID}`, ({ tenantId }) => ({ tenantId })],
  ['free address', `d.kind = 'subdomain'`, ({ address }) => ({ address })],
  ['own address', `d.kind = 'custom' and d.status = 'active'`, ({ address }) => ({ address })],
  ['pending address', `d.kind = 'custom' and d.status = 'pending'`, ({ address }) => ({ address })],
  [
    'address, live',
    `d.kind = 'subdomain' and s.status = 'live'`,
    ({ address }) => ({ address, status: 'live' }),
  ],
];
export const FILTERS = [...TURNED, ...FOUND].map(([name]) => name);
/** Every filter is asked as often as the others: in so many turns of so many pages. */
const TURNS = 5;
const PAGES = LIST_CALLS / FILTERS.length / TURNS;

const PLACE = `to_char(changed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
/** Reads what the plan needs, one line of JSON for each filter, in the order of `FILTERS`. */
export const PLAN_SQL = [
  // For the turns after the first: the places at a fifth, two fifths and so on of the rows.
  ...TURNED.map(
    ([, where]) => `select jsonb_build_object('company', ${AGENCY_ID}, 'places', jsonb_agg(
      jsonb_build_array(place, site_id, tenant_id) order by r)) from (
        select ${PLACE} as place, site_id, tenant_id, count(*) over () as n,
               row_number() over (order by changed_at desc, site_id, tenant_id) as r
          from platform.site_states where ${where}) q
      where r in (${Array.from({ length: TURNS - 1 }, (_, i) => `n * ${i + 1} / ${TURNS}`).join(', ')})`,
  ),
  ...FOUND.map(
    ([, where]) => `select jsonb_agg(one) from (
      select jsonb_build_object('tenantId', s.tenant_id, 'siteId', s.site_id, 'address', d.hostname) as one
        from platform.site_states s join platform.site_domains d using (tenant_id, site_id)
       where ${where} order by md5(d.hostname) limit ${TURNS * PAGES}) q`,
  ),
];

/**
 * The turns from the lines of `PLAN_SQL`, each `{ filter, calls }` of `{ input, place, siteId }`:
 * one after the other, every filter once and then all again from a later page. `place`: where the
 * turn begins, or null for the first page; the calls after the first of it go on where the page
 * before ended. `siteId`: the website that has to be found, or null.
 */
export function listTurns(lines) {
  const read = lines.map((line) => JSON.parse(line));
  const turns = [];
  for (let turn = 0; turn < TURNS; turn += 1) {
    for (const [f, filter] of FILTERS.entries()) {
      const found = FOUND[f - TURNED.length];
      if (found) {
        const mine = read[f].slice(turn * PAGES, (turn + 1) * PAGES);
        const calls = mine.map((one) => ({
          input: found[2](one),
          place: null,
          siteId: one.siteId,
        }));
        turns.push({ filter, goesOn: false, calls });
        continue;
      }
      const { company, ...rest } = TURNED[f][2];
      const input = company ? { ...rest, tenantId: read[f].company } : rest;
      const place = turn === 0 ? null : read[f].places[turn - 1];
      const calls = Array.from({ length: PAGES }, () => ({ input, place, siteId: null }));
      turns.push({ filter, goesOn: true, calls });
    }
  }
  return turns;
}

/** How many rows of an answer do not fit what was asked; a page of more than 50 fits nothing. */
export function misfits({ input, siteId }, rows) {
  if (rows.length > 50) return rows.length;
  if (siteId !== null && !rows.some((row) => row.siteId === siteId))
    return Math.max(1, rows.length);
  return rows.filter(
    (row) =>
      (input.tenantId !== undefined && row.tenantId !== input.tenantId) ||
      (input.status !== undefined && row.status !== input.status) ||
      (input.flagged !== undefined && row.flagged !== input.flagged) ||
      row.freeAddress === null,
  ).length;
}
