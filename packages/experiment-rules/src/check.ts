// What every file of the package needs: the refusals (a `TypeError` with the function and the path of the member,
// never its value) and the member of a version.
import type { Key } from './contract.ts';

export function fail(fn: string, path: string): never {
  throw new TypeError(`${fn}: ${path}`);
}

/** A finite number from 0 on. A text is none, although it would compare like one. */
export const isAmount = (value: unknown): value is number =>
  typeof value === 'number' && value >= 0 && value < Number.POSITIVE_INFINITY;

/** A whole number from 0 on. */
export const isCount = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0;

/** One of the four versions; a store or a caller may hand over anything. */
export const isKey = (value: unknown): value is Key =>
  value === 'a' || value === 'b' || value === 'c' || value === 'd';

/**
 * `values[key]`. Named members are read several times as fast as one looked up by a changing name, and `verdictOf`
 * does little else.
 */
export function ofKey<T>(values: Readonly<Partial<Record<Key, T>>>, key: Key): T | undefined {
  if (key === 'a') return values.a;
  if (key === 'b') return values.b;
  return key === 'c' ? values.c : values.d;
}
