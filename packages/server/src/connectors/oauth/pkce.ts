// PKCE of RFC 7636 for the authorization code flow, S256 only (design part 37 M2, Q37.62). The
// verifier is 32 random bytes in base64url (43 characters, 256 bits: the 32-octet sequence RFC
// 7636 4.1 recommends); the challenge is the base64url of its SHA-256 (4.2).
// Adapted from `pkcePair` of the owner's customer-support repository (THIRD_PARTY.md).
import { createHash, randomBytes } from 'node:crypto';

/** A verifier of RFC 7636 4.1: 43 to 128 unreserved characters. */
const VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;

/** Whether text is a code verifier the token request may carry. */
export function isVerifierShape(text: unknown): text is string {
  return typeof text === 'string' && VERIFIER.test(text);
}

/** A new code verifier: 32 random bytes, base64url, 43 characters. */
export function newVerifier(): string {
  return randomBytes(32).toString('base64url');
}

/** The S256 code challenge of a verifier: base64url (no padding) of its SHA-256. */
export function challengeOf(verifier: string): string {
  if (!isVerifierShape(verifier)) throw new TypeError('challengeOf: not a code verifier');
  return createHash('sha256').update(verifier, 'ascii').digest('base64url');
}
