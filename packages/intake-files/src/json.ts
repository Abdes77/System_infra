// Parsed JSON into tables (TIMPR-DETAILS.md, E3 and E4). The text has passed `scanJson` before
// `JSON.parse` saw it, so it is at most 1,000 levels deep and its values are counted.
//
// A key is only text from the file, such as `__proto__` or `toJSON`: an object is read with
// `Object.entries`, what it holds is kept in a `Map`, and no member of it is read by name.
import { cutText, numberText } from './cells.ts';
import { type Budget, ReadStop } from './limits.ts';
import { columnNames } from './names.ts';
import type { Notices } from './notices.ts';
import type { Cell, SourceTable } from './table.ts';
import type { Decoded } from './text.ts';

/** In Node 22 and not yet in the types of ES2023: an integer kept as its digits (`detect.ts`). */
const { isRawJSON } = JSON as unknown as {
  isRawJSON(value: unknown): value is { rawJSON: string };
};

/** A JSON object; a long integer is one too to JavaScript, but a number here. */
const isObject = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !isRawJSON(value);

const holdsNothing = (value: unknown): boolean =>
  value === null ||
  value === '' ||
  (typeof value === 'number' && !Number.isFinite(value)) ||
  (isObject(value) && !Object.keys(value).length);

/** The text of a value, `null` exactly when it holds nothing. */
function cellText(value: unknown): string | null {
  if (value === null || value === '') return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return numberText(value);
  if (typeof value === 'boolean') return String(value);
  if (isRawJSON(value)) return value.rawJSON;
  // Told by its text, since listing millions of keys once more takes seconds.
  const text = JSON.stringify(value);
  return text === '{}' ? null : text;
}

/**
 * The entries of an object whose keys are columns. More than `most` keys end the read before the
 * entries are listed: for 4 million of them that took 8 s and 600 MB.
 */
function entriesOf(value: object, most: number): [key: string, unknown][] {
  if (Object.keys(value).length > most) throw new ReadStop('too_many_columns', 'maxColumns');
  return Object.entries(value);
}

/** The values of a row: an object one level down gives one for each of its keys. */
function* fieldsOf(
  row: object,
  most: number,
): Generator<[key: string, inner: string | undefined, unknown]> {
  for (const [key, value] of entriesOf(row, most)) {
    const inner = isObject(value) ? entriesOf(value, most) : [];
    if (!inner.length) yield [key, undefined, value];
    else for (const [name, item] of inner) yield [key, name, item];
  }
}

interface Column {
  readonly key: string;
  readonly inner: string | undefined;
  /** Its place in a row. */
  index: number;
  /** Some row has a value in it. */
  filled: boolean;
  /** Where the text names it first; only looked for when the parsed order may differ. */
  seen: number;
}

/** The union of the keys of a table: `a.b` the key and `b` inside `a` are two columns. */
class Columns {
  readonly list: Column[] = [];
  readonly #plain = new Map<string, Column>();
  readonly #inner = new Map<string, Map<string, Column>>();

  find(key: string, inner: string | undefined): Column | undefined {
    return inner === undefined ? this.#plain.get(key) : this.#inner.get(key)?.get(inner);
  }

  add(key: string, inner: string | undefined): Column {
    const column = { key, inner, index: this.list.length, filled: false, seen: Infinity };
    this.list.push(column);
    if (inner === undefined) this.#plain.set(key, column);
    else {
      const under = this.#inner.get(key) ?? new Map<string, Column>();
      this.#inner.set(key, under.set(inner, column));
    }
    return column;
  }
}

/** One table to be: an array and what its first pass found. */
interface Source {
  /** The key of the array, or the name of the file. */
  readonly name: string;
  readonly elements: readonly unknown[];
  readonly columns: Columns;
  /** Rows with a value. */
  rows: number;
  /** Elements that are no objects. */
  others: number;
}

/** The first pass: the columns, and the rows counted against the limits before one is built. */
function survey(name: string, elements: readonly unknown[], budget: Budget): Source {
  const source: Source = { name, elements, columns: new Columns(), rows: 0, others: 0 };
  for (const element of elements) {
    if (!isObject(element)) {
      source.others++;
      continue;
    }
    let hasValue = false;
    for (const [key, inner, value] of fieldsOf(element, budget.limits.maxColumns)) {
      let column = source.columns.find(key, inner);
      if (!column) {
        // A table without a key has no header and is none, so it counts from its first.
        if (!source.columns.list.length) budget.takeTable();
        budget.takeColumns(1);
        column = source.columns.add(key, inner);
      }
      if (holdsNothing(value)) continue;
      column.filled = true;
      hasValue = true;
    }
    if (!hasValue) continue;
    budget.takeRow();
    source.rows++;
  }
  budget.takeCells(source.rows * source.columns.list.length);
  return source;
}

/** A key `JSON.parse` puts before all others, in the order of its number. */
const isIndexKey = (key: string): boolean => /^(?:0|[1-9]\d{0,9})$/.test(key);

/** The next character from `at` on that is no white space. */
function skipSpace(text: string, at: number): number {
  let i = at;
  while (' \t\r\n'.includes(text[i] ?? '-')) i++;
  return i;
}

/**
 * Calls `see` for each key of valid JSON in the order of the text, with the keys of the objects it
 * is in (`null` for an array): as far down as a key inside a row of a table under a key.
 * `isNested` says that the value is an object with a key.
 */
function walkKeys(
  text: string,
  see: (path: readonly (string | null)[], isNested: boolean) => void,
): void {
  const deepest = 4;
  const open: (string | null)[] = [];
  for (let at = 0; at < text.length; at++) {
    const c = text[at];
    if (c === '{') open.push('');
    else if (c === '[') open.push(null);
    else if (c === '}' || c === ']') open.pop();
    else if (c === '"') {
      let end = at + 1;
      while (text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      const colon = skipSpace(text, end + 1);
      if (text[colon] === ':' && open.length <= deepest) {
        open[open.length - 1] = JSON.parse(text.slice(at, end + 1)) as string;
        const value = skipSpace(text, colon + 1);
        see(open, text[value] === '{' && text[skipSpace(text, value + 1)] !== '}');
      }
      at = end;
    }
  }
}

/**
 * Puts columns into the order the text first names them, which `JSON.parse` loses when a key is a
 * number, such as a year.
 */
function orderColumns(text: string, sources: readonly Source[], isOneTable: boolean): void {
  const byKey = new Map(sources.map((source) => [source.name, source]));
  // A row is an element of the top array, or of an array under a key of the top object.
  const rowAt = isOneTable ? 1 : 2;
  let seen = 0;
  walkKeys(text, (path, isNested) => {
    const source = isOneTable ? sources[0] : byKey.get(path[0] ?? '');
    if (!source || (!isOneTable && path[1] !== null)) return;
    const [key, inner, ...deeper] = path.slice(rowAt);
    if (typeof key !== 'string' || inner === null || deeper.length) return;
    // An object with keys gives their columns, not one of its own.
    if (inner === undefined && isNested) return;
    const column = source.columns.find(key, inner);
    if (column) column.seen = Math.min(column.seen, seen++);
  });
  for (const { columns } of sources) {
    columns.list.sort((a, b) => a.seen - b.seen);
    for (const [index, column] of columns.list.entries()) column.index = index;
  }
}

/** The second pass. `null` for an array whose objects have no key: it has no header. */
function buildTable(
  source: Source,
  prefix: string,
  budget: Budget,
  notices: Notices,
): SourceTable | null {
  const { maxCellChars, maxColumns } = budget.limits;
  let cuts = 0;
  const short = (text: string): string => {
    if (text.length > maxCellChars) cuts++;
    return cutText(text, maxCellChars);
  };
  const { list } = source.columns;
  // Of a long key only what is kept: 500 names made of it would each be a copy of all of it.
  const start = (key: string) => key.slice(0, maxCellChars + 1);
  const raw = list.map(({ key, inner }) => (inner === undefined ? key : `${start(key)}.${inner}`));
  // Trailing columns with neither a name nor a value are dropped (A2).
  let width = list.length;
  while (width > 0 && !raw[width - 1] && !list[width - 1]?.filled) width--;
  const given = raw.slice(0, width);
  budget.takeNames(given);
  const name = short(prefix + (source.name || 'table'));
  if (!width) {
    notices.add('empty_table_dropped', { table: { name } });
    return null;
  }

  const rows: Cell[][] = [];
  for (const element of source.elements) {
    if (!isObject(element)) continue;
    const row: Cell[] = new Array<Cell>(width).fill(null);
    let hasValue = false;
    for (const [key, inner, value] of fieldsOf(element, maxColumns)) {
      const at = source.columns.find(key, inner)?.index;
      const text = cellText(value);
      if (at === undefined || text === null) continue;
      const cell = short(text);
      // A number may be 60 times longer than the file has it: `1e300`.
      budget.takeCharacters(cell.length);
      // A `maxCellChars` of 0 or 1 may leave nothing of it.
      if (!cell) continue;
      row[at] = cell;
      hasValue = true;
    }
    if (hasValue) rows.push(row);
  }

  const { names, changed } = columnNames(given.map(short));
  const table: SourceTable = { name, columns: names, rows };
  if (changed) notices.add('header_renamed', { table, count: changed });
  if (cuts) notices.add('cell_cut', { table, count: cuts });
  if (source.others) notices.add('ragged_rows', { table, count: source.others });
  return table;
}

/**
 * The tables of a JSON file: one for an array of objects, named `name`, or one for each key of an
 * object whose value is an array holding an object, named by `prefix` and the key. No table for `[]` and `{}`. Throws a
 * `ReadStop`: `unknown_format` for any other value without a table, or a broken limit.
 */
export function readJson(
  value: unknown,
  name: string,
  text: Decoded,
  budget: Budget,
  notices: Notices,
  prefix = '',
): SourceTable[] {
  const isOneTable = Array.isArray(value);
  let arrays: [name: string, elements: unknown[]][] = [];
  let others: string[] = [];
  if (Array.isArray(value)) {
    if (!value.length) return [];
    if (value.some(isObject)) arrays = [[name, value]];
  } else if (isObject(value)) {
    const entries: [string, unknown][] = Object.entries(value);
    if (!entries.length) return [];
    for (const [key, item] of entries) {
      if (Array.isArray(item) && item.some(isObject)) arrays.push([key, item]);
      else others.push(key);
    }
  }
  if (!arrays.length) throw new ReadStop('unknown_format');

  // Numbers as keys come first out of `JSON.parse`; then the order is read from the text again.
  if (!isOneTable && [...others, ...arrays.map(([key]) => key)].some(isIndexKey)) {
    const places = new Map<string, number>();
    walkKeys(text.text, (path) => {
      const [key] = path;
      if (path.length === 1 && typeof key === 'string' && !places.has(key))
        places.set(key, places.size);
    });
    const place = (key: string) => places.get(key) ?? 0;
    arrays = arrays.toSorted(([a], [b]) => place(a) - place(b));
    others = others.toSorted((a, b) => place(a) - place(b));
  }
  for (const key of others) notices.add('entry_skipped', { detail: key });

  const sources = arrays.map(([key, elements]) => survey(key, elements, budget));
  const hasIndexKey = sources.some(({ columns }) =>
    columns.list.some(({ key, inner }) => isIndexKey(key) || isIndexKey(inner ?? '')),
  );
  if (hasIndexKey) orderColumns(text.text, sources, isOneTable);

  const before = isOneTable ? '' : prefix;
  const tables = sources.flatMap((source) => buildTable(source, before, budget, notices) ?? []);
  if (text.guessed && text.encoding !== 'utf-8') {
    const table = isOneTable ? tables[0] : undefined;
    notices.add('encoding_guessed', { ...(table && { table }), detail: text.encoding });
  }
  return tables;
}
