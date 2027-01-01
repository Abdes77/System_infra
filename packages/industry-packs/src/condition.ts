// The formula by which a field is shown only for its classes. It is made here and nowhere else,
// from keys of a fixed form, so that no text of a pack can become formula. Not part of the entry of
// the package: only its check and its objects use it.
import { PACK_LIMITS } from './lists.ts';

const KEY = /^[a-z][a-z0-9_]{0,39}$/;
/** The longest name a field for the class can have. */
const LONGEST_FIELD = 'x'.repeat(40);

function keyOf(value: unknown): string {
  // `test` would turn null or an object into a text first, so the type is asked before.
  if (typeof value !== 'string' || !KEY.test(value)) {
    throw new TypeError('a condition takes only keys of the form [a-z][a-z0-9_]{0,39}');
  }
  return value;
}

/**
 * `IN(<classField>, "a", "b")` with the class keys in the given order. Throws a `TypeError` for
 * anything that is not a key, and for no class at all: `IN` needs one.
 */
export function classCondition(classField: string, classKeys: readonly string[]): string {
  const parts = [keyOf(classField)];
  for (const key of classKeys) parts.push(`"${keyOf(key)}"`);
  if (parts.length === 1) throw new TypeError('a condition needs at least one class');
  return `IN(${parts.join(', ')})`;
}

/**
 * Whether the condition for these classes passes `PACK_LIMITS.formula` with a field name of 40
 * characters, the longest there is. No class makes no condition, so that is never too long.
 */
export function conditionTooLong(classKeys: readonly string[]): boolean {
  if (classKeys.length === 0) return false;
  return classCondition(LONGEST_FIELD, classKeys).length > PACK_LIMITS.formula;
}
