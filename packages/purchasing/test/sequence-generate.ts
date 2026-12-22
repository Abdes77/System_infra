// The generated sequences of KP1 (design part 17, section 9): seeded, reproducible sequences of
// receipts, receipt reversals, invoice lines and credit lines on one order line, at random
// quantities, prices, discounts, tolerances and received values. It imports nothing from the
// package: the sequences are data, run by `sequence-compare.ts` through the package and through
// the reference in lockstep. Quantities are `bigint` scaled by 10^6, amounts minor units.

export const SEQUENCE_COUNT = 3000;
export const SEQUENCE_SEED = 0x17_06_2026;

type Policy = 'three_way' | 'two_way';

/** A quantity, or `{ rest: d }`: resolved by the runner at its step (see `sequence-compare.ts`). */
export type Qty = bigint | { rest: bigint };

export type Op =
  | { kind: 'receipt'; qty: Qty; value: bigint }
  | { kind: 'reversal'; pick: number }
  | {
      kind: 'invoice' | 'credit';
      qty: Qty;
      unitPrice: bigint;
      discount: string | null;
      netBase: bigint;
    };

export interface Sequence {
  policy: Policy;
  stock: boolean;
  ordered: bigint;
  cancelled: bigint;
  orderUnitPrice: bigint;
  orderDiscount: string | null;
  quantityTolerance: string;
  priceTolerance: string;
  ops: Op[];
}

const SCALE = 1_000_000n;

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

/** A percentage as its value × 10^4 (generator-side, for the boundary prices only). */
function percentTimes10k(text: string): bigint {
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole as string) * 10_000n + BigInt(fraction.padEnd(4, '0'));
}

export function generateSequences(): Sequence[] {
  const random = mulberry32(SEQUENCE_SEED);
  const below = (count: number): number => Math.floor(random() * count);
  const chance = (p: number): boolean => random() < p;
  const between = (lo: number, hi: number): number => lo + below(hi - lo + 1);
  const bigBetween = (lo: number, hi: number): bigint => BigInt(between(lo, hi));
  const pick = <T>(list: readonly T[]): T => list[below(list.length)] as T;

  /** A whole part up to `maxWhole` and 0 to 6 decimals, scaled by 10^6. */
  const quantity = (maxWhole: number): bigint => {
    const decimals = below(7);
    const whole = bigBetween(0, maxWhole) * SCALE;
    if (decimals === 0) return whole;
    const step = 10n ** BigInt(6 - decimals);
    return whole + bigBetween(0, 10 ** decimals - 1) * step;
  };

  /** A percentage text from 0 to `maxWhole` with 0 to 4 decimals. */
  const percentText = (maxWhole: number): string => {
    const whole = between(0, maxWhole);
    const decimals = below(5);
    if (decimals === 0) return `${whole}`;
    return `${whole}.${`${below(10 ** decimals)}`.padStart(decimals, '0')}`;
  };

  const discount = (): string | null => {
    const r = random();
    if (r < 0.25) return null;
    if (r < 0.5) return '0';
    if (r < 0.55) return '100';
    return percentText(60);
  };

  const tolerance = (): string => {
    const r = random();
    if (r < 0.4) return '0';
    if (r < 0.47) return '100';
    if (r < 0.6) return `${pick([1, 2, 5, 10, 20, 25, 50])}`;
    return percentText(30);
  };

  const rest = (): Qty => ({ rest: bigBetween(-2, 2) });

  /** A share of `ordered` from 0.1 % to 60 %, at least one 10^-6. */
  const share = (ordered: bigint): bigint => {
    const q = (ordered * bigBetween(1, 600)) / 1000n;
    return q > 0n ? q : 1n;
  };

  /** `qty × price × factor` in minor units, `factor` 0 to 3 (an estimate for `rest`). */
  const receiptValue = (qty: bigint, price: bigint): bigint => {
    if (chance(0.05)) return 0n;
    const base = (qty * price) / SCALE;
    return (base * bigBetween(0, 3000)) / 1000n + bigBetween(0, 9);
  };

  /** An invoice unit price: the order's, near it, exactly at a tolerance edge or anything. */
  const invoicePrice = (s: Sequence): { unitPrice: bigint; discount: string | null } => {
    const r = random();
    if (r < 0.4) return { unitPrice: s.orderUnitPrice, discount: s.orderDiscount };
    if (r < 0.6) {
      // At the price tolerance edge, above or below, then −1, 0 or +1 minor unit: the net prices
      // compare as the unit prices because both carry the order's discount.
      const tol = percentTimes10k(s.priceTolerance);
      const sign = chance(0.5) ? 1n : -1n;
      const edge = (s.orderUnitPrice * (1_000_000n + sign * tol)) / 1_000_000n;
      const p = edge + bigBetween(-1, 1);
      return { unitPrice: p < 0n ? 0n : p, discount: s.orderDiscount };
    }
    if (r < 0.8) {
      const p = (s.orderUnitPrice * bigBetween(700, 1300)) / 1000n;
      return { unitPrice: p, discount: chance(0.5) ? s.orderDiscount : discount() };
    }
    return { unitPrice: bigBetween(0, 120_000), discount: discount() };
  };

  const regular = (): Sequence => {
    const ordered = (() => {
      const q = quantity(chance(0.2) ? 5 : 400);
      return q > 0n ? q : bigBetween(1, 999_999);
    })();
    const r = random();
    const cancelled = r < 0.7 ? 0n : r < 0.97 ? (ordered * bigBetween(0, 900)) / 1000n : ordered;
    const p = random();
    const orderUnitPrice =
      p < 0.05 ? 0n : p < 0.35 ? bigBetween(1, 1000) * 100n : bigBetween(1, 100_000);
    const s: Sequence = {
      policy: chance(0.5) ? 'three_way' : 'two_way',
      stock: chance(2 / 3),
      ordered,
      cancelled,
      orderUnitPrice,
      orderDiscount: discount(),
      quantityTolerance: tolerance(),
      priceTolerance: tolerance(),
      ops: [],
    };
    const count = between(1, 24);
    for (let k = 0; k < count; k += 1) {
      const kind = random();
      if (kind < 0.36) {
        const qr = random();
        const qty: Qty = qr < 0.3 ? rest() : qr < 0.33 ? -bigBetween(0, 2) * SCALE : share(ordered);
        const estimate = typeof qty === 'bigint' && qty > 0n ? qty : ordered / 2n;
        s.ops.push({ kind: 'receipt', qty, value: receiptValue(estimate, orderUnitPrice) });
      } else if (kind < 0.51) {
        s.ops.push({ kind: 'reversal', pick: below(1000) });
      } else {
        const credit = kind >= 0.85;
        const qr = random();
        let qty: Qty;
        if (credit) qty = qr < 0.4 ? rest() : -share(ordered);
        else qty = qr < 0.35 ? rest() : qr < 0.38 ? 0n : share(ordered);
        const price = invoicePrice(s);
        const span = (ordered * orderUnitPrice) / SCALE + 100n;
        const netBase = (span * bigBetween(-1000, 1000)) / 1000n;
        s.ops.push({ kind: credit ? 'credit' : 'invoice', qty, ...price, netBase });
      }
    }
    return s;
  };

  /** Whole units, small numbers: ties and boundaries. */
  const small = (): Sequence => {
    const orderedUnits = between(1, 12);
    const s: Sequence = {
      policy: chance(0.5) ? 'three_way' : 'two_way',
      stock: chance(2 / 3),
      ordered: BigInt(orderedUnits) * SCALE,
      cancelled: chance(0.7) ? 0n : bigBetween(0, orderedUnits) * SCALE,
      orderUnitPrice: bigBetween(0, 20),
      orderDiscount: pick([null, '0', '10', '25', '50', '100']),
      quantityTolerance: pick(['0', '0', '10', '25', '50', '100']),
      priceTolerance: pick(['0', '0', '5', '10', '25', '50', '100']),
      ops: [],
    };
    const smallRest = (): Qty => ({ rest: chance(0.8) ? 0n : pick([-1n, 1n, -2n, 2n]) });
    const count = between(1, 24);
    for (let k = 0; k < count; k += 1) {
      const kind = random();
      if (kind < 0.36) {
        const qr = random();
        const qty: Qty = qr < 0.4 ? smallRest() : qr < 0.43 ? 0n : bigBetween(1, 4) * SCALE;
        s.ops.push({ kind: 'receipt', qty, value: bigBetween(0, 15) });
      } else if (kind < 0.51) {
        s.ops.push({ kind: 'reversal', pick: below(1000) });
      } else {
        const credit = kind >= 0.85;
        const qr = random();
        let qty: Qty;
        if (credit) qty = qr < 0.4 ? smallRest() : -bigBetween(1, 4) * SCALE;
        else qty = qr < 0.4 ? smallRest() : bigBetween(0, 4) * SCALE;
        const same = chance(0.5);
        s.ops.push({
          kind: credit ? 'credit' : 'invoice',
          qty,
          unitPrice: same ? s.orderUnitPrice : bigBetween(0, 20),
          discount: same ? s.orderDiscount : pick([null, '0', '10', '25', '50', '100']),
          netBase: bigBetween(-30, 30),
        });
      }
    }
    return s;
  };

  const sequences: Sequence[] = [];
  for (let index = 0; index < SEQUENCE_COUNT; index += 1) {
    sequences.push(index % 10 === 9 ? small() : regular());
  }
  return sequences;
}
