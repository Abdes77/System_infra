// How to react to a failed Graph API call (autobuild/SPEC.md QINB.22). Ported from the owner's
// repository (`packages/channels/meta/src/errors.ts`, and the error reading of `graph.ts`'s
// client; see THIRD_PARTY.md). The call itself is `callConnector`'s; this module only judges an
// answer: Meta's error code (and, for Messenger and Instagram, `error_subcode`) and the HTTP
// status become a passing failure (a later try may help, with the wait), a lasting one, a closed
// messaging window, or `connection_revoked` (the token is expired, revoked or lacks permission).
//
// Sources of the source: the WhatsApp Cloud API error-code table and throughput page, the Graph
// API's general codes (shared by Messenger and Instagram), and the Messenger Platform's subcodes
// (developers.facebook.com, read 2026-11-12 by the source).
import { z } from 'zod';

export interface GraphErrorClass {
  /** A later attempt may succeed (rate limits, temporary outages, unknown server errors). */
  readonly retryable: boolean;
  /** How long to wait before that attempt, when the error says or implies it. */
  readonly retryAfterSeconds: number | null;
  /** The customer-service window has closed: only a template may go out (WhatsApp 131047). */
  readonly windowClosed: boolean;
  /** The token is expired, revoked or lacks permission: the connection needs attention. */
  readonly authFailed: boolean;
  /** A rate limit of the app, the account, the number or the recipient was hit. */
  readonly rateLimited: boolean;
  /** Messenger and Instagram: another app controls the conversation (handover protocol). */
  readonly threadControlled: boolean;
  /** The person cannot be messaged (blocked the Page, deactivated, unavailable). */
  readonly recipientUnavailable: boolean;
}

/** Codes that fail because of the token or the app's permissions. */
const AUTH_CODES: ReadonlySet<number> = new Set([0, 3, 10, 102, 190, 200, 131005]);

/** Rate limits, with the wait used when the answer gives none. */
const RATE_LIMITS: ReadonlyMap<number, number> = new Map([
  [4, 300], // app call rate limit
  [17, 300], // user call rate limit
  [32, 300], // page call rate limit
  [613, 300], // calls within one hour exceeded
  [80007, 300], // WhatsApp Business Account rate limit
  [130429, 5], // throughput of the number
  [131056, 30], // too many messages to the same recipient in a short time
]);

/** Temporary failures that a plain retry with backoff may fix. */
const TRANSIENT_CODES: ReadonlySet<number> = new Set([1, 2, 131000, 131016, 131057, 133004]);

const WAIT_AFTER_TRANSIENT: ReadonlyMap<number, number> = new Map([[131057, 60]]);

/** The longest wait a usage header may ask for: one day. */
const MAX_WAIT_SECONDS = 24 * 3600;

/** The usage header of an answer: the Business Use Case header first, then the app's. */
export function usageHeaderOf(headers: Readonly<Record<string, string>>): string | null {
  return headers['x-business-use-case-usage'] ?? headers['x-app-usage'] ?? null;
}

/** `estimated_time_to_regain_access` (minutes) of a usage header, as seconds; null when absent. */
export function regainAccessSeconds(usageHeader: string | null | undefined): number | null {
  if (usageHeader === null || usageHeader === undefined || usageHeader.length === 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(usageHeader);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object') return null;
  let minutes = 0;
  for (const entries of Object.values(parsed as Record<string, unknown>)) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      const value =
        entry !== null && typeof entry === 'object'
          ? (entry as Record<string, unknown>)['estimated_time_to_regain_access']
          : undefined;
      if (typeof value === 'number' && Number.isFinite(value)) minutes = Math.max(minutes, value);
    }
  }
  return minutes > 0 ? Math.min(minutes * 60, MAX_WAIT_SECONDS) : null;
}

/*
 * Messenger and Instagram answer several situations with code 10 or 100 and tell them apart by
 * `error_subcode`. These come before the code-only rules, because 10 alone is a permission error.
 */
const WINDOW_CLOSED_SUBCODES: ReadonlySet<number> = new Set([2534022, 2018278]);
const THREAD_CONTROL_SUBCODES: ReadonlySet<number> = new Set([2018300, 2534037]);
const RECIPIENT_UNAVAILABLE_SUBCODES: ReadonlySet<number> = new Set([1545041, 2018108]);

export function classifyGraphError(input: {
  readonly code: number | null;
  /** The HTTP status; null when no answer came back (network, timeout). */
  readonly httpStatus: number | null;
  readonly usageHeader?: string | null;
  /** `error_subcode`, which Messenger and Instagram still send. */
  readonly subcode?: number | null;
}): GraphErrorClass {
  const { code, httpStatus } = input;
  const subcode = input.subcode ?? null;
  const base: GraphErrorClass = {
    retryable: false,
    retryAfterSeconds: null,
    windowClosed: false,
    authFailed: false,
    rateLimited: false,
    threadControlled: false,
    recipientUnavailable: false,
  };
  if (code === 131047) return { ...base, windowClosed: true };
  if (subcode !== null) {
    if (code === 10 && WINDOW_CLOSED_SUBCODES.has(subcode)) return { ...base, windowClosed: true };
    if (THREAD_CONTROL_SUBCODES.has(subcode) && (code === 10 || code === 100)) {
      return { ...base, threadControlled: true };
    }
    if (
      RECIPIENT_UNAVAILABLE_SUBCODES.has(subcode) &&
      (code === 10 || code === 200 || code === 551)
    ) {
      return { ...base, recipientUnavailable: true };
    }
    // 613/2534040, Instagram's rate limit, falls through to the code rule below.
  }
  if (code === 551) return { ...base, recipientUnavailable: true };
  if (code !== null && AUTH_CODES.has(code)) return { ...base, authFailed: true };
  const rateWait = code === null ? undefined : RATE_LIMITS.get(code);
  if (rateWait !== undefined) {
    return {
      ...base,
      retryable: true,
      rateLimited: true,
      retryAfterSeconds: regainAccessSeconds(input.usageHeader) ?? rateWait,
    };
  }
  if (code !== null && TRANSIENT_CODES.has(code)) {
    return {
      ...base,
      retryable: true,
      retryAfterSeconds: WAIT_AFTER_TRANSIENT.get(code) ?? null,
    };
  }
  if (httpStatus === 429) {
    return {
      ...base,
      retryable: true,
      rateLimited: true,
      retryAfterSeconds: regainAccessSeconds(input.usageHeader) ?? 60,
    };
  }
  if (httpStatus === null || httpStatus === 408 || httpStatus >= 500) {
    // No answer at all, or a server error without a known code.
    return { ...base, retryable: true };
  }
  return base;
}

/**
 * What the inbox does with a failure: `connection_revoked` (the channel's connection needs a
 * new token; the adapters raise the signal), `window_closed` (only a template may go out),
 * `passing` (try again later) or `lasting` (give up).
 */
export type GraphFailureKind = 'connection_revoked' | 'window_closed' | 'passing' | 'lasting';

export function graphFailureKind(classification: GraphErrorClass): GraphFailureKind {
  if (classification.authFailed) return 'connection_revoked';
  if (classification.windowClosed) return 'window_closed';
  return classification.retryable ? 'passing' : 'lasting';
}

/** The error body of the Graph API. */
export const GraphErrorBody = z.object({
  error: z.object({
    message: z.string().optional(),
    type: z.string().optional(),
    code: z.number().optional(),
    error_subcode: z.number().optional(),
    error_data: z.object({ details: z.string().optional() }).passthrough().optional(),
    fbtrace_id: z.string().optional(),
  }),
});

/** A judged Graph failure. It never holds the token: Meta's text names the problem only. */
export interface GraphFailure {
  /** A short stable code for storage: `meta_131047`, `meta_http_503`, `meta_network`. */
  readonly code: string;
  /** Meta's error code; null when the answer had none or no answer came back. */
  readonly graphCode: number | null;
  readonly subcode: number | null;
  readonly httpStatus: number | null;
  readonly fbtraceId: string | null;
  /** Meta's own text with its details, at most 500 characters; for logs, never shown as is. */
  readonly detail: string;
  readonly classification: GraphErrorClass;
  readonly kind: GraphFailureKind;
}

/** The most bytes of an error body that are read. */
const MAX_ERROR_BODY = 64 * 1024;
const MAX_DETAIL = 500;

function parseErrorBody(body: Uint8Array | string | null | undefined) {
  if (body === null || body === undefined) return null;
  const text =
    typeof body === 'string'
      ? body.slice(0, MAX_ERROR_BODY)
      : new TextDecoder().decode(body.subarray(0, MAX_ERROR_BODY));
  try {
    const result = GraphErrorBody.safeParse(JSON.parse(text));
    return result.success ? result.data.error : null;
  } catch {
    return null;
  }
}

/**
 * Judges a failed answer of the Graph API: its HTTP status (null when no answer came back), its
 * body when there is one and its headers (for the usage header's wait).
 */
export function graphFailure(input: {
  readonly httpStatus: number | null;
  readonly body?: Uint8Array | string | null;
  readonly headers?: Readonly<Record<string, string>>;
}): GraphFailure {
  const error = parseErrorBody(input.body);
  const graphCode = error?.code ?? null;
  const subcode = error?.error_subcode ?? null;
  const classification = classifyGraphError({
    code: graphCode,
    httpStatus: input.httpStatus,
    subcode,
    usageHeader: input.headers === undefined ? null : usageHeaderOf(input.headers),
  });
  const title =
    error?.message ?? (input.httpStatus === null ? 'no answer' : `HTTP ${input.httpStatus}`);
  const details = error?.error_data?.details;
  const detail = details !== undefined && details.length > 0 ? `${title}: ${details}` : title;
  const code =
    graphCode !== null
      ? `meta_${graphCode}`
      : input.httpStatus === null
        ? 'meta_network'
        : `meta_http_${input.httpStatus}`;
  return {
    code,
    graphCode,
    subcode,
    httpStatus: input.httpStatus,
    fbtraceId: error?.fbtrace_id ?? null,
    detail: detail.slice(0, MAX_DETAIL),
    classification,
    kind: graphFailureKind(classification),
  };
}
