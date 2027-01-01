// What hostile visitors can do to the sums of a day (step TWS3S09; autobuild/SPEC.md Q45.306 "What one
// visit can add"): one who sends all it can for a day, fifty who invent parts, links and versions.
// The rows of `tenant.site_days` stay below the ceiling, and what honest visitors did is still there.
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { BEACON } from '@erp/site';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { addVisitor } from '../consent/support.ts';
import { rowsOf } from '../store-support.ts';
import { tenantSql } from '../support.ts';
import {
  type At,
  addSite,
  auditOf,
  beaconsLeft,
  foldAll,
  HOUR,
  type Message,
  MINUTE,
  sumsIn,
  tell,
  visitsIn,
} from './fold-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const MIDNIGHT = Date.parse('2026-12-14T00:00:00Z');
let t: TestTenant;
beforeAll(async () => {
  t = await createTestTenant();
});
afterAll(async () => {
  if (t) await purgeTenant(t.tenantId);
});

/** The rows of a page, version and day: 200 refs, `other`, and the two kinds without a ref. */
const CEILING = BEACON.refsPerPageDay + 3;
const mostRows = async ({ siteId }: At): Promise<number> => {
  const [row] = await rowsOf<{ most: number }>(
    t,
    `select max(n)::int as most from (
       select count(*) as n from tenant.site_days
        where tenant_id = $1::uuid and site_id = $2::uuid
        group by day, version_id, page_key) x`,
    [t.tenantId, siteId],
  );
  return row?.most ?? 0;
};
const PARTS = ['hero', 'offer', 'contact'];
const TO = ['page', 'mail', 'phone', 'web'];
/** Every link a page with these parts can be said to have. */
const LINKS = ['-', ...PARTS].flatMap((part) =>
  Array.from({ length: BEACON.link }, (_, i) =>
    TO.map((to) => `click:${part}.${i + 1}.${to}`),
  ).flat(),
);

it('one visitor who sends all it can for a day is one visit, and adds what a busy one adds', async () => {
  const site = await addSite(t);
  const { id } = await addVisitor(t, site.siteId);
  // 60 messages a minute, as the route lets them in; the events of each go through all there are.
  const all = [...LINKS, ...PARTS.flatMap((p) => [`seen:${p}`, `form:${p}`, `sent:${p}`])];
  for (let hour = 0; hour < 24; hour += 6) {
    await tenantSql(t, 'migrator', [
      [
        `insert into tenant.site_beacons
           (tenant_id, id, site_id, visitor_id, version_id, page_key, at, events)
         select $1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, $4::uuid,
                case when n % 2 = 0 then 'home' else 'about' end,
                $5::timestamptz + n * interval '1 second',
                jsonb_build_array('view', $6::jsonb -> (n % $7::int), $6::jsonb -> (n * 7 % $7::int),
                  'depth:' || (array[25, 50, 75, 100])[1 + n % 4])
           from generate_series(0, 21599) n`,
        [
          t.tenantId,
          site.siteId,
          id,
          site.versionId,
          new Date(MIDNIGHT + hour * HOUR).toISOString(),
          JSON.stringify(all),
          all.length,
        ],
      ],
    ]);
    await foldAll(t, { now: new Date(MIDNIGHT + (hour + 6) * HOUR) });
  }
  expect(await beaconsLeft(t)).toBe(0);
  const audit = await auditOf(t);
  expect(audit.reduce((n, { beacons }) => n + beacons, 0)).toBe(86_400);
  expect(
    audit.flatMap(({ dropped }) => Object.keys(dropped)).filter((r) => r !== 'section'),
  ).toEqual([]);
  expect(await visitsIn(site)).toHaveLength(1);
  const sums = Object.entries(await sumsIn(site));
  const of = (kind: string) =>
    sums.filter(([key]) => key.split(' ')[2] === kind).reduce((n, [, more]) => n + more, 0);
  expect([of('visit'), of('view'), of('click')]).toEqual([
    1,
    BEACON.viewsPerVisit,
    BEACON.clicksPerVisit,
  ]);
  for (const [key, n] of sums)
    if (/ (?:seen|depth|form|sent) /.test(key)) expect([key, n]).toEqual([key, 1]);
  expect(await mostRows(site)).toBeLessThan(CEILING);
}, 120_000);

it('fifty who invent parts, links and versions fill no more than the ceiling, and hide nothing', async () => {
  const site = await addSite(t);
  const guests: string[] = [];
  for (let i = 0; i < 51; i += 1) guests.push((await addVisitor(t, site.siteId)).id);
  const honest = guests.pop() as string;
  const at = MIDNIGHT + 10 * HOUR;
  const messages: Message[] = guests.flatMap((visitorId, g) => [
    // Four visits each, with 20 links of their own in each.
    ...[0, 1, 2, 3].map((n) => ({
      visitorId,
      at: at + n * 31 * MINUTE,
      events: Array.from(
        { length: 20 },
        (_, i) => LINKS[(g * 80 + n * 20 + i) % LINKS.length] as string,
      ),
    })),
    { visitorId, at: at + 1, events: [`seen:made${g}`, `form:made${g}`, `click:made${g}.1.page`] },
    { visitorId, at: at + 2, events: ['view'], versionId: newId() },
    { visitorId, at: at + 3, events: ['view'], page: `made-${g}` },
  ]);
  await tell(site, messages);
  await foldAll(t, { now: new Date(MIDNIGHT + 13 * HOUR), most: 50 });
  // The flood was first; the honest visitor comes after it.
  const parts = PARTS.flatMap((p) => [`seen:${p}`, `form:${p}`, `sent:${p}`]);
  const depths = [25, 50, 75, 100].map((d) => `depth:${d}`);
  const ways = ['/?gclid=1', '/?utm_source=a', '/?utm_source=b'];
  await tell(site, [
    {
      visitorId: honest,
      at: at + 2 * HOUR,
      events: ['view', ...parts, ...depths],
      from: '/',
      ref: null,
    },
    ...ways.map((from, i) => ({
      visitorId: honest,
      at: at + 2 * HOUR + 1 + i,
      events: ['view'],
      from,
    })),
  ]);
  await foldAll(t, { now: new Date(MIDNIGHT + 13 * HOUR) });

  const sums = await sumsIn(site);
  const day = '2026-12-14 home';
  for (const event of [...parts, ...depths]) {
    expect(sums[`${day} ${event.replace(':', ' ')}`], event).toBe(1);
  }
  expect([sums[`${day} arrival direct`], sums[`${day} arrival ads`]]).toEqual([1, 1]);
  const clicks = Object.entries(sums).filter(([key]) => key.startsWith(`${day} click `));
  expect(clicks.reduce((n, [, more]) => n + more, 0)).toBe(50 * 80);
  // Of 800 links that could be: room is kept for the 18 other refs this page can have.
  expect(clicks).toHaveLength(BEACON.refsPerPageDay - 18 + 1);
  expect(sums[`${day} click other`]).toBeGreaterThan(1_000);
  expect(await mostRows(site)).toBeLessThanOrEqual(CEILING);
  expect(Object.keys(sums).filter((key) => key.includes('made'))).toEqual([]);
  // No version but the site's.
  const versions = await rowsOf(
    t,
    `select distinct version_id from tenant.site_days where tenant_id = $1::uuid and site_id = $2::uuid`,
    [t.tenantId, site.siteId],
  );
  expect(versions).toEqual([{ version_id: site.versionId }]);
}, 60_000);
