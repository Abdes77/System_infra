import { describe, expect, it } from 'vitest';
import {
  CHECK_NAMES,
  type CompiledPattern,
  isCheckName,
  matchesPattern,
  parsePattern,
} from '../src/index.ts';

const compiled = (text: string): CompiledPattern => {
  const pattern = parsePattern(text);
  if (pattern === null) throw new Error(`refused: ${text}`);
  return pattern;
};
const fits = (text: string, value: string): boolean => matchesPattern(compiled(text), value);

const VIN = '^[A-HJ-NPR-Z0-9]{17}$';
const PLATE = '[A-Z]{3}[0-9]{2}[A-Z0-9]';
const SWEDISH = '^[A-ZÅÄÖ0-9]{2,7}$';

const deepFrozen = (value: unknown): void => {
  expect(typeof value).not.toBe('function');
  if (typeof value !== 'object' || value === null) return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const inner of Object.values(value)) deepFrozen(inner);
};

describe('parsePattern accepts the grammar', () => {
  it('pattern ok: the identification number of a vehicle', () => {
    expect(parsePattern(VIN)?.places).toHaveLength(17);
  });

  it('pattern ok: three letters, two digits and one of either', () => {
    expect(parsePattern(PLATE)?.places).toHaveLength(6);
  });

  it('pattern ok: a class with Å, Ä and Ö', () => {
    expect(parsePattern(SWEDISH)?.places).toHaveLength(7);
  });

  it('pattern ok: ^ and $ add nothing and each may stand alone', () => {
    const bare = parsePattern('AB1');
    for (const text of ['^AB1', 'AB1$', '^AB1$']) expect(parsePattern(text)).toEqual(bare);
  });

  it('pattern ok: counts from 0 to 64 and a least length of 64', () => {
    for (const text of ['A{64}', 'A{0,64}', 'A{0,1}', 'A{1,1}', 'A{32}B{32}', 'A{64}B{0,64}']) {
      expect(parsePattern(text), text).not.toBeNull();
    }
  });

  it('pattern ok: exactly 100 characters, and letters of any script', () => {
    expect(parsePattern(`${'A'.repeat(64)}${'B{0,1}'.repeat(6)}`)).not.toBeNull();
    expect(parsePattern(`${'A{0,1}'.repeat(16)}ABCD`)).not.toBeNull();
    for (const text of ['Ü', 'Ω', 'Ж', '\u{10400}', '[Å\u{10400}0]']) {
      expect(parsePattern(text), text).not.toBeNull();
    }
  });

  it('pattern ok: the answer is frozen plain data without a function', () => {
    for (const text of [SWEDISH, 'A', 'Å{0,2}7']) {
      const pattern = compiled(text);
      deepFrozen(pattern);
      expect(JSON.parse(JSON.stringify(pattern))).toEqual(pattern);
    }
  });
});

describe('parsePattern refuses everything else', () => {
  const refused = (value: unknown) => expect(parsePattern(value)).toBeNull();

  it('pattern refused: a lower-case letter', () => refused('a'));
  it('pattern refused: a lower-case å', () => refused('å'));
  it('pattern refused: a range of letters that are no alphabet', () => refused('[Å-Ö]'));
  it('pattern refused: a group with a repeat inside', () => refused('(a+)+'));
  it('pattern refused: a choice with |', () => refused('A|B'));
  it('pattern refused: a star', () => refused('A*'));
  it('pattern refused: a count that starts after its end', () => refused('A{2,1}'));
  it('pattern refused: a range that starts after its end', () => refused('[Z-A]'));
  it('pattern refused: an empty class', () => refused('[]'));
  it('pattern refused: a negated class', () => refused('[^A]'));
  it('pattern refused: an escape', () => refused('\\d'));
  it('pattern refused: a count without a start', () => refused('A{,3}'));
  it('pattern refused: a count over 64', () => refused('A{65}'));
  it('pattern refused: 101 characters', () => {
    expect(parsePattern(`${'A{0,1}'.repeat(16)}ABCD`)).not.toBeNull();
    refused(`${'A{0,1}'.repeat(16)}ABCDE`);
  });
  it('pattern refused: a number', () => refused(17));
  it('pattern refused: null and other values that are no text', () => {
    for (const value of [null, undefined, {}, ['A'], true]) refused(value);
  });
  it('pattern refused: a plus, a question mark, a dot and a count without an end', () => {
    for (const text of ['A+', 'A?', '.', 'A{1,}', '(A)', 'A-Z', '-', 'A B', 'A ']) refused(text);
  });
  it('pattern refused: no item at all', () => {
    for (const text of ['', '^', '$', '^$']) refused(text);
  });
  it('pattern refused: ^ and $ anywhere but the two ends', () => {
    for (const text of ['A^', '$A', '^^A', 'A$$', 'A$B', '[A$]']) refused(text);
  });
  it('pattern refused: counts that are not of the form', () => {
    for (const text of ['A{}', 'A{0}', 'A{0,0}', 'A{01}', 'A{00,2}', 'A{1,02}', 'A{1', 'A{1,2']) {
      refused(text);
    }
    for (const text of ['A{1,65}', 'A{ 1}', 'A{-1}', 'A{1}{2}', '{2}', 'A}', 'A{１}']) {
      refused(text);
    }
  });
  it('pattern refused: classes that are not closed or hold what may not stand there', () => {
    for (const text of ['[', '[A', ']', 'A]', '[A-]', '[-A]', '[A-9]', '[0-Z]', '[\\]]', '[[A]']) {
      refused(text);
    }
    for (const text of ['[a]', '[A-z]', '[A B]', '[A-Å]', '[A-']) refused(text);
  });
  it('pattern refused: a least length over 64', () => {
    refused('A{64}B');
    refused('A{32}B{33}');
    refused('A'.repeat(65));
  });
});

describe('matchesPattern describes the whole value', () => {
  it('match: seventeen characters of a vehicle number fit', () => {
    expect(fits(VIN, 'WVWZZZ1JZXW000001')).toBe(true);
  });

  it('match: a value one shorter or one longer does not fit', () => {
    expect(fits(VIN, 'WVWZZZ1JZXW00000')).toBe(false);
    expect(fits(VIN, 'WVWZZZ1JZXW0000011')).toBe(false);
    expect(fits(VIN, '')).toBe(false);
  });

  it('match: one wrong character does not fit', () => {
    expect(fits(VIN, 'WVWZZZ1JZXW00000I')).toBe(false);
    expect(fits(VIN, 'OVWZZZ1JZXW000001')).toBe(false);
  });

  it('match: letters, digits and one of either, position by position', () => {
    expect(fits(PLATE, 'ABC12D')).toBe(true);
    expect(fits(PLATE, 'ABC123')).toBe(true);
    expect(fits(PLATE, 'AB112D')).toBe(false);
    expect(fits(PLATE, 'ABC1D2')).toBe(false);
    expect(fits(PLATE, 'ABC12')).toBe(false);
  });

  it('match: ÅSA12 fits the pattern with Å, Ä and Ö', () => {
    expect(fits(SWEDISH, 'ÅSA12')).toBe(true);
  });

  it('match: the value is not normalised, so åsa12 does not fit', () => {
    expect(fits(SWEDISH, 'åsa12')).toBe(false);
    expect(fits(SWEDISH, 'ÅSA 12')).toBe(false);
  });

  it('match: a letter the class does not name does not fit', () => {
    expect(fits(SWEDISH, 'ÜSA12')).toBe(false);
  });

  it('match: the least and the most of a count', () => {
    expect([1, 2, 7, 8].map((n) => fits(SWEDISH, 'A'.repeat(n)))).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it('match: a capital letter beyond 16 bits is one character', () => {
    expect(fits('\u{10400}{2}', '\u{10400}\u{10400}')).toBe(true);
    expect(fits('\u{10400}{2}', '\u{10400}')).toBe(false);
    expect(fits('[\u{10400}A]', '\u{10400}')).toBe(true);
    // Half of it is not the letter.
    expect(fits('\u{10400}', '\ud801')).toBe(false);
  });

  it('match: adjoining items that overlap share the characters', () => {
    const text = '[A-Z]{1,3}A{1,2}';
    for (const value of ['AA', 'BA', 'AAAAA', 'BBBAA']) expect(fits(text, value), value).toBe(true);
    for (const value of ['A', 'AB', 'BBBBA', 'AAAAAA'])
      expect(fits(text, value), value).toBe(false);
  });

  it('match: items that may stand not at all', () => {
    const text = 'A{0,2}B{0,2}';
    for (const value of ['', 'A', 'B', 'AABB']) expect(fits(text, value), value).toBe(true);
    for (const value of ['BA', 'AAA', 'C']) expect(fits(text, value), value).toBe(false);
  });

  it('match: a value far longer than the longest is refused', () => {
    expect(fits(PLATE, 'A'.repeat(1_000_000))).toBe(false);
  });

  it('match: a check digit is known by its name only', () => {
    for (const name of CHECK_NAMES) expect(isCheckName(name)).toBe(true);
    for (const name of ['ISO3779', 'luhn', '', 'constructor', '__proto__', null, 1, ['iso3779']]) {
      expect(isCheckName(name)).toBe(false);
    }
  });
});
