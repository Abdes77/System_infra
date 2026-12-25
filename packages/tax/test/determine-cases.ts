// The fixed cases for `determineTax` (design part 15, D11 and section 4.1). Every expected answer
// is derived by hand from the rules below; T15TS07 implements exactly these rules and may not
// edit this file. Plain `node` loads it: erasable TypeScript only, no import at all.
//
// The rules, for one invoice line. Country codes are upper-case two-letter codes. "Has a VAT
// number" means `buyer.vatNumber` is a string not empty after trimming; its *prefix* is its
// first two letters after removing white space, `.` and `-` and upper-casing. A buyer is *EU
// for this line* when `isEuCountry(buyer.country)`, or, for goods only, when `buyer.country` is
// `XI` or the VAT prefix is `XI` (Northern Ireland follows EU rules for goods, UK rules for
// services). The seller's own VAT prefix is `vatPrefixOf(seller.country)` (`EL` for `GR`).
//
// 0. `seller.country`, or a non-null `buyer.country`, not matching `^[A-Z]{2}$` → throw
//    `RangeError`.
// 1. `chosen.category !== 'S'`: keep `chosen`, reason `chosen`. For `AE` and `K` first: no VAT
//    number → `buyer_vat_required`; a buyer in another country who is not EU for this line →
//    `vat_number_invalid` (VIES can never confirm the number); `vatValid === null` →
//    `vat_number_unchecked`; `false` → `vat_number_invalid`. Other categories need nothing.
// 2. `buyer.country === null` or equal to `seller.country`: `chosen`, reason `domestic`.
// 3. Seller EU, buyer EU for this line, buyer has a VAT number: a prefix equal to the seller's
//    own VAT prefix → `vat_number_invalid` (no intra-EU supply with a number of the seller's
//    state); any other prefix is accepted (a buyer may use a number of another member state;
//    `buyer.country` decides the rule); `vatValid === null` → `vat_number_unchecked`; `false` →
//    `vat_number_invalid`; then `find(seller.country, { category: 'K' })` for goods (reason
//    `intra_eu_goods`) or `{ category: 'AE' }` for services (reason `reverse_charge`).
// 4. Seller EU, buyer EU for this line, no VAT number (a consumer): goods, and a service with
//    `servicePlace: 'customer'`, with an entry `scheme: 'oss'` in `seller.registrations` (any
//    country): `find(buyer.country, { rateClass: chosen.rateClass })`, reason `oss`, `null` →
//    `no_code_for_country`. Without that entry, and for any other service (the default,
//    `'supplier'`): `chosen`, reason `domestic`. An answer of reason `oss` carries the warning
//    `rate_class_from_other_country`; every answer of this rule where the seller has a
//    `scheme: 'vat'` entry in the buyer's country carries `local_registration_not_used`, which
//    changes nothing else (`warningsOf` below); a service with `servicePlace: 'customer'` and no
//    `oss` entry carries `no_oss_registration`. A `domestic` answer carries neither when the
//    chosen code is one of the buyer's country and the seller has a `vat` entry there.
// 5. Buyer not EU for this line: goods → `find(seller.country, { category: 'G' })`, reason
//    `export`; services with a VAT number (a business; `vatValid` is not consulted) →
//    `find(seller.country, { category: 'O' })`, reason `outside_scope`; services without →
//    `chosen`, reason `domestic`.
// 6. Nothing matched (a seller outside the EU selling to an EU buyer): `chosen`, reason
//    `domestic`.
// - A `find` of rules 3 and 5 that answers `null` → `no_code_for_category`. `find` is called
//   only where a rule names it, and its answer is returned as is. Results are
//   `{ ok: true, code, reason }` or `{ ok: false, issue }`; the input is never changed.
//
// In a case, `chosen` and `expected.code` are ids of `TAX_CODES`; the test passes the catalog
// row itself as `chosen` and builds `find` with `findIn(TAX_CODES)`. A `no_code_for_category`
// case names in `expected.lookup` the category of its one `find` call on the seller's country.

export type CaseCategory = 'S' | 'Z' | 'E' | 'AE' | 'K' | 'G' | 'O' | 'L' | 'M';
export type CaseRateClass =
  | 'standard'
  | 'reduced'
  | 'reduced2'
  | 'super_reduced'
  | 'parking'
  | 'zero'
  | 'none';

/** The shape of `TaxCodeInfo` (design 4.1) without the optional exemption fields. */
export type CaseCode = {
  id: string;
  code: string;
  category: CaseCategory;
  rateClass: CaseRateClass;
  country: string;
  rate: string;
};

export type CaseSeller = {
  country: string;
  registrations: { country: string; scheme: 'vat' | 'oss' }[];
};
export type CaseBuyer = {
  country: string | null;
  vatNumber: string | null;
  vatValid: boolean | null;
};
export type CaseReason =
  | 'chosen'
  | 'domestic'
  | 'intra_eu_goods'
  | 'reverse_charge'
  | 'oss'
  | 'export'
  | 'outside_scope';
export type CaseIssue =
  | 'buyer_vat_required'
  | 'vat_number_unchecked'
  | 'vat_number_invalid'
  | 'no_code_for_country'
  | 'no_code_for_category';
export type CaseExpected =
  | { ok: true; code: string; reason: CaseReason }
  | { ok: false; issue: Exclude<CaseIssue, 'no_code_for_category'> }
  | { ok: false; issue: 'no_code_for_category'; lookup: 'K' | 'AE' | 'G' | 'O' }
  | { error: 'RangeError' };
export type CaseFindBy = { category: CaseCategory } | { rateClass: CaseRateClass };

export type DetermineCase = {
  why: string;
  seller: CaseSeller;
  buyer: CaseBuyer;
  supply: 'goods' | 'services';
  servicePlace?: 'supplier' | 'customer';
  chosen: string;
  expected: CaseExpected;
};

function row(
  country: string,
  code: string,
  category: CaseCategory,
  rateClass: CaseRateClass,
  rate: string,
): CaseCode {
  return { id: `${country}-${code}`, code, category, rateClass, country, rate };
}

/** A tenant's codes. PL has only its standard code (a country with gaps); NO is outside the EU. */
export const TAX_CODES: readonly CaseCode[] = [
  row('SE', 'S25', 'S', 'standard', '25'),
  row('SE', 'S12', 'S', 'reduced', '12'),
  row('SE', 'S6', 'S', 'reduced2', '6'),
  row('SE', 'Z', 'Z', 'zero', '0'),
  row('SE', 'E', 'E', 'none', '0'),
  row('SE', 'AE', 'AE', 'none', '0'),
  row('SE', 'K', 'K', 'none', '0'),
  row('SE', 'G', 'G', 'none', '0'),
  row('SE', 'O', 'O', 'none', '0'),
  row('DE', 'S19', 'S', 'standard', '19'),
  row('DE', 'S7', 'S', 'reduced', '7'),
  row('DE', 'AE', 'AE', 'none', '0'),
  row('DE', 'K', 'K', 'none', '0'),
  row('DE', 'G', 'G', 'none', '0'),
  row('DE', 'O', 'O', 'none', '0'),
  row('FI', 'S25_5', 'S', 'standard', '25.5'),
  row('FI', 'S14', 'S', 'reduced', '14'),
  row('FI', 'S10', 'S', 'reduced2', '10'),
  row('FR', 'S20', 'S', 'standard', '20'),
  row('FR', 'S10', 'S', 'reduced', '10'),
  row('FR', 'S5_5', 'S', 'reduced2', '5.5'),
  row('FR', 'S2_1', 'S', 'super_reduced', '2.1'),
  row('FR', 'AE', 'AE', 'none', '0'),
  row('FR', 'K', 'K', 'none', '0'),
  row('FR', 'G', 'G', 'none', '0'),
  row('FR', 'O', 'O', 'none', '0'),
  row('IE', 'S23', 'S', 'standard', '23'),
  row('IE', 'S13_5', 'S', 'reduced', '13.5'),
  row('IE', 'S9', 'S', 'reduced2', '9'),
  row('IE', 'Z', 'Z', 'zero', '0'),
  row('GR', 'S24', 'S', 'standard', '24'),
  row('GR', 'S13', 'S', 'reduced', '13'),
  row('GR', 'S6', 'S', 'reduced2', '6'),
  row('GR', 'AE', 'AE', 'none', '0'),
  row('GR', 'K', 'K', 'none', '0'),
  row('GR', 'G', 'G', 'none', '0'),
  row('GR', 'O', 'O', 'none', '0'),
  row('PL', 'S23', 'S', 'standard', '23'),
  row('NO', 'S25', 'S', 'standard', '25'),
  row('NO', 'G', 'G', 'none', '0'),
];

/** The catalog row with this id; throws for an unknown id (a mistake in the table). */
export function codeById(catalog: readonly CaseCode[], id: string): CaseCode {
  const found = catalog.find((c) => c.id === id);
  if (!found) throw new Error(`no tax code ${id} in the catalog`);
  return found;
}

/** A `find` over `catalog`: the first row of `country` with that category or rate class. */
export function findIn(
  catalog: readonly CaseCode[],
): (country: string, by: CaseFindBy) => CaseCode | null {
  return (country, by) =>
    catalog.find(
      (c) =>
        c.country === country &&
        ('category' in by ? c.category === by.category : c.rateClass === by.rateClass),
    ) ?? null;
}

/**
 * The warnings an answer must carry, from the facts of its sale and its reason; `{}` for none, so
 * that spreading it into the expected answer also pins that the member is absent. It reads a
 * `domestic` answer to a buyer abroad as one of rule 4: no row has a `vat` entry in a buyer's
 * country outside the EU, none is a service taxed at the customer without `oss`, and none has a
 * chosen code of the buyer's country (`service-place.test.ts` has rows for all three).
 */
export function warningsOf(
  sale: {
    seller: { country: string; registrations: readonly { country: string; scheme: string }[] };
    buyer: { country: string | null };
  },
  reason: string,
): { warnings?: string[] } {
  const warnings: string[] = [];
  if (reason === 'oss') warnings.push('rate_class_from_other_country');
  const { seller, buyer } = sale;
  const local = seller.registrations.some(
    (r) => r.scheme === 'vat' && r.country === buyer.country && r.country !== seller.country,
  );
  if (local && (reason === 'oss' || reason === 'domestic')) {
    warnings.push('local_registration_not_used');
  }
  return warnings.length > 0 ? { warnings } : {};
}

type Reg = { country: string; scheme: 'vat' | 'oss' };

function seller(country: string, ...registrations: Reg[]): CaseSeller {
  return { country, registrations };
}
const oss = (country: string): Reg => ({ country, scheme: 'oss' });
const vat = (country: string): Reg => ({ country, scheme: 'vat' });

/** A consumer: no VAT number, nothing checked. */
function consumer(country: string | null): CaseBuyer {
  return { country, vatNumber: null, vatValid: null };
}
/** A buyer with a VAT number as typed and the answer of the VIES check (`null`: none yet). */
function business(country: string | null, vatNumber: string, vatValid: boolean | null): CaseBuyer {
  return { country, vatNumber, vatValid };
}

const ok = (code: string, reason: CaseReason): CaseExpected => ({ ok: true, code, reason });
const no = (issue: Exclude<CaseIssue, 'no_code_for_category'>): CaseExpected => ({
  ok: false,
  issue,
});
/** `no_code_for_category` after the one lookup of `category` on the seller's country. */
const noCode = (lookup: 'K' | 'AE' | 'G' | 'O'): CaseExpected => ({
  ok: false,
  issue: 'no_code_for_category',
  lookup,
});
const RANGE: CaseExpected = { error: 'RangeError' };

function c(
  why: string,
  s: CaseSeller,
  buyer: CaseBuyer,
  supply: 'goods' | 'services',
  chosen: string,
  expected: CaseExpected,
  servicePlace?: 'supplier' | 'customer',
): DetermineCase {
  const place = servicePlace === undefined ? {} : { servicePlace };
  return { why, seller: s, buyer, supply, ...place, chosen, expected };
}

const SE_NO = 'SE556677889901';
const DE_NO = 'DE123456789';
const FR_NO = 'FR12345678901';
const XI_NO = 'XI123456789';
const US_NO = 'US12-3456789';

export const DETERMINE_CASES: readonly DetermineCase[] = [
  // Rule 0: country codes.
  c('0: lower-case seller country', seller('se'), consumer('SE'), 'goods', 'SE-S25', RANGE),
  c('0: three-letter seller country', seller('SWE'), consumer('DE'), 'services', 'SE-S25', RANGE),
  c('0: lower-case buyer country', seller('SE'), consumer('de'), 'goods', 'SE-S25', RANGE),
  c('0: empty buyer country (not null)', seller('SE'), consumer(''), 'services', 'SE-S25', RANGE),
  c('0: comes before rule 1 (an E line)', seller('SE'), consumer('D1'), 'goods', 'SE-E', RANGE),

  // Rule 1: a chosen code other than S.
  c(
    '1: an E line abroad stays E',
    seller('SE'),
    consumer('US'),
    'goods',
    'SE-E',
    ok('SE-E', 'chosen'),
  ),
  c(
    '1: an E service to an EU consumer stays E',
    seller('SE'),
    consumer('DE'),
    'services',
    'SE-E',
    ok('SE-E', 'chosen'),
  ),
  c(
    '1: a Z line at home stays Z',
    seller('SE'),
    consumer('SE'),
    'goods',
    'SE-Z',
    ok('SE-Z', 'chosen'),
  ),
  c(
    '1: a G line to an EU buyer needs nothing',
    seller('SE'),
    consumer('DE'),
    'goods',
    'SE-G',
    ok('SE-G', 'chosen'),
  ),
  c(
    '1: an O line ignores an invalid number',
    seller('SE'),
    business('US', US_NO, false),
    'services',
    'SE-O',
    ok('SE-O', 'chosen'),
  ),
  c(
    '1: a Z line abroad ignores an oss registration',
    seller('SE', oss('SE')),
    consumer('US'),
    'goods',
    'SE-Z',
    ok('SE-Z', 'chosen'),
  ),
  c(
    '1: AE with a valid DE number',
    seller('SE'),
    business('DE', DE_NO, true),
    'services',
    'SE-AE',
    ok('SE-AE', 'chosen'),
  ),
  c(
    '1: K with a valid DE number',
    seller('SE'),
    business('DE', DE_NO, true),
    'goods',
    'SE-K',
    ok('SE-K', 'chosen'),
  ),
  c(
    '1: K to a Northern Ireland business for goods',
    seller('SE'),
    business('XI', XI_NO, true),
    'goods',
    'SE-K',
    ok('SE-K', 'chosen'),
  ),
  c(
    '1: AE at home (domestic reverse charge) with a valid number',
    seller('SE'),
    business('SE', SE_NO, true),
    'services',
    'SE-AE',
    ok('SE-AE', 'chosen'),
  ),
  c(
    '1: AE with no buyer country and a valid number',
    seller('SE'),
    business(null, DE_NO, true),
    'services',
    'SE-AE',
    ok('SE-AE', 'chosen'),
  ),
  c(
    '1: AE to a foreign consumer',
    seller('SE'),
    consumer('DE'),
    'services',
    'SE-AE',
    no('buyer_vat_required'),
  ),
  c(
    '1: AE to a non-EU consumer: the number is asked first',
    seller('SE'),
    consumer('US'),
    'services',
    'SE-AE',
    no('buyer_vat_required'),
  ),
  c(
    '1: K with a whitespace-only number',
    seller('SE'),
    business('DE', '   ', true),
    'goods',
    'SE-K',
    no('buyer_vat_required'),
  ),
  c(
    '1: AE to a non-EU business',
    seller('SE'),
    business('US', US_NO, true),
    'services',
    'SE-AE',
    no('vat_number_invalid'),
  ),
  c(
    '1: K to a Swiss business, before the unchecked test',
    seller('SE'),
    business('CH', 'CHE-123.456.789', null),
    'goods',
    'SE-K',
    no('vat_number_invalid'),
  ),
  c(
    '1: AE to Northern Ireland for services (UK rules)',
    seller('SE'),
    business('XI', XI_NO, true),
    'services',
    'SE-AE',
    no('vat_number_invalid'),
  ),
  c(
    '1: AE with an unchecked number',
    seller('SE'),
    business('DE', DE_NO, null),
    'services',
    'SE-AE',
    no('vat_number_unchecked'),
  ),
  c(
    '1: K with an unchecked number',
    seller('SE'),
    business('FR', FR_NO, null),
    'goods',
    'SE-K',
    no('vat_number_unchecked'),
  ),
  c(
    '1: AE with no buyer country and an unchecked number',
    seller('SE'),
    business(null, DE_NO, null),
    'services',
    'SE-AE',
    no('vat_number_unchecked'),
  ),
  c(
    '1: AE with a number VIES refused',
    seller('SE'),
    business('DE', DE_NO, false),
    'services',
    'SE-AE',
    no('vat_number_invalid'),
  ),

  // Rule 2: domestic.
  c(
    '2: goods at home to a consumer',
    seller('SE'),
    consumer('SE'),
    'goods',
    'SE-S25',
    ok('SE-S25', 'domestic'),
  ),
  c(
    '2: services at home ignore an invalid number',
    seller('SE'),
    business('SE', SE_NO, false),
    'services',
    'SE-S12',
    ok('SE-S12', 'domestic'),
  ),
  c(
    '2: no buyer country, goods',
    seller('SE'),
    consumer(null),
    'goods',
    'SE-S6',
    ok('SE-S6', 'domestic'),
  ),
  c(
    '2: no buyer country with a valid number and oss',
    seller('SE', oss('SE')),
    business(null, DE_NO, true),
    'services',
    'SE-S25',
    ok('SE-S25', 'domestic'),
  ),
  c(
    '2: a German seller at home, reduced',
    seller('DE'),
    consumer('DE'),
    'goods',
    'DE-S7',
    ok('DE-S7', 'domestic'),
  ),
  c(
    '2: a Greek seller at home with an EL number',
    seller('GR'),
    business('GR', 'EL094014201', true),
    'services',
    'GR-S24',
    ok('GR-S24', 'domestic'),
  ),
  c(
    '2: a non-EU seller at home',
    seller('NO'),
    consumer('NO'),
    'goods',
    'NO-S25',
    ok('NO-S25', 'domestic'),
  ),

  // Rule 3: an EU business in another member state.
  c(
    '3: goods to a DE business',
    seller('SE'),
    business('DE', DE_NO, true),
    'goods',
    'SE-S25',
    ok('SE-K', 'intra_eu_goods'),
  ),
  c(
    '3: services to a DE business',
    seller('SE'),
    business('DE', DE_NO, true),
    'services',
    'SE-S25',
    ok('SE-AE', 'reverse_charge'),
  ),
  c(
    '3: goods, a number of a third member state is accepted',
    seller('SE'),
    business('DE', FR_NO, true),
    'goods',
    'SE-S25',
    ok('SE-K', 'intra_eu_goods'),
  ),
  c(
    '3: services, a number of a third member state is accepted',
    seller('SE'),
    business('DE', 'NL123456789B01', true),
    'services',
    'SE-S12',
    ok('SE-AE', 'reverse_charge'),
  ),
  c(
    '3: goods to a Greek business (EL number)',
    seller('SE'),
    business('GR', 'EL094014201', true),
    'goods',
    'SE-S25',
    ok('SE-K', 'intra_eu_goods'),
  ),
  c(
    '3: a Greek seller, lower-case spaced DE number',
    seller('GR'),
    business('DE', 'de 123 456 789', true),
    'services',
    'GR-S24',
    ok('GR-AE', 'reverse_charge'),
  ),
  c(
    '3: a French seller, goods to an Irish business',
    seller('FR'),
    business('IE', 'IE6388047V', true),
    'goods',
    'FR-S20',
    ok('FR-K', 'intra_eu_goods'),
  ),
  c(
    '3: goods to a Northern Ireland business',
    seller('SE'),
    business('XI', XI_NO, true),
    'goods',
    'SE-S25',
    ok('SE-K', 'intra_eu_goods'),
  ),
  c(
    '3: goods to a GB buyer with an XI number',
    seller('SE'),
    business('GB', 'XI 123 4567 89', true),
    'goods',
    'SE-S25',
    ok('SE-K', 'intra_eu_goods'),
  ),
  c(
    '3: goods to a GB buyer with a lower-case spaced xi number',
    seller('SE'),
    business('GB', ' xi 123 4567 89', true),
    'goods',
    'SE-S25',
    ok('SE-K', 'intra_eu_goods'),
  ),
  c(
    '3: an oss registration does not matter for a business',
    seller('SE', oss('SE')),
    business('DE', DE_NO, true),
    'goods',
    'SE-S6',
    ok('SE-K', 'intra_eu_goods'),
  ),
  c(
    '3: services to a French business',
    seller('SE'),
    business('FR', FR_NO, true),
    'services',
    'SE-S6',
    ok('SE-AE', 'reverse_charge'),
  ),
  c(
    "3: goods, the seller's own prefix is refused",
    seller('SE'),
    business('DE', SE_NO, true),
    'goods',
    'SE-S25',
    no('vat_number_invalid'),
  ),
  c(
    "3: services, the seller's own prefix after cleaning",
    seller('SE'),
    business('DE', 'se-556.677.889901', true),
    'services',
    'SE-S25',
    no('vat_number_invalid'),
  ),
  c(
    "3: the seller's own prefix after a leading space",
    seller('SE'),
    business('DE', ' se 556677889901', true),
    'goods',
    'SE-S25',
    no('vat_number_invalid'),
  ),
  c(
    '3: a Greek seller, its own EL prefix is refused',
    seller('GR'),
    business('DE', 'EL094014201', true),
    'goods',
    'GR-S24',
    no('vat_number_invalid'),
  ),
  c(
    '3: the own prefix is refused before the unchecked test',
    seller('SE'),
    business('DE', SE_NO, null),
    'goods',
    'SE-S25',
    no('vat_number_invalid'),
  ),
  c(
    '3: goods with an unchecked number',
    seller('SE'),
    business('DE', DE_NO, null),
    'goods',
    'SE-S25',
    no('vat_number_unchecked'),
  ),
  c(
    '3: services with an unchecked number',
    seller('SE'),
    business('FR', FR_NO, null),
    'services',
    'SE-S25',
    no('vat_number_unchecked'),
  ),
  c(
    '3: Northern Ireland goods with an unchecked number',
    seller('SE'),
    business('XI', XI_NO, null),
    'goods',
    'SE-S25',
    no('vat_number_unchecked'),
  ),
  c(
    '3: goods with a number VIES refused',
    seller('SE'),
    business('DE', DE_NO, false),
    'goods',
    'SE-S25',
    no('vat_number_invalid'),
  ),
  c(
    '3: services with a number VIES refused',
    seller('SE'),
    business('FR', FR_NO, false),
    'services',
    'SE-S25',
    no('vat_number_invalid'),
  ),
  c(
    '3: goods, the seller has no K code',
    seller('PL'),
    business('DE', DE_NO, true),
    'goods',
    'PL-S23',
    noCode('K'),
  ),
  c(
    '3: services, the seller has no AE code',
    seller('PL'),
    business('DE', DE_NO, true),
    'services',
    'PL-S23',
    noCode('AE'),
  ),

  // Rule 4: an EU consumer in another member state.
  c(
    '4: oss, standard class in France',
    seller('SE', oss('SE')),
    consumer('FR'),
    'goods',
    'SE-S25',
    ok('FR-S20', 'oss'),
  ),
  c(
    '4: oss, reduced class in France',
    seller('SE', oss('SE')),
    consumer('FR'),
    'goods',
    'SE-S12',
    ok('FR-S10', 'oss'),
  ),
  c(
    '4: oss, reduced2 class in France',
    seller('SE', oss('SE')),
    consumer('FR'),
    'services',
    'SE-S6',
    ok('SE-S6', 'domestic'),
  ),
  c(
    '4: oss, services to a German consumer',
    seller('SE', oss('SE')),
    consumer('DE'),
    'services',
    'SE-S25',
    ok('SE-S25', 'domestic'),
  ),
  c(
    '4: oss registered in another country still counts',
    seller('SE', oss('DE')),
    consumer('FI'),
    'goods',
    'SE-S25',
    ok('FI-S25_5', 'oss'),
  ),
  c(
    '4: oss, a Greek consumer',
    seller('SE', oss('SE')),
    consumer('GR'),
    'services',
    'SE-S12',
    ok('SE-S12', 'domestic'),
  ),
  c(
    '4: oss with a whitespace-only number is a consumer',
    seller('SE', oss('SE')),
    business('DE', ' \t ', true),
    'goods',
    'SE-S25',
    ok('DE-S19', 'oss'),
  ),
  c(
    '4: oss next to a vat registration',
    seller('SE', vat('DE'), oss('SE')),
    consumer('DE'),
    'goods',
    'SE-S12',
    ok('DE-S7', 'oss'),
  ),
  c(
    '4: oss, the buyer country lacks the super_reduced class',
    seller('FR', oss('FR')),
    consumer('SE'),
    'goods',
    'FR-S2_1',
    no('no_code_for_country'),
  ),
  c(
    '4: oss, a country with gaps lacks the reduced class',
    seller('SE', oss('SE')),
    consumer('PL'),
    'goods',
    'SE-S12',
    no('no_code_for_country'),
  ),
  c(
    '4: oss, no codes at all for Austria',
    seller('SE', oss('SE')),
    consumer('AT'),
    'services',
    'SE-S25',
    ok('SE-S25', 'domestic'),
  ),
  c(
    '4: oss, a Northern Ireland consumer of goods, no XI codes',
    seller('SE', oss('SE')),
    consumer('XI'),
    'goods',
    'SE-S25',
    no('no_code_for_country'),
  ),
  // The same four sales as electronic services, which are taxed at the customer.
  c(
    '4: oss, an electronic service, reduced2 class in France',
    seller('SE', oss('SE')),
    consumer('FR'),
    'services',
    'SE-S6',
    ok('FR-S5_5', 'oss'),
    'customer',
  ),
  c(
    '4: oss, an electronic service to a German consumer',
    seller('SE', oss('SE')),
    consumer('DE'),
    'services',
    'SE-S25',
    ok('DE-S19', 'oss'),
    'customer',
  ),
  c(
    '4: oss, an electronic service to a Greek consumer',
    seller('SE', oss('SE')),
    consumer('GR'),
    'services',
    'SE-S12',
    ok('GR-S13', 'oss'),
    'customer',
  ),
  c(
    '4: oss, an electronic service, no codes at all for Austria',
    seller('SE', oss('SE')),
    consumer('AT'),
    'services',
    'SE-S25',
    no('no_code_for_country'),
    'customer',
  ),
  c(
    '4: oss, goods, no codes at all for Austria',
    seller('SE', oss('SE')),
    consumer('AT'),
    'goods',
    'SE-S25',
    no('no_code_for_country'),
  ),
  c(
    '4: oss, goods, reduced2 class in France',
    seller('SE', oss('SE')),
    consumer('FR'),
    'goods',
    'SE-S6',
    ok('FR-S5_5', 'oss'),
  ),
  c(
    '4: no registration, goods to a German consumer',
    seller('SE'),
    consumer('DE'),
    'goods',
    'SE-S25',
    ok('SE-S25', 'domestic'),
  ),
  c(
    '4: only a vat registration in the buyer country',
    seller('SE', vat('FR')),
    consumer('FR'),
    'goods',
    'SE-S25',
    ok('SE-S25', 'domestic'),
  ),
  c(
    '4: no registration, goods to a Northern Ireland consumer',
    seller('SE'),
    consumer('XI'),
    'goods',
    'SE-S12',
    ok('SE-S12', 'domestic'),
  ),
  c(
    '4: no registration, services to a German consumer',
    seller('SE'),
    consumer('DE'),
    'services',
    'SE-S6',
    ok('SE-S6', 'domestic'),
  ),

  // Rule 5: a buyer outside the EU for this line.
  c(
    '5: goods to a US consumer',
    seller('SE'),
    consumer('US'),
    'goods',
    'SE-S25',
    ok('SE-G', 'export'),
  ),
  c(
    '5: goods to a US business, vatValid false not consulted',
    seller('SE'),
    business('US', US_NO, false),
    'goods',
    'SE-S12',
    ok('SE-G', 'export'),
  ),
  c(
    '5: goods to a Norwegian business, vatValid null',
    seller('SE'),
    business('NO', 'NO923609016MVA', null),
    'goods',
    'SE-S25',
    ok('SE-G', 'export'),
  ),
  c(
    '5: a German seller, goods to Switzerland',
    seller('DE'),
    consumer('CH'),
    'goods',
    'DE-S19',
    ok('DE-G', 'export'),
  ),
  c(
    '5: a French seller, goods to a GB business',
    seller('FR'),
    business('GB', 'GB123456789', true),
    'goods',
    'FR-S20',
    ok('FR-G', 'export'),
  ),
  c(
    '5: a non-EU seller, goods to the US',
    seller('NO'),
    consumer('US'),
    'goods',
    'NO-S25',
    ok('NO-G', 'export'),
  ),
  c(
    '5: services to a US business, vatValid null',
    seller('SE'),
    business('US', US_NO, null),
    'services',
    'SE-S25',
    ok('SE-O', 'outside_scope'),
  ),
  c(
    '5: services to a Swiss business, vatValid false',
    seller('SE'),
    business('CH', 'CHE-123.456.789', false),
    'services',
    'SE-S25',
    ok('SE-O', 'outside_scope'),
  ),
  c(
    '5: services to a Northern Ireland business (UK rules)',
    seller('SE'),
    business('XI', XI_NO, true),
    'services',
    'SE-S25',
    ok('SE-O', 'outside_scope'),
  ),
  c(
    '5: services to a GB buyer with an XI number',
    seller('SE'),
    business('GB', 'XI 123 4567 89', true),
    'services',
    'SE-S12',
    ok('SE-O', 'outside_scope'),
  ),
  c(
    '5: services to a US consumer',
    seller('SE'),
    consumer('US'),
    'services',
    'SE-S25',
    ok('SE-S25', 'domestic'),
  ),
  c(
    '5: services to a Northern Ireland consumer',
    seller('SE'),
    consumer('XI'),
    'services',
    'SE-S12',
    ok('SE-S12', 'domestic'),
  ),
  c(
    '5: services, a whitespace-only number is a consumer',
    seller('SE'),
    business('US', '\t ', true),
    'services',
    'SE-S6',
    ok('SE-S6', 'domestic'),
  ),
  c(
    '5: services to a US consumer ignore oss',
    seller('SE', oss('SE')),
    consumer('US'),
    'services',
    'SE-S25',
    ok('SE-S25', 'domestic'),
  ),
  c(
    '5: goods, the seller has no G code',
    seller('PL'),
    consumer('US'),
    'goods',
    'PL-S23',
    noCode('G'),
  ),
  c(
    '5: services to a business, the seller has no O code',
    seller('PL'),
    business('US', US_NO, true),
    'services',
    'PL-S23',
    noCode('O'),
  ),
  c(
    '5: a non-EU seller without an O code',
    seller('NO'),
    business('US', US_NO, true),
    'services',
    'NO-S25',
    noCode('O'),
  ),

  // Rule 6: a seller outside the EU selling to an EU buyer.
  c(
    '6: a non-EU seller, goods to a Swedish consumer',
    seller('NO'),
    consumer('SE'),
    'goods',
    'NO-S25',
    ok('NO-S25', 'domestic'),
  ),
  c(
    '6: a non-EU seller, goods to a German business',
    seller('NO'),
    business('DE', DE_NO, true),
    'goods',
    'NO-S25',
    ok('NO-S25', 'domestic'),
  ),
  c(
    '6: a non-EU seller, goods to a Northern Ireland consumer',
    seller('NO'),
    consumer('XI'),
    'goods',
    'NO-S25',
    ok('NO-S25', 'domestic'),
  ),
  c(
    '6: a non-EU seller with an oss entry, services to a French consumer',
    seller('NO', oss('SE')),
    consumer('FR'),
    'services',
    'NO-S25',
    ok('NO-S25', 'domestic'),
  ),
];
