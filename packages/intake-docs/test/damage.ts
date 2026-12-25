// Damaged documents for KIMP32 (design 10.1): 1,000 files in `PARTS`, each made from a
// small document by the numbers that a fixed seed gives. Nothing damaged stands in the repository.
import { readFileSync } from 'node:fs';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { createCanvas } from '@napi-rs/canvas';
import { strToU8, unzipSync, type Zippable, zipSync } from 'fflate';
import type { DocFormat } from '../src/types.ts';
import { png } from './attacks.ts';
import { PdfWriter, write } from './pdf-write.ts';

export const SEED = 20_261_223;
/** Files of each format, 1,000 in all, and how many of them are a part: one process reads those. The
 * start of a process costs as much as many small files, but not as many PDFs. */
const SHARES: { format: DocFormat; files: number; each: number }[] = [
  { format: 'pdf', files: 375, each: 25 },
  { format: 'docx', files: 125, each: 125 },
  { format: 'eml', files: 125, each: 125 },
  { format: 'html', files: 125, each: 125 },
  { format: 'text', files: 125, each: 125 },
  { format: 'image', files: 125, each: 125 },
];
export const PARTS = SHARES.flatMap(({ format, files, each }) =>
  Array.from({ length: files / each }, (_, i) => ({
    name: `${format} part ${String(i + 1).padStart(2, '0')}`,
    format,
    from: i * each,
    files: each,
  })),
);
const MAX_BYTES = 200_000;

export type Damage = 'changed' | 'cut' | 'repeated' | 'swapped' | 'numbers' | 'inside';

export interface Damaged {
  /** From 0 through all parts. */
  number: number;
  /** The document it was, and what was done to it. */
  name: string;
  format: DocFormat;
  damage: Damage;
  hint?: 'text' | 'html' | 'eml';
  bytes: Uint8Array;
}

// ---------- chance ----------

/** mulberry32, as in packages/tax/test/calc-generate.ts: numbers from 0 to under 1. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

class Chance {
  readonly #next: () => number;
  constructor(seed: number) {
    this.#next = mulberry32(seed);
  }
  below(count: number): number {
    return Math.floor(this.#next() * count);
  }
  pick<T>(list: readonly T[]): T {
    return list[this.below(list.length)] as T;
  }
}

// ---------- damage to bytes ----------

const latin1 = (text: string) => Buffer.from(text, 'latin1');

/** `count` places, the smallest first: half of the time any, else where a line, a tag, a name or a
 * text begins. */
function placesIn(bytes: Buffer, count: number, chance: Chance): number[] {
  const marks: number[] = [];
  if (chance.below(2) === 0) {
    for (const [i, byte] of bytes.entries()) {
      if (byte === 0x3c || byte === 0x2f || byte === 0x28) marks.push(i);
      else if (byte === 0x0a) marks.push(i + 1);
    }
  }
  const place = () => (marks.length > 0 ? chance.pick(marks) : chance.below(bytes.length + 1));
  return Array.from({ length: count }, place).sort((a, b) => a - b);
}

function changed(bytes: Buffer, chance: Chance): Buffer {
  const out = Buffer.from(bytes);
  for (let i = chance.pick([1, 2, 4, 8, 16, 32]); i > 0; i--) {
    const at = chance.below(out.length);
    // One bit, or any other byte.
    out[at] = chance.below(2) ? (out[at] as number) ^ (1 << chance.below(8)) : chance.below(256);
  }
  return out;
}

const cut = (bytes: Buffer, chance: Chance): Buffer =>
  bytes.subarray(0, chance.below(bytes.length));

function repeated(bytes: Buffer, chance: Chance): Buffer {
  const [from, to] = placesIn(bytes, 2, chance) as [number, number];
  const [into] = placesIn(bytes, 1, chance) as [number];
  const part = bytes.subarray(from, to);
  const room = Math.floor((MAX_BYTES - bytes.length) / Math.max(1, part.length));
  const times = Math.min(chance.pick([1, 2, 10, 100, 1_000]), room);
  const parts = Array<Buffer>(Math.max(0, times)).fill(part);
  return Buffer.concat([bytes.subarray(0, into), ...parts, bytes.subarray(into)]);
}

function swapped(bytes: Buffer, chance: Chance): Buffer {
  const [a, b, c, d] = placesIn(bytes, 4, chance) as [number, number, number, number];
  const part = (from: number, to?: number) => bytes.subarray(from, to);
  return Buffer.concat([part(0, a), part(c, d), part(b, c), part(a, b), part(d)]);
}

/** A number in place of `value`: a little off, or at one of the ends of what is counted. */
const another = (value: number, chance: Chance): number =>
  chance.pick([
    0,
    1,
    value + 1,
    Math.max(0, value - 1),
    2 * value,
    chance.below(1_000),
    0xffff,
    0x7fff_ffff,
    0xffff_ffff,
  ]);

/** Numbers written in digits. In a PDF only those behind a name, and those that say where its
 * objects stand: the others are what is drawn. */
function digits(bytes: Buffer, format: DocFormat, chance: Chance): Buffer {
  const text = bytes.toString('latin1');
  const found = [
    ...text.matchAll(
      format === 'pdf'
        ? /(?<=\/[A-Z]\w*[ [])\d+|(?<=\n)\d{10}(?= \d{5} [nf])|(?<=startxref\n)\d+/g
        : /\d+/g,
    ),
  ];
  if (found.length === 0) return changed(bytes, chance);
  let out = text;
  for (let i = chance.pick([1, 1, 2, 5]); i > 0; i--) {
    const { index, 0: old } = chance.pick(found);
    // Those behind it have moved when it is longer: then some other place is hit.
    const value = chance.below(8) ? another(Number(old), chance) : `-${old}`;
    out = out.slice(0, index) + value + out.slice(index + old.length);
  }
  return latin1(out);
}

interface Field {
  at: number;
  size: 1 | 2 | 4;
  little?: true;
}

/** Lengths, counts and sizes in the headers of a zip or a picture. */
function fieldsOf(bytes: Buffer, format: DocFormat): Field[] {
  const fields: Field[] = [];
  if (format === 'docx') {
    const lists: [string, number[], number[]][] = [
      ['PK\x03\x04', [8, 26, 28], [14, 18, 22]],
      ['PK\x01\x02', [10, 28, 30, 32], [16, 20, 24, 42]],
      ['PK\x05\x06', [8, 10, 20], [12, 16]],
    ];
    for (const [mark, short, long] of lists) {
      for (let at = bytes.indexOf(mark, 0, 'latin1'); at >= 0; ) {
        for (const place of short) fields.push({ at: at + place, size: 2, little: true });
        for (const place of long) fields.push({ at: at + place, size: 4, little: true });
        at = bytes.indexOf(mark, at + 1, 'latin1');
      }
    }
  } else if (bytes[0] === 0x89) {
    // PNG: the size and the kind of its pixels, then the length of each block.
    for (const at of [16, 20]) fields.push({ at, size: 4 });
    for (const at of [24, 25, 26, 27, 28]) fields.push({ at, size: 1 });
    for (let at = 8; at + 12 <= bytes.length; at += 12 + bytes.readUInt32BE(at)) {
      fields.push({ at, size: 4 });
    }
  } else if (bytes[0] === 0xff) {
    // JPEG: the length of each block up to the pixels, and the height and width in one of them.
    for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff; ) {
      fields.push({ at: at + 2, size: 2 });
      const kind = bytes[at + 1] as number;
      if (kind === 0xc0 || kind === 0xc2) {
        fields.push({ at: at + 5, size: 2 }, { at: at + 7, size: 2 }, { at: at + 9, size: 1 });
      }
      if (kind === 0xda) break;
      at += 2 + bytes.readUInt16BE(at + 2);
    }
  } else if (bytes[0] === 0x47) {
    for (const at of [6, 8]) fields.push({ at, size: 2, little: true }); // GIF
    fields.push({ at: 10, size: 1 });
  } else {
    // WebP: the length of the file and of its first block, then the sizes in that.
    for (const at of [4, 16]) fields.push({ at, size: 4, little: true });
    for (const at of [24, 26, 28]) fields.push({ at, size: 2, little: true });
  }
  return fields.filter(({ at, size }) => at + size <= bytes.length);
}

/** Lengths and counts in the headers of a file. */
function numbers(bytes: Buffer, format: DocFormat, chance: Chance): Buffer {
  if (format !== 'docx' && format !== 'image') return digits(bytes, format, chance);
  const out = Buffer.from(bytes);
  const fields = fieldsOf(out, format);
  for (let i = chance.pick([1, 1, 2, 5]); i > 0; i--) {
    const { at, size, little } = chance.pick(fields);
    const old = little ? out.readUIntLE(at, size) : out.readUIntBE(at, size);
    const value = another(old, chance) % 2 ** (8 * size);
    if (little) out.writeUIntLE(value, at, size);
    else out.writeUIntBE(value, at, size);
  }
  // Else its check sum alone would tell of the change.
  if (out[0] === 0x89 && chance.below(4) > 0) out.writeUInt32BE(crc32(out.subarray(12, 29)), 29);
  return out;
}

const ANY: Exclude<Damage, 'inside'>[] = ['changed', 'cut', 'repeated', 'swapped', 'numbers'];

function damaged(
  bytes: Buffer,
  damage: Exclude<Damage, 'inside'>,
  format: DocFormat,
  chance: Chance,
): Buffer {
  if (damage === 'numbers') return numbers(bytes, format, chance);
  return { changed, cut, repeated, swapped }[damage](bytes, chance);
}

// ---------- damage inside of what is packed ----------

/** An element taken out, set somewhere else or repeated there: what is left is still whole XML. */
function moved(bytes: Buffer, chance: Chance): Buffer {
  const text = bytes.toString('latin1');
  const { index: from, 1: name } = chance.pick([...text.matchAll(/<(\w[\w:]*)/g)]);
  let to = from;
  let depth = 0;
  for (const tag of text
    .slice(from)
    .matchAll(new RegExp(`<(/?)${name}(?![\\w:])[^>]*?(/?)>`, 'g'))) {
    if (tag[1]) depth--;
    else if (!tag[2]) depth++;
    to = from + tag.index + tag[0].length;
    if (depth === 0) break;
  }
  const element = text.slice(from, to);
  const how = chance.pick(['out', 'moved', 'repeated'] as const);
  const rest = how === 'repeated' ? text : text.slice(0, from) + text.slice(to);
  const starts = [...rest.matchAll(/<\w/g)].map(({ index }) => index);
  if (how === 'out' || starts.length === 0) return latin1(rest);
  const room = Math.floor((MAX_BYTES - text.length) / element.length);
  const times = how === 'moved' ? 1 : Math.min(chance.pick([1, 2, 30, 1_000]), Math.max(0, room));
  const into = chance.pick(starts);
  return latin1(rest.slice(0, into) + element.repeat(times) + rest.slice(into));
}

/** A part of a Word file, mostly its text, damaged as a text or by whole elements, and zipped
 * again. */
function insideWord(bytes: Buffer, chance: Chance): Buffer {
  const parts: Zippable = unzipSync(bytes);
  const name = chance.below(3)
    ? 'word/document.xml'
    : chance.pick(Object.keys(parts).filter((one) => /\.(?:xml|rels)$/.test(one)));
  const part = Buffer.from(parts[name] as Uint8Array);
  parts[name] = chance.below(2)
    ? moved(part, chance)
    : damaged(part, chance.pick(ANY), 'html', chance);
  // The same bytes at any time.
  return Buffer.from(zipSync(parts, { mtime: '1980-01-01T00:00:00' }));
}

/** An object of a PDF, its stream unpacked, damaged as a text. The places of the objects behind it
 * are right again after that. */
function insidePdf(bytes: Buffer, chance: Chance): Buffer {
  const text = bytes.toString('latin1');
  const { index, 0: whole } = chance.pick([
    ...text.matchAll(/(?<=\n\d+ 0 obj\n)[\s\S]*?(?=\nendobj)/g),
  ]);
  const [dict = '', data] = whole.split(/\nstream\r?\n([\s\S]*)\n?endstream/);
  let object = '';
  if (data === undefined || chance.below(4) === 0) {
    object = damaged(latin1(dict), chance.pick(ANY), 'html', chance).toString('latin1');
    if (data !== undefined) object += `\nstream\n${data}\nendstream`;
  } else {
    const isPacked = /\/FlateDecode/.test(dict);
    const stream = isPacked ? inflateSync(latin1(data)) : latin1(data);
    const other = damaged(stream, chance.pick(ANY), 'html', chance);
    const packed = isPacked ? deflateSync(other) : other;
    const says = dict.replace(/\/Length \d+(?: 0 R)?/, `/Length ${packed.length}`);
    object = `${says}\nstream\n${packed.toString('latin1')}\nendstream`;
  }
  const longer = object.length - whole.length;
  const rest = text
    .slice(index + whole.length)
    .replace(/(?<=\n)\d{10}(?= \d{5} n)|(?<=startxref\n)\d+/g, (place) =>
      Number(place) > index ? String(Number(place) + longer).padStart(place.length, '0') : place,
    );
  return latin1(text.slice(0, index) + object + rest);
}

// ---------- the documents ----------

const read = (path: string) => readFileSync(new URL(path, import.meta.url));
const madeUp = (id: string) => read(`../documents/files/${id}`);

function table(): string {
  const rows = [
    ['Article', 'Size', 'Price'],
    ...Array.from({ length: 8 }, (_, i) => [`Lamp ${i + 1}`, `${i + 2} cm`, `${i + 3}.50`]),
  ];
  const cells = rows.flatMap((row, r) =>
    row.map((cell, c) => write(cell, 20 + 110 * c, 240 - 18 * r)),
  );
  return write('Price list', 20, 275, '', 18) + cells.join('');
}

/** Text of an own font, a turned page, a picture with a mask, text under it, a form, a shape. */
function drawing(): Uint8Array {
  const writer = new PdfWriter();
  const glyphs = writer.type3({ A: '600 0 d0 0 0 500 700 re f', B: '600 0 d0 0 0 m 9 9 l S' });
  const picture = writer.picture([200, 30, 30], { width: 8, height: 8, mask: writer.mask(128) });
  const form = writer.stream(
    '/Type /XObject /Subtype /Form /BBox [0 0 200 100] /Matrix [1 0 0 1 10 10]',
    '0.5 g 0 0 m 50 90 l 90 9 l f q 2 0 0 2 0 0 cm 1 0 0 RG 5 5 20 20 re S Q',
  );
  const letters = writer.font({ x: 'fi', y: 'å' }, 'Times-Roman');
  const content =
    `${write('See xy here', 20, 200)}BT /T 20 Tf 20 150 Td (AABA) Tj ET\n` +
    'q 80 0 0 80 200 100 cm /P Do Q /L Do 0 1 0 rg 300 20 50 40 re f\n' +
    `${write('seen', 210, 120, '1 0 0 rg')}q 0 0 90 90 re W n ${write('Part', 30, 30)}Q`;
  return writer
    .page(content, {
      rotate: 90,
      crop: [10, 10, 390, 290],
      fonts: { F: letters, T: glyphs },
      resources: `/XObject << /P ${picture} /L ${form} >>`,
    })
    .bytes();
}

/** A PDF whose objects are packed into one, with its table of objects packed too. */
function packed(): Uint8Array {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Contents 5 0 R /Resources << /Font << /F 4 0 R >> >> >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  const flate = '/Filter /FlateDecode';
  let [head, body] = ['', ''];
  objects.forEach((object, i) => {
    head += `${i + 1} ${body.length} `;
    body += `${object} `;
  });
  let out = '%PDF-1.7\n%\xe2\xe3\xcf\xd3\n';
  // Kind, place and place in it, of each object.
  const rows = [[0, 0, 0], ...objects.map((_, i) => [2, 6, i])];
  const add = (entries: string, data: Buffer) => {
    const stream = deflateSync(data);
    const number = rows.length;
    rows.push([1, out.length, 0]);
    out += `${number} 0 obj\n<< ${entries} ${flate} /Length ${stream.length} >>\nstream\n${stream.toString('latin1')}\nendstream\nendobj\n`;
  };
  add('', latin1(table()));
  add(`/Type /ObjStm /N 4 /First ${head.length}`, latin1(head + body));
  const start = out.length;
  const list = [...rows, [1, start, 0]];
  add(
    '/Type /XRef /Size 8 /W [1 2 1] /Root 1 0 R',
    Buffer.from(list.flatMap(([kind = 0, at = 0, i = 0]) => [kind, at >> 8, at & 255, i])),
  );
  return new Uint8Array(latin1(`${out}startxref\n${start}\n%%EOF\n`));
}

const NAMES =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const LEADS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** A Word file with what the made-up ones lack: headers, notes, comments, merged cells, a table in a
 * table, lists, hidden and deleted text. */
function word(): Uint8Array {
  const run = (text: string, how = '') => `<w:r><w:rPr>${how}</w:rPr><w:t>${text}</w:t></w:r>`;
  const para = (inner: string, how = '') => `<w:p><w:pPr>${how}</w:pPr>${inner}</w:p>`;
  const cell = (inner: string, how = '') => `<w:tc><w:tcPr>${how}</w:tcPr>${inner}</w:tc>`;
  const row = (...cells: string[]) => `<w:tr>${cells.join('')}</w:tr>`;
  const part = (name: string, inner: string) => strToU8(`<w:${name} ${NAMES}>${inner}</w:${name}>`);
  const leads = (list: [type: string, target: string][]) =>
    strToU8(
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list
        .map(([type, to]) => `<Relationship Id="${type}" Type="${LEADS}/${type}" Target="${to}"/>`)
        .join('')}</Relationships>`,
    );
  const texts = (list: string[]) => list.map((text) => cell(para(run(text))));
  const inner = `<w:tbl>${row(...texts(['a', 'b']))}${row(...texts(['c', 'd']))}</w:tbl>`;
  const grid =
    row(...texts(['Kind', 'Size', 'Price'])) +
    row(cell(para(run('Lamp')), '<w:vMerge w:val="restart"/>'), ...texts(['5', '10'])) +
    row(cell('<w:p/>', '<w:vMerge/>'), cell(para(run('by hand')), '<w:gridSpan w:val="2"/>')) +
    row(...texts(['Chair', '7', '12']));
  const body =
    para(run('Prices'), '<w:pStyle w:val="Heading1"/>') +
    para(run('first'), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>') +
    para(
      `${run('seen')}${run('SECRET', '<w:vanish/>')}<w:del><w:r><w:delText>gone</w:delText></w:r></w:del>`,
    ) +
    para(`${run('note')}<w:r><w:footnoteReference w:id="2"/></w:r><w:r><w:br/><w:tab/></w:r>`) +
    `<w:tbl>${grid}</w:tbl>${para('')}<w:tbl>${row(cell(inner + para('')), ...texts(['x']))}</w:tbl>` +
    '<w:sectPr><w:headerReference w:type="default" r:id="header"/></w:sectPr>';
  const style = (id: string, how: string) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${id}"/>${how}</w:style>`;
  const parts: Zippable = {
    '[Content_Types].xml': unzipSync(madeUp('clean-08.docx'))['[Content_Types].xml'] as Uint8Array,
    '_rels/.rels': leads([['officeDocument', 'word/document.xml']]),
    'word/document.xml': part('document', `<w:body>${body}</w:body>`),
    'word/_rels/document.xml.rels': leads([
      ['header', 'header1.xml'],
      ['footnotes', 'footnotes.xml'],
      ['comments', 'comments.xml'],
      ['styles', 'styles.xml'],
    ]),
    'word/header1.xml': part('hdr', para(run('Head'))),
    'word/footnotes.xml': part(
      'footnotes',
      `<w:footnote w:id="2">${para(run('Foot'))}</w:footnote>`,
    ),
    'word/comments.xml': part('comments', `<w:comment w:id="1">${para(run('SECRET'))}</w:comment>`),
    'word/styles.xml': part(
      'styles',
      style('Base', '<w:rPr><w:sz w:val="22"/></w:rPr>') +
        style('Heading1', '<w:basedOn w:val="Base"/><w:rPr><w:vanish w:val="0"/></w:rPr>'),
    ),
  };
  return zipSync(parts, { mtime: '1980-01-01T00:00:00' });
}

const PAGE = `<!doctype html><html><head><title>Prices</title><style>.no{display:none} td{color:#333;font-size:12px}</style></head><body>
<h1>Prices &amp; sizes</h1><p>Seen <b>bold<i>both</b>only</i> <span class="no">SECRET</span><p style="opacity:0;width:120px">SECRET
<ul><li>One<li>Two<ol start="3"><li>Three</ol></ul><!-- a remark --><script>let a = '<p>';</script>
<table border="1"><thead><tr><th rowspan="2">Kind<th colspan="2">Price<tr><th>new<th>old</thead>
<tr><td>Lamp<td>10.50<td>12<tr><td>Chair<td colspan="2">by hand<tr><td>Bed<td>7<td><table><tr><td>in<td>side</table></table>
<select><option>A<option selected>B</select><textarea>typed</textarea><svg width="10"><text>drawn</text></svg><pre>a
  b</pre></body></html>`;

/** An e-mail with parts in parts, a picture in its body, a file and another message in it. */
function mail(): Buffer {
  const base64 = (bytes: Uint8Array | string) => Buffer.from(bytes).toString('base64');
  const part = (boundary: string, parts: string[]) =>
    `boundary="${boundary}"\r\n\r\n${parts.map((one) => `--${boundary}\r\n${one}\r\n`).join('')}--${boundary}--`;
  const type = (value: string, more = '') => `Content-Type: ${value}\r\n${more}`;
  const packing = 'Content-Transfer-Encoding: base64\r\n';
  const texts = part('two', [
    `${type('text/plain; charset=iso-8859-1', 'Content-Transfer-Encoding: quoted-printable\r\n')}\r\nK=F6p nu: 3 =\r\nlampor`,
    `${type('text/html; charset=utf-8', packing)}\r\n${base64(PAGE)}`,
  ]);
  const file = 'Content-Disposition: attachment; filename="prices.csv"\r\n';
  const all = part('one', [
    `Content-Type: multipart/alternative; ${texts}`,
    `${type('image/png; name="a.png"', `Content-ID: <a>\r\n${packing}`)}\r\n${base64(png(2, 2, deflateSync(Buffer.alloc(14))))}`,
    `${type('text/csv', file + packing)}\r\n${base64('Kind;Price\nLamp;10\n')}`,
    `${type('message/rfc822')}\r\nFrom: b@example.com\r\nSubject: Inner\r\n\r\nSECRET`,
  ]);
  return Buffer.from(
    `From: Ann <ann@example.com>\r\nTo: b@example.com\r\nSubject: =?utf-8?Q?Pris=C3=A5?=\r\n =?utf-8?B?${base64('lista')}?=\r\n` +
      `Date: Mon, 16 Feb 2026 13:40:00 +0100\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; ${all}\r\n`,
  );
}

function pictures(): Record<string, Uint8Array> {
  const canvas = createCanvas(160, 120);
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, 160, 120);
  for (let i = 0; i < 12; i++) {
    context.fillStyle = `hsl(${30 * i} 80% 40%)`;
    context.fillRect(12 * i, 9 * i, 30, 20);
  }
  const jpeg = canvas.encodeSync('jpeg', 85);
  // The mark that it lies on its side.
  const exif = Buffer.from(
    'ffe100224578696600004d4d002a000000080001011200030000000100060000000000000000',
    'hex',
  );
  exif.writeUInt16BE(exif.length - 2, 2);
  const greys = Buffer.from(Array.from({ length: 41 * 40 }, (_, i) => (i % 41 ? i % 251 : 0)));
  const passes = deflateSync(Buffer.alloc(15 * 61, 1).fill(0, 0));
  return {
    'made.jpg': jpeg,
    'turned.jpg': Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]),
    'progressive.jpg': read('./fixtures/progressive.jpg'),
    'made.png': canvas.encodeSync('png'),
    'greys.png': png(40, 40, deflateSync(greys), { kind: 0 }),
    'passes.png': png(16, 16, passes, { inPasses: true }),
    'made.gif': canvas.encodeSync('gif'),
    'made.webp': canvas.encodeSync('webp', 85),
    'photo-02.webp': madeUp('photo-02.webp'),
  };
}

const TABS =
  'Kind\tSize\tPrice\nLamp\t5 cm\t10.50\nChair\t7 cm\t12\nBed\t2 m\t399\n\nCall 070-174 06 41\n';

/** By their names; the first ones come most often. */
const DOCUMENTS: Record<DocFormat, () => Record<string, Uint8Array>> = {
  pdf: () => ({
    'table.pdf': new PdfWriter().page(table()).bytes(),
    'drawing.pdf': drawing(),
    'packed.pdf': packed(),
    'locked.pdf': new PdfWriter().page(table()).bytes({ owner: 'own' }),
    'text-04.pdf': madeUp('text-04.pdf'),
    'picture-ccitt.pdf': read('./fixtures/picture-ccitt.pdf'),
    'text-07.pdf': madeUp('text-07.pdf'),
    'picture-jbig2.pdf': read('./fixtures/picture-jbig2.pdf'),
    'text-10.pdf': madeUp('text-10.pdf'),
    'picture-jpx.pdf': read('./fixtures/picture-jpx.pdf'),
  }),
  docx: () => ({
    'made.docx': word(),
    'clean-08.docx': madeUp('clean-08.docx'),
    'text-14.docx': madeUp('text-14.docx'),
    'by-libreoffice.docx': read('./fixtures/clean-07-saved-by-libreoffice.docx'),
  }),
  eml: () => ({
    'made.eml': mail(),
    'text-16.eml': madeUp('text-16.eml'),
    'text-17.eml': madeUp('text-17.eml'),
    'text-19.eml': madeUp('text-19.eml'),
  }),
  html: () => ({
    'made.html': Buffer.from(PAGE),
    'clean-10.html': madeUp('clean-10.html'),
    'text-24.html': madeUp('text-24.html'),
  }),
  text: () => ({
    'tabs.txt': Buffer.from(TABS),
    'text-21.txt': madeUp('text-21.txt'),
    'text-22.txt': madeUp('text-22.txt'),
    'utf-16.txt': Buffer.from(`\ufeff${TABS}`, 'utf16le'),
    'latin1.txt': latin1('Art;Pris\nLåda;10,50\nBänk;7\nSäng;399\nK\xf6p nu!\n'),
  }),
  image: pictures,
};

// ---------- the files ----------

const made = new Map<string, Damaged[]>();

/** The files of a part, by its place in `PARTS`. Those of its format are made together, because no
 * two of them may be equal. */
export function damagedFiles(part: number, seed = SEED): Damaged[] {
  const { format, from, files } = PARTS[part] as (typeof PARTS)[number];
  const key = `${format} ${seed}`;
  const all = made.get(key) ?? damagedOf(format, seed);
  made.set(key, all);
  return all.slice(from, from + files);
}

/** What is packed inside comes more often than the rest: other damage to a zip is found at once. */
const INSIDE = {
  pdf: { times: 2, damage: insidePdf },
  docx: { times: 3, damage: insideWord },
};

function damagedOf(format: DocFormat, seed: number): Damaged[] {
  const share = SHARES.findIndex((one) => one.format === format);
  const first = SHARES.slice(0, share).reduce((sum, { files }) => sum + files, 0);
  const documents = Object.entries(DOCUMENTS[format]()).map(
    ([name, bytes]) => [name, Buffer.from(bytes)] as const,
  );
  const inside = format === 'pdf' || format === 'docx' ? INSIDE[format] : null;
  const kinds: Damage[] = [...ANY, ...Array<Damage>(inside?.times ?? 0).fill('inside')];
  const known = new Set(documents.map(([, bytes]) => bytes.toString('latin1')));
  return Array.from({ length: SHARES[share]?.files ?? 0 }, (_, i) => {
    const number = first + i;
    const chance = new Chance(seed + number);
    const damage = kinds[i % kinds.length] as Damage;
    // The first ones more often.
    const most = Math.min(chance.below(documents.length), chance.below(2 * documents.length));
    const [name, whole] = documents[most] as (typeof documents)[number];
    let bytes: Buffer = Buffer.alloc(0);
    let text = '';
    do {
      bytes =
        damage === 'inside'
          ? (inside as typeof INSIDE.pdf).damage(whole, chance)
          : damaged(whole, damage, format, chance);
      text = bytes.toString('latin1');
    } while (known.has(text) || bytes.length === 0 || bytes.length > MAX_BYTES);
    known.add(text);
    const isText = format === 'text' || format === 'html' || format === 'eml';
    return {
      number,
      name: `${number} (${name}, ${damage})`,
      format,
      damage,
      // Half of them by their bytes alone, which can make another format of them.
      ...(isText && chance.below(2) === 0 && { hint: format }),
      bytes: new Uint8Array(bytes),
    };
  });
}
