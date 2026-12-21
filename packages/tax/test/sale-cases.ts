// The fixed tables of the sale tax (autobuild/steps/T15J-contract.md, section 4). Plain `node`
// loads this file: erasable TypeScript only; it imports only `determine-cases.ts`.
//
// `SALE_INPUT_CASES` holds whole inputs: each is built from one valid base input and has one
// (or, to prove the order of contract 2.1, two) changes. `error` is the class `checkSaleInput`
// throws, or `null` for an input that looks malformed but is let through.
import { type CaseCode, codeById, findIn, TAX_CODES } from './determine-cases.ts';

function usRow(code: string, category: CaseCode['category']): CaseCode {
  return {
    id: `US-${code}`,
    code,
    category,
    rateClass: category === 'S' ? 'standard' : 'none',
    country: 'US',
    rate: '0',
  };
}

/** The US codes of a tenant with a US pack: standard, exempt and "no tax collected". */
export const US_CODES: readonly CaseCode[] = [
  usRow('US_ST', 'S'),
  usRow('US_EX', 'E'),
  usRow('US_NT', 'O'),
];

export const SALE_CODES: readonly CaseCode[] = [...TAX_CODES, ...US_CODES];

export type SaleInputCase = {
  why: string;
  input: unknown;
  error: 'TypeError' | 'RangeError' | null;
};

type Obj = Record<string, unknown>;

const find = findIn(SALE_CODES);

function usSeller(over: Obj = {}): Obj {
  return {
    country: 'US',
    regime: 'us_sales_tax',
    registrations: [{ country: 'US', region: 'CA', scheme: 'us_sales_tax' }],
    ...over,
  };
}

function euSeller(over: Obj = {}): Obj {
  return {
    country: 'SE',
    regime: 'eu_vat',
    registrations: [{ country: 'SE', scheme: 'vat' }],
    ...over,
  };
}

function buyer(over: Obj = {}): Obj {
  return {
    country: 'US',
    region: 'CA',
    postalCode: '94105',
    vatNumber: null,
    vatValid: null,
    ...over,
  };
}

function item(over: Obj = {}): Obj {
  return { supply: 'goods', taxClass: 'general_goods', regionHasSalesTax: true, ...over };
}

/** The valid US input; `parts` replaces whole parts (`seller`, `buyer`, `item`, `chosen`, `find`). */
function us(parts: Obj = {}): Obj {
  return {
    seller: usSeller(),
    buyer: buyer(),
    item: item(),
    chosen: codeById(SALE_CODES, 'US-US_ST'),
    find,
    ...parts,
  };
}

/** The valid EU input. */
function eu(parts: Obj = {}): Obj {
  return {
    seller: euSeller(),
    buyer: buyer({ country: 'DE', region: null, postalCode: null }),
    item: item({ regionHasSalesTax: undefined, taxClass: null }),
    chosen: codeById(SALE_CODES, 'SE-S25'),
    find,
    ...parts,
  };
}

/** A registrations array with a hole at index 1. */
function withHole(): unknown[] {
  const list = new Array<unknown>(2);
  list[0] = { country: 'US', region: 'CA', scheme: 'us_sales_tax' };
  return list;
}

export const SALE_INPUT_VALID: readonly unknown[] = [us(), eu()];

export const SALE_INPUT_CASES: readonly SaleInputCase[] = [
  // 1 and 2: the objects (TypeError)
  { why: 'item 1: input is null', input: null, error: 'TypeError' },
  { why: 'item 1: input is a string', input: 'sale', error: 'TypeError' },
  { why: 'item 2: seller is missing', input: us({ seller: undefined }), error: 'TypeError' },
  { why: 'item 2: buyer is null', input: us({ buyer: null }), error: 'TypeError' },
  { why: 'item 2: item is a number', input: us({ item: 5 }), error: 'TypeError' },
  // 3: the countries
  {
    why: 'item 3: seller country in lower case',
    input: us({ seller: usSeller({ country: 'us' }) }),
    error: 'RangeError',
  },
  {
    why: 'item 3: seller country is a number',
    input: eu({ seller: euSeller({ country: 46 }) }),
    error: 'RangeError',
  },
  {
    why: 'item 3: buyer country has three letters',
    input: us({ buyer: buyer({ country: 'USA' }) }),
    error: 'RangeError',
  },
  {
    why: 'item 3: buyer country is undefined, not null',
    input: eu({ buyer: buyer({ country: undefined }) }),
    error: 'RangeError',
  },
  // 4: the regime
  {
    why: 'item 4: regime is vat',
    input: us({ seller: usSeller({ regime: 'vat' }) }),
    error: 'RangeError',
  },
  // 5: the region of a US location
  {
    why: 'item 5: region in lower case',
    input: us({ buyer: buyer({ region: 'ca' }) }),
    error: 'RangeError',
  },
  {
    why: 'item 5: region has three letters',
    input: us({ buyer: buyer({ region: 'CAL' }) }),
    error: 'RangeError',
  },
  {
    why: 'item 5: region is empty',
    input: us({ buyer: buyer({ region: '' }) }),
    error: 'RangeError',
  },
  {
    why: 'item 5: region is undefined, not null',
    input: us({ buyer: buyer({ region: undefined }) }),
    error: 'RangeError',
  },
  {
    why: 'item 5: buyer without country reads as US, region in lower case',
    input: us({ buyer: buyer({ country: null, region: 'tx' }) }),
    error: 'RangeError',
  },
  // 6: the postal code of a US location
  {
    why: 'item 6: postal code is empty',
    input: us({ buyer: buyer({ postalCode: '' }) }),
    error: 'RangeError',
  },
  {
    why: 'item 6: postal code is only white space',
    input: us({ buyer: buyer({ postalCode: '   ' }) }),
    error: 'RangeError',
  },
  {
    why: 'item 6: postal code has eleven characters',
    input: us({ buyer: buyer({ postalCode: '12345-67890' }) }),
    error: 'RangeError',
  },
  {
    why: 'item 6: postal code is a number',
    input: us({ buyer: buyer({ postalCode: 94105 }) }),
    error: 'RangeError',
  },
  {
    why: 'item 6: postal code of ten characters passes',
    input: us({ buyer: buyer({ postalCode: '12345-6789' }) }),
    error: null,
  },
  // 7: the supply
  {
    why: 'item 7: supply is service',
    input: us({ item: item({ supply: 'service' }) }),
    error: 'RangeError',
  },
  // 8: the tax class
  {
    why: 'item 8: tax class is empty',
    input: us({ item: item({ taxClass: '' }) }),
    error: 'RangeError',
  },
  {
    why: 'item 8: tax class is only white space',
    input: us({ item: item({ taxClass: ' \t ' }) }),
    error: 'RangeError',
  },
  {
    why: 'item 8: tax class is undefined, not null',
    input: eu({ item: item({ taxClass: undefined }) }),
    error: 'RangeError',
  },
  // 9: the flag of the state
  {
    why: 'item 9: US region without regionHasSalesTax',
    input: us({ item: item({ regionHasSalesTax: undefined }) }),
    error: 'TypeError',
  },
  {
    why: 'item 9: regionHasSalesTax is null',
    input: us({ item: item({ regionHasSalesTax: null }) }),
    error: 'RangeError',
  },
  {
    why: 'item 9: regionHasSalesTax is the text yes',
    input: us({ item: item({ regionHasSalesTax: 'yes' }) }),
    error: 'RangeError',
  },
  {
    why: 'item 9: regionHasSalesTax false passes',
    input: us({ item: item({ regionHasSalesTax: false }) }),
    error: null,
  },
  {
    why: 'item 9: without a region the flag is not checked',
    input: us({ buyer: buyer({ region: null }), item: item({ regionHasSalesTax: undefined }) }),
    error: null,
  },
  // 10: the chosen code
  { why: 'item 10: chosen is missing', input: us({ chosen: undefined }), error: 'TypeError' },
  {
    why: 'item 10: chosen category is not a tax category',
    input: us({ chosen: { ...codeById(SALE_CODES, 'US-US_ST'), category: 'X' } }),
    error: 'RangeError',
  },
  // 11: the registrations
  {
    why: 'item 11: registrations is not an array',
    input: us({ seller: usSeller({ registrations: 'CA' }) }),
    error: 'TypeError',
  },
  {
    why: 'item 11: registrations has a hole',
    input: us({ seller: usSeller({ registrations: withHole() }) }),
    error: 'TypeError',
  },
  {
    why: 'item 11: a registration is null',
    input: eu({ seller: euSeller({ registrations: [null] }) }),
    error: 'TypeError',
  },
  {
    why: 'item 11: registration country in lower case',
    input: eu({ seller: euSeller({ registrations: [{ country: 'se', scheme: 'vat' }] }) }),
    error: 'RangeError',
  },
  {
    why: 'item 11: registration scheme is gst',
    input: eu({ seller: euSeller({ registrations: [{ country: 'SE', scheme: 'gst' }] }) }),
    error: 'RangeError',
  },
  {
    why: 'item 11: registration region in lower case',
    input: us({
      seller: usSeller({
        registrations: [{ country: 'US', region: 'ca', scheme: 'us_sales_tax' }],
      }),
    }),
    error: 'RangeError',
  },
  {
    why: 'item 11: us_sales_tax registration without a region',
    input: us({ seller: usSeller({ registrations: [{ country: 'US', scheme: 'us_sales_tax' }] }) }),
    error: 'RangeError',
  },
  {
    why: 'item 11: us_sales_tax registration with a null region',
    input: us({
      seller: usSeller({
        registrations: [{ country: 'US', region: null, scheme: 'us_sales_tax' }],
      }),
    }),
    error: 'RangeError',
  },
  {
    why: 'item 11: vat registration with a region',
    input: eu({
      seller: euSeller({ registrations: [{ country: 'SE', region: 'CA', scheme: 'vat' }] }),
    }),
    error: 'RangeError',
  },
  {
    why: 'item 11: oss registration with a region',
    input: eu({
      seller: euSeller({ registrations: [{ country: 'SE', region: 'CA', scheme: 'oss' }] }),
    }),
    error: 'RangeError',
  },
  {
    why: 'item 11: vat registration with a null region passes',
    input: eu({
      seller: euSeller({
        registrations: [
          { country: 'SE', region: null, scheme: 'vat' },
          { country: 'SE', scheme: 'oss' },
        ],
      }),
    }),
    error: null,
  },
  // 12: the code finder
  { why: 'item 12: find is not a function', input: us({ find: 'find' }), error: 'TypeError' },
  // Let through: fields that 2.1 ignores outside a US location
  {
    why: 'Australian region NSW for a US seller selling to Australia',
    input: us({
      buyer: buyer({ country: 'AU', region: 'NSW', postalCode: '2000' }),
      item: item({ regionHasSalesTax: undefined }),
    }),
    error: null,
  },
  {
    why: 'long British postcode for a US seller selling to the UK',
    input: us({
      buyer: buyer({ country: 'GB', region: null, postalCode: 'SW1A 1AA, London, England' }),
    }),
    error: null,
  },
  {
    why: 'lower-case region for an EU seller',
    input: eu({ buyer: buyer({ country: 'DE', region: 'by', postalCode: '' }) }),
    error: null,
  },
  {
    why: 'EU seller with a US-looking buyer and no flag',
    input: eu({
      buyer: buyer({ country: 'US', region: 'CAL' }),
      item: item({ regionHasSalesTax: 'yes' }),
    }),
    error: null,
  },
  {
    why: 'VAT number and check result are not checked',
    input: eu({
      buyer: buyer({
        country: 'DE',
        region: null,
        postalCode: null,
        vatNumber: 12,
        vatValid: 'maybe',
      }),
    }),
    error: null,
  },
  // The order: two items broken at once, the earlier item decides
  {
    why: 'order: bad supply (7) before chosen null (10)',
    input: us({ item: item({ supply: 'service' }), chosen: null }),
    error: 'RangeError',
  },
  {
    why: 'order: buyer missing (2, TypeError) before seller country in lower case (3)',
    input: us({ seller: usSeller({ country: 'us' }), buyer: undefined }),
    error: 'TypeError',
  },
  {
    why: 'order: regime (4) before chosen null (10)',
    input: us({ seller: usSeller({ regime: 'vat' }), chosen: null }),
    error: 'RangeError',
  },
  {
    why: 'order: region in lower case (5) before missing flag (9)',
    input: us({ buyer: buyer({ region: 'ca' }), item: item({ regionHasSalesTax: undefined }) }),
    error: 'RangeError',
  },
  {
    why: 'order: empty tax class (8) before missing flag (9)',
    input: us({ item: item({ taxClass: '', regionHasSalesTax: undefined }) }),
    error: 'RangeError',
  },
  {
    why: 'order: flag null (9) before chosen missing (10)',
    input: us({ item: item({ regionHasSalesTax: null }), chosen: undefined }),
    error: 'RangeError',
  },
  {
    why: 'order: chosen category (10) before registrations not an array (11)',
    input: us({
      chosen: { ...codeById(SALE_CODES, 'US-US_ST'), category: 'X' },
      seller: usSeller({ registrations: null }),
    }),
    error: 'RangeError',
  },
  {
    why: 'order: chosen missing (10, TypeError) before a bad registration country (11)',
    input: eu({
      chosen: null,
      seller: euSeller({ registrations: [{ country: 'se', scheme: 'vat' }] }),
    }),
    error: 'TypeError',
  },
  {
    why: 'order: hole (11, TypeError) before a bad country of registration 0 (11, RangeError)',
    input: eu({
      seller: euSeller({
        registrations: (() => {
          const l = new Array<unknown>(2);
          l[0] = { country: 'se', scheme: 'vat' };
          return l;
        })(),
      }),
    }),
    error: 'TypeError',
  },
  {
    why: 'order: bad registration country (11) before find not a function (12)',
    input: eu({
      seller: euSeller({ registrations: [{ country: 'se', scheme: 'vat' }] }),
      find: null,
    }),
    error: 'RangeError',
  },
];
