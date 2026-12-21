// Purchase VAT per tax code and its reconciliation with the VAT the supplier stated (design part 17,
// D17, section 4.1 rule 5). Everything is `bigint` minor units; rates are decimal strings.
import { applyPercent, PurchaseMathError, parsePercent } from './math.ts';
import type { PurchaseCode, PurchaseKind } from './tax.ts';

/** One invoice line: its net in minor units, its determined code and self-assessed rate. */
export interface PurchaseCalcLine {
  net: bigint;
  code: PurchaseCode;
  selfRate: string | null;
}

/** The lines of one tax code: `tax` is the supplier's VAT, `selfTax` the self-assessed VAT. */
export interface PurchaseRow {
  codeId: string;
  code: string;
  category: string;
  rate: string;
  kind: PurchaseKind | null;
  selfRate: string | null;
  taxable: bigint;
  tax: bigint;
  selfTax: bigint;
}

/** The rows ordered by code, then by code id; `total = netTotal + taxTotal`. */
export interface PurchaseCalculation {
  rows: PurchaseRow[];
  netTotal: bigint;
  taxTotal: bigint;
  selfTaxTotal: bigint;
  total: bigint;
}

function abs(x: bigint): bigint {
  return x < 0n ? -x : x;
}

function copyCalculation(c: PurchaseCalculation): PurchaseCalculation {
  return {
    rows: c.rows.map((r) => ({ ...r })),
    netTotal: c.netTotal,
    taxTotal: c.taxTotal,
    selfTaxTotal: c.selfTaxTotal,
    total: c.total,
  };
}

/**
 * Sums `lines` per code id (D17): one row per id, its fields from the first line of that id; a later
 * line of the same id with another `selfRate` is `out_of_range`. A domestic code (`kind` null) gets
 * `tax = applyPercent(taxable, rate)` and `selfTax = 0`; a self-assessed code gets `tax = 0` and
 * `selfTax = applyPercent(taxable, selfRate)`, where a `null` `selfRate` is `not_a_number`. Every
 * row's `rate` must be a valid percentage. Rows are ordered by `code`, then `codeId`, by plain code
 * unit comparison. Self-assessed VAT is not owed to the supplier, so `total = netTotal + taxTotal`.
 */
export function calculatePurchase(lines: readonly PurchaseCalcLine[]): PurchaseCalculation {
  const byId = new Map<string, { first: PurchaseCalcLine; taxable: bigint }>();
  for (const line of lines) {
    const seen = byId.get(line.code.id);
    if (seen === undefined) {
      byId.set(line.code.id, { first: line, taxable: line.net });
    } else {
      if (seen.first.selfRate !== line.selfRate) throw new PurchaseMathError('out_of_range');
      seen.taxable += line.net;
    }
  }
  const rows: PurchaseRow[] = [];
  for (const { first, taxable } of byId.values()) {
    const code = first.code;
    parsePercent(code.rate);
    let tax = 0n;
    let selfTax = 0n;
    if (code.kind === null) {
      tax = applyPercent(taxable, code.rate);
    } else {
      if (first.selfRate === null) throw new PurchaseMathError('not_a_number');
      selfTax = applyPercent(taxable, first.selfRate);
    }
    rows.push({
      codeId: code.id,
      code: code.code,
      category: code.category,
      rate: code.rate,
      kind: code.kind,
      selfRate: first.selfRate,
      taxable,
      tax,
      selfTax,
    });
  }
  rows.sort((a, b) => {
    if (a.code !== b.code) return a.code < b.code ? -1 : 1;
    if (a.codeId !== b.codeId) return a.codeId < b.codeId ? -1 : 1;
    return 0;
  });
  let netTotal = 0n;
  let taxTotal = 0n;
  let selfTaxTotal = 0n;
  for (const r of rows) {
    netTotal += r.taxable;
    taxTotal += r.tax;
    selfTaxTotal += r.selfTax;
  }
  return { rows, netTotal, taxTotal, selfTaxTotal, total: netTotal + taxTotal };
}

/**
 * Reconciles `c` with the VAT the supplier stated (D17, rule 5). `lineCount` must be a non-negative
 * integer (else `out_of_range`). A `difference = stated − taxTotal` of 0 is accepted (an equal copy).
 * Otherwise, when there is a domestic row (`kind` null) with a rate above 0 and `|difference| <=
 * max(1, lineCount)`, the difference is added to the domestic row with the largest absolute `tax`
 * (ties: the first in row order), and `taxTotal` and `total` follow; else `tax_mismatch`.
 */
export function applyStatedTax(
  c: PurchaseCalculation,
  stated: bigint,
  lineCount: number,
):
  | { ok: true; calc: PurchaseCalculation }
  | { ok: false; code: 'tax_mismatch'; difference: bigint } {
  if (!Number.isInteger(lineCount) || lineCount < 0) throw new PurchaseMathError('out_of_range');
  const difference = stated - c.taxTotal;
  if (difference === 0n) return { ok: true, calc: copyCalculation(c) };
  const tolerance = BigInt(Math.max(1, lineCount));
  let best = -1;
  if (abs(difference) <= tolerance) {
    c.rows.forEach((r, index) => {
      if (r.kind !== null || parsePercent(r.rate) <= 0n) return;
      if (best === -1 || abs(r.tax) > abs((c.rows[best] as PurchaseRow).tax)) best = index;
    });
  }
  if (best === -1) return { ok: false, code: 'tax_mismatch', difference };
  const calc = copyCalculation(c);
  const row = calc.rows[best] as PurchaseRow;
  row.tax += difference;
  calc.taxTotal += difference;
  calc.total += difference;
  return { ok: true, calc };
}

/**
 * A new array of `parts` in which `target − Σ parts` is added to the part with the largest absolute
 * value (ties: the first). `[]` with target 0 is `[]`; `[]` with any other target is `out_of_range`.
 */
export function allocate(parts: readonly bigint[], target: bigint): bigint[] {
  const result = [...parts];
  let sum = 0n;
  for (const p of parts) sum += p;
  const difference = target - sum;
  if (result.length === 0) {
    if (difference !== 0n) throw new PurchaseMathError('out_of_range');
    return result;
  }
  let best = 0;
  for (let index = 1; index < result.length; index += 1) {
    if (abs(result[index] as bigint) > abs(result[best] as bigint)) best = index;
  }
  result[best] = (result[best] as bigint) + difference;
  return result;
}
