// The isolation entries of the jobs of the websites (packages/server/test/isolation-jobs/README.md;
// track TWS1).
//
// `sites.forget` (step S05) takes `record.deleted` and empties the record's ids out of the tenant's
// website outcomes. A, B and C each hold an outcome of a lead under the very same type and record
// id, and B one more of a record of its own. A's event names the shared record: A's outcome must
// lose it (the control, read in `produced`), B's and C's must not. The other events name B's and
// C's own records and find nothing in A. `produced` is A's outcomes after the run.
//
// `sites.clean` (step S07) runs on its queued topic, as a schedule starts it, also with a payload that
// names B's and C's tenants: A, B and C each hold a version to delete, one to keep, an expired
// private link and an address without a site, all of the same ids. A's go, B's and C's stay.
// `produced` is what is left in A.
//
// `sites.visits` (step TWS3S09) runs on its queued topic in the same way: A, B and C each have the same
// visitor with the same page view, of the same ids. A's becomes a visit, B's and C's wait on.
// `produced` is A's visit.
//
// `sites.visit-outcome` (step TWS3S10) takes `site.outcome.recorded`: A, B and C each have the same
// outcome of the same visitor with the same visit, of the same ids, and B one more of its own. A's
// visit gets its outcome and A's day its sum, B's and C's do not. `produced` is A's visit.
//
// `sites.visits-clean` (step TWS3S11) runs on its queued topic, also with B's and C's tenants in the
// payload: A, B and C each have a visitor of 401 days with a visit that led to something, an outcome
// with its landing address and an old page view, and a lost visitor, all of the same ids. A's go or
// lose what they name, B's and C's stay. `produced` is A's visit, which names nobody.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobCaseIds, JobInputs } from './types.ts';

const DELETED = 'record.deleted';
const shared = { typeId: newId(), recordId: newId() };

async function inTenant(tenantId: string, text: string, params: unknown[]) {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(text, params);
    await c.query('commit');
    return rows;
  });
}

/** A website of the tenant with one outcome: a lead, which is the record itself. */
async function seed(tenantId: string, typeId: string, recordId: string): Promise<void> {
  const siteId = newId();
  await inTenant(
    tenantId,
    `insert into tenant.sites (tenant_id, id, name) values ($1::uuid, $2::uuid, 'Example Plumbing')`,
    [tenantId, siteId],
  );
  await inTenant(
    tenantId,
    `insert into tenant.site_outcomes
       (tenant_id, id, site_id, version_id, page_key, section_id, via, source_id, kind,
        type_id, record_id, lead_type_id, lead_record_id, consent)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'home', 'contact', 'form', $5::uuid, 'lead',
        $6::uuid, $7::uuid, $6::uuid, $7::uuid, 'denied')`,
    [tenantId, newId(), siteId, newId(), newId(), typeId, recordId],
  );
}

const CLEAN = 'job.sites.clean';
/** The same ids in all three tenants. */
const old = { siteId: newId(), versionId: newId(), newestId: newId(), lostSiteId: newId() };
const tokenHash = `${newId()}${newId()}`.replaceAll('-', '');
const lostName = (tenantId: string): string =>
  `lost-${tenantId.replaceAll('-', '').slice(-12)}.sites.example.test`;

/** What `sites.clean` removes from a tenant, beside a version it keeps. */
async function seedOld(tenantId: string): Promise<void> {
  await inTenant(
    tenantId,
    `insert into tenant.sites (tenant_id, id, name) values ($1::uuid, $2::uuid, 'Example Plumbing')`,
    [tenantId, old.siteId],
  );
  await inTenant(
    tenantId,
    `insert into tenant.site_versions
       (tenant_id, id, site_id, number, origin, doc, sha256, created_at)
     select $1::uuid, i.id, $2::uuid, i.n::int, 'person', '{"format":1}', repeat('a', 64),
            now() - interval '200 days'
       from unnest($3::uuid[]) with ordinality as i(id, n)`,
    [tenantId, old.siteId, [old.versionId, old.newestId]],
  );
  await inTenant(
    tenantId,
    `insert into tenant.site_previews (tenant_id, token_hash, version_id, expires_at)
     values ($1::uuid, $2, $3::uuid, now() - interval '1 hour')`,
    [tenantId, tokenHash, old.newestId],
  );
  await withConn('migrator', 'platform', (conn) =>
    conn.query(
      `insert into platform.site_domains (hostname, tenant_id, site_id, kind, status, requested_at)
       values ($1, $2::uuid, $3::uuid, 'subdomain', 'active', now() - interval '2 hours')`,
      [lostName(tenantId), tenantId, old.lostSiteId],
    ),
  );
}

/** The versions, private links and addresses of what `seedOld` wrote that are left. */
async function leftOf(
  tenantId: string,
): Promise<{ versions: number; previews: number; names: number }> {
  const [versions, previews] = await Promise.all([
    inTenant(
      tenantId,
      'select 1 from tenant.site_versions where tenant_id = $1::uuid and site_id = $2::uuid',
      [tenantId, old.siteId],
    ),
    inTenant(
      tenantId,
      'select 1 from tenant.site_previews where tenant_id = $1::uuid and token_hash = $2',
      [tenantId, tokenHash],
    ),
  ]);
  const names = await withConn('migrator', 'platform', (conn) =>
    conn.query('select 1 from platform.site_domains where hostname = $1', [lostName(tenantId)]),
  );
  return { versions: versions.length, previews: previews.length, names: names.length };
}

const VISITS = 'job.sites.visits';
/** The same ids in all three tenants. */
const seen = { siteId: newId(), versionId: newId(), visitorId: newId(), beaconId: newId() };

/** A website with one page, a visitor and a page view nobody made a visit of yet. */
async function seedView(tenantId: string): Promise<void> {
  await inTenant(
    tenantId,
    `insert into tenant.sites (tenant_id, id, name) values ($1::uuid, $2::uuid, 'Example Plumbing')`,
    [tenantId, seen.siteId],
  );
  await inTenant(
    tenantId,
    `insert into tenant.site_versions (tenant_id, id, site_id, number, origin, doc, sha256)
     values ($1::uuid, $2::uuid, $3::uuid, 1, 'person',
             '{"format":1,"pages":[{"key":"home","sections":[]}]}', repeat('a', 64))`,
    [tenantId, seen.versionId, seen.siteId],
  );
  await inTenant(
    tenantId,
    `insert into tenant.site_visitors
       (tenant_id, id, site_id, token_hash, basis, scripted, marketing)
     values ($1::uuid, $2::uuid, $3::uuid, repeat('b', 64), 'yes', true, true)`,
    [tenantId, seen.visitorId, seen.siteId],
  );
  await inTenant(
    tenantId,
    `insert into tenant.site_beacons
       (tenant_id, id, site_id, visitor_id, version_id, page_key, events)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'home', '["view"]')`,
    [tenantId, seen.beaconId, seen.siteId, seen.visitorId, seen.versionId],
  );
}

/** How many visits, sums and waiting page views a tenant has of it. */
async function viewsOf(tenantId: string): Promise<number[]> {
  const counts: number[] = [];
  for (const table of ['site_visits', 'site_days', 'site_beacons']) {
    const rows = await inTenant(
      tenantId,
      `select 1 from tenant.${table} where tenant_id = $1::uuid and site_id = $2::uuid`,
      [tenantId, seen.siteId],
    );
    counts.push(rows.length);
  }
  return counts;
}

const RECORDED = 'site.outcome.recorded';
/** The same ids in all three tenants. */
const led = {
  siteId: newId(),
  versionId: newId(),
  visitorId: newId(),
  visitId: newId(),
  outcomeId: newId(),
};
/** An outcome only B has. */
const ofB = newId();

/** An outcome of the visitor of `led`, in the middle of the visit. */
const addOutcome = (tenantId: string, id: string) =>
  inTenant(
    tenantId,
    `insert into tenant.site_outcomes
       (tenant_id, id, site_id, version_id, page_key, section_id, via, source_id, kind, at,
        visitor_id, consent)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'home', 'contact', 'form', $2::uuid, 'lead',
        '2026-12-14T10:05:00Z', $5::uuid, 'denied')`,
    [tenantId, id, led.siteId, led.versionId, led.visitorId],
  );

/** A website, a visitor with a visit, and what it led to. */
async function seedOutcome(tenantId: string): Promise<void> {
  await inTenant(
    tenantId,
    `insert into tenant.sites (tenant_id, id, name) values ($1::uuid, $2::uuid, 'Example Plumbing')`,
    [tenantId, led.siteId],
  );
  await inTenant(
    tenantId,
    `insert into tenant.site_visitors (tenant_id, id, site_id, token_hash, basis, scripted, marketing)
     values ($1::uuid, $2::uuid, $3::uuid, repeat('c', 64), 'yes', true, false)`,
    [tenantId, led.visitorId, led.siteId],
  );
  await inTenant(
    tenantId,
    `insert into tenant.site_visits
       (tenant_id, id, site_id, visitor_id, started_at, ended_at, first_page, version_id)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, '2026-12-14T10:00:00Z', '2026-12-14T10:10:00Z',
             'home', $5::uuid)`,
    [tenantId, led.visitId, led.siteId, led.visitorId, led.versionId],
  );
  await addOutcome(tenantId, led.outcomeId);
}

/** What the visit led to, and how often an outcome was counted. */
async function outcomeOf(tenantId: string): Promise<unknown[]> {
  const visits = await inTenant(
    tenantId,
    'select outcome from tenant.site_visits where tenant_id = $1::uuid and id = $2::uuid',
    [tenantId, led.visitId],
  );
  const sums = await inTenant(
    tenantId,
    `select n::int as n from tenant.site_days
      where tenant_id = $1::uuid and site_id = $2::uuid and kind = 'outcome'`,
    [tenantId, led.siteId],
  );
  return [...visits.map((row) => row.outcome), ...sums.map((row) => row.n)];
}

const VISITS_CLEAN = 'job.sites.visits-clean';
/** The same ids in all three tenants. */
const past = {
  siteId: newId(),
  visitorId: newId(),
  lostId: newId(),
  visitId: newId(),
  outcomeId: newId(),
  beaconId: newId(),
};

/** What `sites.visits-clean` removes from a tenant, or empties. */
async function seedPast(tenantId: string): Promise<void> {
  const add = (text: string, params: unknown[]) => inTenant(tenantId, text, [tenantId, ...params]);
  await add(
    `insert into tenant.sites (tenant_id, id, name) values ($1::uuid, $2::uuid, 'Example Plumbing')`,
    [past.siteId],
  );
  await add(
    `insert into tenant.site_visitors
       (tenant_id, id, site_id, token_hash, basis, scripted, marketing, created_at)
     values ($1::uuid, $2::uuid, $4::uuid, repeat('d', 64), 'yes', true, true, now() - interval '401 days'),
            ($1::uuid, $3::uuid, $4::uuid, repeat('e', 64), 'yes', true, true, now() - interval '2 hours')`,
    [past.visitorId, past.lostId, past.siteId],
  );
  await add(
    `insert into tenant.site_visits
       (tenant_id, id, site_id, visitor_id, started_at, ended_at, first_page, version_id, outcome)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, now() - interval '50 days',
             now() - interval '50 days', 'home', $5::uuid, 'lead')`,
    [past.visitId, past.siteId, past.visitorId, newId()],
  );
  await add(
    `insert into tenant.site_outcomes
       (tenant_id, id, site_id, version_id, page_key, section_id, via, source_id, kind, at,
        visitor_id, landing, consent)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'home', 'contact', 'form', $2::uuid, 'lead',
        now() - interval '50 days', $5::uuid, '/offer', 'granted')`,
    [past.outcomeId, past.siteId, newId(), past.visitorId],
  );
  await add(
    `insert into tenant.site_beacons
       (tenant_id, id, site_id, visitor_id, version_id, page_key, at, events)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'home', now() - interval '23 hours',
             '["view"]')`,
    [past.beaconId, past.siteId, past.visitorId, newId()],
  );
}

/** Visitors, page views, and the rows that still name the visitor or an address. */
async function pastOf(tenantId: string): Promise<number[]> {
  const found = async (from: string, more = '') =>
    (
      await inTenant(
        tenantId,
        `select 1 from tenant.${from} where tenant_id = $1::uuid and site_id = $2::uuid ${more}`,
        [tenantId, past.siteId],
      )
    ).length;
  const named = `and visitor_id = '${past.visitorId}'`;
  return [
    await found('site_visitors'),
    await found('site_beacons'),
    await found('site_visits', named),
    await found('site_outcomes', `${named} and landing is not null`),
  ];
}

export const jobs: JobInputs = {
  'sites.clean': {
    setup: async ({ b, c }: JobCaseIds) => {
      await seedOld(b.tenantId);
      await seedOld(c.tenantId);
    },
    prepare: ({ a }) => seedOld(a.tenantId),
    events: ({ b, c }) => [
      { topic: CLEAN, payload: {} },
      { topic: CLEAN, payload: { tenantId: b.tenantId } },
      { topic: CLEAN, payload: { tenantId: c.tenantId, siteId: old.siteId } },
    ],
    produced: async ({ a, b, c }) => {
      const [mine, ...theirs] = [
        await leftOf(a.tenantId),
        await leftOf(b.tenantId),
        await leftOf(c.tenantId),
      ];
      const wanted = JSON.stringify([
        { versions: 1, previews: 0, names: 0 },
        { versions: 2, previews: 1, names: 1 },
        { versions: 2, previews: 1, names: 1 },
      ]);
      const got = JSON.stringify([mine, ...theirs]);
      if (got !== wanted) throw new Error(`sites.clean: left ${got}`);
      return mine;
    },
  },
  'sites.forget': {
    setup: async ({ b, c }: JobCaseIds) => {
      await seed(b.tenantId, shared.typeId, shared.recordId);
      await seed(b.tenantId, b.typeId, b.recordId);
      await seed(c.tenantId, shared.typeId, shared.recordId);
    },
    prepare: async ({ a }) => {
      await seed(a.tenantId, shared.typeId, shared.recordId);
    },
    events: ({ b, c }) => [
      { topic: DELETED, payload: { typeId: shared.typeId, id: shared.recordId, version: 2 } },
      { topic: DELETED, payload: { typeId: b.typeId, id: b.recordId, version: 2 } },
      {
        topic: DELETED,
        payload: { typeId: b.typeId, id: b.recordId, version: 2, tenantId: b.tenantId },
      },
      { topic: DELETED, payload: { typeId: c.tenantId, id: c.ownerId, version: 2 } },
    ],
    produced: async ({ a }) => {
      const rows = await inTenant(
        a.tenantId,
        `select type_id, record_id, lead_type_id, lead_record_id from tenant.site_outcomes
          where tenant_id = $1::uuid`,
        [a.tenantId],
      );
      const emptied = rows.filter((r) => Object.values(r).every((v) => v === null));
      if (rows.length !== 1 || emptied.length !== 1) {
        throw new Error(`sites.forget: ${emptied.length} of ${rows.length} outcomes of A emptied`);
      }
      return rows;
    },
  },
  'sites.visit-outcome': {
    setup: async ({ b, c }: JobCaseIds) => {
      await seedOutcome(b.tenantId);
      await addOutcome(b.tenantId, ofB);
      await seedOutcome(c.tenantId);
    },
    prepare: ({ a }) => seedOutcome(a.tenantId),
    events: ({ b, c }) => [
      { topic: RECORDED, payload: { id: led.outcomeId } },
      { topic: RECORDED, payload: { id: ofB } },
      { topic: RECORDED, payload: { id: ofB, tenantId: b.tenantId } },
      { topic: RECORDED, payload: { id: c.tenantId, siteId: led.siteId } },
    ],
    produced: async ({ a, b, c }) => {
      const got = [
        await outcomeOf(a.tenantId),
        await outcomeOf(b.tenantId),
        await outcomeOf(c.tenantId),
      ];
      if (JSON.stringify(got) !== '[["lead",1],[null],[null]]') {
        throw new Error(`sites.visit-outcome: left ${JSON.stringify(got)}`);
      }
      return inTenant(a.tenantId, 'select * from tenant.site_visits where tenant_id = $1::uuid', [
        a.tenantId,
      ]);
    },
  },
  'sites.visits': {
    setup: async ({ b, c }: JobCaseIds) => {
      await seedView(b.tenantId);
      await seedView(c.tenantId);
    },
    prepare: ({ a }) => seedView(a.tenantId),
    events: ({ b, c }) => [
      { topic: VISITS, payload: {} },
      { topic: VISITS, payload: { tenantId: b.tenantId } },
      { topic: VISITS, payload: { tenantId: c.tenantId, siteId: seen.siteId } },
    ],
    produced: async ({ a, b, c }) => {
      const got = [await viewsOf(a.tenantId), await viewsOf(b.tenantId), await viewsOf(c.tenantId)];
      // A visit and its sums `visit` and `view`; elsewhere the page view waits.
      if (JSON.stringify(got) !== '[[1,2,0],[0,0,1],[0,0,1]]') {
        throw new Error(`sites.visits: left ${JSON.stringify(got)}`);
      }
      return inTenant(a.tenantId, 'select * from tenant.site_visits where tenant_id = $1::uuid', [
        a.tenantId,
      ]);
    },
  },
  'sites.visits-clean': {
    setup: async ({ b, c }: JobCaseIds) => {
      await seedPast(b.tenantId);
      await seedPast(c.tenantId);
    },
    prepare: ({ a }) => seedPast(a.tenantId),
    events: ({ b, c }) => [
      { topic: VISITS_CLEAN, payload: {} },
      { topic: VISITS_CLEAN, payload: { tenantId: b.tenantId } },
      { topic: VISITS_CLEAN, payload: { tenantId: c.tenantId, siteId: past.siteId } },
    ],
    produced: async ({ a, b, c }) => {
      const got = [await pastOf(a.tenantId), await pastOf(b.tenantId), await pastOf(c.tenantId)];
      if (JSON.stringify(got) !== '[[0,0,0,0],[2,1,1,1],[2,1,1,1]]') {
        throw new Error(`sites.visits-clean: left ${JSON.stringify(got)}`);
      }
      return inTenant(a.tenantId, 'select * from tenant.site_visits where tenant_id = $1::uuid', [
        a.tenantId,
      ]);
    },
  },
};
