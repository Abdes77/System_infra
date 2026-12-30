// The tax of a credit of part of a line, row by row (T15US02). Pure. However a line is split
// into credits, the last one takes what is left, so the net, the tax and every row end at 0 and
// nothing goes below 0. Amounts are integers in minor units, 0 or more; a line below 0 (only a
// line without tax can be, `planUsTax`) is credited with amounts of 0 or less, by the same rules.
import { reversedLineTax } from '../../adapters/tax-provider.ts';

export interface CreditRow {
  key: string;
  taxable: number;
  tax: number;
}

export interface CreditInput {
  /** the line as posted */
  net: number;
  tax: number;
  rows: readonly CreditRow[];
  /** all posted credits of the line together */
  credited: { net: number; tax: number; rows: readonly CreditRow[] };
  /** the net credited now, with the sign of the line's net */
  amount: number;
}

export type CreditResult =
  | { ok: true; tax: number; rows: CreditRow[] }
  | { ok: false; code: 'credit_exceeds_line' };

/** The same row on the other side of 0 (`0 - x`, so that 0 stays 0 and never becomes -0). */
const mirrored = (row: CreditRow): CreditRow => ({
  key: row.key,
  taxable: 0 - row.taxable,
  tax: 0 - row.tax,
});

export function creditLine({ net, tax, rows, credited, amount }: CreditInput): CreditResult {
  if (net < 0) {
    const result = creditLine({
      net: 0 - net,
      tax: 0 - tax,
      rows: rows.map(mirrored),
      credited: {
        net: 0 - credited.net,
        tax: 0 - credited.tax,
        rows: credited.rows.map(mirrored),
      },
      amount: 0 - amount,
    });
    return result.ok ? { ok: true, tax: 0 - result.tax, rows: result.rows.map(mirrored) } : result;
  }
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new RangeError('creditLine: the amount must be a whole number of minor units, 0 or more');
  }
  const open = net - credited.net;
  if (amount > open) return { ok: false, code: 'credit_exceeds_line' };
  if (amount === 0 || net === 0) {
    return { ok: true, tax: 0, rows: rows.map((r) => ({ key: r.key, taxable: 0, tax: 0 })) };
  }

  const left = rows.map((row) => {
    let { taxable, tax: rowTax } = row;
    for (const c of credited.rows) {
      if (c.key !== row.key) continue;
      taxable -= c.taxable;
      rowTax -= c.tax;
    }
    return { key: row.key, row, taxable: Math.max(0, taxable), tax: Math.max(0, rowTax) };
  });

  // The closing credit: exactly what is left, no rounding.
  if (amount === open) {
    const closing = left.map((l) => ({ key: l.key, taxable: l.taxable, tax: l.tax }));
    return { ok: true, tax: closing.reduce((sum, r) => sum + r.tax, 0), rows: closing };
  }

  const aim = Math.min(reversedLineTax(tax, amount, net), tax - credited.tax);
  const shares = left.map((l) => {
    const product = BigInt(l.row.tax) * BigInt(amount);
    return {
      ...l,
      share: Math.min(Number(product / BigInt(net)), l.tax),
      remainder: product % BigInt(net),
    };
  });
  let lacking = aim - shares.reduce((sum, s) => sum + s.share, 0);
  const order = [...shares].sort((a, b) => {
    if (a.remainder !== b.remainder) return a.remainder > b.remainder ? -1 : 1;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
  while (lacking > 0 && order.some((s) => s.share < s.tax)) {
    for (const s of order) {
      if (lacking === 0) break;
      if (s.share >= s.tax) continue;
      s.share += 1;
      lacking -= 1;
    }
  }

  const out = shares.map((s) => ({
    key: s.key,
    taxable:
      s.row.taxable === 0 ? 0 : Math.min(reversedLineTax(s.row.taxable, amount, net), s.taxable),
    tax: s.share,
  }));
  return { ok: true, tax: out.reduce((sum, r) => sum + r.tax, 0), rows: out };
}

/**
 * What to reverse at the provider. `invoice` holds the lines of the recorded transaction (the
 * provider lines), `credited` what earlier posted credit notes took of each; `parts` is what
 * this credit note takes, by the original line id (other lines are not in the transaction).
 * Null for a full reversal: nothing credited before and every line credited whole now. Without
 * lines there is nothing to reverse: an empty list, never a full reversal.
 */
export function reversalOf(
  parts: readonly { lineId: string; amount: number }[],
  invoice: readonly { lineId: string; net: number; credited: number }[],
): { reference: string; amount: number }[] | null {
  const now = new Map<string, number>();
  for (const part of parts) now.set(part.lineId, (now.get(part.lineId) ?? 0) + part.amount);
  const whole = invoice.every(
    (line) => line.credited === 0 && (now.get(line.lineId) ?? 0) === line.net,
  );
  if (whole && invoice.length > 0) return null;
  return invoice.flatMap((line) => {
    const amount = now.get(line.lineId) ?? 0;
    return amount === 0 ? [] : [{ reference: line.lineId, amount }];
  });
}
