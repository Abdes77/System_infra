// @vitest-environment node
// The number against repeats (Q41.910).
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { numberOf, requestId32, requestId64 } from '../src/request-id.ts';
import { expectRefusal } from './refusal.ts';

const ID = '0123456789abcdef0123456789abcdef';
const ids = Array.from({ length: 10_000 }, (_, i) =>
  createHash('md5').update(`made up ${i}`).digest('hex'),
);

describe('a request id', () => {
  it('is the start of the SHA-256 without its top bit', () => {
    // Computed once with node:crypto.
    expect(requestId64(ID)).toBe('4517599999261404022');
    expect(requestId64('change:7')).toBe('6148639724092338893');
    expect(requestId32(ID)).toBe('1051835715');
    expect(requestId32('change:7')).toBe('1431591744');
    for (const id of ids.slice(0, 500)) {
      const digest = createHash('sha256').update(id).digest();
      expect(requestId64(id)).toBe(String(digest.readBigUInt64BE() % 2n ** 63n));
      expect(requestId32(id)).toBe(String(digest.readUInt32BE() % 2 ** 31));
    }
  });

  it('drops the top bit, and 0 becomes 1', () => {
    const bytes = (first: number, rest: number) => new Uint8Array(32).fill(rest).fill(first, 0, 1);
    expect(numberOf(bytes(0xff, 0xff), 8)).toBe('9223372036854775807');
    expect(numberOf(bytes(0xff, 0xff), 4)).toBe('2147483647');
    for (const first of [0, 0x80]) {
      expect(numberOf(bytes(first, 0), 8)).toBe('1');
      expect(numberOf(bytes(first, 0), 4)).toBe('1');
    }
  });

  it('is the same for the same id and never the same for two of 10,000', () => {
    const numbers = ids.map(requestId64);
    expect(new Set(ids).size).toBe(10_000);
    expect(new Set(numbers).size).toBe(10_000);
    expect(ids.map(requestId64)).toEqual(numbers);
    for (const number of numbers) {
      expect(number).toMatch(/^[1-9]\d{0,18}$/);
      expect(BigInt(number) < 2n ** 63n).toBe(true);
    }
  });

  it('is refused for an id that could stand for another one', () => {
    for (const id of ['', ' ', 'a b', 'a\n', 'å', '\ud83d', undefined, null, 7]) {
      expectRefusal(() => requestId64(id as string), 'id_invalid', 'requestId');
      expectRefusal(() => requestId32(id as string), 'id_invalid', 'requestId');
    }
  });
});
