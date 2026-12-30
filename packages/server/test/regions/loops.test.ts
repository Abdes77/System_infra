// The loops over tenants of the client's scheduled work (docs/design/part-31.md 2.19, Q31.44): the
// EU's deployment (`APP_REGION` unset) and the North American one (`na`, which serves `na` and
// `ca`) share one platform database; each visits only the tenants it serves and keeps positions of
// its own. The file has databases of its own (`twoRegions`: each tenant lies in a database of its
// region), so every tenant, notice and cursor in it is planted here, and a sweep of the file claims
// no other file's notices. Deployments are played by their variables; two "processes" of one are
// two memories.
import { getTenantDb, OUTBOX_SOURCE, platformApi, setDbRole, sweepLocalTenants } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../db/test/regions/two-regions.ts';
import {
  BILLING_ADVANCE_CURSOR,
  billingAdvanceJob,
  billingAdvanceMemory,
  runBillingAdvance,
} from '../../src/billing/advance-job.ts';
import { type Budget, type CronJob, jobs } from '../../src/cron.ts';
import { FEED_EXPIRE_CURSOR, feedExpireJob, feedExpireMemory } from '../../src/feed/expire-job.ts';
import {
  HOSTING_NOTICE_CURSOR,
  hostingNoticeMemory,
  hostingNoticeSweepJob,
} from '../../src/hosting/notice-sweep.ts';
import { BILLING_NOTICE_TOPIC } from '../../src/jobs/billing-notice.ts';
import { CRON_CURSOR, type CronRouteOptions, cronRoute } from '../../src/routes/cron.ts';
import { testApp } from '../../src/testing.ts';
import { sweepUsage } from '../../src/usage-sweep.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** `undefined`: `APP_REGION` is unset, the EU's deployment. */
type Deployment = 'na' | undefined;
const SECRET = 'loops-secret-for-tests';
const FULL: Budget = { remainingMs: () => 20_000, expired: () => false };
const T0 = Date.parse('2026-12-23T10:00:00.000Z');

let db: TwoRegions;
const platformSql = <T extends object = Record<string, unknown>>(
  text: string,
  params?: unknown[],
): Promise<T[]> => db.sql<T>('platform', text, params);
/** The active tenants each deployment serves, in id order. */
let eu: string[];
let na: string[];
const servedBy = (region: Deployment): string[] => (region === 'na' ? na : eu);

beforeAll(async () => {
  db = await twoRegions();
  deploy(undefined);
  const made: { region: string; id: string }[] = [];
  // Mixed, so in id order the tenants of one region lie between those of the other.
  for (const region of ['eu', 'na', 'eu', 'ca', 'na', 'eu'] as const)
    made.push(await tenant(region));
  // Closed ones of each are visited by nobody.
  for (const region of ['eu', 'na'] as const) await tenant(region, 'closed');
  eu = made.filter((t) => t.region === 'eu').map((t) => t.id);
  na = made.filter((t) => t.region !== 'eu').map((t) => t.id);
  eu.sort();
  na.sort();
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  vi.unstubAllEnvs();
  await db?.drop();
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', SECRET);
  deploy(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function tenant(region: 'eu' | 'na' | 'ca', status: 'active' | 'closed' = 'active') {
  const { tenantId: id } = await db.createTenant(region);
  if (status === 'closed') {
    await platformSql(
      `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
      [id],
    );
  }
  return { region, id };
}

/** This process is `region`'s deployment from here on. */
function deploy(region: string | undefined): void {
  const vars = db.stubWithHelpers(region === 'na' ? 'na' : 'eu');
  for (const [name, value] of Object.entries({ ...vars, APP_REGION: region })) {
    vi.stubEnv(name, value);
  }
}

/** The stored cursors whose name starts with `name`. */
async function cursors(name: string): Promise<Record<string, string>> {
  const rows = await platformSql<{ name: string; cursor: string }>(
    'select name, cursor from platform.job_cursors where left(name, length($1)) = $1 order by name',
    [name],
  );
  return Object.fromEntries(rows.map((r) => [r.name, r.cursor]));
}

/** One call of the scheduled route in `region`'s deployment; the tenants it visited. */
async function cron(region: string | undefined, options: CronRouteOptions = {}) {
  deploy(region);
  const visits: string[] = [];
  const record: CronJob = { name: 'record', run: async (id) => void visits.push(id) };
  const app = testApp({
    routes: [cronRoute({ drain: false, now: () => 0, jobs: [record], ...options })],
  });
  const res = await app.fetch(
    new Request('https://app.erp.test/api/internal/cron', {
      method: 'POST',
      headers: { 'x-cron-secret': SECRET },
    }),
  );
  const body = res.status === 200 ? ((await res.json()) as { done: boolean }) : null;
  return { status: res.status, done: body?.done, visits };
}

describe('the scheduled route', () => {
  it('visits exactly the active tenants its deployment serves, once each', async () => {
    for (const region of [undefined, 'na', undefined] as const) {
      const run = await cron(region);
      expect(run).toEqual({ status: 200, done: true, visits: servedBy(region) });
    }
    // An empty value and the EU's own name are the EU's deployment too.
    for (const name of ['', 'eu']) {
      vi.stubEnv('APP_REGION', name);
      expect(await sweepLocalTenants(null, 100)).toEqual(eu);
    }
  });

  it('two deployments in turn do not move each other’s cursor', async () => {
    const cursor = `loops.${newId()}`;
    // No budget: a call visits one tenant and stops.
    const step = (region: Deployment) => cron(region, { cursor, budgetMs: 0 });
    for (let i = 0; i < 3; i++) {
      expect((await step(undefined)).visits).toEqual([eu[i]]);
      expect((await step('na')).visits).toEqual([na[i]]);
      expect(await cursors(cursor)).toEqual({ [cursor]: eu[i], [`${cursor}.na`]: na[i] });
    }
    // One walk ends and starts again; the other stays where it was.
    expect(await step(undefined)).toMatchObject({ done: true, visits: [] });
    expect(await cursors(cursor)).toEqual({ [cursor]: '', [`${cursor}.na`]: na[2] });
    expect((await step(undefined)).visits).toEqual([eu[0]]);
  });

  it('keeps the cursor of the EU under its old name', async () => {
    await cron(undefined, { budgetMs: 0 });
    await cron('na', { budgetMs: 0 });
    expect(await cursors(CRON_CURSOR)).toEqual({ 'cron.sweep': eu[0], 'cron.sweep.na': na[0] });
  });
});

describe('the scheduled route of a deployment whose APP_REGION is unfit', () => {
  it('answers 503, visits nobody and stores no cursor, so the value reaches no table', async () => {
    const cursor = `loops.${newId()}`;
    for (const value of ['ca', 'postgres://u:secret@h/db']) {
      expect(await cron(value, { cursor })).toEqual({ status: 503, done: undefined, visits: [] });
    }
    expect(await cursors(cursor)).toEqual({});
  });
});

describe('the usage sweep', () => {
  it('measures only the tenants its deployment serves', async () => {
    const at = new Date('2031-05-06T10:00:00Z');
    const swept = async () =>
      Object.entries(await cursors('usage.sweep:'))
        .filter(([, day]) => day === '2031-05-06')
        .map(([name]) => name.slice('usage.sweep:'.length))
        .sort();
    const run = (region: Deployment) => {
      deploy(region);
      return sweepUsage(FULL, { now: () => at, schemaOf: async () => ({ types: [] }) });
    };
    expect(await run('na')).toEqual({ swept: na.length, done: true });
    expect(await swept()).toEqual(na);
    expect(await run(undefined)).toEqual({ swept: eu.length, done: true });
    expect(await swept()).toEqual([...eu, ...na].sort());
  });
});

describe('the billing sweep', () => {
  const notices = (ids: string[]) =>
    platformSql(
      `select tenant_id::text as tenant, attempts from platform.billing_notices
        where tenant_id = any($1::uuid[]) and sent_at is null order by 1`,
      [ids],
    );
  /** The tenants whose notice was handed on: each has the one event that mails it. */
  const handedOn = async () => {
    const out: string[] = [];
    for (const id of [...eu, ...na].sort()) {
      // As the admin, which reads the tenants of both regions.
      const rows = await getTenantDb(id, 'admin').read((tx) =>
        tx.query(`select 1 from ${OUTBOX_SOURCE} o where tenant_id = $1::uuid and topic = $2`, [
          id,
          BILLING_NOTICE_TOPIC,
        ]),
      );
      out.push(...rows.map(() => id));
    }
    return out;
  };
  /** One run of a process of `region` that remembers nothing, `minutes` after the first. */
  const sweep = async (region: Deployment, minutes = 0) => {
    deploy(region);
    const at = new Date(T0 + minutes * 60_000);
    const result = await runBillingAdvance(FULL, {
      now: () => at,
      memory: billingAdvanceMemory(),
    });
    return (
      result && {
        claimed: result.claimed.map((n) => n.tenantId).sort(),
        handled: result.handled,
        failed: result.failed,
      }
    );
  };

  it('hands on only its region’s notices; the other region’s stay claimable, and its run is not held back', async () => {
    const all = [...eu, ...na].sort();
    for (const id of all) {
      await platformSql(
        `insert into platform.tenant_billing (tenant_id, past_due_since) values ($1::uuid, now())
         on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
        [id],
      );
    }
    expect(await sweep(undefined)).toEqual({ claimed: eu, handled: eu.length, failed: 0 });
    expect(await handedOn()).toEqual(eu);
    expect(await notices(na), 'the EU does not touch them').toEqual([]);

    // Within the ten minutes: another process of the EU rests, the other deployment runs.
    expect(await sweep(undefined, 1)).toBeNull();
    expect(await sweep('na', 1)).toEqual({ claimed: na, handled: na.length, failed: 0 });
    expect(await sweep('na', 2)).toBeNull();
    expect(await handedOn()).toEqual(all);
    expect(await notices(all)).toEqual(all.map((id) => ({ tenant: id, attempts: 1 })));
    expect(await cursors(BILLING_ADVANCE_CURSOR)).toEqual({
      'billing.advance': new Date(T0).toISOString(),
      'billing.advance.na': new Date(T0 + 60_000).toISOString(),
    });
    // The next turn of each has nothing left.
    for (const region of [undefined, 'na'] as const) {
      expect(await sweep(region, 20)).toEqual({ claimed: [], handled: 0, failed: 0 });
    }
  });
});

describe('a region without an active tenant', () => {
  const setStatus = (ids: string[], status: 'active' | 'closed') =>
    platformSql(
      `update platform.tenants
          set status = $2, closed_at = case when $2 = 'closed' then now() end
        where id = any($1::uuid[])`,
      [`{${ids.join(',')}}`, status],
    );

  it('still hands on the notice of a closed one', async () => {
    const last = na[0] as string;
    await platformSql(
      `insert into platform.tenant_billing (tenant_id, trial_ends_at)
       values ($1::uuid, now() - interval '60 days')
       on conflict (tenant_id) do update
         set trial_ends_at = excluded.trial_ends_at, past_due_since = null`,
      [last],
    );
    const closedNotice = () =>
      platformSql(
        `select sent_at from platform.billing_notices
          where tenant_id = $1::uuid and kind = 'closed'`,
        [last],
      );
    await setStatus(na, 'closed');
    try {
      const billing = billingAdvanceJob({
        now: () => new Date(T0 + 24 * 60 * 60_000),
        memory: billingAdvanceMemory(),
      });
      const visits: string[] = [];
      const perTenant: CronJob = { name: 'tenants', run: async (id) => void visits.push(id) };
      expect((await cron('na', { jobs: [perTenant, billing] })).status).toBe(200);
      // A job of a tenant's own is not run without one.
      expect(visits).toEqual([]);
      expect(await closedNotice()).toEqual([{ sent_at: expect.any(Date) }]);
    } finally {
      await setStatus(na, 'active');
    }
  });

  it('runs exactly the jobs that belong to the deployment, once, and reports one that fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const own = jobs.filter((job) => job.perDeployment).map((job) => job.name);
    expect(own).toEqual([
      'billing-advance',
      'billing-meter',
      'door-clean',
      'feed-expire',
      'ads-managers',
      'hosting-notice',
      'money-rates-fetch',
    ]);
    const ran: string[] = [];
    const played = jobs.map((job) => ({
      ...job,
      run: async (id: string) => {
        ran.push(`${job.name}:${id}`);
        if (job.name === 'money-rates-fetch') throw new Error('no rates');
      },
    }));
    const reported: string[] = [];
    await setStatus(na, 'closed');
    try {
      const run = { jobs: played, report: (e: unknown) => void reported.push(String(e)) };
      expect((await cron('na', run)).done).toBe(true);
    } finally {
      await setStatus(na, 'active');
    }
    expect(ran).toEqual(own.map((name) => `${name}:`));
    expect(error.mock.calls.map(([line]) => line)).toEqual([
      'cron: job money-rates-fetch failed for the deployment',
    ]);
    expect(reported.join()).toContain(
      'cron job money-rates-fetch failed (error) for the deployment',
    );
    // With a tenant to visit they run for it, as before, and not once more.
    ran.length = 0;
    await cron('na', { jobs: played, cursor: `loops.${newId()}`, budgetMs: 0 });
    expect(ran).toEqual(jobs.map((job) => `${job.name}:${na[0]}`));
  });
});

describe('the expiry of the change feed', () => {
  it('the cursor of one region does not hold back the other', async () => {
    const expired: string[] = [];
    const run = async (region: Deployment, minutes: number) => {
      deploy(region);
      await feedExpireJob({
        now: () => new Date(T0 + minutes * 60_000),
        memory: feedExpireMemory(),
        databaseIds: () => [region ?? 'eu'],
        expireFeed: async (id) => void expired.push(id),
      }).run(newId(), FULL);
    };
    await run(undefined, 0);
    await run('na', 1);
    expect(expired).toEqual(['eu', 'na']);
    // Another process of either within its ten minutes does nothing.
    await run(undefined, 9);
    await run('na', 10);
    expect(expired).toEqual(['eu', 'na']);
    await run(undefined, 10);
    await run('na', 11);
    expect(expired).toEqual(['eu', 'na', 'eu', 'na']);
    expect(await cursors(FEED_EXPIRE_CURSOR)).toEqual({
      'feed.expire': new Date(T0 + 10 * 60_000).toISOString(),
      'feed.expire.na': new Date(T0 + 11 * 60_000).toISOString(),
    });
  });
});

describe('the notices of moves', () => {
  it('each region tells the tenants it serves, and passes the others by without a word', async () => {
    const windowAt = new Date(T0 + 60 * 60 * 60_000);
    const due = [eu[0], na[0]].map((id) => {
      return { id: newId(), tenantId: id as string, windowAt, expectedMinutes: null };
    });
    const told = async (region: Deployment, minutes: number) => {
      deploy(region);
      const sent: string[] = [];
      const lines: string[] = [];
      await hostingNoticeSweepJob({
        now: () => new Date(T0 + minutes * 60_000),
        memory: hostingNoticeMemory(),
        platform: {
          ...platformApi(),
          // Both, as if they had changed their region since the list was read.
          tenant_moves_due_notices_region: async () => due,
          tenant_move_notice_sent: async (id) => void sent.push(id),
        },
        log: (line) => void lines.push(line),
      }).run(newId(), FULL);
      return { sent, lines };
    };
    expect(await told(undefined, 0)).toEqual({ sent: [due[0]?.id], lines: [] });
    // Its own cursor: the run of the other region at the same moment does not hold it back.
    expect(await told('na', 0)).toEqual({ sent: [due[1]?.id], lines: [] });
    expect(await cursors(HOSTING_NOTICE_CURSOR)).toEqual({
      'hosting.notice': new Date(T0).toISOString(),
      'hosting.notice.na': new Date(T0).toISOString(),
    });
  });
});

describe('sweepLocalTenants', () => {
  it('as the admin role, named or the process’s, answers the tenants of every region', async () => {
    const all = [...eu, ...na].sort();
    deploy('na');
    expect(await sweepLocalTenants(null, 100, { role: 'admin' })).toEqual(all);
    setDbRole('admin');
    try {
      expect(await sweepLocalTenants(null, 100)).toEqual(all);
      expect(await sweepLocalTenants(null, 100, { role: 'client' })).toEqual(na);
    } finally {
      setDbRole('client');
    }
    expect(await sweepLocalTenants(null, 100)).toEqual(na);
  });

  it('pages after an id, takes the region of `env`, and refuses a limit of 0', async () => {
    const env = db.env('na');
    expect(await sweepLocalTenants(null, 2, { env })).toEqual(na.slice(0, 2));
    expect(await sweepLocalTenants(na[1] as string, 2, { env })).toEqual(na.slice(2));
    expect(await sweepLocalTenants(null, 2)).toEqual(eu.slice(0, 2));
    await expect(sweepLocalTenants(null, 0)).rejects.toMatchObject({ code: 'INVALID_LIMIT' });
  });

  it('before the migration the EU’s deployment visits every tenant, with one log line per process; a regional one fails', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const all = [...eu, ...na].sort();
    const cursor = `loops.${newId()}`;
    const signature = '(text, uuid, integer)';
    const name = 'platform_api.sweep_region_tenants';
    await platformSql(`alter function ${name}${signature} rename to sweep_region_tenants_later`);
    try {
      expect((await cron(undefined, { cursor })).visits).toEqual(all);
      expect(await sweepLocalTenants(null, 2)).toEqual(all.slice(0, 2));
      expect(await sweepLocalTenants(all[1] as string, 100)).toEqual(all.slice(2));
      expect(warned.mock.calls.flat().filter((l) => String(l).includes('region.'))).toEqual([
        expect.stringMatching(
          /^region\.sweep_fallback platform_api\.sweep_region_tenants is missing/,
        ),
      ]);

      deploy('na');
      await expect(sweepLocalTenants(null, 100)).rejects.toMatchObject({ code: '42883' });
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const failed = await cron('na', { cursor });
      expect(failed.status).toBe(500);
      expect(failed.visits).toEqual([]);
      // Staff code does not use the function.
      expect(await sweepLocalTenants(null, 100, { role: 'admin' })).toEqual(all);
    } finally {
      await platformSql(`alter function ${name}_later${signature} rename to sweep_region_tenants`);
    }
    deploy(undefined);
    expect(await sweepLocalTenants(null, 100), 'once the migration ran').toEqual(eu);
  });

  it('any other error stands, and visits nobody', async () => {
    const api = platformApi();
    const sweep_tenants = vi.fn(api.sweep_tenants);
    const lost = Object.assign(new Error('connection lost'), { code: '57P01' });
    const failing = { sweep_tenants, sweep_region_tenants: () => Promise.reject(lost) };
    await expect(sweepLocalTenants(null, 10, { api: failing })).rejects.toBe(lost);
    expect(sweep_tenants).not.toHaveBeenCalled();
  });
});
