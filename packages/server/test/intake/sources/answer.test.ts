// readAnswer (V2): an answer that cannot be read is `bad_answer`, never an error.
import type { Json } from '@erp/config';
import { describe, expect, it, vi } from 'vitest';
import { readAnswer } from '../../../src/intake/sources/index.ts';

const BAD = { error: 'bad_answer' };
const bytes = (text: string) => new TextEncoder().encode(text);
const nested = (levels: number) => `${'['.repeat(levels)}${']'.repeat(levels)}`;
const pick = (value: Json) => ({ value });

describe('readAnswer', () => {
  it('gives what pick makes of the parsed body', () => {
    const body = bytes('{"data":[{"id":1,"name":"Åsa 😀"}]}');
    const picked = readAnswer({ status: 200, body }, (value) => ({
      rows: (value as { data: Json }).data,
    }));
    expect(picked).toEqual({ rows: [{ id: 1, name: 'Åsa 😀' }] });
    expect(readAnswer({ status: 200, body: bytes('null') }, pick)).toEqual({ value: null });
  });

  it.each(['', ' ', 'no', '<html></html>', '{"a":1', '[1,]', '{} {}', 'NaN'])(
    'refuses %j',
    (text) => {
      const called = vi.fn(pick);
      expect(readAnswer({ status: 200, body: bytes(text) }, called)).toEqual(BAD);
      expect(called).not.toHaveBeenCalled();
    },
  );

  it('refuses broken UTF-8', () => {
    for (const broken of [[0xff], [0xc3], [0xc0, 0x80], [0xed, 0xa0, 0xbd]]) {
      const body = Uint8Array.from([0x22, ...broken, 0x22]);
      expect(readAnswer({ status: 200, body }, pick)).toEqual(BAD);
    }
  });

  it('takes 64 levels and refuses 65, in arrays, objects and both', () => {
    expect(readAnswer({ status: 200, body: bytes(nested(64)) }, () => ({ ok: true }))).toEqual({
      ok: true,
    });
    expect(readAnswer({ status: 200, body: bytes(nested(65)) }, pick)).toEqual(BAD);
    const objects = (levels: number) => `${'{"a":'.repeat(levels - 1)}{}${'}'.repeat(levels - 1)}`;
    expect(readAnswer({ status: 200, body: bytes(objects(64)) }, () => ({}))).toEqual({});
    expect(readAnswer({ status: 200, body: bytes(objects(65)) }, pick)).toEqual(BAD);
    const beside = `[1,"[[[[",{"a":${nested(63)}}]`;
    expect(readAnswer({ status: 200, body: bytes(beside) }, pick)).toEqual(BAD);
  });

  it('refuses 10,000 levels, and 2,000,000, without an error', () => {
    for (const levels of [10_000, 2_000_000]) {
      const called = vi.fn(pick);
      expect(readAnswer({ status: 200, body: bytes(nested(levels)) }, called)).toEqual(BAD);
      expect(called).not.toHaveBeenCalled();
    }
  });

  it('reads an empty 204 or 304 as no rows', () => {
    const body = new Uint8Array();
    const rows = (value: Json) => ({ rows: value === null ? [] : [value] });
    expect(readAnswer({ status: 204, body }, rows)).toEqual({ rows: [] });
    expect(readAnswer({ status: 304, body }, rows)).toEqual({ rows: [] });
    expect(readAnswer({ status: 204, body: bytes('[') }, rows)).toEqual(BAD);
  });

  it('turns an error in pick into bad_answer, with none of its text', () => {
    const failing = (): never => {
      throw new Error('text of the vendor');
    };
    expect(readAnswer({ status: 200, body: bytes('{}') }, failing)).toEqual(BAD);
    expect(readAnswer({ status: 204, body: new Uint8Array() }, failing)).toEqual(BAD);
    expect(
      readAnswer({ status: 200, body: bytes('{}') }, (v) => ({
        id: (v as unknown as { a: { b: string } }).a.b,
      })),
    ).toEqual(BAD);
  });
});
