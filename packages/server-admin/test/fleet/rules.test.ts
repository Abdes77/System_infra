// T11DS02: the health rules (design 2.20, contract section 4). `healthOf` is pure: every rule at,
// just below and just above each threshold; the worst reason wins; one `near_limit` per metric;
// `inactive` with and without any call (a tenant without a call counts from its creation day).
import { describe, expect, it } from 'vitest';
import { HEALTH_RULES, type HealthFacts, healthOf } from '../../src/fleet/rules.ts';

const TODAY = '2026-12-17';

/** Facts of a quiet, healthy tenant active today; `over` changes some. */
const facts = (over: Partial<HealthFacts> = {}): HealthFacts => ({
  apiCalls7d: 100_000,
  apiErrors7d: 0,
  openJobFailures: 0,
  lastActiveDay: TODAY,
  latest: {},
  limits: {},
  today: TODAY,
  ...over,
});

const codes = (f: HealthFacts) => healthOf(f).reasons.map((r) => r.code);

describe('the constants', () => {
  it('are the numbers of design 2.20', () => {
    expect(HEALTH_RULES).toEqual({
      errorsBad: { errors: 50, share: 0.02 },
      errorsWatch: { errors: 10, share: 0.005 },
      jobsWatch: 1,
      jobsBad: 10,
      nearLimitShare: 0.9,
      inactiveDays: 14,
    });
  });

  it('a tenant without any reason is ok', () => {
    expect(healthOf(facts())).toEqual({ state: 'ok', reasons: [] });
  });
});

describe('errors_high', () => {
  it('bad at 50 errors and 2 %, not just below either threshold', () => {
    // 50 of 2,500 calls is exactly 2 %.
    expect(healthOf(facts({ apiCalls7d: 2_500, apiErrors7d: 50 }))).toEqual({
      state: 'bad',
      reasons: [{ code: 'errors_high', value: 50 }],
    });
    expect(healthOf(facts({ apiCalls7d: 2_000, apiErrors7d: 51 })).state).toBe('bad');
    // 49 errors (2.45 %): only watch.
    expect(healthOf(facts({ apiCalls7d: 2_000, apiErrors7d: 49 }))).toEqual({
      state: 'watch',
      reasons: [{ code: 'errors_high', value: 49 }],
    });
    // 50 errors of 2,501 calls is just below 2 %: watch.
    expect(healthOf(facts({ apiCalls7d: 2_501, apiErrors7d: 50 })).state).toBe('watch');
  });

  it('watch at 10 errors and 0.5 %, nothing just below either threshold', () => {
    // 10 of 2,000 is exactly 0.5 %.
    expect(healthOf(facts({ apiCalls7d: 2_000, apiErrors7d: 10 }))).toEqual({
      state: 'watch',
      reasons: [{ code: 'errors_high', value: 10 }],
    });
    expect(healthOf(facts({ apiCalls7d: 2_000, apiErrors7d: 11 })).state).toBe('watch');
    expect(healthOf(facts({ apiCalls7d: 2_000, apiErrors7d: 9 }))).toEqual({
      state: 'ok',
      reasons: [],
    });
    // 10 errors of 2,001 calls is just below 0.5 %.
    expect(healthOf(facts({ apiCalls7d: 2_001, apiErrors7d: 10 })).state).toBe('ok');
  });

  it('many errors among very many calls are not high', () => {
    expect(healthOf(facts({ apiCalls7d: 1_000_000, apiErrors7d: 400 })).state).toBe('ok');
  });

  it('errors without a counted call count as the whole share', () => {
    expect(healthOf(facts({ apiCalls7d: 0, apiErrors7d: 50 })).state).toBe('bad');
    expect(healthOf(facts({ apiCalls7d: 0, apiErrors7d: 0 })).state).toBe('ok');
  });
});

describe('jobs_failing', () => {
  it('watch from 1 open failure, bad from 10', () => {
    expect(healthOf(facts({ openJobFailures: 0 })).state).toBe('ok');
    expect(healthOf(facts({ openJobFailures: 1 }))).toEqual({
      state: 'watch',
      reasons: [{ code: 'jobs_failing', value: 1 }],
    });
    expect(healthOf(facts({ openJobFailures: 2 })).state).toBe('watch');
    expect(healthOf(facts({ openJobFailures: 9 })).state).toBe('watch');
    expect(healthOf(facts({ openJobFailures: 10 }))).toEqual({
      state: 'bad',
      reasons: [{ code: 'jobs_failing', value: 10 }],
    });
    expect(healthOf(facts({ openJobFailures: 11 })).state).toBe('bad');
  });
});

describe('near_limit', () => {
  it('watch at 90 % of the limit of the same key, not just below', () => {
    expect(healthOf(facts({ latest: { seats: 9 }, limits: { seats: 10 } }))).toEqual({
      state: 'watch',
      reasons: [{ code: 'near_limit', metric: 'seats', value: 9, limit: 10 }],
    });
    expect(codes(facts({ latest: { seats: 899 }, limits: { seats: 1000 } }))).toEqual([]);
    expect(codes(facts({ latest: { seats: 901 }, limits: { seats: 1000 } }))).toEqual([
      'near_limit',
    ]);
    // Over the limit is still near it.
    expect(codes(facts({ latest: { seats: 12 }, limits: { seats: 10 } }))).toEqual(['near_limit']);
  });

  it('one reason per metric, in key order; a metric without a limit or a value is no reason', () => {
    const { state, reasons } = healthOf(
      facts({
        latest: { storage_bytes: 950, records: 95, seats: 1, emails_sent: 10_000 },
        limits: { storage_bytes: 1000, records: 100, seats: 10, ai_tokens: 5 },
      }),
    );
    expect(state).toBe('watch');
    expect(reasons).toEqual([
      { code: 'near_limit', metric: 'records', value: 95, limit: 100 },
      { code: 'near_limit', metric: 'storage_bytes', value: 950, limit: 1000 },
    ]);
  });

  it('nothing in use is not near a limit of zero; something in use is over it', () => {
    expect(codes(facts({ latest: { seats: 0 }, limits: { seats: 0 } }))).toEqual([]);
    expect(codes(facts({ latest: { seats: 1 }, limits: { seats: 0 } }))).toEqual(['near_limit']);
  });
});

describe('inactive', () => {
  it('watch when the last call is 14 days ago, not 13', () => {
    expect(healthOf(facts({ lastActiveDay: '2026-12-03' }))).toEqual({
      state: 'watch',
      reasons: [{ code: 'inactive' }],
    });
    expect(codes(facts({ lastActiveDay: '2026-12-02' }))).toEqual(['inactive']);
    expect(codes(facts({ lastActiveDay: '2026-12-04' }))).toEqual([]);
  });

  it('without any call it counts from the creation day', () => {
    const none = { apiCalls7d: 0, lastActiveDay: null };
    expect(codes(facts({ ...none, createdDay: '2026-12-04' }))).toEqual([]);
    expect(codes(facts({ ...none, createdDay: '2026-12-03' }))).toEqual(['inactive']);
    expect(codes(facts({ ...none, createdDay: TODAY }))).toEqual([]);
    // Neither a call nor a creation day: inactive.
    expect(codes(facts({ ...none }))).toEqual(['inactive']);
  });

  it('a call wins over the creation day', () => {
    expect(codes(facts({ lastActiveDay: '2026-12-16', createdDay: '2025-01-01' }))).toEqual([]);
  });
});

describe('the worst reason wins', () => {
  it('bad beats watch, every reason is listed', () => {
    const result = healthOf(
      facts({
        apiCalls7d: 1_000,
        apiErrors7d: 20,
        openJobFailures: 10,
        lastActiveDay: '2026-11-01',
        latest: { seats: 10 },
        limits: { seats: 10 },
      }),
    );
    expect(result.state).toBe('bad');
    expect(result.reasons).toEqual([
      { code: 'errors_high', value: 20 },
      { code: 'jobs_failing', value: 10 },
      { code: 'near_limit', metric: 'seats', value: 10, limit: 10 },
      { code: 'inactive' },
    ]);
  });

  it('several watch reasons stay watch', () => {
    const result = healthOf(facts({ openJobFailures: 3, lastActiveDay: '2026-11-01' }));
    expect(result.state).toBe('watch');
    expect(result.reasons.map((r) => r.code)).toEqual(['jobs_failing', 'inactive']);
  });

  it('errors bad with jobs only watch is bad', () => {
    expect(healthOf(facts({ apiCalls7d: 100, apiErrors7d: 60, openJobFailures: 1 })).state).toBe(
      'bad',
    );
  });
});
