// The one-pass replacement of the gate's redaction (second review of step T08AS02): every
// occurrence of every key, overlaps covered or kept exact, in time that does not multiply the
// length of the text by the length of the keys.
import { describe, expect, it } from 'vitest';
import { replacer } from '../src/replace.ts';

const mark = () => '#';
const named = (key: string) => `<${key}>`;

describe('replacer', () => {
  it('replaces every occurrence of every key, the longest that fits', () => {
    expect(replacer(['SEC', 'SECRET'], named)('a SEC b SEC SECRET')).toBe(
      'a <SEC> b <SEC> <SECRET>',
    );
    expect(replacer(['he', 'she', 'his', 'hers'], named)('he said his')).toBe('<he> said <his>');
    expect(replacer(['a.b', '(c)', '[d]', 'e|f', '\\'], mark)('a.b (c) [d] e|f \\ axb')).toBe(
      '# # # # # axb',
    );
    expect(replacer(['été', '😀'], mark)('l’été 😀!')).toBe('l’# #!');
  });

  it('ignores empty keys and leaves a text without a key as it is', () => {
    expect(replacer([], mark)('abc')).toBe('abc');
    expect(replacer(['', ''], mark)('abc')).toBe('abc');
    expect(replacer(['x', ''], mark)('abc')).toBe('abc');
    expect(replacer(['abc'], mark)('')).toBe('');
  });

  it('never searches what it put in', () => {
    expect(replacer(['KEY-1', 'e'], () => '[secret]')('KEY-1 e')).toBe('[secret] [secret]');
    expect(replacer(['a', '#'], () => '#a#')('a#')).toBe('#a##a#');
  });

  it("'merge' covers the whole stretch of overlapping occurrences", () => {
    expect(replacer(['abcd', 'cdef'], mark)('xabcdefx')).toBe('x#x');
    expect(replacer(['aa'], mark)('aaaaa')).toBe('#');
    expect(replacer(['ab', 'bc', 'c'], named)('abc')).toBe('<ab>');
    // Occurrences that only touch stay apart.
    expect(replacer(['ab', 'cd'], named)('abcd')).toBe('<ab><cd>');
  });

  it("'exact' replaces whole occurrences only, a longer one before those inside it", () => {
    expect(replacer(['abcd', 'cdef'], named, 'exact')('xabcdefx')).toBe('x<abcd>efx');
    expect(replacer(['aa'], named, 'exact')('aaaaa')).toBe('<aa><aa>a');
    expect(replacer(['ab', 'bc', 'c'], named, 'exact')('abc')).toBe('<ab><c>');
    expect(replacer(['longvalue-123', 'e'], named, 'exact')('/h/longvalue-123/?r=e')).toBe(
      '/h/<longvalue-123>/?r=<e>',
    );
  });

  it('agrees with a search of every key at every place', () => {
    let seed = 7;
    const pick = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    const word = (letters: string, max: number) => {
      let out = '';
      for (let i = 0, n = pick(max + 1); i < n; i++) out += letters[pick(letters.length)];
      return out;
    };
    for (let round = 0; round < 4000; round++) {
      const keys = Array.from({ length: 1 + pick(4) }, () => word('ab', 4));
      const text = word('abc', 16);
      const covered = new Array<boolean>(text.length).fill(false);
      for (const key of keys) {
        if (key === '') continue;
        for (let i = 0; i + key.length <= text.length; i++) {
          if (text.startsWith(key, i)) covered.fill(true, i, i + key.length);
        }
      }
      // 'merge' leaves exactly the characters no occurrence covers.
      const left = [...text].filter((_c, i) => !covered[i]).join('');
      expect(replacer(keys, () => '')(text)).toBe(left);
      // 'exact' can be undone: each replaced stretch was one whole key.
      const numbered = replacer(keys, (key) => `{${keys.indexOf(key)}}`, 'exact')(text);
      expect(numbered.replace(/\{(\d)\}/g, (_m, i: string) => keys[Number(i)] ?? '')).toBe(text);
    }
  });

  it('one search used for many texts, in turn with another, gives what a fresh one gives', () => {
    const [keys, others] = [
      ['aab', 'ba', 'c.c'],
      ['ab', 'bb', 'aaaa'],
    ];
    const [first, second] = [replacer(keys, named), replacer(others, named)];
    // Every text of up to 6 of the letters; many end inside a key.
    let texts = [''];
    for (let length = 0; length < 6; length++) {
      texts = ['', ...texts.flatMap((text) => ['a', 'b', 'c', '.'].map((c) => text + c))];
    }
    expect(texts).toHaveLength(5461);
    for (const text of texts) {
      expect(first(text)).toBe(replacer(keys, named)(text));
      expect(second(text)).toBe(replacer(others, named)(text));
    }
  });

  it('takes time by the length of text and keys, not by their product', () => {
    // Against a megabyte of one letter, each of these keys fits for 2 000 letters at every
    // place before it fails: seconds per key for indexOf, split or a RegExp of alternatives.
    const text = 'a'.repeat(1_048_576);
    const keys = Array.from(
      { length: 40 },
      (_k, i) => `${'a'.repeat(2000 + i)}b${'a'.repeat(2048 - i)}`,
    );
    const started = performance.now();
    expect(replacer(keys, mark)(text)).toBe(text);
    expect(replacer([...keys, 'a'.repeat(4096)], mark)(text)).toBe('#');
    expect(performance.now() - started).toBeLessThan(3000);
  });
});
