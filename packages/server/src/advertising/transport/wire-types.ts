export type AdsPlatform = 'google' | 'meta' | 'microsoft' | 'tiktok' | 'linkedin' | 'amazon';

/** A credential the server adds at the gate. Written in a URL path, query or header as {{secret:<name>}}. */
export type WireSecretName = 'oauthAccessToken' | 'developerToken' | 'clientId' | 'appSecretProof';

/** The members of the gate's EgressRequest, with the secrets by name only. */
export interface WireRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Absolute https URL on one of the package's `hosts`. */
  url: string;
  headers: Readonly<Record<string, string>>;
  /** At most 262 144 bytes, or `maxRequestBytes`. */
  body?: string | Uint8Array;
  /** Exactly the placeholders used in url and headers. */
  secrets: readonly WireSecretName[];
  /** Only `uploadImage` sets it. At most 6 291 456. */
  maxRequestBytes?: number;
  /** Default 1 048 576, at most 8 388 608. */
  maxResponseBytes?: number;
}

export interface WireResponse {
  status: number;
  /** Lower-case names. */
  headers: Readonly<Record<string, string>>;
  body: Uint8Array;
}

export type WireErrorClass =
  | 'auth' // the token is not valid: sign in again
  | 'permission' // signed in, but not allowed here (also: our app lacks access)
  | 'rate' // too many calls: wait and repeat
  | 'quota' // the day's or account's quota is used up
  | 'policy' // the platform's advertising rules
  | 'billing' // no way to pay, or the account is held for payment
  | 'invalid' // our input is wrong
  | 'notFound'
  | 'conflict' // it exists already, or changed meanwhile
  | 'transient' // the platform's fault: may work later
  | 'unknown';

export interface WireError {
  class: WireErrorClass;
  /** The vendor's code as text, at most 100 characters. */
  code: string;
  /** The vendor's message, at most 1 000 characters, control characters removed. */
  message: string;
  retryAfterMs: number | null;
  /** The field or object it names, or null. */
  field: string | null;
  /** 'not_applied' only when the platform certainly did nothing; else 'unknown'. */
  outcome: 'not_applied' | 'unknown';
}

export type WireAnswer<T> = { ok: true; value: T } | { ok: false; error: WireError };

export interface WireContext {
  /** The platform's account id. For manager operations: our manager account's id. */
  accountId: string;
  /** Google's login customer, Microsoft's customer id, TikTok's Business Center; else null. */
  managerId: string | null;
  /** ISO 4217. */
  currency: string;
  currencyDigits: number;
  timeZone: string;
  /** Facebook page, TikTok identity, LinkedIn organisation; null where none. */
  identityId: string | null;
  /** UTC instant, ISO text. A wire never reads the clock. */
  now: string;
}

export interface WireOperation<I, O> {
  effect: 'read' | 'change';
  /** Pure. Throws TypeError only for an input that breaks this contract. */
  build(ctx: WireContext, input: I): WireRequest;
  /** Pure. Never throws: an unreadable answer is an error of class 'unknown'. */
  parse(ctx: WireContext, input: I, response: WireResponse): WireAnswer<O>;
}

export interface Page {
  cursor: string | null;
}
export interface Paged<T> {
  items: T[];
  nextCursor: string | null;
}
