// The name of a unit (design part 43): who keeps a version of a test, such as `visitor:<id>`. One
// rule for both homes, asked before anything is written.
import { unstorableText } from '../storable-text.ts';

const MAX_LENGTH = 120;

/**
 * Throws a `TypeError` unless `unit` has 1 to 120 characters, all of them storable, and no `@`: a
 * unit is an id, never an e-mail address. The message does not repeat the name.
 */
export function checkUnit(unit: string): void {
  if (typeof unit !== 'string') throw new TypeError('the unit of a test must be a text');
  const length = [...unit].length;
  if (length < 1 || length > MAX_LENGTH) {
    throw new TypeError(`the unit of a test must have 1 to ${MAX_LENGTH} characters`);
  }
  if (unstorableText(unit)) {
    throw new TypeError('the unit of a test holds a character that cannot be stored');
  }
  if (unit.includes('@')) {
    throw new TypeError('the unit of a test must be an id, never an e-mail address');
  }
}

/** The same for a unit, if there is one, and the one it was until now: `before` needs the person, `userId`. */
export function checkUnits(unit: string | null, before?: string, userId?: string): void {
  if (unit !== null) checkUnit(unit);
  if (before === undefined) return;
  checkUnit(before);
  // The person would silently get another version than the visitor saw.
  if (!userId) throw new TypeError('the unit of a test: `before` needs `userId`');
}
