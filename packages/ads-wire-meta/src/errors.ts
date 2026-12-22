// How every answer of Meta is read (Q41.709): its error first, then what the operation wants of it.
// The numbers and their classes are the table "Error codes" of
// docs/research/advertising-wire-meta.md; only numbers decide, never the text of a message.
import { parseJson, readJson, wellFormed } from './json.ts';
import type { WireAnswer, WireError, WireErrorClass, WireResponse } from './wire.ts';

const MAX_MESSAGE = 1_000;
const MAX_CODE = 100;

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Meta does not say whether its long numbers are a code or a subcode, so both are compared. */
const LONG = 1_000_000;

interface Row {
  class: WireErrorClass;
  codes: readonly number[];
  /** `<code>/<subcode>` where only both together mean this. */
  pairs?: readonly string[];
}

/** Named codes that go before Meta's mark `is_transient`. The first row that fits wins. */
const NAMED: readonly Row[] = [
  { class: 'auth', codes: [102, 104, 190, 457, 459, 483] },
  { class: 'quota', codes: [3979], pairs: ['17/1885172'] },
  { class: 'rate', codes: [4, 17, 32, 341, 613, ...range(80_000, 80_014)] },
  {
    class: 'permission',
    codes: [3, 10, ...range(200, 299), 415, 3980, 1815199, 1815694, 2708008],
    pairs: ['100/3191001'],
  },
  { class: 'policy', codes: [368, 500, 1404078, 1404163, 2490427, 2490468, 2859015] },
  { class: 'billing', codes: [23007] },
  { class: 'notFound', codes: [803], pairs: ['100/33'] },
  { class: 'conflict', codes: [506, 3936, 3944, 6200, 6202] },
  { class: 'invalid', codes: [], pairs: ['1/99', '2/1504041', '2/1504042'] },
];
const TRANSIENT: Row = { class: 'transient', codes: [1, 2, 3902, 6001] };
const LAST: readonly Row[] = [
  { class: 'unknown', codes: [300, 1150, 5000, 3910001] },
  {
    class: 'invalid',
    codes: [
      ...[100, 105, 194, 351, 352, 382, 389, 2500, 2607, 2635, 2641, 2642, 2695, 3001, 3018, 6000],
      ...[1349016, 1487007, 1487033, 1487056, 1487506, 1487534, 1487566, 1487901, 1487990],
      ...[1504018, 1815946, 1870199, 1885088, 1885204, 1885272, 1885621, 1885650, 2238055],
      ...[3858079, 3858081, 3858152, 3858634, 3858636, 4834002, 4834005, 4834006, 4834011],
    ],
  },
];

/** How long to wait where Meta's page names a time, when the answer itself names none. */
const WAITS: Readonly<Record<string, number>> = {
  '613/1487632': 3_600_000,
  '613/4841018': 30_000,
  '17/2446079': 300_000,
};

/** Meta counts its calls over a day at most; a longer wait is broken and would stop an account. */
const MAX_WAIT = 24 * 3_600_000;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A whole number, sent as a number or as text. */
function whole(value: unknown): number | null {
  const number = typeof value === 'string' && /^-?\d+$/.test(value) ? Number(value) : value;
  return typeof number === 'number' && Number.isSafeInteger(number) ? number : null;
}

function classOf(
  code: number | null,
  subcode: number | null,
  isTransient: boolean,
  status: number,
): WireErrorClass {
  const fits = ({ codes, pairs }: Row) =>
    (code !== null && codes.includes(code)) ||
    (subcode !== null && subcode >= LONG && codes.includes(subcode)) ||
    pairs?.includes(`${code}/${subcode}`) === true;
  const named = NAMED.find(fits);
  if (named) return named.class;
  if (isTransient || fits(TRANSIENT) || (code !== null && code < 0)) return 'transient';
  const last = LAST.find(fits);
  if (last) return last.class;
  if (code === null) return status >= 500 ? 'transient' : 'unknown';
  return status >= 400 && status < 500 ? 'invalid' : 'unknown';
}

/** A word that is or holds a credential: a token of Meta, an app's token, a secret or a proof. */
const isSecret = (word: string) =>
  /EAA[A-Za-z0-9]{9}/.test(word) ||
  /^\d{5,}(?:\||%7C)./i.test(word) ||
  /[0-9a-f]{32}/i.test(word) ||
  word.length >= 50;

/** Text of the vendor as it may be shown and stored: no control character, no credential. */
function clean(text: string, max: number): string {
  const safe = text
    .replace(/\p{Cc}/gu, '')
    .replace(
      /(access_token|appsecret_proof|client_secret|app_secret)(["']?\s*[=:]\s*["']?)[^\s"'&,;}]+/gi,
      '$1$2[secret]',
    )
    .replace(/[\w|%-]{12,}/g, (word) => (isSecret(word) ? '[secret]' : word));
  // Cut first, then mend: the cut can go through the middle of a character.
  return wellFormed(safe.slice(0, max));
}

/** The first field Meta blames; a field inside another as `targeting_spec.interested_in`. */
function fieldOf(errorData: unknown): string | null {
  let data = errorData;
  if (typeof data === 'string') {
    try {
      data = parseJson(data);
    } catch {
      return null;
    }
  }
  const specs = isObject(data) ? data.blame_field_specs : null;
  const first: unknown = Array.isArray(specs) ? specs[0] : null;
  const names = (Array.isArray(first) ? first : [first]).filter(
    (name) => typeof name === 'string' || typeof name === 'number',
  );
  return clean(names.join('.'), MAX_CODE) || null;
}

/** The longest wait of `x-business-use-case-usage`, which counts in minutes. */
function headerWait(headers: WireResponse['headers']): number | null {
  let usage: unknown;
  try {
    usage = parseJson(headers['x-business-use-case-usage'] ?? '');
  } catch {
    return null;
  }
  const entries: unknown[] = isObject(usage) ? Object.values(usage).flat() : [];
  const waits = entries.map((entry) => {
    const minutes = isObject(entry) ? whole(entry.estimated_time_to_regain_access) : null;
    return (minutes ?? 0) * 60_000;
  });
  const most = waits.filter(Number.isSafeInteger).reduce((a, b) => Math.max(a, b), 0);
  return most > 0 ? Math.min(most, MAX_WAIT) : null;
}

function vendorError(error: unknown, response: WireResponse): WireError {
  const { status, headers } = response;
  const said = isObject(error) ? error : {};
  const code = whole(said.code);
  const subcode = whole(said.error_subcode);
  const name = code === null ? `http_${status}` : [code, subcode ?? []].flat().join('/');
  const errorClass = classOf(code, subcode, said.is_transient === true, status);
  // Only a 4xx with a readable code says that nothing was done. An error beside a good status can
  // stand next to a change that was made.
  const isRefusal = status >= 400 && status < 500 && code !== null;
  const maybeDone = !isRefusal || errorClass === 'transient' || errorClass === 'unknown';
  return {
    class: errorClass,
    code: code === 3979 ? 'account_limit' : name.slice(0, MAX_CODE),
    message:
      typeof said.message === 'string'
        ? clean(said.message, MAX_MESSAGE)
        : `Meta answered with status ${status} and no message`,
    retryAfterMs: headerWait(headers) ?? WAITS[name] ?? null,
    field: fieldOf(said.error_data),
    outcome: maybeDone ? 'unknown' : 'not_applied',
  };
}

const unknownError = (code: string, message: string): WireError => ({
  class: 'unknown',
  code: clean(code, MAX_CODE),
  message: clean(message, MAX_MESSAGE),
  retryAfterMs: null,
  field: null,
  outcome: 'unknown',
});

/** Thrown inside `read` when the answer can be read but proves nothing: its own code and text. */
export class AnswerError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function unreadable(cause: unknown): WireError {
  if (cause instanceof AnswerError) return unknownError(cause.code, cause.message);
  const why = cause instanceof Error ? cause.message : 'no reason given';
  return unknownError('unreadable', `Meta's answer cannot be read: ${why}`);
}

/**
 * Meta's error, else what `read` makes of the JSON. Whatever `read` throws is class `unknown`:
 * a member that is missing says so with `member` or an Error `<name> is missing`. Never throws.
 */
export function readAnswer<T>(response: WireResponse, read: (json: unknown) => T): WireAnswer<T> {
  try {
    const { status, body } = response;
    const good = status >= 200 && status < 300;
    let json: unknown;
    try {
      json = readJson(body);
    } catch {
      if (good) throw new Error('it is no JSON');
    }
    const error = isObject(json) && Object.hasOwn(json, 'error') ? json.error : null;
    // A status that is no success is an error, whatever the body says.
    if (!good || (error !== null && error !== undefined)) {
      return { ok: false, error: vendorError(error, response) };
    }
    return { ok: true, value: read(json) };
  } catch (cause) {
    return { ok: false, error: unreadable(cause) };
  }
}

/** Our own refusal of an input: nothing was sent. */
export const refused = (code: string, message: string): WireError => ({
  ...unknownError(code, message),
  class: 'invalid',
  outcome: 'not_applied',
});

/** A member of the answer that must be there. */
export function member(json: unknown, name: string): unknown {
  const value = isObject(json) && Object.hasOwn(json, name) ? json[name] : undefined;
  if (value === undefined || value === null) throw new Error(`${name} is missing`);
  return value;
}

/** Throws unless Meta says that the change was made: a 200 alone is no proof. */
export function needSuccess(json: unknown): void {
  const success = member(json, 'success');
  if (success !== true && success !== 'true') throw new Error('success is not true');
}
