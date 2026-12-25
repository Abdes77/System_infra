// Whose place a request acts on, read from the address alone, so that the server can refuse one for a
// foreign place. The raw text is compared, never a parsed address: what a parser would tidy (dots, an
// encoded slash, a port) is here no address of ours. The account in an address is compared by nobody:
// the answer is one text, the place.
import type { WireRequest } from '@erp/posts';
import { PLACES_HOST, POSTS_HOST } from './constants.ts';
import { ID } from './read.ts';

/** The members that `request.ts` writes, each value as `encodeURIComponent` writes it. */
const MEMBER = "(?:pageSize|pageToken|readMask|updateMask)=(?:[A-Za-z0-9_.!~*'()-]|%[0-9A-F]{2})*";
const QUERY = `(?:\\?(${MEMBER}(?:&${MEMBER})*))?`;
const literal = (host: string) => host.replaceAll('.', '\\.');

interface Row {
  form: RegExp;
  methods: readonly string[];
}

const row = (host: string, path: string, methods: readonly string[]): Row => ({
  form: new RegExp(`^https://${literal(host)}${path}${QUERY}$`),
  methods,
});

const POSTS = `/v4/accounts/${ID}/(locations/${ID})/localPosts`;
const ROWS: readonly Row[] = [
  row(POSTS_HOST, POSTS, ['GET', 'POST']),
  row(POSTS_HOST, `${POSTS}/${ID}`, ['GET', 'PATCH', 'DELETE']),
  // Reading alone: the other methods would change or delete the profile itself.
  row(PLACES_HOST, `/v1/(locations/${ID})`, ['GET']),
];

/** The members of a query that stand in it once; a second one would be read by one and not by another. */
const isOnce = (query: string): boolean => {
  const names = query.split('&').map((member) => member.slice(0, member.indexOf('=')));
  return new Set(names).size === names.length;
};

function placeIn({ method, url }: WireRequest): string | null {
  if (typeof url !== 'string') return null;
  for (const { form, methods } of ROWS) {
    const found = form.exec(url);
    if (found === null) continue;
    const [, place = '', query] = found;
    return methods.includes(method) && (query === undefined || isOnce(query)) ? place : null;
  }
  return null;
}

/**
 * `locations/<Id>`, or null: the request names no place. A TypeError when `account` is another than the
 * one in the address; `account` never answers where the address names none.
 */
export function accountOf(r: WireRequest): string | null {
  // An upload goes to an address the network handed out, and Google hands out none.
  const place = r.uploadOf === undefined ? placeIn(r) : null;
  if (place !== null && r.account !== undefined && r.account !== place) {
    throw new TypeError('the request names two places');
  }
  return place;
}
