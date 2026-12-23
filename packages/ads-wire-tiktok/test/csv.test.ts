// The CSV reader under happy-dom; `csv.node.test.ts` runs the same checks under node.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readCsv } from '../src/csv.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('readCsv (happy-dom)', () => {
  it('runs in the happy-dom environment', () => {
    expect(typeof window).toBe('object');
  });

  it('reads one line', () => {
    expect(readCsv('a,b,c')).toEqual([['a', 'b', 'c']]);
  });

  it('keeps a quoted comma and a doubled quote inside a cell', () => {
    expect(readCsv('name,city\n"Berg, Eva","the ""old"" town"\n')).toEqual([
      ['name', 'city'],
      ['Berg, Eva', 'the "old" town'],
    ]);
  });

  it('keeps a quoted line break inside a cell', () => {
    expect(readCsv('id,message\r\n1,"first\nsecond"\r\n')).toEqual([
      ['id', 'message'],
      ['1', 'first\nsecond'],
    ]);
  });

  it('drops a byte order mark, also before a quoted cell', () => {
    expect(readCsv('\uFEFFlead_id,name\n1,Å')).toEqual([
      ['lead_id', 'name'],
      ['1', 'Å'],
    ]);
    expect(readCsv('\uFEFF"lead_id"\n1')).toEqual([['lead_id'], ['1']]);
  });

  it('keeps a long id as text and drops empty lines', () => {
    expect(readCsv('id\n\n7000000000000000001\n\n')).toEqual([['id'], ['7000000000000000001']]);
    expect(readCsv('')).toEqual([]);
  });

  it('throws on a quote left open and on rows of unequal length', () => {
    expect(() => readCsv('a,"b')).toThrow();
    expect(() => readCsv('a,b\n1')).toThrow();
  });

  it('works without the Buffer global', () => {
    vi.stubGlobal('Buffer', undefined);
    expect(readCsv('\uFEFFa,"b,c","d\ne"')).toEqual([['a', 'b,c', 'd\ne']]);
  });
});
