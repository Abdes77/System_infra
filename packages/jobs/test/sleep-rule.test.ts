// TS6CS03: the rule that decides when a dedicated database may sleep (docs/design/part-30.md 2.15,
// autobuild/SPEC.md Q30.42). Pure: every case names its own times, no clock and no database.
import { describe, expect, it } from 'vitest';
import {
  ASK_AGAIN_MS,
  type Asleep,
  decideSleep,
  IDLE_AFTER_MS,
  MAX_SLEEP_MS,
  MIN_SLEEP_MS,
  mayAsk,
  mayWaitDue,
  wakeReason,
} from '../src/index.ts';

const NOW = 1_800_000_000_000;
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

describe('mayAsk', () => {
  it('idle-ten-minutes: false one millisecond before 10 minutes without activity, true at 10 minutes', () => {
    expect(IDLE_AFTER_MS).toBe(10 * MINUTE);
    expect(mayAsk(NOW, NOW)).toBe(false);
    expect(mayAsk(NOW + 599_999, NOW)).toBe(false);
    expect(mayAsk(NOW + 600_000, NOW)).toBe(true);
    expect(mayAsk(NOW + HOUR, NOW)).toBe(true);
  });
});

describe('decideSleep', () => {
  it('next-near: work that is due, or 0, 1 or 299,999 ms away, keeps the database awake', () => {
    expect(MIN_SLEEP_MS).toBe(5 * MINUTE);
    for (const next of [-HOUR, -1, 0, 1, 299_999]) {
      expect(decideSleep(NOW, next), String(next)).toMatchObject({ sleep: false });
    }
    // An answer that is no number is not "nothing to do".
    expect(decideSleep(NOW, Number.NaN)).toEqual({ sleep: false, askAt: NOW + ASK_AGAIN_MS });
  });

  it('ask-again: a database kept awake is never asked again sooner than 60 s, nor before its work is due', () => {
    expect(ASK_AGAIN_MS).toBe(MINUTE);
    const askIn = (next: number) => {
      const d = decideSleep(NOW, next);
      return d.sleep ? null : d.askAt - NOW;
    };
    for (const next of [-HOUR, 0, 1, 59_999, 60_000]) expect(askIn(next)).toBe(60_000);
    expect(askIn(60_001)).toBe(60_001);
    expect(askIn(299_999)).toBe(299_999);
  });

  it('next-far: work 300,000 ms away or later is slept until, reason due, up to one hour', () => {
    for (const next of [300_000, 20 * MINUTE, HOUR]) {
      expect(decideSleep(NOW, next)).toEqual({ sleep: true, until: NOW + next, reason: 'due' });
    }
  });

  it('next-none: nothing to do, or work more than an hour away, sleeps one hour, reason check', () => {
    expect(MAX_SLEEP_MS).toBe(HOUR);
    for (const next of [null, HOUR + 1, 24 * HOUR]) {
      expect(decideSleep(NOW, next)).toEqual({ sleep: true, until: NOW + HOUR, reason: 'check' });
    }
  });
});

describe('wakeReason', () => {
  const asleep = (over: Partial<Asleep> = {}): Asleep => ({
    until: NOW + 20 * MINUTE,
    reason: 'due',
    touchedAt: 1_000,
    ...over,
  });

  it('wake-due: null one millisecond before the next work, due at its time and after', () => {
    expect(wakeReason(NOW, asleep(), 1_000)).toBeNull();
    expect(wakeReason(NOW + 20 * MINUTE - 1, asleep(), 1_000)).toBeNull();
    expect(wakeReason(NOW + 20 * MINUTE, asleep(), 1_000)).toBe('due');
    expect(wakeReason(NOW + HOUR, asleep(), 1_000)).toBe('due');
  });

  it('wake-check: a sleep the longest sleep ended wakes with reason check', () => {
    const d = decideSleep(NOW, null);
    if (!d.sleep) throw new Error('it sleeps');
    const long = asleep({ until: d.until, reason: d.reason });
    expect(wakeReason(NOW + HOUR - 1, long, 1_000)).toBeNull();
    expect(wakeReason(NOW + HOUR, long, 1_000)).toBe('check');
  });

  it('wake-touched: an older, a newer and a first touch all wake at once; the same value does not', () => {
    // Older and newer than the noted one, and than this machine's clock.
    for (const touch of [999, 1_001, NOW - HOUR, NOW + HOUR]) {
      expect(wakeReason(NOW, asleep(), touch), String(touch)).toBe('touched');
    }
    expect(wakeReason(NOW, asleep({ touchedAt: null }), 1_000)).toBe('touched');
    expect(wakeReason(NOW, asleep(), 1_000)).toBeNull();
    expect(wakeReason(NOW, asleep({ touchedAt: null }), null)).toBeNull();
    // The same in the platform's text form, with its microseconds.
    const text = asleep({ touchedAt: '2026-12-22 10:00:00.000001+00' });
    expect(wakeReason(NOW, text, '2026-12-22 10:00:00.000001+00')).toBeNull();
    expect(wakeReason(NOW, text, '2026-12-22 10:00:00.000002+00')).toBe('touched');
    // At its time too, the touch is the reason: there is somebody.
    expect(wakeReason(NOW + HOUR, asleep(), 2_000)).toBe('touched');
  });
});

describe('mayWaitDue', () => {
  /**
   * A lane as TS6CS09a keeps one: one time of the last real claim per schedule. `claim` is one turn
   * at `now`: it claims the schedules that are allowed and due, as `claimSchedules` does.
   */
  function lane(openedAt: number, periods: Record<string, number>, nextRunAt: number) {
    const rows = new Map(
      Object.entries(periods).map(([name, every]) => [name, { every, next: nextRunAt }]),
    );
    const claimedAt = new Map<string, number>();
    const state = { openedAt, touchedAt: null as number | null };
    const allowed = (now: number, name: string) =>
      mayWaitDue(now, { ...state, claimedAt: claimedAt.get(name) ?? null });
    return {
      state,
      rows,
      allowed,
      claim(now: number): string[] {
        const out: string[] = [];
        for (const [name, row] of rows) {
          if (!allowed(now, name) || row.next > now) continue;
          row.next = now + row.every;
          claimedAt.set(name, now);
          out.push(name);
        }
        return out;
      },
    };
  }

  it('may-wait-once: allowed after the opening, not again without a touch, again after one, and again after an hour', () => {
    const openedAt = NOW;
    const at = (now: number, claimedAt: number | null, touchedAt: number | null = null) =>
      mayWaitDue(now, { openedAt, touchedAt, claimedAt });
    expect(at(NOW, null)).toBe(true);
    // Claimed by an earlier lane, before the sleep.
    expect(at(NOW, NOW - 1)).toBe(true);
    expect(at(NOW, NOW)).toBe(false);
    expect(at(NOW + 20 * MINUTE, NOW + SECOND)).toBe(false);
    // A touch seen after the claim allows it again; one the claim came after does not.
    expect(at(NOW + 20 * MINUTE, NOW + SECOND, NOW + 5 * MINUTE)).toBe(true);
    expect(at(NOW + 20 * MINUTE, NOW + 5 * MINUTE, NOW + 5 * MINUTE)).toBe(false);
    expect(at(NOW + 20 * MINUTE, NOW + 6 * MINUTE, NOW + 5 * MINUTE)).toBe(false);
    // An hour after its last claim, and not one millisecond sooner.
    expect(at(NOW + SECOND + HOUR - 1, NOW + SECOND)).toBe(false);
    expect(at(NOW + SECOND + HOUR, NOW + SECOND)).toBe(true);
  });

  it('may-wait-once: a schedule not due yet at the opening or the touch stays allowed and is claimed when it becomes due', () => {
    const l = lane(NOW, { counts: 10 * MINUTE }, NOW + 3 * MINUTE);
    expect(l.claim(NOW)).toEqual([]);
    expect(l.claim(NOW + 2 * MINUTE)).toEqual([]);
    expect(l.claim(NOW + 3 * MINUTE)).toEqual(['counts']);
    // Due again at 13 minutes, but nothing was written.
    expect(l.claim(NOW + 13 * MINUTE)).toEqual([]);
    // A touch at 14 minutes, right after which it is due; one at 15 minutes, 9 before it is.
    l.state.touchedAt = NOW + 14 * MINUTE;
    expect(l.claim(NOW + 14 * MINUTE)).toEqual(['counts']);
    l.state.touchedAt = NOW + 15 * MINUTE;
    expect(l.claim(NOW + 15 * MINUTE)).toEqual([]);
    expect(l.allowed(NOW + 23 * MINUTE, 'counts')).toBe(true);
    expect(l.claim(NOW + 24 * MINUTE)).toEqual(['counts']);
  });

  it("may-wait-once: two schedules do not use up each other's turn", () => {
    const l = lane(NOW, { counts: 10 * MINUTE, measure: 15 * MINUTE }, NOW);
    const measure = l.rows.get('measure');
    if (!measure) throw new Error('measure is a row');
    measure.next = NOW + 5 * MINUTE;
    expect(l.claim(NOW)).toEqual(['counts']);
    expect(l.claim(NOW + 5 * MINUTE)).toEqual(['measure']);
    expect(l.claim(NOW + 20 * MINUTE)).toEqual([]);
    l.state.touchedAt = NOW + 16 * MINUTE;
    expect(l.claim(NOW + 16 * MINUTE)).toEqual(['counts']);
    expect(l.claim(NOW + 20 * MINUTE)).toEqual(['measure']);
  });

  it('may-wait-once: a period of 3,600 s that falls due 10 s after each hourly wake runs every hour, beside one due at the wake', () => {
    const l = lane(NOW, { fill: HOUR, counts: 10 * MINUTE }, NOW);
    const fill = l.rows.get('fill');
    if (!fill) throw new Error('fill is a row');
    fill.next = NOW + 10 * SECOND;
    const claims: Record<string, number[]> = { fill: [], counts: [] };
    for (let hour = 0; hour < 6; hour++) {
      // The database wakes, stays awake 11 minutes with a turn every 10 s, and sleeps again.
      const wake = NOW + hour * HOUR;
      l.state.openedAt = wake;
      for (let now = wake; now < wake + 11 * MINUTE; now += 10 * SECOND) {
        for (const name of l.claim(now)) claims[name]?.push(now - NOW);
      }
    }
    expect(claims.fill).toEqual([0, 1, 2, 3, 4, 5].map((h) => h * HOUR + 10 * SECOND));
    expect(claims.counts).toEqual([0, 1, 2, 3, 4, 5].map((h) => h * HOUR));
  });
});
