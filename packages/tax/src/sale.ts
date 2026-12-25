// The tax of one sale (design part 15, R2): the types of the answer for both regimes, the
// input checks that `determineSaleTax` runs first, the EU branch over `determineTax` and the US
// sales tax branch. Pure: no clock, no I/O. The rules and their order are fixed by
// autobuild/steps/T15J-contract.md, sections 2.1 to 2.3.
import { TAX_CATEGORIES } from './categories.ts';
import { isEuCountry } from './countries.ts';
import {
  type DetermineInput,
  type DetermineResult,
  determineTax,
  isServicePlace,
  type ServicePlace,
  type TaxCodeInfo,
  type TaxWarning,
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
    /** As in `DetermineInput`; the caller sets it, the tax class does not. */
    servicePlace?: ServicePlace | undefined;
    taxClass: string | null;
    regionHasSalesTax?: boolean;
  };
  chosen: TaxCodeInfo;
  find: DetermineInput['find'];
}

export type SaleTaxResult =
  | {
      ok: true;
      engine: 'pack';
      code: TaxCodeInfo;
      reason: DetermineReason;
      warnings?: TaxWarning[];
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
  if (!isServicePlace(item.servicePlace)) {
    throw new RangeError(
      `servicePlace must be absent, supplier or customer: ${String(item.servicePlace)}`,
    );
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
 * A plain copy of the fields of `input` that the checks and the answer read, each read exactly
 * once (T15JS06): a getter that answers differently on each read cannot pass a check with one
 * value and decide the answer with another (a line must never reach the tax provider because a
 * field changed after its check). A part that is not an object is kept as given, so the checks
 * refuse it with the class of contract 2.1; `registrations` is copied by index up to its first
 * entry that is not an object (a hole reads as `undefined`), which the checks then refuse.
 * `chosen` and `find` are kept as the very values given; the copy is never written back.
 */
function readSaleInput(input: SaleTaxInput): SaleTaxInput {
  if (!isObject(input)) return input;
  const { seller, buyer, item, chosen, find } = input as unknown as Record<string, unknown>;
  let sellerRead: unknown = seller;
  if (isObject(seller)) {
    const { country, regime, registrations } = seller;
    let registrationsRead: unknown = registrations;
    if (Array.isArray(registrations)) {
      const list: unknown[] = [];
      const length = registrations.length;
      for (let i = 0; i < length; i++) {
        const registration: unknown = registrations[i];
        if (!isObject(registration)) {
          list.push(registration);
          break;
        }
        const { country: rCountry, scheme, region } = registration;
        list.push({ country: rCountry, scheme, region });
      }
      registrationsRead = list;
    }
    sellerRead = { country, regime, registrations: registrationsRead };
  }
  let buyerRead: unknown = buyer;
  if (isObject(buyer)) {
    const { country, region, postalCode, vatNumber, vatValid } = buyer;
    buyerRead = { country, region, postalCode, vatNumber, vatValid };
  }
  let itemRead: unknown = item;
  if (isObject(item)) {
    const { supply, servicePlace, taxClass, regionHasSalesTax } = item;
    itemRead = { supply, servicePlace, taxClass, regionHasSalesTax };
  }
  return {
    seller: sellerRead,
    buyer: buyerRead,
    item: itemRead,
    chosen,
    find,
  } as unknown as SaleTaxInput;
}

/**
 * The tax of one sale. Reads each field of the input once (`readSaleInput`), then checks it
 * (`checkSaleInput`). For regime `eu_vat` it answers through `determineTax` unchanged, on the
 * seller's registrations without the `us_sales_tax`
 * ones, each as `{ country, scheme }`; `determineTax`'s answer and throws pass through, with the
 * very `code` object `find` gave. The tax class, the region and the postal code change nothing
 * there: the caller sets `item.supply` from the tax class, and `item.servicePlace` from what it
 * knows of the service. For regime `us_sales_tax`, which does not use the place, it answers as contract 2.3 says (`determineUsSale`). Never changes its input.
 */
export function determineSaleTax(given: SaleTaxInput): SaleTaxResult {
  const input = readSaleInput(given);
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
      servicePlace: item.servicePlace,
      chosen,
      find,
    });
    return answer.ok ? { engine: 'pack', ...answer } : { ok: false, issue: answer.issue };
  }

  return determineUsSale(input);
}

/**
 * Contract 2.3, regime `us_sales_tax`, in order. `find` is called for an `engine: 'none'` answer
 * only (once, for the pack's "no tax collected" code); `chosen` is not consulted (the tax
 * provider decides exemptions); no rate is ever guessed.
 */
function determineUsSale(input: SaleTaxInput): SaleTaxResult {
  const { seller, buyer, item, find } = input;

  // 1: a seller outside the US is not supported by this regime.
  if (seller.country !== 'US') return { ok: false, issue: 'regime_not_supported' };

  const noTax = (reason: 'us_export' | 'us_no_sales_tax' | 'us_not_registered'): SaleTaxResult => ({
    ok: true,
    engine: 'none',
    code: find('US', { category: 'O' }) ?? null,
    reason,
  });

  // 2 and 3: a missing buyer country counts as the US; any other country is an export.
  if (buyer.country !== null && buyer.country !== 'US') {
    const digital = item.taxClass !== null && US_DIGITAL_TAX_CLASSES.includes(item.taxClass);
    const consumer =
      !(typeof buyer.vatNumber === 'string' && buyer.vatNumber.trim() !== '') ||
      buyer.vatValid === false;
    // Digital services to an EU consumer would owe EU VAT through non-Union OSS: out of scope.
    if (isEuCountry(buyer.country) && digital && consumer) {
      return { ok: false, issue: 'regime_not_supported' };
    }
    return noTax('us_export');
  }

  // 4: a US address without a state cannot be taxed.
  if (buyer.region === null) return { ok: false, issue: 'buyer_region_required' };
  // 5: a state without sales tax.
  if (item.regionHasSalesTax === false) return noTax('us_no_sales_tax');
  // 6: a state where the seller holds no registration (the caller passes the valid ones).
  const registered = seller.registrations.some(
    (registration) =>
      registration.scheme === 'us_sales_tax' &&
      registration.country === 'US' &&
      registration.region === buyer.region,
  );
  if (!registered) return noTax('us_not_registered');

  // 7: the line goes to the tax provider.
  return {
    ok: true,
    engine: 'provider',
    jurisdiction: { country: 'US', region: buyer.region, postalCode: buyer.postalCode },
    taxClass: item.taxClass,
    reason: 'us_destination',
  };
}
