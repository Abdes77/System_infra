import { describe, expect, it } from 'vitest';

import { cleanLine, cleanText } from '../src/index.ts';

describe('cleanText and cleanLine', () => {
  it('drops control characters, keeps tab and newline, unifies line ends, trims', () => {
    expect(cleanText('  a\u0000b\u0007c\r\nd\re\u007f\ufeff \t')).toBe('abc\nd\ne');
    expect(cleanText('a\tb')).toBe('a\tb');
  });

  it('collapses runs of blank lines and trailing blanks', () => {
    expect(cleanText('a  \n\n\n\n b')).toBe('a\n\n b');
  });

  it('puts one line on one line', () => {
    expect(cleanLine(' a \n\t b\u0000  c ')).toBe('a b c');
    expect(cleanLine('')).toBe('');
  });
});
