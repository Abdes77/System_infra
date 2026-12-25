// What the reader types as a rate and what the API gets (autobuild/SPEC.md QU06.4): text to text.
import { describe, expect, it } from 'vitest';
import { formatRate, parseRate } from '../src/views/settings/currencies/rate-input';

const rate = (text: string, lang: string) => parseRate(text, lang);
const ok = (value: string) => ({ rate: value });
const ambiguous = { issue: 'ambiguous' };
const invalid = { issue: 'invalid_rate' };

describe('parseRate', () => {
  it('reads "11,25" and "11.25" alike', () => {
    for (const lang of ['en', 'sv', 'de', 'fr', 'ar']) {
      expect(rate('11,25', lang), lang).toEqual(ok('11.25'));
      expect(rate('11.25', lang), lang).toEqual(ok('11.25'));
    }
  });

  it('takes the decimal sign of the reader in en, with its group signs', () => {
    expect(rate('1.234', 'en')).toEqual(ok('1.234'));
    expect(rate('1,234.5', 'en')).toEqual(ok('1234.5'));
    expect(rate('1,234,567', 'en')).toEqual(ok('1234567'));
    expect(rate('1,234', 'en')).toEqual(ambiguous);
    expect(rate('1.234,5', 'en')).toEqual(invalid);
  });

  it('asks about "1.234" in de and reads the other two cases', () => {
    expect(rate('1.234', 'de')).toEqual(ambiguous);
    expect(rate('1.234,5', 'de')).toEqual(ok('1234.5'));
    expect(rate('11.25', 'de')).toEqual(ok('11.25'));
    expect(rate('1.234.567', 'de')).toEqual(ok('1234567'));
    expect(rate('1,234', 'de')).toEqual(ok('1.234'));
    expect(rate('1.2345', 'de')).toEqual(ok('1.2345'));
  });

  it('removes the spaces of sv and the narrow spaces of fr', () => {
    expect(rate('1 234,5', 'sv')).toEqual(ok('1234.5'));
    expect(rate('1\u00a0234,5', 'sv')).toEqual(ok('1234.5'));
    expect(rate('1.234', 'sv')).toEqual(ambiguous);
    expect(rate('1\u202f234\u202f567,89', 'fr')).toEqual(ok('1234567.89'));
    expect(rate('1.234', 'fr')).toEqual(ambiguous);
  });

  it('maps Arabic digits and signs', () => {
    expect(rate('\u0661\u0661\u066b\u0662\u0665', 'ar')).toEqual(ok('11.25'));
    expect(rate('\u0661\u066c\u0662\u0663\u0664\u066b\u0665', 'ar-EG')).toEqual(ok('1234.5'));
    expect(rate('\u06f1\u06f2.\u06f5', 'ar')).toEqual(ok('12.5'));
    expect(rate('\u0661\u0661.\u0662\u0665', 'ar-EG')).toEqual(ok('11.25'));
  });

  it('refuses an Arabic group sign that does not stand before three digits', () => {
    expect(rate('\u0661\u066c\u0662\u0663\u0664\u066c\u0665\u0666\u0667', 'ar-EG')).toEqual(
      ok('1234567'),
    );
    expect(rate('\u0661\u0661\u066c\u0662\u0665', 'ar-EG')).toEqual(invalid);
    expect(rate('\u0661\u066b\u0662\u066c\u0663\u0664\u0665', 'ar-EG')).toEqual(invalid);
  });

  it('keeps every digit: twelve decimals and a 20-digit number come out unchanged', () => {
    expect(rate('0.123456789012', 'en')).toEqual(ok('0.123456789012'));
    expect(rate('12345678901234567890', 'en')).toEqual(ok('12345678901234567890'));
    expect(rate('123456789012,123456789012', 'de')).toEqual(ok('123456789012.123456789012'));
  });

  it('completes a text that starts or ends with the decimal sign', () => {
    expect(rate('.5', 'en')).toEqual(ok('0.5'));
    expect(rate('5.', 'en')).toEqual(ok('5'));
  });

  it('refuses letters, nothing, signs, two decimal signs and broken groups', () => {
    for (const text of ['', '  ', 'abc', '1e5', '-1', '+1', '.', ',', '1.2.3', '1,23,45']) {
      expect(rate(text, 'en'), text).toEqual(invalid);
    }
    expect(rate('1,2,3', 'de')).toEqual(invalid);
    expect(rate('1.23.4', 'de')).toEqual(invalid);
    expect(rate('1,2.5', 'en')).toEqual(invalid);
  });
});

describe('formatRate', () => {
  it("writes the string in the reader's digits and decimal sign", () => {
    expect(formatRate('1234.5', 'de')).toBe('1234,5');
    expect(formatRate('11.25', 'en')).toBe('11.25');
    expect(formatRate('12345678901234567890.000000000001', 'en')).toBe(
      '12345678901234567890.000000000001',
    );
    expect(formatRate('11.25', 'ar-EG')).toBe('\u0661\u0661\u066b\u0662\u0665');
  });

  it('is read back by parseRate', () => {
    for (const lang of ['en', 'sv', 'de', 'fr', 'ar-EG']) {
      expect(rate(formatRate('11.25', lang), lang), lang).toEqual(ok('11.25'));
    }
  });
});
