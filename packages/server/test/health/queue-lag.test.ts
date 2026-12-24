// `GET /api/health/ready` over a real queue: a pointer planned for later leaves the deployment
// ready, one that was due 11 minutes ago and not taken does not. The queue is read in a database of
// its own, so the pointers and failures other test files leave behind do not decide the answer.
import { randomUUID } from 'node:crypto';
import { openQueue } from '@erp/db/queue';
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

beforeAll(async () => {
  db = await createScratch('erp_ts6a_ready_');
  vi.stubEnv('CRON_SECRET', SECRET);
}, SCRATCH_TIMEOUT_MS);

afterAll(() => {
  vi.unstubAllEnvs();
  dropScratch(db);
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  psql('delete from jobs.due', db);
});

/** One pointer written three days ago, due at now() + `runAt` (an SQL interval). */
function pointer(runAt: string): void {
  psql(
    `insert into jobs.due (tenant_id, outbox_id, topic, run_at, created_at)
     values ('${randomUUID()}', '${randomUUID()}', 'job.lag.test',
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
});
