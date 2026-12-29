import { describe, expect, it } from 'vitest';

import {
  createReadinessCache,
  READINESS_CACHE_MS,
  READINESS_CODES,
  READINESS_LIMITS,
  type ReadinessFacts,
  readinessVerdict,
} from '../../src/health/readiness';

const good: ReadinessFacts = {
  database: 'ok',
  migrationsPending: 0,
  queueLagSeconds: 0,
  deadJobs: 0,
  missingConfiguration: [],
  signInWithoutAddress: false,
  missingMailSettings: [],
};
const verdict = (over: Partial<ReadinessFacts>) => readinessVerdict({ ...good, ...over });

describe('readiness verdict', () => {
  it('is ready with no code when all is good', () => {
    expect(readinessVerdict(good)).toEqual({ ready: true, codes: [] });
  });

  it.each([
    ['database-unavailable', { database: 'unavailable' }],
    ['database-role-unsafe', { database: 'role-unsafe' }],
    ['migrations-pending', { migrationsPending: 1 }],
    ['queue-lag', { queueLagSeconds: 601 }],
    ['jobs-dead', { deadJobs: 51 }],
    ['configuration-missing', { missingConfiguration: ['DATABASE_URL'] }],
    ['client-address-missing', { signInWithoutAddress: true }],
    ['mail-missing', { missingMailSettings: ['RESEND_API_KEY'] }],
  ] as const)('a failing fact alone gives %s', (code, over) => {
    expect(verdict(over)).toEqual({ ready: false, codes: [code] });
  });

  it('keeps the limits edges within the limits', () => {
    expect(READINESS_LIMITS).toEqual({ queueLagSeconds: 600, deadJobs: 50 });
    expect(verdict({ queueLagSeconds: 600, deadJobs: 50 }).ready).toBe(true);
    expect(verdict({ queueLagSeconds: 601 }).ready).toBe(false);
    expect(verdict({ deadJobs: 51 }).ready).toBe(false);
  });

  it('gives no code for null facts', () => {
    expect(
      verdict({
        migrationsPending: null,
        queueLagSeconds: null,
        deadJobs: null,
        missingMailSettings: null,
      }),
    ).toEqual({
      ready: true,
      codes: [],
    });
  });

  it('gives every code in order when every fact fails', () => {
    const all = verdict({
      database: 'unavailable',
      migrationsPending: 3,
      queueLagSeconds: 9999,
      deadJobs: 999,
      missingConfiguration: ['X'],
      signInWithoutAddress: true,
      missingMailSettings: ['X'],
    });
    expect(all.ready).toBe(false);
    expect(all.codes).toEqual([
      'database-unavailable',
      'migrations-pending',
      'queue-lag',
      'jobs-dead',
      'configuration-missing',
      'client-address-missing',
      'mail-missing',
    ]);
    expect(all.codes.every((c) => READINESS_CODES.includes(c))).toBe(true);
  });

  it('honours limits passed explicitly', () => {
    const limits = { queueLagSeconds: 5, deadJobs: 1 };
    expect(readinessVerdict({ ...good, queueLagSeconds: 6, deadJobs: 2 }, limits).codes).toEqual([
      'queue-lag',
      'jobs-dead',
    ]);
    expect(readinessVerdict({ ...good, queueLagSeconds: 5, deadJobs: 1 }, limits).ready).toBe(true);
  });

  it('makes the verdict not ready when any fact fails (summarize cases)', () => {
    expect(verdict({ deadJobs: 100 }).ready).toBe(false);
    expect(readinessVerdict(good).ready).toBe(true);
  });
});

describe('readiness cache', () => {
  it('evaluates once for all calls of a few seconds, and again after that', async () => {
    let now = 1_000_000;
    let evaluations = 0;
    let fail = false;
    const cached = createReadinessCache({
      now: () => now,
      ttlMs: 15_000,
      evaluate: async () => {
        evaluations += 1;
        if (fail) throw new Error('database down');
        return readinessVerdict(good);
      },
    });
    expect(READINESS_CACHE_MS).toBe(15_000);
    const burst = await Promise.all(Array.from({ length: 50 }, () => cached()));
    expect(new Set(burst).size).toBe(1);
    expect(evaluations).toBe(1);
    now += 14_999;
    await cached();
    expect(evaluations).toBe(1);
    now += 2;
    await cached();
    expect(evaluations).toBe(2);
    now += 20_000;
    fail = true;
    await expect(cached()).rejects.toThrow('database down');
    fail = false;
    expect((await cached()).ready).toBe(true);
    expect(evaluations).toBe(4);
  });

  it('does not start a second evaluation while one is pending, even after ttlMs', async () => {
    let now = 0;
    let evaluations = 0;
    let release: (v: number) => void = () => {};
    const cached = createReadinessCache<number>({
      now: () => now,
      ttlMs: 100,
      evaluate: () => {
        evaluations += 1;
        return new Promise<number>((resolve) => {
          release = resolve;
        });
      },
    });
    const first = cached();
    now = 10_000;
    const second = cached();
    expect(second).toBe(first);
    expect(evaluations).toBe(1);
    release(1);
    await first;
    now = 20_000;
    void cached();
    expect(evaluations).toBe(2);
    release(2);
  });

  it('evaluates again when the clock goes backwards', async () => {
    let now = 1000;
    let evaluations = 0;
    const cached = createReadinessCache({
      now: () => now,
      evaluate: async () => ++evaluations,
    });
    await cached();
    now = 500;
    await cached();
    expect(evaluations).toBe(2);
  });
});
