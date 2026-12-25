// Which requests at Meta could bring the token of a Page into an answer (autobuild/SPEC.md
// Q58.101). An answer is cleaned of the values of its own call only, so such a token would reach
// the caller: no request may ask for it, and `page.ts` alone reads one. One rule for all senders.
//
// Pure. `checkRequest` has passed: the address can be read, and a body is a JSON object.

import type { SendRequest } from './outcome.ts';
import { type AddressParts, addressParts, bodyText, memberName, queryMembers } from './request.ts';

/**
 * Meta's two fields that hold the token of a Page (its Page reference names both), and its lists of
 * Pages: `/<user>/accounts` brings the tokens without being asked ("Access Tokens", the sample
 * without `fields`). Of the other lists its pages say neither yes nor no, so they count as well.
 */
const PAGE_TOKEN = /(?:access|page)_?token|(?<![a-z_])(?:accounts|[a-z_]*pages)(?![a-z_])/i;

/**
 * Whether the answer to a request at Meta could hold the token of a Page. Only the path and
 * `fields` are looked at: a search holds words that people write. `but` is a path that may be a
 * list of Pages.
 */
export function asksForPageToken(request: SendRequest, but?: string): boolean {
  const at = addressParts(request.url);
  const body = JSON.parse(bodyText(request.body) || '{}') as object;
  const asked = [
    ...queryMembers(at?.query ?? null),
    ...Object.entries(body).map(([name, value]) => [name, JSON.stringify(value)] as const),
  ].flatMap(([name, value]) => (memberName(name) === 'fields' ? [value] : []));
  const path = at?.path === but ? '' : (at?.path ?? '');
  return [path, ...asked].some((text) => PAGE_TOKEN.test(asRead(text)));
}

/** A text of an address as Meta reads it; one that cannot be read stays as it is. */
function asRead(text: string): string {
  try {
    return decodeURIComponent(text.replaceAll('+', ' '));
  } catch {
    return text;
  }
}

/** The one list of Pages a sender needs: those of the person who signed in. */
const OWN_PAGES = '/v27.0/me/accounts';

/**
 * Without `id` or `ids`, which name another object than the path does (`/?id=<number>` reads what
 * `/<number>` is refused for), and without the token of a Page. Meta puts it into the list of a
 * user's Pages when no `fields` are named, so that list needs them: once, written so that Meta
 * cannot overlook them, and not empty. What cannot be decoded is no plain read.
 */
export function isPlainMetaRead(request: SendRequest, at: AddressParts): boolean {
  const query = queryMembers(at.query);
  if (query.some(([name]) => /^ids?$/.test(memberName(name) ?? ''))) return false;
  const address = decoded(`${at.path}?${at.query ?? ''}`);
  if (address === null || /access_token/i.test(address)) return false;
  if (asksForPageToken(request, OWN_PAGES)) return false;
  if (at.path !== OWN_PAGES) return true;
  const [fields, ...more] = query.filter(([name]) => memberName(name) === 'fields');
  return fields?.[0] === 'fields' && more.length === 0 && /^[a-z]/.test(decoded(fields[1]) ?? '');
}

function decoded(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}
