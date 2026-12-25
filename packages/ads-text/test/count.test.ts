// @vitest-environment node
// How long a text is for a platform (Q41.305).
import { describe, expect, it } from 'vitest';
import { offsetBeyond } from '../src/count.ts';
import { textLength } from '../src/index.ts';

/** name, text, `characters`, `double_width` */
const CASES: [string, string, number, number][] = [
  ['the empty string', '', 0, 0],
  ['ASCII', 'Fresh bread', 11, 11],
  ['white space around, not trimmed', '  a \n', 5, 5],
  ['a composed accent', 'caf\u00e9', 4, 4],
  ['a decomposed accent, not normalised', 'cafe\u0301', 5, 5],
  ['Chinese', '新鲜面包', 4, 8],
  ['Japanese', 'パンとお茶', 5, 10],
  ['half-width katakana', '\uff8a\uff9f\uff9d', 3, 3],
  ['Korean', '빵집', 2, 4],
  ['Korean, decomposed: only the leading letter is wide', '\u1107\u1161\u11bc', 3, 4],
  ['full-width Latin', '\uff21\uff11', 2, 4],
  ['a wide character outside the first plane', '\u{20000}', 1, 2],
  ['Latin and Chinese mixed', 'Tea 茶', 5, 6],
  ['one emoji', '\u{1f600}', 1, 2],
  ['an emoji with a skin tone', '\u{1f44d}\u{1f3fd}', 2, 4],
  ['an emoji joined from three', '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}', 5, 8],
  ['a heart without its selector, 1 in the width table', '\u2764', 1, 2],
  ['a heart as an emoji', '\u2764\ufe0f', 2, 3],
  ['a flag, whose halves are 1 in the width table', '\u{1f1ea}\u{1f1f8}', 2, 4],
  ['a keycap', '1\ufe0f\u20e3', 3, 3],
  ['a registered sign, an emoji by Unicode', '\u00ae', 1, 2],
  ['a high surrogate alone', 'a\ud83d', 2, 2],
  ['a low surrogate alone', '\ude00a', 2, 2],
];

describe('textLength', () => {
  it.each(CASES)('counts %s', (_name, text, characters, doubleWidth) => {
    expect(textLength(text, 'characters')).toBe(characters);
    expect(textLength(text, 'double_width')).toBe(doubleWidth);
  });

  it('counts every emoji of Unicode double', () => {
    const single: string[] = [];
    for (let codePoint = 0x80; codePoint <= 0x10ffff; codePoint++) {
      const char = String.fromCodePoint(codePoint);
      if (/\p{Emoji}/u.test(char) && textLength(char, 'double_width') !== 2) {
        single.push(codePoint.toString(16));
      }
    }
    expect(single).toEqual([]);
  });
});

describe('offsetBeyond', () => {
  it.each(CASES)('is the end of the text when all fits: %s', (_name, text, chars, wide) => {
    expect(offsetBeyond(text, 'characters', chars)).toBe(text.length);
    expect(offsetBeyond(text, 'double_width', wide)).toBe(text.length);
  });

  it('is the first character that does not fit, in the same count', () => {
    expect(offsetBeyond('abc', 'characters', 2)).toBe(2);
    expect(offsetBeyond('\u{1f600}\u{1f600}', 'characters', 1)).toBe(2);
    expect(offsetBeyond('茶茶茶', 'double_width', 4)).toBe(2);
    // The second one would be half inside: it does not fit.
    expect(offsetBeyond('茶茶茶', 'double_width', 3)).toBe(1);
    expect(offsetBeyond('abc', 'characters', 0)).toBe(0);
  });
});
