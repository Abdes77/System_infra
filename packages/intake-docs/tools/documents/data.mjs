// The data files of the made-up documents (`documents/data/<id>.json`) and what they expect.
//
//   id, group, language, format   as in ExpectedDocument (src/testing/index.ts)
//   producer                      of a PDF: `chromium` or `libreoffice` (from the Word file of the data)
//   features                      what the document is there for, in words
//   style                         look, size, font (Word), landscape, pageHead, pageNumbers, plainHeader
//   content                       blocks in order: { title }, { heading }, { text }, { space },
//                                 { sheets, text } (that many pages of one line), { table },
//                                 { small } (fine print), { items } (a list), { priced } (rows of [thing,
//                                 price at the end of the line, a line below or none]), { columns } (blocks
//                                 set in two columns), { card, look } (the blocks of a business card, a
//                                 page of its own). A text may be a list of lines, and have `align`
//   tables                        only when the values stand in the text of the blocks (marks.mjs)
//   email                         of an e-mail (mail.mjs)
//   picture                       of a scan or a photo: how the printed pages are damaged (picture.mjs)
//   same                          the id of a document whose data this one shares, apart from what it says
//                                 itself; its `picture` adds to the other's
//
// A table holds its name, its columns ({ name, width, align, ltr }) and its rows. A cell is a text,
// `null` for an empty one, or { text, rows, cols } for a merged one, whose covered cells are written
// as `null`. For a PDF, `pages` names the pages the table must stand on. The name of a table is the
// heading nearest above it.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readMarks } from './marks.mjs';

/** Every data file, sorted by id. */
export function readData(folder) {
  const names = readdirSync(folder).filter((name) => name.endsWith('.json'));
  const read = (name) => JSON.parse(readFileSync(join(folder, name), 'utf8'));
  return names.sort().map((name) => {
    let data = read(name);
    if (data.same) {
      const other = read(`${data.same}.json`);
      data = { ...other, ...data, picture: { ...other.picture, ...data.picture } };
    }
    if (`${data.id}.json` !== name) throw new Error(`${name}: its id is ${data.id}`);
    for (const table of tablesOf(data)) checkTable(data.id, table);
    return data.tables ? readMarks(data) : data;
  });
}

export const tablesOf = (data) =>
  data.content.filter((block) => block.table).map((block) => block.table);
export const columnsOf = (table) => table.columns;

/** The cell at row `r` and column `c`: its text, its spans, and whether a merged cell covers it. */
export function cellOf(table, r, c) {
  const raw = table.rows[r][c];
  if (raw !== null && typeof raw === 'object') {
    return { text: raw.text, rows: raw.rows ?? 1, cols: raw.cols ?? 1, covered: false };
  }
  const by = raw === null ? coveredBy(table, r, c) : null;
  return { text: raw, rows: 1, cols: 1, covered: by !== null, by };
}

/** The place of the merged cell that covers this one, or null. */
function coveredBy(table, r, c) {
  for (let row = 0; row <= r; row += 1) {
    for (let column = 0; column <= c; column += 1) {
      const cell = table.rows[row][column];
      if (cell === null || typeof cell !== 'object' || (row === r && column === c)) continue;
      if (row + (cell.rows ?? 1) > r && column + (cell.cols ?? 1) > c) return { row, column };
    }
  }
  return null;
}

function checkTable(id, table) {
  const width = table.columns.length;
  table.rows.forEach((row, r) => {
    if (row.length !== width) throw new Error(`${id}: row ${r} has ${row.length} cells`);
    row.forEach((cell, c) => {
      if (cell === null) return;
      const { text, rows = 1, cols = 1 } = typeof cell === 'object' ? cell : { text: cell };
      if (typeof text !== 'string' || text === '' || text !== text.trim()) {
        throw new Error(`${id}: row ${r}, column ${c} holds no text`);
      }
      if (r + rows > table.rows.length || c + cols > width) {
        throw new Error(`${id}: the merged cell at row ${r}, column ${c} leaves the table`);
      }
      for (let i = r; i < r + rows; i += 1) {
        for (let k = c; k < c + cols; k += 1) {
          if ((i !== r || k !== c) && table.rows[i][k] !== null) {
            throw new Error(`${id}: a merged cell covers the value at row ${i}, column ${k}`);
          }
        }
      }
    });
  });
}

/** The table as `SourceTable`: a merged cell gives its text to its first cell, `null` to the rest. */
export function sourceTable(table) {
  return {
    name: table.name,
    columns: table.columns.map((column) => column.name),
    rows: table.rows.map((row, r) => row.map((_, c) => cellOf(table, r, c).text)),
  };
}
