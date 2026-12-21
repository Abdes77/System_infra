// @vitest-environment node
// KP1 (design part 17, section 9): 3,000 generated sequences of receipts, reversals, invoices and
// credits on one order line, run through the package and through the exact-fraction reference in
// lockstep, agree at every step; the generator reaches every rule (the count minima); and four
// planted faults are each caught on the first 500 sequences.
import { describe, expect, it } from 'vitest';
import {
  checkReceipt,
  checkReceiptReversal,
  type GrniInput,
  grniClearing,
  invoiceStateOf,
  type LineQty,
  type MatchInput,
  matchLine,
  openQuantity,
  receiptStateOf,
  toInvoice,
} from '../src/index.ts';
import { type PurchasingRules, runSequences } from './sequence-compare.ts';
import { generateSequences, SEQUENCE_COUNT, SEQUENCE_SEED } from './sequence-generate.ts';

const PACKAGE: PurchasingRules = {
  checkReceipt,
  checkReceiptReversal,
  matchLine,
  grniClearing,
  openQuantity,
  toInvoice,
  receiptStateOf,
  invoiceStateOf,
};

const SEQUENCES = generateSequences();
const BATCH = 300;

function text(value: unknown): string {
  return JSON.stringify(value, (_key, x: unknown) => (typeof x === 'bigint' ? `${x}n` : x));
}

const MINIMA: Record<string, number> = {
  three_way: 1000,
  two_way: 1000,
  stock: 1000,
  non_stock: 600,
  receipt: 5000,
  invoice: 5000,
  credit: 1000,
  reversal: 300,
  over_receipt: 100,
  not_received: 100,
  issue_quantity: 100,
  issue_price: 100,
  reaveraged: 50,
  quantity_positive: 30,
  already_invoiced: 30,
  credit_clamped: 30,
  cleared_in_full: 300,
  half_tie: 10,
};

describe('KP1: generated sequences against the exact-fraction reference', () => {
  it('generates 3,000 sequences, the same on every call', () => {
    expect(typeof SEQUENCE_SEED).toBe('number');
    expect(SEQUENCE_COUNT).toBe(3000);
    expect(SEQUENCES).toHaveLength(3000);
    expect(text(generateSequences())).toBe(text(SEQUENCES));
    for (const s of SEQUENCES) {
      expect(s.ops.length).toBeGreaterThanOrEqual(1);
      expect(s.ops.length).toBeLessThanOrEqual(24);
    }
  });

  for (let first = 0; first < SEQUENCE_COUNT; first += BATCH) {
    it(`sequences ${first} to ${first + BATCH - 1} agree at every step`, () => {
      const result = runSequences(PACKAGE, SEQUENCES.slice(first, first + BATCH), first);
      expect(result.sequences).toBe(BATCH);
      expect(result.mismatches).toEqual([]);
    });
  }

  it('reaches every rule: the count minima and at least 20,000 steps', () => {
    const result = runSequences(PACKAGE, SEQUENCES);
    expect(result.mismatches).toEqual([]);
    expect(result.steps).toBeGreaterThanOrEqual(20_000);
    for (const [key, minimum] of Object.entries(MINIMA)) {
      expect(result.counts[key] ?? 0, key).toBeGreaterThanOrEqual(minimum);
    }
  });
});

describe('KP1: the harness finds a planted fault in the first 500 sequences', () => {
  const FIRST = SEQUENCES.slice(0, 500);

  const truncated = (i: GrniInput) => {
    const after = i.invoicedBefore + i.qty;
    let clearedAfter: bigint;
    if (after === 0n) clearedAfter = 0n;
    else if (after === i.receivedQty) clearedAfter = i.receivedValue;
    else clearedAfter = (after * i.receivedValue) / i.receivedQty;
    const grni = clearedAfter - i.clearedBefore;
    return { clearedAfter, grni, variance: i.netBase - grni };
  };

  const planted: Record<string, PurchasingRules> = {
    'GRNI rounded toward zero': { ...PACKAGE, grniClearing: truncated },
    'the price issue dropped': {
      ...PACKAGE,
      matchLine: (m: MatchInput) => {
        const r = matchLine(m);
        return r.ok && r.issue === 'price' ? { ...r, issue: null } : r;
      },
    },
    'an over-receipt accepted': {
      ...PACKAGE,
      checkReceipt: (l: LineQty, qty: bigint) => {
        const r = checkReceipt(l, qty);
        if (r.ok || r.code !== 'over_receipt') return r;
        return { ok: true, after: { ...l, received: l.received + qty } };
      },
    },
    'a credit not clamped at 0': {
      ...PACKAGE,
      matchLine: (m: MatchInput) => {
        const r = matchLine(m);
        if (!r.ok || m.qty >= 0n || m.line.invoiced + m.qty >= 0n) return r;
        return { ...r, after: { ...r.after, invoiced: m.line.invoiced + m.qty } };
      },
    },
  };

  for (const [name, impl] of Object.entries(planted)) {
    it(`finds ${name}`, () => {
      expect(runSequences(impl, FIRST).mismatches.length).toBeGreaterThan(0);
    });
  }

  it('finds nothing in the package itself on the same sequences', () => {
    expect(runSequences(PACKAGE, FIRST).mismatches).toEqual([]);
  });
});
