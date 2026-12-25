// `toEqual` and `toStrictEqual` for what the generated tests ask thousands of times. Most of the time of an
// `expect` that holds goes into the `expect` itself, so node compares first, at least as strictly (members that
// are undefined, `-0`, prototypes), and `expect` is asked when that finds a difference: it has the last word
// and tells what differs. A test file that uses this needs `// @vitest-environment node`.
import { isDeepStrictEqual } from 'node:util';
import { expect } from 'vitest';

// vitest hands an import of node on by a proxy; asked this often, that shows
const isTheSame = isDeepStrictEqual;

/** `expect(is).toEqual(wanted)`. */
export function expectEqual(is: unknown, wanted: unknown): void {
  if (!isTheSame(is, wanted)) expect(is).toEqual(wanted);
}

/** `expect(is).toStrictEqual(wanted)`. */
export function expectStrictEqual(is: unknown, wanted: unknown): void {
  if (!isTheSame(is, wanted)) expect(is).toStrictEqual(wanted);
}

/** `expect(is).toBe(wanted)`. */
export function expectSame(is: unknown, wanted: unknown): void {
  if (!Object.is(is, wanted)) expect(is).toBe(wanted);
}
