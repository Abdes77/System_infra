// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  ID_PATTERN,
  isCleanText,
  KEY_PATTERN,
  LANGUAGE_PATTERN,
  PHONE_PATTERN,
  SITE_LIMITS,
  TIME_PATTERN,
} from '../src/index.ts';
import { KEPT, REFUSED } from './text-cases.ts';

describe('isCleanText', () => {
  it.each(REFUSED)('refuses %s alone, first, inside and last', (_name, c) => {
    for (const text of [c, `${c}ab`, `a${c}b`, `ab${c}`]) expect(isCleanText(text)).toBe(false);
  });

  it.each(KEPT)('keeps %s', (_name, c) => {
    for (const text of [c, `${c}ab`, `a${c}b`, `ab${c}`]) expect(isCleanText(text)).toBe(true);
  });

  it('refuses a pair the wrong way round and two first halves', () => {
    expect(isCleanText('\udc00\ud800')).toBe(false);
    expect(isCleanText('\ud800\ud800\udc00')).toBe(false);
    expect(isCleanText('')).toBe(true);
  });
});

describe('the patterns', () => {
  const cases: [string, RegExp, string[], string[]][] = [
    [
      'key',
      KEY_PATTERN,
      ['a', 'about-us', 'a1', 'a'.repeat(40)],
      ['', 'A', '1a', '-a', 'a_b', 'a b', 'å', 'a\n', 'a'.repeat(41), '__proto__'],
    ],
    [
      'id',
      ID_PATTERN,
      ['a', '0', 'A-b_c', '0'.repeat(64)],
      ['', '-a', '_a', 'a.b', 'a/b', 'a\n', '0'.repeat(65), '__proto__'],
    ],
    [
      'language',
      LANGUAGE_PATTERN,
      ['sv', 'ckb', 'en-GB', 'zh-Hant', 'zh-Hant-TW', 'es-419'],
      ['', 's', 'svsv', 'SV', 'en-gb', 'en_GB', 'zh-hant', 'en-GB-x', 'en-', 'sv\n', '__proto__'],
    ],
    [
      'time',
      TIME_PATTERN,
      ['00:00', '09:05', '19:59', '23:59', '24:00'],
      ['', '24:01', '25:00', '9:05', '09:60', '0905', '09:05:00', '09:05\n', '٠٩:٠٥'],
    ],
    [
      'phone',
      PHONE_PATTERN,
      ['112', '+46 31 390 06 12', '(0'.slice(1) + '31) 390-06.12/3', `+${'1'.repeat(30)}`],
      ['', '11', '+', '(031) 1', 'abc', '+46 31;x', '112\n', '1'.repeat(31), '++46123'],
    ],
  ];

  it.each(cases)('%s takes what it should and nothing else', (_name, pattern, good, bad) => {
    for (const v of good) expect([v, pattern.test(v)]).toEqual([v, true]);
    for (const v of bad) expect([v, pattern.test(v)]).toEqual([v, false]);
  });

  it.each(cases)('%s answers a long hostile string at once', (_name, pattern) => {
    for (const unit of ['a', '0', 'a-', '0 ', 'en-GB', '-']) {
      const text = `${unit.repeat(200_000)}!`;
      const start = performance.now();
      expect(pattern.test(text)).toBe(false);
      expect(performance.now() - start).toBeLessThan(500);
    }
  });
});

it('the limits cannot be changed', () => {
  expect(Object.isFrozen(SITE_LIMITS)).toBe(true);
});
