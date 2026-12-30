// What reading LinkedIn's answers has in common. Nothing here throws, whatever comes back.
import { wellFormed } from './json.ts';

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

/** What stands at a path of members and places in lists (`'elements', 0, 'id'`); undefined when it is not there. */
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
 * The text at a path; null when it, or what holds it, is not there. undefined when one of them is there in
 * another form (a text or a list in the place of an object): that could hide words from a person.
 */
export function textAt(x: unknown, ...path: string[]): string | null | undefined {
  let value = x;
  for (const name of path) {
    if (value === undefined || value === null) return null;
    if (!isObject(value) || Array.isArray(value)) return undefined;
    value = at(value, name);
  }
  return value === undefined || value === null || typeof value === 'string'
    ? textOf(value)
    : undefined;
}

/** A whole number of 0 or more, sent as a number or in digits; null when it is none we can hold. */
export function wholeOf(x: unknown): number | null {
  const number = typeof x === 'string' && /^\d+$/.test(x) ? Number(x) : x;
  return typeof number === 'number' && Number.isSafeInteger(number) && number >= 0 ? number : null;
}

/**
 * How many entries a page was made for, the `count` of `pageOf`: what LinkedIn says itself, for no page
 * promises that it keeps to the number `asked`. A start counted too far leaves rows out in silence.
 */
export function countOf(json: unknown, asked: number): number {
  const count = wholeOf(at(json, 'paging', 'count'));
  return count !== null && count >= 1 && count <= asked ? count : asked;
}

/**
 * The entries of a list and the `start` of its next page; null when there is no list. `start` is that
 * of the question, `count` the one `countOf` tells. LinkedIn may give fewer entries than asked for, so its link `next` decides;
 * a full page that names no links at all is asked on. The address in the link is never read.
 */
export function pageOf(
  json: unknown,
  start: number,
  count: number,
): { items: unknown[]; next: number | null } | null {
  const items = at(json, 'elements');
  if (!Array.isArray(items)) return null;
  const links = at(json, 'paging', 'links');
  // An empty list names none.
  const goesOn =
    Array.isArray(links) && links.length > 0
      ? links.some((link) => at(link, 'rel') === 'next')
      : items.length >= count;
  return { items, next: goesOn ? start + count : null };
}

/** The `next` of `pageOf` as text. */
const PAGE = /^[1-9]\d{0,8}$/;

/** The row a page begins at, null being the first page; null for a page that no reader named. */
export function startOf(page: string | null): number | null {
  if (page === null) return 0;
  return typeof page === 'string' && PAGE.test(page) ? Number(page) : null;
}
