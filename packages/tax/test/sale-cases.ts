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

// ---------- SALE_CASES (T15JS02: the eu_vat rows) ----------
//
// Each `expected` is derived by hand from the rules of `determine-cases.ts` (0 to 6), which the
// eu_vat regime delegates to: a row's `item.taxClass`, `buyer.region`, `buyer.postalCode` and a
// `us_sales_tax` registration change nothing there. `lookup` names the category of the one
// `find` call of a `no_code_for_category` row, as `expected.lookup` does in `DETERMINE_CASES`.

export type SaleSeller = {
  country: string;
  regime: 'eu_vat' | 'us_sales_tax';
  registrations: {
    country: string;
    region?: string | null;
    scheme: 'vat' | 'oss' | 'us_sales_tax';
  }[];
};
export type SaleBuyer = {
  country: string | null;
  region: string | null;
  postalCode: string | null;
  vatNumber: string | null;
  vatValid: boolean | null;
};
export type SaleItem = {
  supply: 'goods' | 'services';
  taxClass: string | null;
  regionHasSalesTax?: boolean;
};
export type SaleExpected =
  | {
      ok: true;
      engine: 'pack';
      code: string;
      reason:
        | 'chosen'
        | 'domestic'
        | 'intra_eu_goods'
        | 'reverse_charge'
        | 'oss'
        | 'export'
        | 'outside_scope';
    }
  | {
      ok: true;
      engine: 'provider';
      jurisdiction: { country: 'US'; region: string; postalCode: string | null };
      taxClass: string | null;
      reason: 'us_destination';
    }
  | {
      ok: true;
      engine: 'none';
      code: string | null;
      reason: 'us_export' | 'us_no_sales_tax' | 'us_not_registered';
    }
  | {
      ok: false;
      issue:
        | 'buyer_vat_required'
        | 'vat_number_unchecked'
        | 'vat_number_invalid'
        | 'no_code_for_country'
        | 'no_code_for_category'
        | 'buyer_region_required'
        | 'regime_not_supported';
    };
export type SaleCase = {
  why: string;
  seller: SaleSeller;
  buyer: SaleBuyer;
  item: SaleItem;
  /** an id of `SALE_CODES` */
  chosen: string;
  catalog?: 'eu_only';
  /** the category of the one `find` call of a `no_code_for_category` row */
  lookup?: 'K' | 'AE' | 'G' | 'O';
  expected: SaleExpected;
};

type SaleReg = SaleSeller['registrations'][number];
const rVat = (country: string): SaleReg => ({ country, scheme: 'vat' });
const rOss = (country: string): SaleReg => ({ country, scheme: 'oss' });
const rUs = (region: string): SaleReg => ({ country: 'US', region, scheme: 'us_sales_tax' });

function euS(country: string, ...registrations: SaleReg[]): SaleSeller {
  return { country, regime: 'eu_vat', registrations };
}
/** A consumer (no VAT number); `facts` adds a US region and postal code the EU rules ignore. */
function cons(country: string | null, facts: [string, string] | null = null): SaleBuyer {
  return {
    country,
    region: facts ? facts[0] : null,
    postalCode: facts ? facts[1] : null,
    vatNumber: null,
    vatValid: null,
  };
}
/** A buyer with a VAT number as typed and the answer of the VIES check. */
function biz(
  country: string | null,
  vatNumber: string,
  vatValid: boolean | null,
  facts: [string, string] | null = null,
): SaleBuyer {
  return { ...cons(country, facts), vatNumber, vatValid };
}
const goods = (taxClass: string | null = null): SaleItem => ({ supply: 'goods', taxClass });
const services = (taxClass: string | null = null): SaleItem => ({ supply: 'services', taxClass });
const pack = (
  code: string,
  reason: Extract<SaleExpected, { engine: 'pack' }>['reason'],
): SaleExpected => ({
  ok: true,
  engine: 'pack',
  code,
  reason,
});
const fail = (issue: Extract<SaleExpected, { ok: false }>['issue']): SaleExpected => ({
  ok: false,
  issue,
});

function sc(
  why: string,
  seller: SaleSeller,
  buyer: SaleBuyer,
  item: SaleItem,
  chosen: string,
  expected: SaleExpected,
  lookup?: SaleCase['lookup'],
): SaleCase {
  return lookup === undefined
    ? { why, seller, buyer, item, chosen, expected }
    : { why, seller, buyer, item, chosen, lookup, expected };
}

const SE_N = 'SE556677889901';
const DE_N = 'DE123456789';
const FR_N = 'FR12345678901';
const IE_N = 'IE6388047V';
const XI_N = 'XI123456789';
const US_N = 'US12-3456789';
const NO_N = 'NO923456789MVA';
const TX_ESS = 'electronically_supplied_services';

// ---------- T15JS03: helpers of the us_sales_tax rows ----------

function usS(country: string, ...registrations: SaleReg[]): SaleSeller {
  return { country, regime: 'us_sales_tax', registrations };
}
/** The US seller of most rows: registered in California and Oregon. */
const US_CA_OR = (): SaleSeller => usS('US', rUs('CA'), rUs('OR'));
/** A US consumer in `region` (`null`: the address has no state) with a postal code. */
function usBuyer(region: string | null, postalCode: string | null = null): SaleBuyer {
  return { country: 'US', region, postalCode, vatNumber: null, vatValid: null };
}
/** A buyer outside the US; a region and a postal code are facts the rows may add to show they are ignored. */
function abroad(
  country: string | null,
  vat: [string, boolean | null] | null = null,
  facts: [string, string] | null = null,
): SaleBuyer {
  return vat === null ? cons(country, facts) : biz(country, vat[0], vat[1], facts);
}
const flagged = (
  supply: SaleItem['supply'],
  taxClass: string | null,
  regionHasSalesTax?: boolean,
): SaleItem =>
  regionHasSalesTax === undefined ? { supply, taxClass } : { supply, taxClass, regionHasSalesTax };
const provider = (
  region: string,
  postalCode: string | null,
  taxClass: string | null,
): SaleExpected => ({
  ok: true,
  engine: 'provider',
  jurisdiction: { country: 'US', region, postalCode },
  taxClass,
  reason: 'us_destination',
});
const noTax = (
  reason: Extract<SaleExpected, { engine: 'none' }>['reason'],
  code: string | null = 'US-US_NT',
): SaleExpected => ({ ok: true, engine: 'none', code, reason });
const GEN_GOODS = 'general_goods';
const GEN_SERVICES = 'general_services';
const SAAS = 'software_as_a_service';
const DIGITAL_GOODS = 'digital_goods';

export const SALE_CASES: readonly SaleCase[] = [
  // Rule 1: a chosen code other than S is kept.
  sc(
    'eu 1: an E line abroad stays E',
    euS('SE', rVat('SE')),
    cons('US'),
    goods(),
    'SE-E',
    pack('SE-E', 'chosen'),
  ),
  sc(
    'eu 1: a Z line at home stays Z',
    euS('SE', rVat('SE')),
    cons('SE'),
    goods(),
    'SE-Z',
    pack('SE-Z', 'chosen'),
  ),
  sc(
    'eu 1: AE with a valid DE number stays AE',
    euS('SE', rVat('SE')),
    biz('DE', DE_N, true),
    services(),
    'SE-AE',
    pack('SE-AE', 'chosen'),
  ),
  sc(
    'eu 1: K to a Northern Ireland business for goods stays K',
    euS('SE', rVat('SE')),
    biz('XI', XI_N, true),
    goods(),
    'SE-K',
    pack('SE-K', 'chosen'),
  ),
  sc(
    'eu 1: an O line to a US business keeps O even with an invalid number',
    euS('SE', rVat('SE')),
    biz('US', US_N, false, ['CA', '94105']),
    services(),
    'SE-O',
    pack('SE-O', 'chosen'),
  ),

  // Rule 2: domestic, or no buyer country.
  sc(
    'eu 2: goods at home to a consumer',
    euS('SE', rVat('SE')),
    cons('SE'),
    goods(),
    'SE-S25',
    pack('SE-S25', 'domestic'),
  ),
  sc(
    'eu 2: services, no buyer country',
    euS('SE', rVat('SE')),
    cons(null),
    services(),
    'SE-S12',
    pack('SE-S12', 'domestic'),
  ),
  sc(
    'eu 2: services at home ignore an invalid number and the tax class',
    euS('SE', rVat('SE')),
    biz('SE', SE_N, false),
    services(TX_ESS),
    'SE-S25',
    pack('SE-S25', 'domestic'),
  ),

  // Rule 3: intra-EU supply to a business.
  sc(
    'eu 3: goods to a German business with a valid number',
    euS('SE', rVat('SE')),
    biz('DE', DE_N, true),
    goods(),
    'SE-S25',
    pack('SE-K', 'intra_eu_goods'),
  ),
  sc(
    'eu 3: goods to a French business, an oss registration does not matter',
    euS('SE', rVat('SE'), rOss('SE')),
    biz('FR', FR_N, true),
    goods(),
    'SE-S25',
    pack('SE-K', 'intra_eu_goods'),
  ),
  sc(
    'eu 3: goods to a Northern Ireland business (EU rules for goods)',
    euS('SE', rVat('SE')),
    biz('XI', XI_N, true),
    goods(),
    'SE-S25',
    pack('SE-K', 'intra_eu_goods'),
  ),
  sc(
    'eu 3: Greek seller, goods to a German business',
    euS('GR', rVat('GR')),
    biz('DE', DE_N, true),
    goods(),
    'GR-S24',
    pack('GR-K', 'intra_eu_goods'),
  ),
  sc(
    'eu 3: services to a German business with a valid number',
    euS('SE', rVat('SE')),
    biz('DE', DE_N, true),
    services(),
    'SE-S25',
    pack('SE-AE', 'reverse_charge'),
  ),
  sc(
    'eu 3: services to a French business, oss registered and an electronic tax class',
    euS('SE', rVat('SE'), rOss('SE')),
    biz('FR', FR_N, true),
    services(TX_ESS),
    'SE-S25',
    pack('SE-AE', 'reverse_charge'),
  ),
  sc(
    'eu 3: French seller, services to a German business',
    euS('FR', rVat('FR')),
    biz('DE', DE_N, true),
    services(),
    'FR-S20',
    pack('FR-AE', 'reverse_charge'),
  ),
  sc(
    'eu 3: services to an Irish business',
    euS('SE', rVat('SE')),
    biz('IE', IE_N, true),
    services(),
    'SE-S25',
    pack('SE-AE', 'reverse_charge'),
  ),

  // Rule 4: a consumer in another member state.
  sc(
    'eu 4: oss, goods to a French consumer, standard class',
    euS('SE', rOss('SE')),
    cons('FR'),
    goods(),
    'SE-S25',
    pack('FR-S20', 'oss'),
  ),
  sc(
    'eu 4: oss, an electronically supplied service to a French consumer',
    euS('SE', rOss('SE')),
    cons('FR'),
    services(TX_ESS),
    'SE-S25',
    pack('FR-S20', 'oss'),
  ),
  sc(
    'eu 4: oss, reduced class to a German consumer',
    euS('SE', rOss('SE')),
    cons('DE'),
    goods(),
    'SE-S12',
    pack('DE-S7', 'oss'),
  ),
  sc(
    'eu 4: oss, reduced2 class to a Greek consumer',
    euS('SE', rOss('SE')),
    cons('GR'),
    goods(),
    'SE-S6',
    pack('GR-S6', 'oss'),
  ),
  sc(
    'eu 4: oss next to a vat and a us_sales_tax registration',
    euS('SE', rVat('SE'), rOss('SE'), rUs('CA')),
    cons('DE'),
    services(TX_ESS),
    'SE-S25',
    pack('DE-S19', 'oss'),
  ),
  sc(
    'eu 4: no oss registration, a German consumer stays domestic',
    euS('SE', rVat('SE')),
    cons('DE'),
    goods(),
    'SE-S25',
    pack('SE-S25', 'domestic'),
  ),
  sc(
    'eu 4: only a us_sales_tax registration, a French consumer stays domestic',
    euS('SE', rUs('CA')),
    cons('FR'),
    services(TX_ESS),
    'SE-S25',
    pack('SE-S25', 'domestic'),
  ),

  // Rule 5: a buyer outside the EU for this line.
  sc(
    'eu 5: Swedish seller, goods to a US consumer',
    euS('SE', rVat('SE')),
    cons('US'),
    goods(),
    'SE-S25',
    pack('SE-G', 'export'),
  ),
  sc(
    'eu 5: goods to a US buyer with a region and a postal code answer as without',
    euS('SE', rVat('SE')),
    cons('US', ['CA', '94105']),
    goods('general_goods'),
    'SE-S25',
    pack('SE-G', 'export'),
  ),
  sc(
    'eu 5: goods to a Norwegian business',
    euS('SE', rVat('SE')),
    biz('NO', NO_N, true),
    goods(),
    'SE-S25',
    pack('SE-G', 'export'),
  ),
  sc(
    'eu 5: German seller, goods to a US business, a us_sales_tax registration held',
    euS('DE', rVat('DE'), rUs('NY')),
    biz('US', US_N, true, ['NY', '10001']),
    goods(),
    'DE-S19',
    pack('DE-G', 'export'),
  ),
  sc(
    'eu 5: services to a US business are outside scope',
    euS('SE', rVat('SE')),
    biz('US', US_N, true),
    services(),
    'SE-S25',
    pack('SE-O', 'outside_scope'),
  ),
  sc(
    'eu 5: services to a US business, the check answer is not consulted',
    euS('SE', rVat('SE')),
    biz('US', US_N, null, ['CA', '94105']),
    services(TX_ESS),
    'SE-S25',
    pack('SE-O', 'outside_scope'),
  ),
  sc(
    'eu 5: German seller, services to a Norwegian business',
    euS('DE', rVat('DE')),
    biz('NO', NO_N, true),
    services(),
    'DE-S19',
    pack('DE-O', 'outside_scope'),
  ),
  sc(
    'eu 5: French seller, services to a US business holding a us_sales_tax registration',
    euS('FR', rVat('FR'), rUs('TX')),
    biz('US', US_N, true),
    services(),
    'FR-S20',
    pack('FR-O', 'outside_scope'),
  ),
  sc(
    'eu 5: services to a Northern Ireland business follow UK rules',
    euS('SE', rVat('SE')),
    biz('XI', XI_N, true),
    services(),
    'SE-S25',
    pack('SE-O', 'outside_scope'),
  ),
  sc(
    'eu 5: services to a US consumer stay domestic',
    euS('SE', rVat('SE')),
    cons('US'),
    services(),
    'SE-S25',
    pack('SE-S25', 'domestic'),
  ),
  sc(
    'eu 5: an electronic service to a US consumer with a region and a postal code stays domestic',
    euS('SE', rOss('SE')),
    cons('US', ['CA', '94105']),
    services(TX_ESS),
    'SE-S25',
    pack('SE-S25', 'domestic'),
  ),

  // Issues.
  sc(
    'eu issue: AE to a German consumer needs a VAT number',
    euS('SE', rVat('SE')),
    cons('DE'),
    services(),
    'SE-AE',
    fail('buyer_vat_required'),
  ),
  sc(
    'eu issue: goods to a German business with an unchecked number',
    euS('SE', rVat('SE')),
    biz('DE', DE_N, null),
    goods(),
    'SE-S25',
    fail('vat_number_unchecked'),
  ),
  sc(
    "eu issue: a number of the seller's own state is no intra-EU supply",
    euS('SE', rVat('SE')),
    biz('DE', SE_N, true),
    goods(),
    'SE-S25',
    fail('vat_number_invalid'),
  ),
  sc(
    'eu issue: services to a German business whose number VIES refused',
    euS('SE', rVat('SE')),
    biz('DE', DE_N, false),
    services(),
    'SE-S25',
    fail('vat_number_invalid'),
  ),
  sc(
    'eu issue: oss, no codes at all for Austria',
    euS('SE', rOss('SE')),
    cons('AT'),
    goods(),
    'SE-S25',
    fail('no_code_for_country'),
  ),
  sc(
    'eu issue: oss, Poland lacks the reduced class',
    euS('SE', rOss('SE')),
    cons('PL'),
    services(TX_ESS),
    'SE-S12',
    fail('no_code_for_country'),
  ),
  sc(
    'eu issue: Finnish seller has no K code',
    euS('FI', rVat('FI')),
    biz('DE', DE_N, true),
    goods(),
    'FI-S25_5',
    fail('no_code_for_category'),
    'K',
  ),
  sc(
    'eu issue: Irish seller has no G code',
    euS('IE', rVat('IE')),
    cons('US'),
    goods(),
    'IE-S23',
    fail('no_code_for_category'),
    'G',
  ),
  sc(
    'eu issue: Irish seller has no AE code',
    euS('IE', rVat('IE')),
    biz('DE', DE_N, true),
    services(),
    'IE-S23',
    fail('no_code_for_category'),
    'AE',
  ),
  sc(
    'eu issue: Finnish seller has no O code',
    euS('FI', rVat('FI')),
    biz('US', US_N, true),
    services(),
    'FI-S25_5',
    fail('no_code_for_category'),
    'O',
  ),

  // ---------- T15JS03: us_sales_tax, the provider (us_destination) ----------
  sc(
    'us provider: registered state, goods with a class and a postal code',
    US_CA_OR(),
    usBuyer('CA', '94105'),
    flagged('goods', GEN_GOODS, true),
    'US-US_ST',
    provider('CA', '94105', GEN_GOODS),
  ),
  sc(
    'us provider: the second registered state, services',
    US_CA_OR(),
    usBuyer('OR', '97201'),
    flagged('services', GEN_SERVICES, true),
    'US-US_ST',
    provider('OR', '97201', GEN_SERVICES),
  ),
  sc(
    'us provider: a null postal code and a null tax class go on as they are',
    US_CA_OR(),
    usBuyer('CA'),
    flagged('services', null, true),
    'US-US_ST',
    provider('CA', null, null),
  ),
  sc(
    'us provider: the chosen code US_EX is not consulted',
    US_CA_OR(),
    usBuyer('CA', '94105'),
    flagged('goods', GEN_GOODS, true),
    'US-US_EX',
    provider('CA', '94105', GEN_GOODS),
  ),
  sc(
    'us provider: a buyer country null counts as the US',
    US_CA_OR(),
    { ...usBuyer('CA', '94105'), country: null },
    flagged('goods', GEN_GOODS, true),
    'US-US_ST',
    provider('CA', '94105', GEN_GOODS),
  ),
  sc(
    'us provider: several registrations, the buyer state is the last',
    usS('US', rUs('NY'), rUs('TX'), rUs('WA'), rUs('CA')),
    usBuyer('CA', '94105-1234'),
    flagged('goods', GEN_GOODS, true),
    'US-US_ST',
    provider('CA', '94105-1234', GEN_GOODS),
  ),
  sc(
    'us provider: a vat registration next to the state registration changes nothing',
    usS('US', rVat('SE'), rUs('TX')),
    usBuyer('TX', '73301'),
    flagged('goods', SAAS, true),
    'US-US_ST',
    provider('TX', '73301', SAAS),
  ),
  sc(
    'us provider: a digital class to a US buyer is a provider line',
    US_CA_OR(),
    usBuyer('CA', '94105'),
    flagged('goods', DIGITAL_GOODS, true),
    'US-US_ST',
    provider('CA', '94105', DIGITAL_GOODS),
  ),
  // ---------- us_export ----------
  sc(
    'us export: goods to a Swedish consumer',
    US_CA_OR(),
    abroad('SE'),
    flagged('goods', GEN_GOODS),
    'US-US_ST',
    noTax('us_export'),
  ),
  sc(
    'us export: goods to a Swedish consumer, US facts ignored',
    US_CA_OR(),
    abroad('SE', null, ['CA', '94105']),
    flagged('goods', GEN_GOODS, true),
    'US-US_ST',
    noTax('us_export'),
  ),
  sc(
    'us export: services to a German business with a valid number',
    US_CA_OR(),
    abroad('DE', [DE_N, true]),
    flagged('services', GEN_SERVICES),
    'US-US_ST',
    noTax('us_export'),
  ),
  sc(
    'us export: a digital service to a business whose number is unchecked',
    US_CA_OR(),
    abroad('DE', [DE_N, null]),
    flagged('services', SAAS),
    'US-US_ST',
    noTax('us_export'),
  ),
  sc(
    'us export: digital goods to a French business with a valid number',
    US_CA_OR(),
    abroad('FR', [FR_N, true]),
    flagged('goods', DIGITAL_GOODS),
    'US-US_ST',
    noTax('us_export'),
  ),
  sc(
    'us export: general services to a French consumer',
    US_CA_OR(),
    abroad('FR'),
    flagged('services', GEN_SERVICES),
    'US-US_ST',
    noTax('us_export'),
  ),
  sc(
    'us export: services without a class to a French consumer',
    US_CA_OR(),
    abroad('FR'),
    flagged('services', null),
    'US-US_ST',
    noTax('us_export'),
  ),
  sc(
    'us export: goods to Canada',
    US_CA_OR(),
    abroad('CA'),
    flagged('goods', GEN_GOODS),
    'US-US_ST',
    noTax('us_export'),
  ),
  sc(
    'us export: services to Canada, region ON and a Canadian postcode ignored',
    US_CA_OR(),
    abroad('CA', null, ['ON', 'M5V 2T6']),
    flagged('services', GEN_SERVICES),
    'US-US_ST',
    noTax('us_export'),
  ),
  sc(
    'us export: a digital service to a consumer in the United Kingdom',
    US_CA_OR(),
    abroad('GB'),
    flagged('services', TX_ESS),
    'US-US_ST',
    noTax('us_export'),
  ),
  sc(
    'us export: a digital service to a consumer in Northern Ireland (XI is not a member state)',
    US_CA_OR(),
    abroad('XI'),
    flagged('services', TX_ESS),
    'US-US_ST',
    noTax('us_export'),
  ),
  sc(
    'us export: goods to Australia, region NSW ignored, no state flag',
    US_CA_OR(),
    abroad('AU', null, ['NSW', '2000']),
    flagged('goods', GEN_GOODS),
    'US-US_ST',
    noTax('us_export'),
  ),
  {
    ...sc(
      'us export: the pack has no US code, so the code is null',
      US_CA_OR(),
      abroad('CA'),
      flagged('goods', GEN_GOODS),
      'US-US_ST',
      noTax('us_export', null),
    ),
    catalog: 'eu_only',
  },
  // ---------- us_no_sales_tax ----------
  sc(
    'us no sales tax: Oregon, registered, goods',
    US_CA_OR(),
    usBuyer('OR', '97201'),
    flagged('goods', GEN_GOODS, false),
    'US-US_ST',
    noTax('us_no_sales_tax'),
  ),
  sc(
    'us no sales tax: Montana, not registered, the flag comes first',
    US_CA_OR(),
    usBuyer('MT', '59601'),
    flagged('goods', GEN_GOODS, false),
    'US-US_ST',
    noTax('us_no_sales_tax'),
  ),
  sc(
    'us no sales tax: Delaware, services with no class and no postal code',
    US_CA_OR(),
    usBuyer('DE'),
    flagged('services', null, false),
    'US-US_ST',
    noTax('us_no_sales_tax'),
  ),
  sc(
    'us no sales tax: no registration at all',
    usS('US'),
    usBuyer('NH', '03101'),
    flagged('goods', GEN_GOODS, false),
    'US-US_ST',
    noTax('us_no_sales_tax'),
  ),
  // ---------- us_not_registered ----------
  sc(
    'us not registered: a registration in another state does not count',
    US_CA_OR(),
    usBuyer('NY', '10001'),
    flagged('goods', GEN_GOODS, true),
    'US-US_ST',
    noTax('us_not_registered'),
  ),
  sc(
    'us not registered: a registration of another country does not count',
    usS('US', { country: 'PR', region: 'CA', scheme: 'us_sales_tax' }),
    usBuyer('CA', '94105'),
    flagged('goods', GEN_GOODS, true),
    'US-US_ST',
    noTax('us_not_registered'),
  ),
  sc(
    'us not registered: vat and oss registrations do not count',
    usS('US', { country: 'US', scheme: 'vat' }, { country: 'SE', scheme: 'oss' }),
    usBuyer('CA', '94105'),
    flagged('goods', GEN_GOODS, true),
    'US-US_ST',
    noTax('us_not_registered'),
  ),
  sc(
    'us not registered: no registration at all',
    usS('US'),
    usBuyer('CA', '94105'),
    flagged('services', GEN_SERVICES, true),
    'US-US_ST',
    noTax('us_not_registered'),
  ),
  {
    ...sc(
      'us not registered: the pack has no US code, so the code is null',
      US_CA_OR(),
      usBuyer('NY'),
      flagged('goods', GEN_GOODS, true),
      'US-US_ST',
      noTax('us_not_registered', null),
    ),
    catalog: 'eu_only',
  },
  // ---------- buyer_region_required ----------
  sc(
    'us region required: a US buyer without a state',
    US_CA_OR(),
    usBuyer(null, '94105'),
    flagged('goods', GEN_GOODS),
    'US-US_ST',
    fail('buyer_region_required'),
  ),
  sc(
    'us region required: no country and no state',
    US_CA_OR(),
    { ...usBuyer(null), country: null },
    flagged('services', null),
    'US-US_ST',
    fail('buyer_region_required'),
  ),
  sc(
    'us region required: no state beats regionHasSalesTax false',
    US_CA_OR(),
    usBuyer(null),
    flagged('goods', GEN_GOODS, false),
    'US-US_ST',
    fail('buyer_region_required'),
  ),
  sc(
    'us region required: no state beats regionHasSalesTax true and no registration',
    usS('US'),
    usBuyer(null, '10001'),
    flagged('goods', GEN_GOODS, true),
    'US-US_ST',
    fail('buyer_region_required'),
  ),
  // ---------- regime_not_supported ----------
  sc(
    'us unsupported: a seller outside the US',
    usS('CA', rUs('CA')),
    usBuyer('CA', '94105'),
    flagged('goods', GEN_GOODS, true),
    'US-US_ST',
    fail('regime_not_supported'),
  ),
  sc(
    'us unsupported: a seller outside the US to a buyer abroad',
    usS('GB'),
    abroad('SE'),
    flagged('goods', GEN_GOODS),
    'US-US_ST',
    fail('regime_not_supported'),
  ),
  sc(
    'us unsupported: a digital service to a Swedish consumer',
    US_CA_OR(),
    abroad('SE'),
    flagged('services', TX_ESS),
    'US-US_ST',
    fail('regime_not_supported'),
  ),
  sc(
    'us unsupported: SaaS to a French consumer with a blank VAT number',
    US_CA_OR(),
    biz('FR', '  ', null),
    flagged('services', SAAS),
    'US-US_ST',
    fail('regime_not_supported'),
  ),
  sc(
    'us unsupported: digital goods (supply goods) to a German consumer',
    US_CA_OR(),
    abroad('DE'),
    flagged('goods', DIGITAL_GOODS),
    'US-US_ST',
    fail('regime_not_supported'),
  ),
  sc(
    'us unsupported: SaaS to a German buyer whose number was found invalid',
    US_CA_OR(),
    abroad('DE', [DE_N, false]),
    flagged('services', SAAS),
    'US-US_ST',
    fail('regime_not_supported'),
  ),
  sc(
    'us unsupported: a digital service to an Irish consumer, with US facts present',
    US_CA_OR(),
    abroad('IE', null, ['CA', '94105']),
    flagged('services', TX_ESS, true),
    'US-US_ST',
    fail('regime_not_supported'),
  ),
];
