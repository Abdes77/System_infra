// The job `sites.clean` (TWS1S07, packages/server/src/sites/jobs.ts; autobuild/SPEC.md Q45.102): what
// it removes and what it leaves, in slices of 200; killed between two slices or in the middle of one,
// and run twice at once. Tenants of this file only.
import { type Change, commitChange, getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { type JobContext, jobByName, registeredSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { ADDRESS_WAIT_MS, CLEAN_SLICE, cleanSites, SITES_CLEAN_JOB } from '../../src/sites/jobs.ts';
import { emptySite, rowsOf } from './store-support.ts';
import {
  decisionStatement,
  nameSite,
  platformSql,
  removeSiteNames,
  SHA,
  tenantSql,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

let t: TestTenant;
let other: TestTenant;
beforeAll(async () => {
  [t, other] = await Promise.all([createTestTenant(), createTestTenant()]);
  await markMade(t);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await removeSiteNames();
  resetJobs();
  await closeJobsHarness();
  for (const one of [t, other]) if (one) await purgeTenant(one.tenantId);
});

/** The mark provisioning leaves last in a company's own database: its first configuration. */
const markMade = (one: TestTenant): Promise<void> =>
  tenantSql(one, 'migrator', [
    [
      `insert into tenant.config_versions (tenant_id, version, doc, pins, source)
       values ($1::uuid, 1, '{"schemaVersion":1,"objects":[]}', '[]', 'provision')`,
      [one.tenantId],
    ],
  ]);

/** The context of one run, as the runner gives it. */
function context(
  one: TestTenant,
  commit?: (change: Change<unknown>) => Promise<unknown>,
): JobContext {
  const db = getTenantDb(one.tenantId);
  return {
    job: SITES_CLEAN_JOB,
    tenantId: one.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `${SITES_CLEAN_JOB}:${one.tenantId}:test`,
    commit: (commit ?? ((change) => commitChange(db, change))) as JobContext['commit'],
  };
}

/** `count` versions of a site, `days` old, numbered from `from`; their ids. */
async function versions(
  one: TestTenant,
  siteId: string,
  from: number,
  days: number,
  count = 1,
): Promise<string[]> {
  const ids = Array.from({ length: count }, () => newId());
  await tenantSql(one, 'migrator', [
    [
      `insert into tenant.site_versions
         (tenant_id, id, site_id, number, origin, doc, sha256, created_at)
       select $1::uuid, i.id, $2::uuid, $3::int + i.n::int - 1, 'automation', '{"format":1}', $4,
              now() - $5::int * '1 day'::interval
         from unnest($6::uuid[]) with ordinality as i(id, n)`,
      [one.tenantId, siteId, from, SHA, days, ids],
    ],
  ]);
  return ids;
}
/** A private link to `versionId` that ends in `hours`. */
async function preview(one: TestTenant, versionId: string, hours: number): Promise<string> {
  const hash = `${newId()}${newId()}`.replaceAll('-', '');
  await tenantSql(one, 'migrator', [
    [
      `insert into tenant.site_previews (tenant_id, token_hash, version_id, expires_at)
       values ($1::uuid, $2, $3::uuid, now() + $4::int * '1 hour'::interval)`,
      [one.tenantId, hash, versionId, hours],
    ],
  ]);
  return hash;
}
const versionsLeft = async (one: TestTenant): Promise<string[]> =>
  (
    await rowsOf<{ id: string }>(
      one,
      'select id::text as id from tenant.site_versions where tenant_id = $1::uuid order by id',
      [one.tenantId],
    )
  ).map((r) => r.id);
const previewsLeft = async (one: TestTenant): Promise<string[]> =>
  (
    await rowsOf<{ token_hash: string }>(
      one,
      'select token_hash from tenant.site_previews where tenant_id = $1::uuid order by 1',
      [one.tenantId],
    )
  ).map((r) => r.token_hash);
const cleanings = (one: TestTenant) =>
  rowsOf<{ detail: unknown }>(
    one,
    `select detail from tenant.audit_log_v2 where tenant_id = $1::uuid and action = 'site.clean'
     union all
     select detail from tenant.audit_log where tenant_id = $1::uuid and action = 'site.clean'`,
    [one.tenantId],
  );

describe('sites.clean', () => {
  it('is defined once, daily, for tenants with sites.core', () => {
    resetJobs();
    registerServerJobs();
    registerServerJobs();
    expect(jobByName(SITES_CLEAN_JOB)).toMatchObject({ queue: 'bulk', feature: 'sites.core' });
    expect(registeredSchedules().filter((s) => s.name === SITES_CLEAN_JOB)).toEqual([
      expect.objectContaining({ everySeconds: 86_400 }),
    ]);
  });

  it('removes old versions nobody decided about, and leaves every other', async () => {
    const siteId = await emptySite(t);
    const old = await versions(t, siteId, 1, 181, 2);
    const [linked] = (await versions(t, siteId, 8, 400)) as [string];
    const [approved, fedBack, flagged] = (await versions(t, siteId, 3, 400, 3)) as [
      string,
      string,
      string,
    ];
    const young = await versions(t, siteId, 6, 179);
    const newest = await versions(t, siteId, 9, 400);
    const alone = await versions(t, await emptySite(t), 1, 400);
    const theirs = await versions(other, await emptySite(other), 1, 400, 2);
    await tenantSql(t, 'client', [
      decisionStatement(t.tenantId, siteId, approved, newId(), 'yes'),
      decisionStatement(t.tenantId, siteId, fedBack, newId(), 'feedback'),
      [
        `insert into tenant.site_flags (tenant_id, id, site_id, version_id, codes, source)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, array['fake_bank'], 'saved')`,
        [t.tenantId, newId(), siteId, flagged],
      ],
    ]);
    const gone = [
      await preview(t, old[0] as string, -100),
      await preview(t, approved, -1),
      await preview(t, newId(), 100),
    ];
    // A link that runs keeps its version until it is over.
    const kept = [await preview(t, approved, 1), await preview(t, linked, 1)];
    const theirPreview = await preview(other, theirs[0] as string, -1);

    expect(await cleanSites(context(t))).toBeUndefined();
    expect(await versionsLeft(t)).toEqual(
      [approved, fedBack, flagged, linked, ...young, ...newest, ...alone].sort(),
    );
    expect(await previewsLeft(t)).toEqual([...kept].sort());
    expect(await versionsLeft(other)).toEqual([...theirs].sort());
    expect(await previewsLeft(other)).toEqual([theirPreview]);
    expect(await cleanings(t)).toEqual([
      { detail: { versions: 2, previews: gone.length, addresses: [] } },
    ]);

    // Nothing left: nothing is written.
    expect(await cleanSites(context(t))).toBeUndefined();
    expect(await cleanings(t)).toHaveLength(1);
    await tenantSql(t, 'migrator', [
      [
        `update tenant.site_previews set expires_at = now()
          where tenant_id = $1::uuid and version_id = $2::uuid`,
        [t.tenantId, linked],
      ],
    ]);
    await cleanSites(context(t));
    expect(await versionsLeft(t)).not.toContain(linked);
    expect(await previewsLeft(t)).toEqual([kept[0]]);
  });

  it('works in slices of 200, killed between two and in the middle of one, and twice at once', async () => {
    const siteId = await emptySite(t);
    const before = await versionsLeft(t);
    await versions(t, siteId, 1, 200, 2 * CLEAN_SLICE + 30);
    const [last] = await versions(t, siteId, 1000, 1);
    const count = async () => (await versionsLeft(t)).length - before.length;

    expect(await cleanSites(context(t))).toEqual({ again: { afterSeconds: 1 } });
    // Killed here: no second run follows by itself. A later one dies in the middle.
    expect(await count()).toBe(CLEAN_SLICE + 31);
    const dies = context(t, (change) =>
      commitChange(getTenantDb(t.tenantId), {
        ...change,
        events: () => {
          throw new Error('killed');
        },
      }),
    );
    await expect(cleanSites(dies)).rejects.toThrow('killed');
    expect(await count()).toBe(CLEAN_SLICE + 31);

    await Promise.all([cleanSites(context(t)), cleanSites(context(t))]);
    await cleanSites(context(t));
    expect(await versionsLeft(t)).toEqual([...before, last as string].sort());
  });

  it('passes over a version somebody decides about at that moment', async () => {
    const siteId = await emptySite(t);
    const [old] = (await versions(t, siteId, 1, 200)) as [string];
    await versions(t, siteId, 2, 1);
    let decided!: () => void;
    let release!: () => void;
    const waiting = new Promise<void>((r) => {
      decided = r;
    });
    const held = new Promise<void>((r) => {
      release = r;
    });
    const deciding = commitChange(getTenantDb(t.tenantId), {
      actor: { userId: newId(), staffId: null, requestId: 'clean-race' },
      action: 'test.decide',
      object: { kind: 'site', id: siteId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await tx.query(...decisionStatement(t.tenantId, siteId, old, newId(), 'feedback'));
        decided();
        await held;
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.decide', payload: {} }],
    });
    await waiting;
    await cleanSites(context(t));
    release();
    await deciding;
    await cleanSites(context(t));
    expect(await versionsLeft(t)).toContain(old);
  });

  it('gives back an address without a site once it is an hour old', async () => {
    const siteId = await emptySite(t);
    const run = newId().replaceAll('-', '').slice(-10);
    const name = (label: string) => `${label}.cl${run}.example.test`;
    const lost = newId();
    await nameSite(t.tenantId, siteId, name('made'));
    await nameSite(t.tenantId, lost, name('lost'));
    await nameSite(t.tenantId, newId(), name('fresh'));
    await nameSite(other.tenantId, lost, name('theirs'));
    await platformSql(
      `update platform.site_domains set requested_at = now() - $2::int * '1 millisecond'::interval
        where hostname = any($1::text[])`,
      [[name('made'), name('lost'), name('theirs')], ADDRESS_WAIT_MS + 60_000],
    );
    const names = async (one: TestTenant) =>
      (await platformApi().site_domain_list(one.tenantId)).map((d) => d.hostname).sort();
    const already = (await cleanings(t)).length;
    await cleanSites(context(t));
    expect(await names(t)).toEqual([name('fresh'), name('made')]);
    expect(await names(other)).toEqual([name('theirs')]);
    const said = await cleanings(t);
    expect(said).toHaveLength(already + 1);
    expect(said).toContainEqual({ detail: { versions: 0, previews: 0, addresses: [lost] } });
  });

  it('gives back nothing while the database does not hold the company', async () => {
    const empty = await createTestTenant();
    try {
      const run = newId().replaceAll('-', '').slice(-10);
      const name = `kept.cl${run}.example.test`;
      await nameSite(empty.tenantId, newId(), name);
      await platformSql(
        `update platform.site_domains set requested_at = now() - interval '2 days'
          where hostname = $1`,
        [name],
      );
      const names = async () =>
        (await platformApi().site_domain_list(empty.tenantId)).map((d) => d.hostname);
      expect(await cleanSites(context(empty))).toBeUndefined();
      expect(await names()).toEqual([name]);
      expect(await cleanings(empty)).toEqual([]);
      // With its data there the site is known not to have been made.
      await markMade(empty);
      await cleanSites(context(empty));
      expect(await names()).toEqual([]);
    } finally {
      await removeSiteNames();
      await purgeTenant(empty.tenantId);
    }
  });
});
