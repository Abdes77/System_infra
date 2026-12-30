// T06CS03: the cap on database work per tenant on the request path and in the job runner (design
// part 6, 2.9 and 2.10). The request path sets the tenant's cap once its state is known; a refusal
// of the cap, in the access loading or in a handler, answers `429 TENANT_BUSY` with
// `retryAfterSeconds` and `Retry-After` and is never reported; what the cap counted in observe is
// added as `over.db.concurrent`. A job run sets the cap from the tenant's limits, the hook after the
// run writes `over.db.concurrent`, and a run refused by the cap is queued again without using an
// attempt. The wait is shortened with the test seam, so nothing here waits 2 seconds.
import {
  getTenantDb,
  setTenantWorkLimit,
  TenantBusyError,
  tenantWorkInUse,
  type UsageItem,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue, QueueJob, QueueJobData } from '@erp/db/queue';
import { setTenantWorkWaitMs, withConn } from '@erp/db/testing';
import { configureJobs, defineJob, runJob } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { impl } from '../../src/procedures/base.ts';
import { procedures } from '../../src/procedures/index.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  resetJobs();
  configureJobs({});
});

const WAIT_MS = 100;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

beforeEach(() => {
  setTenantWorkWaitMs(WAIT_MS);
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  setTenantWorkWaitMs(null);
  vi.restoreAllMocks();
});

/** A tenant with these limits laid over its plan's, before its first request. */
async function tenantWith(limits: Record<string, number>) {
  const email = `${unique('member')}@example.test`;
  const tenant = await seedTenant({ subdomain: unique('t'), plan: 'standard', users: [email] });
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
      [tenant.tenantId, JSON.stringify(limits)],
    ),
  );
  return { tenant, email };
}

const post = (host: string, path: string, cookie?: string): Request =>
  new Request(`https://${host}/api/rpc/${path}`, {
    method: 'POST',
    headers: {
      origin: `https://${host}`,
      'content-type': 'application/json',
      ...(cookie ? { cookie } : {}),
    },
    body: '{}',
  });

/** A transaction of the tenant that holds its place until `release()`. */
async function hold(tenantId: string) {
  let release: () => void = () => {};
  const until = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started: () => void = () => {};
  const running = new Promise<void>((resolve) => {
    started = resolve;
  });
  const done = getTenantDb(tenantId).read(async () => {
    started();
    await until;
  });
  await running;
  return { release, done };
}

/** `me.get` replaced by a handler that runs two transactions of its tenant at once. */
function twoAtOnce() {
  return {
    ...procedures,
    me: {
      ...procedures.me,
      get: impl.me.get.handler(async ({ context, errors }) => {
        const db = context.db;
        if (!db) throw errors.NOT_FOUND();
        await Promise.all([db.read(() => sleep(WAIT_MS * 3)), db.read(async () => 1)]);
        throw errors.NOT_FOUND();
      }),
    },
  };
}

async function busyBody(res: Response) {
  const body = (await res.json()) as { json: { code: string; status: number; data: unknown } };
  return body.json;
}

describe('the cap on database work on the request path', () => {
  it('a cap hit while the access is loaded answers 429 TENANT_BUSY, not 500, and is not reported', async () => {
    const { tenant, email } = await tenantWith({ 'db.concurrent': 1, 'limits.enforce': 1 });
    const report = vi.fn();
    const app = testApp({ reportError: report });
    const session = await signInAs(email, tenant.host);
    setTenantWorkLimit(tenant.tenantId, { max: 1, enforce: true });
    const held = await hold(tenant.tenantId);
    const res = await app.fetch(post(tenant.host, 'me/get', session.cookie));
    held.release();
    await held.done;
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('1');
    expect(res.headers.get('RateLimit-Limit')).not.toBeNull();
    expect(await busyBody(res)).toEqual({
      defined: true,
      code: 'TENANT_BUSY',
      status: 429,
      message: 'The workspace is busy',
      data: { retryAfterSeconds: 1 },
    });
    expect(report).not.toHaveBeenCalled();
    expect(tenantWorkInUse(tenant.tenantId)).toBe(0);
    // Once the place is free the same request is answered.
    expect((await app.fetch(post(tenant.host, 'me/get', session.cookie))).status).toBe(200);
  });

  it('a cap hit inside a handler answers 429 TENANT_BUSY with Retry-After and is not reported', async () => {
    const { tenant, email } = await tenantWith({ 'db.concurrent': 1, 'limits.enforce': 1 });
    const report = vi.fn();
    const app = testApp({ reportError: report, router: twoAtOnce() as never });
    const session = await signInAs(email, tenant.host);
    const res = await app.fetch(post(tenant.host, 'me/get', session.cookie));
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('1');
    const body = await busyBody(res);
    expect(body).toMatchObject({
      code: 'TENANT_BUSY',
      status: 429,
      data: { retryAfterSeconds: 1 },
    });
    expect(report).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(tenantWorkInUse(tenant.tenantId)).toBe(0));
  });

  it('observe: nothing waits and over.db.concurrent is added to the request usage', async () => {
    const { tenant, email } = await tenantWith({ 'db.concurrent': 1, 'limits.enforce': 0 });
    vi.stubEnv('LIMITS_ENFORCE', '1');
    const batches: UsageItem[][] = [];
    const report = vi.fn();
    const app = testApp({
      reportError: report,
      router: twoAtOnce() as never,
      usage: async (b) => void batches.push(b),
    });
    const session = await signInAs(email, tenant.host);
    const res = await app.fetch(post(tenant.host, 'me/get', session.cookie));
    vi.unstubAllEnvs();
    // The handler's own answer: both transactions ran.
    expect(res.status).toBe(404);
    const over = batches
      .flat()
      .filter((item) => item.metric === 'over.db.concurrent')
      .map((item) => [item.tenantId, item.value]);
    expect(over).toEqual([[tenant.tenantId, 1]]);
    expect(report).not.toHaveBeenCalled();
  });
});

describe('the cap on database work outside /api/rpc', () => {
  it('a route that runs into the cap answers 429 TENANT_BUSY, and the app reports nothing', async () => {
    const report = vi.fn();
    const app = testApp({
      reportError: report,
      routes: [
        {
          name: 'busy',
          stage: 'open',
          mount: (a) =>
            a.get('/api/busy', () => {
              throw new TenantBusyError();
            }),
        },
      ],
    });
    const res = await app.fetch(new Request('https://x.erp.test/api/busy'));
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('1');
    expect(await busyBody(res)).toMatchObject({
      code: 'TENANT_BUSY',
      data: { retryAfterSeconds: 1 },
    });
    expect(report).not.toHaveBeenCalled();
  });
});

describe('the cap on database work in the job runner', () => {
  const sent: { queue: string; data: QueueJobData; options: unknown }[] = [];
  const completed: string[] = [];
  const failed: string[] = [];
  const queue = {
    databaseId: 'main',
    send: async (name: string, data: QueueJobData, options?: unknown) => {
      sent.push({ queue: name, data, options });
      return newId();
    },
    complete: async (_name: string, id: string) => {
      completed.push(id);
      return true;
    },
    fail: async (_name: string, id: string) => {
      failed.push(id);
      return true;
    },
  } as unknown as Queue;
  const fetchedOf = (job: string, tenantId: string): QueueJob => ({
    id: newId(),
    queue: 'bulk',
    data: { v: 1, job, tenantId, ref: null, n: 0 },
    attempt: 1,
    lastAttempt: false,
    createdOn: new Date(),
  });
  const twoReads = defineJob({
    name: `tenantbusy.two.${newId().replaceAll('-', '')}`,
    queue: 'bulk',
    feature: 'core',
    handler: async (ctx) => {
      await Promise.all([ctx.db.read(() => sleep(WAIT_MS * 3)), ctx.db.read(async () => 1)]);
    },
  });

  beforeAll(() => {
    registerServerJobs();
  });
  beforeEach(() => {
    sent.length = 0;
    completed.length = 0;
    failed.length = 0;
  });

  const overRows = (tenantId: string) =>
    withConn('migrator', 'platform', (c) =>
      c.query<{ metric: string; value: number }>(
        `select metric, value::int as value from platform.usage_daily
          where tenant_id = $1 and metric like 'over.%'`,
        [tenantId],
      ),
    );

  it('a run sets the cap from the tenant limits and the hook writes over.db.concurrent', async () => {
    const { tenant } = await tenantWith({ 'db.concurrent': 1, 'limits.enforce': 0 });
    // Not the tenant's limits: only the run's own setting makes the second read count.
    setTenantWorkLimit(tenant.tenantId, { max: 4, enforce: true });
    const fetched = fetchedOf(twoReads.name, tenant.tenantId);
    expect(await runJob(fetched, { queue })).toBe('done');
    expect(completed).toEqual([fetched.id]);
    expect(await overRows(tenant.tenantId)).toEqual([{ metric: 'over.db.concurrent', value: 1 }]);
    expect(tenantWorkInUse(tenant.tenantId)).toBe(0);
  });

  it('a run refused by the cap is queued again after the wait and uses no attempt', async () => {
    const { tenant } = await tenantWith({ 'db.concurrent': 1, 'limits.enforce': 1 });
    const fetched = fetchedOf(twoReads.name, tenant.tenantId);
    const before = Date.now();
    expect(await runJob(fetched, { queue })).toBe('again');
    expect(failed).toEqual([]);
    expect(completed).toEqual([fetched.id]);
    expect(sent).toHaveLength(1);
    const [next] = sent;
    expect(next?.queue).toBe('bulk');
    expect(next?.data).toMatchObject({ job: twoReads.name, tenantId: tenant.tenantId, ref: null });
    const { startAfter: at } = (next?.options ?? {}) as { startAfter?: Date };
    const startAfter = at?.getTime() ?? 0;
    expect(startAfter).toBeGreaterThanOrEqual(before + 1000);
    expect(startAfter).toBeLessThan(Date.now() + 1500);
    await vi.waitFor(() => expect(tenantWorkInUse(tenant.tenantId)).toBe(0));
    expect(await overRows(tenant.tenantId)).toEqual([]);
  });

  it('a TenantBusyError from reading the event is queued again too', async () => {
    const { tenant } = await tenantWith({ 'db.concurrent': 1, 'limits.enforce': 1 });
    const held = await hold(tenant.tenantId);
    const fetched: QueueJob = {
      ...fetchedOf(twoReads.name, tenant.tenantId),
      data: { v: 1, job: twoReads.name, tenantId: tenant.tenantId, ref: newId(), n: 0 },
    };
    // The run sets the cap to 1 and enforced; the held place makes the event read wait.
    const outcome = await runJob(fetched, { queue });
    held.release();
    await held.done;
    expect(outcome).toBe('again');
    expect(failed).toEqual([]);
    expect(sent).toHaveLength(1);
  });
});
