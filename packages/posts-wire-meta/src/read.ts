// What reading Meta's answers has in common. Nothing here throws, whatever comes back.
import { hasHalfCharacter, wellFormed } from './json.ts';

const ID = /^[1-9]\d{0,19}$/;
const OBJECT_ID = /^[1-9]\d{0,19}(?:_[1-9]\d{0,19})?$/;
const MOST_CURSOR = 4096;

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

/** What stands at a path of members and places in lists (`'data', 0, 'id'`); undefined when it is not there. */
export function at(x: unknown, ...path: (string | number)[]): unknown {
  let value = x;
  // Own members only: no name reaches what every object has (`constructor`).
  for (const name of path) {
    value = isObject(value) && Object.hasOwn(value, name) ? value[name] : undefined;
  }
  return value;
}

/** A text that is not empty, as PostgreSQL can hold it: half a character and U+0000 are replaced. */
export const textOf = (x: unknown): string | null =>
  typeof x === 'string' && x !== '' ? wellFormed(x).replaceAll('\0', '\uFFFD') : null;

/**
 * An id of 1 to 20 digits, sent as text or as a number, as text. `readJson` makes a bigint of the long
 * numbers, so a number that is not safe here (`1.5e19`) has lost digits and is no id.
 */
export function idOf(x: unknown): string | null {
  const id = Number.isSafeInteger(x) || typeof x === 'bigint' ? String(x) : x;
  return typeof id === 'string' && ID.test(id) ? id : null;
}

/** The id of an object: one id, or two joined by `_` (a post of a Page, a comment). */
export const objectIdOf = (x: unknown): string | null =>
  typeof x === 'string' && OBJECT_ID.test(x) ? x : idOf(x);

/** A whole number of 0 or more, sent as a number or in digits; null when it is none we can hold. */
export function wholeOf(x: unknown): number | null {
  const number = typeof x === 'string' && /^\d+$/.test(x) ? Number(x) : x;
  return typeof number === 'number' && Number.isSafeInteger(number) && number >= 0 ? number : null;
}

/**
 * The entries of a list and the cursor of its next page, which counts only beside `paging.next`.
 * `asked` is the cursor of this page: the same one again would be read for ever. Only that immediate
 * repeat is noticed (not A, B, A, B), so a caller reads at most 100 pages of one list. Null when the list,
 * or whether it goes on, cannot be read: half a list must not pass for the whole.
 */
export function pageOf(
  json: unknown,
  asked: string | null,
): { items: unknown[]; after: string | null } | null {
  const items = at(json, 'data');
  if (!Array.isArray(items)) return null;
  const paging = at(json, 'paging') ?? null;
  if (paging !== null && !isObject(paging)) return null;
  if ((at(paging, 'next') ?? null) === null) return { items, after: null };
  const after = at(paging, 'cursors', 'after');
  if (typeof after !== 'string' || after === '' || after === asked) return null;
  if (after.length > MOST_CURSOR || /\p{Cc}/u.test(after)) return null;
  // `request.ts` would refuse to ask with such a cursor.
  if (hasHalfCharacter(after) || after.includes('{{')) return null;
  return { items, after };
}
