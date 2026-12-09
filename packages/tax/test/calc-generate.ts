// The generated calculation cases (design part 15, section 9, KT1): 5,000 documents from a seeded
// generator, the same on every run. Each has 1 to 12 lines with quantities of 0 to 6 decimals on
// both signs, unit prices across every magnitude, discounts of 0 to 4 decimals and rates from the
// fixed list or random ones with up to 4 decimals (trailing zeros included). Most documents are
// sized so that no net, row or total leaves the safe integers; the rest are built to overflow or
// to carry a quantity, discount or rate that is too precise, which `calculateDocument` must refuse.

export const GENERATED_COUNT = 5000;
export const GENERATED_SEED = 150401;

export type GeneratedLine = {
  quantity: number;
  unitPrice: number;
  discountPercent?: number | null;
  category: string;
  rate: string;
};

export type GeneratedCase = { lines: GeneratedLine[] };

const CATEGORIES = ['S', 'Z', 'E', 'AE', 'K', 'G', 'O', 'L', 'M'];
const LISTED_RATES = ['25', '12', '6', '25.5', '0', '7.25'];
const MAX = Number.MAX_SAFE_INTEGER;

/** mulberry32: a 32-bit seeded generator returning numbers in [0, 1). */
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

export function generateCases(): GeneratedCase[] {
  const random = mulberry32(GENERATED_SEED);
  const below = (count: number): number => Math.floor(random() * count);
  const pick = <T>(list: readonly T[]): T => list[below(list.length)] as T;
  const digit = (): string => String(below(10));
  const nonZeroDigit = (): string => String(1 + below(9));
  const digits = (count: number): string => Array.from({ length: count }, digit).join('');
  const sign = (): number => (random() < 0.3 ? -1 : 1);

  /** An integer with at most `count` digits (0 to 16), at most 2^53 − 1. */
  const upTo = (count: number): number => {
    if (count <= 0) return 0;
    const high = Math.min(10 ** count - 1, MAX);
    // 53 random bits, so 16-digit numbers are spread evenly too.
    const unit = (below(2 ** 21) * 2 ** 32 + below(2 ** 32)) / 2 ** 53;
    return Math.min(high, Math.floor(unit * (high + 1)));
  };

  /** A decimal number with `integerDigits` integer digits and `fractionDigits` decimals. */
  const decimal = (integerDigits: number, fractionDigits: number): number => {
    const integer = integerDigits === 0 ? '0' : nonZeroDigit() + digits(integerDigits - 1);
    const fraction = fractionDigits === 0 ? '' : digits(fractionDigits - 1) + nonZeroDigit();
    return Number(fraction === '' ? integer : `${integer}.${fraction}`);
  };

  /** A rate from the list or a random one: 0 to 99 with up to 4 decimals, or 100. */
  const rate = (): string => {
    const roll = random();
    if (roll < 0.5) return pick(LISTED_RATES);
    if (roll < 0.55) return pick(['100', '25.00', '6.0', '7.2500', '012']);
    const fractionDigits = below(5);
    const integer = String(below(100));
    return fractionDigits === 0 ? integer : `${integer}.${digits(fractionDigits)}`;
  };

  /** A discount: absent, null, 0, 100 or 0 to 99 with up to 4 decimals. */
  const discount = (): number | null | undefined => {
    const roll = random();
    if (roll < 0.35) return undefined;
    if (roll < 0.4) return null;
    if (roll < 0.45) return pick([0, 100, 50, 0.0005, 99.9999]);
    return decimal(below(3), below(5));
  };

  /**
   * A line whose net stays below 10^14: a quantity with `q` integer digits and a price with at
   * most 14 − q digits. Twelve such lines, their tax and the total stay below 2^53.
   */
  const sizedLine = (): GeneratedLine => {
    const quantityDigits = below(7);
    const quantity = random() < 0.05 ? 0 : sign() * decimal(quantityDigits, below(7));
    const unitPrice = sign() * upTo(1 + below(14 - quantityDigits));
    const line: GeneratedLine = { quantity, unitPrice, category: pick(CATEGORIES), rate: rate() };
    const d = discount();
    if (d !== undefined) line.discountPercent = d;
    return line;
  };

  /** A line built to fail: an overflow or a field that is too precise. */
  const failingLine = (): GeneratedLine => {
    const line = sizedLine();
    const kind = below(5);
    if (kind === 0) {
      // A price near the limit times a quantity above 1 overflows the net.
      line.quantity = sign() * decimal(1 + below(4), below(7));
      if (Math.abs(line.quantity) < 2) line.quantity = line.quantity < 0 ? -2 : 2;
      line.unitPrice = sign() * (MAX - upTo(15));
      line.discountPercent = null;
    } else if (kind === 1) {
      // A safe net above 2^53 − 10^15 at 100 %: with its tax the total leaves the safe integers
      // whatever the other lines (at most 11 × 10^14) add or take away.
      line.quantity = 1;
      line.unitPrice = MAX - upTo(15);
      line.discountPercent = null;
      line.category = 'S';
      line.rate = '100';
    } else if (kind === 2) {
      line.quantity = sign() * decimal(below(4), 7 + below(3));
    } else if (kind === 3) {
      line.discountPercent = decimal(below(3), 5 + below(2));
    } else {
      line.rate = `${below(100)}.${digits(4)}${nonZeroDigit()}`;
    }
    return line;
  };

  const cases: GeneratedCase[] = [];
  for (let i = 0; i < GENERATED_COUNT; i++) {
    const count = 1 + below(12);
    const lines = Array.from({ length: count }, sizedLine);
    if (random() < 0.12) {
      lines[below(count)] = failingLine();
      if (random() < 0.5) lines[below(count)] = failingLine();
    }
    cases.push({ lines });
  }
  return cases;
}
