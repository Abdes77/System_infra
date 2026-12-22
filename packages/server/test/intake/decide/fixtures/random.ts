// Seeded numbers for the made-up books and the shuffles: the same seed gives the same test.

/** mulberry32 (public domain, as packages/ledger/test/helpers/random.ts has it): in [0, 1). */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An integer from `min` to `max`, both included. */
export function int(next: () => number, min: number, max: number): number {
  return min + Math.floor(next() * (max - min + 1));
}

/** One item of a non-empty list. */
export function pick<T>(next: () => number, list: readonly T[]): T {
  return list[int(next, 0, list.length - 1)] as T;
}

/** A new list with the same items in another order (Fisher and Yates). */
export function shuffle<T>(next: () => number, list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = int(next, 0, i);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}
