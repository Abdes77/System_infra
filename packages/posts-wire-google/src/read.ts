// What reading Google's answers has in common. Nothing here throws, whatever comes back.
import { hasHalfCharacter, wellFormed } from './json.ts';

/** An id of Google: neither `-` (its sign for "all"), nor `..`, `%` or `:` (docs/research, `id form`). */
export const ID = '[A-Za-z0-9][A-Za-z0-9_-]{0,127}';
const ONE_ID = new RegExp(`^${ID}$`);
const ACCOUNT = new RegExp(`^accounts/${ID}$`);
const PLACE = new RegExp(`^locations/${ID}$`);
const POST = new RegExp(`^accounts/(${ID})/locations/(${ID})/localPosts/(${ID})$`);
const MAX_TOKEN = 2048;
/** What `request.ts` writes of a query is at most 4,000; the other members of a list take under 100. */
const MAX_TOKEN_WRITTEN = 3000;
/** Signs nobody sees, and those that turn the direction of a text. */
const UNSEEN = /[\u00ad\u200b\u202a-\u202e\u2060\u2066-\u2069\ufeff\u{e0000}-\u{e007f}]/u;
/**
 * A joiner or mark (U+061C, U+200C to U+200F) with no sign beside it that is neither ASCII nor one of
 * them. Persian words and joined emoji need them, and there such a sign stands.
 */
const LONE_JOINER =
  /(?<![^\0-\x7f\u061c\u200c-\u200f])[\u061c\u200c-\u200f](?![^\0-\x7f\u061c\u200c-\u200f])/u;

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

/** An object that is no list: what a JSON object is. */
export const isJsonObject = (x: unknown): x is Record<string, unknown> =>
  isObject(x) && !Array.isArray(x);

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

/**
 * Whether the engine reads `text` as an address. Not `URL.canParse`: once its call is optimised, Node 22
 * refuses a host with a letter such as the one in `müller.de`, which it took before.
 */
function isReadable(text: string): boolean {
  try {
    return new URL(text).host !== '';
  } catch {
    return false;
  }
}

/**
 * An `https` address without user info, as it was written, of at most `max` characters; null for
 * anything else. An IP address and a port stay allowed: the package opens no address. Google fetches the
 * picture, a reader's browser opens the link, a shop may run on port 8443, and `checkPost` takes both.
 * Whoever opens such an address on our server does it through `packages/egress`, which judges the host
 * it really reaches.
 */
export function webAddress(x: unknown, max = 2_048): string | null {
  // A blank, a control character or a backslash would be read in another way by the next program.
  if (typeof x !== 'string' || x.length > max || /[\s\p{Cc}\\]/u.test(x) || hasHalfCharacter(x)) {
    return null;
  }
  // `{{` begins a placeholder, which the server's gate fills in an address.
  if (x.includes('{{') || UNSEEN.test(x) || LONE_JOINER.test(x)) return null;
  // Nothing with `@` before the path: no user info, not even an empty one.
  return /^https:\/\/[^/?#@]+(?:[/?#]|$)/i.test(x) && isReadable(x) ? x : null;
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
 * answer is then `unclear`: it is no text, too long (also once encoded), `request.ts` would refuse it, or
 * it is `asked`, the token of this page, which would be read for ever.
 */
export function pageToken(x: unknown, asked: string | null): string | null | undefined {
  // In Google's JSON null stands for a member that is not set.
  if (x === undefined || x === null || x === '') return null;
  if (typeof x !== 'string' || x.length > MAX_TOKEN || x === asked) return undefined;
  if (hasHalfCharacter(x) || x.includes('{{')) return undefined;
  // Refused here and not cut: a list that ends early looks whole, and a throw at the next page is late.
  return encodeURIComponent(x).length > MAX_TOKEN_WRITTEN ? undefined : x;
}
