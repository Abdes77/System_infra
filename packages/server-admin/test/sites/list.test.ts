// `staff.sites.list` (TWS12S02, autobuild/SPEC.md Q45.1201): each filter and each pair of them, pages
// while rows move, damaged cursors, addresses; it opens no tenant and leaves no row there. The rows of
// `platform.site_states` are planted here: what the jobs write into them is proven in
// packages/server/test/sites/state-job.test.ts.
import type { StaffSite, StaffSiteStatus } from '@erp/api-contract-admin';
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nameSite, platformSql, removeSiteNames } from '../../../server/test/sites/support.ts';
import { decodeSitesCursor, encodeSitesCursor, sitesPageQuery } from '../../src/sites/list.ts';
import {
  accessOf,
  answer,
  company,
  FORBIDDEN,
  GET,
  invalid,
  LIST,
  member,
  removeCompanies,
} from './support.ts';

interface Page {
  sites: StaffSite[];
  nextCursor: string | null;
}

let a: TestTenant;
let b: TestTenant;
let many: TestTenant;
const reader = member('support');

interface Planted {
  siteId: string;
  tenantId: string;
  status: StaffSiteStatus;
  flagged: boolean;
}

/** A row of the list; `at` is an ISO time, to the microsecond where it is written so. */
async function plant(
  tenantId: string,
  over: { siteId?: string; status?: StaffSiteStatus; flagged?: boolean; at?: string } = {},
): Promise<Planted> {
  const { siteId = newId(), status = 'live', flagged = false, at = null } = over;
  await platformSql(
    `insert into platform.site_states
       (tenant_id, site_id, status, stopped_code, flagged, read_at, changed_at)
     values ($1::uuid, $2::uuid, $3, $4, $5, now(), coalesce($6::text::timestamptz, now()))`,
    [tenantId, siteId, status, status === 'stopped' ? 'fraud' : null, flagged, at],
  );
  return { siteId, tenantId, status, flagged };
}

/** Every page of the list, as somebody turns them. */
async function walk(filter: object, between: (page: number) => Promise<void> = async () => {}) {
  const pages: StaffSite[][] = [];
  let cursor: string | null = null;
  do {
    const page: Page = await answer(reader, LIST, { ...filter, ...(cursor ? { cursor } : {}) });
    pages.push(page.sites);
    cursor = page.nextCursor;
    if (cursor) await between(pages.length);
  } while (cursor);
  return pages;
}
const idsOf = (sites: readonly { siteId: string; tenantId: string }[]) =>
  sites.map((s) => `${s.tenantId}/${s.siteId}`);

const planted: Planted[] = [];
let shared: string;
beforeAll(async () => {
  [a, b, many] = await Promise.all([company(), company(), company()]);
  for (const { tenantId } of [a, b]) {
    for (const status of ['new', 'live', 'paused', 'stopped'] as const) {
      for (const flagged of [true, false]) planted.push(await plant(tenantId, { status, flagged }));
    }
  }
  // One site id in two companies.
  shared = newId();
  for (const { tenantId } of [a, b]) planted.push(await plant(tenantId, { siteId: shared }));
}, 60_000);
afterAll(async () => {
  await removeSiteNames();
  await removeCompanies();
  await closeConnections();
});

describe('the filters', () => {
  const words = <T>(values: readonly T[]) => [undefined, ...values];
  const cases = words(['a', 'b'] as const).flatMap((tenant) =>
    words(['new', 'live', 'paused', 'stopped'] as const).flatMap((status) =>
      words([true, false]).map((flagged) => ({ tenant, status, flagged })),
    ),
  );

  it.each(cases)('tenant $tenant, status $status, flagged $flagged', async (filter) => {
    const tenantId = filter.tenant && { a, b }[filter.tenant].tenantId;
    const { status, flagged } = filter;
    const fits = (row: Pick<StaffSite, 'tenantId' | 'status' | 'flagged'>) =>
      (tenantId === undefined || row.tenantId === tenantId) &&
      (status === undefined || row.status === status) &&
      (flagged === undefined || row.flagged === flagged);
    const found = (await walk({ tenantId, status, flagged })).flat();
    // Without a tenant the sites of other files stand between ours: they fit as well.
    expect(found.filter((row) => !fits(row))).toEqual([]);
    const ours = found.filter((row) => [a, b].some((t) => t.tenantId === row.tenantId));
    expect(idsOf(ours).sort()).toEqual(idsOf(planted.filter(fits)).sort());
  });

  it('tells a website with its company, and the newest change first', async () => {
    const { sites } = await answer<Page>(reader, LIST, { tenantId: a.tenantId });
    const [company] = await platformSql('select name from platform.tenants where id = $1::uuid', [
      a.tenantId,
    ]);
    const stopped = sites.find((s) => s.status === 'stopped');
    expect(stopped).toEqual({
      tenantId: a.tenantId,
      tenantName: company?.name,
      siteId: stopped?.siteId,
      mainAddress: null,
      freeAddress: null,
      status: 'stopped',
      stoppedCode: 'fraud',
      flagged: expect.any(Boolean),
      liveAt: null,
      changedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
    });
    const times = sites.map((s) => s.changedAt);
    expect(times).toEqual([...times].sort().reverse());
  });
});

describe('an address', () => {
  it('finds its website by the whole name only, in any case, also one that is pending', async () => {
    const mark = newId().slice(-12);
    const [free, own, later, wanted] = [
      `free-${mark}.sites.example.test`,
      `own-${mark}.example.test`,
      `later-${mark}.example.test`,
      `wanted-${mark}.example.test`,
    ];
    await nameSite(a.tenantId, shared, free);
    await nameSite(a.tenantId, shared, wanted, 'custom', 'pending');
    await nameSite(a.tenantId, shared, own, 'custom');
    await nameSite(a.tenantId, shared, later, 'custom');
    const site = { tenantId: a.tenantId, siteId: shared, mainAddress: own, freeAddress: free };
    for (const address of [free, own, later, wanted, ` ${own.toUpperCase()}. `]) {
      const page = await answer<Page>(reader, LIST, { address });
      // Not the site of the same id in the other company.
      expect(page, address).toMatchObject({ sites: [site], nextCursor: null });
      expect(page.sites).toHaveLength(1);
    }
    for (const address of [`own-${mark}`, 'example.test', `x.${own}`]) {
      expect(await answer<Page>(reader, LIST, { address }), address).toEqual({
        sites: [],
        nextCursor: null,
      });
    }
    // With a second filter both have to fit.
    const both = (more: object) => answer<Page>(reader, LIST, { address: own, ...more });
    expect((await both({ tenantId: a.tenantId })).sites).toHaveLength(1);
    expect((await both({ status: 'live' })).sites).toHaveLength(1);
    expect((await both({ flagged: false })).sites).toHaveLength(1);
    expect((await both({ tenantId: b.tenantId })).sites).toEqual([]);
    expect((await both({ status: 'paused' })).sites).toEqual([]);
    expect((await both({ flagged: true })).sites).toEqual([]);
  });

  it('a pending own name leads nobody anywhere: the free address is the main one', async () => {
    const mark = newId().slice(-12);
    const { siteId } = await plant(b.tenantId, { status: 'paused' });
    const free = await nameSite(b.tenantId, siteId, `free-${mark}.sites.example.test`);
    const address = `own-${mark}.example.test`;
    await nameSite(b.tenantId, siteId, address, 'custom', 'pending');
    expect((await answer<Page>(reader, LIST, { address })).sites).toMatchObject([
      { siteId, mainAddress: free, freeAddress: free },
    ]);
    await platformSql('delete from platform.site_states where site_id = $1::uuid', [siteId]);
  });

  it.each([
    '',
    '  ',
    '%',
    'own-%.example.test',
    'https://example.test/',
    'a b',
    `${'x'.repeat(254)}`,
  ])('refuses what is no hostname: %j', async (address) => {
    expect(await reader.call(LIST, { address })).toMatchObject(
      invalid('address', 'invalid_hostname'),
    );
  });
});

describe('the pages', () => {
  it('three pages while a website changes: none is twice for ever, none is lost', async () => {
    // Six rows of each time, so that a page ends between rows of one time.
    const rows: Planted[] = [];
    for (let n = 0; n < 120; n += 1) {
      const micro = String(Math.floor(n / 6)).padStart(6, '0');
      rows.push(await plant(many.tenantId, { at: `2026-11-01T10:00:00.${micro}Z` }));
    }
    const filter = { tenantId: many.tenantId };
    const still = await walk(filter);
    expect(still.map((page) => page.length)).toEqual([50, 50, 20]);
    expect(idsOf(still.flat()).sort()).toEqual(idsOf(rows).sort());
    expect(new Set(idsOf(still.flat())).size).toBe(120);

    // After the first page a website of it and one of the last page change.
    const [seen, unseen] = [still[0]?.[3], still[2]?.[5]] as [StaffSite, StaffSite];
    const moved = [seen, unseen].map((s) => s.siteId);
    const pages = await walk(filter, async (page) => {
      if (page !== 1) return;
      await platformSql(
        `update platform.site_states set status = 'paused', changed_at = now()
          where tenant_id = $1::uuid and site_id = any($2::uuid[])`,
        [many.tenantId, moved],
      );
    });
    const walked = pages.flat().map((s) => s.siteId);
    // Nobody else moved: each of the others once, in the same order.
    expect(walked.filter((id) => !moved.includes(id))).toEqual(
      still
        .flat()
        .map((s) => s.siteId)
        .filter((id) => !moved.includes(id)),
    );
    expect(walked.filter((id) => id === seen.siteId)).toHaveLength(1);
    // Passed by in this walk, and on top of the next one.
    expect(walked).not.toContain(unseen.siteId);
    const again = await answer<Page>(reader, LIST, filter);
    expect(
      again.sites
        .slice(0, 2)
        .map((s) => s.siteId)
        .sort(),
    ).toEqual([...moved].sort());
  }, 60_000);

  it('of two companies with a site of one id and one time, the second follows the first', async () => {
    const siteId = newId();
    const at = '2026-10-01T10:00:00.000001Z';
    const two = await Promise.all([company(), company()]);
    for (const { tenantId } of two) await plant(tenantId, { siteId, at, status: 'stopped' });
    const [first, second] = two.map((t) => t.tenantId).sort() as [string, string];
    const cursor = decodeSitesCursor(encodeSitesCursor({ at, siteId, tenantId: first }));
    const { text, params } = sitesPageQuery({ status: 'stopped' }, cursor);
    const rows = await platformSql(text, params);
    expect(rows.filter((r) => r.site_id === siteId).map((r) => r.tenant_id)).toEqual([second]);
  });

  it('refuses a damaged cursor', async () => {
    const { nextCursor } = await answer<Page>(reader, LIST, { tenantId: many.tenantId });
    const good = nextCursor as string;
    const parts = JSON.parse(Buffer.from(good, 'base64url').toString('utf8')) as string[];
    const of = (value: unknown) => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
    expect((await reader.call(LIST, { cursor: of(parts) })).status).toBe(200);
    for (const cursor of [
      '',
      'x',
      good.slice(0, -6),
      of(null),
      of({ at: parts[0] }),
      of(parts.slice(0, 2)),
      of([...parts, 'more']),
      of(['2026-02-30T10:00:00.000000Z', parts[1], parts[2]]),
      of(['2026-02-20', parts[1], parts[2]]),
      of([parts[0], "' or true --", parts[2]]),
      of([parts[0], parts[1], null]),
    ]) {
      expect(await reader.call(LIST, { cursor }), cursor).toMatchObject(
        invalid('cursor', 'invalid_cursor'),
      );
    }
  });

  it('refuses an id that is none, and a state there is not', async () => {
    expect(await reader.call(LIST, { tenantId: 'x' })).toMatchObject(
      invalid('tenantId', 'invalid_id'),
    );
    expect((await reader.call(LIST, { status: 'gone' })).status).toBe(400);
  });
});

describe('who may look', () => {
  it('a role without sites.read is refused; no call leaves a row, in the company or on the platform', async () => {
    const before = await accessOf(a);
    for (const permissions of [[], ['tenants.read'], ['sites.manage', 'sites.switch']]) {
      const who = member('other', permissions);
      expect(await who.call(LIST, {})).toMatchObject(FORBIDDEN);
      const named = { tenantId: a.tenantId, siteId: shared };
      expect(await who.call(GET, named)).toMatchObject(FORBIDDEN);
    }
    await answer(member('reader', ['sites.read']), LIST, { tenantId: a.tenantId });
    await answer(reader, LIST, { tenantId: a.tenantId });
    expect(await accessOf(a)).toEqual(before);
    expect(await reader.audit()).toEqual([]);
  });
});
