// LinkedIn's error answers as the contract's classes (Q41.1008), and the frame of every `parse`:
// nothing throws, and nothing of an unreadable answer is quoted.
import { DAY_MS } from './days.ts';
import { idOrUrn, type UrnKind } from './ids.ts';
import { isObject, readJson } from './json.ts';
import type {
  WireAnswer,
  WireContext,
  WireError,
  WireErrorClass,
  WireOperation,
  WireResponse,
} from './wire.ts';

const HOLD = 'BILLING_HOLD';
/** Where LinkedIn's own texts are cut: the code, and the message or the path of a field. */
export const MAX_CODE = 100;
export const MAX_TEXT = 1_000;

/** Without control characters and halves of characters, at most `max` long. */
export function clean(x: unknown, max: number): string {
  if (typeof x !== 'string' && typeof x !== 'number') return '';
  const text = `${x}`.replace(/\p{Cc}/gu, '').replace(/\p{Cs}/gu, '\ufffd');
  // The character at the cut may be a pair: the pattern then finds its first half alone.
  return text.slice(0, max).replace(/\p{Cs}$/u, '');
}

function retryAfter(ctx: WireContext, response: WireResponse): number | null {
  const text = response.headers['retry-after']?.trim() ?? '';
  if (/^[0-9]{1,9}$/.test(text)) return Number(text) * 1_000;
  if (!/^[A-Z][a-z]{2}, [0-9]{2} [A-Z][a-z]{2} [0-9]{4} [0-9:]{8} GMT$/.test(text)) return null;
  const wait = Date.parse(text) - Date.parse(ctx.now);
  return Number.isNaN(wait) ? null : Math.max(0, wait);
}

function untilMidnight(ctx: WireContext): number | null {
  const now = Date.parse(ctx.now);
  return Number.isNaN(now) ? null : DAY_MS - (now % DAY_MS);
}

/** A 4xx or 5xx. */
function classOf(status: number, code: string, message: string): WireErrorClass {
  // After a timeout the change may have happened (question 22 of the research document), whatever
  // the text says.
  if (status >= 500 || status === 408) return 'transient';
  if (code.includes(HOLD) || message.includes(HOLD)) return 'billing';
  switch (status) {
    case 401:
      return /\bmember is not authorized\b|\blead access permission\b/i.test(message)
        ? 'permission'
        : 'auth';
    case 403:
      return 'permission';
    case 404:
      return 'notFound';
    case 409:
      return 'conflict';
    case 429:
      return /\b(day|daily)\b/i.test(message) ? 'quota' : 'rate';
    default:
      return 'invalid';
  }
}

/** The path in the first entry of `inputErrors`, else of `conditionalInputErrors`. */
function fieldOf(details: unknown): string | null {
  if (!isObject(details)) return null;
  for (const errors of [details.inputErrors, details.conditionalInputErrors]) {
    const first: unknown = Array.isArray(errors) ? errors[0] : null;
    const input = isObject(first) && isObject(first.input) ? first.input : {};
    const path = isObject(input.inputPath) ? input.inputPath : {};
    const field = clean(path.fieldPath, MAX_TEXT) || clean(path.parameterPath, MAX_TEXT);
    if (field !== '') return field;
  }
  return null;
}

/** Class unknown. `message` is a literal of ours: never an exception's text, never a part of the body. */
export function unreadable(message: string, code = 'unreadable'): { ok: false; error: WireError } {
  const error = { class: 'unknown', code, message, retryAfterMs: null, field: null } as const;
  return { ok: false, error: { ...error, outcome: 'unknown' } };
}

/** An answer of 4xx or 5xx. The status comes first: an empty body keeps its class. */
export function readError(ctx: WireContext, response: WireResponse): WireError {
  const { status } = response;
  if (!(status >= 400 && status <= 599)) {
    return unreadable('The status of the answer is not one this request can have').error;
  }
  const retryAfterMs = retryAfter(ctx, response);
  const empty = response.body.length === 0;
  const json = empty ? { ok: true as const, value: null } : readJson(response.body);
  if (!json.ok) {
    return { ...unreadable('The body of the error answer is not JSON').error, retryAfterMs };
  }
  const body = isObject(json.value) ? json.value : {};
  const word = clean(body.code, Number.POSITIVE_INFINITY);
  // The words are looked for in the whole text, before it is cut; a line break parts two words.
  const said = typeof body.message === 'string' ? body.message : '';
  const kind = classOf(status, word, said.replace(/[\p{Cc}\s]+/gu, ' '));
  const code = word || clean(body.serviceErrorCode, MAX_CODE) || `${status}`;
  return {
    class: kind,
    code: kind === 'billing' ? HOLD : status === 426 ? '426' : clean(code, MAX_CODE),
    message:
      clean(body.message, MAX_TEXT) || `LinkedIn answered with status ${status} and no message`,
    retryAfterMs: kind === 'quota' ? untilMidnight(ctx) : retryAfterMs,
    field: fieldOf(body.errorDetails),
    outcome: kind === 'transient' ? 'unknown' : 'not_applied',
  };
}

/**
 * The `parse` of an operation: `read` for the statuses the vendor names as success (`any`: `read`
 * looks at the status itself), `readError` for 4xx and 5xx, `unreadable` for every other status and
 * for any exception.
 */
export function parsing<I, O>(
  success: readonly number[] | 'any',
  read: (ctx: WireContext, input: I, response: WireResponse) => WireAnswer<O>,
): WireOperation<I, O>['parse'] {
  return (ctx, input, response) => {
    try {
      if (success === 'any' || success.includes(response.status)) {
        return read(ctx, input, response);
      }
      return { ok: false, error: readError(ctx, response) };
    } catch {
      // The exception may quote the body, so it is not read.
      return unreadable('The answer does not have the form the documentation shows');
    }
  };
}

/** The id in `x-restli-id`, bare or as a URN. Without it the object may still exist: class unknown. */
export function createdId(response: WireResponse, kind: UrnKind): WireAnswer<{ id: string }> {
  const id = idOrUrn(response.headers['x-restli-id'], kind);
  return id === null
    ? unreadable('The answer to the create names no id, or one of another form')
    : { ok: true, value: { id } };
}
