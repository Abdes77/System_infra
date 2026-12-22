// `likePattern` (T20AS12): a "contains" pattern that matches the text literally.
import { describe, expect, it } from 'vitest';
import { likePattern } from '../src/sql-like.ts';

describe('likePattern', () => {
  it('wraps plain text in % and leaves it as it is', () => {
    expect(likePattern('acme')).toBe('%acme%');
    expect(likePattern('')).toBe('%%');
    expect(likePattern('Ünïcode @ example.test')).toBe('%Ünïcode @ example.test%');
  });

  it('escapes the backslash, the percent sign and the underscore', () => {
    expect(likePattern('50%')).toBe('%50\\%%');
    expect(likePattern('a_b')).toBe('%a\\_b%');
    expect(likePattern('c:\\dir')).toBe('%c:\\\\dir%');
    expect(likePattern('\\%_')).toBe('%\\\\\\%\\_%');
  });
});
