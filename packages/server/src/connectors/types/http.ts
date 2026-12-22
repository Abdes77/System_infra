// The `http` connector (docs/design/part-08.md 2.13 and 4.2): calls to the one HTTPS host a
// tenant enters as `baseUrl`. The path of a call is appended to the path of `baseUrl` and must
// stay under it; authentication is a header whose value holds a secret placeholder that only the
// gate fills in. The `idempotency-key` header is added by `callConnector`, not here.
import type { Json, JsonObject } from '@erp/config';
import type { EgressMethod, EgressResponse } from '@erp/egress';
import { ConnectorInputError, type DeclaredOutput, defineConnector } from '../registry.ts';

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export const HTTP_AUTH = ['none', 'bearer', 'basic', 'header'] as const;

/** An HTTP header name (RFC 9110 token). */
const HEADER_NAME = "[A-Za-z0-9!#$%&'*+.^_`|~-]+";
const HEADER_NAME_RE = new RegExp(`^${HEADER_NAME}$`);
const MAX_PATH = 2048;
const MAX_URL = 2048;

const L = (key: string) => `connectors:http.${key}`;

// What a path may not hold, before any URL is built: a parent segment, an empty segment, a
// backslash, a scheme, a fragment or query, a control character, an encoded dot, slash or
// backslash (also inside `.%2e`), and a secret placeholder.
const PATH_REFUSED: readonly RegExp[] = [
  /\.\./,
  /\/\//,
  /\\/,
  /[a-z][a-z0-9+.-]*:\//i,
  /#/,
  /\?/,
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it refuses
  /[\u0000-\u001f\u007f]/,
  /%(2e|2f|5c)/i,
  /\{\{/,
];

/** The path of a call, checked: '' for none (the base URL itself). */
function checkedPath(raw: Json | undefined): string {
  if (raw === undefined || raw === null || raw === '') return '';
  if (typeof raw !== 'string' || raw.length > MAX_PATH || !raw.startsWith('/')) {
    throw new ConnectorInputError('invalid_path', 'path');
  }
  if (PATH_REFUSED.some((re) => re.test(raw)))
    throw new ConnectorInputError('invalid_path', 'path');
  return raw;
}

/** Whether `url` has the origin of `base` and a pathname under the base path on a segment boundary. */
export function insideBase(base: URL, url: URL): boolean {
  if (url.origin !== base.origin) return false;
  const basePath = base.pathname.replace(/\/+$/, '');
  if (basePath === '') return true;
  return url.pathname === basePath || url.pathname.startsWith(`${basePath}/`);
}

function baseOf(settings: JsonObject): URL {
  const raw = settings.baseUrl;
  if (typeof raw !== 'string' || raw.length > MAX_URL) {
    throw new ConnectorInputError('invalid_setting', 'settings.baseUrl');
  }
  let base: URL;
  try {
    base = new URL(raw);
  } catch {
    throw new ConnectorInputError('invalid_setting', 'settings.baseUrl');
  }
  if (
    base.protocol !== 'https:' ||
    base.username !== '' ||
    base.password !== '' ||
    base.search !== '' ||
    base.hash !== ''
  ) {
    throw new ConnectorInputError('invalid_setting', 'settings.baseUrl');
  }
  return base;
}

function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The URL of a call: the base URL, the path appended to its path, then the query. */
export function buildUrl(settings: JsonObject, input: JsonObject): string {
  const base = baseOf(settings);
  const path = checkedPath(input.path);
  const basePath = base.pathname.replace(/\/+$/, '');
  let url: URL;
  try {
    url = new URL(
      path === '' ? `${base.origin}${base.pathname}` : `${base.origin}${basePath}${path}`,
    );
  } catch {
    throw new ConnectorInputError('invalid_path', 'path');
  }
  const query = input.query;
  if (query !== undefined && query !== null) {
    if (!isObject(query)) throw new ConnectorInputError('invalid_query', 'query');
    for (const [name, value] of Object.entries(query)) {
      if (typeof value === 'string') url.searchParams.append(name, value);
      else if (typeof value === 'number' || typeof value === 'boolean') {
        url.searchParams.append(name, String(value));
      } else throw new ConnectorInputError('invalid_query', `query.${name}`);
    }
  }
  if (!insideBase(base, url)) throw new ConnectorInputError('invalid_path', 'path');
  return url.href;
}

/** The input headers by lower-case name; no placeholder, no control character. */
function inputHeaders(raw: Json | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (raw === undefined || raw === null) return out;
  if (!isObject(raw)) throw new ConnectorInputError('invalid_headers', 'headers');
  for (const [name, value] of Object.entries(raw)) {
    if (
      !HEADER_NAME_RE.test(name) ||
      typeof value !== 'string' ||
      value.includes('{{') ||
      // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it refuses
      /[\u0000-\u0008\u000a-\u001f\u007f]/.test(value)
    ) {
      throw new ConnectorInputError('invalid_headers', `headers.${name}`);
    }
    out.set(name.toLowerCase(), value);
  }
  return out;
}

/** The authentication header of the connection's settings, with its secret placeholder. */
function authHeader(settings: JsonObject): [string, string] | null {
  const auth = settings.auth ?? 'none';
  switch (auth) {
    case 'none':
      return null;
    case 'bearer':
      return ['authorization', 'Bearer {{secret:token}}'];
    case 'basic':
      return ['authorization', 'Basic {{secret:basic}}'];
    case 'header': {
      const name = settings.authHeader;
      if (typeof name !== 'string' || !HEADER_NAME_RE.test(name)) {
        throw new ConnectorInputError('invalid_setting', 'settings.authHeader');
      }
      return [name.toLowerCase(), '{{secret:token}}'];
    }
    default:
      throw new ConnectorInputError('invalid_setting', 'settings.auth');
  }
}

/** RFC 6901: the value at `pointer` in `doc`, or undefined. */
export function readPointer(doc: Json, pointer: string): Json | undefined {
  if (pointer === '') return doc;
  if (!pointer.startsWith('/')) return undefined;
  let node: Json | undefined = doc;
  for (const raw of pointer.slice(1).split('/')) {
    const token = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    if (Array.isArray(node)) {
      if (!/^(0|[1-9]\d*)$/.test(token)) return undefined;
      node = node[Number(token)];
    } else if (isObject(node)) {
      node = Object.hasOwn(node, token) ? node[token] : undefined;
    } else return undefined;
    if (node === undefined) return undefined;
  }
  return node;
}

/** A value converted to a declared output type, else null (empty). */
export function convertOutput(value: Json | undefined, type: string): Json {
  if (value === undefined || value === null) return null;
  switch (type) {
    case 'text':
      if (typeof value === 'string') return value;
      if (typeof value === 'number' || typeof value === 'boolean') return String(value);
      return JSON.stringify(value);
    case 'number': {
      if (typeof value === 'number') return Number.isFinite(value) ? value : null;
      if (typeof value === 'string' && value.trim() !== '') {
        const n = Number(value);
        return Number.isFinite(n) ? n : null;
      }
      return null;
    }
    case 'boolean':
      if (typeof value === 'boolean') return value;
      if (value === 'true') return true;
      if (value === 'false') return false;
      return null;
    case 'date': {
      if (typeof value !== 'string') return null;
      const ms = Date.parse(value);
      return Number.isNaN(ms) ? null : new Date(ms).toISOString();
    }
    default:
      return null;
  }
}

/** `status`, then each declared JSON pointer of the response body converted to its type. */
export function readDeclared(
  res: EgressResponse,
  declared: readonly DeclaredOutput[] = [],
): Record<string, Json> {
  const out: Record<string, Json> = { status: res.status };
  let doc: Json | undefined;
  let parsed = false;
  for (const d of declared) {
    if (Object.hasOwn(out, d.name)) continue;
    if (!parsed) {
      parsed = true;
      try {
        doc = JSON.parse(new TextDecoder().decode(res.body)) as Json;
      } catch {
        doc = undefined;
      }
    }
    // An own data property even for a name like `__proto__`, which plain assignment would turn
    // into a change of the object's prototype.
    Object.defineProperty(out, d.name, {
      value: convertOutput(doc === undefined ? undefined : readPointer(doc, d.pointer), d.type),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

export const http = defineConnector({
  key: 'http',
  feature: 'connectors.http',
  nameKey: L('name'),
  hosts: { fromSetting: 'baseUrl' },
  settings: [
    { name: 'baseUrl', type: 'url', labelKey: L('settings.baseUrl'), required: true, max: MAX_URL },
    {
      name: 'auth',
      type: 'choice',
      labelKey: L('settings.auth'),
      required: true,
      options: [...HTTP_AUTH],
    },
    {
      name: 'authHeader',
      type: 'text',
      labelKey: L('settings.authHeader'),
      requiredWhen: { field: 'auth', equals: 'header' },
      max: 64,
      pattern: HEADER_NAME,
    },
  ],
  secrets: [
    { name: 'token', labelKey: L('secrets.token') },
    { name: 'username', labelKey: L('secrets.username') },
    { name: 'password', labelKey: L('secrets.password') },
  ],
  operations: [
    {
      key: 'request',
      labelKey: L('operations.request.label'),
      input: [
        {
          name: 'method',
          type: 'choice',
          labelKey: L('operations.request.method'),
          required: true,
          options: [...HTTP_METHODS],
        },
        { name: 'path', type: 'text', labelKey: L('operations.request.path'), max: MAX_PATH },
        { name: 'query', type: 'json', labelKey: L('operations.request.query') },
        { name: 'body', type: 'json', labelKey: L('operations.request.body') },
        { name: 'headers', type: 'json', labelKey: L('operations.request.headers') },
      ],
      output: 'declared',
      build(conn, input) {
        const method = input.method;
        if (typeof method !== 'string' || !(HTTP_METHODS as readonly string[]).includes(method)) {
          throw new ConnectorInputError('invalid_method', 'method');
        }
        const url = buildUrl(conn.settings, input);
        const headers = inputHeaders(input.headers);
        let body: string | undefined;
        if (input.body !== undefined && input.body !== null) {
          if (method === 'GET') throw new ConnectorInputError('invalid_body', 'body');
          body = JSON.stringify(input.body);
          if (!headers.has('content-type')) headers.set('content-type', 'application/json');
        }
        const auth = authHeader(conn.settings);
        if (auth) headers.set(auth[0], auth[1]);
        return {
          method: method as EgressMethod,
          url,
          headers: Object.fromEntries(headers),
          ...(body === undefined ? {} : { body }),
        };
      },
      read: (res, declared) => readDeclared(res, declared),
      // A search or a GraphQL query is a POST.
      rows: (input) => input.method === 'GET' || input.method === 'POST',
    },
  ],
  test: { operation: 'request', input: { method: 'GET' }, ok: (status) => status < 500 },
  deriveSecrets(values): Record<string, string> {
    const username = values.username;
    if (typeof username !== 'string' || username === '') return {};
    if (username.includes(':')) throw new ConnectorInputError('invalid_secret', 'secrets.username');
    const password = typeof values.password === 'string' ? values.password : '';
    return { basic: Buffer.from(`${username}:${password}`, 'utf8').toString('base64') };
  },
  // A server that decodes the `basic` header can answer `user:password` or the password in
  // clear text; the gate cleans only the base64 it injected. The user name alone is not named:
  // a short one (`api`, `admin`) would be replaced wherever an answer holds those letters.
  cleanSecrets(values): string[] {
    const password = typeof values.password === 'string' ? values.password : '';
    if (password === '') return [];
    const username = typeof values.username === 'string' ? values.username : '';
    return username === '' ? [password] : [password, `${username}:${password}`];
  },
});
