import { describe, expect, it } from 'vitest';
import {
  ANSWERS,
  answerOf,
  type ReadCame,
  type ReadStart,
  readFrom,
} from '../../../src/advertising/leads/read-rules.ts';
import { LEAD_RULES, type LeadRulePlatform } from '../../../src/advertising/leads/rules.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NOW = '2026-06-15T12:00:00.000Z';
const ago = (ms: number) => new Date(Date.parse(NOW) - ms).toISOString();
const start = (over: Partial<ReadStart> = {}): ReadStart => ({
  heldFrom: ago(300 * DAY),
  lastCompleteAt: ago(5 * MINUTE),
  deepAt: ago(HOUR),
  rule: LEAD_RULES.meta,
  now: NOW,
  ...over,
});

describe('readFrom (Q41.1621)', () => {
  it.each([
    ['meta', HOUR],
    ['google', DAY],
    ['linkedin', HOUR],
    ['tiktok', HOUR],
  ] as const)('%s reaches back its overlap', (platform, overlap) => {
    const got = readFrom(start({ rule: LEAD_RULES[platform] }));
    expect(got).toEqual({ from: ago(5 * MINUTE + overlap), deep: false, maybeLost: null });
  });

  it('reaches 7 days back once a day, in place of the overlap', () => {
    for (const deepAt of [null, ago(DAY)]) {
      expect(readFrom(start({ deepAt }))).toMatchObject({
        from: ago(5 * MINUTE + 7 * DAY),
        deep: true,
      });
    }
    expect(readFrom(start({ deepAt: ago(DAY - 1) })).deep).toBe(false);
  });

  it('never asks before the hold, and begins there when nothing was complete', () => {
    expect(readFrom(start({ heldFrom: ago(MINUTE * 20) })).from).toBe(ago(20 * MINUTE));
    expect(readFrom(start({ heldFrom: ago(2 * DAY), lastCompleteAt: null })).from).toBe(
      ago(2 * DAY),
    );
  });

  it.each([
    ['meta', HOUR, null],
    ['meta', 3 * DAY, null],
    ['google', 3 * DAY, null],
    ['google', 70 * DAY, 60 * DAY],
    ['meta', 100 * DAY, 90 * DAY],
  ] as const)('%s after an outage of %i ms', (platform, outage, kept) => {
    const got = readFrom(
      start({ rule: LEAD_RULES[platform], lastCompleteAt: ago(outage), deepAt: ago(HOUR) }),
    );
    const overlap = LEAD_RULES[platform].overlapMinutes * MINUTE;
    if (kept === null) {
      expect(got).toMatchObject({ from: ago(outage + overlap), maybeLost: null });
    } else {
      expect(got).toMatchObject({
        from: ago(kept),
        maybeLost: { from: ago(outage), to: ago(kept) },
      });
    }
  });

  it('cuts an overlap at what is kept without calling anything lost', () => {
    const rule = LEAD_RULES.meta;
    expect(readFrom(start({ rule, lastCompleteAt: ago(90 * DAY) }))).toMatchObject({
      from: ago(90 * DAY),
      maybeLost: null,
    });
    expect(readFrom(start({ rule, lastCompleteAt: ago(90 * DAY + 1) })).maybeLost).toEqual({
      from: ago(90 * DAY + 1),
      to: ago(90 * DAY),
    });
    // Never read, and held longer than the platform keeps.
    expect(readFrom(start({ lastCompleteAt: null })).maybeLost).toEqual({
      from: ago(300 * DAY),
      to: ago(90 * DAY),
    });
  });

  // Europe/Stockholm: 29 March 2026 has 23 hours, 25 October 2026 has 25.
  it.each([
    ['23', '2026-03-29T21:30:00.000Z'],
    ['23', '2026-03-29T22:30:00.000Z'],
    ['25', '2026-10-25T22:30:00.000Z'],
    ['25', '2026-10-25T23:30:00.000Z'],
  ])('a day of %s hours at a platform that asks in days (%s)', (_hours, last) => {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Stockholm' });
    const got = readFrom(
      start({
        rule: LEAD_RULES.google,
        heldFrom: '2026-01-01T00:00:00.000Z',
        lastCompleteAt: last,
        deepAt: last,
        now: last,
      }),
    );
    // The day that holds `from` begins before it: every lead of the 24 hours before the last
    // complete read is in the days asked for.
    const earliest = new Date(Date.parse(last) - DAY);
    expect(got.from).toBe(earliest.toISOString());
    expect(day.format(new Date(got.from)) <= day.format(earliest)).toBe(true);
  });
});

// The table of Q41.1621 point 6 and of Q41.1625, written down from the requirement: what came,
// the cursor (also at a platform that starts again), counted, wait in minutes of the first
// failure, alarm.
type Line = [
  string,
  ReadCame,
  'keep' | 'drop',
  'keep' | 'drop' | null,
  boolean,
  number | null,
  string | null,
];
const sent = (reason: string): ReadCame => ({ kind: 'not_sent', reason });
const error = (cls: string): ReadCame => ({ kind: 'error', class: cls });
const TABLE: Line[] = [
  ['paced', sent('paced'), 'keep', 'keep', false, 2, null],
  ['platform_stopped', sent('platform_stopped'), 'keep', 'keep', false, 10, null],
  ['not_available', sent('not_available'), 'keep', 'keep', false, 10, null],
  ['feature_off', sent('feature_off'), 'keep', 'keep', false, 10, null],
  ['sign_in_again', sent('sign_in_again'), 'keep', 'keep', true, 360, 'leads_no_access'],
  ['no_account', sent('no_account'), 'drop', 'drop', false, null, null],
  ['wrong_account', sent('wrong_account'), 'drop', 'drop', false, null, null],
  ['route_gone', { kind: 'route_gone' }, 'drop', 'drop', false, null, null],
  ['no_proof', { kind: 'no_proof' }, 'drop', 'drop', false, 15, null],
  ['lost', { kind: 'lost' }, 'keep', null, true, 1, null],
  ['auth', error('auth'), 'keep', null, true, 360, 'leads_no_access'],
  ['permission', error('permission'), 'keep', null, true, 360, 'leads_no_access'],
  ['rate', error('rate'), 'keep', null, true, 2, null],
  ...[
    'quota',
    'policy',
    'billing',
    'invalid',
    'notFound',
    'conflict',
    'transient',
    'unknown',
    'new',
  ].map((cls): Line => [cls, error(cls), 'keep', null, true, 1, null]),
  ['too_old', { kind: 'too_old' }, 'drop', 'drop', true, 1, 'leads_behind'],
  ['unknown reason', sent('something_new'), 'keep', 'keep', true, 1, null],
  ['reason named like a member', sent('constructor'), 'keep', 'keep', true, 1, null],
];

describe('answers of a read (Q41.1621, Q41.1625)', () => {
  it.each(TABLE)('%s', (_name, came, cursor, restarting, counted, minutes, alarm) => {
    for (const platform of Object.keys(LEAD_RULES) as LeadRulePlatform[]) {
      const rule = LEAD_RULES[platform];
      const got = answerOf(came, { rule, failures: 0, retryAfterMs: 2 * MINUTE });
      expect(got).toEqual({
        cursor: rule.afterError === 'restart' ? restarting : cursor,
        counted,
        failures: counted ? 1 : 0,
        waitMs: minutes === null ? null : minutes * MINUTE,
        alarm,
      });
    }
  });

  it('has 16 rows: the lines of the table, and no other', () => {
    expect(Object.keys(ANSWERS)).toHaveLength(16);
  });

  it('waits 1, 5, 15, then 60 minutes by the number of failures', () => {
    const waits = [0, 1, 2, 3, 4, 20].map(
      (failures) =>
        answerOf({ kind: 'lost' }, { rule: LEAD_RULES.meta, failures, retryAfterMs: null }).waitMs,
    );
    expect(waits).toEqual([1, 5, 15, 60, 60, 60].map((m) => m * MINUTE));
  });

  it('takes the named time of a rate answer, or the steps without one', () => {
    const rate = (platform: LeadRulePlatform, retryAfterMs: number | null, failures: number) =>
      answerOf(error('rate'), { rule: LEAD_RULES[platform], failures, retryAfterMs }).waitMs;
    expect(rate('meta', 1000, 3)).toBe(1000);
    expect(rate('meta', null, 2)).toBe(15 * MINUTE);
    // A read that starts again never waits less than its step.
    expect(rate('tiktok', 1000, 3)).toBe(60 * MINUTE);
    expect(rate('tiktok', 2 * HOUR, 3)).toBe(2 * HOUR);
    expect(
      answerOf(sent('paced'), { rule: LEAD_RULES.meta, failures: 3, retryAfterMs: null }).waitMs,
    ).toBe(MINUTE);
  });
});
