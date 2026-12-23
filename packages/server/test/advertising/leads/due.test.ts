import { describe, expect, it } from 'vitest';
import { missedBell, type NextRead, nextReadAt } from '../../../src/advertising/leads/due.ts';
import { LEAD_RULES } from '../../../src/advertising/leads/rules.ts';

const NOW = '2026-03-10T12:00:00.000Z';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const at = (ms: number) => new Date(Date.parse(NOW) + ms).toISOString();

const quietBells = { subscribed: false, missedBellAt: null, belledAt: null, readBegan: NOW };
const input = (over: Partial<NextRead> = {}): NextRead => ({
  rule: LEAD_RULES.meta,
  bindingMinutes: null,
  campaignActiveAt: NOW,
  bells: null,
  expected: [],
  key: 'k',
  now: NOW,
  ...over,
});
/** The minutes until the next read, checked to be at most 10 % early and never late. */
function after(over: Partial<NextRead>, minutes: number): void {
  const got = (Date.parse(nextReadAt(input(over))) - Date.parse(NOW)) / MINUTE;
  expect(got).toBeLessThanOrEqual(minutes);
  expect(got).toBeGreaterThanOrEqual(minutes * 0.9);
}

describe('nextReadAt: the interval (Q41.1620)', () => {
  it('is the higher of the table and the binding', () => {
    after({}, 5);
    after({ rule: LEAD_RULES.linkedin }, 10);
    after({ bindingMinutes: 30 }, 30);
    after({ bindingMinutes: 1 }, 5);
  });

  it('is the poll interval while a campaign is or was active in the last 7 days', () => {
    after({ campaignActiveAt: at(-7 * DAY) }, 5);
    after({ campaignActiveAt: at(-7 * DAY - 1) }, 360);
    after({ campaignActiveAt: null }, 360);
    after({ campaignActiveAt: null, bindingMinutes: 720 }, 720);
  });

  it('is 60 minutes while bells work', () => {
    const bells = { ...quietBells, subscribed: true };
    after({ bells }, 60);
    after({ bells: { ...bells, subscribed: false } }, 5);
    after({ bells: { ...bells, missedBellAt: at(-7 * DAY) } }, 5);
    after({ bells: { ...bells, missedBellAt: at(-7 * DAY - 1) } }, 60);
    // No bell at this platform; no campaign: the 6 hours; a slower binding wins.
    after({ rule: LEAD_RULES.linkedin, bells }, 10);
    after({ bells, campaignActiveAt: null }, 360);
    after({ bells, bindingMinutes: 120 }, 120);
  });

  it('is up to 10 % earlier by the key, spread, and never later', () => {
    const early: number[] = [];
    for (let i = 0; i < 1000; i++) {
      const next = Date.parse(nextReadAt(input({ key: `read-${i}`, bindingMinutes: 100 })));
      early.push((Date.parse(at(100 * MINUTE)) - next) / (100 * MINUTE));
    }
    expect(Math.min(...early)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...early)).toBeLessThanOrEqual(0.1);
    for (let tenth = 0; tenth < 10; tenth++) {
      const here = early.filter((e) => e >= tenth / 100 && e < (tenth + 1) / 100).length;
      expect(here).toBeGreaterThan(50);
      expect(here).toBeLessThan(150);
    }
    expect(nextReadAt(input({ key: 'same' }))).toBe(nextReadAt(input({ key: 'same' })));
  });
});

describe('nextReadAt: after a bell (Q41.1620)', () => {
  const bells = { ...quietBells, subscribed: true };

  it('is at once when a bell rang since the last read began', () => {
    const rang = { ...bells, readBegan: at(-MINUTE), belledAt: at(-MINUTE) };
    expect(nextReadAt(input({ bells: rang }))).toBe(NOW);
    expect(nextReadAt(input({ rule: LEAD_RULES.google, bells: rang }))).toBe(NOW);
    expect(nextReadAt(input({ bells: { ...rang, readBegan: null } }))).toBe(NOW);
    after({ bells: { ...rang, belledAt: at(-MINUTE - 1) } }, 60);
  });

  it.each([
    [0, 1],
    [1, 5],
    [5, 15],
  ])('reads at Meta again: last read %i minutes after the bell, next %i', (read, step) => {
    const rang = at(-read * MINUTE);
    const got = nextReadAt(
      input({ bells: { ...bells, readBegan: NOW, belledAt: null }, expected: [rang] }),
    );
    expect(got).toBe(new Date(Date.parse(rang) + step * MINUTE).toISOString());
  });

  it('stops after 15 minutes, and takes a step that is overdue at once', () => {
    after({ bells, expected: [at(-15 * MINUTE)] }, 60);
    expect(
      nextReadAt(
        input({ bells: { ...bells, readBegan: at(-9 * MINUTE) }, expected: [at(-10 * MINUTE)] }),
      ),
    ).toBe(NOW);
  });

  it('takes the earliest of several expected leads, and no expected ids elsewhere', () => {
    const expected = [at(-6 * MINUTE), at(-30_000)];
    expect(nextReadAt(input({ bells, expected }))).toBe(at(30_000));
    after({ rule: LEAD_RULES.google, bells, expected }, 60);
  });
});

describe('missedBell (Q41.1620)', () => {
  const found = (readAfter: number, bell: number | null) =>
    missedBell({
      at: NOW,
      readBegan: at(readAfter),
      bellAt: bell === null ? null : at(bell),
    });

  it('needs a read 10 minutes or more after the lead and no bell since it', () => {
    expect(found(10 * MINUTE, null)).toBe(true);
    expect(found(10 * MINUTE - 1, null)).toBe(false);
    expect(found(10 * MINUTE, -1)).toBe(true);
    expect(found(10 * MINUTE, 0)).toBe(false);
    expect(found(DAY, MINUTE)).toBe(false);
  });
});
