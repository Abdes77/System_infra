// Chance for the generated cases of the tests: it depends on the seed alone (mulberry32). The
// generator of documents (`documents.ts`) keeps its own, which it does not hand out.
export function chance(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(values: readonly T[]) => values[int(0, values.length - 1)] as T;
  return { next, int, pick };
}

export type Chance = ReturnType<typeof chance>;
