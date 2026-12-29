// One whole call of the scheduled route as a deployment's hosting makes it, and what it did with the
// tenant database of each region (TS7BS13). The test file plays the deployment by its variables and
// records `postgres` and `openQueue` (packages/db/test/regions/recording.ts).
import { expect, vi } from 'vitest';
import { recorded, resetRecorded } from '../../../db/test/regions/recording.ts';
import type { TwoRegions } from '../../../db/test/regions/two-regions.ts';
import {
  BILLING_ADVANCE_JOB,
  billingAdvanceJob,
  billingAdvanceMemory,
} from '../../src/billing/advance-job.ts';
import { type CronJob, jobs } from '../../src/cron.ts';
import { FEED_EXPIRE_JOB, feedExpireJob, feedExpireMemory } from '../../src/feed/expire-job.ts';
import { cronRoute } from '../../src/routes/cron.ts';
import { testApp } from '../../src/testing.ts';

const SECRET = 'cron-run-secret';

/** The product's jobs of the sweep, with the memory of a process that has just started. */
function freshJobs(visits: string[]): CronJob[] {
  const own: Record<string, CronJob> = {
    [BILLING_ADVANCE_JOB]: billingAdvanceJob({ memory: billingAdvanceMemory() }),
    [FEED_EXPIRE_JOB]: feedExpireJob({ memory: feedExpireMemory() }),
  };
  const record: CronJob = { name: 'record', run: async (id) => void visits.push(id) };
  return [...jobs.map((j) => own[j.name] ?? j), record];
}

export interface CronRun {
  done: boolean;
  tenants: number;
  failures: number;
  drain: { ran: boolean; jobs: number; failed: number };
  /** The tenants the sweep visited, in its order. */
  visits: string[];
}

/** The route's own jobs and its own drain, once; `recorded` holds this run only. */
export async function runCron(): Promise<CronRun> {
  vi.stubEnv('CRON_SECRET', SECRET);
  resetRecorded();
  const visits: string[] = [];
  const app = testApp({ routes: [cronRoute({ jobs: freshJobs(visits) })] });
  const res = await app.fetch(
    new Request('https://app.erp.test/api/internal/cron', {
      headers: { authorization: `Bearer ${SECRET}` },
    }),
  );
  expect(res.status).toBe(200);
  return { ...((await res.json()) as Omit<CronRun, 'visits'>), visits };
}

export const NOTHING = { made: 0, asked: 0, queues: 0 };

/**
 * What the last run did with the tenant database of `region`: clients made, statements asked of any
 * client, queues opened. `main` lies in the platform's own database, so there the tenant pools
 * count; of `na1` every connection.
 */
export function touched(db: TwoRegions, region: 'eu' | 'na'): typeof NOTHING {
  const name = region === 'na' ? db.naDatabase : db.euDatabase;
  const id = region === 'na' ? 'na1' : 'main';
  const there = (all: { database: string; tenant: boolean }[]) =>
    all.filter((c) => c.database === name && (region === 'na' || c.tenant)).length;
  return {
    made: there(recorded.made),
    asked: there(recorded.asked),
    queues: recorded.queues.filter((queue) => queue === id).length,
  };
}
