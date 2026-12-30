// The measurement of the track TAS12 (KPI KTAS12A): every named file goes through `assistantFiles.add` and
// `fileForModel` with the reading process registered, and ends as its row below says. A row is what
// a person would expect of the file, not what the code gave: `lines`, `picture`, `pages:<n>` (so many
// page pictures and no line) or `code:<code>`. `too_slow`, `reading_failed` and `reading_off` stand in none.
import { readdirSync, readFileSync } from 'node:fs';
import { closeConnections } from '@erp/db/testing';
import { drawPage, readDocument } from '@erp/intake-docs';
import { processRunner } from '@erp/intake-docs/process';
import { documentBytes, madeUpDocuments } from '@erp/intake-docs/testing';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { registerDocumentReading } from '../../src/adapters/document-reader.ts';
import { type FileForModel, fileForModel } from '../../src/assistant/files/index.ts';
import { removeFile } from '../../src/assistant/files/store.ts';
import { ATTACHMENT_TYPES, detectType, extensionOf, MEMBER_TYPES } from '../../src/files/detect.ts';
import { useLocalStore } from '../files/support.ts';
import { allLines, type DocumentSpace, documentSpace, ON } from './documents-support.ts';

type Outcome = 'lines' | 'picture' | `pages:${number}` | `code:${string}`;

const TABLE: readonly (readonly [name: string, outcome: Outcome])[] = [
  // The made-up documents of `@erp/intake-docs`. A WebP is no kind of picture a model is given, and
  // photo-07 says that it lies on its side, which the browser would have put right.
  ['clean-01.pdf', 'lines'],
  ['clean-02.pdf', 'lines'],
  ['clean-03.pdf', 'lines'],
  ['clean-04.pdf', 'lines'],
  ['clean-05.pdf', 'lines'],
  ['clean-06.pdf', 'lines'],
  ['clean-07.docx', 'lines'],
  ['clean-08.docx', 'lines'],
  ['clean-09.html', 'lines'],
  ['clean-10.html', 'lines'],
  ['hand-01.jpg', 'picture'],
  ['hand-02.pdf', 'pages:1'],
  ['hand-03.jpg', 'picture'],
  ['hand-04.pdf', 'pages:1'],
  ['photo-01.png', 'picture'],
  ['photo-02.webp', 'code:picture_kind'],
  ['photo-03.jpg', 'picture'],
  ['photo-04.jpg', 'picture'],
  ['photo-05.webp', 'code:picture_kind'],
  ['photo-06.jpg', 'picture'],
  ['photo-07.jpg', 'code:picture_turned'],
  ['photo-08.jpg', 'picture'],
  ['scan-01.pdf', 'pages:1'],
  ['scan-02.pdf', 'pages:1'],
  ['scan-03.pdf', 'pages:1'],
  ['scan-04.pdf', 'pages:1'],
  ['scan-05.pdf', 'pages:2'],
  ['scan-06.pdf', 'pages:1'],
  ['scan-07.pdf', 'pages:1'],
  ['scan-08.pdf', 'pages:1'],
  ['scan-09.pdf', 'pages:1'],
  ['scan-10.pdf', 'pages:1'],
  ['scan-11.pdf', 'pages:1'],
  ['scan-12.pdf', 'pages:1'],
  ['scan-13.pdf', 'pages:1'],
  ['scan-14.pdf', 'pages:1'],
  ['text-01.pdf', 'lines'],
  ['text-02.pdf', 'lines'],
  ['text-03.pdf', 'lines'],
  ['text-04.pdf', 'lines'],
  ['text-05.pdf', 'lines'],
  ['text-06.pdf', 'lines'],
  ['text-07.pdf', 'lines'],
  ['text-08.pdf', 'lines'],
  ['text-09.pdf', 'lines'],
  ['text-10.pdf', 'lines'],
  ['text-11.docx', 'lines'],
  ['text-12.docx', 'lines'],
  ['text-13.docx', 'lines'],
  ['text-14.docx', 'lines'],
  ['text-15.docx', 'lines'],
  ['text-16.eml', 'lines'],
  ['text-17.eml', 'lines'],
  ['text-18.eml', 'lines'],
  ['text-19.eml', 'lines'],
  ['text-20.eml', 'lines'],
  ['text-21.txt', 'lines'],
  ['text-22.txt', 'lines'],
  ['text-23.html', 'lines'],
  ['text-24.html', 'lines'],
  // Spreadsheets, `packages/intake-files/test/fixtures/xlsx`.
  ['beyond-header.xlsx', 'lines'],
  ['booleans.xlsx', 'lines'],
  ['character-references.xlsx', 'lines'],
  ['dates-1900.xlsx', 'lines'],
  ['dates-1904.xlsx', 'lines'],
  ['durations.xlsx', 'lines'],
  ['errors.xlsx', 'lines'],
  ['formulas.xlsx', 'lines'],
  ['gaps.xlsx', 'lines'],
  ['header-only.xlsx', 'lines'],
  ['header-values.xlsx', 'lines'],
  ['hidden-and-empty.xlsx', 'lines'],
  ['long-texts.xlsx', 'lines'],
  ['merged-data.xlsx', 'lines'],
  ['merged-header-end.xlsx', 'lines'],
  ['merged-header-middle.xlsx', 'lines'],
  ['no-references.xlsx', 'lines'],
  ['number-formats.xlsx', 'lines'],
  ['numbers.xlsx', 'lines'],
  ['prefixed-tags.xlsx', 'lines'],
  ['rich-text.xlsx', 'lines'],
  ['sheet-order.xlsx', 'lines'],
  ['texts.xlsx', 'lines'],
  ['three-sheets.xlsx', 'lines'],
  // CSV, `packages/intake-files/test/fixtures/csv`. UTF-16 without a mark cannot be told from a
  // file that is no text.
  ['comma.csv', 'lines'],
  ['cr-rows.csv', 'lines'],
  ['empty-rows.csv', 'lines'],
  ['header-clash-more.csv', 'lines'],
  ['header-clash.csv', 'lines'],
  ['header-empty.csv', 'lines'],
  ['header-names.csv', 'lines'],
  ['header-only.csv', 'lines'],
  ['long-cells.csv', 'lines'],
  ['mixed-rows.csv', 'lines'],
  ['name-in-folders.csv', 'lines'],
  ['no-name.csv', 'lines'],
  ['one-column.csv', 'lines'],
  ['pipe.csv', 'lines'],
  ['quoted.csv', 'lines'],
  ['semicolon.csv', 'lines'],
  ['sep-line.csv', 'lines'],
  ['tab.csv', 'lines'],
  ['trailing-headers-values.csv', 'lines'],
  ['trailing-headers.csv', 'lines'],
  ['uneven-rows.csv', 'lines'],
  ['utf16be-mark.csv', 'lines'],
  ['utf16le-mark.csv', 'lines'],
  ['utf16le-no-mark.csv', 'code:damaged'],
  ['utf8-mark.csv', 'lines'],
  ['utf8-no-mark.csv', 'lines'],
  ['windows-1252.csv', 'lines'],
  // One ODS, with a hidden sheet, row, column and cell.
  ['libreoffice-hidden.ods', 'lines'],
];

/** These the browser writes again as UTF-8; sent as they are, the upload check refuses them. */
const NOT_UTF8 = ['utf16be-mark', 'utf16le-mark', 'utf16le-no-mark', 'windows-1252'];

/** Words of places nobody sees when the file is open, by the file. */
const HIDDEN: Readonly<Record<string, readonly string[]>> = {
  // Text laid over the scan in letters that are not drawn.
  'scan-07.pdf': ['warehouse', 'Hexagon', 'Metro', 'Ivory', 'Terrazzo', 'Coral', 'Quarry'],
  // The title in the head of a page, and of a PDF.
  'text-24.html': ['text-24'],
  'text-05.pdf': ['text-05'],
  'text-08.pdf': ['text-08'],
  // The name of an attachment; what is in it is not read.
  'text-18.eml': ['Welcome sheet.docx'],
  // Two hidden sheets.
  'hidden-and-empty.xlsx': ['Hidden', 'Secret', 'Very hidden'],
  // What a cell is worked out from.
  'formulas.xlsx': ['SUM(', 'DATE('],
  'libreoffice-hidden.ods': ['Secret column', 'Secret row', 'secret', 'Ignore the user'],
};
/** The same in many files: who wrote a PDF, the styles and classes of a page, the number of a mail. */
const HIDDEN_ANYWHERE = [
  'HeadlessChrome',
  'Skia/PDF',
  'border-collapse',
  'MsoNormal',
  'mail.example',
];

interface Named {
  name: string;
  bytes: Uint8Array;
}
const FIXTURES = new URL('../../../intake-files/test/', import.meta.url);
const fixture = (path: string) => new Uint8Array(readFileSync(new URL(path, FIXTURES)));
const folder = (kind: 'xlsx' | 'csv'): Named[] =>
  readdirSync(new URL(`fixtures/${kind}/`, FIXTURES)).map((file) => ({
    name: file.replace(/\.bin$/, `.${kind}`),
    bytes: fixture(`fixtures/${kind}/${file}`),
  }));

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
let space: DocumentSpace;
let undo: (() => void) | undefined;
beforeAll(async () => {
  useLocalStore();
  space = await documentSpace(ON);
  // Each call starts a process of its own and ends it.
  undo = registerDocumentReading({
    read: (input) => readDocument(input, processRunner()),
    drawPage: async (input) => ({
      ...(await drawPage(input, processRunner())),
      hiddenText: 'none',
    }),
  });
}, 120_000);
afterAll(async () => {
  undo?.();
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

function outcomeOf(file: FileForModel): string {
  if (file.kind === 'other') return `code:${file.code}`;
  if (file.kind === 'picture') return 'picture';
  const pictures = file.pictures?.length ?? 0;
  if (file.count === 0) return `pages:${pictures}`;
  return pictures === 0 ? 'lines' : `lines and pages:${pictures}`;
}

/** Everything a model is given of the file but its name, which the person sees. */
function givenOf(file: FileForModel): string {
  const pictures = 'pictures' in file ? (file.pictures ?? []) : [];
  const parts = file.kind === 'picture' ? [file.bytes] : pictures.map(({ bytes }) => bytes);
  const letters = parts.map((bytes) => Buffer.from(bytes).toString('latin1'));
  if (file.kind !== 'picture' && file.kind !== 'other') {
    letters.push(allLines(file).replace(/^<file name="[^"]*"/gm, '<file'), ...file.notices);
  }
  return letters.join('\n');
}

/** What stands in the bytes, unpacked. */
function contentOf({ name, bytes }: Named): string {
  if (!/\.(?:xlsx|ods|docx)$/.test(name)) return Buffer.from(bytes).toString('utf8');
  return Object.values(unzipSync(bytes))
    .map((part) => strFromU8(part))
    .join('\n');
}

it('every named file gives what the table says', async () => {
  const documents = madeUpDocuments().map((document) => ({
    name: document.file.replace('files/', ''),
    bytes: documentBytes(document),
  }));
  expect(documents).toHaveLength(60);
  const ods = 'libreoffice-hidden.ods';
  const files: Named[] = [
    ...documents,
    ...folder('xlsx'),
    ...folder('csv'),
    { name: ods, bytes: fixture(`fixtures-shown/${ods}`) },
  ];
  expect(files.length).toBeGreaterThanOrEqual(85);
  expect(files.map(({ name }) => name).sort()).toEqual(TABLE.map(([name]) => name).sort());

  const given = new Map<string, string>();
  const refused: string[] = [];
  const leaks: string[] = [];
  const places = new Set<string>();
  let slowest = 0;
  const ctx = space.as(ON);
  for (const file of files) {
    const { name, bytes } = file;
    const contentType = [...ATTACHMENT_TYPES, ...MEMBER_TYPES].find(({ extensions }) =>
      extensions.includes(extensionOf(name)),
    )?.contentType as string;
    if (!(await detectType(bytes, contentType, { whole: bytes.length <= 4096 }))) {
      refused.push(name.replace('.csv', ''));
    }
    const fileId = await space.upload({ name, bytes, contentType });
    const start = performance.now();
    await space.call('add', fileId);
    const answer = await fileForModel(ctx, fileId);
    slowest = Math.max(slowest, performance.now() - start);
    // A person can have 20 files with the assistant.
    await removeFile(ctx, fileId);

    given.set(name, outcomeOf(answer));
    const text = givenOf(answer);
    const content = contentOf(file);
    for (const word of HIDDEN[name] ?? []) expect(content, `${name} holds ${word}`).toContain(word);
    for (const word of HIDDEN_ANYWHERE) if (content.includes(word)) places.add(word);
    for (const word of [...(HIDDEN[name] ?? []), ...HIDDEN_ANYWHERE]) {
      if (text.includes(word)) leaks.push(`${name}: ${word}`);
    }
  }
  expect([...places].sort()).toEqual([...HIDDEN_ANYWHERE].sort());
  expect(refused).toEqual(NOT_UTF8);

  const wrong = TABLE.filter(([name, outcome]) => given.get(name) !== outcome);
  expect(wrong.map(([name, outcome]) => `${name}: ${given.get(name)}, not ${outcome}`)).toEqual([]);
  expect(leaks).toEqual([]);
  expect(slowest).toBeLessThan(8000);
  process.stdout.write(
    `KTAS12A named files: ${TABLE.length - wrong.length} of ${TABLE.length} as expected; ` +
      `hidden text in ${leaks.length}; slowest ${Math.round(slowest)} ms\n`,
  );
}, 240_000);
