// Every 30 days (TWS11S09; Q45.1109): which confirmed sources the job `knowledge.refresh` asks for, and
// when: 30 days and the tenant's own wait after the last reading, 7 days after one that failed, never
// for a failure only a person can mend. It asks as `requestCrawl` does, once however often it runs, at
// most six sources a run, and nothing for a tenant whose reading job would not run.
import { newId } from '@erp/db/id';
import { closeConnections, scratchQueue, withConn } from '@erp/db/testing';
import { configureJobs, registeredSchedules, runJob, runSchedules, syncSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { removePublicPage } from '../../src/knowledge/public-pages.ts';
import {
  KNOWLEDGE_REFRESH_JOB,
  MAX_REFRESHED,
  runKnowledgeRefresh,
  waitHours,
} from '../../src/knowledge/refresh.ts';
import { readSource } from '../../src/knowledge/sources.ts';
import {
  auditOf,
  closeSites,
  eventCount,
  jobContext,
  page,
  read,
  readingTenant,
  serve,
  setSource,
  slice,
  website,
} from './reading-support.ts';
import { asMigrator, type KnowledgeTenant } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
beforeAll(() => registerServerJobs());
afterEach(closeSites);
afterAll(async () => {
  resetJobs();
  configureJobs({});
  await closeJobsHarness();
  await closeConnections();
  vi.resetModules();
});

const refresh = (t: KnowledgeTenant) =>
  runKnowledgeRefresh(jobContext(t, KNOWLEDGE_REFRESH_JOB, null));
const asked = (t: KnowledgeTenant) => eventCount(t, 'job.knowledge.crawl');
const DAY = 24;

/** The tenant's website as a reading `hours` ago left it. */
async function readBefore(t: KnowledgeTenant, hours: number, set = ''): Promise<string> {
  await serve({});
  const id = await website(t);
  await setSource(
    t,
    id,
    `status = 'ready', last_crawl_at = now() - make_interval(hours => $3::int),
     crawl_started_at = now() - make_interval(hours => $3::int)`,
    [hours],
  );
  if (set !== '') await setSource(t, id, set);
  return id;
}

/** Public pages of the tenant, confirmed and read `hours` ago; `set` overrules a column. */
async function publicPages(t: KnowledgeTenant, count: number, hours: number, set = '') {
  const ids = Array.from({ length: count }, () => newId());
  for (const id of ids) {
    await asMigrator(
      t,
      `insert into tenant.knowledge_sources (tenant_id, id, kind, url, host, status, found_by,
         confirmed_at, last_crawl_at, crawl_started_at)
       values ($1::uuid, $2::uuid, 'public_page', $3, 'places.example.org', 'ready', 'tenant',
         now(), now() - make_interval(hours => $4::int), now() - make_interval(hours => $4::int))`,
      [id, `https://places.example.org/${id}`, hours],
    );
    if (set !== '') await setSource(t, id, set);
  }
  return ids;
}

describe('the wait of a tenant', () => {
  it('is the same each time, and spreads 1,000 tenants over the 72 hours', () => {
    const ids = Array.from({ length: 1_000 }, () => newId());
    const hours = ids.map(waitHours);
    expect(ids.map(waitHours)).toEqual(hours);
    expect(hours.every((h) => Number.isInteger(h) && h >= 0 && h <= 71)).toBe(true);
    const perHour = new Map<number, number>();
    for (const h of hours) perHour.set(h, (perHour.get(h) ?? 0) + 1);
    expect(perHour.size).toBeGreaterThanOrEqual(60);
    expect(Math.max(...perHour.values())).toBeLessThanOrEqual(40);
    // The first bytes of the hash as a number: fixed, so no deploy moves everybody.
    expect(waitHours('01900000-0000-7000-8000-000000000001')).toBe(71);
  });

  it('comes on top of the 30 days, for each of two tenants its own', async () => {
    let [a, b] = [await readingTenant(), await readingTenant()];
    while (waitHours(b.tenantId) === waitHours(a.tenantId)) b = await readingTenant();
    if (waitHours(a.tenantId) > waitHours(b.tenantId)) [a, b] = [b, a];
    const between = 30 * DAY + waitHours(b.tenantId);
    await readBefore(a, between);
    const later = await readBefore(b, between - 1);
    await Promise.all([refresh(a), refresh(b)]);
    expect([await asked(a), await asked(b)]).toEqual([2, 1]);
    await setSource(b, later, 'last_crawl_at = now() - make_interval(hours => $3::int)', [
      between + 1,
    ]);
    await refresh(b);
    expect(await asked(b)).toBe(2);
  });
});

describe('a confirmed source', () => {
  const always = 34 * DAY;
  // [name, hours since the last reading, further columns, asked for]
  it.each([
    ['read 29 days ago', 29 * DAY, '', false],
    ['read 30 days and the longest wait ago', 30 * DAY + 72, '', true],
    ['not confirmed', always, 'confirmed_at = null', false],
    ['queued just now', always, `status = 'queued', crawl_started_at = now()`, false],
    [
      'being read for 29 minutes',
      always,
      `status = 'crawling', crawl_started_at = now() - interval '29 minutes'`,
      false,
    ],
    [
      'whose reading died 31 minutes after it began',
      always,
      `status = 'crawling', crawl_started_at = now() - interval '31 minutes'`,
      true,
    ],
    ['that failed 3 days ago', 3 * DAY, `status = 'failed', last_error_code = 'timeout'`, false],
    ['that failed 8 days ago', 8 * DAY, `status = 'failed', last_error_code = 'timeout'`, true],
    [
      'whose first reading failed for good 8 days ago, before failures kept their time',
      8 * DAY,
      `status = 'failed', last_error_code = 'knowledge_crawl_failed', last_crawl_at = null`,
      true,
    ],
    [
      'whose first reading was asked for 3 days ago and never ran',
      3 * DAY,
      `status = 'queued', last_crawl_at = null`,
      false,
    ],
    ...[
      'own_site',
      'knowledge_confirm_own',
      'knowledge_network_refused',
      'knowledge_own_website',
      'knowledge_url_refused',
    ].map(
      (code) =>
        [
          `closed as ${code}`,
          always,
          `status = 'failed', last_error_code = '${code}'`,
          false,
        ] as const,
    ),
  ] as const)('%s', async (_name, hours, set, due) => {
    const t = await readingTenant();
    const id = await readBefore(t, hours, set);
    const before = await readSource(t.db, id);
    await refresh(t);
    expect(await asked(t)).toBe(due ? 2 : 1);
    if (due) {
      expect(await readSource(t.db, id)).toMatchObject({ status: 'queued', lastErrorCode: null });
    } else expect(await readSource(t.db, id)).toEqual(before);
  });

  it('is asked for again only 7 days after its first reading failed for good', async () => {
    const t = await readingTenant();
    await serve({});
    const id = await website(t);
    // The last attempt closes the source first; then its reading breaks off.
    setEgressForTests({
      check: () => ({ ok: true, host: 'x' }),
      request: async () => {
        throw new Error('socket closed');
      },
    });
    await expect(slice(t, id, {}, true)).rejects.toThrow('socket closed');
    expect(await readSource(t.db, id)).toMatchObject({
      status: 'failed',
      lastErrorCode: 'knowledge_crawl_failed',
      lastCrawlAt: expect.any(Date),
    });
    await refresh(t);
    expect(await asked(t)).toBe(1);
    await setSource(t, id, `last_crawl_at = last_crawl_at - interval '8 days'`);
    await refresh(t);
    expect(await asked(t)).toBe(2);
  });

  it('may be a public page; one taken off the list or only proposed is left alone', async () => {
    const t = await readingTenant();
    const [due] = await publicPages(t, 1, 34 * DAY);
    await publicPages(t, 1, 34 * DAY, 'confirmed_at = null');
    await publicPages(t, 1, 34 * DAY, 'declined_at = now()');
    await refresh(t);
    const events = await asMigrator<{ payload: unknown }>(
      t,
      `select payload from tenant.outbox
        where tenant_id = $1::uuid and topic = 'job.knowledge.crawl'`,
    );
    expect(events).toEqual([{ payload: { sourceId: due } }]);
  });

  it('that a person takes off the list just then is not asked for', async () => {
    const t = await readingTenant();
    const [id] = (await publicPages(t, 1, 34 * DAY)) as [string];
    const real = t.db.read.bind(t.db);
    vi.spyOn(t.db, 'read').mockImplementationOnce(async (work) => {
      const seen = await real(work);
      await removePublicPage(t.db, t.actor(), { id, expectedVersion: 1 });
      return seen;
    });
    await refresh(t);
    vi.restoreAllMocks();
    expect(await asked(t)).toBe(0);
    expect(await readSource(t.db, id, { kind: 'public_page' })).toMatchObject({
      status: 'idle',
      confirmedAt: null,
    });
  });

  it('is one of six a run at most, the website first', async () => {
    const t = await readingTenant();
    const id = await readBefore(t, 34 * DAY);
    await publicPages(t, 7, 35 * DAY);
    await refresh(t);
    expect(MAX_REFRESHED).toBe(6);
    expect(await asked(t)).toBe(1 + 6);
    expect(await readSource(t.db, id)).toMatchObject({ status: 'queued' });
    await refresh(t);
    expect(await asked(t)).toBe(1 + 8);
  });

  it('is asked for once by two runs at the same time, as the system, and the job reads it', async () => {
    const t = await readingTenant();
    const id = await readBefore(t, 34 * DAY);
    await Promise.all([refresh(t), refresh(t), refresh(t)]);
    await refresh(t);
    expect(await asked(t)).toBe(2);
    const requests = await asMigrator<{ actor: string | null; detail: unknown }>(
      t,
      `select actor_user_id::text as actor, detail from tenant.audit_log
        where tenant_id = $1::uuid and action = 'knowledge.source.crawl'`,
    );
    expect(requests).toEqual([{ actor: null, detail: { status: 'queued' } }]);
    await closeSites();
    await serve({ '/': page(['We lay roofs.']) });
    await read(t, id);
    expect(await readSource(t.db, id)).toMatchObject({ status: 'ready', pagesFound: 1 });
    await refresh(t);
    expect(await asked(t)).toBe(2);
  });
});

describe('a tenant whose readings do not run', () => {
  it('without knowledge.crawl is asked for nothing and leaves no trace', async () => {
    const t = await readingTenant();
    const id = await readBefore(t, 34 * DAY);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_overrides set features = features - 'knowledge.crawl'
          where tenant_id = $1::uuid`,
        [t.tenantId],
      ),
    );
    const before = await readSource(t.db, id);
    await refresh(t);
    expect(await asked(t)).toBe(1);
    expect(await readSource(t.db, id)).toEqual(before);
    expect(await auditOf(t, 'knowledge.source.crawl')).toEqual([]);
  });

  /** How many jobs the hourly schedule queues for the tenant, and what became of them. */
  async function scheduled(t: KnowledgeTenant): Promise<string[]> {
    const { queue, drop } = await scratchQueue();
    const only = { scheduleNames: [KNOWLEDGE_REFRESH_JOB] };
    await syncSchedules(queue, only);
    await withConn('dispatch', 'tenant', (c) =>
      c.query(
        `update jobs.schedules set next_run_at = now() - interval '1 second' where name = $1`,
        [KNOWLEDGE_REFRESH_JOB],
      ),
    );
    await runSchedules(queue, { ...only, tenantIds: [t.tenantId] });
    const out: string[] = [];
    for (const job of await queue.fetch('bulk', { tenantIds: [t.tenantId] })) {
      out.push(await runJob(job, { queue, role: 'client' }));
    }
    await drop();
    return out;
  }

  it('the schedule comes every hour, and only where the feature is on and the account is open', async () => {
    const schedule = registeredSchedules().find(({ name }) => name === KNOWLEDGE_REFRESH_JOB);
    expect(schedule).toMatchObject({
      everySeconds: 3_600,
      job: { queue: 'bulk', feature: 'knowledge.profile' },
    });
    const [on, off, unpaid] = [
      await readingTenant(),
      await readingTenant([]),
      await readingTenant(),
    ];
    for (const t of [on, off, unpaid]) await readBefore(t, 34 * DAY);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since)
         values ($1::uuid, now() - interval '20 days')
         on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
        [unpaid.tenantId],
      ),
    );
    expect(await scheduled(on)).toEqual(['done']);
    expect(await scheduled(off)).toEqual([]);
    expect(await scheduled(unpaid)).toEqual([]);
    expect([await asked(on), await asked(off), await asked(unpaid)]).toEqual([2, 1, 1]);
  }, 60_000);

  it('at a limit of 0 public pages only the website is asked for', async () => {
    const t = await readingTenant();
    const id = await readBefore(t, 34 * DAY);
    await publicPages(t, 2, 34 * DAY);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_overrides set limits = $2::jsonb where tenant_id = $1::uuid`,
        [t.tenantId, { 'knowledge.public_pages': 0 }],
      ),
    );
    await refresh(t);
    expect(await asked(t)).toBe(2);
    expect(await readSource(t.db, id)).toMatchObject({ status: 'queued' });
  });
});
