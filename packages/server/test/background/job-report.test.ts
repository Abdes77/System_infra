// TOBS03: registerServerJobs hands the one reporter to the runner: a job that fails for good is reported to Sentry.
// The Sentry stand-in is a recording `fetch`; the planted tenant value must reach no body.
import {
  commitChange,
  getTenantDb,
  type TenantWriteTx,
  type TestTenant,
  writeEvent,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { configureJobs, defineJob, onEvent } from '@erp/jobs';
import {
  closeJobsHarness,
  resetJobs,
  resetReportThrottle,
  runJobsUntilIdle,
} from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  resetJobs();
  configureJobs({});
});

const unique = () => newId().replaceAll('-', '');
const URL_SENT = 'https://sentry.test/api/1/envelope/?sentry_key=k&sentry_version=7';
let plan: string;
let tenant: TestTenant;

beforeAll(async () => {
  resetJobs();
  plan = `jobreportplan${unique().slice(-12)}`;
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.plans (key, name) values ($1, $1)', [plan]);
    await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
    await c.query(
      `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
      [plan],
    );
  });
  tenant = await createTestTenant({ planKey: plan });
}, 60_000);

afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await closeJobsHarness();
  await withConn('dispatch', tenant.target, async (c) => {
    await c.query('delete from jobs.failures where tenant_id = $1::uuid', [tenant.tenantId]);
    await c.query('delete from jobs.due where tenant_id = $1::uuid', [tenant.tenantId]);
  });
  await purgeTenant(tenant.tenantId);
});

describe('registerServerJobs: the reporter of final job failures', () => {
  it('reports the final failure once, with frames and without the error text or the tenant', async () => {
    resetReportThrottle();
    const planted = `Planted${unique()}`;
    const bodies: { url: string; method: string; body: string }[] = [];
    vi.stubEnv('SENTRY_DSN', 'https://k@sentry.test/1');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown, init?: { method?: unknown; body?: unknown }) => {
        bodies.push({
          url: String(url),
          method: String(init?.method ?? 'GET'),
          body: String(init?.body ?? ''),
        });
        return new Response('{}', { status: 200 });
      }),
    );
    registerServerJobs();
    const name = `jobreport.t${unique()}`;
    const topic = `jobreport.${unique()}`;
    const job = defineJob({
      name,
      queue: 'interactive',
      feature: 'core',
      async handler(ctx) {
        // The error names the tenant and a planted value of it.
        await plantedFailure(ctx.tenantId, planted);
      },
    });
    onEvent(topic, job);
    await commitChange(getTenantDb(tenant.tenantId), {
      actor: { userId: null, staffId: newId(), requestId: newId() },
      action: 'jobreport.write',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx: TenantWriteTx) => writeEvent(tx, { topic, payload: {} }),
      audit: () => ({}),
      events: () => [{ topic: 'jobreport.noise', payload: {} }],
    });
    await runJobsUntilIdle({ tenantIds: [tenant.tenantId] });

    await vi.waitFor(() => expect(bodies).toHaveLength(1));
    // The report is not awaited: give a stray second one the time to show before "absent" checks.
    await new Promise((r) => setTimeout(r, 200));
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.url).toBe(URL_SENT);
    expect(bodies[0]?.method).toBe('POST');
    const lines = (bodies[0]?.body ?? '').split('\n');
    const event = JSON.parse(lines[2] ?? '{}') as {
      exception: {
        values: { type: string; value: string; stacktrace?: { frames: { function?: string }[] } }[];
      };
    };
    const [value] = event.exception.values;
    expect(value?.type).toBe('PlantedError');
    expect(value?.value).toBe(`job ${name} failed (error): error message withheld`);
    const functions = (value?.stacktrace?.frames ?? []).map((f) => f.function ?? '');
    expect(functions.join(' ')).toContain('plantedFailure');
    const all = bodies.map((b) => b.body).join('\n');
    expect(all).not.toContain(planted);
    expect(all).not.toContain(tenant.tenantId);
  }, 60_000);
});

/** Named, so that its frame is found in the report. */
async function plantedFailure(tenantId: string, planted: string): Promise<never> {
  throw Object.assign(new Error(`tenant ${tenantId} holds ${planted}`), {
    name: 'PlantedError',
    detail: planted,
  });
}
