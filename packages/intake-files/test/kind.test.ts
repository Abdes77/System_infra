// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { detect } from '../src/detect.ts';
import { kindOf } from '../src/kind.ts';
import { Budget, effectiveLimits } from '../src/limits.ts';
import { describeCases } from './cases/describe.ts';
import { zipped } from './make/archive.ts';
import { utf8, utf16 } from './make/bytes.ts';
import { compound } from './make/compound.ts';

describeCases('kind');

const types = (type: string, quote = '"') =>
  `<Types><Override PartName="/xl/workbook.xml" ContentType=${quote}application/${type}${quote}/></Types>`;
const SHEET = 'vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml';

describe('the kind of an archive', () => {
  it.each([
    ['a workbook', types(SHEET), 'xlsx'],
    ['a workbook with macros', types('vnd.ms-excel.sheet.macroEnabled.main+xml'), 'xlsx'],
    ['a type in single quotes', types(SHEET, "'"), 'xlsx'],
    ['types in UTF-16', utf16(`\uFEFF${types(SHEET)}`, 'le'), 'xlsx'],
    ['a template', types('vnd.openxmlformats-officedocument.spreadsheetml.template.main+xml')],
    ['a binary workbook', types('vnd.ms-excel.sheet.binary.macroEnabled.main')],
    // A text file may hold a workbook as a part.
    ['a workbook inside', types('vnd.openxmlformats-officedocument.spreadsheetml.sheet')],
    ['no text', Uint8Array.of(0, 1, 2)],
  ])('is said by the types of its parts: %s', async (_what, content, kind = 'unknown_format') => {
    expect(await kindOf(zipped([['[Content_Types].xml', content]]))).toBe(kind);
  });

  it('is zip when a file only has the name `mimetype`', async () => {
    expect(await kindOf(zipped([['mimetype', 'text/csv']]))).toBe('zip');
  });

  it('is corrupt when it cannot be listed or a part it needs cannot be read', async () => {
    expect(await kindOf(Uint8Array.of(0x50, 0x4b, 3, 4))).toBe('corrupt');
    const bytes = zipped([['[Content_Types].xml', types(SHEET)]], 0);
    const at = Buffer.from(bytes).indexOf('spreadsheetml');
    bytes[at] = 0x53;
    expect(await kindOf(bytes)).toBe('corrupt');
  });
});

describe('a compound file', () => {
  it('is encrypted only when a stream, not a text in it, has the name', async () => {
    const data = new Uint8Array(4_096);
    data.set(utf16('EncryptedPackage\0', 'le'), 128);
    expect(await kindOf(compound([['Workbook', data]]))).toBe('unknown_format');
    expect(await kindOf(compound([['EncryptedPackage', data]]))).toBe('encrypted');
  });
});

describe('text', () => {
  it.each([
    ['%PDF in the middle', 'a,%PDF-\n', 'x.csv', 'csv'],
    ['`{` that only looks like JSON', '{name},city\n', 'x.csv', 'csv'],
    ['a table named like JSON', 'a,b\n1,2\n', 'x.json', 'csv'],
    ['a name in capitals', '[{"a":1},', 'X.JSON', 'json'],
    ['a `.json` that is not the extension', '[{"a":1},', 'x.json.txt', 'csv'],
    ['white space alone', ' \n', 'x.txt', 'csv'],
  ])('%s', async (_what, text, name, kind) => {
    expect(await kindOf(utf8(text), name)).toBe(kind);
  });

  it('with more than 1 % control characters is none', async () => {
    expect(await kindOf(utf8(`${'x'.repeat(99)}\x01`))).toBe('csv');
    expect(await kindOf(utf8(`${'x'.repeat(98)}\x01`))).toBe('unknown_format');
  });
});

describe('detect', () => {
  const of = (text: string, name?: string, limits = {}) =>
    detect(utf8(text), name, new Budget(effectiveLimits(limits)));
  const text = (whole: string) => ({ text: whole, encoding: 'utf-8', guessed: true });

  it('hands on the text it decoded', async () => {
    expect(await of('a,b')).toEqual({ kind: 'csv', text: text('a,b') });
  });

  it('hands on the value it parsed, a long integer with all its digits', async () => {
    const source = '[{"id":9007199254740993,"n":1.5,"__proto__":{"ids":[-12345678901234567890]}}]';
    const found = await of(source);
    if (typeof found !== 'object' || found.kind !== 'json') throw new Error('no JSON');
    expect(found.json?.mark?.offJson(JSON.stringify(found.json.value))).toBe(source);
    expect(await of('[1]')).toEqual({ kind: 'json', text: text('[1]'), json: { value: [1] } });
  });

  it('hands on no value of JSON that cannot be read', async () => {
    expect(await of('[1,', 'x.json')).toEqual({ kind: 'json', text: text('[1,') });
    const deep = '['.repeat(1_001);
    expect(await of(deep, 'x.csv')).toEqual({ kind: 'json', text: text(deep) });
  });

  it('hands on the archive it listed', async () => {
    const found = await detect(zipped([['a.csv', 'a']]), undefined, new Budget(effectiveLimits()));
    if (typeof found !== 'object' || found.kind !== 'zip') throw new Error('no archive');
    expect(found.archive.entries.map((entry) => entry.name)).toEqual(['a.csv']);
  });

  it('refuses JSON over a limit before it is parsed', async () => {
    await expect(of('[1,2,3', 'x.csv', { maxRows: 2 })).rejects.toMatchObject({
      code: 'too_many_rows',
    });
  });
});
