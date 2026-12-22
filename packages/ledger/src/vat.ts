// VAT figures of the ledger (design D17): the figure a report is built from, whole units for the
// amounts of a return, and the EC sales list per buyer VAT number. What a return's lines are is a
// country pack's report definition; nothing here knows one.

export type VatRole = 'sales_base' | 'sales_tax' | 'purchase_base' | 'purchase_tax';

/**
 * The sum of the `balance` of the ledger lines of one tax code and role: minor units, signed,
 * debit positive (so sales are negative). `category` and `rateClass` are null for a tax code the
 * tenant does not know; `purchaseKind` is null or absent for sales.
 */
export interface VatFigure {
  taxCode: string;
  category: string | null;
  rateClass: string | null;
  role: VatRole;
  amount: number;
  purchaseKind?: string | null;
}

/** The summed `balance` of the `sales_base` lines of one VAT number and tax-code category. */
export type EcInputRow = { vatNumber: string | null; category: string; amount: number };

/** One row of the EC sales list, in whole units. */
export type EcRow = {
  vatNumber: string;
  country: string;
  goods: number;
  services: number;
  triangular: number;
};

/**
 * `minor` divided by `10 ** digits`, the remainder dropped toward zero, never `-0`. Integer
 * arithmetic only, so it is exact for every safe integer.
 */
export function wholeUnits(minor: number, digits: number): number {
  if (!Number.isSafeInteger(minor)) throw new RangeError('minor must be a safe integer');
  if (!Number.isInteger(digits) || digits < 0 || digits > 6) {
    throw new RangeError('digits must be an integer from 0 to 6');
  }
  const unit = 10 ** digits;
  const rest = minor % unit; // takes the sign of `minor`
  const whole = (minor - rest) / unit; // an exact multiple: the quotient is an exact integer
  return whole === 0 ? 0 : whole;
}

function checkSafe(value: number, what: string): number {
  if (!Number.isSafeInteger(value)) throw new RangeError(`${what} must be a safe integer`);
  return value;
}

/**
 * The EC sales list. Amounts arrive debit positive and are negated, so sales become positive.
 * Category `K` is goods, `AE` services, every other category is ignored. Rows are grouped by the
 * VAT number without white space, upper-cased (none: the key `''`); sums are added in minor units
 * and truncated to whole units once; a group whose goods and services are both 0 is left out.
 */
export function ecSalesList(rows: readonly EcInputRow[], digits = 2): EcRow[] {
  const groups = new Map<string, { goods: number; services: number }>();
  for (const row of rows) {
    checkSafe(row.amount, 'amount');
    if (row.category !== 'K' && row.category !== 'AE') continue;
    const key = (row.vatNumber ?? '').replace(/\s+/g, '').toUpperCase();
    let group = groups.get(key);
    if (!group) {
      group = { goods: 0, services: 0 };
      groups.set(key, group);
    }
    if (row.category === 'K') group.goods = checkSafe(group.goods - row.amount, 'sum');
    else group.services = checkSafe(group.services - row.amount, 'sum');
  }
  const out: EcRow[] = [];
  for (const [vatNumber, sums] of groups) {
    if (sums.goods === 0 && sums.services === 0) continue;
    out.push({
      vatNumber,
      country: /^[A-Z]{2}/.test(vatNumber) ? vatNumber.slice(0, 2) : '',
      goods: wholeUnits(sums.goods, digits),
      services: wholeUnits(sums.services, digits),
      triangular: 0,
    });
  }
  return out.sort((a, b) => (a.vatNumber < b.vatNumber ? -1 : a.vatNumber > b.vatNumber ? 1 : 0));
}
