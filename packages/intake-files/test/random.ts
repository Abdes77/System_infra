/** Numbers without a pattern, the same for a seed on every run, so that a failure can be repeated. */
export function random(seed: number) {
  let state = seed;
  /** A whole number from 0 to `most`. */
  const upTo = (most: number): number => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return (state >>> 8) % (most + 1);
  };
  return { upTo, pick: <T>(list: readonly T[]): T => list[upTo(list.length - 1)] as T };
}
