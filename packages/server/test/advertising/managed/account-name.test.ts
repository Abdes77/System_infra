// The name of an account at a platform (Q41.1223 step 3): the legal name and the marker.
import { describe, expect, it } from 'vitest';
import { accountName } from '../../../src/advertising/managed/account-name.ts';

const MARKER = 'abcdefgh2345';
const END = ` [${MARKER}]`;

describe('the name of an account', () => {
  it.each([
    ['Bakery GmbH', 'Bakery GmbH'],
    ['  Bakery \t GmbH ', 'Bakery GmbH'],
    // No second marker, however it is written.
    ['Bakery [zzzzzzzz2345] GmbH', 'Bakery zzzzzzzz2345 GmbH'],
    ['Bakery\u0000\r\nGmbH', 'Bakery GmbH'],
    ['مخبز', 'مخبز'],
    ['Bakery \ud83c', 'Bakery'],
  ])('%j', (legalName, name) => {
    expect(accountName(legalName, MARKER)).toBe(name + END);
  });

  it('is 90 characters at most, with the whole marker, cut between two characters', () => {
    for (const letter of ['a', '\u{1f35e}']) {
      const name = accountName(letter.repeat(200), MARKER) ?? '';
      expect([...name]).toHaveLength(90);
      expect(name).toBe(letter.repeat(90 - END.length) + END);
    }
    const cutAtSpace = `${'a'.repeat(74)} ${'b'.repeat(20)}`;
    expect(accountName(cutAtSpace, MARKER)).toBe('a'.repeat(74) + END);
  });

  it('is none where nothing of the legal name can be used', () => {
    for (const legalName of ['', '  ', '[]', '\u0000']) {
      expect(accountName(legalName, MARKER)).toBeNull();
    }
  });
});
