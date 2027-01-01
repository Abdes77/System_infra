// `GET /api/health/ready` over a real queue: a pointer planned for later leaves the deployment
// ready, one that was due 11 minutes ago and not taken does not. The queue is read in a database of
// its own, so the pointers and failures other test files leave behind do not decide the answer.
import { randomUUID } from 'node:crypto';
import { CLAIM_SECONDS, openQueue, type Queue } from '@erp/db/queue';
import { dispatchOnce } from '@erp/jobs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
    gatherReadinessFacts({ openQueue: ({ databaseId }) => openQueue({ databaseId, env }) });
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

  it('stays 200 with the removal of checklists queued for 30 days later', async () => {
    pointer('27 days', 'job.checklists.subject_gone');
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
