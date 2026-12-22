// What reading Meta's answers has in common: pages of a list, ids and text. What must be there and
// is not throws; `readAnswer` makes an error of class `unknown` of it.
import { member, readAnswer } from './errors.ts';
import { wellFormed } from './json.ts';
import type { Page, Paged, WireAnswer, WireResponse } from './wire.ts';

/** Meta names no largest page; with 100 objects an answer stays under 1 MiB. */
export const PAGE_SIZE = 100;

/** The members of a request for one page of a list. */
export function pageQuery({ cursor }: Page, limit = PAGE_SIZE) {
  // Left out or empty, it would ask for the first page again.
  if (cursor !== null && (typeof cursor !== 'string' || cursor === '')) {
    throw new TypeError('a cursor must be null or text that is not empty');
  }
  return { limit, after: cursor };
}

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** What stands at a path of members; undefined when any of them is absent or null. */
export function part(json: unknown, ...path: string[]): unknown {
  let value = json;
  for (const name of path) {
    value = isObject(value) && Object.hasOwn(value, name) ? value[name] : undefined;
  }
  return value ?? undefined;
}

/**
 * The entries of a list and the cursor of its next page, which counts only beside `paging.next`.
 * `asked` is the cursor of this page: the same one again would be read for ever.
 */
export function readPage(json: unknown, asked: string | null): Paged<unknown> {
  const items = member(json, 'data');
  if (!Array.isArray(items)) throw new Error('data is no list');
  const paging = part(json, 'paging');
  if (paging !== undefined && !isObject(paging)) throw new Error('paging cannot be read');
  if (part(paging, 'next') === undefined) return { items, nextCursor: null };
  // Null here would pass off the first page as the whole list.
  const after = part(paging, 'cursors', 'after');
  if (typeof after !== 'string' || after === '') throw new Error('paging.cursors.after is missing');
  if (after === asked) throw new Error('the next page is this page');
  return { items, nextCursor: after };
}

/** A whole number of 0 or more, sent as text or bare; null when it is none we can hold. */
export function wholeNumber(value: unknown): number | null {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof number === 'number' && Number.isSafeInteger(number) && number >= 0 ? number : null;
}

/**
 * An id as its digits, or null. Meta sends some as bare numbers; `parseJson` makes text of the long
 * ones, so a number that is not safe here (`1.5e19`) has lost digits. Ids have 64 bits at most.
 */
export function idOf(value: unknown): string | null {
  const id = Number.isSafeInteger(value) ? String(value) : value;
  return typeof id === 'string' && /^[1-9]\d{0,19}$/.test(id) ? id : null;
}

/** An id that must be there. */
export function readId(json: unknown, name: string): string {
  const id = idOf(member(json, name));
  if (id === null) throw new Error(`${name} is no id`);
  return id;
}

/** Text of the vendor as it can be stored and shown: no control character, no half character. */
export const plainText = (text: string): string => wellFormed(text.replace(/\p{Cc}+/gu, ' '));

/** Text that must be there. */
export function readText(json: unknown, name: string): string {
  const text = member(json, name);
  if (typeof text !== 'string') throw new Error(`${name} is no text`);
  return plainText(text);
}

/**
 * An amount rounded down, for what must not read as more than it is. The amounts of `money.ts` are
 * exact or rounded up; one that is not exact lies less than one unit under the latter.
 */
export function roundedDown(read: (rounding: 'up' | 'exact') => number | null): number | null {
  const exact = read('exact');
  if (exact !== null) return exact;
  const up = read('up');
  return up === null ? null : up - 1;
}

/**
 * `readAnswer`, with null for what does not exist. Only 803 surely says so; 100/33 can also be a
 * missing right and stays an error. With a status 5xx, or none, even 803 proves nothing.
 */
export function readOrAbsent<T>(
  response: WireResponse,
  read: (json: unknown) => T,
): WireAnswer<T | null> {
  const answer = readAnswer(response, read);
  const { status } = response;
  const isAbsent = !answer.ok && /^803(?:\/|$)/.test(answer.error.code);
  return isAbsent && status >= 200 && status < 500 ? { ok: true, value: null } : answer;
}
