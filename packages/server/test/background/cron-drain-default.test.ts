// T02AS14 (second look): the drain the cron route runs when it is mounted as production mounts it,
// `cronRoute()` without a `drain` option. The other files replace the drain or switch it off, so
// nothing else fixes which role and which queues the route itself asks for. `drainOnce` is a
// recorder here (the real pass with the same options, on a scratch queue, is in
// `cron-drain.test.ts`): what is proven is the route's own request, and that nothing is asked
// for without the secret. The route walks with a cursor of this file only.

import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import type { DrainOptions, DrainResult } from '@erp/jobs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CronJob } from '../../src/cron.ts';
import { INVITATION_EMAIL_JOB } from '../../src/jobs/invitation-email.ts';
import type { ErrorReporter } from '../../src/middleware/report.ts';
import { CRON_CURSOR, cronRoute } from '../../src/routes/cron.ts';
import { testApp } from '../../src/testing.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await closeConnections();
  vi.resetModules();
});

interface Recorded {
  options: DrainOptions;
  /** Whether the product's jobs were registered when the pass was asked for. */
  jobsRegistered: boolean;
}

const recorder = vi.hoisted(() => ({
  calls: [] as unknown[],
  registeredBefore: null as unknown,
  /** What the passes answer for `ran`. */
  ran: true,
  /** A pass over these queues throws. */
  broken: null as string | null,
}));
vi.mock('@erp/jobs', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/jobs')>();
  return {
    ...real,
    drainOnce: async (options: DrainOptions): Promise<DrainResult> => {
      recorder.calls.push({
        options,
        jobsRegistered: real.jobByName('auth.invitation.email') !== undefined,
      });
      if (recorder.broken !== null && options.queues.join() === recorder.broken) {
        throw new Error('pass broke at postgres://erp_dispatch:pw@db/x');
      }
      const jobs = options.queues.length > 1 ? 3 : 9;
      return { ran: recorder.ran, dispatched: 5, jobs, failed: 1, ms: 7 };
    },
  };
});

const SECRET = 'cron-default-drain-secret';
const APP_HOST = `app.${process.env.APP_DOMAIN ?? 'erp.test'}`;
const CURSOR = `${CRON_CURSOR}.test-default-drain-${newId()}`;

describe('the drain the cron route runs by default', () => {
  // The sweep ends after one tenant: its job moves the route's clock past the budget.
  const clock = { t: 5_000 };
  const stop: CronJob = {
    name: 'stop',
    async run() {
      clock.t += 1_000_000;
    },
  };
  const calls = () => recorder.calls as Recorded[];
  const call = (headers: Record<string, string>, method = 'POST') =>
    testApp({ routes: [cronRoute({ jobs: [stop], now: () => clock.t, cursor: CURSOR })] }).fetch(
      new Request(`https://${APP_HOST}/api/internal/cron`, { method, headers }),
    );

  // The clock moves only when the sweep meets a tenant, and on a new database there is none yet.
  let t: TestTenant;
  beforeAll(async () => {
    vi.stubEnv('CRON_SECRET', SECRET);
    t = await createTestTenant();
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await platformApi().job_cursor_set(CURSOR, '');
    if (t) await purgeTenant(t.tenantId);
  });

  it('asks for no pass without the secret', async () => {
    for (const [headers, method] of [
      [{}, 'POST'],
      [{}, 'GET'],
      [{ 'x-cron-secret': 'wrong' }, 'POST'],
      [{ authorization: `Bearer ${SECRET}x` }, 'GET'],
      // The header that is given decides: a wrong `x-cron-secret` is not saved by the bearer.
      [{ 'x-cron-secret': 'wrong', authorization: `Bearer ${SECRET}` }, 'GET'],
      [{ authorization: SECRET }, 'GET'],
    ] as const) {
      const res = await call(headers, method);
      expect(res.status, `${method} ${Object.keys(headers).join(',')}`).toBe(401);
      expect(((await res.json()) as { drain?: unknown }).drain).toBeUndefined();
    }
    vi.stubEnv('CRON_SECRET', '');
    try {
      expect((await call({ 'x-cron-secret': '' })).status).toBe(401);
      expect((await call({ authorization: 'Bearer ' }, 'GET')).status).toBe(401);
    } finally {
      vi.stubEnv('CRON_SECRET', SECRET);
    }
    expect(calls()).toEqual([]);
  });

  it('with the secret: one pass over the four client queues, as the client role, never queue staff', async () => {
    const { jobByName } = await import('@erp/jobs');
    // Nothing registered the product's jobs in this process yet: the route does, before the pass.
    expect(jobByName(INVITATION_EMAIL_JOB)).toBeUndefined();
    const res = await call({ authorization: `Bearer ${SECRET}` }, 'GET');
    expect(res.status).toBe(200);
    expect(calls()).toHaveLength(1);
    const [{ options, jobsRegistered }] = calls() as [Recorded];
    // Exactly these options: no test seam, no other role, no other queue.
    expect(options).toEqual({
      budgetMs: 12_000,
      role: 'client',
      kind: 'worker',
      queues: ['interactive', 'automation', 'bulk', 'pdf'],
      dispatch: true,
    });
    expect(options.queues).not.toContain('staff');
    expect(jobsRegistered).toBe(true);
    // The answer says of the pass only whether it ran, how many jobs and how many failed.
    const body = (await res.json()) as { drain: unknown };
    expect(body.drain).toEqual({ ran: true, jobs: 3, failed: 1 });
  });

  // T09ES01b: the queue `webhooks` has a pass of its own after the sweep. The sweep of these
  // cases takes `sweepMs` of the route's 20 seconds and walks on to its end.
  const sweeping = async (sweepMs: number, report?: ErrorReporter) => {
    recorder.calls.length = 0;
    let taken = false;
    const sweep: CronJob = {
      name: 'sweep',
      async run() {
        if (!taken) clock.t += sweepMs;
        taken = true;
      },
    };
    const route = cronRoute({
      jobs: [sweep],
      now: () => clock.t,
      cursor: CURSOR,
      ...(report ? { report } : {}),
    });
    await platformApi().job_cursor_set(CURSOR, '');
    const res = await testApp({ routes: [route] }).fetch(
      new Request(`https://${APP_HOST}/api/internal/cron`, {
        method: 'POST',
        headers: { 'x-cron-secret': SECRET },
      }),
    );
    expect(res.status).toBe(200);
    return (await res.json()) as { drain: unknown };
  };
  const FIRST = ['interactive', 'automation', 'bulk', 'pdf'];

  it('asks for a second pass over webhooks alone when 12,000 ms or more are left', async () => {
    const body = await sweeping(8_000);
    expect(calls().map((c) => c.options.queues)).toEqual([FIRST, ['webhooks']]);
    // Exactly these options.
    expect(calls()[1]?.options).toEqual({
      budgetMs: 12_000,
      role: 'client',
      kind: 'worker',
      queues: ['webhooks'],
      dispatch: true,
      minStartMs: 11_000,
    });
    expect(calls()[1]?.jobsRegistered).toBe(true);
    // The answer's numbers are those of the first pass only.
    expect(body.drain).toEqual({ ran: true, jobs: 3, failed: 1 });

    await sweeping(0);
    expect(calls()[1]?.options.budgetMs).toBe(20_000);
  });

  it('asks for no second pass with less than 12,000 ms left', async () => {
    await sweeping(8_001);
    expect(calls().map((c) => c.options.queues)).toEqual([FIRST]);
  });

  it('asks for no second pass when the first did not run', async () => {
    recorder.ran = false;
    try {
      const body = await sweeping(0);
      expect(calls().map((c) => c.options.queues)).toEqual([FIRST]);
      expect(body.drain).toEqual({ ran: false, jobs: 3, failed: 1 });
    } finally {
      recorder.ran = true;
    }
  });

  it('logs and reports a second pass that throws, and answers with the first one', async () => {
    recorder.broken = 'webhooks';
    const logged: string[] = [];
    const spy = vi
      .spyOn(console, 'error')
      .mockImplementation((...args) => void logged.push(args.map(String).join(' ')));
    const reported: string[] = [];
    try {
      const body = await sweeping(0, async (error) => void reported.push(String(error)));
      expect(body.drain).toEqual({ ran: true, jobs: 3, failed: 1 });
    } finally {
      recorder.broken = null;
      spy.mockRestore();
    }
    expect(logged.join('\n')).toContain('cron: webhook drain failed');
    expect(logged.join('\n')).not.toContain('erp_dispatch:pw@');
    expect(reported).toHaveLength(1);
    expect(reported[0]).toContain('cron: webhook drain failed');
    expect(reported[0]).not.toContain('erp_dispatch:pw@');
  });
});
