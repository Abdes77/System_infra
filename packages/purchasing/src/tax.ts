// Purchase VAT determination (design part 17, D16, section 4.1 rule 4, re-cut U5). The tax codes are
// not this package's: they are data of a country pack, and reach `determinePurchaseTax` as
// `PurchaseCode` values that the server builds (`purchaseCodesAt`, T17I).

/** How the buyer self-assesses VAT on a purchase code; `null` on a code is the supplier's own VAT. */
export type PurchaseKind =
  | 'eu_goods'
  | 'eu_services'
  | 'non_eu_services'
  | 'domestic_reverse_goods'
  | 'domestic_reverse_services'
  | 'import';

/** Every purchase kind, in this order; equal to the vocabulary of `@erp/country-packs` (T17I). */
export const PURCHASE_KINDS: readonly PurchaseKind[] = Object.freeze([
  'eu_goods',
  'eu_services',
  'non_eu_services',
  'domestic_reverse_goods',
  'domestic_reverse_services',
  'import',
] as PurchaseKind[]);

/**
 * A tax code as purchasing sees it: `rate` is the VAT the supplier charges (`'0'` on a self-assessed
 * code), `kind` is `null` for a domestic code and the purchase kind for a self-assessed one.
 */
export interface PurchaseCode {
  id: string;
  code: string;
  category: string;
  rateClass: string;
  rate: string;
  kind: PurchaseKind | null;
}

export interface DeterminePurchaseInput {
  /** `sameCountry` and `inEu` are `null` when the supplier's country is unknown. */
  supplier: { sameCountry: boolean | null; inEu: boolean | null };
  supply: 'goods' | 'services';
  chosen: PurchaseCode;
  /** The entity country's live code of that kind and rate class, else `null`. */
  find(kind: PurchaseKind, rateClass: string): PurchaseCode | null;
  /** The rate of the entity country's live code of category S and that rate class, else `null`. */
  selfRate(rateClass: string): string | null;
}

export type DeterminePurchaseResult =
  | {
      ok: true;
      code: PurchaseCode;
      selfRate: string | null;
      reason: 'chosen' | 'domestic' | 'eu_goods' | 'eu_services' | 'non_eu_services' | 'import';
    }
  | { ok: false; issue: 'no_code_for_kind' | 'no_self_rate' | 'supplier_country_required' };

type Reason = 'chosen' | 'domestic' | 'eu_goods' | 'eu_services' | 'non_eu_services' | 'import';

/**
 * The VAT code of one purchase line (D16), for an entity in an EU member state only: the
 * self-assessment rules are EU VAT, so the caller (T17I) passes `inEu = isEu(supplier) &&
 * isEu(entity)` and does not call this for an entity outside the EU (re-cut U6). In order:
 * (1) a chosen code whose category is not `S` (exempt, zero, already self-assessed such as a
 * `domestic_reverse_*` code) is kept, reason `'chosen'`, whatever the supplier's country;
 * (2) an unknown supplier country is `supplier_country_required`, a supplier in the entity's own
 * country keeps the chosen code, reason `'domestic'`; (3) a supplier in another EU state takes the
 * `eu_goods` or `eu_services` code of the chosen code's rate class, a supplier outside the EU the
 * `import` code for goods and the `non_eu_services` code for services (`find` returning `null` is
 * `no_code_for_kind`; `inEu` unknown is `supplier_country_required`); (4) a resulting code with a
 * kind needs the self-assessed rate of its rate class (`no_self_rate`), a code without one has
 * `selfRate: null`. `find` and `selfRate` are called only when a rule needs them. The result's `code`
 * is a new object, a copy of the chosen or found code.
 */
export function determinePurchaseTax(i: DeterminePurchaseInput): DeterminePurchaseResult {
  const c = i.chosen;
  let code: PurchaseCode;
  let reason: Reason;
  if (c.category !== 'S') {
    code = c;
    reason = 'chosen';
  } else if (i.supplier.sameCountry === null) {
    return { ok: false, issue: 'supplier_country_required' };
  } else if (i.supplier.sameCountry === true) {
    code = c;
    reason = 'domestic';
  } else if (i.supplier.inEu === null) {
    return { ok: false, issue: 'supplier_country_required' };
  } else {
    let kind: 'eu_goods' | 'eu_services' | 'non_eu_services' | 'import';
    if (i.supplier.inEu === true) kind = i.supply === 'goods' ? 'eu_goods' : 'eu_services';
    else kind = i.supply === 'goods' ? 'import' : 'non_eu_services';
    const found = i.find(kind, c.rateClass);
    if (found === null) return { ok: false, issue: 'no_code_for_kind' };
    code = found;
    reason = kind;
  }
  // The result holds a copy of the code, never the caller's object (results are new objects).
  if (code.kind === null) return { ok: true, code: { ...code }, selfRate: null, reason };
  const selfRate = i.selfRate(code.rateClass);
  if (selfRate === null) return { ok: false, issue: 'no_self_rate' };
  return { ok: true, code: { ...code }, selfRate, reason };
}
