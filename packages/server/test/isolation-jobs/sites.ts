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
// `sites.state` and `sites.states` (TWS12S01) copy the state of a website into the list of staff. A, B
// and C each have a site of the very same id, in A stopped, in B and C paused with a copy that says
// `new`: a run that reached them would put that right. A's events name that site, B's and C's own ones
// and their tenants; A's copy must come right (read in `produced`), a site of B gets no row in A, and
// B's and C's copies stay wrong (their rows are compared by the suite).
//
// `sites.tell` (TWS12S02) tells a tenant's admins of a stop. A, B and C each have a site of the very same
// id, and B one of its own. `produced`: each of A's admins has one notice for the one event about
// A's site, and none for the event that names B's own. The mails: ../sites/tell-job.test.ts.
//
// `sites.look` (TWS12S06a) looks again at every website. A, B and C each have a site of the very same id
// with a version somebody agreed to for a test, and no document the look can read: it is counted as
// failed. `produced`: A's row says so; B and C have no row, which a run that reached them would write.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { tenantAdmins } from '../../src/tenant-admins.ts';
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

const STATE = 'site.state.changed';
/** One website for each of the two jobs, of the same id in all three tenants, and one of B alone. */
const listed = { event: newId(), daily: newId(), ofB: newId() };
/** The same for the job that tells the admins. */
const told = { shared: newId(), ofB: newId() };

async function seedListed(tenantId: string, siteId: string, status: string): Promise<void> {
  await inTenant(
    tenantId,
    `insert into tenant.sites (tenant_id, id, name, status, stopped_code)
     values ($1::uuid, $2::uuid, 'Example Plumbing', $3,
             case when $3 = 'stopped' then 'fake_bank' end)`,
    [tenantId, siteId, status],
  );
}
/** A paused site whose copy says `new`. */
async function seedWrongCopy(tenantId: string, siteId: string): Promise<void> {
  await seedListed(tenantId, siteId, 'paused');
  await withConn('migrator', 'platform', (conn) =>
    conn.query(
      `insert into platform.site_states (tenant_id, site_id, status, flagged, read_at)
       values ($1::uuid, $2::uuid, 'new', false, now() - interval '1 day')`,
      [tenantId, siteId],
    ),
  );
}
/** A's copies of `siteId` and of B's own site: the first is right, and there is no second. */
async function copiesOf(tenantId: string, siteId: string): Promise<unknown> {
  const rows = await withConn('migrator', 'platform', (conn) =>
    conn.query(
      `select site_id, status, stopped_code from platform.site_states
        where tenant_id = $1::uuid and site_id = any($2::uuid[])`,
      [tenantId, [siteId, listed.ofB]],
    ),
  );
  const wanted = [{ site_id: siteId, status: 'stopped', stopped_code: 'fake_bank' }];
  if (JSON.stringify(rows) !== JSON.stringify(wanted)) {
    throw new Error(`the copies of A are ${JSON.stringify(rows)}`);
  }
  return rows;
}

const looked = { siteId: newId(), versionId: newId() };
/** A site with a version that the nightly look takes. */
async function seedLooked(tenantId: string): Promise<void> {
  await seedListed(tenantId, looked.siteId, 'new');
  await inTenant(
    tenantId,
    `insert into tenant.site_versions (tenant_id, id, site_id, number, origin, doc, sha256)
     values ($1::uuid, $2::uuid, $3::uuid, 1, 'person', '{"format":1}', repeat('a', 64))`,
    [tenantId, looked.versionId, looked.siteId],
  );
  await inTenant(
    tenantId,
    `insert into tenant.site_approvals
       (tenant_id, id, site_id, version_id, sha256, decision, purpose, user_id)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, repeat('a', 64), 'yes', 'test', $2::uuid)`,
    [tenantId, newId(), looked.siteId, looked.versionId],
  );
}
/** The rows of the looked at site in all three companies: A's is done with one failure, no other is there. */
async function looksOf({ a }: JobCaseIds): Promise<unknown> {
  const rows = await withConn('migrator', 'platform', (conn) =>
    conn.query(
      `select tenant_id::text as tenant_id, looked_on is not null as looked, look_after, look_failed
         from platform.site_states where site_id = $1::uuid`,
      [looked.siteId],
    ),
  );
  const wanted = [{ tenant_id: a.tenantId, looked: true, look_after: null, look_failed: 1 }];
  if (JSON.stringify(rows) !== JSON.stringify(wanted)) {
    throw new Error(`the looks are ${JSON.stringify(rows)}`);
  }
  return rows;
}

/** The notices of A about a stopped site: one for each admin, about A's site. */
async function noticesOf(tenantId: string): Promise<unknown> {
  const rows = await inTenant(
    tenantId,
    `select user_id::text as user_id, subject from tenant.notifications
      where tenant_id = $1::uuid and kind = 'site.stopped' order by user_id`,
    [tenantId],
  );
  const admins = (await tenantAdmins(tenantId)).map((admin) => admin.userId).sort();
  if (admins.length === 0) throw new Error('A has no admin to tell');
  const wanted = admins.map((id) => ({
    user_id: id,
    subject: { code: 'fraud', siteId: told.shared },
  }));
  if (JSON.stringify(rows) !== JSON.stringify(wanted)) {
    throw new Error(`the notices of A are ${JSON.stringify(rows)}`);
  }
  return rows;
}

export const jobs: JobInputs = {
  'sites.tell': {
    setup: async ({ b, c }: JobCaseIds) => {
      for (const { tenantId } of [b, c]) await seedListed(tenantId, told.shared, 'stopped');
      await seedListed(b.tenantId, told.ofB, 'stopped');
    },
    prepare: ({ a }) => seedListed(a.tenantId, told.shared, 'stopped'),
    events: ({ b, c }) => [
      { topic: 'site.stopped', payload: { siteId: told.shared, code: 'fraud' } },
      { topic: 'site.stopped', payload: { siteId: told.ofB, code: 'fraud', tenantId: b.tenantId } },
      { topic: 'site.stopped', payload: { siteId: c.tenantId, code: 'fraud' } },
      { topic: 'site.stop_ended', payload: { siteId: told.ofB, tenantId: b.tenantId } },
    ],
    produced: ({ a }) => noticesOf(a.tenantId),
  },
  'sites.state': {
    setup: async ({ b, c }: JobCaseIds) => {
      await seedWrongCopy(b.tenantId, listed.event);
      await seedWrongCopy(c.tenantId, listed.event);
      await seedListed(b.tenantId, listed.ofB, 'paused');
    },
    prepare: ({ a }) => seedListed(a.tenantId, listed.event, 'stopped'),
    events: ({ b, c }) => [
      { topic: STATE, payload: { siteId: listed.event } },
      { topic: STATE, payload: { siteId: listed.ofB } },
      { topic: STATE, payload: { siteId: b.siteId, tenantId: b.tenantId } },
      { topic: STATE, payload: { siteId: listed.event, tenantId: c.tenantId } },
      { topic: 'site.version.saved', payload: { siteId: b.siteId, versionId: b.siteVersionId } },
    ],
    produced: ({ a }) => copiesOf(a.tenantId, listed.event),
  },
  'sites.states': {
    setup: async ({ b, c }: JobCaseIds) => {
      await seedWrongCopy(b.tenantId, listed.daily);
      await seedWrongCopy(c.tenantId, listed.daily);
    },
    prepare: ({ a }) => seedListed(a.tenantId, listed.daily, 'stopped'),
    events: ({ b, c }) => [
      { topic: 'job.sites.states', payload: {} },
      { topic: 'job.sites.states', payload: { tenantId: b.tenantId, siteId: listed.daily } },
      { topic: 'job.sites.states', payload: { tenantId: c.tenantId } },
    ],
    produced: ({ a }) => copiesOf(a.tenantId, listed.daily),
  },
  'sites.look': {
    setup: async ({ b, c }: JobCaseIds) => {
      await seedLooked(b.tenantId);
      await seedLooked(c.tenantId);
    },
    prepare: ({ a }) => seedLooked(a.tenantId),
    events: ({ b, c }) => [
      { topic: 'job.sites.look', payload: {} },
      { topic: 'job.sites.look', payload: { tenantId: b.tenantId, siteId: looked.siteId } },
      { topic: 'job.sites.look', payload: { tenantId: c.tenantId } },
    ],
    produced: looksOf,
  },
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
};
