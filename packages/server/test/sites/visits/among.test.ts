// Which companies a pass of `sites.visits` is for (step TWS3S09,
// packages/server/src/sites/visits/among.ts; autobuild/SPEC.md Q45.306): asked through the real
// schedule on a scratch queue, and by themselves with questions that fail or hang. Companies of this
// file only.
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { defineJob, defineSchedule, runSchedules, syncSchedules } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { recordSiteOutcome } from '../../../src/sites/index.ts';
import { tenantsWithRows } from '../../../src/sites/visits/among.ts';
import { addVisitor } from '../consent/support.ts';
import { inChange, outcome } from '../seams-support.ts';
import { emptySite, rowsOf } from '../store-support.ts';
import { setFeatures, tenantSql } from '../support.ts';
import { addSite, foldAll, tell } from './fold-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  resetJobs();
  await closeConnections();
  vi.resetModules();
});

const suffix = newId().replaceAll('-', '').slice(-12);
const tenants: TestTenant[] = [];
let scratch: ScratchQueue;
beforeAll(async () => {
  scratch = await scratchQueue({ retryDelay: 0 });
});
afterEach(() => resetJobs());
afterAll(async () => {
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.schedules where name like $1', [`among.${suffix}.%`]),
  );
  for (const { tenantId } of tenants) await purgeTenant(tenantId);
  await scratch?.drop();
}, 60_000);

const company = async (tracking = true): Promise<TestTenant> => {
  const t = await createTestTenant();
  tenants.push(t);
  if (tracking) await setFeatures(t.tenantId, { 'sites.tracking': true });
  return t;
};
const view = async (t: TestTenant): Promise<void> => {
  const site = await addSite(t);
  const { id } = await addVisitor(t, site.siteId);
  await tell(site, [{ visitorId: id, at: Date.now(), events: ['view'] }]);
};

it('of 100 companies three have page views: three jobs; one without the feature is not asked', async () => {
  const all: TestTenant[] = [];
  for (let i = 0; i < 100; i += 1) all.push(await company(i !== 99));
  const [a, b, c] = [all[0], all[50], all[98]] as [TestTenant, TestTenant, TestTenant];
  // The last one has page views from before the feature was taken away.
  for (const t of [a, b, c, all[99] as TestTenant]) await view(t);

  const asked: string[] = [];
  const among = tenantsWithRows('beacons');
  const job = defineJob({
    name: `among.${suffix}.job`,
    queue: 'bulk',
    feature: 'sites.tracking',
    account: 'records',
    handler: async () => {},
  });
  const name = `among.${suffix}.visits`;
  defineSchedule({
    name,
    job,
    everySeconds: 60,
    mayWait: true,
    among: (databaseId, ids) => {
      asked.push(...ids);
      return among(databaseId, ids);
    },
  });
  const options = { tenantIds: all.map((t) => t.tenantId), scheduleNames: [name] };
  await syncSchedules(scratch.queue, options);
  expect(await runSchedules(scratch.queue, options)).toEqual({ claimed: 1, sent: 3, waiting: 0 });
  const jobs = await scratch.queue.fetch('bulk', { batchSize: 50 });
  expect(jobs.map((j) => (j.data as { tenantId: string }).tenantId).sort()).toEqual(
    [a, b, c].map((t) => t.tenantId).sort(),
  );
  expect(asked.sort()).toEqual(
    all
      .slice(0, 99)
      .map((t) => t.tenantId)
      .sort(),
  );
}, 60_000);

describe('a question', () => {
  const ids = Array.from({ length: 20 }, () => newId());

  it('that fails names the company, and no other', async () => {
    const among = tenantsWithRows('beacons', {
      ask: async (id) => {
        if (id === ids[7]) throw new Error('busy');
        return id === ids[3];
      },
    });
    expect(await among('main', ids)).toEqual([ids[3], ids[7]]);
    // For real: nobody knows this company.
    expect(await tenantsWithRows('beacons')('main', [ids[0] as string])).toEqual([ids[0]]);
  });

  it('is asked of at most four at once, of each once', async () => {
    let [now, most] = [0, 0];
    const asked: string[] = [];
    const among = tenantsWithRows('beacons', {
      ask: async (id) => {
        asked.push(id);
        now += 1;
        most = Math.max(most, now);
        await new Promise((resolve) => setTimeout(resolve, 2));
        now -= 1;
        return false;
      },
    });
    expect(await among('main', ids)).toEqual([]);
    expect(asked).toEqual(ids);
    expect(most).toBe(4);
  });

  it('that hangs holds nobody else up, and the answer comes when the time is over', async () => {
    const asked: string[] = [];
    const stuck = tenantsWithRows('beacons', {
      askingMs: 80,
      ask: (id) => {
        asked.push(id);
        return id === ids[0] ? new Promise(() => {}) : Promise.resolve(false);
      },
    });
    expect(await stuck('main', ids)).toEqual([ids[0]]);
    expect(asked).toHaveLength(ids.length);

    // A pass with less time than that: its own 20 s would outlast this case.
    const hangs = tenantsWithRows('beacons', {
      ask: (id) => (id === ids[0] ? new Promise(() => {}) : Promise.resolve(false)),
    });
    expect(await hangs('main', ids, 50)).toEqual([ids[0]]);

    asked.length = 0;
    const late: (() => void)[] = [];
    const away = tenantsWithRows('beacons', {
      askingMs: 30,
      ask: (id) => {
        asked.push(id);
        return new Promise((resolve) => late.push(() => resolve(false)));
      },
    });
    const named = await away('main', ids);
    expect(named).toEqual(ids);
    // What is answered later changes nothing, and nobody is asked any more.
    for (const answer of late) answer();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(named).toEqual(ids);
    expect(asked).toHaveLength(4);
  });
});

it('`beacons` is about page views, `any` about every table whose rows have an end', async () => {
  const t = await company();
  const has = async () => [
    (await tenantsWithRows('beacons')('main', [t.tenantId])).length,
    (await tenantsWithRows('any')('main', [t.tenantId])).length,
  ];
  const siteId = await emptySite(t);
  expect(await has()).toEqual([0, 0]);
  await tenantSql(t, 'client', [
    [
      `insert into tenant.site_consents
         (tenant_id, id, site_id, visitor_id, at, basis, statistics, marketing, wording, language)
       values ($1::uuid, $2::uuid, $3::uuid, null, now(), 'no', false, false, 1, 'en')`,
      [t.tenantId, newId(), siteId],
    ],
  ]);
  expect(await has()).toEqual([0, 1]);

  const one = await company();
  const only = async (what: 'beacons' | 'any') =>
    (await tenantsWithRows(what)('main', [one.tenantId])).length === 1;
  const site = await addSite(one);
  const { id } = await addVisitor(one, site.siteId);
  expect([await only('beacons'), await only('any')]).toEqual([false, true]);
  await tell(site, [{ visitorId: id, at: Date.now(), events: ['view'] }]);
  expect([await only('beacons'), await only('any')]).toEqual([true, true]);
  await foldAll(one);
  await tenantSql(one, 'client', [
    ['delete from tenant.site_visitors where tenant_id = $1::uuid', [one.tenantId]],
  ]);
  expect(
    await rowsOf(one, 'select 1 from tenant.site_visits where tenant_id = $1::uuid', [
      one.tenantId,
    ]),
  ).toHaveLength(1);
  expect([await only('beacons'), await only('any')]).toEqual([false, true]);

  // An outcome of somebody nobody knows: its landing address has an end too.
  const last = await company();
  const made = await addSite(last);
  const named = () => tenantsWithRows('any')('main', [last.tenantId]);
  expect(await named()).toEqual([]);
  await inChange(last, (tx) => recordSiteOutcome(tx, outcome({ ...made, approvalId: '' })));
  expect(await named()).toEqual([last.tenantId]);
});
