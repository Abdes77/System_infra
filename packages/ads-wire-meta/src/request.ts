// How every request to Meta is written (Q41.707). The credentials stand here as names only, once in
// the header and once in the address; the server's gate puts the values in.
import { API_VERSION, HOSTS } from './constants.ts';
import { wellFormed, writeJson } from './json.ts';
import type { WireRequest } from './wire.ts';

const TOKEN = 'Bearer {{secret:oauthAccessToken}}';
const PROOF = 'appsecret_proof={{secret:appSecretProof}}';
/** Members that carry a credential at Meta: never written from here. */
const CREDENTIALS = ['access_token', 'appsecret_proof'];
/** The contract's limit for a body that names no other. */
const MAX_BODY = 262_144;
/** No page of Meta names one. Our longest address is far shorter; only a text or cursor can grow. */
const MAX_URL = 16_384;

/** Text as it is, a list or object as JSON; null and undefined leave the part out. */
export type Query = Readonly<Record<string, string | number | object | null | undefined>>;

export interface RequestOptions {
  maxResponseBytes?: number;
}
export interface PostOptions extends RequestOptions {
  /** Meta's key against repeats. A member that is there but no good key throws. */
  repeatKey?: string;
  maxRequestBytes?: number;
}

/**
 * An id as it may stand in an address; throws on anything but digits, a number included. Ids have 64
 * bits, so 20 digits at most. With a zero in front, one account could pass for two.
 */
export function digits(id: string): string {
  if (typeof id !== 'string' || !/^[1-9]\d{0,19}$/.test(id)) {
    throw new TypeError('an id must be 1 to 20 digits without a zero in front');
  }
  return id;
}

/** The path of an ad account: `/act_<digits>`. */
export const actPath = (accountId: string): string => `/act_${digits(accountId)}`;

/** In written JSON a quote inside a text is escaped, so this finds members, never a text. */
const hasCredential = (json: string): boolean =>
  CREDENTIALS.some((name) => json.includes(`"${name}":`));

/** Half a character (a cut emoji) is written `\ud83d`; the same in somebody's words has a second `\`. */
const hasHalfCharacter = (json: string): boolean => /(?<!\\)(?:\\\\)*\\ud[89a-f]/.test(json);

function queryPart(name: string, value: string | number | object): string {
  if (!/^[a-z_]+$/.test(name) || CREDENTIALS.includes(name)) {
    throw new TypeError(`${name} is no query member of a request`);
  }
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new TypeError(`${name} must be a whole number`);
  }
  const text = typeof value === 'object' ? writeJson(value) : String(value);
  if (typeof value === 'object' && hasCredential(text)) {
    throw new TypeError('a query holds no credential');
  }
  // A Page answers with its own token when `fields` asks for it, at any depth.
  if (name === 'fields' && CREDENTIALS.some((word) => text.includes(word))) {
    throw new TypeError('no request asks for a credential');
  }
  return `${name}=${encodeURIComponent(wellFormed(text))}`;
}

/** Only ids, `act_<digits>` and Meta's own words can stand in a path, so nothing needs encoding. */
function address(path: string, query: Query): string {
  if (!/^(?:\/(?:\d+|act_\d+|[a-z]+(?:_[a-z]+)*))+$/.test(path)) {
    throw new TypeError('the path of a request must be ids and words');
  }
  const parts = Object.entries(query).flatMap(([name, value]) =>
    value === null || value === undefined ? [] : [queryPart(name, value)],
  );
  const url = `https://${HOSTS[0]}/${API_VERSION}${path}?${[...parts, PROOF].join('&')}`;
  if (url.length > MAX_URL) throw new TypeError(`an address has at most ${MAX_URL} characters`);
  return url;
}

/** `path` starts with a slash and leaves the version out: `/me/adaccounts`. */
export function getRequest(path: string, query: Query, options: RequestOptions = {}): WireRequest {
  return {
    method: 'GET',
    url: address(path, query),
    headers: { authorization: TOKEN },
    secrets: ['oauthAccessToken', 'appSecretProof'],
    ...sizes(options),
  };
}

export function postRequest(
  path: string,
  query: Query,
  body: Readonly<Record<string, unknown>>,
  options: PostOptions = {},
): WireRequest {
  const text = writeJson(body);
  if (hasCredential(text)) {
    throw new TypeError('a body holds no credential');
  }
  // People would see a broken sign, or Meta could read nothing of the body.
  if (hasHalfCharacter(text)) throw new TypeError('a text holds half a character');
  // One that sets a limit of its own keeps to it itself.
  if (options.maxRequestBytes === undefined && new TextEncoder().encode(text).length > MAX_BODY) {
    throw new TypeError(`a request must fit ${MAX_BODY} bytes`);
  }
  const headers: Record<string, string> = {
    authorization: TOKEN,
    'content-type': 'application/json',
  };
  if ('repeatKey' in options) {
    const { repeatKey } = options;
    if (typeof repeatKey !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(repeatKey)) {
      throw new TypeError('the key against repeats must be 1 to 128 of A-Z, a-z, 0-9, _ and -');
    }
    headers['x-client-idempotent-key'] = repeatKey;
  }
  return {
    method: 'POST',
    url: address(path, query),
    headers,
    body: text,
    secrets: ['oauthAccessToken', 'appSecretProof'],
    ...sizes(options),
  };
}

function sizes({ maxRequestBytes, maxResponseBytes }: PostOptions) {
  return {
    ...(maxRequestBytes === undefined ? {} : { maxRequestBytes }),
    ...(maxResponseBytes === undefined ? {} : { maxResponseBytes }),
  };
}
