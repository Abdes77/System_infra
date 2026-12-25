// How every request to LinkedIn's API is written. The credential stands here as a name only, in one
// header; the server's gate puts the value in. It fills placeholders in addresses and headers and never
// in a body, so a customer's `{{secret:x}}` arrives as it is. Every refusal is a TypeError that holds
// nothing of what was handed in. An upload goes to an address of LinkedIn's own and is not written here.
import { list, literal, record, value, type Written } from '@erp/linkedin-restli';
import type { WireRequest } from '@erp/posts';
import { API_VERSION, HOST } from './constants.ts';
import { organizationUrn } from './ids.ts';
import { hasHalfCharacter } from './json.ts';

// The other files of `src` take these from here: this file alone may import that package.
export { list, record, value, type Written };

/** The header `authorization` of every request that carries the credential. */
export const TOKEN = 'Bearer {{secret:oauthAccessToken}}';
const MAX_ADDRESS = 8_000;
/** The contract's limit for a body that names no other. */
const MAX_BODY = 262_144;

/** The segments after the host: names of ours and encoded values, `rest` or `v2` first. */
export type Path = readonly (string | Written)[];
export type Query = Readonly<Record<string, Written>>;

/** An encoded value; the signs of Rest.li around values stand in a query only. */
const VALUE = /^[\w.~%-]+$/;
const VALUES = /^[\w.~%(),:-]+$/;

/** The text of a `Written`, looked at once more: whoever made one by hand gets no sign of its own in. */
function encoded(part: Written, form: RegExp): string {
  const text: unknown = part?.written;
  if (typeof text !== 'string' || !form.test(text)) {
    throw new TypeError('a part of the address is empty or not encoded');
  }
  let plain: string;
  try {
    plain = decodeURIComponent(text);
  } catch {
    throw new TypeError('a part of the address is wrongly encoded');
  }
  if (plain.includes('{{')) throw new TypeError('the address holds a placeholder');
  // `.` and `..` name another path, also when they are encoded.
  if (form === VALUE && /^\.+$/.test(plain)) {
    throw new TypeError('a part of the path is only dots');
  }
  return text;
}

function address(path: Path, query: Query): string {
  if (path.length < 2 || (path[0] !== 'rest' && path[0] !== 'v2')) {
    throw new TypeError('a path must begin with rest or v2 and name something below it');
  }
  const segments = path.map((part) =>
    typeof part === 'string' ? literal(part) : encoded(part, VALUE),
  );
  const members = Object.entries(query).map(
    ([name, member]) => `${literal(name)}=${encoded(member, VALUES)}`,
  );
  const url = `https://${HOST}/${segments.join('/')}${members.length === 0 ? '' : `?${members.join('&')}`}`;
  // The address is ASCII, so its length is its bytes.
  if (url.length > MAX_ADDRESS) throw new TypeError(`an address must fit ${MAX_ADDRESS} bytes`);
  return url;
}

function bodyText(body: object): string {
  const text: string | undefined = JSON.stringify(body, (name: string, inner: unknown) => {
    if (hasHalfCharacter(name) || (typeof inner === 'string' && hasHalfCharacter(inner))) {
      throw new TypeError('a text holds half a character');
    }
    return inner;
  });
  if (!text?.startsWith('{')) throw new TypeError('a body must be an object');
  if (new TextEncoder().encode(text).length > MAX_BODY) {
    throw new TypeError(`a body must fit ${MAX_BODY} bytes`);
  }
  return text;
}

interface Extra {
  restliMethod?: 'FINDER' | 'BATCH_GET' | 'PARTIAL_UPDATE' | 'DELETE';
  body?: object;
  account?: string | undefined;
}

function request(
  method: WireRequest['method'],
  path: Path,
  query: Query,
  { restliMethod, body, account }: Extra,
): WireRequest {
  // An account is the number of an organisation and nothing else.
  if (account !== undefined) organizationUrn(account);
  return {
    method,
    url: address(path, query),
    headers: {
      authorization: TOKEN,
      // The Profile API, the one below `v2`, has no versions.
      ...(path[0] === 'v2' ? {} : { 'linkedin-version': API_VERSION }),
      'x-restli-protocol-version': '2.0.0',
      ...(restliMethod === undefined ? {} : { 'x-restli-method': restliMethod }),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: bodyText(body) }),
    secrets: ['oauthAccessToken'],
    ...(account === undefined ? {} : { account }),
  };
}

// `account` is handed in where neither address nor body names the organisation.

export const get = (path: Path, query: Query, account?: string): WireRequest =>
  request('GET', path, query, { account });

/** A search whose page asks for the header `FINDER`; its name is the member `q` of the query. */
export const finder = (path: Path, query: Query, account?: string): WireRequest =>
  request('GET', path, query, { restliMethod: 'FINDER', account });

/** Several at once: the query has `ids`, a `list`. */
export const batchGet = (path: Path, query: Query, account?: string): WireRequest =>
  request('GET', path, query, { restliMethod: 'BATCH_GET', account });

export const post = (
  path: Path,
  body: object,
  { account, query = {} }: { account?: string | undefined; query?: Query } = {},
): WireRequest => request('POST', path, query, { body, account });

/** LinkedIn changes a part of something by a POST with its own method in a header. */
export const patch = (path: Path, body: object, account: string): WireRequest =>
  request('POST', path, {}, { restliMethod: 'PARTIAL_UPDATE', body, account });

export const del = (path: Path, account: string, query: Query = {}): WireRequest =>
  request('DELETE', path, query, { restliMethod: 'DELETE', account });
