// TADOS02a: the reader of the worked states of `adsHealth` (Q41.1911). It proves that the list is
// whole and agrees with itself; it computes no health. `health.test.ts` (TADOS04) runs the function.
import { describe, expect, it } from 'vitest';
import { HEALTH_CASES } from './cases/health.ts';

/** The reasons of Q41.1911 in the order of its table. */
const BAD = [
  'over_limit',
  'pause_failed',
  'wrong_account',
  'created_twice',
  'feature_off_running',
  'runs_though_stopped',
  'figures_missing',
  'in_doubt',
];
const WATCH = [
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
];
const TABLE = [...BAD, ...WATCH];
/** The reasons that are alarms: they count today and yesterday (UTC), and no longer. */
const ALARMS = [...BAD.slice(0, 5), ...WATCH.slice(6, 13)];
/** The day that many days before the day of `now`. */
const daysBack = (now: string, days: number) =>
  new Date(Date.parse(now) - days * 86_400_000).toISOString().slice(0, 10);

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
/** A real day or time in the one form the facts use. */
const isTime = (t: string) => ISO.test(t) && new Date(t).toISOString() === t;
const isDay = (d: string) => isTime(`${d}T00:00:00.000Z`);

describe('the worked states of health', () => {
  it('are at least 40, each with a name of its own', () => {
    expect(HEALTH_CASES.length).toBeGreaterThanOrEqual(40);
    expect(new Set(HEALTH_CASES.map((c) => c.name)).size).toBe(HEALTH_CASES.length);
    expect(HEALTH_CASES.filter((c) => c.name.trim() === '')).toEqual([]);
  });

  it('are different states', () => {
    const states = new Map<string, string[]>();
    for (const c of HEALTH_CASES) {
      const key = JSON.stringify(c.facts);
      states.set(key, [...(states.get(key) ?? []), c.name]);
    }
    expect([...states.values()].filter((names) => names.length > 1)).toEqual([]);
  });

  it.each(TABLE)('have %s alone and beside other reasons', (reason) => {
    const having = HEALTH_CASES.filter((c) => c.reasons.includes(reason));
    expect(having.some((c) => c.reasons.length === 1)).toBe(true);
    expect(having.some((c) => c.reasons.length > 1)).toBe(true);
  });

  it.each(ALARMS)('have the alarm %s of today, of yesterday and of the day before', (code) => {
    // The states in which the alarm stands on this one day only, but for those without a health.
    const on = (days: number) =>
      HEALTH_CASES.filter(({ facts, health }) => {
        const own = facts.alarms.filter((a) => a.code === code);
        const only = own.length > 0 && own.every((a) => a.day === daysBack(facts.now, days));
        return only && health !== null;
      });
    for (const [days, counts] of [
      [0, true],
      [1, true],
      [2, false],
    ] as const) {
      expect(on(days).length).toBeGreaterThan(0);
      expect(on(days).filter((c) => c.reasons.includes(code) !== counts)).toEqual([]);
    }
  });

  it('have every health, and null', () => {
    expect(new Set(HEALTH_CASES.map((c) => c.health))).toEqual(
      new Set(['ok', 'watch', 'bad', null]),
    );
  });
});

describe.each(HEALTH_CASES)('$name', ({ facts, health, reasons }) => {
  it('names reasons of the table, each once and in its order', () => {
    expect(reasons).toEqual(TABLE.filter((r) => reasons.includes(r)));
  });

  it('has the health of its worst reason, and null only without reasons', () => {
    if (health === null) {
      expect(reasons).toEqual([]);
      expect(facts.unreadable).toBe(false);
      expect(['off', null]).toContain(facts.state);
    } else if (reasons.length === 0) expect(health).toBe('ok');
    else expect(health).toBe(reasons.some((r) => BAD.includes(r)) ? 'bad' : 'watch');
  });

  it('says unreadable exactly when the tenant could not be read', () => {
    expect(reasons.includes('unreadable')).toBe(facts.unreadable);
  });

  it('has facts that can stand together', () => {
    const times = [
      facts.now,
      facts.inDoubtSince,
      ...facts.platforms.flatMap((p) => [p.stoppedAt, p.readAt]),
    ].filter((t) => t !== null);
    expect(times.filter((t) => !isTime(t))).toEqual([]);
    expect(times.filter((t) => t > facts.now)).toEqual([]);

    const days = [facts.figuresDay, ...facts.alarms.map((a) => a.day)].filter((d) => d !== null);
    expect(days.filter((d) => !isDay(d))).toEqual([]);
    expect(days.filter((d) => d > facts.now.slice(0, 10))).toEqual([]);

    const numbers = [
      facts.pausedOther,
      facts.budgetMinor,
      facts.shareMinor,
      facts.spentMinor,
      facts.unlistedMinor,
      facts.managedRunning,
      facts.fundsLeftMinor,
      facts.proposed,
      facts.staffTasks,
      ...facts.platforms.flatMap((p) => [p.campaigns, p.inFlight]),
    ].filter((n) => n !== null);
    expect(numbers.filter((n) => !Number.isSafeInteger(n) || n < 0)).toEqual([]);

    const names = facts.platforms.map((p) => p.platform);
    expect(new Set(names).size).toBe(names.length);
    const campaigns = facts.platforms.reduce((sum, p) => sum + p.campaigns, 0);
    const inFlight = facts.platforms.reduce((sum, p) => sum + p.inFlight, 0);
    // Figures have a day exactly when a campaign runs; a change in doubt is a change in flight.
    expect(facts.figuresDay === null).toBe(campaigns === 0);
    if (facts.inDoubtSince !== null) expect(inFlight).toBeGreaterThan(0);
    if (facts.managedRunning > 0) expect(campaigns).toBeGreaterThanOrEqual(facts.managedRunning);
  });
});
