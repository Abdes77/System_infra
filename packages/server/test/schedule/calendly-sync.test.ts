// The schedule `schedule.calendly.sync` (step TSCHS08; autobuild/SPEC.md Q37.37): against the fake
// of Calendly's API behind the real gate (`calendly-support.ts`), run through the job queue
// (`runJobsUntilIdle`). An active subscription is noted; a missing one is deleted and made again
// with the stored signing key; a refusal is stored and not retried; a transient failure is
// retried by the queue.
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs, jobByName, jobEvent, registeredSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { registerServerJobs } from '../../src/index.ts';
import {
  calendlyCallbackUrl,
  openCalendlySigningKey,
  readCalendly,
} from '../../src/schedule/calendly.ts';
import {
  CALENDLY_SYNC_EVERY_SECONDS,
  SCHEDULE_CALENDLY_SYNC_JOB,
} from '../../src/schedule/calendly-sync.ts';
import { readScheduleSettings } from '../../src/schedule/settings.ts';
import {
  CALENDLY_ORG,
  CALENDLY_TOKEN,
  CALENDLY_USER,
  type CalendlyFake,
  calendlyTenant,
  connectTenant,
  startCalendlyFake,
} from './calendly-support.ts';
import { actor, asMigrator, type ScheduleTenant } from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
  setEgressForTests(null);
});

let fake: CalendlyFake;
const tenants: string[] = [];

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  fake = await startCalendlyFake();
}, 60_000);
afterAll(async () => {
  await fake.close();
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenants]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenants]);
  });
  resetJobs();
}, 30_000);
beforeEach(() => fake.reset());
afterEach(() => {
  fake.onRequest = null;
});

const ops = () => fake.requests.map((r) => r.op);

async function fresh(): Promise<ScheduleTenant> {
  const t = await calendlyTenant('schsync');
  tenants.push(t.tenantId);
  return t;
}

/** A tenant with a connected link; the fake has seen the connect, then is reset. */
async function connected(): Promise<{
  t: ScheduleTenant;
  link: Awaited<ReturnType<typeof connectTenant>>;
}> {
  fake.reset();
  const t = await fresh();
  const link = await connectTenant(t, actor);
  fake.requests.length = 0;
  fake.made.length = 0;
  return { t, link };
}

/** Queues one run of the sync for the tenant and runs the queue until it is idle. */
async function sync(t: ScheduleTenant) {
  await commitChange(t.db, {
    actor,
    action: 'scheduletest.sync',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => {},
    audit: () => ({}),
    events: () => [jobEvent(SCHEDULE_CALENDLY_SYNC_JOB, {})],
  });
  const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
  return ran.filter((r) => r.job === SCHEDULE_CALENDLY_SYNC_JOB);
}

const rowOf = (t: ScheduleTenant) =>
  asMigrator<{
    subscription_uri: string;
    synced_at: Date | null;
    error_code: string | null;
    updated_at: Date;
  }>(
    t.tenantId,
    'select subscription_uri, synced_at, error_code, updated_at from tenant.schedule_calendly',
  ).then((rows) => rows[0]);

const syncAudits = (t: ScheduleTenant) =>
  asMigrator<{ detail: Record<string, unknown> }>(
    t.tenantId,
    `select detail from tenant.audit_log where action = $1 order by at`,
    [SCHEDULE_CALENDLY_SYNC_JOB],
  );

describe('schedule.calendly.sync: the schedule', () => {
  it('runs every 86,400 seconds on the automation queue with the feature schedule.calendly', () => {
    expect(jobByName(SCHEDULE_CALENDLY_SYNC_JOB)).toMatchObject({
      queue: 'automation',
      feature: 'schedule.calendly',
    });
    const schedule = registeredSchedules().find((s) => s.name === SCHEDULE_CALENDLY_SYNC_JOB);
    expect(schedule?.everySeconds).toBe(CALENDLY_SYNC_EVERY_SECONDS);
    expect(CALENDLY_SYNC_EVERY_SECONDS).toBe(86_400);
  });
});

describe('schedule.calendly.sync', () => {
  it('a tenant without a link calls nothing and writes nothing', async () => {
    const t = await fresh();
    const [run] = await sync(t);
    expect(run?.outcome).toBe('done');
    expect(ops()).toEqual([]);
    expect(await syncAudits(t)).toEqual([]);
  });

  it('an active subscription stores synced_at and nothing else changes; the call carries the run key', async () => {
    const { t, link } = await connected();
    const version = (await readScheduleSettings(t.db)).version;
    expect((await rowOf(t))?.synced_at).toBeNull();
    const [run] = await sync(t);
    expect(run?.outcome).toBe('done');
    expect(ops()).toEqual(['webhook_get']);
    expect(fake.requests[0]?.req.headers['idempotency-key']).toMatch(
      new RegExp(`^${SCHEDULE_CALENDLY_SYNC_JOB.replace(/\./g, '\\.')}:`),
    );
    const row = await rowOf(t);
    expect(row?.synced_at).toBeInstanceOf(Date);
    expect(row?.subscription_uri).toBe(link.subscriptionUri);
    expect(row?.error_code).toBeNull();
    expect([...fake.subscriptions.keys()]).toEqual([link.subscriptionUri]);
    expect((await readScheduleSettings(t.db)).version).toBe(version);
    expect((await syncAudits(t))[0]?.detail).toEqual({ result: 'active' });
  });

  it('a subscription that disappeared is deleted (a 404 is fine) and made again with the same URL and key', async () => {
    const { t, link } = await connected();
    fake.subscriptions.clear();
    const [run] = await sync(t);
    expect(run?.outcome).toBe('done');
    expect(ops()).toEqual(['webhook_get', 'current_user', 'webhook_delete', 'webhook_subscribe']);
    // The old URI was named by the delete, the new one is stored and alive.
    expect(fake.requests[2]?.req.path).toBe(
      `/webhook_subscriptions/${link.subscriptionUri.split('/').pop()}`,
    );
    const row = await rowOf(t);
    expect(row?.subscription_uri).toBe(fake.made[0]);
    expect(row?.subscription_uri).not.toBe(link.subscriptionUri);
    expect([...fake.subscriptions.keys()]).toEqual([row?.subscription_uri]);
    expect(row?.synced_at).toBeInstanceOf(Date);
    expect(row?.error_code).toBeNull();
    // The same callback URL and the same sealed signing key, sent in the body to Calendly only.
    const made = fake.subscriptions.get(row?.subscription_uri ?? '');
    const stored = await readCalendly(t.db);
    if (stored === null) throw new Error('no link');
    expect(made?.url).toBe(await calendlyCallbackUrl(t.tenantId, link.routeKey));
    expect(made?.signingKey).toBe(link.signingKey);
    expect(openCalendlySigningKey(stored)).toBe(link.signingKey);
    expect(made).toMatchObject({ user: CALENDLY_USER, organization: CALENDLY_ORG });
    expect(stored.routeKey).toBe(link.routeKey);
    expect((await syncAudits(t))[0]?.detail).toEqual({ result: 'resubscribed' });
  });

  it('a stale error_code is cleared by a new subscription and by an active one', async () => {
    const { t } = await connected();
    await asMigrator(t.tenantId, `update tenant.schedule_calendly set error_code = 'http_409'`);
    fake.subscriptions.clear();
    await sync(t);
    expect((await rowOf(t))?.error_code).toBeNull();
    await asMigrator(t.tenantId, `update tenant.schedule_calendly set error_code = 'http_409'`);
    await sync(t);
    expect((await rowOf(t))?.error_code).toBeNull();
  });

  it('a 409 and a 401 of the lookup are stored as refusals and not retried or subscribed again', async () => {
    for (const status of [409, 401, 403]) {
      const { t, link } = await connected();
      fake.requests.length = 0;
      fake.fail.webhook_get = status;
      const runs = await sync(t);
      expect(runs.map((r) => r.outcome)).toEqual(['done']);
      expect(ops()).toEqual(['webhook_get']);
      const row = await rowOf(t);
      expect(row?.error_code).toBe(`http_${status}`);
      expect(row?.synced_at).toBeNull();
      expect(row?.subscription_uri).toBe(link.subscriptionUri);
      expect([...fake.subscriptions.keys()]).toEqual([link.subscriptionUri]);
      fake.fail = {};
    }
  });

  it('a refused subscribe is stored; the old subscription was deleted first and nothing is subscribed again', async () => {
    const { t, link } = await connected();
    fake.fail.webhook_subscribe = 401;
    fake.subscriptions.clear();
    const runs = await sync(t);
    expect(runs.map((r) => r.outcome)).toEqual(['done']);
    expect(ops()).toEqual(['webhook_get', 'current_user', 'webhook_delete', 'webhook_subscribe']);
    const row = await rowOf(t);
    expect(row?.error_code).toBe('http_401');
    expect(row?.subscription_uri).toBe(link.subscriptionUri);
    expect(fake.made).toEqual([]);
  });

  it('a box that cannot be opened is stored as a refusal and nothing is deleted or subscribed', async () => {
    const { t } = await connected();
    fake.subscriptions.clear();
    await asMigrator(t.tenantId, `update tenant.schedule_calendly set signing_box = '{}'::jsonb`);
    const runs = await sync(t);
    expect(runs.map((r) => r.outcome)).toEqual(['done']);
    expect(ops()).toEqual(['webhook_get']);
    expect((await rowOf(t))?.error_code).toBe('secrets_unavailable');
    expect(fake.made).toEqual([]);
  });

  it('a transient failure throws, so the queue runs it again until it is through', async () => {
    const { t, link } = await connected();
    fake.fail.webhook_get = 503;
    let gets = 0;
    fake.onRequest = (op) => {
      if (op === 'webhook_get' && ++gets >= 3) delete fake.fail.webhook_get;
    };
    const runs = await sync(t);
    expect(runs.map((r) => r.outcome)).toEqual(['failed', 'failed', 'done']);
    expect(ops()).toEqual(['webhook_get', 'webhook_get', 'webhook_get']);
    const row = await rowOf(t);
    expect(row?.synced_at).toBeInstanceOf(Date);
    expect(row?.error_code).toBeNull();
    expect(row?.subscription_uri).toBe(link.subscriptionUri);
  });

  it('a transient failure of the new subscription leaves the retry to start at the lookup and finish the work', async () => {
    const { t, link } = await connected();
    fake.subscriptions.clear();
    fake.fail.webhook_subscribe = 503;
    let subscribes = 0;
    fake.onRequest = (op) => {
      if (op === 'webhook_subscribe' && ++subscribes >= 2) delete fake.fail.webhook_subscribe;
    };
    const runs = await sync(t);
    expect(runs.map((r) => r.outcome)).toEqual(['failed', 'done']);
    const row = await rowOf(t);
    expect(row?.subscription_uri).toBe(fake.made[0]);
    expect(row?.subscription_uri).not.toBe(link.subscriptionUri);
    expect([...fake.subscriptions.keys()]).toEqual([row?.subscription_uri]);
    expect(row?.error_code).toBeNull();
  });

  it('puts no key, token or URI in the audit rows, the events or the failure records', async () => {
    const { t, link } = await connected();
    fake.subscriptions.clear();
    await sync(t);
    const audit = await asMigrator(t.tenantId, 'select action, detail from tenant.audit_log');
    const outbox = await asMigrator(
      t.tenantId,
      `select topic, payload from tenant.outbox where topic like 'schedule.calendly.%'`,
    );
    const seen = JSON.stringify({ audit, outbox });
    expect(seen).toContain('resubscribed');
    for (const secret of [
      link.signingKey,
      link.routeKey,
      link.subscriptionUri,
      link.callbackUrl,
      CALENDLY_TOKEN,
      CALENDLY_USER,
      CALENDLY_ORG,
    ]) {
      expect(seen).not.toContain(secret);
    }
  });

  it("another tenant's link is neither called nor changed by this tenant's run", async () => {
    const { t } = await connected();
    const other = await connectTenant(await fresh(), actor);
    fake.requests.length = 0;
    const before = JSON.stringify(await readCalendlyRow(other.row.tenantId));
    await sync(t);
    expect(ops()).toEqual(['webhook_get']);
    expect(fake.requests[0]?.req.path).not.toContain(other.subscriptionUri.split('/').pop() ?? '?');
    expect(JSON.stringify(await readCalendlyRow(other.row.tenantId))).toBe(before);
  });
});

const readCalendlyRow = (tenantId: string) =>
  asMigrator(tenantId, 'select * from tenant.schedule_calendly');
