// The pinned request of the gate (docs/design/part-08.md sections 2.6 to 2.11 and 4.1).
// One DNS lookup; every answer must be public; the socket goes to the first answer through a
// `lookup` option that can only return it, with the host as TLS server name and an agent of its
// own (no proxy). Secrets are injected after every check and redacted from what comes back.
import { randomBytes } from 'node:crypto';
import dns from 'node:dns';
import https from 'node:https';
import type { LookupFunction } from 'node:net';
import { isIP } from 'node:net';
import { checkUrl, MAX_BODY_BYTES, validatePolicy } from './check.ts';
import { isHostName, normalizeHost, normalizePattern } from './hosts.ts';
import { isPublicAddress } from './ranges.ts';
import { replacer } from './replace.ts';
import {
  type CheckSettings,
  type Egress,
  type EgressCallRecord,
  EgressError,
  type EgressMethod,
  type EgressPolicy,
  type EgressRequest,
  type EgressResponse,
} from './types.ts';

export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_MAX_RESPONSE_BYTES = 1_048_576;
export const USER_AGENT = 'ERP-Connector/1';
const REDACTED = '[secret]';
const PLACEHOLDER = /\{\{secret:([^{}]*)\}\}/g;
const HAS_PLACEHOLDER = /\{\{secret:[^{}]*\}\}/;
const FORBIDDEN_HEADERS = new Set(['host', 'connection', 'transfer-encoding', 'upgrade', 'te']);
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const BAD_HEADER_VALUE = /[^\t\x20-\x7e\x80-\xff]/;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']);

/** Where the socket of a host goes instead of the checked address (tests only). */
export interface ConnectTarget {
  address: string;
  port: number;
}

/** TLS settings of a test instance: the test certificate as CA, any host name accepted. */
export interface TestTls {
  ca: string;
  checkServerIdentity: () => undefined;
}

/**
 * Options of `createEgress`. Only `blocked` and `selfDomains` are reachable from production
 * (`egressFromEnv`); the rest is set by `@erp/egress/testing` alone.
 */
export interface EgressOptions {
  blocked?: readonly string[];
  selfDomains?: readonly string[];
  /** Replaces `dns.lookup`; answers a list of addresses for a normalized host. */
  resolve?: (host: string) => Promise<string[]>;
  /** Addresses that count as public for this instance only. */
  allowAddresses?: readonly string[];
  /** Host to socket target; the checks still see the URL. */
  connect?: Readonly<Record<string, ConnectTarget>>;
  tls?: TestTls;
}

type Secrets = Readonly<Record<string, string>>;

/**
 * A function that replaces every occurrence of each non-empty value with `[secret]`; where
 * occurrences overlap, the whole stretch they cover. Its search is built here, once, for however
 * many texts it is then given.
 */
export function secretRedactor(values: Iterable<string>): (text: string) => string {
  return replacer(values, () => REDACTED);
}

/** One text cleaned as `secretRedactor` does; whoever has many texts makes one redactor for them. */
export function redactSecrets(text: string, secrets: Secrets): string {
  return secretRedactor(Object.values(secrets))(text);
}

/** What a request has injected so far: each value by name, and the names that went into a URL. */
interface Injected {
  values: Record<string, string>;
  inUrl: Set<string>;
}

/** Where a placeholder can sit in a request target: a path or a query, inside or at the end. */
const URL_SPOTS: readonly (readonly [head: string, tail: string])[] = [
  ['/zq/', '/zq'],
  ['/zq/', ''],
  ['/?zq=', '&zq'],
  ['/?zq=', ''],
];

/**
 * What the URL serializer writes for `value` between `head` and `tail` of a request target: its
 * own percent-encoding (not that of `encodeURI`), `\` as `/` in a path, tabs and line ends
 * removed, the value cut at a `#`, white space at the end of the URL removed. '' when the value
 * rewrote what stood around it (a dot segment), so there is no stretch that is the value.
 */
function serialized(head: string, value: string, tail: string): string {
  let target: string;
  try {
    const parsed = new URL(`https://zq.test${head}${value}${tail}`);
    target = `${parsed.pathname}${parsed.search}`;
  } catch {
    return '';
  }
  if (!target.startsWith(head)) return '';
  const rest = target.slice(head.length);
  // A '#' in the value ends the request target there: `tail` is not sent at all.
  if (tail === '' || value.includes('#')) return rest;
  return rest.endsWith(tail) ? rest.slice(0, rest.length - tail.length) : '';
}

/**
 * The forms an injected value can come back in: as sent; percent-encoded the way a server's own
 * encoder writes it; escaped as a JSON string (also with `\/`, as PHP writes it); and, for a
 * value that went into a URL (`sentInUrl`), the forms the URL serializer sent it in.
 */
function formsOf(value: string, sentInUrl: boolean): string[] {
  if (typeof value !== 'string' || value === '') return [];
  const forms = [value];
  try {
    forms.push(encodeURI(value), encodeURIComponent(value));
  } catch {
    // A lone surrogate has no percent-encoded form; the value itself is still redacted.
  }
  const json = JSON.stringify(value).slice(1, -1);
  forms.push(json, json.replace(/\//g, '\\/'));
  if (sentInUrl) for (const [head, tail] of URL_SPOTS) forms.push(serialized(head, value, tail));
  return forms.filter((form) => form !== '');
}

/**
 * The forms as they read in bytes taken one by one (how Node decodes response header values, and
 * how the body is searched): the UTF-8 bytes of a form, and its single bytes when it has only
 * such characters (a header value is sent that way, and a server may echo those bytes).
 */
function wireForms(forms: readonly string[]): string[] {
  const out: string[] = [];
  for (const form of forms) {
    out.push(Buffer.from(form, 'utf8').toString('latin1'));
    if (Buffer.from(form, 'latin1').toString('latin1') === form) out.push(form);
  }
  return out;
}

/** The redaction of a response: every form of every value this request injected. */
function responseForms(injected: Injected): string[] {
  const forms: string[] = [];
  for (const [name, value] of Object.entries(injected.values)) {
    forms.push(...formsOf(value, injected.inUrl.has(name)));
  }
  return wireForms(forms);
}

/** Keeps injected values out of the record of a redirected hop. */
interface Scrub {
  host: (text: string) => string;
  path: (text: string) => string;
}

/**
 * A location is written by the server, which holds every value it was sent: in the record of the
 * next hop a value in the path becomes its placeholder again, in any form the URL serializer or
 * an encoder writes it, and one in a host (lower case there) becomes `[secret]`. `origin`, the
 * host the caller named, holds no value and stays as it is.
 */
function scrubOf(injected: Injected, origin: string): Scrub {
  const names = new Map<string, string>();
  for (const [name, value] of Object.entries(injected.values)) {
    for (const form of formsOf(value, true)) if (!names.has(form)) names.set(form, name);
  }
  const host = replacer(
    [...names.keys()].map((form) => form.toLowerCase()),
    () => REDACTED,
  );
  return {
    host: (text) => (text === origin ? text : host(text)),
    path: replacer(names.keys(), (form) => `{{secret:${names.get(form) ?? ''}}}`),
  };
}

/** One timer for the whole call, redirects included. */
class Deadline {
  private expired = false;
  private readonly listeners = new Set<() => void>();
  private readonly timer: NodeJS.Timeout;

  constructor(ms: number) {
    this.timer = setTimeout(() => {
      this.expired = true;
      for (const listener of [...this.listeners]) listener();
    }, ms);
  }

  get isExpired(): boolean {
    return this.expired;
  }

  /** Calls `fn` when the time is up; returns the function that removes it. */
  onExpire(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  race<T>(work: Promise<T>, call: EgressCallRecord): Promise<T> {
    if (this.expired) return Promise.reject(new EgressError('timeout', call));
    return new Promise<T>((resolve, reject) => {
      const off = this.onExpire(() => reject(new EgressError('timeout', call)));
      work.then(
        (value) => {
          off();
          resolve(value);
        },
        (error: unknown) => {
          off();
          reject(error);
        },
      );
    });
  }

  clear(): void {
    clearTimeout(this.timer);
    this.listeners.clear();
  }
}

/** The URL of one hop, checked, with the record that may be logged. */
interface PreparedUrl {
  raw: string;
  host: string;
  port: number;
  names: string[];
  call: EgressCallRecord;
}

/** Best-effort record of a URL that failed a check: placeholders kept, no query. */
function recordOf(raw: string, method: EgressMethod): EgressCallRecord | undefined {
  const { marked, restore } = markPlaceholders(raw);
  try {
    const parsed = new URL(marked);
    return {
      method,
      host: restore(normalizeHost(parsed.hostname) || parsed.hostname),
      path: restore(parsed.pathname),
    };
  } catch {
    return undefined;
  }
}

/** Swaps each placeholder for an inert token so the URL parser shows where it sits. */
function markPlaceholders(raw: string) {
  const token = `zq${randomBytes(6).toString('hex')}`;
  const names: string[] = [];
  const marked = raw.replace(PLACEHOLDER, (_m, name: string) => {
    names.push(name);
    return `${token}${names.length - 1}x`;
  });
  const back = new RegExp(`${token}(\\d+)x`);
  // `clean` sees only the text between placeholders, never a placeholder's own name.
  const restore = (text: string, clean: (plain: string) => string = (plain) => plain) =>
    text
      .split(back)
      .map((part, i) => (i % 2 === 1 ? `{{secret:${names[Number(part)] ?? ''}}}` : clean(part)))
      .join('');
  return { token, names, marked, restore };
}

/**
 * Checks the URL of one hop with its placeholders in place: placeholders only in the path or the
 * query (anything else is `host_not_allowed`), then `checkUrl`. `scrub` (a redirected hop) keeps
 * the values the server was sent out of the record.
 */
function prepareUrl(
  raw: string,
  method: EgressMethod,
  policy: EgressPolicy,
  settings: CheckSettings,
  scrub?: Scrub,
): PreparedUrl {
  if (typeof raw !== 'string') throw new EgressError('host_not_allowed');
  const { token, names, marked, restore } = markPlaceholders(raw);
  let parsed: URL;
  try {
    parsed = new URL(marked);
  } catch {
    throw new EgressError('host_not_allowed');
  }
  const host0 = normalizeHost(parsed.hostname) || parsed.hostname;
  const call: EgressCallRecord = {
    method,
    host: restore(host0, scrub?.host),
    path: restore(parsed.pathname, scrub?.path),
  };
  if (names.length > 0) {
    const outside = `${parsed.protocol}//${parsed.username}:${parsed.password}@${parsed.host}${parsed.hash}`;
    if (outside.includes(token)) throw new EgressError('host_not_allowed', call);
  }
  const result = checkUrl(raw, policy, settings);
  if (!result.ok) throw new EgressError(result.code, call);
  if (result.host !== host0) throw new EgressError('host_not_allowed', call);
  const port = parsed.port === '' ? 443 : Number(parsed.port);
  // The host of the record is the checked host (no placeholder can sit in it), scrubbed.
  return { raw, host: result.host, port, names, call };
}

/**
 * Substitutes the secrets on the raw URL string (never on a parsed path), parses the result
 * again and refuses it when its scheme, host, port or user info differ from the checked ones.
 */
export function injectUrl(
  raw: string,
  secrets: Secrets,
  checked: { host: string; port: number },
  call?: EgressCallRecord,
): URL {
  const replaced = raw.replace(PLACEHOLDER, (_m, name: string) => {
    const value = Object.hasOwn(secrets, name) ? secrets[name] : undefined;
    if (typeof value !== 'string' || value === '') throw new EgressError('secret_unknown', call);
    return value;
  });
  let final: URL;
  try {
    final = new URL(replaced);
  } catch {
    throw new EgressError('host_not_allowed', call);
  }
  const port = final.port === '' ? 443 : Number(final.port);
  if (
    final.protocol !== 'https:' ||
    normalizeHost(final.hostname) !== checked.host ||
    port !== checked.port ||
    final.username !== '' ||
    final.password !== ''
  ) {
    throw new EgressError('host_not_allowed', call);
  }
  return final;
}

function bodyBuffer(body: string | Uint8Array | undefined): Buffer | undefined {
  if (body === undefined) return undefined;
  if (typeof body === 'string') return Buffer.from(body, 'utf8');
  // Anything else is a programming error, like a method outside EgressMethod.
  if (!(body instanceof Uint8Array)) throw new TypeError('invalid egress body');
  return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
}

/** Caller headers by lower-case name; refuses the names a caller may not set. */
function cleanHeaders(
  headers: Readonly<Record<string, string>> | undefined,
  call: EgressCallRecord,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const [name, value] of Object.entries(headers ?? {})) {
    const lower = name.toLowerCase();
    if (
      !HEADER_NAME.test(name) ||
      FORBIDDEN_HEADERS.has(lower) ||
      lower.startsWith('proxy-') ||
      typeof value !== 'string'
    ) {
      throw new EgressError('header_not_allowed', call);
    }
    // The gate sets the length of the body it sends.
    if (lower === 'content-length') continue;
    out.set(lower, value);
  }
  return out;
}

function placeholderNames(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((m) => m[1] ?? '');
}

const TLS_ERROR = /CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO_|EPROTO|ALTNAME|HOSTNAME_MISMATCH/;

interface RawResponse {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

interface Exchange {
  method: EgressMethod;
  host: string;
  port: number;
  path: string;
  address: string;
  headers: Record<string, string>;
  body: Buffer | undefined;
  maxResponseBytes: number;
  call: EgressCallRecord;
}

export function createEgress(opts: EgressOptions = {}): Egress {
  const blocked = [...(opts.blocked ?? [])];
  for (const pattern of blocked) {
    if (normalizePattern(pattern) === '') {
      throw new TypeError(`invalid blocked host pattern: ${String(pattern)}`);
    }
  }
  const settings: CheckSettings = {
    blocked,
    selfDomains: (opts.selfDomains ?? []).filter((d) => typeof d === 'string' && d !== ''),
  };
  const allowed = new Set(opts.allowAddresses ?? []);
  const connectMap = opts.connect ?? {};
  const tls = opts.tls;

  const resolve = async (host: string): Promise<string[]> => {
    if (opts.resolve) return opts.resolve(host);
    const answers = await dns.promises.lookup(host, { all: true });
    return answers.map((a) => a.address);
  };

  const exchange = (x: Exchange, deadline: Deadline): Promise<RawResponse> =>
    new Promise<RawResponse>((resolveExchange, reject) => {
      const family = isIP(x.address) === 6 ? 6 : 4;
      // The only answer this socket can get: the address that was checked.
      const pinned = ((_host: string, options: { all?: boolean }, callback: unknown) => {
        const cb = callback as (
          err: Error | null,
          address: string | { address: string; family: number }[],
          family?: number,
        ) => void;
        if (options?.all) cb(null, [{ address: x.address, family }]);
        else cb(null, x.address, family);
      }) as unknown as LookupFunction;
      const agent = new https.Agent({ keepAlive: false, maxSockets: 1 });
      let settled = false;
      let secure = false;
      // Set once the request exists; `finish` may run before that (a synchronous throw).
      let offTimer: () => void = () => {};
      const finish = (error: EgressError | undefined, value?: RawResponse) => {
        if (settled) return;
        settled = true;
        offTimer();
        agent.destroy();
        if (error) reject(error);
        else if (value) resolveExchange(value);
      };
      const fail = (err: unknown) => {
        const code = (err as { code?: unknown })?.code;
        const tlsFailure = !secure && typeof code === 'string' && TLS_ERROR.test(code);
        finish(new EgressError(tlsFailure ? 'tls' : 'connect_failed', x.call));
      };
      if (deadline.isExpired) {
        finish(new EgressError('timeout', x.call));
        return;
      }
      let req: ReturnType<typeof https.request>;
      try {
        req = https.request({
          hostname: x.host,
          port: x.port,
          method: x.method,
          path: x.path,
          headers: x.headers,
          servername: x.host,
          lookup: pinned,
          family,
          agent,
          // Said outright: NODE_TLS_REJECT_UNAUTHORIZED=0 only changes the default.
          rejectUnauthorized: true,
          ...(tls ? { ca: tls.ca, checkServerIdentity: tls.checkServerIdentity } : {}),
        });
      } catch {
        finish(new EgressError('connect_failed', x.call));
        return;
      }
      offTimer = deadline.onExpire(() => {
        req.destroy();
        finish(new EgressError('timeout', x.call));
      });
      req.on('socket', (socket) => {
        socket.once('secureConnect', () => {
          secure = true;
        });
      });
      req.on('error', fail);
      req.on('response', (res) => {
        secure = true;
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > x.maxResponseBytes) {
            res.destroy();
            req.destroy();
            finish(new EgressError('response_too_large', x.call));
            return;
          }
          chunks.push(chunk);
        });
        res.on('error', fail);
        res.on('close', () => {
          if (!res.complete) fail(undefined);
        });
        res.on('end', () => {
          const headers: Record<string, string> = {};
          for (const [name, value] of Object.entries(res.headers)) {
            if (value === undefined) continue;
            headers[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value;
          }
          finish(undefined, {
            status: res.statusCode ?? 0,
            headers,
            body: Buffer.concat(chunks),
          });
        });
      });
      req.end(x.body);
    });

  /** One hop: every check, the lookup, the secrets, the exchange. */
  const hop = async (
    prepared: PreparedUrl,
    url: string,
    method: EgressMethod,
    headers: Map<string, string>,
    body: Buffer | undefined,
    secrets: Secrets,
    policy: EgressPolicy,
    deadline: Deadline,
    injected: Injected,
  ) => {
    const { call } = prepared;
    if (body !== undefined && body.byteLength > (policy.maxRequestBytes ?? MAX_BODY_BYTES)) {
      throw new EgressError('body_too_large', call);
    }
    // DNS, once.
    let answers: string[];
    try {
      answers = await deadline.race(resolve(prepared.host), call);
    } catch (err) {
      if (err instanceof EgressError) throw err;
      throw new EgressError('dns_failed', call);
    }
    if (!Array.isArray(answers) || answers.length === 0) throw new EgressError('dns_failed', call);
    for (const address of answers) {
      if (!(isPublicAddress(address) || allowed.has(address))) {
        throw new EgressError('address_not_public', call);
      }
    }
    const address = answers[0] as string;
    // Secrets: every name known and non-empty, before connecting.
    const names = [...prepared.names];
    for (const value of headers.values()) names.push(...placeholderNames(value));
    for (const name of names) {
      const value = Object.hasOwn(secrets, name) ? secrets[name] : undefined;
      if (typeof value !== 'string' || value === '') throw new EgressError('secret_unknown', call);
    }
    const final = injectUrl(url, secrets, prepared, call);
    const sent: Record<string, string> = {};
    for (const [name, value] of headers) {
      const replaced = value.replace(PLACEHOLDER, (_m, n: string) => secrets[n] ?? '');
      if (BAD_HEADER_VALUE.test(replaced)) throw new EgressError('header_not_allowed', call);
      sent[name] = replaced;
    }
    for (const name of names) injected.values[name] = secrets[name] as string;
    for (const name of prepared.names) injected.inUrl.add(name);
    if (!('user-agent' in sent)) sent['user-agent'] = USER_AGENT;
    sent.host = prepared.port === 443 ? prepared.host : `${prepared.host}:${prepared.port}`;
    if (body !== undefined) sent['content-length'] = String(body.byteLength);
    const target = Object.hasOwn(connectMap, prepared.host) ? connectMap[prepared.host] : undefined;
    const raw = await exchange(
      {
        method,
        host: prepared.host,
        port: target ? target.port : prepared.port,
        path: `${final.pathname}${final.search}`,
        address: target ? target.address : address,
        headers: sent,
        body,
        maxResponseBytes: policy.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES,
        call,
      },
      deadline,
    );
    return { raw, final, prepared, address: target ? target.address : address };
  };

  const request = async (req: EgressRequest, policy: EgressPolicy): Promise<EgressResponse> => {
    validatePolicy(policy);
    // A method outside EgressMethod (CONNECT, TRACE, a malformed token) is a programming error.
    if (!METHODS.has(req.method)) throw new TypeError('invalid egress method');
    const started = performance.now();
    // Before the timer starts: a body of the wrong type throws here and leaves no timer behind.
    let body = bodyBuffer(req.body);
    const deadline = new Deadline(policy.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const secrets: Secrets = req.secrets ?? {};
    const injected: Injected = { values: {}, inUrl: new Set() };
    const maxRedirects = policy.maxRedirects ?? 0;
    let method = req.method;
    let url = req.url;
    let headers: Map<string, string> | undefined;
    let origin = '';
    try {
      for (let hops = 0; ; hops++) {
        const checked = prepareUrl(
          url,
          method,
          policy,
          settings,
          hops === 0 ? undefined : scrubOf(injected, origin),
        );
        if (hops === 0) origin = checked.host;
        if (headers === undefined) headers = cleanHeaders(req.headers, checked.call);
        const { raw, final, prepared, address } = await hop(
          checked,
          url,
          method,
          headers,
          body,
          secrets,
          policy,
          deadline,
          injected,
        );
        const location = raw.headers.location;
        if (REDIRECTS.has(raw.status) && maxRedirects > 0 && location !== undefined) {
          if (hops >= maxRedirects) throw new EgressError('too_many_redirects', prepared.call);
          let next: URL;
          try {
            next = new URL(location, final);
          } catch {
            throw new EgressError('host_not_allowed', prepared.call);
          }
          url = nextHopUrl(next, injected.values);
          if (
            raw.status === 303 ||
            ((raw.status === 301 || raw.status === 302) && method === 'POST')
          ) {
            if (method !== 'HEAD') method = 'GET';
            body = undefined;
            headers.delete('content-type');
          }
          if (recordOf(url, method)?.host !== prepared.host) {
            // A hop to another host never carries a header that held a placeholder.
            for (const [name, value] of headers) {
              if (HAS_PLACEHOLDER.test(value)) headers.delete(name);
            }
          }
          continue;
        }
        const forms = responseForms(injected);
        const redact = replacer(forms, () => REDACTED);
        const outHeaders: Record<string, string> = {};
        for (const [name, value] of Object.entries(raw.headers)) {
          outHeaders[name] = redact(value);
        }
        return {
          status: raw.status,
          headers: outHeaders,
          body:
            forms.length === 0
              ? new Uint8Array(raw.body)
              : new Uint8Array(Buffer.from(redact(raw.body.toString('latin1')), 'latin1')),
          address,
          ms: Math.round(performance.now() - started),
          call: prepared.call,
        };
      }
    } catch (err) {
      if (err instanceof EgressError) throw err;
      throw new EgressError(deadline.isExpired ? 'timeout' : 'connect_failed');
    } finally {
      deadline.clear();
    }
  };

  return {
    check: (url, policy) => checkUrl(url, policy, settings),
    request,
  };
}

/**
 * The URL of the next hop: braces from the server are escaped so a location can never ask for a
 * secret, and the values this request injected become their placeholders again so no record of
 * the hop holds a value.
 */
function nextHopUrl(next: URL, injected: Record<string, string>): string {
  const escapeBraces = (text: string) => text.replace(/\{/g, '%7B').replace(/\}/g, '%7D');
  const names = new Map<string, string>();
  for (const [name, value] of Object.entries(injected)) {
    if (!names.has(value)) names.set(value, name);
  }
  // 'exact': each placeholder stands for one whole value, so the next hop sends the same target.
  const restore = replacer(
    names.keys(),
    (value) => `{{secret:${names.get(value) ?? ''}}}`,
    'exact',
  );
  const target = escapeBraces(`${next.pathname}${next.search}`);
  // The first slash stays: a placeholder straight after the host would be one before the path.
  const pathQuery = `${target.slice(0, 1)}${restore(target.slice(1))}`;
  const user =
    next.username !== '' || next.password !== ''
      ? `${next.username}${next.password ? `:${next.password}` : ''}@`
      : '';
  return `${next.protocol}//${user}${next.host}${pathQuery}`;
}

/** Splits a comma list of host patterns; an invalid entry throws. */
function blockedHosts(list: string | undefined): string[] {
  if (list === undefined) return [];
  const out: string[] = [];
  for (const entry of list.split(',')) {
    const pattern = entry.trim();
    if (pattern === '') continue;
    if (normalizePattern(pattern) === '') {
      throw new TypeError(`EGRESS_BLOCKED_HOSTS: invalid host pattern "${pattern}"`);
    }
    out.push(pattern);
  }
  return out;
}

function withoutPort(domain: string | undefined): string | undefined {
  if (domain === undefined) return undefined;
  const d = domain.trim();
  if (d.startsWith('[')) return undefined;
  return d.replace(/:\d*$/, '');
}

/**
 * The domain the tenants' websites live under (`SITES_DOMAIN`), in the form hosts are compared in;
 * null when it is empty or no host name. A name of one label is none either: `net` would refuse
 * every host of that ending.
 */
export function sitesDomainFromEnv(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const domain = normalizeHost(withoutPort(env.SITES_DOMAIN) ?? '');
  return isHostName(domain) && domain.includes('.') ? domain : null;
}

/**
 * The gate of a process, from its environment: the block list and the platform's own domains.
 * No variable can add a resolver, a connect map or allowed addresses.
 */
export function egressFromEnv(env: Record<string, string | undefined> = process.env): Egress {
  const blocked = blockedHosts(env.EGRESS_BLOCKED_HOSTS);
  // A port on any of them is removed: with it the name would match no host and guard nothing.
  const selfDomains = [
    env.APP_DOMAIN,
    env.TENANT_DOMAIN,
    env.FALLBACK_EMAIL_DOMAIN,
    env.FILES_DOMAIN,
    sitesDomainFromEnv(env) ?? undefined,
  ]
    .map(withoutPort)
    .filter((d): d is string => typeof d === 'string' && d !== '');
  return createEgress({ blocked, selfDomains });
}
