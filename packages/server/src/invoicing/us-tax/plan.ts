// Which lines of a US invoice go to the tax provider, which carry no tax, and what stops the
// call (T15US02; design part 15, R2 and R5). Pure: no database, clock, network or store. Every
// issue names a field of the invoice by the template's field key; no text in a field throws.
import type { CountryPack } from '@erp/country-packs';
import { evaluateCondition } from '@erp/country-packs';
import { determineSaleTax, type SaleTaxInput } from '@erp/tax';
import { TAX_MAX_LINES } from '../../adapters/tax-provider.ts';

/** `lineId` null: the issue is one of the document. */
export interface UsTaxIssue {
  lineId: string | null;
  field: string;
  code: string;
}

export interface UsTaxBuyer {
  country: string | null;
  line1: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  vatNumber: string | null;
  vatValid: boolean | null;
  taxExempt: boolean;
}

export interface UsTaxLine {
  id: string;
  /** minor units */
  net: number;
  /** a decimal text */
  quantity: string;
  supply: 'goods' | 'services';
  /** the pack's id (`software-as-a-service`); empty is the pack's default for the supply */
  taxClass: string | null;
}

export type UsNoTaxReason = 'us_export' | 'us_no_sales_tax' | 'us_not_registered';

export interface UsTaxPlan {
  ok: true;
  provider: { lineId: string; amount: number; quantity: string; taxCode: string }[];
  none: { lineId: string; reason: UsNoTaxReason }[];
}

export type UsTaxPlanResult = UsTaxPlan | { ok: false; issues: UsTaxIssue[] };

export interface UsTaxPlanInput {
  /** the resolved US pack */
  pack: CountryPack;
  /** the seller's registrations that are valid on the tax date */
  registrations: SaleTaxInput['seller']['registrations'];
  buyer: UsTaxBuyer;
  lines: readonly UsTaxLine[];
}

const TWO_LETTERS = /^[A-Z]{2}$/;
/**
 * Puerto Rico has a country code of its own, and is a region with sales tax in the pack. Written as
 * the country it would be an export without tax. It is the only one: the pack has no region for the
 * other territories (`GU`, `VI`, `AS`, `MP`), which have no sales tax of a state. Never judged by the
 * list of regions: `CA` and `DE` are states and countries.
 */
const PUERTO_RICO = 'PR';
const POSTAL = /^[A-Za-z0-9 -]*$/;
const POSTAL_MAX = 10;
const TEXT_MAX = 200;
const DECIMAL = /^([0-9]*)(?:\.([0-9]*))?$/;

/** The value, or '' when it is missing or only white space. */
export function filled(value: string | null | undefined): string {
  return typeof value === 'string' && value.trim() !== '' ? value : '';
}

/** A quantity above 0 as the provider takes it (no leading or trailing zeros), else null. */
function providerQuantity(value: string): string | null {
  const m = DECIMAL.exec(typeof value === 'string' ? value : '');
  if (!m) return null;
  const whole = (m[1] ?? '').replace(/^0+/, '');
  const fraction = (m[2] ?? '').replace(/0+$/, '');
  if (whole.length > 12 || fraction.length > 6 || (whole === '' && fraction === '')) return null;
  return fraction === '' ? whole : `${whole || '0'}.${fraction}`;
}

/** The ship-to fields the pack asks of an invoice with taxed or exempt lines, as field keys. */
function requiredShipTo(pack: CountryPack): Set<string> {
  const fieldKeys: Record<string, string[]> = {
    region: ['buyer_region'],
    postalCode: ['buyer_postal_code'],
    address: ['buyer_line1', 'buyer_city'],
  };
  const out = new Set<string>();
  for (const required of pack.invoice?.requiredBuyerFields ?? []) {
    const holds = evaluateCondition(required.when, {
      categories: ['S', 'E'],
      reasons: [],
      kind: 'invoice',
      sellerCountry: 'US',
      buyerBusiness: false,
      buyerEu: false,
      foreignCurrency: false,
      sellerFTax: false,
    });
    if (!holds) continue;
    for (const field of required.fields) for (const key of fieldKeys[field] ?? []) out.add(key);
  }
  return out;
}

export function planUsTax({ pack, registrations, buyer, lines }: UsTaxPlanInput): UsTaxPlanResult {
  const tax = pack.tax;
  if (!tax) throw new TypeError('planUsTax: the pack has no tax section');
  const issues: UsTaxIssue[] = [];
  const documentIssue = (field: string, code: string) => issues.push({ lineId: null, field, code });

  const country = filled(buyer.country) || 'US';
  const line1 = filled(buyer.line1);
  const city = filled(buyer.city);
  let region: string | null = null;
  let postalCode: string | null = null;
  let regionHasSalesTax: boolean | undefined;
  // False when the destination is too broken to say where a line goes.
  let routable = true;
  if (!TWO_LETTERS.test(country)) {
    documentIssue('buyer_country', 'invalid_country');
    routable = false;
  } else if (country === PUERTO_RICO) {
    documentIssue('buyer_country', 'puerto_rico_is_state');
    routable = false;
  } else if (country === 'US') {
    region = filled(buyer.region) || null;
    const known = tax.regions?.find((r) => r.code === region);
    if (region === null) documentIssue('buyer_region', 'buyer_region_required');
    else if (!TWO_LETTERS.test(region)) documentIssue('buyer_region', 'invalid_region');
    else if (!known) documentIssue('buyer_region', 'unknown_region');
    routable = known !== undefined;
    regionHasSalesTax = known?.salesTax;
    postalCode = filled(buyer.postalCode) || null;
    if (postalCode !== null && (postalCode.length > POSTAL_MAX || !POSTAL.test(postalCode))) {
      documentIssue('buyer_postal_code', 'invalid_postal_code');
      // The lines are still routed, so that their own issues are found too.
      postalCode = null;
    }
  }
  if ((buyer.line1?.length ?? 0) > TEXT_MAX) documentIssue('buyer_line1', 'too_long');
  if ((buyer.city?.length ?? 0) > TEXT_MAX) documentIssue('buyer_city', 'too_long');

  // `determineSaleTax` reads US sales tax registrations only, and throws on a malformed one.
  const usRegistrations = registrations.filter(
    (r) => r.scheme === 'us_sales_tax' && r.country === 'US' && TWO_LETTERS.test(r.region ?? ''),
  );

  const provider: UsTaxPlan['provider'] = [];
  const none: UsTaxPlan['none'] = [];
  let providerLines = 0;
  for (const line of lines) {
    const lineIssue = (field: string, code: string) =>
      issues.push({ lineId: line.id, field, code });
    const supply = line.supply === 'goods' ? 'goods' : 'services';
    const classId =
      filled(line.taxClass) ||
      (supply === 'goods' ? tax.defaults.taxClassGoods : tax.defaults.taxClassServices);
    const taxClass = tax.taxClasses?.find((c) => c.id === classId);
    if (!taxClass?.providerTaxCode) {
      lineIssue('tax_class', 'unknown_tax_class');
      continue;
    }
    if (!routable) continue;
    const answer = determineSaleTax({
      seller: { country: 'US', regime: 'us_sales_tax', registrations: usRegistrations },
      buyer: {
        country,
        region,
        postalCode,
        vatNumber: buyer.vatNumber,
        vatValid: buyer.vatValid,
      },
      // The pack writes class ids with `-`, `determineSaleTax` with `_` (T14US02).
      item: { supply, taxClass: taxClass.id.replaceAll('-', '_'), regionHasSalesTax },
      // Not consulted under US sales tax: the provider decides exemptions.
      chosen: { id: '', code: '', category: 'S', rateClass: 'standard', country: 'US', rate: '0' },
      find: () => null,
    });
    if (!answer.ok) {
      lineIssue('tax_class', answer.issue);
      continue;
    }
    if (answer.engine === 'none') {
      none.push({ lineId: line.id, reason: answer.reason });
      continue;
    }
    providerLines += 1;
    const quantity = providerQuantity(line.quantity);
    if (line.net < 0) lineIssue('unit_price', 'negative_line');
    else if (!Number.isSafeInteger(line.net)) lineIssue('unit_price', 'amount_not_supported');
    if (quantity === null) lineIssue('quantity', 'quantity_not_supported');
    provider.push({
      lineId: line.id,
      amount: line.net,
      quantity: quantity ?? '',
      taxCode: taxClass.providerTaxCode,
    });
  }

  // The provider's limit, for the lines it is asked about: a code of its own, since
  // `too_many_lines` is the limit of every invoice (`MAX_LINES`, compute.ts).
  if (providerLines > TAX_MAX_LINES) documentIssue('lines', 'too_many_taxed_lines');
  if (providerLines > 0) {
    const values: Record<string, string> = {
      buyer_region: region ?? '',
      // An invalid one is reported above, not as missing.
      buyer_postal_code: filled(buyer.postalCode),
      buyer_line1: line1,
      buyer_city: city,
    };
    for (const field of requiredShipTo(pack)) {
      if (values[field] === '') documentIssue(field, 'required');
    }
  }

  return issues.length > 0 ? { ok: false, issues } : { ok: true, provider, none };
}
