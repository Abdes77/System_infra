// EU VAT rules for one invoice line (design part 15, D11 and 4.1): which tax code applies, or
// which issue stops the posting. Pure: no clock, no I/O; the draft screen and the posting call
// the same function. The rules and their order are fixed by test/determine-cases.ts.
import { isEuCountry, vatPrefixOf } from './countries.ts';
import type { LanguageMap, RateClass, TaxCategory } from './types.ts';

export interface TaxCodeInfo {
  id: string;
  code: string;
  category: TaxCategory;
  rateClass: RateClass;
  country: string;
  rate: string;
  exemptionCode?: string;
  exemptionText?: LanguageMap;
}

export interface DetermineInput {
  seller: { country: string; registrations: { country: string; scheme: 'vat' | 'oss' }[] };
  buyer: { country: string | null; vatNumber: string | null; vatValid: boolean | null };
  supply: 'goods' | 'services';
  /** the line's code (or the product's) */
  chosen: TaxCodeInfo;
  find(
    country: string,
    by: { category: TaxCategory } | { rateClass: RateClass },
  ): TaxCodeInfo | null;
}

export type DetermineResult =
  | {
      ok: true;
      code: TaxCodeInfo;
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
      ok: false;
      issue:
        | 'buyer_vat_required'
        | 'vat_number_unchecked'
        | 'vat_number_invalid'
        | 'no_code_for_country'
        | 'no_code_for_category';
    };

const COUNTRY_SHAPE = /^[A-Z]{2}$/;

/** The VAT prefix of a number: first two letters after removing white space, `.` and `-`. */
function prefixOfNumber(vatNumber: string): string {
  return vatNumber
    .replace(/[\s.-]/g, '')
    .slice(0, 2)
    .toUpperCase();
}

/** The code `find` gives for a category of the seller's country, or `no_code_for_category`. */
function lookup(
  input: DetermineInput,
  category: TaxCategory,
  reason: 'intra_eu_goods' | 'reverse_charge' | 'export' | 'outside_scope',
): DetermineResult {
  const code = input.find(input.seller.country, { category });
  if (code === null) return { ok: false, issue: 'no_code_for_category' };
  return { ok: true, code, reason };
}

/**
 * Decides the tax code of one line, rules 0 to 6 in order. Throws `RangeError` for a country
 * code that is not two upper-case letters. Never changes its input; calls `find` only where a
 * rule names it and returns its answer as is.
 */
export function determineTax(input: DetermineInput): DetermineResult {
  const { seller, buyer, supply, chosen } = input;

  // Rule 0: country codes.
  if (typeof seller.country !== 'string' || !COUNTRY_SHAPE.test(seller.country)) {
    throw new RangeError(
      `seller country must be two upper-case letters: ${String(seller.country)}`,
    );
  }
  if (
    buyer.country !== null &&
    !(typeof buyer.country === 'string' && COUNTRY_SHAPE.test(buyer.country))
  ) {
    throw new RangeError(`buyer country must be two upper-case letters: ${String(buyer.country)}`);
  }

  const hasNumber = typeof buyer.vatNumber === 'string' && buyer.vatNumber.trim() !== '';
  const prefix = hasNumber ? prefixOfNumber(buyer.vatNumber as string) : null;
  // EU for this line: a member state, or (goods only) Northern Ireland.
  const buyerEu =
    buyer.country !== null &&
    (isEuCountry(buyer.country) ||
      (supply === 'goods' && (buyer.country === 'XI' || prefix === 'XI')));

  // Rule 1: a chosen code other than S is kept.
  if (chosen.category !== 'S') {
    if (chosen.category === 'AE' || chosen.category === 'K') {
      if (!hasNumber) return { ok: false, issue: 'buyer_vat_required' };
      if (buyer.country !== null && buyer.country !== seller.country && !buyerEu) {
        return { ok: false, issue: 'vat_number_invalid' };
      }
      if (buyer.vatValid === null) return { ok: false, issue: 'vat_number_unchecked' };
      if (buyer.vatValid === false) return { ok: false, issue: 'vat_number_invalid' };
    }
    return { ok: true, code: chosen, reason: 'chosen' };
  }

  // Rule 2: domestic, or no buyer country.
  if (buyer.country === null || buyer.country === seller.country) {
    return { ok: true, code: chosen, reason: 'domestic' };
  }

  const sellerEu = isEuCountry(seller.country);

  if (sellerEu && buyerEu) {
    if (hasNumber) {
      // Rule 3: intra-EU supply to a business.
      if (prefix === vatPrefixOf(seller.country)) return { ok: false, issue: 'vat_number_invalid' };
      if (buyer.vatValid === null) return { ok: false, issue: 'vat_number_unchecked' };
      if (buyer.vatValid === false) return { ok: false, issue: 'vat_number_invalid' };
      return supply === 'goods'
        ? lookup(input, 'K', 'intra_eu_goods')
        : lookup(input, 'AE', 'reverse_charge');
    }
    // Rule 4: a consumer in another member state.
    if (seller.registrations.some((r) => r.scheme === 'oss')) {
      const code = input.find(buyer.country, { rateClass: chosen.rateClass });
      if (code === null) return { ok: false, issue: 'no_code_for_country' };
      return { ok: true, code, reason: 'oss' };
    }
    return { ok: true, code: chosen, reason: 'domestic' };
  }

  // Rule 5: a buyer outside the EU for this line.
  if (!buyerEu) {
    if (supply === 'goods') return lookup(input, 'G', 'export');
    if (hasNumber) return lookup(input, 'O', 'outside_scope');
    return { ok: true, code: chosen, reason: 'domestic' };
  }

  // Rule 6: a seller outside the EU selling to an EU buyer.
  return { ok: true, code: chosen, reason: 'domestic' };
}
