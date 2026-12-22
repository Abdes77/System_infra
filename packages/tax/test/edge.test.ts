// Edge probes of @erp/tax (T15TS08): inputs a JavaScript caller can really send (wrong types,
// `NaN`, `-0`, huge or tiny numbers, odd white space, frozen objects) and the public surface of
// `src/index.ts`. Each answer is the one design 4.1 or docs/DECISIONS.md states; where neither
// did, the safe one (refuse rather than guess) is recorded there as a `T15TS08` line.
import { describe, expect, it } from 'vitest';
import * as tax from '../src/index.ts';
import {
  type CalcLine,
  calculateDocument,
  countryOfVatPrefix,
  type DetermineInput,
  determineTax,
  EU_COUNTRIES,
  EXEMPTION_CODES,
  isEuCountry,
  lineNet,
  normalizeVatNumber,
  starterCodes,
  swedishOrgNumberOk,
  TAX_CATEGORIES,
  TaxCalcError,
  type TaxCodeInfo,
  toDecimalString,
  vatNumberShapeOk,
  vatPrefixOf,
} from '../src/index.ts';

/** The code and line of the `TaxCalcError` that `run` throws, or `'no error'`. */
function failure(run: () => unknown): string {
  try {
    run();
    return 'no error';
  } catch (error) {
    if (!(error instanceof TaxCalcError)) return `not a TaxCalcError: ${String(error)}`;
    return `${error.code}@${error.line}`;
  }
}

/** One line of 1.00 at 25 %, changed by `patch`. */
function line(patch: Record<string, unknown> = {}): CalcLine {
  return { quantity: 1, unitPrice: 100, category: 'S', rate: '25', ...patch } as CalcLine;
}

/** Calculates `lines` (built untyped, as from JSON). */
function calc(...lines: unknown[]) {
  return calculateDocument(lines as CalcLine[]);
}

const OK_DE = { ok: true, country: 'DE', number: '123456789', full: 'DE123456789' };
const INVALID = { ok: false, code: 'invalid_format' };
const UNKNOWN = { ok: false, code: 'unknown_country' };

describe('public surface', () => {
  it('exports exactly the seventeen runtime names of design 4.1', () => {
    expect(Object.keys(tax).sort()).toEqual([
      'EU_COUNTRIES',
      'EXEMPTION_CODES',
      'STARTER_CHECKED_ON',
      'TAX_CATEGORIES',
      'TaxCalcError',
      'calculateDocument',
      'categoryNeedsExemption',
      'countryOfVatPrefix',
      'determineSaleTax',
      'determineTax',
      'isEuCountry',
      'lineNet',
      'nexusPeriod',
      'nexusStatus',
      'normalizeVatNumber',
      'starterCodes',
      'swedishOrgNumberOk',
      'toDecimalString',
      'vatNumberShapeOk',
      'vatPrefixOf',
    ]);
  });

  it('freezes every exported array', () => {
    for (const list of [EU_COUNTRIES, TAX_CATEGORIES, EXEMPTION_CODES]) {
      expect(Object.isFrozen(list)).toBe(true);
      expect(() => (list as string[]).push('XX')).toThrow(TypeError);
    }
    expect(EU_COUNTRIES).toHaveLength(27);
    expect(TAX_CATEGORIES).toHaveLength(9);
  });

  it('gives TaxCalcError a name, a code and a line', () => {
    const error = new TaxCalcError('empty', null);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('TaxCalcError');
    expect([error.code, error.line]).toEqual(['empty', null]);
  });
});

describe('isEuCountry, vatPrefixOf, countryOfVatPrefix', () => {
  it('answer false or null for values from untyped JavaScript, never throw', () => {
    for (const value of [null, undefined, 46, {}, [], 'se', ' SE', 'SE ', '__proto__', 'EL']) {
      const v = value as unknown as string;
      expect(isEuCountry(v)).toBe(false);
      if (value !== 'EL') expect(vatPrefixOf(v)).toBeNull();
      if (value !== 'EL') expect(countryOfVatPrefix(v)).toBeNull();
    }
  });
});

describe('normalizeVatNumber', () => {
  it('removes the no-break space and the other Unicode spaces', () => {
    expect(normalizeVatNumber('DE\u00a0123\u00a0456\u00a0789')).toEqual(OK_DE);
    expect(normalizeVatNumber('DE\u202f123\u2007456\u2009789\u3000')).toEqual(OK_DE);
    expect(normalizeVatNumber('\ufeffDE 123\u2028456\u205f789')).toEqual(OK_DE);
  });

  it('refuses a zero-width space, which is not white space', () => {
    expect(normalizeVatNumber('DE\u200b123456789')).toEqual(INVALID);
    expect(normalizeVatNumber('\u200bDE123456789')).toEqual(UNKNOWN);
  });

  it('removes tabs and line breaks', () => {
    expect(normalizeVatNumber('\tDE\t123456789\r\n')).toEqual(OK_DE);
    expect(normalizeVatNumber('DE 123\n456\n789\n', 'DE')).toEqual(OK_DE);
  });

  it('refuses a lone prefix and text of only noise', () => {
    expect(normalizeVatNumber('DE')).toEqual(INVALID);
    expect(normalizeVatNumber('de')).toEqual(INVALID);
    expect(normalizeVatNumber('DE', 'DE')).toEqual(INVALID);
    expect(normalizeVatNumber(' .-\u00a0\t')).toEqual(INVALID);
    expect(normalizeVatNumber('')).toEqual(INVALID);
  });

  it('refuses text of 200 characters without error', () => {
    expect(normalizeVatNumber(`DE${'1'.repeat(198)}`)).toEqual(INVALID);
    expect(normalizeVatNumber(`ES${'X'.repeat(198)}`)).toEqual(INVALID);
    expect(normalizeVatNumber('1'.repeat(200), 'DE')).toEqual(INVALID);
    expect(normalizeVatNumber(' '.repeat(200))).toEqual(INVALID);
  });

  it('answers invalid_format for null, a number or an object passed from JavaScript', () => {
    for (const value of [null, undefined, 123456789, {}, ['DE123456789'], new String('DE1')]) {
      expect(normalizeVatNumber(value as unknown as string)).toEqual(INVALID);
      expect(normalizeVatNumber(value as unknown as string, 'DE')).toEqual(INVALID);
    }
  });

  it('answers unknown_country for a country that is not a string or not a prefix holder', () => {
    for (const country of [null, 49, 'EL', 'GB', 'NO', '', '__proto__', 'DEU']) {
      expect(normalizeVatNumber('123456789', country as unknown as string)).toEqual(UNKNOWN);
    }
  });

  it('reads Northern Ireland numbers with the XI prefix', () => {
    const xi = { ok: true, country: 'XI', number: '123456789', full: 'XI123456789' };
    expect(normalizeVatNumber('xi 123 4567 89')).toEqual(xi);
    expect(normalizeVatNumber('123456789', 'XI')).toEqual(xi);
    expect(normalizeVatNumber('XI123456789', 'XI')).toEqual(xi);
    expect(normalizeVatNumber('xi gd123')).toEqual({
      ok: true,
      country: 'XI',
      number: 'GD123',
      full: 'XIGD123',
    });
    expect(normalizeVatNumber('GB123456789')).toEqual(UNKNOWN);
    expect(normalizeVatNumber('XI123456789', 'GB')).toEqual(UNKNOWN);
  });

  it('stores Greek numbers as GR with the EL prefix, typed either way', () => {
    const gr = { ok: true, country: 'GR', number: '123456789', full: 'EL123456789' };
    expect(normalizeVatNumber('EL 123456789')).toEqual(gr);
    expect(normalizeVatNumber('gr123456789')).toEqual(gr);
    expect(normalizeVatNumber('el123456789', 'GR')).toEqual(gr);
    expect(normalizeVatNumber('GR123456789', 'GR')).toEqual(gr);
    expect(normalizeVatNumber('123456789', 'EL')).toEqual(UNKNOWN);
  });

  it('refuses a country given in lower case (T15TS02)', () => {
    expect(normalizeVatNumber('123456789', 'de')).toEqual(UNKNOWN);
    expect(normalizeVatNumber('DE123456789', 'de')).toEqual(UNKNOWN);
    expect(normalizeVatNumber('123456789', 'gr')).toEqual(UNKNOWN);
  });

  it('upper-cases ASCII letters only, so look-alike letters are refused', () => {
    expect(normalizeVatNumber('\u017fe 556036079301')).toEqual(UNKNOWN); // long s
    expect(normalizeVatNumber('x\u0131 123456789')).toEqual(UNKNOWN); // dotless i
    expect(normalizeVatNumber('\u017f12345678', 'ES')).toEqual(INVALID);
    expect(normalizeVatNumber('\uff24\uff25123456789')).toEqual(UNKNOWN); // full-width DE
    expect(normalizeVatNumber('DE\uff11\uff12\uff13456789')).toEqual(INVALID); // full-width digits
  });

  it('returns a new object each call', () => {
    const a = normalizeVatNumber('DE123456789');
    const b = normalizeVatNumber('DE123456789');
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
  });
});

describe('vatNumberShapeOk', () => {
  it('refuses empty text and an empty country', () => {
    expect(vatNumberShapeOk('DE', '')).toBe(false);
    expect(vatNumberShapeOk('', '123456789')).toBe(false);
    expect(vatNumberShapeOk('', '')).toBe(false);
  });

  it('refuses a sample with a trailing or leading newline or space', () => {
    expect(vatNumberShapeOk('DE', '123456789')).toBe(true);
    expect(vatNumberShapeOk('DE', '123456789\n')).toBe(false);
    expect(vatNumberShapeOk('DE', '\n123456789')).toBe(false);
    expect(vatNumberShapeOk('SE', '556036079301\n')).toBe(false);
    expect(vatNumberShapeOk('DE', '123456789 ')).toBe(false);
  });

  it('accepts the 12-digit Swedish VAT form only when it ends in 01', () => {
    expect(vatNumberShapeOk('SE', '556036079301')).toBe(true);
    expect(vatNumberShapeOk('SE', '198112189876')).toBe(false);
    expect(vatNumberShapeOk('SE', '5560360793')).toBe(false);
  });

  it('wants the number without its prefix, the ISO code and upper case', () => {
    expect(vatNumberShapeOk('DE', 'DE123456789')).toBe(false);
    expect(vatNumberShapeOk('EL', '123456789')).toBe(false);
    expect(vatNumberShapeOk('de', '123456789')).toBe(false);
    expect(vatNumberShapeOk('AT', 'u12345678')).toBe(false);
  });

  it('answers false for values from untyped JavaScript and for prototype names', () => {
    expect(vatNumberShapeOk('DE', 123456789 as unknown as string)).toBe(false);
    expect(vatNumberShapeOk(null as unknown as string, '123456789')).toBe(false);
    expect(vatNumberShapeOk('__proto__', '123456789')).toBe(false);
    expect(vatNumberShapeOk('constructor', '123456789')).toBe(false);
  });
});

describe('swedishOrgNumberOk', () => {
  it('refuses empty text and white space only', () => {
    expect(swedishOrgNumberOk('')).toBe(false);
    expect(swedishOrgNumberOk(' \t\n')).toBe(false);
  });

  it('accepts a sample with a trailing newline: white space is removed', () => {
    expect(swedishOrgNumberOk('5560360793\n')).toBe(true);
    expect(swedishOrgNumberOk('556036-0793\r\n')).toBe(true);
    expect(swedishOrgNumberOk('\u00a0556036 0793')).toBe(true);
    expect(swedishOrgNumberOk('5560360794\n')).toBe(false);
  });

  it('refuses the 12-digit personal-number form', () => {
    expect(swedishOrgNumberOk('198112189876')).toBe(false);
    expect(swedishOrgNumberOk('19811218-9876')).toBe(false);
    expect(swedishOrgNumberOk('165560360793')).toBe(false);
    expect(swedishOrgNumberOk('16556036-0793')).toBe(false);
    expect(swedishOrgNumberOk('556036079301')).toBe(false);
  });

  it('allows one hyphen only, and no other separator', () => {
    expect(swedishOrgNumberOk('556036--0793')).toBe(false);
    expect(swedishOrgNumberOk('5560-36-0793')).toBe(false);
    expect(swedishOrgNumberOk('556036.0793')).toBe(false);
    expect(swedishOrgNumberOk('556036+0793')).toBe(false);
  });

  it('refuses non-ASCII digits and values from untyped JavaScript', () => {
    expect(swedishOrgNumberOk('\uff15560360793')).toBe(false);
    expect(swedishOrgNumberOk(5560360793 as unknown as string)).toBe(false);
    expect(swedishOrgNumberOk(null as unknown as string)).toBe(false);
  });
});

describe('calculateDocument', () => {
  it('refuses NaN and Infinity in every number field as out_of_range', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(failure(() => calc(line({ quantity: bad })))).toBe('out_of_range@0');
      expect(failure(() => calc(line({ unitPrice: bad })))).toBe('out_of_range@0');
      expect(failure(() => calc(line({ discountPercent: bad })))).toBe('out_of_range@0');
    }
  });

  it('reads -0 quantity, price and discount as 0 and never returns -0', () => {
    const result = calc(
      line({ quantity: -0 }),
      line({ unitPrice: -0 }),
      line({ discountPercent: -0 }),
      line({ quantity: -1, unitPrice: 0 }),
    );
    expect(result.lines.map((l) => l.net)).toEqual([0, 0, 100, 0]);
    for (const n of [result.netTotal, result.taxTotal, result.total, result.lines[3]?.net]) {
      expect(Object.is(n, -0)).toBe(false);
    }
    expect(result.total).toBe(125);
  });

  it('refuses a 1e21 quantity unless the price is 0', () => {
    expect(failure(() => calc(line({ quantity: 1e21 })))).toBe('out_of_range@0');
    expect(calc(line({ quantity: 1e21, unitPrice: 0 })).total).toBe(0);
    expect(failure(() => calc(line({ unitPrice: 1e21 })))).toBe('out_of_range@0');
  });

  it('refuses Number.MIN_VALUE and 0.1 + 0.2 as too_precise', () => {
    expect(failure(() => calc(line({ quantity: Number.MIN_VALUE })))).toBe('too_precise@0');
    expect(failure(() => calc(line({ discountPercent: Number.MIN_VALUE })))).toBe('too_precise@0');
    expect(failure(() => calc(line({ quantity: 0.1 + 0.2 })))).toBe('too_precise@0');
    expect(failure(() => calc(line({ quantity: -Number.MIN_VALUE })))).toBe('too_precise@0');
  });

  it('takes a discount of exactly 100 and 0, and null or a missing one as 0', () => {
    expect(calc(line({ discountPercent: 100 })).total).toBe(0);
    expect(calc(line({ discountPercent: 0 })).total).toBe(125);
    expect(calc(line({ discountPercent: null })).total).toBe(125);
    expect(calc(line({ discountPercent: undefined })).total).toBe(125);
    expect(failure(() => calc(line({ discountPercent: 100.0001 })))).toBe('out_of_range@0');
    expect(failure(() => calc(line({ discountPercent: -0.0001 })))).toBe('out_of_range@0');
  });

  it('accepts the rates 100, 0 and 0.0000, written the normalized way', () => {
    expect(calc(line({ rate: '100' })).breakdown).toEqual([
      { category: 'S', rate: '100', taxable: 100, tax: 100 },
    ]);
    expect(calc(line({ rate: '0' })).breakdown[0]?.rate).toBe('0');
    expect(calc(line({ rate: '0.0000' })).breakdown[0]?.rate).toBe('0');
    expect(calc(line({ rate: '100.0000' })).breakdown[0]?.rate).toBe('100');
    expect(failure(() => calc(line({ rate: '100.0001' })))).toBe('out_of_range@0');
  });

  it("refuses rates with spaces, a bare point, a sign or an exponent: ' 25', '25.', '.5', '+25'", () => {
    for (const rate of [
      ' 25',
      '25 ',
      '25.',
      '.5',
      '+25',
      '-0',
      '-25',
      '2.5e1',
      '25\n',
      '',
      '\u0662\u0665',
    ]) {
      expect(failure(() => calc(line({ rate })))).toBe('out_of_range@0');
    }
    for (const rate of [25, null, undefined, ['25']]) {
      expect(failure(() => calc(line({ rate })))).toBe('out_of_range@0');
    }
  });

  it('refuses an unknown category as out_of_range', () => {
    for (const category of ['X', 's', 'VAT', '', 'constructor', '__proto__', null, 1]) {
      expect(failure(() => calc(line({ category })))).toBe('out_of_range@0');
    }
  });

  it('allows a total one unit under Number.MAX_SAFE_INTEGER and refuses one unit over', () => {
    const max = Number.MAX_SAFE_INTEGER;
    expect(calc(line({ unitPrice: max - 1, category: 'Z', rate: '0' })).total).toBe(max - 1);
    expect(calc(line({ unitPrice: max, category: 'Z', rate: '0' })).total).toBe(max);
    expect(failure(() => calc(line({ unitPrice: max, rate: '0' }), line({ unitPrice: 1 })))).toBe(
      'out_of_range@null',
    );
    // 7205759403792793 at 25 % gives tax 1801439850948198 and a total of exactly 2^53 - 1;
    // one unit more gives tax ...199 (half away from zero) and a total of 2^53 + 1.
    expect(calc(line({ unitPrice: 7205759403792793 })).total).toBe(max);
    expect(failure(() => calc(line({ unitPrice: 7205759403792794 })))).toBe('out_of_range@null');
    expect(calc(line({ unitPrice: -max, category: 'Z', rate: '0' })).total).toBe(-max);
    expect(failure(() => calc(line({ unitPrice: -max, rate: '0' }), line({ unitPrice: -1 })))).toBe(
      'out_of_range@null',
    );
    expect(failure(() => calc(line({ unitPrice: max + 1 })))).toBe('out_of_range@0');
  });

  it('works on a frozen input array of frozen lines and changes nothing', () => {
    const lines = Object.freeze([
      Object.freeze(line({ quantity: 2, discountPercent: 10 })),
      Object.freeze(line({ category: 'Z', rate: '0' })),
    ]);
    const before = JSON.stringify(lines);
    expect(calculateDocument(lines)).toEqual({
      lines: [{ net: 180 }, { net: 100 }],
      breakdown: [
        { category: 'S', rate: '25', taxable: 180, tax: 45 },
        { category: 'Z', rate: '0', taxable: 100, tax: 0 },
      ],
      netTotal: 280,
      taxTotal: 45,
      total: 325,
    });
    expect(JSON.stringify(lines)).toBe(before);
  });

  it('returns new objects each call', () => {
    const lines = [line()];
    const a = calculateDocument(lines);
    const b = calculateDocument(lines);
    expect(a).toEqual(b);
    expect(a.lines).not.toBe(b.lines);
    expect(a.breakdown[0]).not.toBe(b.breakdown[0]);
  });

  it('refuses a missing or non-object line with its index', () => {
    expect(failure(() => calc(line(), undefined))).toBe('out_of_range@1');
    expect(failure(() => calc(null))).toBe('out_of_range@0');
    expect(failure(() => calc('line'))).toBe('out_of_range@0');
    expect(failure(() => calculateDocument(new Array(2) as CalcLine[]))).toBe('out_of_range@0');
    expect(failure(() => calc({}))).toBe('out_of_range@0');
  });

  it('refuses lines that are not an array with out_of_range and no line', () => {
    for (const value of [null, undefined, 'ab', { length: 1, 0: line() }, 7]) {
      expect(failure(() => calculateDocument(value as unknown as CalcLine[]))).toBe(
        'out_of_range@null',
      );
    }
    expect(failure(() => calculateDocument([]))).toBe('empty@null');
    expect(failure(() => calculateDocument(Object.freeze([])))).toBe('empty@null');
  });

  it('refuses numbers given as text, BigInt or boolean (untyped JSON)', () => {
    for (const quantity of ['1', 1n, true]) {
      expect(failure(() => calc(line({ quantity })))).toBe('out_of_range@0');
    }
    for (const unitPrice of ['100', 100n, 1.5]) {
      expect(failure(() => calc(line({ unitPrice })))).toBe('out_of_range@0');
    }
    for (const discountPercent of ['10', false]) {
      expect(failure(() => calc(line({ discountPercent })))).toBe('out_of_range@0');
    }
  });
});

describe('lineNet', () => {
  it('refuses NaN and Infinity, with no line', () => {
    expect(failure(() => lineNet({ quantity: Number.NaN, unitPrice: 1 }))).toBe(
      'out_of_range@null',
    );
    expect(failure(() => lineNet({ quantity: 1, unitPrice: Number.POSITIVE_INFINITY }))).toBe(
      'out_of_range@null',
    );
    expect(failure(() => lineNet({ quantity: 1, unitPrice: 1, discountPercent: Number.NaN }))).toBe(
      'out_of_range@null',
    );
  });

  it('answers 0, never -0, for -0 and for a negative net rounded to zero', () => {
    expect(Object.is(lineNet({ quantity: -0, unitPrice: 100 }), 0)).toBe(true);
    expect(Object.is(lineNet({ quantity: 1, unitPrice: -0, discountPercent: -0 }), 0)).toBe(true);
    expect(Object.is(lineNet({ quantity: -0.000001, unitPrice: 1 }), 0)).toBe(true);
  });

  it('handles 1e21, Number.MIN_VALUE and 0.1 + 0.2', () => {
    expect(failure(() => lineNet({ quantity: 1e21, unitPrice: 1 }))).toBe('out_of_range@null');
    expect(lineNet({ quantity: 1e21, unitPrice: 0 })).toBe(0);
    expect(failure(() => lineNet({ quantity: Number.MIN_VALUE, unitPrice: 1 }))).toBe(
      'too_precise@null',
    );
    expect(failure(() => lineNet({ quantity: 0.1 + 0.2, unitPrice: 1 }))).toBe('too_precise@null');
  });

  it('takes discounts of 100 and 0', () => {
    expect(lineNet({ quantity: 3, unitPrice: 999, discountPercent: 100 })).toBe(0);
    expect(lineNet({ quantity: 3, unitPrice: 999, discountPercent: 0 })).toBe(2997);
  });

  it('gives the safe-integer limit and refuses one unit over', () => {
    const max = Number.MAX_SAFE_INTEGER;
    expect(lineNet({ quantity: 1, unitPrice: max })).toBe(max);
    expect(lineNet({ quantity: 1, unitPrice: max - 1 })).toBe(max - 1);
    expect(failure(() => lineNet({ quantity: 1.000001, unitPrice: max }))).toBe(
      'out_of_range@null',
    );
  });

  it('works on a frozen line and refuses a line that is not an object', () => {
    expect(lineNet(Object.freeze({ quantity: 2, unitPrice: 50, discountPercent: 50 }))).toBe(50);
    for (const value of [null, undefined, 'line', 3]) {
      expect(failure(() => lineNet(value as unknown as CalcLine))).toBe('out_of_range@null');
    }
  });
});

describe('toDecimalString', () => {
  it('writes -0 as 0, and out exponents', () => {
    expect(toDecimalString(-0, 0)).toBe('0');
    expect(toDecimalString(1e21, 0)).toBe('1000000000000000000000');
    expect(toDecimalString(1.5e-6, 7)).toBe('0.0000015');
    expect(toDecimalString(-1e-7, 7)).toBe('-0.0000001');
  });

  it('answers null for NaN, Infinity, Number.MIN_VALUE and 0.1 + 0.2 at 6 digits', () => {
    expect(toDecimalString(Number.NaN, 6)).toBeNull();
    expect(toDecimalString(Number.NEGATIVE_INFINITY, 6)).toBeNull();
    expect(toDecimalString(Number.MIN_VALUE, 6)).toBeNull();
    expect(toDecimalString(0.1 + 0.2, 6)).toBeNull();
    expect(toDecimalString(0.1 + 0.2, 17)).toBe('0.30000000000000004');
  });

  it('answers null when maxDigits is not a whole number of zero or more', () => {
    for (const digits of [Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY, undefined, '6', null]) {
      expect(toDecimalString(1.5, digits as unknown as number)).toBeNull();
    }
    expect(toDecimalString(1.5, 1)).toBe('1.5');
    expect(toDecimalString(2, 0)).toBe('2');
  });

  it('answers null for values that are not numbers', () => {
    for (const value of ['1', 1n, null, undefined, {}]) {
      expect(toDecimalString(value as unknown as number, 6)).toBeNull();
    }
  });
});

describe('determineTax', () => {
  const code = (
    country: string,
    c: string,
    category: TaxCodeInfo['category'],
    rateClass: TaxCodeInfo['rateClass'],
    rate: string,
  ): TaxCodeInfo => ({ id: `${country}-${c}`, code: c, category, rateClass, country, rate });
  const catalog = [
    code('SE', 'S25', 'S', 'standard', '25'),
    code('SE', 'K', 'K', 'none', '0'),
    code('SE', 'AE', 'AE', 'none', '0'),
    code('SE', 'G', 'G', 'none', '0'),
    code('SE', 'O', 'O', 'none', '0'),
    code('DE', 'S19', 'S', 'standard', '19'),
  ];
  const S25 = catalog[0] as TaxCodeInfo;
  const findIn: DetermineInput['find'] = (country, by) =>
    catalog.find(
      (c) =>
        c.country === country &&
        ('category' in by ? c.category === by.category : c.rateClass === by.rateClass),
    ) ?? null;

  function input(patch: Partial<DetermineInput> & { buyer?: Partial<DetermineInput['buyer']> }) {
    const { buyer, ...rest } = patch;
    return {
      seller: { country: 'SE', registrations: [] },
      supply: 'goods',
      chosen: S25,
      find: findIn,
      ...rest,
      buyer: { country: 'DE', vatNumber: 'DE123456789', vatValid: true, ...buyer },
    } as DetermineInput;
  }

  function deepFreeze<T>(value: T): T {
    if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
      for (const v of Object.values(value)) deepFreeze(v);
      Object.freeze(value);
    }
    return value;
  }

  function outcome(run: () => unknown): string {
    try {
      const r = run() as { ok: boolean; reason?: string; issue?: string; code?: TaxCodeInfo };
      return r.ok ? `${r.reason}:${r.code?.id}` : String(r.issue);
    } catch (error) {
      return (error as Error).name;
    }
  }

  it('works on a frozen input and changes nothing', () => {
    const frozen = deepFreeze(input({ seller: { country: 'SE', registrations: [] } }));
    const before = JSON.stringify(frozen);
    expect(determineTax(frozen)).toEqual({ ok: true, code: catalog[1], reason: 'intra_eu_goods' });
    const oss = deepFreeze(
      input({
        seller: { country: 'SE', registrations: [{ country: 'SE', scheme: 'oss' }] },
        buyer: { vatNumber: null, vatValid: null },
      }),
    );
    expect(outcome(() => determineTax(oss))).toBe('oss:DE-S19');
    expect(JSON.stringify(frozen)).toBe(before);
  });

  it('lets an error thrown by find pass through unchanged', () => {
    const thrown = new Error('database down');
    const failing = () => {
      throw thrown;
    };
    let caught: unknown;
    try {
      determineTax(input({ find: failing }));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBe(thrown);
    const odd = { reason: 'not an Error' };
    let caughtOdd: unknown;
    try {
      determineTax(
        input({
          find: () => {
            throw odd;
          },
          buyer: { country: 'US', vatNumber: null },
        }),
      );
    } catch (error) {
      caughtOdd = error;
    }
    expect(caughtOdd).toBe(odd);
  });

  it('throws RangeError for lower-case or three-letter countries (T15TS06)', () => {
    for (const country of ['se', 'Se', 'SWE', 'S', '', ' SE', 'SE ', 'S1']) {
      expect(() => determineTax(input({ seller: { country, registrations: [] } }))).toThrow(
        RangeError,
      );
    }
    for (const country of ['de', 'DEU', 'De', '', 'D1']) {
      expect(() => determineTax(input({ buyer: { country } }))).toThrow(RangeError);
    }
    for (const country of [undefined, 46, {}]) {
      expect(() =>
        determineTax(input({ buyer: { country: country as unknown as string } })),
      ).toThrow(RangeError);
    }
  });

  it('treats a find answer of undefined like null', () => {
    const none = () => undefined as unknown as TaxCodeInfo | null;
    expect(outcome(() => determineTax(input({ find: none })))).toBe('no_code_for_category');
    expect(
      outcome(() =>
        determineTax(
          input({
            find: none,
            seller: { country: 'SE', registrations: [{ country: 'SE', scheme: 'oss' }] },
            buyer: { vatNumber: null, vatValid: null },
          }),
        ),
      ),
    ).toBe('no_code_for_country');
  });

  it('counts a vatValid that is neither true nor false as unchecked', () => {
    for (const vatValid of [undefined, 'true', 1, {}]) {
      const v = vatValid as unknown as boolean;
      expect(outcome(() => determineTax(input({ buyer: { vatValid: v } })))).toBe(
        'vat_number_unchecked',
      );
      expect(
        outcome(() => determineTax(input({ chosen: catalog[2], buyer: { vatValid: v } }))),
      ).toBe('vat_number_unchecked');
    }
    expect(outcome(() => determineTax(input({})))).toBe('intra_eu_goods:SE-K');
    expect(outcome(() => determineTax(input({ buyer: { vatValid: false } })))).toBe(
      'vat_number_invalid',
    );
  });

  it('treats a VAT number that is not text, or white space only, as none', () => {
    for (const vatNumber of [123456789, ' \u00a0\t', '']) {
      const n = vatNumber as unknown as string;
      expect(outcome(() => determineTax(input({ buyer: { vatNumber: n } })))).toBe(
        'domestic:SE-S25',
      );
      expect(
        outcome(() => determineTax(input({ chosen: catalog[1], buyer: { vatNumber: n } }))),
      ).toBe('buyer_vat_required');
    }
  });

  it('reads the number prefix after removing white space, dots and hyphens, in upper case', () => {
    // Unicode upper case, as T15TS06 settled: a long s reads as the seller's own prefix `SE`, a
    // refusal; the VAT number itself is checked with `normalizeVatNumber` (ASCII only) first.
    expect(
      outcome(() => determineTax(input({ buyer: { vatNumber: '\u017fe556036079301' } }))),
    ).toBe('vat_number_invalid');
    expect(
      outcome(() => determineTax(input({ buyer: { vatNumber: '\u00a0s.e-556036079301' } }))),
    ).toBe('vat_number_invalid');
    expect(
      outcome(() => determineTax(input({ buyer: { country: 'GB', vatNumber: ' xi 123456789' } }))),
    ).toBe('intra_eu_goods:SE-K');
  });

  it('throws RangeError for a supply or chosen category outside the design', () => {
    for (const supply of ['Goods', 'service', '', undefined]) {
      expect(() => determineTax(input({ supply: supply as 'goods' }))).toThrow(RangeError);
    }
    for (const category of ['s', 'VAT', undefined]) {
      const chosen = { ...S25, category: category as 'S' };
      expect(() => determineTax(input({ chosen }))).toThrow(RangeError);
    }
  });

  it('throws TypeError for a missing part of the input', () => {
    const cases: unknown[] = [
      null,
      undefined,
      'input',
      { ...input({}), seller: null },
      { ...input({}), buyer: undefined },
      { ...input({}), chosen: null },
      { ...input({}), find: null },
      { ...input({}), seller: { country: 'SE' } },
      { ...input({}), seller: { country: 'SE', registrations: [null] } },
    ];
    for (const value of cases) {
      expect(() => determineTax(value as DetermineInput)).toThrow(TypeError);
    }
  });

  it('checks the countries before the other parts (rule 0 first)', () => {
    expect(() =>
      determineTax({
        ...input({ supply: 'x' as 'goods' }),
        seller: { country: 'se', registrations: [] },
      }),
    ).toThrow(RangeError);
    expect(() =>
      determineTax({
        ...input({}),
        chosen: null as unknown as TaxCodeInfo,
        buyer: { country: 'de', vatNumber: null, vatValid: null },
      }),
    ).toThrow(RangeError);
  });
});

describe('starterCodes', () => {
  it('is not changed by changing a returned array, object, name or rate row', () => {
    const first = starterCodes('SE');
    const snapshot = JSON.stringify(first);
    const s25 = first[0];
    if (s25 === undefined) throw new Error('no SE codes');
    s25.code = 'CHANGED';
    s25.name.sv = 'ändrad';
    s25.name.xx = 'new language';
    (s25.rates[0] as { rate: string }).rate = '99';
    s25.rates.push({ validFrom: '2030-01-01', rate: '1' });
    const ae = first.find((c) => c.category === 'AE');
    if (ae?.exemptionText) ae.exemptionText.en = 'changed';
    first.reverse();
    first.push({ ...s25, code: 'EXTRA' });

    expect(JSON.stringify(starterCodes('SE'))).toBe(snapshot);

    const de = starterCodes('DE');
    const deSnapshot = JSON.stringify(de);
    const deRate = de[0]?.rates[0];
    if (deRate === undefined) throw new Error('no DE rate');
    deRate.rate = '7';
    (de[0] as { name: Record<string, string> }).name.en = 'changed';
    de.length = 0;
    expect(JSON.stringify(starterCodes('DE'))).toBe(deSnapshot);
  });

  it('gives new objects all the way down on each call', () => {
    const a = starterCodes('FI');
    const b = starterCodes('FI');
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
    expect(a[0]).not.toBe(b[0]);
    expect(a[0]?.name).not.toBe(b[0]?.name);
    expect(a[0]?.rates).not.toBe(b[0]?.rates);
    expect(a[0]?.rates[0]).not.toBe(b[0]?.rates[0]);
    expect(a[1]?.exemptionText).not.toBe(b[1]?.exemptionText);
  });

  it('answers [] for lower case, XI, prototype names and values from untyped JavaScript', () => {
    for (const country of ['se', 'XI', 'GB', '__proto__', 'constructor', '', null, 46, {}]) {
      expect(starterCodes(country as unknown as string)).toEqual([]);
    }
  });
});
