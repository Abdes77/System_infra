// The VIES adapter (autobuild/steps/T15VS02.md, design part 15, D13 and 4.3): the only place that
// knows how a VAT number is checked against the European Commission's VIES service. Local work,
// tests and the browser suites use the fixture (no network); hosted environments ask VIES.
//
// `VIES_SOURCE` is `vies`, `fixture` or `off` (`null`). Unset, it is `fixture` when `APP_ENV` is
// `development` or `test`, otherwise `vies` (as `fx.ts`). `VIES_URL` is operator configuration,
// never tenant data. The request goes through `vendorRequest` (`vendor-http.ts`): a time bound
// (8 s over the whole request), a byte bound (1 MiB) and no redirect followed. Only a clear
// answer is `valid` or `invalid`; anything else (a member state error, a timeout, a non-200
// status, a body that is not the expected JSON) is `unavailable` and never throws, so the caller
// never stores "VIES unavailable" as evidence (D13). A 200 answer is clear only when nothing in
// it contradicts `valid`: a `countryCode` other than the code sent, a `userError` that is not
// `VALID` / `INVALID` to match, an `errorWrappers` that is not a list or an `actionSucceed`
// that is not `true` make it `unavailable` with `bad_answer` (T15VS07).
//
// The fixture says: a number starting with `000` is unavailable; a number whose last character is
// an even digit is valid (name `Fixture <code sent> <number>`, request identifier `FIX-<number>`);
// every other number is invalid. Swedish VAT numbers end in `01`, so the fixture never says a
// Swedish number is valid: for a valid fixture answer use another member state's number (for
// example `DE123456788`).
//
// The caller normalizes its input first; a country or number that is still malformed here is a
// programming error and throws a `RangeError` before any network call.

import { VendorHttpError, vendorRequest } from './vendor-http.js';

export interface ViesQuery {
  country: string;
  number: string;
  requester?: { country: string; number: string };
}

export interface ViesAnswer {
  status: 'valid' | 'invalid' | 'unavailable';
  name?: string;
  address?: string;
  requestIdentifier?: string;
  /** UTC, ISO 8601. */
  checkedAt: string;
  detail?: string;
}

export interface ViesAdapter {
  source: 'vies' | 'fixture';
  check(q: ViesQuery): Promise<ViesAnswer>;
}

export interface ViesAdapterOptions {
  fetch?: typeof fetch;
  now?: () => Date;
  timeoutMs?: number;
  maxBytes?: number;
}

export const VIES_DEFAULT_URL =
  'https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number';
/** How long one check may take, reading the body included. */
export const VIES_DEFAULT_TIMEOUT_MS = 8_000;
/** The largest response body accepted (a real answer is under 1 KB). */
export const VIES_DEFAULT_MAX_BYTES = 1024 * 1024;

const SOURCES = ['vies', 'fixture', 'off'] as const;
type ViesSource = (typeof SOURCES)[number];
/** The environments that run only on a developer's machine or in CI (as `fx.ts`). */
const LOCAL_ENVS = new Set(['development', 'test']);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '[::1]', '::1', 'localhost']);

function sourceOf(env: Record<string, string | undefined>): ViesSource {
  const raw = (env.VIES_SOURCE ?? '').trim();
  if (raw === '') {
    return LOCAL_ENVS.has((env.APP_ENV ?? '').trim().toLowerCase()) ? 'fixture' : 'vies';
  }
  if ((SOURCES as readonly string[]).includes(raw)) return raw as ViesSource;
  throw new Error(`vies: VIES_SOURCE must be one of ${SOURCES.join(', ')}`);
}

/** The operator's VIES_URL: https, or http only to a loopback host; no user info. */
function urlOf(env: Record<string, string | undefined>): URL {
  const raw = (env.VIES_URL ?? '').trim() || VIES_DEFAULT_URL;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('vies: VIES_URL is not a valid URL');
  }
  if (url.username !== '' || url.password !== '') {
    throw new Error('vies: VIES_URL must not contain user info');
  }
  const loopbackHttp = url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);
  if (url.protocol !== 'https:' && !loopbackHttp) {
    throw new Error('vies: VIES_URL must be https (http only for a loopback host)');
  }
  return url;
}

/** The adapter VIES_SOURCE chooses, or `null` when it is `off`. */
export function viesAdapter(
  env: Record<string, string | undefined> = process.env,
  opts: ViesAdapterOptions = {},
): ViesAdapter | null {
  const source = sourceOf(env);
  if (source === 'off') return null;
  const now = opts.now ?? (() => new Date());
  if (source === 'fixture') {
    return {
      source: 'fixture',
      check: async (q) => {
        const { code, number } = clean(q);
        if (q.requester) cleanRequester(q.requester);
        return fixtureAnswer(code, number, now().toISOString());
      },
    };
  }
  const url = urlOf(env);
  const fetchFn: typeof fetch = opts.fetch ?? ((input, init) => fetch(input, init));
  const limits = {
    timeoutMs: opts.timeoutMs ?? VIES_DEFAULT_TIMEOUT_MS,
    maxBytes: opts.maxBytes ?? VIES_DEFAULT_MAX_BYTES,
  };
  return {
    source: 'vies',
    check: async (q) => {
      const { code, number } = clean(q);
      const requester = q.requester ? cleanRequester(q.requester) : undefined;
      const body: Record<string, string> = { countryCode: code, vatNumber: number };
      if (requester) {
        body.requesterMemberStateCode = requester.code;
        body.requesterNumber = requester.number;
      }
      return liveAnswer(fetchFn, url, body, limits, now().toISOString());
    },
  };
}

// ---------- input ----------

/** The code VIES uses for a country: Greece is `EL`, whether `GR` or `EL` was given. */
function cleanCode(country: string): string {
  const code = String(country).trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) throw new RangeError('vies: country must be two letters');
  return code === 'GR' ? 'EL' : code;
}

function cleanNumber(code: string, raw: string): string {
  let number = String(raw).trim().toUpperCase().replace(/\s+/g, '');
  const prefixes = code === 'EL' ? ['EL', 'GR'] : [code];
  for (const prefix of prefixes) {
    if (number.startsWith(prefix)) {
      number = number.slice(prefix.length);
      break;
    }
  }
  if (!/^[A-Z0-9+*]{2,14}$/.test(number)) {
    throw new RangeError('vies: number must be 2 to 14 letters, digits, + or *');
  }
  return number;
}

function cleanParty(country: string, number: string): { code: string; number: string } {
  const code = cleanCode(country);
  return { code, number: cleanNumber(code, number) };
}

const clean = (q: ViesQuery) => cleanParty(q.country, q.number);
const cleanRequester = (r: { country: string; number: string }) => cleanParty(r.country, r.number);

// ---------- fixture ----------

function fixtureAnswer(code: string, number: string, checkedAt: string): ViesAnswer {
  if (number.startsWith('000')) return { status: 'unavailable', checkedAt, detail: 'fixture' };
  const requestIdentifier = `FIX-${number}`;
  const last = number.charAt(number.length - 1);
  if (/[02468]/.test(last)) {
    return { status: 'valid', name: `Fixture ${code} ${number}`, requestIdentifier, checkedAt };
  }
  return { status: 'invalid', requestIdentifier, checkedAt };
}

// ---------- live ----------

async function liveAnswer(
  fetchFn: typeof fetch,
  url: URL,
  body: Record<string, string>,
  limits: { timeoutMs: number; maxBytes: number },
  checkedAt: string,
): Promise<ViesAnswer> {
  const unavailable = (detail: string): ViesAnswer => ({
    status: 'unavailable',
    checkedAt,
    detail,
  });
  let res: Awaited<ReturnType<typeof vendorRequest>>;
  try {
    res = await vendorRequest(
      fetchFn,
      url,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body),
      },
      limits,
    );
  } catch (error) {
    return unavailable(error instanceof VendorHttpError ? error.kind : 'network');
  }
  if (res.status !== 200) {
    // VIES answers a member state's error with a 500 (or 400) whose JSON carries the code
    // (`actionSucceed: false`, `errorWrappers`): that code is the detail; any other body is not read.
    const o = parseObject(res.text);
    const marker = o ? errorMarker(o) : undefined;
    return unavailable(
      marker !== undefined && marker !== 'vies_error' ? marker : `http_${res.status}`,
    );
  }

  let json: unknown;
  try {
    json = JSON.parse(res.text);
  } catch {
    return unavailable('bad_answer');
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    return unavailable('bad_answer');
  }
  const o = json as Record<string, unknown>;

  const marker = errorMarker(o);
  if (marker !== undefined) return unavailable(marker);
  // An answer about another country (`EL` is sent for Greece) is no answer to this question; an
  // answer without `countryCode` is judged on the rest (T15VS07).
  if (o.countryCode !== undefined && o.countryCode !== body.countryCode) {
    return unavailable('bad_answer');
  }
  if (typeof o.valid !== 'boolean') return unavailable('bad_answer');
  if (!consistent(o, o.valid)) return unavailable('bad_answer');

  const answer: ViesAnswer = { status: o.valid ? 'valid' : 'invalid', checkedAt };
  const name = text(o.name);
  const address = text(o.address);
  const requestIdentifier = text(o.requestIdentifier);
  if (name) answer.name = name;
  if (address) answer.address = address;
  if (requestIdentifier) answer.requestIdentifier = requestIdentifier;
  return answer;
}

/** The body as a JSON object, or undefined when it is not one. */
function parseObject(raw: string): Record<string, unknown> | undefined {
  try {
    const json: unknown = JSON.parse(raw);
    return typeof json === 'object' && json !== null && !Array.isArray(json)
      ? (json as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/** A string, trimmed; undefined when it is not a string, empty or VIES's `---` placeholder. */
function text(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' || trimmed === '---' ? undefined : trimmed;
}

const ERROR_CODE = /^[A-Z_]{1,40}$/;

/**
 * False when a field beside `valid` contradicts it or has a shape VIES never sends: a `userError`
 * other than `VALID` with `valid: true` or `INVALID` with `valid: false` (a string one that is not
 * an error code, or one that is not a string), an `errorWrappers` that is not a list, or an
 * `actionSucceed` that is not `true`. Only a clear answer is evidence (D13, T15VS07); `null` is
 * read as absent, and an empty `errorWrappers` list is no marker (T15VS02).
 */
function consistent(o: Record<string, unknown>, valid: boolean): boolean {
  const present = (value: unknown) => value !== undefined && value !== null;
  if (present(o.userError)) {
    const expected = valid ? 'VALID' : 'INVALID';
    if (typeof o.userError !== 'string' || o.userError.trim() !== expected) return false;
  }
  if (present(o.errorWrappers) && !Array.isArray(o.errorWrappers)) return false;
  if (present(o.actionSucceed) && o.actionSucceed !== true) return false;
  return true;
}

/** VIES's error code (or `vies_error`) when the answer carries an error marker, else undefined. */
function errorMarker(o: Record<string, unknown>): string | undefined {
  const userError = typeof o.userError === 'string' ? o.userError.trim() : undefined;
  const wrappers = Array.isArray(o.errorWrappers) ? o.errorWrappers : [];
  const marked =
    (userError !== undefined && userError !== 'VALID' && userError !== 'INVALID') ||
    o.actionSucceed === false ||
    wrappers.length > 0;
  if (!marked) return undefined;
  const wrapped = wrappers
    .map((w) =>
      typeof w === 'object' && w !== null ? (w as { error?: unknown }).error : undefined,
    )
    .find((e): e is string => typeof e === 'string');
  for (const candidate of [userError, wrapped?.trim()]) {
    if (
      candidate !== undefined &&
      candidate !== 'VALID' &&
      candidate !== 'INVALID' &&
      ERROR_CODE.test(candidate)
    ) {
      return candidate;
    }
  }
  return 'vies_error';
}
