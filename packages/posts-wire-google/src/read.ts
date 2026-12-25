// What reading Google's answers has in common. Nothing here throws, whatever comes back.
import { hasHalfCharacter, wellFormed } from './json.ts';

/** An id of Google: neither `-` (its sign for "all"), nor `..`, `%` or `:` (docs/research, `id form`). */
const ID = '[A-Za-z0-9][A-Za-z0-9_-]{0,127}';
const ONE_ID = new RegExp(`^${ID}$`);
const ACCOUNT = new RegExp(`^accounts/${ID}$`);
const PLACE = new RegExp(`^locations/${ID}$`);
const POST = new RegExp(`^accounts/(${ID})/locations/(${ID})/localPosts/(${ID})$`);
const MAX_TOKEN = 2048;

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

/** What stands at a path of members and places in lists (`'accounts', 0, 'name'`); undefined when it is not there. */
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

/** Whether `x` is an id as it may stand in a path or a name. */
export const isId = (x: unknown): x is string => typeof x === 'string' && ONE_ID.test(x);

/** An `https` address without user info, as it was written; null for anything else. */
export function webAddress(x: unknown): string | null {
  // A blank, a control character or a backslash would be read in another way by the next program.
  if (typeof x !== 'string' || /[\s\p{Cc}\\]/u.test(x) || hasHalfCharacter(x)) return null;
  // Nothing with `@` before the path: no user info, not even an empty one.
  return /^https:\/\/[^/?#@]+(?:[/?#]|$)/i.test(x) && URL.canParse(x) ? x : null;
}

/** `accounts/<Id>`, or null. */
export const accountName = (x: unknown): string | null =>
  typeof x === 'string' && ACCOUNT.test(x) ? x : null;

/** `locations/<Id>`, without an account in front, or null. */
export const placeName = (x: unknown): string | null =>
  typeof x === 'string' && PLACE.test(x) ? x : null;

/**
 * The parts of a post's whole name: the account and the place as a channel holds them
 * (`accounts/<Id>`, `locations/<Id>`), and the last id, the post's own. Null for anything else.
 */
export function postName(x: unknown): { account: string; place: string; post: string } | null {
  const parts = typeof x === 'string' ? POST.exec(x) : null;
  if (parts === null) return null;
  const [, account, place, post] = parts as unknown as [string, string, string, string];
  return { account: `accounts/${account}`, place: `locations/${place}`, post };
}

/**
 * The token of the next page. Null when there is none; undefined when it cannot be asked with, and the
 * answer is then `unclear`: it is no text, too long, `request.ts` would refuse it, or it is `asked`, the
 * token of this page, which would be read for ever.
 */
export function pageToken(x: unknown, asked: string | null): string | null | undefined {
  // JSON null is how Google's JSON writes a member that is not set.
  if (x === undefined || x === null || x === '') return null;
  if (typeof x !== 'string' || x.length > MAX_TOKEN || x === asked) return undefined;
  return hasHalfCharacter(x) || x.includes('{{') ? undefined : x;
}
