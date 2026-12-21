// @vitest-environment node
// Generated invoices against the exact-fraction reference (KP1 for the VAT arithmetic, design part
// 17, section 4.1 rule 5 and D17): seeded, 2,000 invoices of 1 to 12 lines with nets of either
// sign, domestic and self-assessed codes and rates with up to four decimals. `calculatePurchase`,
// `applyStatedTax` and `allocate` are checked against values computed with `Frac` from
// `./fraction.ts`, which shares nothing with `src`.
import { describe, expect, it } from 'vitest';
import {
  allocate,
  applyStatedTax,
  calculatePurchase,
  PURCHASE_KINDS,
  type PurchaseCalcLine,
  type PurchaseCalculation,
  type PurchaseCode,
  type PurchaseRow,
} from '../src/index.ts';
import { Frac } from './fraction.ts';

export const INVOICE_COUNT = 2000;
export const INVOICE_SEED = 0x17_07_2026;

/** mulberry32: a 32-bit seeded generator returning numbers in [0, 1) (from @erp/tax's tests). */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Random = () => number;

function int(random: Random, min: number, max: number): number {
  return min + Math.floor(random() * (max - min + 1));
}

function pick<T>(random: Random, items: readonly T[]): T {
  return items[int(random, 0, items.length - 1)] as T;
}

/** A random bigint of up to `digits` decimal digits, either sign. */
function signedBig(random: Random, digits: number): bigint {
  let text = '';
  const n = int(random, 1, digits);
  for (let k = 0; k < n; k += 1) text += String(int(random, 0, 9));
  const value = BigInt(text);
  return random() < 0.5 ? -value : value;
}

/** A rate from 0 to 100 with up to four decimals (trailing zeros sometimes kept). */
function rate(random: Random): string {
  const r = random();
  if (r < 0.05) return '0';
  if (r < 0.08) return '100';
  const whole = String(int(random, 0, 99));
  const decimals = int(random, 0, 4);
  if (decimals === 0) return whole;
  let fraction = '';
  for (let k = 0; k < decimals; k += 1) fraction += String(int(random, 0, 9));
  return `${whole}.${fraction}`;
}

function net(random: Random): bigint {
  const r = random();
  if (r < 0.6) return signedBig(random, 5);
  if (r < 0.95) return signedBig(random, 10);
  return signedBig(random, 24); // beyond 2^64
}

interface Invoice {
  lines: PurchaseCalcLine[];
  lineCount: number;
}

const CODE_TEXTS = ['S25', 'S12', 'S6', 'A', 'PEG', 'z'];

function generateInvoice(random: Random, index: number): Invoice {
  const codes: { code: PurchaseCode; selfRate: string | null }[] = [];
  const codeCount = int(random, 1, 5);
  for (let k = 0; k < codeCount; k += 1) {
    const self = random() < 0.35;
    const code: PurchaseCode = {
      id: `i${index}c${int(random, 0, 9)}${k}`,
      code: pick(random, CODE_TEXTS),
      category: self ? 'AE' : 'S',
      rateClass: 'standard',
      rate: self ? '0' : rate(random),
      kind: self ? pick(random, PURCHASE_KINDS) : null,
    };
    codes.push({ code, selfRate: self ? rate(random) : null });
  }
  const lines: PurchaseCalcLine[] = [];
  const lineTotal = int(random, 1, 12);
  if (lineTotal >= 2 && codes.length >= 2 && random() < 0.15) {
    // A forced tie: two domestic codes of one rate with nets of equal size, large enough to lead.
    const shared = rate(random);
    const a = codes[0] as { code: PurchaseCode; selfRate: string | null };
    const b = codes[1] as { code: PurchaseCode; selfRate: string | null };
    for (const c of [a, b]) {
      c.code = { ...c.code, category: 'S', rate: shared, kind: null };
      c.selfRate = null;
    }
    const size = 10n ** 30n + BigInt(int(random, 0, 1000));
    lines.push({ net: random() < 0.5 ? size : -size, code: a.code, selfRate: null });
    lines.push({ net: random() < 0.5 ? size : -size, code: b.code, selfRate: null });
  }
  while (lines.length < lineTotal) {
    const c = pick(random, codes);
    lines.push({ net: net(random), code: c.code, selfRate: c.selfRate });
  }
  const r = random();
  const lineCount = r < 0.7 ? lines.length : r < 0.8 ? 0 : int(random, 0, 15);
  return { lines, lineCount };
}

/** `taxable × rate / 100`, rounded half away from zero, in exact fractions. */
function exactTax(taxable: bigint, rateText: string): bigint {
  return Frac.of(taxable).mul(Frac.fromDecimal(rateText)).div(Frac.of(100n)).roundHalfAway();
}

/** The reference calculation, independent of `src`. */
function referenceCalculation(lines: readonly PurchaseCalcLine[]): PurchaseCalculation {
  const byId = new Map<string, PurchaseRow>();
  for (const l of lines) {
    const seen = byId.get(l.code.id);
    if (seen) {
      seen.taxable += l.net;
      continue;
    }
    byId.set(l.code.id, {
      codeId: l.code.id,
      code: l.code.code,
      category: l.code.category,
      rate: l.code.rate,
      kind: l.code.kind,
      selfRate: l.selfRate,
      taxable: l.net,
      tax: 0n,
      selfTax: 0n,
    });
  }
  const rows = [...byId.values()];
  for (const r of rows) {
    if (r.kind === null) r.tax = exactTax(r.taxable, r.rate);
    else r.selfTax = exactTax(r.taxable, r.selfRate as string);
  }
  rows.sort((x, y) =>
    x.code !== y.code ? (x.code < y.code ? -1 : 1) : x.codeId < y.codeId ? -1 : 1,
  );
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

function abs(x: bigint): bigint {
  return x < 0n ? -x : x;
}

/** The index of the first part with the largest absolute value among `eligible`, or -1. */
function firstLargest(values: readonly bigint[], eligible: (index: number) => boolean): number {
  let best = -1;
  values.forEach((v, index) => {
    if (!eligible(index)) return;
    if (best === -1 || abs(v) > abs(values[best] as bigint)) best = index;
  });
  return best;
}

function text(value: unknown): string {
  return JSON.stringify(value, (_key, x: unknown) => (typeof x === 'bigint' ? `${x}n` : x));
}

describe('generated invoices against the exact-fraction reference', () => {
  it(`${INVOICE_COUNT} invoices: calculatePurchase, applyStatedTax and allocate`, () => {
    const random = mulberry32(INVOICE_SEED);
    const failures: string[] = [];
    const seen = { self: 0, negative: 0, accepted: 0, mismatch: 0, ties: 0, allocateTies: 0 };
    for (let index = 0; index < INVOICE_COUNT; index += 1) {
      const invoice = generateInvoice(random, index);
      const where = `invoice ${index}`;
      const calc = calculatePurchase(invoice.lines);
      const want = referenceCalculation(invoice.lines);
      if (text(calc) !== text(want)) failures.push(`${where}: calculatePurchase ${text(calc)}`);

      // One row per code id; Σ taxable = Σ line nets; total = netTotal + taxTotal.
      const ids = new Set(invoice.lines.map((l) => l.code.id));
      if (calc.rows.length !== ids.size || calc.rows.some((r) => !ids.has(r.codeId))) {
        failures.push(`${where}: rows are not one per code id`);
      }
      const sumNets = invoice.lines.reduce((t, l) => t + l.net, 0n);
      const sumTaxable = calc.rows.reduce((t, r) => t + r.taxable, 0n);
      if (sumTaxable !== sumNets || calc.netTotal !== sumNets) {
        failures.push(`${where}: Σ taxable ${sumTaxable} against Σ nets ${sumNets}`);
      }
      if (calc.total !== calc.netTotal + calc.taxTotal) failures.push(`${where}: total`);
      if (calc.rows.some((r) => r.kind !== null)) seen.self += 1;
      if (invoice.lines.some((l) => l.net < 0n)) seen.negative += 1;

      // applyStatedTax: accepted exactly within max(1, lineCount) when a domestic row with a rate
      // above 0 exists; only that row (largest absolute tax, first on ties) changes.
      const tolerance = BigInt(Math.max(1, invoice.lineCount));
      const eligible = (k: number): boolean => {
        const r = want.rows[k] as PurchaseRow;
        return r.kind === null && Frac.fromDecimal(r.rate).cmp(Frac.of(0n)) > 0;
      };
      const taxes = want.rows.map((r) => r.tax);
      const target = firstLargest(taxes, eligible);
      if (target !== -1) {
        const top = abs(taxes[target] as bigint);
        if (taxes.some((t, k) => k !== target && eligible(k) && abs(t) === top)) seen.ties += 1;
      }
      const span = Number(tolerance) + 3;
      const differences = [0n, 1n, -1n, tolerance, -tolerance, tolerance + 1n, -(tolerance + 1n)];
      differences.push(BigInt(int(random, -span, span)));
      for (const d of differences) {
        const stated = want.taxTotal + d;
        const got = applyStatedTax(calc, stated, invoice.lineCount);
        let expected: unknown;
        if (d === 0n) expected = { ok: true, calc: want };
        else if (abs(d) <= tolerance && target !== -1) {
          const rows = want.rows.map((r, k) => (k === target ? { ...r, tax: r.tax + d } : r));
          expected = {
            ok: true,
            calc: { ...want, rows, taxTotal: want.taxTotal + d, total: want.total + d },
          };
          seen.accepted += 1;
        } else {
          expected = { ok: false, code: 'tax_mismatch', difference: d };
          seen.mismatch += 1;
        }
        if (text(got) !== text(expected)) {
          failures.push(`${where}: applyStatedTax d ${d}, lineCount ${invoice.lineCount}`);
        }
      }
      if (text(calc) !== text(want)) failures.push(`${where}: applyStatedTax changed its input`);

      // allocate: the sum is exactly the target; only the first largest absolute part changes.
      const parts =
        random() < 0.5
          ? taxes
          : Array.from({ length: int(random, 1, 8) }, () => BigInt(int(random, -5, 5)));
      const partsSum = parts.reduce((t, p) => t + p, 0n);
      const goal =
        partsSum + (random() < 0.9 ? BigInt(int(random, -50, 50)) : signedBig(random, 22));
      const allocated = allocate(parts, goal);
      const largest = firstLargest(parts, () => true);
      const top = abs(parts[largest] as bigint);
      if (parts.some((p, k) => k !== largest && abs(p) === top)) seen.allocateTies += 1;
      const allocatedSum = allocated.reduce((t, p) => t + p, 0n);
      if (allocatedSum !== goal) failures.push(`${where}: allocate sums to ${allocatedSum}`);
      const wantParts = parts.map((p, k) => (k === largest ? p + (goal - partsSum) : p));
      if (text(allocated) !== text(wantParts))
        failures.push(`${where}: allocate ${text(allocated)}`);
    }
    expect(failures.slice(0, 10)).toEqual([]);
    // The generator reached every corner the check is about.
    expect(seen.self).toBeGreaterThan(100);
    expect(seen.negative).toBeGreaterThan(100);
    expect(seen.accepted).toBeGreaterThan(1000);
    expect(seen.mismatch).toBeGreaterThan(1000);
    expect(seen.ties).toBeGreaterThan(20);
    expect(seen.allocateTies).toBeGreaterThan(20);
  });
});
