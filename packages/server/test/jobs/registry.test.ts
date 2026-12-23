// T02AS08: the product's jobs. `registerServerJobs()` sets the scrubber and turns every entry of
// `outboxHandlers` into a job `on.<key>`; the every-minute sweep no longer delivers events.
import { FEATURE_KEYS } from '@erp/config';
import { configureJobs, registeredJobs, scrubMessage, subscribersOf } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { jobs, outboxHandlers } from '../../src/cron.ts';
import { registerServerJobs } from '../../src/index.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

afterEach(() => {
  resetJobs();
});

describe('registerServerJobs', () => {
  it('names a feature key of FEATURES for every job it registers', () => {
    registerServerJobs();
    const keys: readonly string[] = FEATURE_KEYS;
    for (const job of registeredJobs()) expect(keys, job.name).toContain(job.feature);
  });

  it('turns every entry of outboxHandlers into the job on.<key> for its topic', () => {
    registerServerJobs();
    for (const key of Object.keys(outboxHandlers)) {
      const names = registeredJobs().map((j) => j.name);
      expect(names).toContain(`on.${key}`);
      const topic = key.endsWith('.*') ? `${key.slice(0, -2)}.x` : key;
      expect(subscribersOf(topic).map((j) => j.name)).toContain(`on.${key}`);
    }
    expect(registeredJobs().filter((j) => j.name.startsWith('on.'))).toHaveLength(
      Object.keys(outboxHandlers).length,
    );
  });

  it('registers an entry added to outboxHandlers, also one added after a first call', () => {
    const key = 'servertest.registry.*';
    const entry = async () => {};
    registerServerJobs();
    outboxHandlers[key] = entry;
    try {
      registerServerJobs();
      const job = registeredJobs().find((j) => j.name === `on.${key}`);
      expect(job).toMatchObject({ queue: 'interactive', feature: 'core' });
      // Not an empty claim while `outboxHandlers` holds no entry: this job names a feature key.
      expect(FEATURE_KEYS as readonly string[]).toContain(job?.feature);
      expect(subscribersOf('servertest.registry.created').map((j) => j.name)).toEqual([
        `on.${key}`,
      ]);
    } finally {
      delete outboxHandlers[key];
    }
  });

  it('can be called again', () => {
    registerServerJobs();
    const before = registeredJobs().map((j) => j.name);
    expect(() => registerServerJobs()).not.toThrow();
    expect(registeredJobs().map((j) => j.name)).toEqual(before);
  });

  it('keeps no text of a failure message: neither an address nor a field value', () => {
    registerServerJobs();
    expect(scrubMessage('mail ana@example.com failed')).toBe('error message withheld');
    expect(scrubMessage('amount FieldValue1234 is too large')).toBe('error message withheld');
  });
});

describe('the every-minute sweep', () => {
  it('no longer delivers the outbox: outboxJob is not in jobs', () => {
    expect(jobs.map((j) => j.name)).not.toContain('outbox');
    // The other entries stay in the sweep as they are.
    expect(jobs.map((j) => j.name)).toEqual(
      expect.arrayContaining(['usage-sweep', 'domain-recheck', 'billing-advance']),
    );
  });
});
