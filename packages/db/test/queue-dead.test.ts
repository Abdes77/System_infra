// T02AS07, QUEUE FIX: a job fetched from `dead` names the job that failed. pg-boss copies the
// failed job's id, queue, retries and output into the dead-letter job (`source_*`); the queue
// client handed none of it out, so the consumer of `dead` could not write the failure row with
// the failed job's id, its attempts or its `{ code, message }`.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEAD_QUEUE, type Queue, type QueueJobData, type QueueName } from '../src/queue.ts';
import { type ScratchQueue, scratchQueue } from '../src/testing.ts';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const data = (job: string): QueueJobData => ({
  v: 1,
  job,
  tenantId: randomUUID(),
  ref: randomUUID(),
  n: 0,
});

async function fetchWithin(queue: Queue, name: QueueName, ms: number) {
  const until = Date.now() + ms;
  for (;;) {
    const jobs = await queue.fetch(name);
    if (jobs.length > 0 || Date.now() > until) return jobs;
    await sleep(100);
  }
}

describe('a job of dead names the job that failed', () => {
  let scratch: ScratchQueue;
  let queue: Queue;
  beforeAll(async () => {
    scratch = await scratchQueue({ retryDelay: 0, retryLimit: 1, expireInSeconds: 2 });
    queue = scratch.queue;
  }, 30_000);
  afterAll(async () => {
    await scratch?.drop();
  }, 30_000);

  it('after fail on the last attempt: its id, queue, runs and stored code and message', async () => {
    const d = data('test.dead.fail');
    const id = (await queue.send('automation', d)) as string;
    const [first] = await queue.fetch('automation');
    expect(first?.failed).toBeUndefined();
    await queue.fail('automation', id, { code: 'first', message: 'first run' });
    const [second] = await fetchWithin(queue, 'automation', 3_000);
    expect([second?.id, second?.lastAttempt]).toEqual([id, true]);
    await queue.fail('automation', id, { code: 'test_failed', message: 'last run' });
    const [dead] = await fetchWithin(queue, DEAD_QUEUE, 3_000);
    expect(dead?.id).not.toBe(id);
    expect(dead?.data).toEqual(d);
    expect(dead?.failed).toEqual({
      id,
      queue: 'automation',
      attempts: 2,
      failure: { code: 'test_failed', message: 'last run' },
    });
    await queue.complete(DEAD_QUEUE, dead?.id as string);
  }, 20_000);

  it('after the last expiry: failure is null', async () => {
    const d = data('test.dead.expire');
    const id = (await queue.send('bulk', d)) as string;
    for (let run = 1; run <= 2; run++) {
      const [job] = await fetchWithin(queue, 'bulk', 3_000);
      expect([job?.id, job?.attempt]).toEqual([id, run]);
      await scratch.age(id, 2.5); // past the scratch expiry of 2 s, on the job's own start time
      await queue.supervise();
    }
    const [dead] = await fetchWithin(queue, DEAD_QUEUE, 3_000);
    expect(dead?.failed).toEqual({ id, queue: 'bulk', attempts: 2, failure: null });
    await queue.complete(DEAD_QUEUE, dead?.id as string);
  }, 30_000);
});
