// @vitest-environment node
// `jsonBody` reads the body of every request the tests look at: it takes a body of any length, and
// refuses what a JSON reader would silently repair or drop.
import { describe, expect, it } from 'vitest';
import type { WireRequest } from '../src/wire.ts';
import { jsonBody } from './fields.ts';

const read = (body: string) => jsonBody({ body } as WireRequest);

describe('jsonBody', () => {
  // A pattern that spans a whole string needs stack for each character: a large image overflowed it.
  it.each([
    ['30 MB of plain text', 'x', 30_000_000],
    ['15 million escapes', '\\n', 15_000_000],
  ])('reads a string of %s', (_, piece, times) => {
    const { a } = read(`{"a":"${piece.repeat(times)}"}`) as { a: string };
    expect(a.length).toBe(times);
  });

  it('leaves whitespace between the parts out and whitespace in a string in', () => {
    const body = ' {\n "a b" : [ "c \\" d" , "\\\\" , 1 ] ,\t"e" : " " }\r\n';
    expect(read(body)).toEqual({ 'a b': ['c " d', '\\', 1], e: ' ' });
  });

  it.each([
    ['a member twice', '{"a":1,"a":2}'],
    ['a member twice, with whitespace', '{ "a": 1, "a": 2 }'],
    ['a number in another form', '{"a":1.0}'],
    ['a number too long to keep', '{"a":12345678901234567890}'],
    ['a text in another form', '{"a":"\\u0061"}'],
  ])('refuses %s', (_, body) => {
    expect(() => read(body)).toThrow('another form than JSON');
  });
});
