// A second reading of a document, for the tests of places: what stands at a place, found without
// the package's own readers (none is imported here). A PDF is read with `getTextContent` of
// pdfjs-dist, other kinds from the decoded text of their parts.
import { unzipSync } from 'fflate';
import { Parser } from 'htmlparser2';
import { getDocument, Util } from 'pdfjs-dist/legacy/build/pdf.mjs';
import PostalMime from 'postal-mime';
import { PDF_ASSETS } from '../src/assets.ts';
import type { Box, DocFormat, Place, ReadDocument } from '../src/types.ts';

/** What stands at a place. `around`: of a box, the space its texts take; `size`: their height. */
export interface Found {
  text: string;
  around?: Box;
  size?: { x: number; y: number };
}

export interface SecondReading {
  /** Null when nothing stands there. */
  at(place: Place): Promise<Found | null>;
  /** All texts the place touches, each as a whole: a PDF gives a sentence as one text. */
  near(place: Place): Promise<string>;
  /** Of a box: how far its sides are, in text heights, from where `value` stands in those texts, a
   * letter's place being its share of the text's width. Of several, the nearest; null for none. */
  off(place: Place, value: string): Promise<number | null>;
  close(): Promise<void>;
}

/** White space joined, and the letters of presentation forms (joined or shaped ones) made plain. */
export const plain = (text: string): string =>
  text
    .replace(/[\uFB00-\uFDFF\uFE70-\uFEFC]/g, (letter) => letter.normalize('NFKC'))
    .replace(/\s+/g, ' ')
    .trim();

// ---------- PDF ----------

/** A text of pdf.js, in points of the upright page. */
interface Item {
  text: string;
  rtl: boolean;
  x0: number;
  x1: number;
  baseline: number;
  height: number;
}

interface PdfPage {
  width: number;
  height: number;
  items: Item[];
}

/** A gap this wide, in text heights, is a space: pdf.js's own rule between two texts. */
const SPACE = 0.102;

/** A character, and the part of its text's width that falls to it. */
type Letter = Pick<Item, 'text' | 'x0' | 'x1' | 'baseline' | 'height'>;

function lettersOf(item: Item): Letter[] {
  const wide = (item.x1 - item.x0) / item.text.length;
  return Array.from({ length: item.text.length }, (_, i) => {
    const x0 = item.rtl ? item.x1 - (i + 1) * wide : item.x0 + i * wide;
    return { ...item, text: item.text.charAt(i), x0, x1: x0 + wide };
  });
}

/** The texts of a line or of several, from top to bottom and in the direction of their script. */
function inOrder(items: Item[]): Letter[] {
  const rows: Item[][] = [];
  for (const item of items.toSorted((a, b) => a.baseline - b.baseline)) {
    const row = rows.at(-1);
    const [first] = row ?? [];
    if (row && first && item.baseline - first.baseline < Math.max(item.height, first.height) / 2) {
      row.push(item);
    } else rows.push([item]);
  }
  const letters = (rtl: boolean) =>
    items.reduce((n, i) => (i.rtl === rtl ? n + (i.text.match(/\p{L}/gu)?.length ?? 0) : n), 0);
  const fromRight = letters(true) > letters(false);
  return rows.flatMap((row, r) => {
    row.sort((a, b) => a.x0 - b.x0);
    const texts = row.map((item, i): Letter[] => {
      const before = row[i - 1];
      const apart = before && item.x0 - before.x1 > SPACE * item.height;
      const space = { ...item, text: ' ', x0: before?.x1 ?? item.x0, x1: item.x0 };
      const own = lettersOf(item);
      if (!apart) return own;
      return fromRight ? [...own, space] : [space, ...own];
    });
    const line = (fromRight ? texts.reverse() : texts).flat();
    const [first] = line;
    return r > 0 && first ? [{ ...first, text: ' ', x1: first.x0 }, ...line] : line;
  });
}

const textOf = (letters: Letter[]): string => letters.map(({ text }) => text).join('');

/** Each place where `value` stands in the letters, white space joined. */
function* spotsOf(letters: Letter[], value: string): Generator<Letter[]> {
  const joined: Letter[] = [];
  for (const letter of letters) {
    for (const text of letter.text.replace(/\s/, ' ') === ' ' ? ' ' : plain(letter.text)) {
      if (text !== ' ' || joined.at(-1)?.text !== ' ') joined.push({ ...letter, text });
    }
  }
  const [all, wanted] = [textOf(joined), plain(value)];
  for (let i = all.indexOf(wanted); i >= 0; i = all.indexOf(wanted, i + 1)) {
    yield joined.slice(i, i + wanted.length);
  }
}

/** The space letters take, in points: from the top of high ones to the baseline. */
const around = (letters: Pick<Item, 'x0' | 'x1' | 'baseline' | 'height'>[]): Box => ({
  x0: Math.min(...letters.map(({ x0 }) => x0)),
  y0: Math.min(...letters.map(({ baseline, height }) => baseline - 0.7 * height)),
  x1: Math.max(...letters.map(({ x1 }) => x1)),
  y1: Math.max(...letters.map(({ baseline }) => baseline)),
});

async function openPdf(bytes: Uint8Array): Promise<SecondReading> {
  const task = getDocument({
    data: new Uint8Array(bytes),
    ...PDF_ASSETS,
    useWorkerFetch: false,
    useSystemFonts: false,
    verbosity: 0,
  });
  const document = await task.promise;
  const pages = new Map<number, Promise<PdfPage>>();

  async function readPage(number: number): Promise<PdfPage> {
    const page = await document.getPage(number);
    const { width, height, transform } = page.getViewport({ scale: 1 });
    const items: Item[] = [];
    for (const item of (await page.getTextContent()).items) {
      if (!('str' in item) || item.str.trim() === '') continue;
      const [a, b, , , x, baseline] = Util.transform(transform, item.transform) as number[];
      // Texts that stand upright on the upright page only: the tests have no others.
      if (Math.abs(b as number) > 0.01 * Math.abs(a as number)) continue;
      const x0 = x as number;
      items.push({
        // A number of the font's own: a letter stands there, but the file does not say which.
        text: item.str.replace(/[\uE000-\uEFFF]/g, '\uFFFD'),
        rtl: item.dir === 'rtl',
        x0,
        x1: x0 + item.width,
        baseline: baseline as number,
        height: item.height,
      });
    }
    return { width, height, items };
  }

  async function pageOf(number: number): Promise<PdfPage> {
    if (number < 1 || number > document.numPages) return { width: 1, height: 1, items: [] };
    let reading = pages.get(number);
    if (!reading) {
      reading = readPage(number);
      pages.set(number, reading);
    }
    return reading;
  }
  /** The texts whose middle is as high as the box. */
  const beside = ({ height, items }: PdfPage, box: Box) =>
    items.filter((item) => {
      const y = (item.baseline - 0.3 * item.height) / height;
      return box.y0 < y && y < box.y1;
    });
  /** The texts a box touches. */
  const touched = (read: PdfPage, box: Box) =>
    inOrder(
      beside(read, box).filter(
        ({ x0, x1 }) => x0 / read.width < box.x1 && box.x0 < x1 / read.width,
      ),
    );

  return {
    near: async ({ page, box }) => (box ? textOf(touched(await pageOf(page), box)) : ''),
    async off({ page, box }, value) {
      if (!box) return null;
      const read = await pageOf(page);
      const { width, height } = read;
      let least: number | null = null;
      for (const letters of spotsOf(touched(read, box), value)) {
        const spot = around(letters);
        const sides = [
          box.x0 * width - spot.x0,
          box.x1 * width - spot.x1,
          box.y0 * height - spot.y0,
          box.y1 * height - spot.y1,
        ].map(Math.abs);
        const far = Math.max(...sides) / Math.max(...letters.map((letter) => letter.height));
        least = Math.min(least ?? far, far);
      }
      return least;
    },
    async at({ page, box }) {
      if (!box) return null;
      const read = await pageOf(page);
      const { width, height } = read;
      const inside = beside(read, box).filter((item) => {
        const x = (item.x0 + item.x1) / 2 / width;
        return box.x0 < x && x < box.x1;
      });
      if (inside.length === 0) return null;
      const size = Math.max(...inside.map((item) => item.height));
      const { x0, y0, x1, y1 } = around(inside);
      return {
        text: textOf(inOrder(inside)),
        around: { x0: x0 / width, y0: y0 / height, x1: x1 / width, y1: y1 / height },
        size: { x: size / width, y: size / height },
      };
    },
    close: () => task.destroy(),
  };
}

// ---------- the other kinds ----------

/** The lines outside tables, without the blank ones, and the tables with their header. */
interface Decoded {
  lines: string[];
  tables: (string | null)[][][];
}

const linesOf = (text: string): string[] => text.split(/\r?\n/).filter((line) => /\S/.test(line));
const utf8 = (bytes: Uint8Array): string => new TextDecoder().decode(bytes); // without its mark

/** A table's cells as they are written, set into columns; what a merged cell covers is null. */
class Grid {
  readonly rows: (string | null)[][] = [];
  /** For each column, how many rows from here on a cell above reaches into. */
  readonly #covered: number[] = [];
  #column = 0;

  row(): void {
    this.rows.push([]);
    this.#column = 0;
  }

  #skipCovered(): void {
    for (; (this.#covered[this.#column] ?? 0) > 0; this.#column++) {
      (this.#covered[this.#column] as number)--;
      this.rows.at(-1)?.push(null);
    }
  }

  cell(text: string, columns: number, rows: number): void {
    this.#skipCovered();
    for (let i = 0; i < columns; i++, this.#column++) {
      this.rows.at(-1)?.push(i === 0 && /\S/.test(text) ? text : null);
      this.#covered[this.#column] = rows - 1;
    }
  }

  endRow(): void {
    this.#skipCovered();
  }

  /** Without the rows and columns in which nothing stands. */
  filled(): (string | null)[][] {
    const rows = this.rows.filter((row) => row.some((cell) => cell !== null));
    const used = (column: number) => rows.some((row) => (row[column] ?? null) !== null);
    return rows.map((row) => row.filter((_, column) => used(column)));
  }
}

const UNSEEN = new Set(['head', 'style', 'script', 'title']);
const INLINE = new Set('a b bdi bdo em font i o:p small span strong sub sup u'.split(' '));

function decodeHtml(source: string): Decoded {
  const tables: Decoded['tables'] = [];
  let [out, cell, unseen] = ['', null as string | null, 0];
  let grid: Grid | null = null;
  let span = { columns: 1, rows: 1 };
  const write = (text: string) => {
    if (cell === null) out += text;
    else cell += text;
  };
  const parser = new Parser({
    onopentag(name, attributes) {
      if (UNSEEN.has(name)) unseen++;
      if (name === 'table') grid = new Grid();
      else if (name === 'tr') grid?.row();
      else if (name === 'td' || name === 'th') {
        cell = '';
        span = { columns: Number(attributes.colspan ?? 1), rows: Number(attributes.rowspan ?? 1) };
      }
      if (!INLINE.has(name)) write('\n');
    },
    ontext(text) {
      if (unseen === 0) write(text.replace(/\s+/g, ' '));
    },
    onclosetag(name) {
      if (UNSEEN.has(name)) unseen--;
      if (name === 'td' || name === 'th') {
        grid?.cell(cell ?? '', span.columns, span.rows);
        cell = null;
      } else if (name === 'tr') grid?.endRow();
      else if (name === 'table' && grid) {
        tables.push(grid.filled());
        grid = null;
      }
      if (!INLINE.has(name)) write('\n');
    },
  });
  parser.end(source);
  return { lines: linesOf(out).map((line) => line.trim()), tables };
}

function decodeWord(bytes: Uint8Array): Decoded {
  const main = unzipSync(bytes)['word/document.xml'];
  if (!main) throw new Error('no main part');
  const tables: Decoded['tables'] = [];
  let [out, cell, inText] = ['', null as string | null, false];
  let grid: Grid | null = null;
  let [columns, covered] = [1, false];
  const write = (text: string) => {
    if (cell === null) out += text;
    else cell += text;
  };
  const parser = new Parser(
    {
      onopentag(name, attributes) {
        const value = attributes['w:val'];
        if (name === 'w:tbl') grid = new Grid();
        else if (name === 'w:tr') grid?.row();
        else if (name === 'w:tc') [cell, columns, covered] = ['', 1, false];
        else if (name === 'w:gridSpan') columns = Number(value);
        else if (name === 'w:vMerge') covered = value !== 'restart';
        else if (name === 'w:t') inText = true;
        // In the settings of a paragraph, a `w:tab` is a place to stop at and has a value.
        else if (name === 'w:tab' && value === undefined) write('\t');
        else if (name === 'w:br') write('\n');
      },
      ontext(text) {
        if (inText) write(text);
      },
      onclosetag(name) {
        if (name === 'w:t') inText = false;
        else if (name === 'w:p') write('\n');
        else if (name === 'w:tc') {
          grid?.cell(covered ? '' : (cell ?? ''), columns, 1);
          cell = null;
        } else if (name === 'w:tbl' && grid) {
          tables.push(grid.filled());
          grid = null;
        }
      },
    },
    { xmlMode: true },
  );
  parser.end(utf8(main));
  return { lines: linesOf(out), tables };
}

async function decode(bytes: Uint8Array, format: DocFormat): Promise<Decoded> {
  if (format === 'docx') return decodeWord(bytes);
  if (format === 'html') return decodeHtml(utf8(bytes));
  if (format === 'text') return { lines: linesOf(utf8(bytes)), tables: [] };
  if (format !== 'eml') return { lines: [], tables: [] }; // a picture has no text
  // The body that is read (design 10.1): the HTML when it holds a table, else the plain text.
  const { subject = '', html = '', text = '' } = await PostalMime.parse(bytes);
  const body = html.includes('<table') ? decodeHtml(html) : { lines: linesOf(text), tables: [] };
  return { lines: [subject, ...body.lines], tables: body.tables };
}

export async function openSecond(bytes: Uint8Array, format: DocFormat): Promise<SecondReading> {
  if (format === 'pdf') return openPdf(bytes);
  const { lines, tables } = await decode(bytes, format);
  const at = async ({ page, line, from, to, cell }: Place): Promise<Found | null> => {
    if (page !== 1) return null;
    // The first row of a table names its columns.
    const text = cell
      ? tables[cell.table - 1]?.[cell.row + 1]?.[cell.column]
      : lines[(line ?? 0) - 1]?.slice(from, to);
    return text === undefined || text === null ? null : { text };
  };
  return {
    at,
    // A value can go on in the next line.
    near: async (place) =>
      place.line === undefined
        ? ((await at(place))?.text ?? '')
        : lines.slice(place.line - 1, place.line + 1).join(' '),
    off: async () => null,
    close: async () => {},
  };
}

// ---------- the places of a reading ----------

/** How far, in text heights, a box may reach over its text or stay short of it. */
const ROOM = 0.6;

/** Why a place does not lead to `value` and to nothing else; null when it does. */
export async function faultAt(
  second: SecondReading,
  place: Place,
  value: string,
): Promise<string | null> {
  const { box } = place;
  if (box) {
    const { x0, y0, x1, y1 } = box;
    if (!(0 <= x0 && x0 < x1 && x1 <= 1 && 0 <= y0 && y0 < y1 && y1 <= 1)) return 'no box';
  }
  const found = await second.at(place);
  if (!found) return 'nothing there';
  // Characters of a line are the value as it stands, spaces and all.
  if (place.from !== undefined && found.text !== value) return `reads "${found.text}"`;
  if (plain(found.text) !== plain(value)) return `reads "${plain(found.text)}"`;
  const { around, size } = found;
  if (box && around && size) {
    const far = (['x0', 'x1', 'y0', 'y1'] as const).filter((side) => {
      const room = ROOM * (side.startsWith('x') ? size.x : size.y);
      return Math.abs(box[side] - around[side]) > room;
    });
    if (far.length > 0) return `far from its text at ${far.join(', ')}`;
  }
  return null;
}

/** Looks up every value of a found table and every line of what the package read. */
export async function checkPlaces(
  read: Pick<ReadDocument, 'lines' | 'tables'>,
  second: SecondReading,
): Promise<{ places: number; faults: string[] }> {
  const faults: string[] = [];
  const wanted: { name: string; place: Place | null | undefined; value: string }[] = [];
  for (const { line, page, text, box } of read.lines) {
    const place: Place = { page, line, ...(box && { box }) };
    wanted.push({ name: `line ${line}`, place, value: text });
  }
  for (const { number, table, places } of read.tables) {
    table.rows.forEach((row, r) => {
      row.forEach((value, c) => {
        const name = `table ${number} row ${r} column ${c}`;
        const place = places[r]?.[c];
        if (value !== null) wanted.push({ name, place, value });
        else if (place !== null) faults.push(`${name}: a place for an empty cell`);
      });
    });
  }
  // Two equal values ("each") with one place would both read right there.
  const taken = new Map<string, string>();
  for (const { name, place, value } of wanted) {
    if (!place) {
      faults.push(`${name} "${value}": no place`);
      continue;
    }
    const { line, from, box, cell } = place;
    const key = JSON.stringify([place.page, box ?? cell ?? [line, from]]);
    const other = taken.get(key);
    taken.set(key, name);
    const fault = other ? `the place of ${other}` : await faultAt(second, place, value);
    if (fault) faults.push(`${name} "${value}": ${fault}`);
  }
  return { places: wanted.length, faults };
}
