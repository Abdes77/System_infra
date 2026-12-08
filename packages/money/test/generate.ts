// The generated conversion cases (design part 14, section 9): 2,000 cases from a seeded
// generator, the same on every run. Amounts cover every magnitude from 0 and ±1 up to ±(2^53 − 1);
// currency pairs come from fixed lists of 0, 2, 3 and 4 digit codes; rates have 1 to 12 integer
// and 0 to 12 fraction digits. Most rates are sized to the amount so the result stays a safe
// integer; the rest are free and often overflow, which `convertAmount` must refuse.

export const GENERATED_COUNT = 2000;
export const GENERATED_SEED = 140202;

export type GeneratedCase = { amount: number; from: string; to: string; rate: string };

const CODES_BY_DIGITS: Readonly<Record<number, readonly string[]>> = {
  0: ['JPY', 'KRW', 'ISK', 'CLP', 'VND'],
  2: ['USD', 'EUR', 'SEK', 'GBP', 'CHF'],
  3: ['KWD', 'BHD', 'JOD', 'OMR', 'TND'],
  4: ['CLF', 'UYW'],
};
const DIGIT_GROUPS = [0, 2, 3, 4];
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

  /** An integer with exactly `count` digits (1 to 16), at most 2^53 − 1. */
  const magnitude = (count: number): number => {
    const low = count === 1 ? 1 : 10 ** (count - 1);
    const high = Math.min(10 ** count - 1, MAX);
    // 53 random bits, so 16-digit amounts are spread evenly too.
    const unit = (below(2 ** 21) * 2 ** 32 + below(2 ** 32)) / 2 ** 53;
    return Math.min(high, low + Math.floor(unit * (high - low + 1)));
  };

  const cases: GeneratedCase[] = [];
  for (let i = 0; i < GENERATED_COUNT; i++) {
    const fromDigits = pick(DIGIT_GROUPS);
    const toDigits = pick(DIGIT_GROUPS);
    const from = pick(CODES_BY_DIGITS[fromDigits] as readonly string[]);
    const to = pick(CODES_BY_DIGITS[toDigits] as readonly string[]);

    let amount: number;
    let amountDigits: number;
    if (random() < 0.05) {
      amount = pick([0, 1, -1, MAX, -MAX]);
      amountDigits = String(Math.abs(amount)).length;
    } else {
      amountDigits = 1 + below(16);
      amount = magnitude(amountDigits) * (random() < 0.5 ? -1 : 1);
    }

    let rate: string;
    if (random() < 0.75) {
      // Sized: |amount| < 10^amountDigits and rate < 10^budget keep the result under 10^15.
      const budget = 15 - amountDigits - (toDigits - fromDigits);
      let integer: string;
      let leadingZeros = 0;
      if (budget >= 1) {
        const integerDigits = 1 + below(Math.min(12, budget));
        integer = integerDigits === 1 ? digit() : nonZeroDigit() + digits(integerDigits - 1);
      } else {
        integer = '0';
        leadingZeros = -budget;
      }
      let fraction: string;
      if (random() < 0.2) {
        // Short fractions ending in 5 give exact halves.
        fraction = `${'0'.repeat(leadingZeros)}${digits(below(2))}5`;
      } else {
        const rest = below(13 - leadingZeros);
        fraction = '0'.repeat(leadingZeros) + (rest > 0 ? nonZeroDigit() + digits(rest - 1) : '');
      }
      if (integer === '0' && !/[1-9]/.test(fraction)) fraction = `${fraction}1`;
      rate = fraction === '' ? integer : `${integer}.${fraction}`;
    } else {
      // Free: any shape the pattern allows, leading and trailing zeros included.
      const integer = digits(1 + below(12));
      const fractionDigits = below(13);
      let fraction = digits(fractionDigits);
      if (!/[1-9]/.test(integer + fraction)) {
        fraction = fractionDigits === 0 ? '' : `${fraction.slice(0, -1)}7`;
      }
      rate =
        fraction === ''
          ? /[1-9]/.test(integer)
            ? integer
            : `${integer.slice(0, -1)}3`
          : `${integer}.${fraction}`;
    }
    cases.push({ amount, from, to, rate });
  }
  return cases;
}
