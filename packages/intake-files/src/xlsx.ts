// An Excel workbook into one table per sheet (design part 40, 14.2). Its parts are XML in a zip, and
// both can lie about their size: `archive.ts` holds the zip to what it declares, `xlsx-sheet.ts` holds
// each cell against the limits, and only what they accepted is handed to `read-excel-file`.
import { posix } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { readSheet } from 'read-excel-file/universal-single-thread';
import { type Archive, type ArchiveEntry, EntryFault } from './archive.ts';
import { cutText, ownText } from './cells.ts';
import { type Budget, ReadStop } from './limits.ts';
import { columnNames } from './names.ts';
import type { Notices } from './notices.ts';
import type { Cell, SourceTable } from './table.ts';
import { NumberFormats } from './xlsx-formats.ts';
import { isTextOf, SheetScan, type WorkbookContext } from './xlsx-sheet.ts';
import { hasDoctype, joinedText, readXml, unescaped, type XmlEvents } from './xml.ts';

const corrupt = () => new EntryFault('corrupt');

/** Longer than any id of a relationship or name of a part. */
const LONGEST_NAME = 2_000;

/** An id or the name of a part, which is kept until all sheets are read. */
function nameOf(text: string): string {
  if (text.length > LONGEST_NAME) throw corrupt();
  return ownText(text);
}

/** The parts of a workbook. A name is only looked up in the archive, whatever it says. */
export class Parts {
  readonly #archive: Archive;
  readonly #budget: Budget;
  /** By their names in lower case, from the root: two parts may not differ in case alone. */
  readonly #byName = new Map<string, ArchiveEntry>();
  readonly #used = new Set<ArchiveEntry>();

  constructor(archive: Archive, budget: Budget) {
    this.#archive = archive;
    this.#budget = budget;
    for (const entry of archive.entries) {
      // `resolve` takes quadratic time on `a/../a/../`, and no part is asked for by a longer name.
      if (entry.name.length > LONGEST_NAME) continue;
      const name = posix.resolve('/', entry.name).toLowerCase();
      if (!this.#byName.has(name)) this.#byName.set(name, entry);
    }
  }

  /** A part once more, for a search of its text. */
  pieces(part: string): AsyncIterable<Uint8Array> {
    const entry = this.#byName.get(part.toLowerCase());
    if (!entry) throw corrupt();
    return this.#archive.pieces(entry);
  }

  has(part: string): boolean {
    return this.#byName.has(part.toLowerCase());
  }

  /** Reads a part the workbook needs. None is needed twice: two sheets that share one are a trick. */
  read(part: string, on: XmlEvents, rest?: () => Promise<void>): Promise<void> {
    const entry = this.#byName.get(part.toLowerCase());
    if (!entry || this.#used.has(entry)) throw corrupt();
    this.#used.add(entry);
    return readXml(this.#archive.pieces(entry), on, this.#budget, rest);
  }

  /**
   * No part may declare a document type, not even one that was not read; but such a part may be
   * damaged, since nothing is taken from it.
   */
  async checkOthers(): Promise<void> {
    for (const entry of this.#archive.entries) {
      if (this.#used.has(entry) || !/\.(?:xml|rels)$/i.test(entry.name)) continue;
      const isRefused = await hasDoctype(this.#archive.pieces(entry)).catch((error) => {
        if (error instanceof EntryFault) return false;
        throw error;
      });
      if (isRefused) throw corrupt();
    }
  }
}

interface Relations {
  /** Only of the ids asked for: a file may hold millions. */
  byId: Map<string, { isWorksheet: boolean; part: string }>;
  /** The part of the first relationship of a type, such as `styles`. */
  byType: Map<string, string>;
}
export const TYPES = ['officeDocument', 'sharedStrings', 'styles'];

/** The relationships of a part, or of the package itself for the part `/`. */
export async function relationsOf(
  parts: Parts,
  from: string,
  ids: ReadonlySet<string> = new Set(),
  types: readonly string[] = TYPES,
): Promise<Relations> {
  const { dir, base } = posix.parse(from);
  // Resolved only at the end, once for each: a file may name the same id or type again and again.
  const byId = new Map<string, { isWorksheet: boolean; target: string }>();
  const byType = new Map<string, string>();
  await parts.read(posix.join(dir, '_rels', `${base}.rels`), {
    open(name, _parent, attribute) {
      if (name !== 'Relationship') return;
      const id = attribute('Id') ?? '';
      // The last word is the same in the older and in the strict standard.
      const uri = attribute('Type') ?? '';
      const type = uri.slice(uri.lastIndexOf('/') + 1);
      const target = () => nameOf(attribute('Target') ?? '');
      if (ids.has(id))
        byId.set(nameOf(id), { isWorksheet: type === 'worksheet', target: target() });
      if (types.includes(type) && !byType.has(type)) byType.set(type, target());
    },
  });
  // Relative to the folder of the part, or from the root with a `/`.
  const partOf = (target: string) => posix.resolve(dir, target);
  return {
    byId: new Map(
      [...byId].map(([id, { isWorksheet, target }]) => [id, { isWorksheet, part: partOf(target) }]),
    ),
    byType: new Map([...byType].map(([type, target]) => [type, partOf(target)])),
  };
}

export interface Outline {
  /** `isHidden`: the sheet says a state other than `visible`; `readSource` reads it all the same. */
  sheets: { name: string; isCut: boolean; id: string; isHidden: boolean }[];
  is1904: boolean;
}

/** The sheets of the main part in their order, hidden ones too, and the system of its dates. */
export async function readOutline(
  parts: Parts,
  main: string,
  mostSheets: number,
  budget: Budget,
): Promise<Outline> {
  const { maxCellChars } = budget.limits;
  const sheets: Outline['sheets'] = [];
  let is1904: boolean | undefined;
  await parts.read(main, {
    open(name, parent, attribute) {
      if (name === 'workbookPr') is1904 ??= /^(?:1|true)$/.test(attribute('date1904') ?? '');
      if (name !== 'sheet' || parent !== 'sheets') return;
      // Each has a part of its own.
      if (sheets.length >= mostSheets) throw corrupt();
      const given = unescaped(attribute('name') ?? '', budget);
      budget.takeNames([given]);
      sheets.push({
        name: ownText(cutText(given, maxCellChars)),
        isCut: given.length > maxCellChars,
        id: nameOf(attribute(':id') ?? ''),
        isHidden: (attribute('state') ?? 'visible') !== 'visible',
      });
    },
  });
  return { sheets, is1904: is1904 ?? false };
}

type SharedTexts = Pick<WorkbookContext, 'texts' | 'cutTexts'>;

/** The texts cells name by number. A text is cut here, once, however many cells name it. */
async function readSharedTexts(
  parts: Parts,
  part: string | undefined,
  budget: Budget,
): Promise<SharedTexts> {
  const texts: string[] = [];
  const cutTexts = new Set<number>();
  if (!part) return { texts, cutTexts };
  const { maxCells, maxTables, maxColumns, maxCellChars } = budget.limits;
  // More than all cells and headers could name. A text of no letter costs memory too.
  const most = maxCells + maxTables * maxColumns;
  let item = '';
  await parts.read(part, {
    open(name) {
      if (name === 'si') item = '';
    },
    text(text, name, parent) {
      if (isTextOf('si', name, parent)) item = joinedText(item, text);
    },
    close(name) {
      if (name !== 'si') return;
      if (texts.length >= most) throw new ReadStop('too_many_cells', 'maxCells');
      const text = unescaped(item, budget);
      if (text.length > maxCellChars) cutTexts.add(texts.length);
      texts.push(cutText(text, maxCellChars));
    },
  });
  return { texts, cutTexts };
}

/** Rows are handed on when their XML has so many characters, so that a sheet is never held whole. */
const BLOCK = 250_000;

/** What `read-excel-file` needs besides the sheet; it knows a part by these names. */
const FRAME = {
  'xl/workbook.xml': strToU8('<workbook><sheets><sheet name="1" id="1"/></sheets></workbook>'),
  'xl/_rels/workbook.xml.rels': strToU8(
    '<Relationships><Relationship Id="1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="sheet.xml"/></Relationships>',
  ),
};

/** A workbook of one sheet with these `<row>` elements and nothing else, without compression. */
export const rebuilt = (rows: string): Uint8Array =>
  zipSync(
    {
      ...FRAME,
      'xl/sheet.xml': strToU8(`<worksheet><sheetData>${rows}</sheetData></worksheet>`),
    },
    { level: 0 },
  );

/** The cells of rows `SheetScan` wrote. */
const cellsOf = async (scan: SheetScan, shared: readonly string[]): Promise<Cell[][]> =>
  // Without a style or a boolean every value is a text, or a raw number `parseNumber` makes one.
  (await readSheet<string>(rebuilt(scan.take()), {
    trim: false,
    parseNumber: (raw) => {
      if (raw.startsWith('s')) return shared[Number(raw.slice(1))] ?? '';
      return raw.startsWith('x') ? scan.takeLong(Number(raw.slice(1))) : raw;
    },
  })) as Cell[][];

async function readTable(
  parts: Parts,
  part: string | undefined,
  sheet: Outline['sheets'][number],
  prefix: string,
  book: WorkbookContext,
  notices: Notices,
): Promise<SourceTable | null> {
  const scan = new SheetScan(book);
  const cells: Cell[][] = [];
  const read = async () => {
    for (const row of await cellsOf(scan, book.texts)) cells.push(row);
  };
  // A sheet of another kind, such as a chart, has no cells.
  if (part)
    await parts.read(part, scan, async () => {
      if (scan.size >= BLOCK) await read();
    });
  if (scan.size) await read();

  // Put before the name only here: the path of an entry may be long, and a workbook have 2,000 sheets.
  const name = prefix + sheet.name;
  const { maxCellChars } = book.budget.limits;
  const table: SourceTable = { name: cutText(name, maxCellChars), columns: [], rows: cells };
  if (scan.formulasWithoutValue)
    notices.add('formula_without_value', { table, count: scan.formulasWithoutValue });
  const header = cells.shift();
  if (!header) {
    notices.add('empty_table_dropped', { table });
    return null;
  }
  for (const row of [header, ...cells]) while (row.length < scan.width) row.push(null);
  const given = header.map((cell) => cell ?? '');
  book.budget.takeNames(given);
  const { names, changed } = columnNames(given);
  table.columns = names;
  const cuts = scan.cuts + (sheet.isCut || name.length > maxCellChars ? 1 : 0);
  if (changed) notices.add('header_renamed', { table, count: changed });
  if (cuts) notices.add('cell_cut', { table, count: cuts });
  return table;
}

/**
 * The tables of a workbook, one for each sheet with a value, in its order, each named by `prefix`
 * and the name of its sheet. Throws an `EntryFault` for a workbook that cannot be read and a
 * `ReadStop` for a broken limit.
 */
export async function readWorkbook(
  archive: Archive,
  budget: Budget,
  notices: Notices,
  prefix = '',
): Promise<SourceTable[]> {
  const parts = new Parts(archive, budget);
  const root = parts.has('/_rels/.rels') ? await relationsOf(parts, '/') : undefined;
  const main = root?.byType.get('officeDocument') ?? '/xl/workbook.xml';
  const { sheets, is1904 } = await readOutline(parts, main, archive.entries.length, budget);
  const relations = await relationsOf(parts, main, new Set(sheets.map(({ id }) => id)));
  /** A part some writers leave without a relationship. */
  const besides = (type: string, file: string): string | undefined => {
    const usual = posix.join(posix.dirname(main), file);
    return relations.byType.get(type) ?? (parts.has(usual) ? usual : undefined);
  };
  const formats = new NumberFormats();
  const styles = besides('styles', 'styles.xml');
  if (styles) await parts.read(styles, formats);
  const shared = await readSharedTexts(
    parts,
    besides('sharedStrings', 'sharedStrings.xml'),
    budget,
  );

  const book: WorkbookContext = { budget, ...shared, formats, is1904 };
  const tables: SourceTable[] = [];
  for (const sheet of sheets) {
    const relation = relations.byId.get(sheet.id);
    if (!relation) throw corrupt();
    const part = relation.isWorksheet ? relation.part : undefined;
    const table = await readTable(parts, part, sheet, prefix, book, notices);
    if (table) tables.push(table);
  }
  await parts.checkOthers();
  return tables;
}
