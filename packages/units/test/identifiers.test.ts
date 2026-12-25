// @vitest-environment node
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkDigit } from '../src/check-digit.ts';
import { IDENTIFIER_LIMIT, normaliseIdentifier } from '../src/identifiers.ts';
import { UnitRefusal } from '../src/refusal.ts';
import { mulberry32 } from './random.ts';
import { referenceCheck, referenceSpelling } from './reference-identifiers.ts';

/** The code of the refusal of `value`, or what came out. */
function outcome(value: string): string {
  try {
    return `ok:${normaliseIdentifier(value)}`;
  } catch (error) {
    return error instanceof UnitRefusal ? error.code : 'another error';
  }
}

function pick<T>(random: () => number, list: ArrayLike<T>): T {
  return list[Math.floor(random() * list.length)] as T;
}

describe('normaliseIdentifier', () => {
  it.each([
    ['ab 12-cd', 'AB12CD'],
    ['ａ²ß', 'A2SS'],
    ['e\u0301', 'É'],
    ['Å o0', 'ÅO0'],
    ['\u1100-\u1161', '\uac00'],
    [' -./_#😀\t', ''],
    ['', ''],
  ])('%j gives %j', (value, plain) => {
    expect(normaliseIdentifier(value)).toBe(plain);
  });

  it('refuses a raw text of more than 1,000 units before anything is done with it', () => {
    // Quadratic in the normalisation of the run of marks, were it looked at.
    expect(outcome(`A${'\u0301\u0316'.repeat(80_000)}`)).toBe('identifier_too_long');
    expect(outcome(`a${'-'.repeat(999)}`)).toBe('ok:A');
    expect(outcome(`a${'-'.repeat(1000)}`)).toBe('identifier_too_long');
    expect(outcome(' '.repeat(1001))).toBe('identifier_too_long');
  });

  it('counts the 1,000 in UTF-16 units, so 500 signs of two units each are the most', () => {
    expect(outcome('😀'.repeat(500))).toBe('ok:');
    expect(outcome('😀'.repeat(501))).toBe('identifier_too_long');
  });

  it('drops the Korean letters that show nothing, and still composes the others', () => {
    for (const filler of ['\u115f', '\u1160', '\u3164', '\uffa0']) {
      expect(normaliseIdentifier(`ABC${filler}`)).toBe('ABC');
      expect(normaliseIdentifier(filler)).toBe('');
    }
    expect(normaliseIdentifier('\u1100\u1160\u1161')).toBe('\uac00');
    expect(normaliseIdentifier('\u1100-\u1161')).toBe('\uac00');
  });

  it('meets the two sharp s, and keeps the composed letters', () => {
    for (const value of ['\u1e9e1', '\u00df1', 'ss1']) {
      expect(normaliseIdentifier(value)).toBe('SS1');
    }
    expect(normaliseIdentifier('i\u0307')).toBe('\u0130');
    expect(normaliseIdentifier('\u0390')).toBe('\u03aa');
  });

  it('spells as the second calculation does', () => {
    const random = mulberry32(906);
    const pieces = ['\u1e9e', '\u00df', '\u115f', '\u1160', '\u3164', '\uffa0', '\u1100', '\u1161'];
    pieces.push('i', 'I', '\u0130', '\u0307', '\u0390', '\u03a3', 'a', '7', '-', ' ', '\u0301');
    let differences = 0;
    for (let n = 0; n < 5000; n++) {
      let value = '';
      for (let i = Math.floor(random() * 30); i > 0; i--) {
        value +=
          random() < 0.3
            ? String.fromCodePoint(Math.floor(random() * 0x30000))
            : pick(random, pieces);
      }
      const want = referenceSpelling(value);
      if (outcome(value) !== (want === null ? 'identifier_too_long' : `ok:${want}`)) differences++;
    }
    expect(differences).toBe(0);
    expect(referenceSpelling(' '.repeat(1001))).toBeNull();
  });

  it('never changes case by a locale', () => {
    const file = join(dirname(fileURLToPath(import.meta.url)), '../src/identifiers.ts');
    const source = readFileSync(file, 'utf8');
    for (const forbidden of ['toLocaleUpperCase', 'toLocaleLowerCase']) {
      expect(source.includes(forbidden), forbidden).toBe(false);
    }
  });

  it('lets 64 code points pass and refuses 65', () => {
    expect(IDENTIFIER_LIMIT).toBe(64);
    // A letter of two UTF-16 units counts as one.
    for (const letter of ['A', '\u{20000}']) {
      expect(normaliseIdentifier(letter.repeat(64))).toBe(letter.repeat(64));
      expect(outcome(letter.repeat(65))).toBe('identifier_too_long');
    }
    // What is removed does not count, what becomes two characters counts twice.
    expect(outcome('-'.repeat(200) + 'a'.repeat(64))).toBe(`ok:${'A'.repeat(64)}`);
    expect(outcome('ß'.repeat(33))).toBe('identifier_too_long');
  });

  it('every single code point gives the same when applied twice', () => {
    let differences = 0;
    for (let code = 0; code <= 0x3ffff; code++) {
      const character = String.fromCodePoint(code);
      const once = normaliseIdentifier(character);
      if (once !== character && once !== '' && normaliseIdentifier(once) !== once) differences++;
    }
    expect(differences).toBe(0);
  });

  it('any string: twice is once, only letters and digits, no other error', () => {
    const random = mulberry32(64);
    const marks = ['\u0301', '\u0308', '\u030c', '\u0345', '\u1100', '\u1161', '\u11a8', ' ', '-'];
    const any = () => {
      const kind = random();
      // A lone surrogate comes from the second branch.
      if (kind < 0.2) return String.fromCharCode(Math.floor(random() * 128));
      if (kind < 0.4) return String.fromCharCode(Math.floor(random() * 0x10000));
      if (kind < 0.55) return String.fromCodePoint(Math.floor(random() * 0x30000));
      if (kind < 0.75) return String.fromCharCode(0xc0 + Math.floor(random() * 0x300));
      return pick(random, marks);
    };
    let differences = 0;
    for (let n = 0; n < 5000; n++) {
      let value = '';
      for (let i = Math.floor(random() * 40); i > 0; i--) value += any();
      const first = outcome(value);
      if (first === 'identifier_too_long') continue;
      const once = first.slice(3);
      if (!first.startsWith('ok:') || !/^[\p{L}\p{Nd}]*$/u.test(once)) differences++;
      else if ([...once].length > IDENTIFIER_LIMIT || outcome(once) !== first) differences++;
    }
    expect(differences).toBe(0);
    expect(outcome('a\ud800b')).toBe('ok:AB');
  });
});

/** Pieces whose plain form is known by construction. */
const PIECES: readonly (readonly [string, string])[] = [
  ['a', 'A'],
  ['Z', 'Z'],
  ['7', '7'],
  ['0', '0'],
  ['o', 'O'],
  ['ａ', 'A'],
  ['７', '7'],
  ['²', '2'],
  ['ß', 'SS'],
  ['ﬁ', 'FI'],
  ['e\u0301', 'É'],
  ['å', 'Å'],
  ['A\u030a', 'Å'],
  ['ж', 'Ж'],
  ['中', '中'],
  ['\u0663', '\u0663'],
  [' ', ''],
  ['\u00a0', ''],
  ['\t', ''],
  ['-', ''],
  ['.', ''],
  ['/', ''],
  ['_', ''],
  ['#', ''],
  ['+', ''],
  ['😀', ''],
  ['❤\ufe0f', ''],
];

describe('TIP9-K1 identifiers: 30,000 generated values', () => {
  const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  let counted = 0;

  it.each(SEEDS)('2,000 values of known pieces, seed %i', (seed) => {
    const random = mulberry32(seed);
    let differences = 0;
    for (let n = 0; n < 2000; n++) {
      let value = '';
      let plain = '';
      // At most 30 pieces of at most 2 characters: never too long.
      for (let i = Math.floor(random() * 31); i > 0; i--) {
        const [written, expected] = pick(random, PIECES);
        value += written;
        plain += expected;
      }
      if (normaliseIdentifier(value) !== plain) differences++;
      counted++;
    }
    expect(differences).toBe(0);
  });

  it.each(SEEDS)('1,000 numbers of 17 characters, seed %i', (seed) => {
    const random = mulberry32(100 + seed);
    const usual = '0123456789ABCDEFGHJKLMNPRSTUVWXYZ';
    const results = new Set<string>();
    let differences = 0;
    for (let n = 0; n < 1000; n++) {
      const characters = Array.from({ length: 17 }, () => pick(random, usual));
      characters[0] = pick(random, random() < 0.5 ? '12345L7' : usual);
      // Now and then a letter the number cannot have, or the digit that fits.
      if (random() < 0.05) characters[Math.floor(random() * 17)] = pick(random, 'IOQ');
      if (random() < 0.3) {
        characters[8] = referenceCheck(characters.join('')).expected ?? (characters[8] as string);
      }
      const number = characters.join('');
      const found = checkDigit('iso3779', number);
      const wanted = referenceCheck(number);
      if (found.result !== wanted.result || found.expected !== wanted.expected) differences++;
      results.add(wanted.result);
      counted++;
    }
    expect({ differences, results: [...results].sort() }).toEqual({
      differences: 0,
      results: ['none', 'right', 'wrong'],
    });
  });

  it('counted 30,000', () => {
    expect(counted).toBe(30_000);
  });
});
