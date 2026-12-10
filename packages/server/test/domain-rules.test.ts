// The clock rules of custom-domain safety (packages/server/src/domain-rules.ts, docs/design/
// part-01.md 2.7, item 1.10): each boundary of `domainAction` with a fake clock, one millisecond
// before it, at it and after it, and the outcome rule of a check.
import { describe, expect, it } from 'vitest';
import {
  CHECK_INTERVAL_MS,
  type CheckOutcome,
  checkOutcomeOf,
  checkRecord,
  checkRecordArgument,
  type DomainClocks,
  deactivatesAt,
  domainAction,
  FAILURE_LIMIT_MS,
  PENDING_EXPIRY_MS,
  pendingExpiresAt,
} from '../src/domain-rules.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The fake clock: a fixed instant, and instants relative to it. */
const NOW = new Date('2026-12-08T12:00:00.000Z');
const ago = (ms: number): Date => new Date(NOW.getTime() - ms);

const pending = (requestedAgo: number): DomainClocks => ({
  status: 'pending',
  requestedAt: ago(requestedAgo),
  checkedAt: null,
  failingSince: null,
});
const active = (clocks: { checked?: number | null; failing?: number | null }): DomainClocks => ({
  status: 'active',
  requestedAt: ago(30 * DAY),
  checkedAt: clocks.checked == null ? null : ago(clocks.checked),
  failingSince: clocks.failing == null ? null : ago(clocks.failing),
});

describe('the constants', () => {
  it('are 7 days, 60 minutes and 48 hours', () => {
    expect(PENDING_EXPIRY_MS).toBe(7 * DAY);
    expect(CHECK_INTERVAL_MS).toBe(60 * MINUTE);
    expect(FAILURE_LIMIT_MS).toBe(48 * HOUR);
    expect(pendingExpiresAt(NOW).toISOString()).toBe('2026-12-15T12:00:00.000Z');
    expect(deactivatesAt(NOW).toISOString()).toBe('2026-12-10T12:00:00.000Z');
  });
});

describe('domainAction: a pending domain', () => {
  it.each([
    ['just requested', 0, 'none'],
    ['6 days old', 6 * DAY, 'none'],
    ['one millisecond short of 7 days', 7 * DAY - 1, 'none'],
    ['exactly 7 days old', 7 * DAY, 'expire'],
    ['7 days and one millisecond old', 7 * DAY + 1, 'expire'],
    ['30 days old', 30 * DAY, 'expire'],
  ] as const)('%s: %s', (_what, age, action) => {
    expect(domainAction(pending(age), NOW)).toBe(action);
  });

  it('is never checked or deactivated, whatever its other clocks say', () => {
    const row = { ...pending(DAY), checkedAt: null, failingSince: ago(100 * DAY) };
    expect(domainAction(row, NOW)).toBe('none');
  });

  it('expires at its own time as the clock moves on', () => {
    const row = pending(0);
    expect(domainAction(row, new Date(NOW.getTime() + 7 * DAY - 1))).toBe('none');
    expect(domainAction(row, new Date(NOW.getTime() + 7 * DAY))).toBe('expire');
  });
});

describe('domainAction: an active domain', () => {
  it.each([
    ['never checked', { checked: null }, 'check'],
    ['checked just now', { checked: 0 }, 'none'],
    ['checked 59 minutes ago', { checked: 59 * MINUTE }, 'none'],
    ['checked one millisecond short of 60 minutes ago', { checked: 60 * MINUTE - 1 }, 'none'],
    ['checked exactly 60 minutes ago', { checked: 60 * MINUTE }, 'check'],
    ['checked 60 minutes and one millisecond ago', { checked: 60 * MINUTE + 1 }, 'check'],
    ['checked a day ago', { checked: DAY }, 'check'],
  ] as const)('%s: %s', (_what, clocks, action) => {
    expect(domainAction(active(clocks), NOW)).toBe(action);
  });

  it.each([
    ['failing one millisecond short of 48 hours, checked just now', 48 * HOUR - 1, 0, 'none'],
    ['failing one millisecond short of 48 hours, check due', 48 * HOUR - 1, HOUR, 'check'],
    ['failing exactly 48 hours, checked just now', 48 * HOUR, 0, 'deactivate'],
    ['failing exactly 48 hours, check due', 48 * HOUR, HOUR, 'deactivate'],
    ['failing 48 hours and one millisecond', 48 * HOUR + 1, 0, 'deactivate'],
    ['failing for a week, never checked since', 7 * DAY, null, 'deactivate'],
    ['failing for an hour, check due', HOUR, HOUR, 'check'],
  ] as const)('%s: %s', (_what, failing, checked, action) => {
    expect(domainAction(active({ failing, checked }), NOW)).toBe(action);
  });

  it('is deactivated at its own time as the clock moves on', () => {
    const row = active({ failing: 0, checked: 0 });
    expect(domainAction(row, new Date(NOW.getTime() + 48 * HOUR - 1))).toBe('check');
    expect(domainAction(row, new Date(NOW.getTime() + 48 * HOUR))).toBe('deactivate');
  });

  it('never expires, however old its request is', () => {
    expect(domainAction({ ...active({ checked: 0 }), requestedAt: ago(365 * DAY) }, NOW)).toBe(
      'none',
    );
  });

  it('a status it does not know: none', () => {
    const row = { ...active({ checked: null }), status: 'other' } as unknown as DomainClocks;
    expect(domainAction(row, NOW)).toBe('none');
  });
});

describe('the outcome rule of a check', () => {
  it.each([
    ['verified', { verified: true }, 'success', true],
    ['not verified', { verified: false }, 'failure', false],
    ['an error of the hosting adapter', { error: new Error('hosting down') }, 'nothing', null],
    ['an error that is not an Error', { error: 'timeout' }, 'nothing', null],
  ] as [string, CheckOutcome, string, boolean | null][])(
    '%s records %s',
    (_what, outcome, record, argument) => {
      expect(checkRecord(outcome)).toBe(record);
      expect(checkRecordArgument(outcome)).toBe(argument);
    },
  );

  it('checkOutcomeOf: the answer of the hosting, or its error as the outcome that records nothing', async () => {
    expect(await checkOutcomeOf(async () => ({ verified: true }))).toEqual({ verified: true });
    expect(await checkOutcomeOf(async () => ({ verified: false }))).toEqual({ verified: false });
    const failed = await checkOutcomeOf(async () => {
      throw new Error('hosting down');
    });
    expect(checkRecord(failed)).toBe('nothing');
  });

  it('the 48-hour clock: an adapter error neither starts nor resets it', () => {
    // Simulates `domain_check_record` on a row: what each outcome leaves in `failingSince`.
    const apply = (failingSince: Date | null, outcome: CheckOutcome, at: Date): Date | null => {
      const ok = checkRecordArgument(outcome);
      if (ok === null) return failingSince;
      return ok ? null : (failingSince ?? at);
    };
    const t0 = NOW;
    const t1 = new Date(NOW.getTime() + HOUR);
    const t2 = new Date(NOW.getTime() + 2 * HOUR);
    // An error on a healthy domain does not start the clock.
    expect(apply(null, { error: new Error('x') }, t0)).toBeNull();
    // A failure starts it; a second failure does not move it; an error does not reset it.
    const started = apply(null, { verified: false }, t0);
    expect(started).toEqual(t0);
    expect(apply(started, { verified: false }, t1)).toEqual(t0);
    expect(apply(started, { error: new Error('x') }, t2)).toEqual(t0);
    // A success resets it.
    expect(apply(started, { verified: true }, t2)).toBeNull();
  });
});
