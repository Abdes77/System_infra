// @vitest-environment node
// The contract file is a fixed copy of the design's text: its bytes never change.
import { readFileSync } from 'node:fs';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { describe, expect, it } from 'vitest';

const CONTRACT = 'c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3';
const hashOf = (bytes: Uint8Array) => bytesToHex(sha256(bytes));
const file = () => new Uint8Array(readFileSync(new URL('../src/wire.ts', import.meta.url)));

describe('src/wire.ts', () => {
  it('wire-hash: the SHA-256 of the file is the one of the contract', () => {
    expect(hashOf(file())).toBe(CONTRACT);
  });

  it('wire-hash: one changed byte gives another hash', () => {
    expect(hashOf(new Uint8Array([...file(), 0x0a]))).not.toBe(CONTRACT);
  });
});
