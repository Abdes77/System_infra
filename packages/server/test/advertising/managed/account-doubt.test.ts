// What a search for a lost account means, sentence by sentence of Q41.1224.
import { describe, expect, it } from 'vitest';
import { type FoundAccount, judgeSearch } from '../../../src/advertising/managed/account-doubt.ts';

const SENT = Date.parse('2026-12-01T10:00:00.000Z');
const at = (hours: number) => new Date(SENT + hours * 3_600_000).toISOString();

const hit = (accountId: string, more: Partial<FoundAccount> = {}): FoundAccount => ({
  accountId,
  name: 'Shop [m7]',
  currency: 'EUR',
  hasRoute: false,
  ...more,
});

const search = (more: Partial<Parameters<typeof judgeSearch>[0]> = {}) =>
  judgeSearch({
    hits: [],
    marker: 'm7',
    currency: 'EUR',
    completeReads: 3,
    lastCompleteAt: at(24),
    sentAt: at(0),
    now: at(25),
    pausedSeconds: 0,
    attempt: 1,
    ...more,
  });

describe('hits', () => {
  it('one account with our marker and currency is ours, at any time', () => {
    const early = { completeReads: 0, lastCompleteAt: null, now: at(0.1) };
    expect(search({ ...early, hits: [hit('5')] })).toEqual({
      kind: 'ours',
      accountId: '5',
      others: [],
    });
  });

  it('another currency is not ours and nothing is made again', () => {
    expect(search({ hits: [hit('5', { currency: 'USD' })] })).toEqual({
      kind: 'other_currency',
      accountId: '5',
    });
  });

  it('of several the one with a route wins', () => {
    const hits = [hit('1'), hit('9', { hasRoute: true }), hit('3')];
    expect(search({ hits })).toEqual({ kind: 'ours', accountId: '9', others: ['1', '3'] });
  });

  it('else the lowest id as a number, also with 20 digits', () => {
    const hits = [hit('100000000000000000000'), hit('99999999999999999999'), hit('100')];
    const big = ['99999999999999999999', '100000000000000000000'];
    expect(search({ hits })).toEqual({ kind: 'ours', accountId: '100', others: big });
    expect(search({ hits: [hit('12345678901234567891'), hit('12345678901234567890')] })).toEqual({
      kind: 'ours',
      accountId: '12345678901234567890',
      others: ['12345678901234567891'],
    });
  });

  it('the right currency wins, and every other one with the marker is extra', () => {
    const hits = [hit('1', { currency: 'USD', hasRoute: true }), hit('2')];
    expect(search({ hits })).toEqual({ kind: 'ours', accountId: '2', others: ['1'] });
  });

  it('an account the list repeats is one account', () => {
    expect(search({ hits: [hit('5'), hit('5', { hasRoute: true })] })).toEqual({
      kind: 'ours',
      accountId: '5',
      others: [],
    });
  });

  it.each(['Shop [m7] old', '[m7] Shop', 'Shop[m7]', 'Shop [m77]', 'Shop [m7] '])(
    'the name %j does not end with our marker',
    (name) => {
      expect(search({ hits: [hit('5', { name })] })).toEqual({ kind: 'again' });
    },
  );

  it('refuses a search without a marker', () => {
    expect(() => search({ marker: '' })).toThrow(RangeError);
  });
});

describe('nothing found', () => {
  it('again after three complete reads, the last 24 hours after sentAt', () => {
    expect(search()).toEqual({ kind: 'again' });
    expect(search({ attempt: 2 })).toEqual({ kind: 'again' });
  });

  it('at most three attempts', () => {
    expect(search({ attempt: 3 })).toEqual({ kind: 'too_many_attempts' });
  });

  it('two complete reads and a day are not enough', () => {
    expect(search({ completeReads: 2, now: at(100), lastCompleteAt: at(99) })).toEqual({
      kind: 'wait',
    });
  });

  it('three reads within an hour are not enough, however late it is now', () => {
    expect(search({ lastCompleteAt: at(1), now: at(100) })).toEqual({ kind: 'wait' });
    expect(search({ lastCompleteAt: at(23.999) })).toEqual({ kind: 'wait' });
    expect(search({ lastCompleteAt: null })).toEqual({ kind: 'wait' });
  });

  it('no complete read in 24 allowed hours goes to staff', () => {
    const none = { completeReads: 0, lastCompleteAt: null };
    expect(search({ ...none, now: at(23) })).toEqual({ kind: 'wait' });
    expect(search({ ...none, now: at(24) })).toEqual({ kind: 'ask_staff' });
  });

  it('paused hours do not count', () => {
    const paused = { pausedSeconds: 48 * 3600 };
    expect(search({ ...paused, lastCompleteAt: at(71), now: at(71) })).toEqual({ kind: 'wait' });
    expect(search({ ...paused, lastCompleteAt: at(72), now: at(72) })).toEqual({ kind: 'again' });
    const none = { ...paused, completeReads: 0, lastCompleteAt: null };
    expect(search({ ...none, now: at(71) })).toEqual({ kind: 'wait' });
    expect(search({ ...none, now: at(72) })).toEqual({ kind: 'ask_staff' });
  });
});
