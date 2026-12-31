#!/usr/bin/env node
// Makes the made-up documents of design part-40-documents.md section 9 (Q40.413): the files and
// what a perfect reader gives for each. All people, firms, addresses and numbers are invented.
//
//   node packages/intake-docs/tools/make-documents.mjs              all of them
//   node packages/intake-docs/tools/make-documents.mjs --only <id>  one
//   node packages/intake-docs/tools/make-documents.mjs --check      makes all in
//       .tmp/intake-docs-check/ and compares them with the committed ones; exit 1 on a difference,
//       nothing in the repository changes
//
//   documents/data/<id>.json       the invented data (tools/documents/data.mjs says how it is written)
//   documents/files/<id>.<ext>     the document
//   documents/expected/<id>.json   its ExpectedDocument (src/testing/index.ts)
//   documents/fonts/               the handwriting font and its licence (THIRD_PARTY.md)
//   documents/borders/             two PDFs beside the set, `border-01` and `border-02`, with what
//                                  they expect: tables over the end of a call of 25 pages (Q40.411)
//
// Expected values are the values of the data. Only the places in a PDF come from the printed file,
// where every value is looked for (tools/documents/find.mjs; flow.mjs for running text). There is no clock and no chance in
// it: the same data gives the same files.
//
// The groups `scan`, `photo` and `hand` are pictures of printed pages (tools/documents/picture.mjs).
// Each run draws three boxes a page on them, in .tmp/intake-docs-look/, for a person to look at.
//
// Telephone numbers come from ranges kept free for films and books; test/documents.test.ts looks:
//   UK      020 7946 0000 to 0999                        Ofcom, "Telephone numbers for use in TV and radio drama"
//   US      555-0100 to 555-0199 in every area code      NANPA, "555 line numbers", reserved for fiction
//   Sweden  070-174 06 05 to 74, 08-465 004 00 to 99     PTS, "Telefonnummer för användning i böcker och filmer"
// Documents in other languages use these too. E-mail addresses end in `example.com` or `.example` (RFC 2606).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { readData, sourceTable, tablesOf } from './documents/data.mjs';
import { BY_HAND, findTable, ownPieces, printedText } from './documents/find.mjs';
import { flowPlaces } from './documents/flow.mjs';
import { toHtml } from './documents/html.mjs';
import { toMail, toText } from './documents/mail.mjs';
import { linePlaces, PLAIN_TEXT } from './documents/marks.mjs';
import { showsTheSame, toPicture } from './documents/picture.mjs';
import { printer } from './documents/print.mjs';
import { toWord } from './documents/word.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DOCUMENTS = join(root, 'packages', 'intake-docs', 'documents');
const SCRATCH = join(root, '.tmp', 'intake-docs-check');
const LOOK = join(root, '.tmp', 'intake-docs-look');

/** The writer of each format: the ending of the file, its bytes, and the hint a reader needs. */
const FORMATS = {
  pdf: { ext: 'pdf', write: (data, tools) => tools.print(data) },
  docx: { ext: 'docx', write: (data) => toWord(data) },
  html: { ext: 'html', write: (data) => Buffer.from(toHtml(data)), hint: 'html' },
  eml: { ext: 'eml', write: (data) => toMail(data), hint: 'eml' },
  text: { ext: 'txt', write: (data) => Buffer.from(withLineEnds(data)), hint: 'text' },
  image: {},
};
/** The ending of a picture's file, by `picture.as`. */
const PICTURES = { jpeg: 'jpg', png: 'png', webp: 'webp' };

/** What stands between a thing and its price in a Word file and in HTML. */
const LOOKS = { docx: { between: () => '\t' }, html: { between: () => ' ' } };

/** Pasted text ends its lines as the program it was copied from did. */
const withLineEnds = (data) =>
  data.style?.crlf ? toText(data).replaceAll('\n', '\r\n') : toText(data);

/** Where the file and the expected result of a document stand, inside the folder of documents. */
function pathsOf(data) {
  const name = `${data.id}.${FORMATS[data.format].ext ?? PICTURES[data.picture.as]}`;
  return data.id.startsWith('border-')
    ? { file: `borders/${name}`, expected: `borders/${data.id}.json` }
    : { file: `files/${name}`, expected: `expected/${data.id}.json` };
}

/** The places of a Word or HTML table: the cells themselves (counting: docs/DECISIONS.md, TIMPU1S01). */
const cellPlaces = (rows, table) =>
  rows.map((cells, row) =>
    cells.map((text, column) => (text === null ? null : { page: 1, cell: { table, row, column } })),
  );

/** A document that is printed as a PDF, be it only to be drawn on a picture. */
const isPrinted = (data) => data.format === 'pdf' || data.picture !== undefined;

/**
 * The tables whose values are marked in running text. In an e-mail the subject is line 1 and the
 * lines are those of the plain body, unless there is only the other.
 */
async function markedTables(data, bytes) {
  const plain = data.format === 'text' || data.email?.bodies.includes('plain');
  let places;
  if (isPrinted(data) && data.language === 'ar') {
    const pages = await printedText(bytes);
    places = data.marked.map(({ rows }) => ownPieces(data.id, pages, rows));
  } else if (isPrinted(data)) places = await flowPlaces(data, bytes);
  else places = linePlaces(data, plain ? PLAIN_TEXT : LOOKS[data.format], data.email ? 1 : 0);
  return data.marked.map(({ name, columns, rows }, t) => ({
    table: { name, columns, rows: rows.map((row) => row.map((value) => value?.text ?? null)) },
    places: places[t],
  }));
}

/** The tables of a document with their places; stops when a value of a PDF is not on its page. */
async function expectedTables(data, bytes) {
  if (data.marked) return markedTables(data, bytes);
  const tables = tablesOf(data);
  if (!isPrinted(data)) {
    return tables.map((entry, i) => {
      const table = sourceTable(entry);
      return { table, places: cellPlaces(table.rows, i + 1) };
    });
  }
  const pages = await printedText(bytes);
  let from;
  return tables.map((entry) => {
    const table = sourceTable(entry);
    const { places, end, headerPages } = findTable(
      data.id,
      pages,
      table,
      from,
      data.style.hand && BY_HAND,
    );
    from = end;
    const on = [...new Set(places.flat().flatMap((place) => (place ? [place.page] : [])))];
    if (!isDeepStrictEqual(on, entry.pages)) {
      throw new Error(`${data.id}: "${table.name}" stands on the pages ${on}, not ${entry.pages}`);
    }
    const repeated = entry.repeatHeader === false ? on.slice(0, 1) : on;
    if (!isDeepStrictEqual(headerPages.slice(0, repeated.length + 1), repeated)) {
      throw new Error(`${data.id}: the header of "${table.name}" stands on ${headerPages}`);
    }
    return { table, places };
  });
}

/** The bytes of a document and its tables with their places. */
async function written(data, tools) {
  if (!data.picture) {
    const bytes = await FORMATS[data.format].write(data, tools);
    return { bytes, tables: await expectedTables(data, bytes) };
  }
  const print = data.picture.drawing ? null : await tools.print({ ...data, producer: 'chromium' });
  const made = await toPicture(data, print, print ? await expectedTables(data, print) : []);
  mkdirSync(LOOK, { recursive: true });
  made.looks.forEach((look, i) => {
    writeFileSync(join(LOOK, `${data.id}-${i + 1}.jpg`), look);
  });
  return made;
}

/** Makes one document in `folder`; gives its two paths. */
async function make(data, folder, tools) {
  const format = FORMATS[data.format];
  const paths = pathsOf(data);
  const { bytes, tables } = await written(data, tools);
  const expected = {
    id: data.id,
    group: data.group,
    language: data.language,
    file: paths.file,
    format: data.format,
    ...(format.hint && { hint: format.hint }),
    tables,
  };
  for (const path of Object.values(paths))
    mkdirSync(dirname(join(folder, path)), { recursive: true });
  writeFileSync(join(folder, paths.file), bytes);
  writeFileSync(join(folder, paths.expected), `${JSON.stringify(expected)}\n`);
  return paths;
}

/** What differs between the document made in SCRATCH and the committed one. */
async function differences(data, { file, expected }) {
  for (const path of [file, expected]) {
    if (!existsSync(join(DOCUMENTS, path))) return [`${data.id}: documents/${path} is missing`];
  }
  const json = (folder) => JSON.parse(readFileSync(join(folder, expected), 'utf8'));
  const out = [];
  if (!isDeepStrictEqual(json(SCRATCH), json(DOCUMENTS))) {
    out.push(`${data.id}: documents/${expected} is not what the data gives`);
  }
  const committed = readFileSync(join(DOCUMENTS, file));
  if (data.picture) {
    if (!(await showsTheSame(data, readFileSync(join(SCRATCH, file)), committed))) {
      out.push(`${data.id}: documents/${file} does not show what the data gives`);
    }
  } else if (data.format === 'pdf') {
    // Another version of a producer may write other bytes; the committed print must still hold every
    // value at the place the committed result names.
    const tables = await expectedTables(data, committed);
    if (!isDeepStrictEqual(tables, json(DOCUMENTS).tables)) {
      out.push(
        `${data.id}: documents/${file} does not hold the values where documents/${expected} says`,
      );
    }
  } else if (!committed.equals(readFileSync(join(SCRATCH, file)))) {
    out.push(`${data.id}: documents/${file} is not what the data gives`);
  }
  return out;
}

/** Files in the folders this script writes that no data file names. */
function strays(all) {
  const named = new Set(all.flatMap((data) => Object.values(pathsOf(data))));
  return ['files', 'expected', 'borders'].flatMap((folder) =>
    (existsSync(join(DOCUMENTS, folder)) ? readdirSync(join(DOCUMENTS, folder)) : [])
      .map((name) => `${folder}/${name}`)
      .filter((path) => !named.has(path))
      .map((path) => `documents/${path} belongs to no data file`),
  );
}

/** Lays out the JSON files the way `biome check` wants them. */
function format() {
  const biome = join(root, 'node_modules', '.bin', 'biome');
  const run = spawnSync(biome, ['format', '--write', DOCUMENTS], { cwd: root, encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`biome format: ${run.error?.message ?? run.stderr}`);
}

function argumentsOf(argv) {
  if (argv.length === 0) return { check: false, only: null };
  if (argv.length === 1 && argv[0] === '--check') return { check: true, only: null };
  if (argv.length === 2 && argv[0] === '--only') return { check: false, only: argv[1] };
  console.error('usage: make-documents.mjs [--check | --only <id>]');
  process.exit(2);
}

const { check, only } = argumentsOf(process.argv.slice(2));
const all = readData(join(DOCUMENTS, 'data'));
const wanted = only === null ? all : all.filter((data) => data.id === only);
if (wanted.length === 0) {
  console.error(`make-documents: no data file ${only}.json`);
  process.exit(2);
}
rmSync(SCRATCH, { recursive: true, force: true });
const tools = printer(SCRATCH);
const errors = [];
try {
  for (const data of wanted) {
    try {
      const paths = await make(data, check ? SCRATCH : DOCUMENTS, tools);
      if (check) errors.push(...(await differences(data, paths)));
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
} finally {
  await tools.close();
}
errors.push(...strays(all));
if (!check) format();
if (errors.length > 0) {
  for (const error of errors) console.error(`make-documents: ${error}`);
  process.exit(1);
}
console.log(`make-documents: ${wanted.length} documents ${check ? 'as committed' : 'made'}`);
