// TikTok's return codes and what they mean for the caller (Q41.905). Source: doc 1737172488964097;
// the reason for each class stands in docs/research/advertising-wire-tiktok.md, "Error codes".
import type { WireError, WireErrorClass } from './wire.ts';

/** TikTok asks for five minutes after its limit per minute; it does not say which limit was hit. */
const RATE_WAIT_MS = 300_000;
const MAX_MESSAGE = 1_000;
const MAX_CODE = 100;

/** Every code of the page except 0 (successful). */
export const ERROR_CLASSES: Readonly<Record<string, WireErrorClass>> = {
  20001: 'unknown',
  40000: 'invalid',
  40001: 'permission',
  40002: 'invalid',
  40006: 'invalid',
  40007: 'notFound',
  40008: 'invalid',
  40010: 'invalid',
  40011: 'invalid',
  40016: 'rate',
  40050: 'conflict',
  40051: 'invalid',
  40052: 'conflict',
  40053: 'invalid',
  40065: 'policy',
  40100: 'rate',
  40101: 'auth',
  40102: 'auth',
  40103: 'auth',
  40104: 'auth',
  40105: 'auth',
  40106: 'auth',
  40107: 'auth',
  40108: 'invalid',
  40109: 'unknown',
  40110: 'auth',
  40112: 'unknown',
  40113: 'permission',
  40115: 'auth',
  40116: 'auth',
  40117: 'invalid',
  40118: 'permission',
  40119: 'permission',
  40121: 'invalid',
  40122: 'invalid',
  40124: 'permission',
  40125: 'permission',
  40131: 'auth',
  40132: 'rate',
  40133: 'rate',
  40200: 'invalid',
  40201: 'transient',
  40202: 'conflict',
  40300: 'notFound',
  40301: 'notFound',
  40502: 'quota',
  40700: 'invalid',
  40900: 'invalid',
  40901: 'transient',
  40902: 'transient',
  40903: 'transient',
  40904: 'invalid',
  40905: 'invalid',
  40906: 'invalid',
  40907: 'invalid',
  40908: 'invalid',
  40909: 'invalid',
  40910: 'invalid',
  40911: 'conflict',
  40912: 'invalid',
  40913: 'transient',
  40914: 'invalid',
  40915: 'invalid',
  41000: 'permission',
  41001: 'invalid',
  41002: 'invalid',
  50000: 'transient',
  50002: 'transient',
  51305: 'transient',
  60001: 'transient',
};

/**
 * Codes after which something may have been done although their class says otherwise. 40050 is a
 * repeated request: the first one may have been carried out.
 */
const MAYBE_APPLIED: ReadonlySet<string> = new Set(['40050']);

export function classOf(code: string): WireErrorClass {
  if (Object.hasOwn(ERROR_CLASSES, code)) return ERROR_CLASSES[code] as WireErrorClass;
  // "Return codes starting with 5 (for instance, 51003) indicate service errors."
  return /^5\d{4}$/.test(code) ? 'transient' : 'unknown';
}

/** `text` without control characters, at most `max` long and never cut inside a character. */
function clean(text: string, max: number): string {
  return text
    .replace(/\p{Cc}/gu, '')
    .slice(0, max)
    .replace(/[\uD800-\uDBFF]$/, '');
}

function make(
  cls: WireErrorClass,
  code: string,
  message: string,
  field: string | null = null,
): WireError {
  const maybeApplied = cls === 'transient' || cls === 'unknown' || MAYBE_APPLIED.has(code);
  return {
    class: cls,
    code: clean(code, MAX_CODE),
    message: clean(message, MAX_MESSAGE),
    retryAfterMs: cls === 'rate' ? RATE_WAIT_MS : null,
    field,
    outcome: maybeApplied ? 'unknown' : 'not_applied',
  };
}

/**
 * The error for one of TikTok's codes. `field` is known only to an operation that sent a single
 * one: TikTok names fields in its message, in no fixed form, so none is read out of it.
 */
export function errorOf(code: string, message: string, field: string | null = null): WireError {
  return make(classOf(code), code, message, field);
}

/**
 * The error for an answer whose body gives no code: only here does the HTTP status decide. The
 * body is not quoted.
 */
export function statusError(status: number): WireError {
  const code = `http_${status}`;
  if (status === 401) return make('auth', code, 'TikTok answered 401 without a readable body');
  if (status >= 500 && status <= 599) {
    return make('transient', code, `TikTok answered ${status} without a readable body`);
  }
  return make('unknown', code, 'The answer of TikTok could not be read');
}

/** The error for an answer that says success but lacks `field`, or holds it in another form. */
export function missing(field: string): WireError {
  return make('unknown', 'answer_incomplete', `The answer of TikTok lacks ${field}`, field);
}

/** The error for an answer its reader could not cope with. Says nothing of what was thrown. */
export function unreadable(): WireError {
  return make('unknown', 'answer_unreadable', 'The answer of TikTok could not be read');
}
