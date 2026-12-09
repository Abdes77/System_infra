// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { countryOfVatPrefix, EU_COUNTRIES, isEuCountry, vatPrefixOf } from '../src/countries.ts';
import * as barrel from '../src/index.ts';

describe('EU_COUNTRIES', () => {
  it('lists the 27 member states, unique, sorted and frozen', () => {
    expect(EU_COUNTRIES).toHaveLength(27);
    expect(new Set(EU_COUNTRIES).size).toBe(27);
    expect([...EU_COUNTRIES]).toEqual([...EU_COUNTRIES].sort());
    expect(Object.isFrozen(EU_COUNTRIES)).toBe(true);
    for (const code of EU_COUNTRIES) expect(code).toMatch(/^[A-Z]{2}$/);
  });
  it('has Greece as GR, and neither EL, GB nor XI', () => {
    expect(EU_COUNTRIES).toContain('GR');
    for (const code of ['EL', 'GB', 'XI', 'UK']) expect(EU_COUNTRIES).not.toContain(code);
  });
  it('is exported from the index together with the other names', () => {
    expect(barrel.EU_COUNTRIES).toBe(EU_COUNTRIES);
    const fns = [
      barrel.isEuCountry,
      barrel.vatPrefixOf,
      barrel.countryOfVatPrefix,
      barrel.normalizeVatNumber,
      barrel.vatNumberShapeOk,
      barrel.swedishOrgNumberOk,
    ];
    for (const fn of fns) expect(typeof fn).toBe('function');
  });
});

describe('isEuCountry', () => {
  it('is true for each of the 27 codes', () => {
    for (const code of EU_COUNTRIES) expect(isEuCountry(code)).toBe(true);
  });
  it('is exact: upper case only, XI, GB, EL and others are false', () => {
    for (const code of ['se', 'Se', 'XI', 'GB', 'EL', 'NO', 'US', '', 'SEE', ' SE'])
      expect(isEuCountry(code)).toBe(false);
  });
});

describe('vatPrefixOf', () => {
  it('is the code itself for an EU state other than Greece', () => {
    for (const code of EU_COUNTRIES) if (code !== 'GR') expect(vatPrefixOf(code)).toBe(code);
  });
  it('is EL for GR and XI for XI', () => {
    expect(vatPrefixOf('GR')).toBe('EL');
    expect(vatPrefixOf('XI')).toBe('XI');
  });
  it('is null for anything else', () => {
    for (const code of ['EL', 'GB', 'NO', 'se', '', 'XX']) expect(vatPrefixOf(code)).toBeNull();
  });
});

describe('countryOfVatPrefix', () => {
  it('is the reverse of vatPrefixOf for all 27 states and XI', () => {
    for (const code of [...EU_COUNTRIES, 'XI'])
      expect(countryOfVatPrefix(vatPrefixOf(code) as string)).toBe(code);
  });
  it('reads EL as GR and refuses GR itself', () => {
    expect(countryOfVatPrefix('EL')).toBe('GR');
    expect(countryOfVatPrefix('GR')).toBeNull();
  });
  it('is null for anything else', () => {
    for (const p of ['GB', 'NO', 'el', '', 'XX', 'XIX']) expect(countryOfVatPrefix(p)).toBeNull();
  });
});
