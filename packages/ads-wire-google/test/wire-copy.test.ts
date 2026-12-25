// @vitest-environment node
// `src/wire.ts` is a fixed copy of the common contract (Q41.603): not one byte changes.
import { readFileSync } from 'node:fs';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { describe, expect, it } from 'vitest';

describe('src/wire.ts', () => {
  it('is the contract, byte for byte', () => {
    const bytes = new Uint8Array(readFileSync(new URL('../src/wire.ts', import.meta.url)));
    expect(bytesToHex(sha256(bytes))).toBe(
      'c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3',
    );
  });
});
