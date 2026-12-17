// The `state` of an OAuth authorization request (RFC 6749 10.12, Q37.61/Q37.62): 32 random bytes
// in base64url that only the browser of the flow holds. `platform.oauth_states` stores nothing but
// its SHA-256 as 64 lower-case hex digits, so a copy of the table cannot answer a callback.
import { createHash, randomBytes } from 'node:crypto';

/** The text of a state this code made: 43 base64url characters. */
const STATE = /^[A-Za-z0-9_-]{43}$/;

/** A new state: 32 random bytes, base64url, 43 characters. */
export function newState(): string {
  return randomBytes(32).toString('base64url');
}

/** Whether text has the shape of a state (checked before it is hashed or looked up). */
export function isStateShape(text: unknown): text is string {
  return typeof text === 'string' && STATE.test(text);
}

/** The form the table stores: SHA-256 of the state, 64 lower-case hex digits. */
export function stateHash(state: string): string {
  return createHash('sha256').update(state, 'utf8').digest('hex');
}
