// SHA-256 of a value's canonical JSON (Q41.104, Q41.107): the same hash whatever the order of the
// members. Internal; a value that is not JSON throws a `TypeError`, as `canonicalJson` does.
import { canonicalJson } from '@erp/workflow/canonical';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

export function hashBytes(value: unknown): Uint8Array {
  return sha256(utf8ToBytes(canonicalJson(value)));
}

export function hashHex(value: unknown): string {
  return bytesToHex(hashBytes(value));
}
