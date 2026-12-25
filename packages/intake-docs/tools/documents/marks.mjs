// The documents whose values stand in running text (group `text`). Their data file has `tables`, and
// the values are marked where they stand in the text of the blocks:
//
//   {+name|Edith Marlow}     begins the next row of the table that has the column `name`
//   {phone|020 7946 0301}    a value of the row begun last
//   {category>|Colour}       a value of every row begun from here on, until the next such mark
//   {price#2|£14}            a value of row 2 (from 1); `#1-3` and `#1,4` name several rows
//
//   tables    [{ name, columns, chosen, rule }]: `columns` gives each key its column name (a key is
//             used by one table only); `chosen` lists the names, of the table or of its columns, that do
//             not stand in the document; `rule` says why the names and values are what they are
//
// A mark may run over the end of a line; its value is then joined with a space. The marks are taken
// out before anything is written, so the document shows none.

const MARK = /\{(\+?)(\w+)(>?)(?:#([\d,-]+))?\|([^{}|]+)\}/g;
/** The blocks that hold one text: a string, or a list of lines. */
const PLAIN = ['title', 'heading', 'text', 'small'];

/** The block with every text of it put through `change`, in the order a reader meets them. */
function mapBlock(block, change) {
  const lines = (text) =>
    Array.isArray(text) ? change(text.join('\n')).split('\n') : change(text);
  if (block.columns) return { ...block, columns: block.columns.map((b) => mapBlock(b, change)) };
  if (block.card) return { ...block, card: block.card.map((b) => mapBlock(b, change)) };
  if (block.items) return { ...block, items: block.items.map(lines) };
  if (block.priced) return { ...block, priced: block.priced.map((row) => row.map(change)) };
  const kind = PLAIN.find((name) => name in block);
  return kind ? { ...block, [kind]: lines(block[kind]) } : block;
}

function rowNumbers(list) {
  return list.split(',').flatMap((part) => {
    const [first, last = first] = part.split('-').map(Number);
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
  });
}

/**
 * The data without marks. `flow` is all its text in order, texts parted by a line end; `marked` the
 * tables, each value of a row as { text, start, end } (`start` and `end` in `flow`) or null.
 */
export function readMarks(data) {
  const stop = (message) => {
    throw new Error(`${data.id}: ${message}`);
  };
  const tables = data.tables.map((table) => ({ ...table, rows: [], lasting: {} }));
  const later = [];
  let flow = '';
  const put = (row, key, value) => {
    if (!row) stop(`"${value.text}" stands before the first row`);
    if (row[key]) stop(`"${value.text}" and "${row[key].text}" are one value`);
    row[key] = value;
  };
  const change = (source) => {
    let out = '';
    let read = 0;
    for (const found of source.matchAll(MARK)) {
      const [whole, begins, key, lasts, numbers, text] = found;
      const table = tables.find(({ columns }) => key in columns) ?? stop(`no column "${key}"`);
      out += source.slice(read, found.index);
      const start = flow.length + out.length;
      const value = { text: text.replace(/\s*\n\s*/g, ' '), start, end: start + text.length };
      if (text !== text.trim()) stop(`"${text}" begins or ends with a space`);
      if (begins) table.rows.push({ ...table.lasting });
      if (lasts) table.lasting[key] = value;
      else if (numbers)
        later.push(() => rowNumbers(numbers).map((n) => put(table.rows[n - 1], key, value)));
      else put(table.rows.at(-1), key, value);
      out += text;
      read = found.index + whole.length;
    }
    out += source.slice(read);
    if (/[{}]/.test(out)) stop(`a mark is not closed or not known in "${out}"`);
    flow += `${out}\n`;
    return out;
  };
  const content = data.content.map((block) => mapBlock(block, change));
  for (const run of later) run();
  const said = `${data.email?.subject ?? ''}\n${flow}`.toLowerCase();
  // A name stands in the document also as the beginning of a longer word ("Service" in "Services").
  const isSaid = (name) => {
    const word = name.toLowerCase();
    let at = said.indexOf(word);
    while (at > 0 && /\p{L}/u.test(said[at - 1])) at = said.indexOf(word, at + 1);
    return at >= 0;
  };
  for (const { name, columns, chosen = [], rule, rows } of tables) {
    if (!rule) stop(`"${name}" has no rule`);
    if (rows.length === 0) stop(`"${name}" has no row`);
    for (const word of [name, ...Object.values(columns)]) {
      if (isSaid(word) === chosen.includes(word)) {
        stop(`"${word}" stands in the document, or is chosen: one of the two`);
      }
    }
  }
  const marked = tables.map(({ name, columns, rows }) => ({
    name,
    columns: Object.values(columns),
    rows: rows.map((row) => Object.keys(columns).map((key) => row[key] ?? null)),
  }));
  return { ...data, content, flow, marked };
}

/** Everything a line of the file can hold: `write(pieces)` once a line, a piece being a text of the data. */
function eachLine(content, write, { item = '', between = () => ' ' } = {}) {
  for (const block of content) {
    if (block.columns) eachLine(block.columns, write, { item, between });
    for (const text of block.items ?? []) {
      [text].flat().forEach((line, i) => {
        write([{ is: i === 0 ? item : ' '.repeat(item.length) }, line]);
      });
    }
    for (const [start, end, under] of block.priced ?? []) {
      write([start, { is: between(start, end) }, end]);
      if (under) for (const line of under.split('\n')) write([line]);
    }
    // As mail programs write a table in plain text: every cell on a line of its own.
    const { columns = [], rows = [] } = block.table ?? {};
    for (const cell of [...columns.map(({ name }) => name), ...rows.flat()])
      write([{ is: cell ?? '' }]);
    const kind = PLAIN.find((name) => name in block);
    if (kind) for (const line of [block[kind]].flat()) write([line]);
    write(null);
  }
}

/** How plain text sets a mark before an item, and dots between a thing and its price. */
export const PLAIN_TEXT = {
  item: '- ',
  between: (start, end) => ` ${'.'.repeat(Math.max(3, 58 - start.length - end.length))} `,
};

/**
 * The lines of a document without a page: { text, pieces }, each piece { from, to, start }: the characters
 * `from` to `to` of the line are the text of `flow` from `start` on. A blank line is null.
 */
export function linesOf(data, look) {
  const lines = [];
  let start = 0;
  eachLine(
    data.content,
    (parts) => {
      if (parts === null) {
        if (lines.at(-1)) lines.push(null);
        return;
      }
      let text = '';
      const pieces = [];
      for (const part of parts) {
        if (typeof part === 'string') {
          pieces.push({ from: text.length, to: text.length + part.length, start });
          start += part.length + 1;
        }
        text += typeof part === 'string' ? part : part.is;
      }
      lines.push({ text, pieces });
    },
    look,
  );
  if (lines.at(-1) === null) lines.pop();
  return lines;
}

/**
 * The place of each value in the lines: its line, counted from 1 without the blank ones, and its
 * characters in it. A value over two lines has the place of its beginning, to the end of that line.
 */
export function linePlaces(data, look, before = 0) {
  const lines = linesOf(data, look).filter((line) => line !== null);
  const placeOf = ({ text, start }) => {
    for (const [i, { pieces }] of lines.entries()) {
      const piece = pieces.find((p) => p.start <= start && start < p.start + p.to - p.from);
      if (!piece) continue;
      const from = piece.from + start - piece.start;
      return { page: 1, line: before + i + 1, from, to: Math.min(from + text.length, piece.to) };
    }
    throw new Error(`${data.id}: "${text}" stands in no line`);
  };
  return data.marked.map(({ rows }) =>
    rows.map((row) => row.map((value) => (value === null ? null : placeOf(value)))),
  );
}
