// The tax of one sale (design part 15, R2): the types of the answer for both regimes, the
// input checks that `determineSaleTax` runs first and the EU branch over `determineTax`. Pure: no clock, no I/O. The rules and their
// order are fixed by autobuild/steps/T15J-contract.md, section 2.1.
import { TAX_CATEGORIES } from './categories.ts';
import {
  type DetermineInput,
  type DetermineResult,
  determineTax,
  type TaxCodeInfo,
} from './determine.ts';

export type DetermineReason = Extract<DetermineResult, { ok: true }>['reason'];
export type DetermineIssue = Extract<DetermineResult, { ok: false }>['issue'];

export interface SaleTaxInput {
  seller: {
    country: string;
    regime: 'eu_vat' | 'us_sales_tax';
    registrations: {
      country: string;
      region?: string | null;
      scheme: 'vat' | 'oss' | 'us_sales_tax';
    }[];
  };
  buyer: {
    country: string | null;
    region: string | null;
    postalCode: string | null;
    vatNumber: string | null;
    vatValid: boolean | null;
  };
  item: {
    supply: 'goods' | 'services';
    taxClass: string | null;
    regionHasSalesTax?: boolean;
  };
  chosen: TaxCodeInfo;
  find: DetermineInput['find'];
}

export type SaleTaxResult =
  | { ok: true; engine: 'pack'; code: TaxCodeInfo; reason: DetermineReason }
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
      code: TaxCodeInfo | null;
      reason: 'us_export' | 'us_no_sales_tax' | 'us_not_registered';
    }
  | { ok: false; issue: DetermineIssue | 'buyer_region_required' | 'regime_not_supported' };

/**
 * The ids of the US pack's digital tax classes (design part 14, P7: electronically supplied
 * services `txcd_10000000`, software as a service `txcd_10103000`, digital goods
 * `txcd_10201000`). General goods and general services are not digital.
 */
export const US_DIGITAL_TAX_CLASSES: readonly string[] = Object.freeze([
  'electronically_supplied_services',
  'software_as_a_service',
  'digital_goods',
]);

const COUNTRY_SHAPE = /^[A-Z]{2}$/;
const REGION_SHAPE = /^[A-Z]{2}$/;
const SCHEMES: readonly string[] = ['vat', 'oss', 'us_sales_tax'];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isShape(value: unknown, shape: RegExp): boolean {
  return typeof value === 'string' && shape.test(value);
}

/**
 * Refuses an input a typed caller cannot build, the first failing item of contract 2.1 in its
 * order: `TypeError` for a missing part, `RangeError` for a malformed value. The US address
 * fields are read only for a US location (a US seller and a buyer in the US or without a
 * country); the input is never changed.
 */
export function checkSaleInput(input: SaleTaxInput): void {
  // 1 and 2: the objects.
  if (!isObject(input)) throw new TypeError('determineSaleTax: input must be an object');
  const { seller, buyer, item } = input;
  if (!isObject(seller)) throw new TypeError('determineSaleTax: seller must be an object');
  if (!isObject(buyer)) throw new TypeError('determineSaleTax: buyer must be an object');
  if (!isObject(item)) throw new TypeError('determineSaleTax: item must be an object');

  // 3: the countries.
  if (!isShape(seller.country, COUNTRY_SHAPE)) {
    throw new RangeError(
      `seller country must be two upper-case letters: ${String(seller.country)}`,
    );
  }
  if (buyer.country !== null && !isShape(buyer.country, COUNTRY_SHAPE)) {
    throw new RangeError(`buyer country must be two upper-case letters: ${String(buyer.country)}`);
  }

  // 4: the regime.
  if (seller.regime !== 'eu_vat' && seller.regime !== 'us_sales_tax') {
    throw new RangeError(`seller regime must be eu_vat or us_sales_tax: ${String(seller.regime)}`);
  }
  const usLocation =
    seller.regime === 'us_sales_tax' && (buyer.country === null || buyer.country === 'US');

  if (usLocation) {
    // 5: the region.
    if (buyer.region !== null && !isShape(buyer.region, REGION_SHAPE)) {
      throw new RangeError(
        `buyer region must be null or two upper-case letters: ${String(buyer.region)}`,
      );
    }
    // 6: the postal code.
    const postalCode = buyer.postalCode;
    if (
      postalCode !== null &&
      !(typeof postalCode === 'string' && postalCode.length <= 10 && postalCode.trim() !== '')
    ) {
      throw new RangeError(
        `buyer postal code must be null or 1 to 10 characters: ${String(postalCode)}`,
      );
    }
  }

  // 7: the supply.
  if (item.supply !== 'goods' && item.supply !== 'services') {
    throw new RangeError(`supply must be goods or services: ${String(item.supply)}`);
  }
  // 8: the tax class.
  if (
    item.taxClass !== null &&
    !(typeof item.taxClass === 'string' && item.taxClass.trim() !== '')
  ) {
    throw new RangeError(`tax class must be null or not empty: ${String(item.taxClass)}`);
  }
  // 9: the state's sales tax flag, for a US location with a region.
  if (usLocation && buyer.region !== null) {
    if (item.regionHasSalesTax === undefined) {
      throw new TypeError('determineSaleTax: item.regionHasSalesTax is required for a US region');
    }
    if (typeof item.regionHasSalesTax !== 'boolean') {
      throw new RangeError(
        `item.regionHasSalesTax must be true or false: ${String(item.regionHasSalesTax)}`,
      );
    }
  }

  // 10: the chosen code.
  if (!isObject(input.chosen)) throw new TypeError('determineSaleTax: chosen must be an object');
  if (!TAX_CATEGORIES.includes(input.chosen.category as never)) {
    throw new RangeError(`chosen category is not a tax category: ${String(input.chosen.category)}`);
  }

  // 11: the registrations (by index, so that a hole counts as missing).
  const registrations: unknown = seller.registrations;
  if (!Array.isArray(registrations)) {
    throw new TypeError('determineSaleTax: seller.registrations must be an array of objects');
  }
  for (let i = 0; i < registrations.length; i++) {
    if (!isObject(registrations[i])) {
      throw new TypeError('determineSaleTax: seller.registrations must be an array of objects');
    }
  }
  for (let i = 0; i < registrations.length; i++) {
    const registration = registrations[i] as Record<string, unknown>;
    if (!isShape(registration.country, COUNTRY_SHAPE)) {
      throw new RangeError(
        `registration country must be two upper-case letters: ${String(registration.country)}`,
      );
    }
    if (typeof registration.scheme !== 'string' || !SCHEMES.includes(registration.scheme)) {
      throw new RangeError(
        `registration scheme must be vat, oss or us_sales_tax: ${String(registration.scheme)}`,
      );
    }
    const region = registration.region;
    if (region !== undefined && region !== null && !isShape(region, REGION_SHAPE)) {
      throw new RangeError(
        `registration region must be absent, null or two upper-case letters: ${String(region)}`,
      );
    }
    const hasRegion = region !== undefined && region !== null;
    if (registration.scheme === 'us_sales_tax' && !hasRegion) {
      throw new RangeError('a us_sales_tax registration needs a region');
    }
    if (registration.scheme !== 'us_sales_tax' && hasRegion) {
      throw new RangeError(`a ${registration.scheme} registration has no region`);
    }
  }

  // 12: the code finder.
  if (typeof input.find !== 'function') {
    throw new TypeError('determineSaleTax: find must be a function');
  }
}

/**
 * The tax of one sale. Checks the input first (`checkSaleInput`). For regime `eu_vat` it answers
 * through `determineTax` unchanged, on the seller's registrations without the `us_sales_tax`
 * ones, each as `{ country, scheme }`; `determineTax`'s answer and throws pass through, with the
 * very `code` object `find` gave. The tax class, the region and the postal code change nothing
 * there: the caller sets `item.supply` from the tax class. Never changes its input.
 */
export function determineSaleTax(input: SaleTaxInput): SaleTaxResult {
  checkSaleInput(input);
  const { seller, buyer, item, chosen, find } = input;

  if (seller.regime === 'eu_vat') {
    const registrations: { country: string; scheme: 'vat' | 'oss' }[] = [];
    for (const registration of seller.registrations) {
      if (registration.scheme === 'us_sales_tax') continue;
      registrations.push({ country: registration.country, scheme: registration.scheme });
    }
    const answer = determineTax({
      seller: { country: seller.country, registrations },
      buyer: { country: buyer.country, vatNumber: buyer.vatNumber, vatValid: buyer.vatValid },
      supply: item.supply,
      chosen,
      find,
    });
    return answer.ok
      ? { ok: true, engine: 'pack', code: answer.code, reason: answer.reason }
      : { ok: false, issue: answer.issue };
  }

  // Until T15JS03 the us_sales_tax regime is not answered; T15JS03 replaces this with the US branch.
  return { ok: false, issue: 'regime_not_supported' };
}
