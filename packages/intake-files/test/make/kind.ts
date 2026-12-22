// The files whose kind is asked. What each one is, is in `test/cases/kind.ts`.
import { zipped } from './archive.ts';
import { containers, picture } from './binary.ts';
import { cp1252, joined, lines, type Maker, repeated, utf8, utf8Marked, utf16 } from './bytes.ts';
import { encryptedWorkbook, oldWorkbook } from './compound.ts';
import { parts, rows, texts } from './workbook.ts';

const csv = () => utf8(lines('Name,City', 'Ada,London'));
const json = () => utf8('[{"name":"Ada"}]');
const vcard = () => utf8(lines('BEGIN:VCARD', 'VERSION:3.0', 'FN:Ada', 'END:VCARD'));
const sheets = [{ name: 'Clients', rows: rows(texts('Name'), texts('Ada')) }];
const xlsx = () => zipped(parts({ sheets }));
const zip = () =>
  zipped([
    ['export/clients.csv', csv()],
    ['export/orders.csv', lines('No', '1')],
  ]);
const looksBinary = (start: string) => lines(start, 'Ada;1', 'Bob;2');

export const fixed = {
  'csv-right': csv,
  'csv-missing': csv,
  'csv-wrong': csv,
  'json-right': json,
  'json-missing': json,
  'json-wrong': json,
  'vcard-right': vcard,
  'vcard-missing': vcard,
  'vcard-wrong': vcard,
  'xlsx-right': xlsx,
  'xlsx-missing': xlsx,
  'xlsx-wrong': xlsx,
  'zip-right': zip,
  'zip-missing': zip,
  'zip-wrong': zip,
  xlsm: () => zipped(parts({ sheets, macros: true })),
  'zip-office-folders': () =>
    zipped([
      ['word/notes.csv', csv()],
      ['xl/clients.csv', csv()],
      ['META-INF/orders.csv', csv()],
    ]),
  'text-bmi': () => utf8(looksBinary('BMI;Name')),
  'text-bmi-mark': () => utf8Marked(looksBinary('BMI;Name')),
  'text-mz': () => utf8(lines('MZ,Name', '1,Ada')),
  'text-mz-mark': () => utf8Marked(lines('MZ,Name', '1,Ada')),
  'text-gif': () => utf8(lines('GIF,x', '1,Ada')),
  'text-gif-mark': () => utf8Marked(lines('GIF,x', '1,Ada')),
  'text-utf16-mark': () => utf16(`\uFEFF${looksBinary('BMI;Name')}`, 'le'),
  'text-windows-1252': () =>
    cp1252(lines('BMI;Größe', 'Jürgen Müller;für später geändert', 'Zoë Çelik;Zürich')),
  // `<` and no letter, `!` or `?` behind it.
  'text-less-than': () => utf8(lines('<18;18-65;>65', '1;2;3')),
  // 5 control characters among 1,000 others.
  'text-few-controls': () => utf8(lines('Name,Note', `Ada,${`${'x'.repeat(199)}\x01`.repeat(5)}`)),
  // Tabs, line ends and form feeds are no control characters here.
  'text-form-feeds': () => utf8('a\tb\r\n\f\t\f\t\r\n1\t2\r\n\f'),
  'vcard-lower-case': () => utf8(lines('begin:vcard', 'version:3.0', 'fn:Ada', 'end:vcard')),
  'vcard-mark-and-space': () => joined(utf8Marked(' \r\n\t'), vcard()),
  'json-mark-and-space': () => joined(utf8Marked(' \r\n\t'), json()),
  'json-scalar': () => utf8('42'),
  'json-scalar-missing': () => utf8('"Name"'),
  'json-scalar-named': () => utf8('42'),
  'json-broken': () => utf8('{name},city\r\nAda,London\r\n'),
  'json-broken-missing': () => utf8('[Name];City\r\n[Ada];London\r\n'),
  'json-broken-named': () => utf8('[{"name":"Ada"},{"name":'),
} satisfies Record<string, Maker>;

export const hostile = {
  'no-bytes': () => new Uint8Array(),
  'empty-archive': () => zipped([]),
  'empty-archive-named-xlsx': () => zipped([]),
  ...containers,
  xls: oldWorkbook,
  'xls-named-xlsx': oldWorkbook,
  encrypted: () => encryptedWorkbook(),
  'encrypted-missing': () => encryptedWorkbook(),
  // The directory with the name of the stream comes after 200 kB.
  'encrypted-large': () => encryptedWorkbook(200_000),
  picture,
  'picture-named-csv': picture,
  // The same letters as `text-gif` and `text-mz`, with the bytes that make them what they are.
  gif: () =>
    joined(utf8('GIF89a'), Uint8Array.of(1, 0, 1, 0, 0x80, 0, 0, 255, 0, 0, 0, 0, 0, 0x3b)),
  program: () =>
    joined(
      utf8('MZ'),
      Uint8Array.of(0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0, 0xff, 0xff),
      new Uint8Array(64),
    ),
  pdf: () => utf8('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n'),
  'pdf-named-csv': () => utf8('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n'),
  postscript: () => utf8('%!PS-Adobe-3.0\n/Helvetica findfont\nshowpage\n'),
  rtf: () => utf8('{\\rtf1\\ansi Name, City\\par Ada, London}'),
  html: () => utf8('<html><table><tr><td>Name</td></tr></table></html>'),
  'html-doctype': () => utf8Marked('\r\n <!DOCTYPE html>\n<p>Name,City</p>\n'),
  xml: () => utf8('<?xml version="1.0"?>\n<clients><client name="Ada"/></clients>\n'),
  // 50 control characters in 1,000.
  'many-controls': () => utf8(`Name,Note\r\n${`${'x'.repeat(19)}\x01`.repeat(50)}\r\n`),
  'one-nul': () => utf8(lines('Name,City', 'Ada,Lon\0don')),
  // Too deep for `JSON.parse` here, but still JSON, whatever the name says (E5).
  'json-deep': () => repeated('[', 2_000),
} satisfies Record<string, Maker>;
