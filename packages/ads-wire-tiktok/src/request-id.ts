// The number that lets TikTok carry out a creation or a transfer once, however often the request is
// repeated (Q41.910): always the same one for the same `requestId`.
import { sha256 } from '@noble/hashes/sha2.js';
import { refuse } from './refuse.ts';

/** The first `size` bytes as a whole number without its top bit, so that it fits a signed one. */
export function numberOf(digest: Uint8Array, size: 4 | 8): string {
  let number = 0n;
  for (const byte of digest.subarray(0, size)) number = (number << 8n) | BigInt(byte);
  number = BigInt.asUintN(size * 8 - 1, number);
  // 0 could stand for "none".
  return String(number === 0n ? 1n : number);
}

function digestOf(id: string): Uint8Array {
  // An empty id, or one that UTF-8 changes, would be the same for two different requests.
  if (typeof id !== 'string' || !/^[!-~]+$/.test(id)) refuse('id_invalid', 'requestId');
  return sha256(new TextEncoder().encode(id));
}

/** For a campaign and an ad group: "a string representation of a 64-bit integer number". */
export const requestId64 = (id: string): string => numberOf(digestOf(id), 8);

/** For moving money, where TikTok takes 32 bits. */
export const requestId32 = (id: string): string => numberOf(digestOf(id), 4);
