// A stable fingerprint of JSON values, browser-safe (no Node built-in). Ported from the owner's
// repository (THIRD_PARTY.md): the source's own canonicalJson and SHA-256 are replaced by
// `canonicalJson` of @erp/workflow and `sha256` of @noble/hashes (docs/DECISIONS.md, TSETS01).
import { canonicalJson } from '@erp/workflow/canonical';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

/** The first 16 hex digits of the SHA-256 of `canonicalJson(value)`. */
export function hashValue(value: unknown): string {
  return bytesToHex(sha256(utf8ToBytes(canonicalJson(value)))).slice(0, 16);
}

/** True when two JSON values are equal regardless of the order of object keys. */
export function sameValue(a: unknown, b: unknown): boolean {
  return canonicalJson(a) === canonicalJson(b);
}
