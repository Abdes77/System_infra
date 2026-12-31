// How names of tables and columns are compared and cut (TIMPU2S01).
import { describe, expect, it } from 'vitest';
import { cutName, findName, joinSpaces, sameName } from '../../../src/intake/documents/names.ts';

const emoji = '\u{1F4E6}'; // two UTF-16 units

describe('names', () => {
  it('names: letter case does not count', () => {
    expect(sameName('Unit Price', 'unit PRICE')).toBe(true);
    expect(sameName('Unit Price', 'Unit Prices')).toBe(false);
  });

  it('names: spaces are trimmed and every run of white space is one space', () => {
    expect(joinSpaces('  Unit \t\n  price\u00a0 ')).toBe('Unit price');
    expect(sameName('Unit price', ' unit\n\nprice ')).toBe(true);
    expect(sameName('Unit price', 'Unitprice')).toBe(false);
  });

  it('names: a composed and a decomposed letter are the same (NFC)', () => {
    expect(sameName('Caf\u00e9', 'Cafe\u0301')).toBe(true);
    expect(sameName('Caf\u00e9', 'Cafe')).toBe(false);
  });

  it('names: < and > match the look-alikes the model sees', () => {
    expect(sameName('Weight <5 kg', 'Weight \u20395 kg')).toBe(true);
    expect(findName(['Weight', 'Weight >5 kg', 'Weight <5 kg'], 'weight \u20395 kg')).toBe(2);
    expect(sameName('Weight <5 kg', 'Weight >5 kg')).toBe(false);
  });

  it('names: a surrogate pair at the 80th character is never cut in half', () => {
    const ends = (before: number) => cutName(`${'a'.repeat(before)}${emoji}tail`);
    expect(ends(78)).toBe(`${'a'.repeat(78)}${emoji}`); // units 79 and 80: kept
    expect(ends(79)).toBe('a'.repeat(79)); // units 80 and 81: left out whole
    expect(ends(80)).toBe('a'.repeat(80)); // units 81 and 82: past the cut
  });

  it('names: a long name is cut at 80 characters after its spaces are joined', () => {
    expect(cutName(`  a   ${'b'.repeat(100)}`)).toBe(`a ${'b'.repeat(78)}`);
    expect(cutName('  Unit   price ')).toBe('Unit price');
  });

  it('names: an empty name is found only as an empty name', () => {
    expect(cutName('   ')).toBe('');
    expect(sameName('', ' \n ')).toBe(true);
    expect(findName(['Name', ''], '  ')).toBe(1);
    expect(findName(['Name'], '')).toBe(-1);
    expect(findName([], 'Name')).toBe(-1);
  });

  it('names: Arabic names are compared and found', () => {
    expect(
      sameName(
        '  \u0633\u0639\u0631  \u0627\u0644\u0648\u062d\u062f\u0629 ',
        '\u0633\u0639\u0631 \u0627\u0644\u0648\u062d\u062f\u0629',
      ),
    ).toBe(true);
    expect(
      findName(
        ['\u0627\u0644\u0627\u0633\u0645', '\u0627\u0644\u0643\u0645\u064a\u0629'],
        '\u0627\u0644\u0643\u0645\u064a\u0629',
      ),
    ).toBe(1);
    // alef with hamza above, composed and decomposed
    expect(sameName('\u0623', '\u0627\u0654')).toBe(true);
  });
});
