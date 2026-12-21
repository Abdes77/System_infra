// A small exact rational number over `bigint` for the slow references of the purchasing tests
// (KP1, design part 17, section 9). Own code (owner, rule 14): no package, no workspace import, so
// the reference that uses it shares nothing with `src`. Every value is normalized: the numerator
// and the denominator have no common factor and the denominator is positive.

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const r = x % y;
    x = y;
    y = r;
  }
  return x;
}

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;

export class Frac {
  /** The numerator; its sign is the sign of the value. */
  readonly num: bigint;
  /** The denominator, always positive. */
  readonly den: bigint;

  private constructor(num: bigint, den: bigint) {
    this.num = num;
    this.den = den;
  }

  /** `n / d`, normalized; `d === 0n` throws. */
  static of(n: bigint, d: bigint = 1n): Frac {
    if (d === 0n) throw new Error('Frac: denominator 0');
    const sign = d < 0n ? -1n : 1n;
    const g = gcd(n, d);
    if (g === 0n) return new Frac(0n, 1n);
    return new Frac((sign * n) / g, (sign * d) / g);
  }

  /** A decimal text such as `'12.5'`, `'-0.0003'` or `'100'`; anything else throws. */
  static fromDecimal(text: string): Frac {
    const parts = DECIMAL.exec(text);
    if (parts === null) throw new Error(`Frac: not a decimal: ${text}`);
    const fraction = parts[3] ?? '';
    const digits = BigInt(`${parts[2] as string}${fraction}`);
    const scale = 10n ** BigInt(fraction.length);
    return Frac.of(parts[1] === '-' ? -digits : digits, scale);
  }

  add(o: Frac): Frac {
    return Frac.of(this.num * o.den + o.num * this.den, this.den * o.den);
  }

  sub(o: Frac): Frac {
    return Frac.of(this.num * o.den - o.num * this.den, this.den * o.den);
  }

  mul(o: Frac): Frac {
    return Frac.of(this.num * o.num, this.den * o.den);
  }

  /** Division; by zero throws. */
  div(o: Frac): Frac {
    if (o.num === 0n) throw new Error('Frac: division by 0');
    return Frac.of(this.num * o.den, this.den * o.num);
  }

  /** -1, 0 or 1 as this value is below, equal to or above `o`. */
  cmp(o: Frac): -1 | 0 | 1 {
    const l = this.num * o.den;
    const r = o.num * this.den;
    if (l < r) return -1;
    if (l > r) return 1;
    return 0;
  }

  abs(): Frac {
    return this.num < 0n ? new Frac(-this.num, this.den) : this;
  }

  /** The nearest integer; an exact half goes away from zero (2.5 → 3, −2.5 → −3). */
  roundHalfAway(): bigint {
    const negative = this.num < 0n;
    const magnitude = negative ? -this.num : this.num;
    let whole = magnitude / this.den;
    const rest = magnitude - whole * this.den;
    if (rest * 2n >= this.den) whole += 1n;
    return negative ? -whole : whole;
  }

  /** True when the value is an integer. */
  isInteger(): boolean {
    return this.den === 1n;
  }

  /** The value as an integer; throws when it is not one. */
  toBigInt(): bigint {
    if (this.den !== 1n) throw new Error(`Frac: ${this.toString()} is not an integer`);
    return this.num;
  }

  toString(): string {
    return this.den === 1n ? `${this.num}` : `${this.num}/${this.den}`;
  }
}
