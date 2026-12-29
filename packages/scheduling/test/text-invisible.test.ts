// `inertLine` removes invisible and direction-changing characters (TSCH2S07a; autobuild/SPEC.md
// Q37.55): a customer's name goes into the company's calendar as it reads, and a host name split by
// such a character is still broken. `plainLine` keeps them.
import { describe, expect, it } from 'vitest';
import { inertLine, plainLine } from '../src/index.ts';

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => String.fromCharCode(from + i));
const INVISIBLE = [
  ...range(0x200b, 0x200f),
  ...range(0x202a, 0x202e),
  ...range(0x2066, 0x2069),
  // The soft hyphen, the Arabic letter mark and the word joiner (review TSCH2S08a).
  '\u00ad',
  '\u061c',
  '\u2060',
];
const codeOf = (ch: string) => `U+${ch.charCodeAt(0).toString(16).toUpperCase()}`;

describe('inertLine and invisible characters', () => {
  it.each(INVISIBLE.map((ch) => [codeOf(ch), ch]))(
    'removes %s, and breaks a link it splits',
    (_, ch) => {
      expect(inertLine(`${ch}A${ch}da${ch}`)).toBe('Ada');
      expect(inertLine(`ev${ch}il.c${ch}om`)).toBe('evil[.]com');
      expect(inertLine(`evil${ch}.${ch}com`)).toBe('evil[.]com');
      expect(inertLine(`https:${ch}//evil.dev`)).toBe('https[:]//evil.dev');
      expect(inertLine(`w${ch}ww.evil.dev`)).toBe('www[.]evil.dev');
      expect(inertLine(`<${ch}b>`)).toBe('\u2039b\u203a');
      expect(plainLine(`A${ch}da`)).toBe(`A${ch}da`);
    },
  );

  it('is empty when nothing else is there, and trims what they hid', () => {
    expect(inertLine(INVISIBLE.join(''))).toBe('');
    expect(inertLine('\u200b  Ada  \u202e')).toBe('Ada');
    expect(inertLine('Ada \u200b Lovelace')).toBe('Ada Lovelace');
  });

  it('counts only what is left toward the cap', () => {
    expect(inertLine(`${'\u200b'.repeat(300)}${'x'.repeat(200)}`)).toBe('x'.repeat(200));
    expect(inertLine('a\u200b.c\u200bo '.repeat(100)).length).toBeLessThanOrEqual(200);
    expect(inertLine('a\u200b.c\u200bo '.repeat(100))).not.toMatch(/a\.co/);
  });

  it('keeps the characters beside those ranges, and names in other scripts', () => {
    const beside = ['\u00ac\u00ae', '\u061b\u061d', 'a\u205eb'];
    for (const text of ['Zoë Åström', 'يوسف', '李小龙', 'a\u2010b\u2011c', 'x\u2030', ...beside]) {
      expect(inertLine(text)).toBe(text);
    }
  });
});
