// @vitest-environment node
// What becomes of the two names (Q41.1547), against `cases/names.json`, and how long a reading of
// them is fresh.
import { describe, expect, it } from 'vitest';
import { isFresh } from '../../../../src/advertising/platforms/meta/fresh.ts';
import { judgeNames, namesState } from '../../../../src/advertising/platforms/meta/names.ts';
import { type NamesCase, namesCases } from './cases/judgments.ts';

/** What we would set; null when a name of it is not known. */
function wantedOf(c: NamesCase) {
  const beneficiary = c.legalName?.trim();
  const payor = c.origin === 'managed' ? c.payerName?.trim() : beneficiary;
  return payor && beneficiary ? { payor, beneficiary } : null;
}

describe('the names', () => {
  it.each(namesCases().map((c) => [c.id, c] as const))('%s', (_id, c) => {
    expect(namesState(c.stands, wantedOf(c))).toBe(c.state);
    expect(judgeNames(c, c.stands)).toEqual(c.then);
  });

  const none = { payor: null, beneficiary: null };
  const managed = {
    origin: 'managed' as const,
    legalName: 'Example Bakery',
    payerName: 'Example Ads Ltd',
  };

  it('are sent without the spaces around them', () => {
    const given = { ...managed, legalName: '\t Example Bakery\n', payerName: ' Example Ads Ltd ' };
    expect(judgeNames(given, none)).toEqual({
      set: { payor: 'Example Ads Ltd', beneficiary: 'Example Bakery' },
    });
  });

  it.each(['\u200b', '...', ' - ', '\u200b\u200d'])('nobody can read %j', (blank) => {
    expect(judgeNames({ ...managed, legalName: blank }, none)).toEqual({
      refuse: 'dsa_name_missing',
    });
    expect(judgeNames({ ...managed, payerName: blank }, none)).toEqual({
      refuse: 'our_name_missing',
    });
    expect(namesState({ payor: blank, beneficiary: blank }, null)).toBe('missing');
    expect(namesState({ payor: blank, beneficiary: 'Example Bakery' }, null)).toBe('half');
    const connected = { ...managed, origin: 'connected' as const };
    expect(judgeNames(connected, { payor: blank, beneficiary: 'Somebody' })).toEqual({
      refuse: 'dsa_unclear',
    });
  });

  it('takes a name that the wire cannot send for missing, and leaves one that stands there', () => {
    expect(judgeNames({ ...managed, legalName: 'Example\tBakery' }, none)).toEqual({
      refuse: 'dsa_name_missing',
    });
    const connected = { ...managed, origin: 'connected' as const };
    const stands = { payor: 'Some\tbody', beneficiary: 'Some body' };
    expect(judgeNames(connected, stands)).toEqual({ keep: true });
  });

  it('never returns one name without the other', () => {
    const pool = [null, '', ' ', '\u200b', 'A', ' B ', '7', 'a\tb', 'x'.repeat(513)];
    // A small fixed generator, so that a failure can be made again.
    let seed = 1;
    const pick = () => {
      seed = (seed * 48271) % 2147483647;
      return pool[seed % pool.length] ?? null;
    };
    let sets = 0;
    for (let i = 0; i < 300; i += 1) {
      const given = {
        origin: i % 2 ? ('managed' as const) : ('connected' as const),
        legalName: pick(),
        payerName: pick(),
      };
      const then = judgeNames(given, { payor: pick(), beneficiary: pick() });
      expect(Object.keys(then)).toHaveLength(1);
      if (!('set' in then)) continue;
      sets += 1;
      expect(Object.keys(then.set).sort()).toEqual(['beneficiary', 'payor']);
      for (const name of Object.values(then.set)) expect(name).toMatch(/^(A|B|7)$/);
    }
    expect(sets).toBeGreaterThan(0);
  });
});

describe('isFresh', () => {
  const read = '2026-12-22T12:00:00.000Z';

  it.each([
    ['2026-12-22T12:00:00.000Z', true],
    ['2026-12-22T12:00:59.999Z', true],
    ['2026-12-22T12:01:00.000Z', false],
    ['2026-12-22T11:59:59.999Z', false],
  ])('at %s: %s', (now, fresh) => {
    expect(isFresh(read, now)).toBe(fresh);
  });

  it.each(['', 'today', '2026-12-22', '2026-12-22T12:00:00', '2026-02-30T12:00:00Z'])(
    'throws for %j',
    (instant) => {
      expect(() => isFresh(instant, read)).toThrow('not_an_instant');
      expect(() => isFresh(read, instant)).toThrow('not_an_instant');
    },
  );
});
