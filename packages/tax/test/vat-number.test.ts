// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { EU_COUNTRIES, vatPrefixOf } from '../src/countries.ts';
import { normalizeVatNumber, swedishOrgNumberOk, vatNumberShapeOk } from '../src/vat-number.ts';
import { VAT_SAMPLES } from './vat-samples.ts';

const ok = (country: string, number: string, full: string) => ({ ok: true, country, number, full });
const bad = (code: 'invalid_format' | 'unknown_country') => ({ ok: false, code });

describe('vatNumberShapeOk and the samples', () => {
  it('has samples for the 27 states and XI, at least one valid and two invalid each', () => {
    expect(Object.keys(VAT_SAMPLES).sort()).toEqual([...EU_COUNTRIES, 'XI'].sort());
    for (const s of Object.values(VAT_SAMPLES)) {
      expect(s.valid.length).toBeGreaterThanOrEqual(1);
      expect(s.invalid.length).toBeGreaterThanOrEqual(2);
    }
  });
  for (const [country, s] of Object.entries(VAT_SAMPLES)) {
    it(`${country}: every valid sample passes, every invalid one fails`, () => {
      for (const n of s.valid) expect(vatNumberShapeOk(country, n), `${country} ${n}`).toBe(true);
      for (const n of s.invalid)
        expect(vatNumberShapeOk(country, n), `${country} ${n}`).toBe(false);
    });
    it(`${country}: valid samples normalize with and without the prefix`, () => {
      const prefix = vatPrefixOf(country) as string;
      for (const n of s.valid) {
        expect(normalizeVatNumber(prefix + n)).toEqual(ok(country, n, prefix + n));
        expect(normalizeVatNumber(n, country)).toEqual(ok(country, n, prefix + n));
        expect(normalizeVatNumber(prefix + n, country)).toEqual(ok(country, n, prefix + n));
      }
      for (const n of s.invalid) {
        expect(normalizeVatNumber(n, country)).toEqual(bad('invalid_format'));
      }
    });
  }
  it('is false for a country without a shape, a wrong case or a non-string', () => {
    for (const c of ['GB', 'NO', 'EL', 'se', '', 'constructor', '__proto__'])
      expect(vatNumberShapeOk(c, '123456789')).toBe(false);
    expect(vatNumberShapeOk('DE', undefined as unknown as string)).toBe(false);
    expect(vatNumberShapeOk(undefined as unknown as string, '123456789')).toBe(false);
  });
  it('is anchored at both ends', () => {
    expect(vatNumberShapeOk('DE', '1234567890')).toBe(false);
    expect(vatNumberShapeOk('DE', ' 123456789')).toBe(false);
    expect(vatNumberShapeOk('DE', '123456789\n')).toBe(false);
  });
  it('Spain refuses a number with digits at both ends', () => {
    expect(vatNumberShapeOk('ES', '123456789')).toBe(false);
    expect(vatNumberShapeOk('ES', '12345678Z')).toBe(true);
    expect(vatNumberShapeOk('ES', 'Z12345678')).toBe(true);
  });
});

describe('normalizeVatNumber', () => {
  it('removes white space (also no-break), dots and hyphens and upper-cases', () => {
    expect(normalizeVatNumber(' se 556036-0793 01 ')).toEqual(
      ok('SE', '556036079301', 'SE556036079301'),
    );
    expect(normalizeVatNumber('de 123.456.789')).toEqual(ok('DE', '123456789', 'DE123456789'));
    expect(normalizeVatNumber('DE 123\t456\n789')).toEqual(ok('DE', '123456789', 'DE123456789'));
    expect(normalizeVatNumber('nl-0044.95445 b01')).toEqual(
      ok('NL', '004495445B01', 'NL004495445B01'),
    );
  });
  it('answers invalid_format for nothing left', () => {
    for (const t of ['', '   ', '.-.', ' ', ' - . - '])
      expect(normalizeVatNumber(t)).toEqual(bad('invalid_format'));
    expect(normalizeVatNumber('', 'DE')).toEqual(bad('invalid_format'));
  });
  it('answers invalid_format for a value that is not a string', () => {
    for (const v of [undefined, null, 123456789, {}, ['DE123456789']])
      expect(normalizeVatNumber(v as unknown as string)).toEqual(bad('invalid_format'));
    expect(normalizeVatNumber(undefined as unknown as string, 'DE')).toEqual(bad('invalid_format'));
  });
  it('without a country: the first two characters must be letters of a known prefix', () => {
    expect(normalizeVatNumber('NO123456789MVA')).toEqual(bad('unknown_country'));
    expect(normalizeVatNumber('GB123456789')).toEqual(bad('unknown_country'));
    expect(normalizeVatNumber('123456789')).toEqual(bad('unknown_country'));
    expect(normalizeVatNumber('1E123456789')).toEqual(bad('unknown_country'));
    expect(normalizeVatNumber('D')).toEqual(bad('unknown_country'));
  });
  it('without a country: a known prefix with a number of the wrong shape is invalid_format', () => {
    expect(normalizeVatNumber('DE12345')).toEqual(bad('invalid_format'));
    expect(normalizeVatNumber('DE')).toEqual(bad('invalid_format'));
    expect(normalizeVatNumber('SE5560360793')).toEqual(bad('invalid_format'));
  });
  it('reads EL and GR for Greece, stores the country as GR and the prefix as EL', () => {
    expect(normalizeVatNumber('EL 123456789')).toEqual(ok('GR', '123456789', 'EL123456789'));
    expect(normalizeVatNumber('gr123456789')).toEqual(ok('GR', '123456789', 'EL123456789'));
    expect(normalizeVatNumber('GR123456789', 'GR')).toEqual(ok('GR', '123456789', 'EL123456789'));
    expect(normalizeVatNumber('EL123456789', 'GR')).toEqual(ok('GR', '123456789', 'EL123456789'));
    expect(normalizeVatNumber('123456789', 'GR')).toEqual(ok('GR', '123456789', 'EL123456789'));
  });
  it('reads XI as a VAT prefix of its own', () => {
    expect(normalizeVatNumber('xi 123 456 789')).toEqual(ok('XI', '123456789', 'XI123456789'));
    expect(normalizeVatNumber('XIGD123')).toEqual(ok('XI', 'GD123', 'XIGD123'));
    expect(normalizeVatNumber('123456789', 'XI')).toEqual(ok('XI', '123456789', 'XI123456789'));
  });
  it('with a country given: the prefix is removed when present, else the whole text is the number', () => {
    expect(normalizeVatNumber('123456789', 'DE')).toEqual(ok('DE', '123456789', 'DE123456789'));
    expect(normalizeVatNumber('DE 123456789', 'DE')).toEqual(ok('DE', '123456789', 'DE123456789'));
    expect(normalizeVatNumber('de-123-456-789', 'DE')).toEqual(
      ok('DE', '123456789', 'DE123456789'),
    );
  });
  it('with a country given: the country wins over other leading letters', () => {
    expect(normalizeVatNumber('SE123456789', 'DE')).toEqual(bad('invalid_format'));
    expect(normalizeVatNumber('AT123456789', 'DE')).toEqual(bad('invalid_format'));
    // AT numbers start with U: the given country AT is not taken from the letters
    expect(normalizeVatNumber('U13585627', 'AT')).toEqual(ok('AT', 'U13585627', 'ATU13585627'));
  });
  it('with a country given: unknown country when it has no prefix', () => {
    for (const c of ['GB', 'NO', 'EL', 'de', '', 'US'])
      expect(normalizeVatNumber('123456789', c)).toEqual(bad('unknown_country'));
  });
  it('French numbers with FR given, with the prefix and without it', () => {
    expect(normalizeVatNumber('40 303 265 045', 'FR')).toEqual(
      ok('FR', '40303265045', 'FR40303265045'),
    );
    expect(normalizeVatNumber('FR40303265045', 'FR')).toEqual(
      ok('FR', '40303265045', 'FR40303265045'),
    );
    expect(normalizeVatNumber('AB123456789', 'FR')).toEqual(
      ok('FR', 'AB123456789', 'FRAB123456789'),
    );
    expect(normalizeVatNumber('FRAB123456789', 'FR')).toEqual(
      ok('FR', 'AB123456789', 'FRAB123456789'),
    );
    expect(normalizeVatNumber('fr ab 123 456 789', 'FR')).toEqual(
      ok('FR', 'AB123456789', 'FRAB123456789'),
    );
    expect(normalizeVatNumber('FRAB123456789')).toEqual(ok('FR', 'AB123456789', 'FRAB123456789'));
    expect(normalizeVatNumber('FR4X123456789')).toEqual(ok('FR', '4X123456789', 'FR4X123456789'));
  });
  it('the plan examples', () => {
    expect(normalizeVatNumber('123456789', 'DE')).toEqual(ok('DE', '123456789', 'DE123456789'));
    expect(normalizeVatNumber('NO123456789MVA')).toEqual(bad('unknown_country'));
    expect(normalizeVatNumber('123456789')).toEqual(bad('unknown_country'));
    expect(normalizeVatNumber('DE12345')).toEqual(bad('invalid_format'));
    expect(normalizeVatNumber('')).toEqual(bad('invalid_format'));
  });
});

describe('swedishOrgNumberOk', () => {
  it('accepts a number whose last digit is the Luhn check digit', () => {
    expect(swedishOrgNumberOk('556036-0793')).toBe(true);
    expect(swedishOrgNumberOk('5560360793')).toBe(true);
    expect(swedishOrgNumberOk(' 556036 0793 ')).toBe(true);
    expect(swedishOrgNumberOk('556036 - 0793')).toBe(true);
    expect(swedishOrgNumberOk('202100-5489')).toBe(true);
  });
  it('refuses a wrong check digit', () => {
    expect(swedishOrgNumberOk('5560360794')).toBe(false);
    expect(swedishOrgNumberOk('556036-0792')).toBe(false);
  });
  it('refuses a wrong length, other characters, two hyphens and a non-string', () => {
    for (const t of [
      '',
      '556036079',
      '55603607930',
      '556036-079A',
      '556036--0793',
      '55-6036-0793',
      'SE5560360793',
      '556036079301',
    ])
      expect(swedishOrgNumberOk(t), t).toBe(false);
    for (const v of [undefined, null, 5560360793])
      expect(swedishOrgNumberOk(v as unknown as string)).toBe(false);
  });
});
