// The seeded generator behind every generated input of this package: the `mulberry32` of
// `packages/tax/test/calc-generate.ts` with helpers. Inputs must be the same on every machine, so it
// uses only + − × ÷ %, `Math.floor`, `Math.imul` and bit operations on whole numbers.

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

export interface Random {
  /** A whole number from 0 to `count` − 1, for a `count` up to 2^53. */
  below(count: number): number;
  /** A whole number from `min` to `max`, both included. */
  between(min: number, max: number): number;
  /** True in `percent` of 100 calls. */
  chance(percent: number): boolean;
  pick<T>(list: readonly T[]): T;
  /** The members of `list` in another order, as a new array. */
  shuffle<T>(list: readonly T[]): T[];
  /** A whole number of 1 to `digits` digits (at most 15), each length equally likely; never 0. */
  size(digits: number): number;
}

/** The same numbers for the same `seed`, in the order of the calls. */
export function seeded(seed: number): Random {
  const next = mulberry32(seed);
  const below = (count: number): number => {
    // 53 bits from two draws, exact: 21 high ones and 32 low ones.
    const high = Math.floor(next() * 2097152);
    return (high * 4294967296 + next() * 4294967296) % count;
  };
  const between = (min: number, max: number): number => min + below(max - min + 1);
  return {
    below,
    between,
    chance: (percent) => below(100) < percent,
    pick: <T>(list: readonly T[]): T => list[below(list.length)] as T,
    shuffle: <T>(list: readonly T[]): T[] => {
      const out = [...list];
      for (let i = out.length - 1; i > 0; i -= 1) {
        const j = below(i + 1);
        const moved = out[i] as T;
        out[i] = out[j] as T;
        out[j] = moved;
      }
      return out;
    },
    size: (digits) => {
      let low = 1;
      for (let more = below(digits); more > 0; more -= 1) low *= 10;
      return between(low, low * 10 - 1);
    },
  };
}
