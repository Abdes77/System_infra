// @vitest-environment node
// Ported from the owner's repository (THIRD_PARTY.md): packages/settings/src/hash.test.ts. The
// SHA-256 is @noble/hashes and the canonical JSON is @erp/workflow's, so the cases check
// `hashValue` against node:crypto over the same canonical text, and `sameValue` keeps the
// source's `jsonEqual` cases.
import { createHash } from 'node:crypto';
import { canonicalJson } from '@erp/workflow/canonical';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { describe, expect, it } from 'vitest';
import { hashValue, sameValue } from '../src/hash.ts';

const nodeSha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

describe('sha256 of @noble/hashes', () => {
  it.each([
    '',
    'abc',
    'a'.repeat(55),
    'a'.repeat(56),
    'a'.repeat(63),
    'a'.repeat(64),
    'a'.repeat(65),
    'héllo wörld ✓ 🙂',
    JSON.stringify({ key: 'value'.repeat(500) }),
  ])('matches node:crypto for input %#', (text) => {
    expect(bytesToHex(sha256(utf8ToBytes(text)))).toBe(nodeSha256(text));
  });
});

describe('hashValue', () => {
  it.each([
    null,
    true,
    0,
    -12.5,
    'abc',
    'héllo wörld ✓ 🙂',
    [2, 1],
    { b: 1, a: { d: [3, { z: 1, y: 2 }], c: null } },
    { key: 'value'.repeat(500) },
  ])('is the first 16 hex digits of the SHA-256 of the canonical JSON, %#', (value) => {
    expect(hashValue(value)).toBe(nodeSha256(canonicalJson(value)).slice(0, 16));
  });

  it('is 16 hex digits, the same for equal values and different otherwise', () => {
    const a = hashValue({ x: 1, y: 'two' });
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(hashValue({ y: 'two', x: 1 })).toBe(a);
    expect(hashValue({ x: 1, y: 'Two' })).not.toBe(a);
    expect(hashValue({ x: 1, y: 'two', z: undefined })).toBe(a);
    expect(hashValue([2, 1])).not.toBe(hashValue([1, 2]));
  });

  it('refuses what is not JSON rather than hashing something else', () => {
    expect(() => hashValue(undefined)).toThrow(TypeError);
    expect(() => hashValue(Number.NaN)).toThrow(TypeError);
    expect(() => hashValue(new Date(0))).toThrow(TypeError);
  });
});

describe('sameValue', () => {
  it('ignores key order and nothing else', () => {
    expect(sameValue({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 })).toBe(true);
    expect(sameValue({ a: 1, b: [1, 2] }, { a: 1, b: [2, 1] })).toBe(false);
    expect(sameValue('1', 1)).toBe(false);
    expect(sameValue(null, null)).toBe(true);
    expect(sameValue({ a: { d: [3, { z: 1, y: 2 }] } }, { a: { d: [3, { y: 2, z: 1 }] } })).toBe(
      true,
    );
  });
});
