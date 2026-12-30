// The amounts of a provider invoice that the provider does not give: the document's totals, the
// base-currency figures (design part 15, D14) and the check that a document adds up (T15US04a).
// Pure. Minor units; sums in `BigInt`; nothing the provider said is recomputed.
import { convertAmount, normalizeRate } from '@erp/money';
import type { UsTaxCode, UsTaxRow } from './answer.ts';

export type ProviderRow = UsTaxRow & { taxableBase: number; taxBase: number };

export interface ProviderTotals {
  net: number;
  tax: number;
  total: number;
  netBase: number;
  taxBase: number;
  totalBase: number;
}

export interface ProviderDocument<L> {
  lines: L[];
  rows: ProviderRow[];
  totals: ProviderTotals;
}

/** The amount as it goes into an answer: a safe integer, and 0 rather than -0. */
export function amountOf(value: number): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError('tax amounts: an amount is not a safe integer');
  }
  return value === 0 ? 0 : value;
}

// `amountOf` first: the error of `BigInt` for a fraction would hold the amount.
const exactSum = (values: readonly number[]): bigint =>
  values.reduce((sum, value) => sum + BigInt(amountOf(value)), 0n);

/** The sum of safe integers; a result outside the safe range throws `RangeError`. */
export function sumOf(values: readonly number[]): number {
  return amountOf(Number(exactSum(values)));
}

/** The totals of lines and rows that carry their base amounts. A total is never converted. */
export function documentTotals(
  lines: readonly { net: number; netBase: number }[],
  rows: readonly { tax: number; taxBase: number }[],
): ProviderTotals {
  const net = sumOf(lines.map((l) => l.net));
  const tax = sumOf(rows.map((r) => r.tax));
  const netBase = sumOf(lines.map((l) => l.netBase));
  const taxBase = sumOf(rows.map((r) => r.taxBase));
  return {
    net,
    tax,
    total: sumOf([net, tax]),
    netBase,
    taxBase,
    totalBase: sumOf([netBase, taxBase]),
  };
}

/** The document's rate, normalized; one currency on both sides takes only the rate 1. */
export function documentRate(from: string, to: string, exchangeRate: string): string {
  const rate = normalizeRate(exchangeRate);
  if (from === to && rate !== '1') {
    throw new RangeError('tax amounts: one currency on both sides needs the rate 1');
  }
  return rate;
}

export function providerAmounts<L extends { lineId: string; net: number; tax: number }>({
  lines,
  rows,
  from,
  to,
  exchangeRate,
}: {
  lines: readonly L[];
  rows: readonly UsTaxRow[];
  from: string;
  to: string;
  exchangeRate: string;
}): ProviderDocument<L & { netBase: number }> {
  const rate = documentRate(from, to, exchangeRate);
  const ids = new Set(lines.map((l) => l.lineId));
  if (ids.size !== lines.length) throw new RangeError('tax amounts: a line is given twice');
  const withRows = new Set(rows.map((r) => r.lineId));
  if (rows.some((r) => !ids.has(r.lineId))) {
    throw new RangeError('tax amounts: a row has no line');
  }
  if (lines.some((l) => !withRows.has(l.lineId))) {
    throw new RangeError('tax amounts: a line has no row');
  }
  const base = (amount: number) => convertAmount(amount, from, to, rate);
  const outLines = lines.map((line) => ({
    ...line,
    net: amountOf(line.net),
    tax: amountOf(line.tax),
    netBase: base(line.net),
  }));
  const outRows = rows.map((row) => ({
    ...row,
    taxable: amountOf(row.taxable),
    tax: amountOf(row.tax),
    taxableBase: base(row.taxable),
    taxBase: base(row.tax),
  }));
  return { lines: outLines, rows: outRows, totals: documentTotals(outLines, outRows) };
}

export type BalanceProblem =
  | 'net_total'
  | 'tax_total'
  | 'total'
  | 'line_tax'
  | 'line_rows'
  | 'untaxed_row'
  | 'taxable_above_net'
  | 'base_total';

export type BalanceKind = 'invoice' | 'credit_note';

export interface BalanceLine {
  lineId: string;
  net: number;
  tax: number;
  netBase: number;
  /** where the line has none, its rows say what it is */
  taxCode?: UsTaxCode;
}

/** The first thing that does not add up, or null. */
export function balanceProblem(
  { lines, rows, totals }: ProviderDocument<BalanceLine>,
  kind: BalanceKind,
): BalanceProblem | null {
  const differs = (values: readonly number[], total: number) =>
    exactSum(values) !== exactSum([total]);

  if (
    differs(
      lines.map((l) => l.net),
      totals.net,
    )
  ) {
    return 'net_total';
  }
  const rowTaxes = rows.map((r) => r.tax);
  const lineTaxes = lines.map((l) => l.tax);
  if (differs(rowTaxes, totals.tax) || differs(lineTaxes, totals.tax)) return 'tax_total';
  if (differs([totals.net, totals.tax], totals.total)) return 'total';

  const perLine = lines.map((line) => ({
    line,
    own: rows.filter((r) => r.lineId === line.lineId),
  }));
  if (
    perLine.some(({ line, own }) =>
      differs(
        own.map((r) => r.tax),
        line.tax,
      ),
    )
  ) {
    return 'line_tax';
  }
  const untaxed: { line: BalanceLine; row: ProviderRow }[] = [];
  const taxed: { line: BalanceLine; row: ProviderRow }[] = [];
  let placed = 0;
  for (const { line, own } of perLine) {
    const [first] = own;
    if (!first) return 'line_rows';
    placed += own.length;
    const code = line.taxCode ?? own.find((r) => r.taxCode !== 'US_ST')?.taxCode ?? 'US_ST';
    if (own.some((r) => r.taxCode !== code) || (code !== 'US_ST' && own.length > 1)) {
      return 'line_rows';
    }
    for (const row of own) (code === 'US_ST' ? taxed : untaxed).push({ line, row });
  }
  // A row of no line of the document.
  if (placed !== rows.length) return 'line_rows';

  if (
    untaxed.some(
      ({ line, row }) =>
        row.taxable !== line.net ||
        row.tax !== 0 ||
        row.taxableBase !== line.netBase ||
        row.taxBase !== 0,
    )
  ) {
    return 'untaxed_row';
  }
  // Not of a credit note: `creditLine` rounds each row for itself and the closing credit takes
  // what is left, which may be a little above the closing net.
  if (
    kind === 'invoice' &&
    taxed.some(({ line, row }) => row.taxable > line.net || row.taxableBase > line.netBase)
  ) {
    return 'taxable_above_net';
  }
  const netBases = lines.map((l) => l.netBase);
  const taxBases = rows.map((r) => r.taxBase);
  if (
    differs(netBases, totals.netBase) ||
    differs(taxBases, totals.taxBase) ||
    differs([...netBases, ...taxBases], totals.totalBase)
  ) {
    return 'base_total';
  }
  return null;
}

export function assertProviderBalance(
  document: ProviderDocument<BalanceLine>,
  kind: BalanceKind,
): void {
  const problem = balanceProblem(document, kind);
  if (problem !== null) throw new RangeError(`tax balance: ${problem}`);
}
