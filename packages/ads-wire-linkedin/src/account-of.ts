// The account a finished request acts on, read back from the request alone (Q41.1009). The server
// compares it with the account it meant, as its last check before money moves. So whatever names an
// account here and cannot be read is an exception, never "no account".
import { decoded } from './ids.ts';
import { isObject } from './json.ts';
import type { WireRequest } from './wire.ts';

const IN_QUERY = new Set(['accounts', 'account', 'owner']);
const IN_BODY = new Set(['account', 'owner', 'dscAdAccount', 'associatedAccount']);

function plain(text: string): string {
  const read = decoded(text);
  if (read === null) throw new TypeError('The request names an account that cannot be read');
  return read;
}

/**
 * The ids in a value that names an account: a URN or a bare number, alone, in `List(…)` or in
 * `(sponsoredAccount:…)`. A URN of another kind, such as an organization, is no account.
 */
function idsIn(text: string): string[] {
  const parts = text.split(/[(),]/).filter((part) => part !== '' && part !== 'List');
  return parts.flatMap((part) => {
    const name = part.replace(/^[A-Za-z]+:(?=urn:)/, '');
    const id = /^(?:urn:li:sponsoredAccount:)?([0-9]{1,30})$/.exec(name)?.[1];
    if (id !== undefined) return [id];
    if (/^urn:[a-z]+:(?!sponsoredAccount:)[A-Za-z]+:/i.test(name)) return [];
    throw new TypeError('The request names an account that cannot be read');
  });
}

function idsInBody(body: string | Uint8Array | undefined): string[] {
  if (body === undefined) return [];
  let json: unknown;
  try {
    json = JSON.parse(typeof body === 'string' ? body : new TextDecoder().decode(body));
  } catch {
    return [];
  }
  const ids: string[] = [];
  // Without recursion: no depth of the body hides a member. `named`: under a name of `IN_BODY`.
  const open: { x: unknown; named: boolean }[] = [{ x: json, named: false }];
  for (let next = open.pop(); next !== undefined; next = open.pop()) {
    const { x, named } = next;
    if (Array.isArray(x)) for (const item of x) open.push({ x: item, named });
    else if (isObject(x)) {
      for (const [key, member] of Object.entries(x)) {
        open.push({ x: member, named: named || IN_BODY.has(key) });
      }
    } else if (named && x !== null) {
      // `JSON.parse` has already rounded a number over the safe range.
      if (typeof x === 'number' && !Number.isSafeInteger(x)) {
        throw new TypeError('The request names an account that cannot be read');
      }
      ids.push(...idsIn(plain(String(x))));
    }
  }
  return ids;
}

/** The bare id; null when the request names no account. Two different ids are a `TypeError`. */
export function accountOf(request: WireRequest): string | null {
  // `URL` resolves dots in the path as the network does. A dot after the host, or another case of the
  // path, names the same place.
  const url = new URL(request.url);
  if (url.hostname.replace(/\.$/, '') !== 'api.linkedin.com') return null;
  const [root, collection, id = ''] = url.pathname.split('/').filter(Boolean).map(plain);
  // With an encoded slash two readers see two paths: `adAccounts%2F1` would look like no account.
  if (`${root}${collection}`.includes('/')) {
    throw new TypeError('The request names an account that cannot be read');
  }
  const place = `${root}/${collection}`.toLowerCase() === 'rest/adaccounts' ? id : '';
  const inPath = idsIn(place);
  if (place !== '' && inPath.length === 0) {
    throw new TypeError('The path names something else where the account belongs');
  }
  const found = new Set([
    ...inPath,
    ...[...url.searchParams].flatMap(([key, v]) => (IN_QUERY.has(key) ? idsIn(v) : [])),
    ...idsInBody(request.body),
  ]);
  if (found.size > 1) throw new TypeError('The request names two different accounts');
  return [...found][0] ?? null;
}
