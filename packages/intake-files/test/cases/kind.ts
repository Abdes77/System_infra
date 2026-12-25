// The kind of a file, put to the internal `kindOf`: `test/make/kind.ts` writes the files; the
// letters name lines of TIMPR-DETAILS.md. A kind is expected as a bundle without tables.
import type { SourceBundle } from '../../src/index.ts';
import { kindOf } from '../../src/kind.ts';
import * as make from '../make/kind.ts';
import { type Case, committed, type Expected, type Reader, small } from './case.ts';

type Kind = SourceBundle['kind'];

const KINDS: readonly string[] = ['csv', 'xlsx', 'vcard', 'json', 'zip'] satisfies Kind[];
const isKind = (answer: string): answer is Kind => KINDS.includes(answer);

export const reader: Reader = async ({ bytes, fileName }) => {
  const answer = await kindOf(bytes, fileName);
  return isKind(answer)
    ? { ok: true, bundle: { kind: answer, tables: [] }, notices: [] }
    : { ok: false, code: answer };
};

const is = (id: keyof typeof make.fixed, kind: Kind, fileName?: string): Case => ({
  id,
  ...(fileName !== undefined && { fileName }),
  bytes: committed('kind')(id),
  expect: { bundle: { kind, tables: [] }, notices: [] },
});

export const fixed: Case[] = [
  is('csv-right', 'csv', 'clients.csv'),
  is('csv-missing', 'csv'),
  is('csv-wrong', 'csv', 'clients.xlsx'),
  is('json-right', 'json', 'clients.json'),
  is('json-missing', 'json'),
  is('json-wrong', 'json', 'clients.csv'),
  is('vcard-right', 'vcard', 'ada.vcf'),
  is('vcard-missing', 'vcard'),
  is('vcard-wrong', 'vcard', 'ada.json'),
  is('xlsx-right', 'xlsx', 'clients.xlsx'),
  is('xlsx-missing', 'xlsx'),
  // B1: whatever the name says, both ways.
  is('xlsx-wrong', 'xlsx', 'clients.zip'),
  is('zip-right', 'zip', 'export.zip'),
  is('zip-missing', 'zip'),
  is('zip-wrong', 'zip', 'export.xlsx'),
  is('xlsm', 'xlsx', 'macros.xlsm'),
  // B1: folders named like those of an office file make no office file.
  is('zip-office-folders', 'zip', 'export.zip'),
  // B3: text first, though the letters are the signature of a picture or a program.
  is('text-bmi', 'csv', 'sizes.csv'),
  is('text-bmi-mark', 'csv', 'sizes.csv'),
  is('text-mz', 'csv', 'codes.csv'),
  is('text-mz-mark', 'csv', 'codes.csv'),
  is('text-gif', 'csv'),
  is('text-gif-mark', 'csv'),
  is('text-utf16-mark', 'csv', 'sizes.csv'),
  is('text-windows-1252', 'csv', 'sizes.csv'),
  is('text-less-than', 'csv', 'ages.csv'),
  is('text-few-controls', 'csv', 'notes.csv'),
  is('text-form-feeds', 'csv', 'pages.txt'),
  // B4.
  is('vcard-lower-case', 'vcard', 'ada.vcf'),
  is('vcard-mark-and-space', 'vcard'),
  is('json-mark-and-space', 'json'),
  is('json-scalar', 'csv', 'answer.csv'),
  is('json-scalar-missing', 'csv'),
  is('json-scalar-named', 'json', 'answer.json'),
  is('json-broken', 'csv', 'templates.csv'),
  is('json-broken-missing', 'csv'),
  is('json-broken-named', 'json', 'cut.json'),
];

const answers = (id: keyof typeof make.hostile, expect: Expected, fileName?: string): Case => ({
  id,
  ...(fileName !== undefined && { fileName }),
  bytes: make.hostile[id],
  ...small,
  expect,
});
const unknown: Expected = { code: 'unknown_format' };

export const hostile: Case[] = [
  // A5 and B1.
  answers('no-bytes', { code: 'empty' }, 'nothing.csv'),
  answers('empty-archive', { code: 'empty' }, 'nothing.zip'),
  answers('empty-archive-named-xlsx', { code: 'empty' }, 'nothing.xlsx'),
  answers('docx', unknown, 'letter.docx'),
  answers('ods', unknown, 'clients.ods'),
  answers('epub', unknown, 'book.epub'),
  answers('jar', unknown, 'program.jar'),
  answers('apk', unknown, 'program.apk'),
  // B2.
  answers('xls', unknown, 'clients.xls'),
  answers('xls-named-xlsx', unknown, 'clients.xlsx'),
  answers('encrypted', { code: 'encrypted' }, 'secret.xlsx'),
  answers('encrypted-missing', { code: 'encrypted' }),
  answers('encrypted-large', { code: 'encrypted' }, 'secret.xlsx'),
  // B3.
  answers('picture', unknown, 'logo.png'),
  answers('picture-named-csv', unknown, 'logo.csv'),
  answers('gif', unknown),
  answers('program', unknown),
  answers('pdf', unknown, 'terms.pdf'),
  answers('pdf-named-csv', unknown, 'terms.csv'),
  answers('postscript', unknown, 'print.ps'),
  answers('rtf', unknown, 'letter.rtf'),
  answers('html', unknown, 'index.html'),
  answers('html-doctype', unknown, 'clients.csv'),
  answers('xml', unknown, 'clients.xml'),
  answers('many-controls', unknown, 'notes.csv'),
  answers('one-nul', unknown, 'clients.csv'),
  // E5: the kind is `json` though the read ends `corrupt`.
  answers('json-deep', { bundle: { kind: 'json', tables: [] }, notices: [] }, 'deep.csv'),
];
