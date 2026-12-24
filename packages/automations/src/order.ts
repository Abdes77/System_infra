// The order in which tenants move to the new version (design part 44, section 5.5; Q44.107). It is
// the same on every machine: whole numbers of 32 bits only.

/** The last mixing of MurmurHash3: every bit of `value` changes about half of the answer. */
function mix(value: number): number {
  let h = value;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Whole numbers below 2^32 from a state of 128 bits (xoshiro128**), filled from every code unit of `text`. */
function seeded(text: string): () => number {
  // Four sums with their own beginning and factor, each over the whole text; then each takes in the others.
  const lane = (start: number, factor: number): number => {
    let h = start ^ text.length;
    for (let i = 0; i < text.length; i++) {
      h = Math.imul(h ^ text.charCodeAt(i), factor);
      h ^= h >>> 15;
    }
    return h;
  };
  let a = lane(0x9e3779b9, 0x01000193);
  let b = lane(0x243f6a88, 0x5bd1e995);
  let c = lane(0xb7e15162, 0x2c1b3c6d);
  let d = lane(0x6a09e667, 0x297a2d39);
  a = mix(a + b + c + d);
  b = mix(b + a);
  c = mix(c + b);
  // Never all zero: xoshiro would stay there.
  d = mix(d + c) || 1;
  return () => {
    const five = Math.imul(b, 5);
    const answer = Math.imul((five << 7) | (five >>> 25), 9) >>> 0;
    const shifted = b << 9;
    c ^= a;
    d ^= b;
    b ^= c;
    a ^= d;
    c ^= shifted;
    d = (d << 11) | (d >>> 21);
    return answer;
  };
}

/** A random order from the trial's id; `first` stays first. */
export function tenantOrder(
  trialId: string,
  tenantIds: readonly string[],
  first: string | null,
): string[] {
  const all = new Set(tenantIds);
  if (all.size !== tenantIds.length) throw new TypeError('a tenant is in the list twice');
  const next = seeded(trialId);
  /** 0 to `count` − 1, each equally likely: numbers of the last, incomplete round are drawn again. */
  const below = (count: number): number => {
    const whole = 2 ** 32 - (2 ** 32 % count);
    let drawn = next();
    while (drawn >= whole) drawn = next();
    return drawn % count;
  };
  // Without a comparison `sort` goes by code units, on every machine and in every language.
  const order = [...all].filter((id) => id !== first).sort();
  for (let i = order.length - 1; i > 0; i--) {
    const j = below(i + 1);
    const moved = order[i] as string;
    order[i] = order[j] as string;
    order[j] = moved;
  }
  return first !== null && all.has(first) ? [first, ...order] : order;
}
