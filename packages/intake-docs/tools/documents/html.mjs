// The HTML writer of the made-up documents: the committed `.html` files, and the page Chromium
// prints. The two differ in their fonts only: a printed page carries its fonts as data URLs, so
// that a print does not depend on the fonts of the machine.
import { readFileSync } from 'node:fs';
import { cellOf, columnsOf } from './data.mjs';

const FONTS = new URL('../../../ui/src/fonts/', import.meta.url);
const HANDWRITING = new URL(
  '../../documents/fonts/homemade-apple-latin-400-normal.woff2',
  import.meta.url,
);
const ARABIC = 'U+0600-06FF, U+0750-077F, U+08A0-08FF, U+200C-200F, U+FB50-FDFF, U+FE70-FEFF';

function fontFaces(hand) {
  const face = (family, file, weights, range = '') =>
    `@font-face { font-family: ${family}; font-weight: ${weights}; ${range}src: url("data:font/woff2;base64,${readFileSync(new URL(file, FONTS)).toString('base64')}") format("woff2"); }`;
  return [
    face('Manrope', 'manrope-wght.woff2', '400 800'),
    face('Alexandria', 'alexandria-arabic-wght.woff2', '400 700', `unicode-range: ${ARABIC}; `),
    ...(hand ? [face('Handwriting', HANDWRITING, '400')] : []),
  ].join('\n');
}

export const escapeHtml = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** A CSS string: only quotes and backslashes need care, the data holds no line ends. */
const cssText = (text) => `"${text.replace(/["\\]/g, '\\$&')}"`;

/** `Page {n} of {m}` as the content of a margin box. */
const cssPageNumbers = (text) =>
  text
    .split(/(\{n\}|\{m\})/)
    .filter((part) => part !== '')
    .map((p) => (p === '{n}' ? 'counter(page)' : p === '{m}' ? 'counter(pages)' : cssText(p)))
    .join(' ');

/** How the tables look. `plain` has no line at all: only the distances make it a table. */
const LOOKS = {
  ruled:
    'thead td, thead th { border-block-end: 1.5px solid; } tbody td { border-block-end: 0.5px solid #999; }',
  striped:
    'thead td, thead th { background: #dde3ea; } tbody tr:nth-child(even) td { background: #f3f5f7; }',
  grid: 'td, th { border: 0.75px solid #666; } thead td, thead th { background: #eee; }',
  plain: '',
  ledger:
    'td, th { border-block-end: 0.75px solid #8aa9c6; border-inline-end: 0.75px solid #d98a8a; } td:last-child, th:last-child { border-inline-end: 0; }',
};

/** What only the documents of running text use, so that the files of the others stay as they are. */
const RUNNING_TEXT = [
  '.small { font-size: 0.8em; } .two { columns: 2; column-gap: 11mm; } .two > :first-child { margin-block-start: 0; }',
  '.priced { display: flex; justify-content: space-between; gap: 1.5em; margin-block-start: 0.45em; break-inside: avoid; break-after: avoid; }',
  '.priced span:first-child { max-width: 72%; } .under { margin-block: 0; max-width: 72%; font-size: 0.88em; color: #444; }',
].join('\n');

/** The pages of the pictures only: business cards, and writing by hand. */
const CARDS = [
  '.card { width: 85mm; height: 55mm; box-sizing: border-box; padding: 6mm 7mm; overflow: hidden; break-after: page; }',
  '.card h1 { font-size: 1.55em; margin-block: 0 0.1em; } .card h2 { font-size: 1.15em; margin-block: 0 0.5em; } .card p { margin-block: 0 0.35em; } .card .small { font-size: 0.92em; }',
  '.card.band { border-inline-start: 5mm solid #1f5f7a; } .card.dark { background: #22303c; color: #f4efe4; } .card.warm { background: #f6ecd9; color: #4a2c1a; }',
  '.card.centred { text-align: center; border-block: 2.5mm solid #8c2f39; padding-block: 5mm; } .card.end { text-align: end; } .card.lined h1 { border-block-end: 1px solid #2d6a4f; padding-block-end: 0.3em; margin-block-end: 0.5em; }',
].join('\n');
const BY_HAND =
  'body { font-family: Handwriting; word-spacing: 0.18em; color: #1c2a5a; line-height: 1.7; } h1 { font-size: 1.35em; font-weight: 400; } th { font-weight: 400; } td, th { padding-block: 0.15em; white-space: nowrap; } .printed thead { font-family: Manrope; font-size: 0.72em; word-spacing: 0; color: #333; }';

function css(data, print) {
  const { look, size, landscape, pageHead, pageNumbers, hand } = data.style;
  const { paper = `A4${landscape ? ' landscape' : ''}`, margin = '18mm 16mm' } = data.style;
  const family = print ? 'Manrope, Alexandria' : 'Verdana, Arial, sans-serif';
  const box = (name, content) =>
    `@${name} { content: ${content}; font: 8pt ${family}; color: #444; }`;
  const page = [
    `size: ${paper}; margin: ${margin};`,
    pageHead ? box('top-center', cssText(pageHead)) : '',
    pageNumbers ? box('bottom-center', cssPageNumbers(pageNumbers)) : '',
  ].join(' ');
  return [
    print ? `${fontFaces(hand)}\n@page { ${page} }` : '',
    `body { font: ${size}/1.35 ${family}; margin: ${print ? '0' : '2em'}; }`,
    // Chromium writes these fonts as Type 3 and gives a drawn-together "tt" no text at all, so no
    // reader of the file could know it; the joins Arabic needs (lam and alef) stay.
    print ? 'body { font-variant-ligatures: none; }' : '',
    'h1 { font-size: 1.7em; margin-block: 0 0.5em; } h2 { font-size: 1.25em; margin-block: 1.2em 0.4em; break-after: avoid; }',
    'table { border-collapse: collapse; width: 100%; margin-block: 1em; }',
    'td, th { padding: 0.35em 0.7em; text-align: start; vertical-align: top; } tr { break-inside: avoid; }',
    '.end { text-align: end; } .center { text-align: center; } .sheet { break-after: page; } .next { break-before: page; }',
    data.style.plainHeader ? 'thead td { font-weight: bold; }' : '',
    LOOKS[look],
    data.marked || data.group === 'text' ? RUNNING_TEXT : '',
    data.content.some((block) => block.card) ? CARDS : '',
    hand ? BY_HAND : '',
    data.style.centred ? 'h1, h2 { text-align: center; }' : '',
  ]
    .filter((line) => line !== '')
    .join('\n');
}

function tableHtml(table, style) {
  const columns = columnsOf(table);
  const head = style.plainHeader ? 'td' : 'th';
  const attributes = (column) => {
    const align = column.align ? ` class="${column.align}"` : '';
    return `${align}${column.ltr ? ' dir="ltr"' : ''}`;
  };
  const header = columns.map(
    (c) => `<${head}${c.align ? ` class="${c.align}"` : ''}>${escapeHtml(c.name)}</${head}>`,
  );
  const rows = table.rows.map((_, r) => {
    const cells = [];
    for (let c = 0; c < columns.length; c += 1) {
      const cell = cellOf(table, r, c);
      if (cell.covered) continue;
      const spans =
        (cell.rows > 1 ? ` rowspan="${cell.rows}"` : '') +
        (cell.cols > 1 ? ` colspan="${cell.cols}"` : '');
      // A value set from left to right in a table that runs from right to left still stands at the column's start.
      const text = escapeHtml(cell.text ?? '');
      cells.push(
        columns[c].ltr && cell.text !== null
          ? `<td${spans}><bdi dir="ltr">${text}</bdi></td>`
          : `<td${attributes(columns[c])}${spans}>${text}</td>`,
      );
    }
    return `<tr${table.breakAfterRow === r ? ' class="next"' : ''}>${cells.join('')}</tr>`;
  });
  const repeat = table.repeatHeader === false ? ' style="display: table-row-group"' : '';
  const widths = columns.map((c) => `<col style="width: ${c.width}">`).join('');
  return `<table>\n<colgroup>${widths}</colgroup>\n<thead${repeat}>\n<tr>${header.join('')}</tr>\n</thead>\n<tbody>\n${rows.join('\n')}\n</tbody>\n</table>`;
}

const linesHtml = (text) => [text].flat().map(escapeHtml).join('<br>\n');

/** A thing, its price at the end of the line, and what may stand below. */
const pricedHtml = ([thing, price, under]) =>
  `<div class="priced"><span>${escapeHtml(thing)}</span> <span>${escapeHtml(price)}</span></div>${under ? `\n<p class="under">${linesHtml(under.split('\n'))}</p>` : ''}`;

function bodyHtml(content, data) {
  const blocks = content.map((block) => {
    const kind = Object.keys(BLOCKS).find((name) => name in block);
    if (!kind) throw new Error(`${data.id}: the HTML writer has no block "${Object.keys(block)}"`);
    return BLOCKS[kind](block, data);
  });
  return blocks.join('\n');
}

/** The writer of each kind of block; a new kind of block gets a line here and in word.mjs. */
const BLOCKS = {
  title: (b) => `<h1>${escapeHtml(b.title)}</h1>`,
  heading: (b) => `<h2>${escapeHtml(b.heading)}</h2>`,
  space: (b) => `<div style="height: ${b.space}"></div>`,
  sheets: (b) =>
    Array.from(
      { length: b.sheets },
      (_, i) => `<p class="sheet">${escapeHtml(b.text.replace('{n}', String(i + 1)))}</p>`,
    ).join('\n'),
  table: (b, data) => tableHtml(b.table, data.style),
  columns: (b, data) => `<div class="two">\n${bodyHtml(b.columns, data)}\n</div>`,
  card: (b, data) => `<section class="card ${b.look}">\n${bodyHtml(b.card, data)}\n</section>`,
  items: (b) => `<ul>\n${b.items.map((item) => `<li>${linesHtml(item)}</li>`).join('\n')}\n</ul>`,
  priced: (b) => b.priced.map(pricedHtml).join('\n'),
  small: (b) => `<p class="small${b.align ? ` ${b.align}` : ''}">${linesHtml(b.small)}</p>`,
  text: (b, data) => {
    const text = linesHtml(b.text);
    // As text copied out of a word processor comes.
    if (data.style.pasted) return `<p class="MsoNormal"><span>${text}<o:p></o:p></span></p>`;
    if (b.ltr) return `<p><bdi dir="ltr">${text}</bdi></p>`;
    return `<p${b.align ? ` class="${b.align}"` : ''}>${text}</p>`;
  },
};

/** The whole document. `print`: for Chromium, with fonts and page boxes. */
export function toHtml(data, { print = false } = {}) {
  const title = data.content.find((block) => block.title)?.title ?? data.email?.subject ?? data.id;
  const dir = data.language === 'ar' ? ' dir="rtl"' : '';
  return `<!doctype html>\n<html lang="${data.language}"${dir}>\n<head>\n<meta charset="utf-8">\n<title>${escapeHtml(title)}</title>\n<style>\n${css(data, print)}\n</style>\n</head>\n<body${data.style.printedHeader ? ' class="printed"' : ''}>\n${bodyHtml(data.content, data)}\n</body>\n</html>\n`;
}
