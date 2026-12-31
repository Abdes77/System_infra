// `plainLine` and `inertLine` (TSCH2S04): one line of capped text, and one that no calendar
// renders as markup or turns into a link.
import { describe, expect, it } from 'vitest';
import { inertLine, plainLine } from '../src/index.ts';

describe('plainLine', () => {
  it('makes one trimmed line of at most 200 characters, never half of one', () => {
    expect(plainLine('  a\r\nb\tc\u0000d\u007f  ')).toBe('a b c d');
    expect(plainLine('x'.repeat(250))).toHaveLength(200);
    expect(Array.from(plainLine('\u{1f600}'.repeat(250)))).toHaveLength(200);
    expect(plainLine('abc def', 4)).toBe('abc');
    for (const none of [null, undefined, '', '\n\r']) expect(plainLine(none)).toBe('');
  });

  it('leaves addresses and brackets as they are', () => {
    expect(plainLine('<b> https://evil.com')).toBe('<b> https://evil.com');
  });
});

describe('inertLine', () => {
  it.each([
    ['https://evil.com/a?b=c', 'https[:]//evil[.]com/a?b=c'],
    ['see www.evil.com now', 'see www[.]evil[.]com now'],
    ['login.evil.co', 'login.evil[.]co'],
    ['1https://evil.dev', '1https[:]//evil.dev'],
    ['<a href="x">Ada</a>', '\u2039a href="x"\u203aAda\u2039/a\u203a'],
    ['Ada\nPhone: 1', 'Ada Phone: 1'],
    ['ada@example.com', 'ada@example.com'],
    ['+1 (555) 010-0000', '+1 (555) 010-0000'],
    ['Dr. Ada M. Lovelace', 'Dr. Ada M. Lovelace'],
  ])('%s', (value, text) => {
    expect(inertLine(value)).toBe(text);
  });

  it('is empty when there is nothing', () => {
    for (const none of [null, undefined, ' \n ']) expect(inertLine(none)).toBe('');
  });

  it('never exceeds the cap, and a cut never makes a link', () => {
    for (const value of ['a.co '.repeat(100), '\u{1f600}'.repeat(250), '://'.repeat(100)]) {
      const text = inertLine(value);
      expect(text.length).toBeLessThanOrEqual(200);
      expect(text.length).toBeGreaterThan(190);
      expect(text).not.toMatch(/a\.co|:\/\/|[\ud800-\udbff]$/);
    }
    // Cut inside `evil.community`, what is left is a host name.
    for (let max = 5; max <= 24; max += 1) {
      expect(inertLine('go to evil.community', max), String(max)).not.toMatch(/evil\.com?$/);
    }
  });
});
