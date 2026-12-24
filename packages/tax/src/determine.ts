// EU VAT rules for one invoice line (design part 15, D11 and 4.1): which tax code applies, or
// which issue stops the posting. Pure: no clock, no I/O; the draft screen and the posting call
// the same function. The rules and their order are fixed by test/determine-cases.ts.
import { TAX_CATEGORIES } from './categories.ts';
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

/**
 * Where a service to a consumer in another member state is taxed. `supplier`: where the seller is,
 * the general rule. `customer`: in the buyer's country (telecommunication, broadcasting and
 * electronic services, and the few others whose place is there).
 */
export type ServicePlace = 'supplier' | 'customer';

/**
 * What a person should confirm about an answer of rule 4; the answer stands without it.
 * `rate_class_from_other_country`: the code was found by rate class in the buyer's country, so the
 * rate of this very product may be another one there. `local_registration_not_used`: the seller
 * has a `vat` registration in the buyer's country, which these rules do not read.
 * `no_oss_registration`: the service is marked as taxed at the customer, but the seller has not
 * joined the one-stop shop, so the line kept its own code. Without an `oss` registration the last
 * two are left out when the seller is registered in the buyer's country and the line has a code
 * of that country.
 */
export type TaxWarning =
  | 'rate_class_from_other_country'
  | 'local_registration_not_used'
  | 'no_oss_registration';

export interface DetermineInput {
  seller: { country: string; registrations: { country: string; scheme: 'vat' | 'oss' }[] };
  buyer: { country: string | null; vatNumber: string | null; vatValid: boolean | null };
  supply: 'goods' | 'services';
  /** Used for a service in rule 4 only, checked always; absent means `supplier`. */
  servicePlace?: ServicePlace | undefined;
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
      /** Absent when there is nothing to confirm, never empty. */
      warnings?: TaxWarning[];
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

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

/** True for a value `servicePlace` may have, absent included. */
export function isServicePlace(value: unknown): boolean {
  return value === undefined || value === 'supplier' || value === 'customer';
}

/**
 * Refuses an input a typed caller cannot build: `TypeError` for a missing part (input, seller,
 * buyer, chosen, registrations, find), `RangeError` for a malformed value (a country that is not
 * two upper-case letters, a supply other than `goods`/`services`, a service place other than
 * `supplier`/`customer`, a chosen category outside `TAX_CATEGORIES`). The countries are checked right after the objects that hold them, before
 * any other part, as rule 0 says.
 */
function checkInput(input: DetermineInput): void {
  if (!isObject(input)) throw new TypeError('determineTax: input must be an object');
  const { seller, buyer } = input;
  if (!isObject(seller)) throw new TypeError('determineTax: seller must be an object');
  if (!isObject(buyer)) throw new TypeError('determineTax: buyer must be an object');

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

  if (input.supply !== 'goods' && input.supply !== 'services') {
    throw new RangeError(`supply must be goods or services: ${String(input.supply)}`);
  }
  if (!isServicePlace(input.servicePlace)) {
    throw new RangeError(
      `servicePlace must be absent, supplier or customer: ${String(input.servicePlace)}`,
    );
  }
  if (!isObject(input.chosen)) throw new TypeError('determineTax: chosen must be an object');
  if (!TAX_CATEGORIES.includes(input.chosen.category)) {
    throw new RangeError(`chosen category is not a tax category: ${String(input.chosen.category)}`);
  }
  if (!Array.isArray(seller.registrations) || !seller.registrations.every(isObject)) {
    throw new TypeError('determineTax: seller.registrations must be an array of objects');
  }
  if (typeof input.find !== 'function')
    throw new TypeError('determineTax: find must be a function');
}

/** The code `find` gives for a category of the seller's country, or `no_code_for_category`. */
function lookup(
  input: DetermineInput,
  category: TaxCategory,
  reason: 'intra_eu_goods' | 'reverse_charge' | 'export' | 'outside_scope',
): DetermineResult {
  const code = input.find(input.seller.country, { category });
  if (code === null || code === undefined) return { ok: false, issue: 'no_code_for_category' };
  return { ok: true, code, reason };
}

/**
 * Decides the tax code of one line, rules 0 to 6 in order. Throws `RangeError` for a country
 * code that is not two upper-case letters (and the other malformed values of `checkInput`),
 * `TypeError` for a missing part. Never changes its input; calls `find` only where a rule names
 * it and returns its answer as is (`undefined` counts as `null`). A `vatValid` that is neither
 * `true` nor `false` counts as unchecked.
 */
export function determineTax(input: DetermineInput): DetermineResult {
  checkInput(input);
  const { seller, buyer, supply, chosen } = input;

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
      if (buyer.vatValid === false) return { ok: false, issue: 'vat_number_invalid' };
      if (buyer.vatValid !== true) return { ok: false, issue: 'vat_number_unchecked' };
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
      if (buyer.vatValid === false) return { ok: false, issue: 'vat_number_invalid' };
      if (buyer.vatValid !== true) return { ok: false, issue: 'vat_number_unchecked' };
      return supply === 'goods'
        ? lookup(input, 'K', 'intra_eu_goods')
        : lookup(input, 'AE', 'reverse_charge');
    }
    // Rule 4: a consumer in another member state. Goods and the services taxed at the customer
    // belong to the one-stop shop, once the seller has joined it; any other service is taxed
    // where the seller is.
    const local = seller.registrations.some(
      (r) => r.scheme === 'vat' && r.country === buyer.country,
    );
    const atCustomer = supply === 'goods' || input.servicePlace === 'customer';
    if (atCustomer && seller.registrations.some((r) => r.scheme === 'oss')) {
      const code = input.find(buyer.country, { rateClass: chosen.rateClass });
      if (code === null || code === undefined) return { ok: false, issue: 'no_code_for_country' };
      const warnings: TaxWarning[] = ['rate_class_from_other_country'];
      if (local) warnings.push('local_registration_not_used');
      return { ok: true, code, reason: 'oss', warnings };
    }
    const warnings: TaxWarning[] = [];
    if (!local || chosen.country !== buyer.country) {
      if (supply === 'services' && atCustomer) warnings.push('no_oss_registration');
      if (local) warnings.push('local_registration_not_used');
    }
    return warnings.length > 0
      ? { ok: true, code: chosen, reason: 'domestic', warnings }
      : { ok: true, code: chosen, reason: 'domestic' };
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
