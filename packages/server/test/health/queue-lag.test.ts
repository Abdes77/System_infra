// `GET /api/health/ready` over a real queue: a pointer planned for later leaves the deployment
// ready, one that was due 11 minutes ago and not taken does not. The queue is read in a database of
// its own, so the pointers and failures other test files leave behind do not decide the answer.
import { randomUUID } from 'node:crypto';
import { CLAIM_SECONDS, openQueue, type Queue } from '@erp/db/queue';
import { readinessFigures } from '@erp/db/queue-figures';
import { dispatchOnce } from '@erp/jobs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRegistryCaches } from '../../../db/src/registry.ts';
import { psql } from '../../../db/test/dated/scratch.ts';
import {
  createScratch,
  dropScratch,
  envFor,
  SCRATCH_TIMEOUT_MS,
} from '../../../db/test/registry/scratch.ts';
import { gatherReadinessFacts } from '../../src/health/facts.ts';
import { readinessRouteWith } from '../../src/routes/health.ts';
import { testApp } from '../../src/testing.ts';

const SECRET = 'queue-lag-test-secret';
let db = '';
let queue: Queue | undefined;

beforeAll(async () => {
  db = await createScratch('erp_ts6a_ready_');
  queue = await openQueue({ env: envFor(db) });
  await queue.ensureQueues();
  vi.stubEnv('CRON_SECRET', SECRET);
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await queue?.close({ timeoutMs: 1000 });
  vi.unstubAllEnvs();
  dropScratch(db);
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  psql('delete from jobs.due', db);
});

/** One pointer written three days ago, due at now() + `runAt` (an SQL interval). */
function pointer(runAt: string, topic = 'job.lag.test'): void {
  psql(
    `insert into jobs.due (tenant_id, outbox_id, topic, run_at, created_at)
     values ('${randomUUID()}', '${randomUUID()}', '${topic}',
             now() + interval '${runAt}', now() - interval '3 days')`,
    db,
  );
}

/** The answer of a new app (each keeps its verdict for 15 s) to the holder of the token. */
async function ready(): Promise<{ status: number; body: unknown }> {
  const env = envFor(db);
  const gather = () =>
    gatherReadinessFacts({ figures: (id, timeoutMs) => readinessFigures(id, { env, timeoutMs }) });
  const res = await testApp({ routes: [readinessRouteWith(gather)] }).fetch(
    new Request('https://anything.erp.test/api/health/ready', {
      headers: { authorization: `Bearer ${SECRET}` },
    }),
  );
  return { status: res.status, body: await res.json() };
}

const READY = { status: 200, body: { status: 'ready', codes: [] } };
const LAGS = { status: 503, body: { status: 'not_ready', codes: ['queue-lag'] } };

describe('GET /api/health/ready and the pointers of the queue', { timeout: 30_000 }, () => {
  it('stays 200 with a pointer due tomorrow', async () => {
    pointer('1 day');
    expect(await ready()).toEqual(READY);
  });

  it('answers 503 queue-lag with a pointer due 11 minutes ago, and 200 once it is planned for later', async () => {
    pointer('-11 minutes');
    expect(await ready()).toEqual(LAGS);
    psql(`update jobs.due set run_at = now() + interval '1 hour'`, db);
    expect(await ready()).toEqual(READY);
  });

  it('stays 200 with a pointer due 9 minutes ago', async () => {
    pointer('-9 minutes');
    expect(await ready()).toEqual(READY);
  });

  it('answers 503 queue-lag when every send throws for more than ten minutes of claims', async () => {
    const broken: Queue = {
      ...(queue as Queue),
      send: async () => {
        throw new Error('the queue takes no job');
      },
    };
    pointer('0 seconds', 'job.staff.lag.test');
    const claimAndFail = async () => {
      await expect(dispatchOnce(broken, { workerIds: [] })).rejects.toThrow('takes no job');
      // The lease ends: the row moves back instead of the clock forward.
      psql(`update jobs.due set run_at = run_at - interval '${CLAIM_SECONDS} seconds'`, db);
    };
    for (let n = 1; n <= 9; n++) await claimAndFail();
    expect(await ready()).toEqual(READY);
    for (let n = 10; n <= 11; n++) await claimAndFail();
    expect(await ready()).toEqual(LAGS);
    // Claimed again and in its lease: still not sent, so still lag.
    await expect(dispatchOnce(broken, { workerIds: [] })).rejects.toThrow('takes no job');
    expect(await ready()).toEqual(LAGS);
  });

  it('stays 200 with a pointer claimed once and sent', async () => {
    pointer('0 seconds', 'job.staff.lag.test');
    const counts = await dispatchOnce(queue as Queue, { workerIds: [] });
    expect(counts).toMatchObject({ claimed: 1, sent: 1, deleted: 1 });
    expect(await (queue as Queue).stats()).toMatchObject({ due: { count: 0, oldestSeconds: 0 } });
    expect(await ready()).toEqual(READY);
  });
});

/** The environment of a hosted client project after go-live: production, and no name of the queue's login. */
function onlyWorkers(): NodeJS.ProcessEnv {
  const env = Object.fromEntries(
    Object.entries(envFor(db)).filter(([name]) => !name.startsWith('DISPATCH_')),
  );
  return {
    ...env,
    APP_ENV: 'production',
    AUTH_SECRET: 'queue-lag-auth',
    TENANT_SECRETS_KEYS: 'queue-lag-keys',
    CRON_SECRET: SECRET,
    FILES_S3_BUCKET: '',
  };
}

describe('a client project without the login of the queue', { timeout: 30_000 }, () => {
  it("only-workers: a client project without the queue's login is ready while a worker lives, and knows lag and dead jobs", async () => {
    pointer('-5 minutes');
    psql(
      `insert into jobs.workers (id, kind, queues, started_at, seen_at)
       values ('${randomUUID()}', 'worker', '{bulk}', now(), now())`,
      db,
    );
    for (const [name, failedAt] of [
      ['bulk', '1 minute'],
      ['pdf', '59 minutes'],
      ['staff', '1 minute'],
      ['bulk', '61 minutes'],
    ]) {
      psql(
        `insert into jobs.failures (id, queue, job, attempts, code, message, failed_at)
         values ('${randomUUID()}', '${name}', 'job.lag.test', 1, 'internal', 'it failed',
                 now() - interval '${failedAt}')`,
        db,
      );
    }
    const facts = await gatherReadinessFacts({ env: onlyWorkers() });
    expect(facts).toMatchObject({ database: 'ok', missingConfiguration: [], deadJobs: 2 });
    expect(facts.queueLagSeconds).toBeGreaterThanOrEqual(300);
    expect(facts.queueLagSeconds).toBeLessThan(400);
  });

  it('asks no dedicated database, no copy and no retired one, also when a variable names it', async () => {
    const env = onlyWorkers();
    const [name, url] = Object.entries(env).find(([n]) => n.startsWith('CLIENT_TENANT_')) ?? [];
    const nowhere = new URL(String(url));
    nowhere.port = '1';
    const rows = [
      ['sleeper', 'dedicated', 'active'],
      ['copy', 'restore', 'active'],
      ['gone', 'shared', 'retired'],
    ];
    for (const [id, kind, state] of rows) {
      psql(
        `insert into platform.databases (id, region, kind, host, state, accepts_new)
         values ('${id}', 'eu', '${kind}', 'local', '${state}', false)`,
        db,
      );
      env[`${name}_${String(id).toUpperCase()}`] = nowhere.toString();
    }
    const known = { database: 'ok', queueLagSeconds: expect.any(Number) };
    try {
      resetRegistryCaches();
      // One that was asked would not answer, and the lag would not be known.
      expect(await gatherReadinessFacts({ env })).toMatchObject(known);
      psql(`update platform.databases set kind = 'shared' where id = 'sleeper'`, db);
      resetRegistryCaches();
      vi.spyOn(console, 'error').mockImplementation(() => {});
      expect((await gatherReadinessFacts({ env })).queueLagSeconds).toBeNull();
    } finally {
      vi.restoreAllMocks();
      psql(`delete from platform.databases where id in ('sleeper', 'copy', 'gone')`, db);
      resetRegistryCaches();
    }
  });
});
