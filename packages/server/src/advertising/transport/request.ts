// The shape of a finished advertising request (autobuild/SPEC.md Q41.418), checked before anything
// is sent. A fault here is a mistake of our own code: a `TypeError` with a fixed text that names no
// value and no address.
//
// Two functions, because the credential is read only after the first one has passed:
// `checkRequest` needs no value, `checkBodyForSecrets` needs them all. Whose account a request
// names is `accounts.ts`. Pure: no database, no gate, no clock.
import { ADS_PLATFORMS, type BuiltAdsPlatform } from './platforms.ts';
import { PLATFORM_SECRETS, secretForms } from './secrets.ts';
import type { WireRequest } from './wire-types.ts';

/** The gate's own default, and the ceilings of `WireRequest`. */
const DEFAULT_REQUEST_BYTES = 262_144;
const MAX_REQUEST_BYTES = 6_291_456;
const MAX_RESPONSE_BYTES = 8_388_608;

const METHODS: ReadonlySet<string> = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const BAD_HEADER_VALUE = /[^\t\x20-\x7e\x80-\xff]/;
/** Headers with which one request becomes another one than its first line shows. */
const OVERRIDES: ReadonlySet<string> = new Set([
  'x-http-method-override',
  'x-http-method',
  'x-method-override',
]);
/**
 * LinkedIn's own header for the kind of a call: only what TADL sends, with its method. `DELETE` (a
 * creative that is a draft) goes with that method alone, so it shows no less than the first line.
 */
const RESTLI_METHODS: Readonly<Record<string, string>> = {
  FINDER: 'GET',
  PARTIAL_UPDATE: 'POST',
  BATCH_PARTIAL_UPDATE: 'POST',
  BATCH_CREATE: 'POST',
  DELETE: 'DELETE',
};
/**
 * By these two LinkedIn reads a request: the version of its API and that of its notation. The look at
 * the account (`accounts.ts`) reads it by the same two, so only the values the wire writes go out.
 * They stand here a second time on purpose: `platforms/linkedin/door.test.ts` holds them equal to the
 * wire, so a new version of the wire is seen there first.
 */
export const LINKEDIN_HEADERS = {
  'linkedin-version': '202611',
  'x-restli-protocol-version': '2.0.0',
} as const;
const PLACEHOLDER_START = '{{secret:';
const PLACEHOLDER = /\{\{secret:([A-Za-z]+)\}\}/g;

/** LinkedIn's address for the bytes of a picture: the only path of that host a secret may go to. */
const UPLOAD_HOST = 'www.linkedin.com';
const UPLOAD_PATH = '/dms-uploads/';

export interface AddressParts {
  host: string;
  /** As written, from the first `/`. */
  path: string;
  /** As written, without the `?`; null when there is none. */
  query: string | null;
}

/**
 * The parts of an address in the one form that is accepted: `https`, a lower-case host, no port,
 * user or fragment, and a path that a URL parser leaves as it is (no dot segment, no `\`, no
 * white space). Else null. Placeholders may stand in path and query.
 */
export function addressParts(url: string): AddressParts | null {
  if (typeof url !== 'string' || /[^\x21-\x7e]|[\\#]/.test(url)) return null;
  const hit = /^https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)(\/[^?]*)(?:\?(.*))?$/.exec(url);
  if (!hit) return null;
  const [, host = '', path = '', query] = hit;
  const plain = path.replace(PLACEHOLDER, 'x');
  try {
    const parsed = new URL(`https://${host}${plain}`);
    if (parsed.host !== host || parsed.pathname !== plain) return null;
  } catch {
    return null;
  }
  return { host, path, query: query ?? null };
}

/** The bytes of a picture on their way to LinkedIn: an address nobody but LinkedIn can read. */
export const isUpload = (at: AddressParts): boolean =>
  at.host === UPLOAD_HOST && at.path.startsWith(UPLOAD_PATH);

/** A host that is no API: an address there is its own right to read. */
export const isDownloadHost = (platform: BuiltAdsPlatform, host: string): boolean =>
  ADS_PLATFORMS[platform].hosts.some((h) => h.startsWith('*.') && host.endsWith(h.slice(1)));

/** The members of a query, names and values still encoded. */
export const queryMembers = (query: string | null): [name: string, value: string][] =>
  (query ?? '').split('&').flatMap((pair): [string, string][] => {
    if (pair === '') return [];
    const at = pair.indexOf('=');
    return [at < 0 ? [pair, ''] : [pair.slice(0, at), pair.slice(at + 1)]];
  });

/** A member name as the platforms read it: decoded, lower case, without `[...]`. Null: unreadable. */
export function memberName(raw: string): string | null {
  try {
    return decodeURIComponent(raw.replaceAll('+', ' ')).trim().toLowerCase().replace(/\[.*$/s, '');
  } catch {
    return null;
  }
}

/** A body as text; null when its bytes are no UTF-8. */
export function bodyText(body: string | Uint8Array | undefined): string | null {
  if (body === undefined) return '';
  if (typeof body === 'string') return body;
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body);
  } catch {
    return null;
  }
}

/** Whether `inner`, a host or `*.` pattern, names nothing beyond `outer`. */
const within = (inner: string, outer: string): boolean =>
  inner === outer ||
  (outer.startsWith('*.') && inner.length >= outer.length && inner.endsWith(outer.slice(1)));

/**
 * The request as it is now, apart from the caller's objects: what was checked is what is sent, also
 * when the caller's code changes its own object while a slot, a token or `owned` is waited for. A
 * function of the caller (`accountOf`) gets a copy of its own. The `slice` of a `Buffer` is no copy.
 */
export const copyOf = (request: WireRequest): WireRequest => ({
  ...request,
  headers: { ...request.headers },
  secrets: [...request.secrets],
  ...(request.body instanceof Uint8Array ? { body: new Uint8Array(request.body) } : {}),
});

function refuse(text: string): never {
  throw new TypeError(`advertising request: ${text}`);
}

const sizeOk = (value: unknown, max: number): boolean =>
  value === undefined || (Number.isInteger(value) && Number(value) >= 1 && Number(value) <= max);

/** Everything that can be said of a request without its secrets. Throws a `TypeError`, or not. */
export function checkRequest(
  platform: BuiltAdsPlatform,
  hosts: readonly string[],
  request: WireRequest,
): void {
  const table = ADS_PLATFORMS[platform].hosts;
  if (hosts.some((host) => !table.some((known) => within(host, known))))
    refuse('a host outside the table');
  if (!METHODS.has(request.method)) refuse('method');
  const at = addressParts(request.url);
  if (at === null) refuse('address');
  if (!hosts.some((host) => within(at.host, host))) refuse('host');

  checkHeaders(platform, request);
  if (platform === 'linkedin') checkLinkedinHeaders(at, request);
  checkPlaceholders(platform, at, request);
  if (platform === 'meta') checkMetaMembers(at, request.body);
  // No wire writes a query for Google, whose servers also read system parameters there.
  if (platform === 'google' && at.query !== null) refuse('query');

  if (!sizeOk(request.maxRequestBytes, MAX_REQUEST_BYTES)) refuse('maxRequestBytes');
  if (!sizeOk(request.maxResponseBytes, MAX_RESPONSE_BYTES)) refuse('maxResponseBytes');
  const { body } = request;
  if (body === undefined) return;
  if (!isUpload(at)) checkContentType(request);
  if (typeof body !== 'string' && !(body instanceof Uint8Array)) refuse('body');
  if (Buffer.byteLength(body) > (request.maxRequestBytes ?? DEFAULT_REQUEST_BYTES))
    refuse('body too large');
  if (bytesText(body).includes(PLACEHOLDER_START)) refuse('a placeholder in the body');
}

/**
 * A body is read here as JSON, so it must go out as JSON: with the type of a form a platform would
 * look for members inside the texts of the body, where nobody looked for ids.
 */
function checkContentType({ headers }: WireRequest): void {
  const type = Object.entries(headers).find(([name]) => name.toLowerCase() === 'content-type');
  if (!/^application\/json(?:; ?charset=utf-8)?$/i.test(type?.[1] ?? '')) refuse('content type');
}

function checkHeaders(platform: BuiltAdsPlatform, request: WireRequest): void {
  const seen = new Set<string>();
  for (const [name, value] of Object.entries(request.headers)) {
    const lower = name.toLowerCase();
    if (!HEADER_NAME.test(name) || typeof value !== 'string' || BAD_HEADER_VALUE.test(value))
      refuse('header');
    if (seen.has(lower)) refuse('header repeated');
    seen.add(lower);
    if (OVERRIDES.has(lower)) refuse('method override');
    if (lower === 'x-restli-method') {
      const fits =
        platform === 'linkedin' &&
        Object.hasOwn(RESTLI_METHODS, value) &&
        RESTLI_METHODS[value] === request.method;
      if (!fits) refuse('method override');
    }
  }
}

/** `LINKEDIN_HEADERS` exactly, after `checkHeaders`: none is there twice. An upload may have none. */
function checkLinkedinHeaders(at: AddressParts, { headers }: WireRequest): void {
  const sent = new Map(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
  for (const [name, right] of Object.entries(LINKEDIN_HEADERS)) {
    const value = sent.get(name);
    if (value === undefined ? at.host !== UPLOAD_HOST : value !== right) refuse('version');
  }
}

function checkPlaceholders(
  platform: BuiltAdsPlatform,
  at: AddressParts,
  request: WireRequest,
): void {
  const places = [request.url, ...Object.values(request.headers)];
  const starts = places.reduce((sum, text) => sum + text.split(PLACEHOLDER_START).length - 1, 0);
  const names = places.flatMap((text) => [...text.matchAll(PLACEHOLDER)].map((m) => m[1] ?? ''));
  const listed: readonly string[] = request.secrets;
  const used = new Set(names);
  const same =
    names.length === starts &&
    listed.length === used.size &&
    listed.every((name) => used.has(name)) &&
    new Set(listed).size === listed.length;
  if (!same) refuse('placeholders');
  const known: readonly string[] = PLATFORM_SECRETS[platform];
  if (listed.some((name) => !known.includes(name))) refuse('a secret the platform does not have');
  if (listed.length === 0) return;
  if (isDownloadHost(platform, at.host)) refuse('a secret for a download host');
  // An encoded slash or dot could lead out of the folder again at the far end.
  if (at.host === UPLOAD_HOST && (!isUpload(at) || /%(?:2e|2f|5c)/i.test(at.path)))
    refuse('a secret for this path');
}

/**
 * Meta runs `batch`, and may read `method`, wherever they stand in query or body. An
 * `access_token` there would send the request as somebody else than the header says.
 */
function checkMetaMembers(at: AddressParts, body: WireRequest['body']): void {
  const names = queryMembers(at.query).map(([name]) => memberName(name));
  if (body !== undefined) {
    let read: unknown;
    try {
      read = JSON.parse(bodyText(body) ?? '');
    } catch {
      read = null;
    }
    // Only a JSON object can be searched: a form or a multipart body could hold either member.
    if (read === null || typeof read !== 'object' || Array.isArray(read)) refuse('body');
    names.push(...Object.keys(read as object).map(memberName));
  }
  if (names.some((name) => name === null || name === 'method' || name === 'batch'))
    refuse('method override');
  if (names.includes('access_token')) refuse('a second credential');
}

/** Each byte as one character, as `secretForms` has them. */
const bytesText = (body: string | Uint8Array): string =>
  (typeof body === 'string'
    ? Buffer.from(body, 'utf8')
    : Buffer.from(body.buffer, body.byteOffset, body.byteLength)
  ).toString('latin1');

/**
 * Refuses a body that holds any of `values` (`WireSecrets.all`), in any form of `secretForms`: a
 * credential goes into address and headers only, where the gate keeps it out of its record.
 */
export function checkBodyForSecrets(request: WireRequest, values: readonly string[]): void {
  if (request.body === undefined) return;
  const text = bytesText(request.body);
  if (values.some((value) => secretForms(value).some((form) => text.includes(form))))
    refuse('a credential in the body');
}
