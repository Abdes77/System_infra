// Reading an answer (Q41.904). TikTok answers HTTP 200 also for an error, so `code` in the body
// decides, and the HTTP status only when the body cannot be read.
import { errorOf, statusError } from './errors.ts';
import type { WireError, WireResponse } from './wire.ts';

export type Answer = { ok: true; data: unknown } | { ok: false; error: WireError };

type Reviver = (key: string, value: unknown, context?: { source?: string }) => unknown;

/** The digits and the power of ten of a decimal number's text, without outer zeros. */
function shape(text: string): string {
  const [mantissa = '', exponent = '0'] = text.toLowerCase().split('e');
  const [whole = '', fraction = ''] = mantissa.replace('-', '').split('.');
  const all = (whole + fraction).replace(/^0+/, '');
  const digits = all.replace(/0+$/, '');
  if (digits === '') return '0';
  return `${digits}e${Number(exponent) - fraction.length + all.length - digits.length}`;
}

/**
 * JSON text to a value without losing a digit. A whole number of 16 digits and more (an id) comes
 * back as the text TikTok wrote, and so does any other number that a double cannot hold.
 */
export function readJson(text: string): unknown {
  const keep: Reviver = (_key, value, context) => {
    if (typeof value !== 'number') return value;
    const source = context?.source;
    // Without the source a changed number could not be told from a true one.
    if (source === undefined) throw new TypeError('ads-wire-tiktok: no source text for a number');
    if (/^-?\d{16,}$/.test(source) || source.length > 60) return source;
    return shape(source) === shape(String(value)) ? value : source;
  };
  // The library types of ES2023 do not know the reviver's third argument.
  return JSON.parse(text, keep as Parameters<typeof JSON.parse>[1]);
}

/** The `data` of a successful answer, or the error. Never throws. */
export function readAnswer(response: WireResponse): Answer {
  let body: unknown;
  try {
    body = readJson(new TextDecoder('utf-8', { fatal: true }).decode(response.body));
  } catch {
    return { ok: false, error: statusError(response.status) };
  }
  const code = at(body, 'code');
  if (code === 0) return { ok: true, data: at(body, 'data') };
  // A code may be text only because it was a number of 16 digits and more; never a success.
  if (typeof code !== 'number' && !(typeof code === 'string' && /^\d+$/.test(code))) {
    return { ok: false, error: statusError(response.status) };
  }
  return { ok: false, error: errorOf(String(code), textAt(body, 'message') ?? '') };
}

// Small readers. Each takes any value and answers undefined for "missing": no such key, `row` is
// no object, or the value has another form.

/** The value under `key`, whatever it is. */
export function at(row: unknown, key: string): unknown {
  if (typeof row !== 'object' || row === null || !Object.hasOwn(row, key)) return undefined;
  return (row as Record<string, unknown>)[key];
}

export function textAt(row: unknown, key: string): string | undefined {
  const value = at(row, key);
  return typeof value === 'string' ? value : undefined;
}

/** An id as text, also when TikTok wrote it as a number. */
export function idAt(row: unknown, key: string): string | undefined {
  const value = at(row, key);
  const text = Number.isSafeInteger(value) ? String(value) : value;
  return typeof text === 'string' && /^\d+$/.test(text) ? text : undefined;
}

export function listAt(row: unknown, key: string): unknown[] | undefined {
  const value = at(row, key);
  return Array.isArray(value) ? value : undefined;
}

/** A whole number, also when TikTok wrote it as text (its reports do). */
export function wholeAt(row: unknown, key: string): number | undefined {
  const value = at(row, key);
  const whole = typeof value === 'string' && /^-?\d+$/.test(value) ? Number(value) : value;
  // `+ 0` turns -0 into 0.
  return Number.isSafeInteger(whole) ? (whole as number) + 0 : undefined;
}

/** A decimal number without a sign; `shape` compares only these. */
const PLAIN = /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i;

function sameValue(sent: unknown, got: unknown): boolean {
  if (typeof sent !== 'number' || (typeof got !== 'number' && typeof got !== 'string')) {
    return sent === got;
  }
  // TikTok may write an amount as 25.5, 25.50 or "25.5".
  const [a, b] = [String(sent), String(got)];
  return PLAIN.test(a) && PLAIN.test(b) && shape(a) === shape(b);
}

/**
 * Whether each of `fields` that TikTok returns in `data` has the value of `sent`. A field that is
 * not returned says nothing; one that is null says that there is no such value, so it differs
 * unless it was not sent either.
 */
export function sameAsSent(
  sent: Readonly<Record<string, unknown>>,
  data: unknown,
  fields: readonly string[],
): boolean {
  return fields.every((field) => {
    const got = at(data, field);
    return got === undefined || sameValue(sent[field] ?? null, got);
  });
}
