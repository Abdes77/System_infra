// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { type ReadLimits, readSource, type SourceTable } from '../src/index.ts';
import { describeCases } from './cases/describe.ts';
import { utf8 } from './make/bytes.ts';

describeCases('json');

const read = (text: string, limits: Partial<ReadLimits> = {}) =>
  readSource({ bytes: utf8(text), fileName: 't.json', limits });

async function tablesOf(text: string): Promise<SourceTable[]> {
  const result = await read(text);
  if (!result.ok) throw new Error(`${result.code} (${result.detail})`);
  return result.bundle.tables;
}
const tableOf = async (text: string) => (await tablesOf(text))[0];

/** Names a plain object already has, or that change what is done with one. */
const TRAPS = [
  '__proto__',
  'constructor',
  'prototype',
  'toString',
  'valueOf',
  'toJSON',
  'hasOwnProperty',
  '__defineGetter__',
  'rawJSON',
];

describe('readSource of JSON', () => {
  it.each(TRAPS)('takes the key %s for text, wherever it stands', async (key) => {
    expect(await tableOf(`[{"${key}":"v"},{"a":1}]`)).toEqual({
      name: 't',
      columns: [key, 'a'],
      rows: [
        ['v', null],
        [null, '1'],
      ],
    });
    expect(await tableOf(`[{"${key}":{"${key}":{"${key}":1}}}]`)).toEqual({
      name: 't',
      columns: [`${key}.${key}`],
      rows: [[`{"${key}":1}`]],
    });
    expect(await tableOf(`{"${key}":[{"a":1}]}`)).toEqual({
      name: key,
      columns: ['a'],
      rows: [['1']],
    });
  });

  it('writes a deeper value with a toJSON key as it stands, without calling it', async () => {
    const value = '{"toJSON":"no","k":{"toJSON":{"toJSON":null}},"l":[{"toJSON":1}]}';
    expect((await tableOf(`[{"a":{"b":${value}}}]`))?.rows).toEqual([[value]]);
  });

  it('keeps the digits of neighbouring long ids, plain and nested', async () => {
    const ids = ['1234567890123456788', '1234567890123456789', '-9223372036854775807'];
    const rows = ids.map((id) => `{"id":${id},"a":{"b":${id},"c":[${id},{"d":${id}}]}}`);
    expect(await tableOf(`[${rows}]`)).toEqual({
      name: 't',
      columns: ['id', 'a.b', 'a.c'],
      rows: ids.map((id) => [id, id, `[${id},{"d":${id}}]`]),
    });
  });

  it('takes an object that only looks like a raw number for an object', async () => {
    expect(await tableOf('[{"a":{"rawJSON":"1"}},{"a":1234567890123456789}]')).toEqual({
      name: 't',
      columns: ['a.rawJSON', 'a'],
      rows: [
        ['1', null],
        [null, '1234567890123456789'],
      ],
    });
  });

  it('keeps the order of keys that are numbers, which JSON.parse puts first', async () => {
    const rows = String.raw`[{"name":"a","2024":1,"x":{"b":2,"7":3}},{"2023":4,"name":"b","q\"":"\\"}]`;
    const columns = ['name', '2024', 'x.b', 'x.7', '2023', 'q"'];
    const cells = [
      ['a', '1', '2', '3', null, null],
      ['b', null, null, null, '4', '\\'],
    ];
    expect(await tableOf(rows)).toEqual({ name: 't', columns, rows: cells });
    expect(await tableOf(`{"list":${rows}}`)).toEqual({ name: 'list', columns, rows: cells });
  });

  it('places a column by the first row that gives it, also beside keys that are numbers', async () => {
    expect((await tableOf('[{"a":{"x":1},"1":2},{"a":3}]'))?.columns).toEqual(['a.x', '1', 'a']);
  });

  it('keeps the order of tables and of skipped keys that are numbers', async () => {
    const result = await read('{"b":[{"v":1}],"z":0,"2":[{"v":2}],"1":0}');
    expect(result).toMatchObject({
      bundle: { tables: [{ name: 'b' }, { name: '2' }] },
      notices: [
        { code: 'entry_skipped', detail: 'z' },
        { code: 'entry_skipped', detail: '1' },
      ],
    });
  });

  it('counts the cells of all tables against one limit', async () => {
    const text = '{"a":[{"x":1,"y":2},{"x":3}],"b":[{"z":1},{"z":2}]}';
    expect((await read(text, { maxCells: 6 })).ok).toBe(true);
    expect(await read(text, { maxCells: 5 })).toMatchObject({ code: 'too_many_cells' });
  });

  it('takes a number too large for any double as an empty cell', async () => {
    expect((await tableOf('[{"a":1e400,"b":1}]'))?.rows).toEqual([[null, '1']]);
  });

  it('names no table when it guesses the encoding of several', async () => {
    const bytes = new Uint8Array(Buffer.from('{"a":[{"b":"Köln für alle"}]}', 'latin1'));
    expect(await readSource({ bytes })).toMatchObject({
      notices: [{ code: 'encoding_guessed', detail: 'windows-1252' }],
    });
    const result = await readSource({ bytes });
    expect(result.ok && result.notices[0]).not.toHaveProperty('table');
  });

  it.each(['1', '"text"', 'true', 'null', '12345678901234567890'])(
    'does not know the lone value %s',
    async (text) => {
      expect(await read(text)).toEqual({ ok: false, code: 'unknown_format' });
    },
  );
});
