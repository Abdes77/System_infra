// The notification of a lead (Q41.622, and `leadHook` and OP21 in
// docs/research/advertising-wire-google.md). It is the only thing an outsider can send us, and Google
// signs nothing: the key of the form in the body is the only proof. Nothing here throws, whatever
// the bytes are.
import { sha256 } from '@noble/hashes/sha2.js';
import { digits } from './ids.ts';
import { type JsonObject, member, parseJson } from './read.ts';
import type { WireLeadHook } from './wire.ts';

/** The most bytes of a notification we look at. */
const MOST_BYTES = 262_144;
/** Half a character pair. In UTF-8 every one becomes the same bytes, so two keys could be one. */
const LONE_SURROGATE = /\p{Surrogate}/u;
/** In JSON that was read: a text, or a number outside of every text. */
const TEXT_OR_NUMBER = /"[^"\\]*(?:\\.[^"\\]*)*"|-?\d[\d.eE+-]*/g;

/** The notification, or null when it is too large or no JSON object. */
function notificationIn(body: Uint8Array): JsonObject | null {
  return body instanceof Uint8Array && body.length <= MOST_BYTES ? parseJson(body) : null;
}

const isKey = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && !LONE_SURROGATE.test(value);

const hashOf = (key: string): Uint8Array => sha256(new TextEncoder().encode(key));

/** Compares two hashes: all bytes, and no early end that would tell how much of a key is right. */
function isSameKey(one: string, other: string): boolean {
  const a = hashOf(one);
  const b = hashOf(other);
  let difference = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) difference |= (a[i] as number) ^ (b[i] as number);
  return difference === 0;
}

/**
 * The same notification with every number as the text that was sent: a JavaScript number would change
 * a `form_id` above 2^53. The parser itself then finds the member, so one inside an answer's text or
 * a nested object never counts, and of one given twice the last does.
 */
function withRawNumbers(body: Uint8Array): JsonObject {
  const text = new TextDecoder().decode(body);
  return JSON.parse(
    text.replace(TEXT_OR_NUMBER, (one) => (one.startsWith('"') ? one : `"${one}"`)),
  );
}

export const leadHook: WireLeadHook = {
  verify(_headers, body, secret) {
    const key = member(notificationIn(body), 'google_key');
    return isKey(key) && isKey(secret) && isSameKey(key, secret);
  },
  /** Does not look at the key: ask `verify` first. */
  read(body) {
    const notification = notificationIn(body);
    if (notification === null) return null;
    const leadId = member(notification, 'lead_id');
    if (typeof leadId !== 'string' || leadId === '') return null;
    try {
      const routeId = digits(member(withRawNumbers(body), 'form_id'), 'form_id');
      return [{ routeKind: 'form', routeId, leadIds: [leadId] }];
    } catch {
      return null;
    }
  },
};
