// Why staff change something of the tests, as every procedure and the lists of limits store it.
import { storableText } from '../audit.ts';

const REASON_MIN = 3;
const REASON_MAX = 500;

/** A reason as it is stored, with its issue when it has not 3 to 500 characters. */
export function reasonOf(given: string): {
  reason: string;
  issues: { path: string; code: string }[];
} {
  const reason = storableText(given.trim());
  // The characters the database counts: a surrogate pair is one.
  const length = [...reason].length;
  const issues = length < REASON_MIN || length > REASON_MAX;
  return { reason, issues: issues ? [{ path: 'reason', code: 'length' }] : [] };
}
