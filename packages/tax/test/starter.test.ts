// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { categoryNeedsExemption, EXEMPTION_CODES } from '../src/categories.ts';
import { EU_COUNTRIES } from '../src/countries.ts';
import * as barrel from '../src/index.ts';
import { STARTER_CHECKED_ON, starterCodes } from '../src/starter.ts';

/** standard rate in force on STARTER_CHECKED_ON, written independently of the source */
const STANDARD: Record<string, string> = {
  AT: '20',
  BE: '21',
  BG: '20',
  CY: '19',
  CZ: '21',
  DE: '19',
  DK: '25',
  EE: '24',
  GR: '24',
  ES: '21',
  FI: '25.5',
  FR: '20',
  HR: '25',
  HU: '27',
  IE: '23',
  IT: '22',
  LT: '21',
  LU: '17',
  LV: '21',
  MT: '18',
  NL: '21',
  PL: '23',
  PT: '23',
  RO: '21',
  SE: '25',
  SI: '22',
  SK: '23',
};

const EXEMPTION_OF: Record<string, string> = {
  E: 'VATEX-EU-132',
  AE: 'VATEX-EU-AE',
  K: 'VATEX-EU-IC',
  G: 'VATEX-EU-G',
  O: 'VATEX-EU-O',
};

describe('STARTER_CHECKED_ON', () => {
  it('is a calendar day', () => {
    expect(STARTER_CHECKED_ON).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(`${STARTER_CHECKED_ON}T00:00:00Z`).toISOString().slice(0, 10)).toBe(
      STARTER_CHECKED_ON,
    );
  });
});

describe('every EU state', () => {
  it('has a rate listed in this test for each of the 27 states', () => {
    expect(Object.keys(STANDARD).sort()).toEqual([...EU_COUNTRIES]);
  });

  for (const country of EU_COUNTRIES) {
    describe(country, () => {
      const codes = starterCodes(country);
      const byCode = new Map(codes.map((c) => [c.code, c]));

      it('has the expected code set', () => {
        const rate = STANDARD[country]!;
        const standardCode = `S${rate.replace('.', '_')}`;
        const expected =
          country === 'SE'
            ? ['S25', 'S12', 'S6', 'Z', 'E', 'AE', 'K', 'G', 'O']
            : [standardCode, 'AE', 'K', 'G', 'O'];
        expect(codes.map((c) => c.code)).toEqual(expected);
        expect(new Set(codes.map((c) => c.code)).size).toBe(codes.length);
      });

      it('names its standard code after the rate in force and gives it a dated rate row', () => {
        const rate = STANDARD[country]!;
        const code = byCode.get(`S${rate.replace('.', '_')}`)!;
        expect(code.category).toBe('S');
        expect(code.rateClass).toBe('standard');
        expect(code.rates).toHaveLength(1);
        expect(code.rates[0]!.rate).toBe(rate);
        expect(code.rates[0]!.validFrom <= STARTER_CHECKED_ON).toBe(true);
      });

      it('passes the shape checks of the tax tables', () => {
        for (const c of codes) {
          expect(c.code).toMatch(/^[A-Z0-9_]{1,12}$/);
          expect(c.name.en).toBeTruthy();
          expect(c.rates.length).toBeGreaterThan(0);
          const dates = c.rates.map((r) => r.validFrom);
          expect([...dates].sort()).toEqual(dates);
          expect(new Set(dates).size).toBe(dates.length);
          for (const r of c.rates) {
            expect(r.validFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
            expect(r.rate).toMatch(/^(0|[1-9]\d{0,2})(\.\d{0,3}[1-9])?$/);
            const n = Number(r.rate);
            expect(n >= 0 && n <= 100).toBe(true);
            if (c.category !== 'S' && c.category !== 'L') expect(r.rate).toBe('0');
          }
          if (categoryNeedsExemption(c.category)) {
            expect(EXEMPTION_CODES).toContain(c.exemptionCode);
            expect(c.exemptionText?.en).toBeTruthy();
            expect(c.rateClass).toBe('none');
          } else {
            expect(c.exemptionCode).toBeUndefined();
            expect(c.exemptionText).toBeUndefined();
          }
        }
      });

      it('carries the exemption codes of the design on AE, K, G and O', () => {
        for (const cat of ['AE', 'K', 'G', 'O']) {
          const c = byCode.get(cat)!;
          expect(c.category).toBe(cat);
          expect(c.exemptionCode).toBe(EXEMPTION_OF[cat]);
        }
        if (country !== 'SE') {
          expect(byCode.has('E')).toBe(false);
          expect(byCode.has('Z')).toBe(false);
          for (const c of codes) {
            expect(Object.keys(c.name)).toEqual(['en']);
            if (c.exemptionText) expect(Object.keys(c.exemptionText)).toEqual(['en']);
          }
        }
      });
    });
  }
});

describe('Sweden', () => {
  const byCode = new Map(starterCodes('SE').map((c) => [c.code, c]));

  it('has the rates and rate classes of the design', () => {
    expect(byCode.get('S25')).toMatchObject({ category: 'S', rateClass: 'standard' });
    expect(byCode.get('S12')).toMatchObject({ category: 'S', rateClass: 'reduced' });
    expect(byCode.get('S6')).toMatchObject({ category: 'S', rateClass: 'reduced2' });
    expect(byCode.get('Z')).toMatchObject({ category: 'Z', rateClass: 'zero' });
    expect(byCode.get('S25')!.rates).toEqual([{ validFrom: '2000-01-01', rate: '25' }]);
    expect(byCode.get('S12')!.rates).toEqual([{ validFrom: '2000-01-01', rate: '12' }]);
    expect(byCode.get('S6')!.rates).toEqual([{ validFrom: '2000-01-01', rate: '6' }]);
    expect(byCode.get('Z')!.rates).toEqual([{ validFrom: '2000-01-01', rate: '0' }]);
  });

  it('has Swedish and English names and texts', () => {
    for (const c of byCode.values()) {
      expect(c.name.sv).toBeTruthy();
      expect(c.name.en).toBeTruthy();
      if (c.exemptionText) {
        expect(c.exemptionText.sv).toBeTruthy();
        expect(c.exemptionText.en).toBeTruthy();
      }
    }
    expect(byCode.get('S25')!.name).toEqual({ sv: 'Moms 25 %', en: 'VAT 25 %' });
    expect(byCode.get('AE')!.exemptionText).toEqual({
      sv: 'Omvänd betalningsskyldighet',
      en: 'Reverse charge',
    });
    expect(byCode.get('K')!.exemptionText!.sv).toContain('Gemenskapsintern varuleverans');
    expect(byCode.get('E')!.exemptionText!.sv).toContain('mervärdesskattelagen (2023:200)');
    expect(byCode.get('E')!.exemptionCode).toBe('VATEX-EU-132');
  });
});

describe('Finland', () => {
  it('writes the decimal point of 25.5 as an underscore', () => {
    const fi = starterCodes('FI')[0]!;
    expect(fi.code).toBe('S25_5');
    expect(fi.rates).toEqual([{ validFrom: '2024-09-01', rate: '25.5' }]);
  });
});

describe('dated rates', () => {
  it('start on the day a changed rate took effect', () => {
    const first = (country: string) => starterCodes(country)[0]!.rates[0]!.validFrom;
    expect(first('EE')).toBe('2025-07-01');
    expect(first('RO')).toBe('2025-08-01');
    expect(first('SK')).toBe('2025-01-01');
    expect(first('LU')).toBe('2024-01-01');
    expect(first('AT')).toBe('2000-01-01');
    // 19 % came back on 2021-01-01 after the temporary 16 % of 2020-07-01 to 2020-12-31
    expect(first('DE')).toBe('2021-01-01');
    // 23 % came back on 2021-03-01 after the temporary 21 % of 2020-09-01 to 2021-02-28
    expect(first('IE')).toBe('2021-03-01');
  });
});

describe('anything but an EU member state', () => {
  it('gives an empty list', () => {
    for (const country of ['NO', 'GB', 'XI', 'se', 'EL', '', 'SWE']) {
      expect(starterCodes(country)).toEqual([]);
    }
  });
});

describe('fresh objects', () => {
  it('never shares anything between two calls', () => {
    for (const country of ['SE', 'DE']) {
      const first = starterCodes(country);
      const snapshot = JSON.parse(JSON.stringify(first));
      for (const c of first) {
        c.code = 'X';
        c.name.en = 'changed';
        c.name.zz = 'added';
        if (c.exemptionText) c.exemptionText.en = 'changed';
        if (c.exemptionText) c.exemptionText.zz = 'added';
        c.rates[0]!.rate = '99';
        c.rates[0]!.validFrom = '1999-01-01';
        c.rates.push({ validFrom: '2030-01-01', rate: '1' });
      }
      first.length = 0;
      const second = starterCodes(country);
      expect(second).toEqual(snapshot);
      const third = starterCodes(country);
      expect(third).toEqual(second);
      expect(third).not.toBe(second);
      for (let i = 0; i < second.length; i++) {
        expect(third[i]).not.toBe(second[i]);
        expect(third[i]!.name).not.toBe(second[i]!.name);
        expect(third[i]!.rates).not.toBe(second[i]!.rates);
        expect(third[i]!.rates[0]).not.toBe(second[i]!.rates[0]);
        if (second[i]!.exemptionText) {
          expect(third[i]!.exemptionText).not.toBe(second[i]!.exemptionText);
        }
      }
    }
  });
});

describe('index', () => {
  it('exports the names of this file', () => {
    expect(barrel.starterCodes).toBe(starterCodes);
    expect(barrel.STARTER_CHECKED_ON).toBe(STARTER_CHECKED_ON);
  });
});
