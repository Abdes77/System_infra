import { describe, expect, it } from 'vitest';
import {
  isCountry,
  isProtectedCountry,
  isProtectedPhone,
  PROTECTED_COUNTRIES,
} from '../../../src/advertising/results/countries.ts';

/** Each of the 39 and a phone number of it. */
const NUMBERS: Record<string, string> = {
  AT: '+4366412345',
  BE: '+32470123456',
  BG: '+359881234567',
  CY: '+35796123456',
  CZ: '+420601123456',
  DE: '+4915112345678',
  DK: '+4532123456',
  EE: '+3725123456',
  ES: '+34612345678',
  FI: '+358412345678',
  FR: '+33612345678',
  GR: '+306912345678',
  HR: '+385912345678',
  HU: '+36201234567',
  IE: '+353850123456',
  IT: '+393123456789',
  LT: '+37061234567',
  LU: '+352628123456',
  LV: '+37121234567',
  MT: '+35696961234',
  NL: '+31612345678',
  PL: '+48512345678',
  PT: '+351912345678',
  RO: '+40712034567',
  SE: '+46701234567',
  SI: '+38631234567',
  SK: '+421912123456',
  IS: '+3546111234',
  LI: '+423660234567',
  NO: '+4740612345',
  GB: '+447400123456',
  CH: '+41781234567',
  AX: '+3584123456',
  GF: '+594694201234',
  GP: '+590690001234',
  MQ: '+596696201234',
  RE: '+262692123456',
  YT: '+262639012345',
  MF: '+590690881234',
};

describe('the protected countries', () => {
  it.each(Object.entries(NUMBERS))('%s, by name and by %s', (code, number) => {
    expect(isProtectedCountry(code)).toBe(true);
    expect(isProtectedPhone(number)).toBe(true);
    expect(isProtectedPhone(number.replace('+', '00'))).toBe(true);
    expect(isProtectedPhone(number.slice(1))).toBe(false);
  });

  it('are these 39 and no other', () => {
    expect(Object.keys(NUMBERS)).toHaveLength(39);
    expect([...PROTECTED_COUNTRIES].sort()).toEqual(Object.keys(NUMBERS).sort());
  });

  it('take no other form of a code', () => {
    for (const code of ['US', 'es', 'ESP', '', ' ES', 'UK', 'EU']) {
      expect(isProtectedCountry(code)).toBe(false);
    }
  });

  it('do not protect numbers of the US, Australia or Japan', () => {
    for (const number of ['+12125550123', '0012125550123', '+61291234567', '+81312345678']) {
      expect(isProtectedPhone(number)).toBe(false);
    }
  });

  it('protect by a number in brackets, behind a word or second in its field', () => {
    for (const number of [
      '(+49) 151 12345678',
      '(0049) 151 12345678',
      'tel:+4915112345678',
      '+1 512 555 0143 / +49 151 12345678',
      '+1 512 555 0143, 0049 151 12345678',
    ]) {
      expect(isProtectedPhone(number), number).toBe(true);
    }
    for (const number of ['(+1) 512 555 0143', '+1 512 555 0143 / +61 2 9123 4567', '49 151']) {
      expect(isProtectedPhone(number), number).toBe(false);
    }
  });

  it('are countries, and two letters that are no country are none', () => {
    for (const code of [...PROTECTED_COUNTRIES, 'US', 'CA', 'AU', 'JP']) {
      expect(isCountry(code), code).toBe(true);
    }
    for (const code of ['UK', 'EU', 'XX', 'ZZ', 'us', 'USA', '', null, undefined, 49]) {
      expect(isCountry(code), String(code)).toBe(false);
    }
  });

  it('protect by the calling code: Jersey, Svalbard, an invalid German number', () => {
    for (const number of ['+441534123456', '+4779123456', '+49123', '+491']) {
      expect(isProtectedPhone(number)).toBe(true);
    }
  });
});
