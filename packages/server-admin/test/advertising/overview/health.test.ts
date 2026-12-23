// TADOS04: `adsHealth` (Q41.1911) against the worked states of TADOS02a and a generated run.
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  ADS_HEALTH_REASONS,
  type AdsHealth,
  type AdsHealthFacts,
  adsHealth,
} from '../../../src/advertising/health.ts';
import { HEALTH_CASES } from './cases/health.ts';
import type * as Cases from './cases/types.ts';

const ORDER: string[] = ADS_HEALTH_REASONS.map((row) => row.reason);
const BAD: string[] = ADS_HEALTH_REASONS.filter((row) => row.weight === 'bad').map(
  (row) => row.reason,
);

it('has the shapes of contract section 4', () => {
  expectTypeOf<Cases.AdsHealthFacts>().toEqualTypeOf<AdsHealthFacts>();
  expectTypeOf<Cases.AdsHealth>().toEqualTypeOf<AdsHealth>();
});

it('lists the reasons of the table in its order, the first eight bad', () => {
  expect(ORDER).toEqual([
    'over_limit',
    'pause_failed',
    'wrong_account',
    'created_twice',
    'feature_off_running',
    'runs_though_stopped',
    'figures_missing',
    'in_doubt',
    'sealed',
    'breaker',
    'account_paused',
    'near_budget',
    'funds_low',
    'spend_unlisted',
    'policy',
    'lost_access',
    'gave_up',
    'billing',
    'our_mistake',
    'changed_outside',
    'cap_failed',
    'waits_for_staff',
    'mixed_currency',
    'unreadable',
  ]);
  expect(BAD).toEqual(ORDER.slice(0, 8));
});

describe.each(HEALTH_CASES)('$name', ({ facts, health, reasons }) => {
  it('has the health and the reasons worked out by hand', () => {
    expect(adsHealth(facts)).toEqual({ health, reasons });
  });
});

it('counts an alarm up to today (UTC) and not one of a day after it', () => {
  const alarm = (now: string) =>
    adsHealth({
      now,
      state: 'on',
      unreadable: false,
      alarms: [{ code: 'over_limit', day: '2027-03-01' }],
      platforms: [],
      figuresDay: null,
      inDoubtSince: null,
      pausedOther: 0,
      budgetMinor: null,
      shareMinor: null,
      spentMinor: null,
      unlistedMinor: null,
      managedRunning: 0,
      fundsLeftMinor: null,
      proposed: 0,
      staffTasks: 0,
      mixedCurrency: false,
    });
  expect(alarm('2027-02-28T23:59:59.999Z')).toEqual({ health: 'ok', reasons: [] });
  expect(alarm('2027-03-01T00:00:00.000Z')).toEqual({ health: 'bad', reasons: ['over_limit'] });
});

/** mulberry32: a small seeded generator, so that a failing run can be repeated. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('a generated run of 2,000 states', () => {
  const random = seeded(411911);
  const int = (below: number) => Math.floor(random() * below);
  const pick = <T>(values: readonly T[]): T => values[int(values.length)] as T;
  const flag = (share = 0.2) => random() < share;
  const amount = () => pick([null, 0, 1, int(200), 9_000, 90_000, 100_000, int(200_000)]);

  const generate = (): AdsHealthFacts => {
    // From 2026 to 2028, so that months of every length and a leap year are met.
    const now = Date.UTC(2026, 0, 1) + int(3 * 365 * 24 * 3600) * 1000;
    const time = (maxSeconds: number) => new Date(now - int(maxSeconds) * 1000).toISOString();
    const day = (back: number) => new Date(now - back * 86_400_000).toISOString().slice(0, 10);
    return {
      now: new Date(now).toISOString(),
      state: pick(['off', 'starting', 'on', 'stopping', null] as const),
      unreadable: flag(),
      alarms: Array.from({ length: pick([0, 0, 1, 2, 6]) }, () => ({
        code: pick([...ORDER, 'ceiling', 'exposure']),
        day: day(int(4)),
      })),
      platforms: Array.from({ length: int(4) }, (_, i) => ({
        platform: pick(['google', 'meta', 'tiktok']) + String(i),
        stoppedAt: flag(0.4) ? time(100_000) : null,
        sealed: flag(),
        breakerOpen: flag(),
        campaigns: pick([0, 0, 1, 5]),
        inFlight: pick([0, 0, 1]),
        readAt: flag(0.8) ? time(20_000) : null,
      })),
      figuresDay: flag(0.7) ? day(int(5)) : null,
      inDoubtSince: flag(0.3) ? time(10_000) : null,
      pausedOther: pick([0, 0, 2]),
      budgetMinor: amount(),
      shareMinor: amount(),
      spentMinor: amount(),
      unlistedMinor: amount(),
      managedRunning: pick([0, 1]),
      fundsLeftMinor: amount(),
      proposed: pick([0, 0, 1]),
      staffTasks: pick([0, 0, 1]),
      mixedCurrency: flag(),
    };
  };
  const run = Array.from({ length: 2000 }, () => {
    const facts = generate();
    return { facts, result: adsHealth(facts) };
  });

  it('meets every reason and every health', () => {
    expect(new Set(run.flatMap((r) => r.result.reasons))).toEqual(new Set(ORDER));
    expect(new Set(run.map((r) => r.result.health))).toEqual(new Set(['ok', 'watch', 'bad', null]));
  });

  it('keeps the reasons single and in the order of the table', () => {
    for (const { result } of run) {
      expect(result.reasons).toEqual(ORDER.filter((r) => result.reasons.some((x) => x === r)));
    }
  });

  it('has null only without reasons, and bad exactly with a bad reason', () => {
    for (const { facts, result } of run) {
      if (result.health === null) {
        expect(result.reasons).toEqual([]);
        expect(facts.unreadable).toBe(false);
      } else {
        expect(result.health === 'ok').toBe(result.reasons.length === 0);
        expect(result.health === 'bad').toBe(result.reasons.some((r) => BAD.includes(r)));
      }
    }
  });
});
