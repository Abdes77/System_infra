// The fingerprint of a table: its column names alone, so that a file seen before is known again.
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { MAX_NAME, normalizeHeader } from './headers.ts';
import type { SourceTable } from './table.ts';

/**
 * One name of the signature. Normalizing makes 18 letters of one sign (U+FDFA), so 500 of the
 * longest headers would be longer than a text can be: a name of over `MAX_NAME` characters is told
 * from others by its hash, as it is written.
 */
const partOf = (name: string) =>
  name.length > MAX_NAME ? `sha256 ${signatureHash(name)}` : normalizeHeader(name);

/** The normalized column names, sorted by code unit, one a line; a repeated name stays repeated. */
export function tableSignature(table: Pick<SourceTable, 'columns'>): string {
  // Without a compare function `sort` goes by code unit, the same in every locale.
  return table.columns.map(partOf).sort().join('\n');
}

/** SHA-256 of the signature's UTF-8 bytes in lower-case hexadecimal. */
export function signatureHash(signature: string): string {
  return bytesToHex(sha256(utf8ToBytes(signature)));
}
