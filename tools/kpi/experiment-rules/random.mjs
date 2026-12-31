// The chance behind the simulation of KTB5: a seeded generator, and the true means of the amounts it draws.
//
// The generator of the repository (mulberry32, packages/ads-signals/test/random.ts) is not used: it repeats after
// 2^32 numbers and all its seeds lie on that one circle, so runs that draw billions of numbers would share long
// pieces of it and not be independent. This is sfc32 (Chris Doty-Humphrey, PractRand, public domain): 128 bits of
// state, at least 2^32 numbers per seed, and other seeds are other circles or places far apart.

const SIZE = 1024;
/** Numbers thrown away after a seed, until its bits are spread over the whole state. */
const WARM_UP = 20;
export const TWO_32 = 4294967296;

/** Whole numbers from 0 to 2^32 − 1, read from `numbers` at `at`; `refill` when `at` reaches the end. */
export class Draws {
  numbers = new Uint32Array(SIZE);
  at = SIZE;
  #state = new Int32Array(4);
  #spare = 0;
  #hasSpare = false;

  /** Begins the numbers of one run anew: the same for the same three whole numbers. */
  restart(seed, stream, run) {
    this.#state.set([seed, stream, run, 1]);
    this.#hasSpare = false;
    this.#fill(WARM_UP);
    this.at = SIZE;
  }

  refill() {
    this.#fill(SIZE);
    this.at = 0;
  }

  #fill(count) {
    const { numbers } = this;
    let [a, b, c, d] = this.#state;
    for (let i = 0; i < count; i += 1) {
      const next = (((a + b) | 0) + d) | 0;
      d = (d + 1) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (((c << 21) | (c >>> 11)) + next) | 0;
      numbers[i] = next;
    }
    this.#state.set([a, b, c, d]);
  }

  next() {
    if (this.at === SIZE) this.refill();
    const value = this.numbers[this.at];
    this.at += 1;
    return value;
  }

  /** A number of the standard normal distribution (Box-Muller, which makes two at a time). */
  normal() {
    if (this.#hasSpare) {
      this.#hasSpare = false;
      return this.#spare;
    }
    const radius = Math.sqrt(-2 * Math.log((this.next() + 1) / TWO_32));
    const angle = (2 * Math.PI * this.next()) / TWO_32;
    this.#spare = radius * Math.sin(angle);
    this.#hasSpare = true;
    return radius * Math.cos(angle);
  }
}

/** Where 90 and 99 % of the standard normal distribution lie below. */
const Z_90 = 1.2815515655446004;
const Z_99 = 2.3263478740408408;

/** The chance that a standard normal number is below `z`: Simpson's rule from 0 to `z`. */
function normalBelow(z) {
  const steps = 1000;
  const width = z / steps;
  let sum = 1 + Math.exp((-z * z) / 2);
  for (let i = 1; i < steps; i += 1) {
    sum += (i % 2 === 1 ? 4 : 2) * Math.exp(-((i * width) ** 2) / 2);
  }
  return 0.5 + (sum * width) / 3 / Math.sqrt(2 * Math.PI);
}

/** The cuts of lognormal amounts (median 1): the 90th and the 99th percentile of those who pay. */
export const cutsOf = (sigma) => ({ cut: Math.exp(sigma * Z_90), uncut: Math.exp(sigma * Z_99) });

/** The true means of such amounts, cut at each of the two. */
export function cutMeans(sigma) {
  const meanBelow = (z, above) =>
    Math.exp((sigma * sigma) / 2) * normalBelow(z - sigma) + above * Math.exp(sigma * z);
  return { cut: meanBelow(Z_90, 0.1), uncut: meanBelow(Z_99, 0.01) };
}
