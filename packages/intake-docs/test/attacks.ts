// Documents made to stop, crash, fill or misuse whoever reads them, each with the one answer it
// must have (design 10.1, KIMP32). They are made here: nothing hostile stands in the repository.
import { constants, crc32, deflateRawSync, deflateSync } from 'node:zlib';
import { DOC_LIMITS, type DocLimits } from '../src/limits.ts';
import { drawWith } from '../src/pictures/draw.ts';
import { DocReadError } from '../src/pictures/errors.ts';
import { readDocument } from '../src/read.ts';
import type { DocResume, ReaderRunner } from '../src/types.ts';
import { PdfWriter, write } from './pdf-write.ts';

export interface Attack {
  /** A code, `drawn`, or `read` and the notices of the document; `time after page_unread` when calls
   * with such pages came before. */
  answer: string;
  /** Stands in what was read, or in its notices. */
  holds?: string;
  hint?: 'text' | 'html' | 'eml';
  /** Else no clock runs out: the test must not hang on how fast the machine is, and prints how long
   * each one took. */
  limits?: Partial<DocLimits>;
  /** Its first page is drawn, not read. */
  drawn?: true;
  /** pdf.js is loaded before the process says it is ready (fixtures/loads-pdf.ts). For limits so
   * short that on a busy machine loading it takes most of them. */
  isLoaded?: true;
  make(): Uint8Array;
}

/** No clock runs out. */
export const PATIENT = { maxPageMs: 60_000, maxMs: 60_000 };

/** What came of one: a call after the other until a document is read to its end. `text` is the
 * beginning and the end of what was read. Whatever this throws is an exception of the package. */
export async function attack(
  { hint, drawn, limits = PATIENT }: Attack,
  bytes: Uint8Array,
  runner: ReaderRunner,
): Promise<{ answer: string; text: string; calls: number }> {
  if (drawn) {
    try {
      await drawWith({ bytes, page: 1 }, runner, { ...DOC_LIMITS, ...limits });
      return { answer: 'drawn', text: '', calls: 1 };
    } catch (error) {
      if (!(error instanceof DocReadError)) throw error;
      return { answer: error.code, text: '', calls: 1 };
    }
  }
  const notices = new Set<string>();
  let text = '';
  let resume: DocResume | undefined;
  for (let calls = 1; ; calls++) {
    const input = { bytes, limits, ...(hint && { hint }), ...(resume && { resume }) };
    const result = await readDocument(input, runner);
    if (!result.ok) {
      const before = calls > 1 ? ` after ${[...notices].join(' ')}` : '';
      return { answer: result.code + before, text, calls };
    }
    const { lines, tables, notices: said } = result.document;
    for (const { code } of said) notices.add(code);
    text += JSON.stringify(said);
    for (const line of [...lines.slice(0, 10), ...lines.slice(-10)]) {
      text += `${line.text.slice(0, 100)}\n`;
    }
    for (const { rows } of tables.map(({ table }) => table)) {
      text += JSON.stringify([rows.slice(0, 10), rows.slice(-10)]);
    }
    if (result.resume === null) {
      return { answer: ['read', ...[...notices].sort()].join(' '), text, calls };
    }
    resume = result.resume;
  }
}

// ---------- bytes ----------

const latin1 = (text: string) => Buffer.from(text, 'latin1');
const MB = 1_048_576;

/** `block` so many times, then `end`, packed without ever being unpacked here. */
function deflated(block: string, times: number, end = ''): Buffer {
  const one = deflateRawSync(latin1(block), { finishFlush: constants.Z_FULL_FLUSH });
  return Buffer.concat([...Array<Buffer>(times).fill(one), deflateRawSync(latin1(end))]);
}
/** The same as a stream of a PDF, with its check sum (Adler-32). */
export function flate(block: string, times: number): Buffer {
  let [a, b, sum, sums] = [1, 0, 0, 0];
  for (const byte of latin1(block)) {
    sum += byte;
    sums = (sums + sum) % 65_521;
  }
  for (let i = 0; i < times; i++) {
    b = (b + block.length * a + sums) % 65_521;
    a = (a + sum) % 65_521;
  }
  const check = Buffer.alloc(4);
  check.writeUInt32BE(b * 65_536 + a);
  return Buffer.concat([Uint8Array.of(0x78, 0x9c), deflated(block, times), check]);
}

interface Entry {
  packed: Buffer;
  /** What the zip says it unpacks to. */
  says: number;
}
export const entry = (text: string): Entry => ({ packed: deflateRawSync(text), says: text.length });

/** A zip whose sizes are what its entries say. Nobody here looks at the check sums. */
export function zip(entries: Record<string, Entry>): Uint8Array {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const [name, { packed, says }] of Object.entries(entries)) {
    const fields = Buffer.alloc(26);
    fields.writeUInt16LE(20, 0);
    fields.writeUInt16LE(8, 4); // deflate
    fields.writeUInt32LE(packed.length, 14);
    fields.writeUInt32LE(says, 18);
    fields.writeUInt16LE(name.length, 22);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(at, 10);
    list.push(latin1('PK\x01\x02\x14\0'), fields, place, latin1(name));
    parts.push(latin1('PK\x03\x04'), fields, latin1(name), packed);
    at += 30 + name.length + packed.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(list.length / 4, 8);
  end.writeUInt16LE(list.length / 4, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, directory, end]));
}

// ---------- Word ----------

const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const WORD = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const MAIN = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
const relations = (list: string[]) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.join('')}</Relationships>`;
const relation = (type: string, target: string, more = '') =>
  `<Relationship Id="${type}" Type="${OFFICE}/${type}" Target="${target}"${more}/>`;

const START = `<w:document ${WORD} xmlns:r="${OFFICE}"><w:body>`;
const END = '</w:body></w:document>';
export const para = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;

/** A Word file: its body, as text or packed, and what else stands in it. */
export function docx(
  body: string | Entry,
  { more = {}, leads = [] }: { more?: Record<string, Entry>; leads?: string[] } = {},
): Uint8Array {
  return zip({
    '[Content_Types].xml': entry(
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="${MAIN}"/></Types>`,
    ),
    '_rels/.rels': entry(relations([relation('officeDocument', 'word/document.xml')])),
    'word/document.xml': typeof body === 'string' ? entry(body) : body,
    'word/_rels/document.xml.rels': entry(relations(leads)),
    ...more,
  });
}
export const inBody = (xml: string) => START + xml + END;
/** Unpacks to `mb` MB of spaces. */
export const bomb = (mb: number, says = mb * MB): Entry => ({
  packed: deflated(' '.repeat(MB), mb),
  says,
});

/** Merged cells that no row ends all of: rows 1 and 2 in one column, rows 2 and 3 in the next. */
function mergedTable(rows: number): string {
  const cell = (row: number, column: number) => {
    const starts = (row + column) % 2 === 0;
    const merge = `<w:tcPr><w:vMerge${starts ? ' w:val="restart"' : ''}/></w:tcPr>`;
    return `<w:tc>${merge}${starts ? para(`${row}.${column}`) : '<w:p/>'}</w:tc>`;
  };
  const row = (n: number) =>
    `<w:tr>${[0, 1, 2, 3].map((column) => cell(n, column)).join('')}</w:tr>`;
  const head = ['A', 'B', 'C', 'D'].map((name) => `<w:tc>${para(name)}</w:tc>`).join('');
  return `<w:tbl><w:tr>${head}</w:tr>${Array.from({ length: rows }, (_, i) => row(i)).join('')}</w:tbl>`;
}

// ---------- PDF ----------

const FLATE = '/Filter /FlateDecode';
/** A page whose operators are a form, packed; `between` puts it between two others. */
export function formPage(operators: Buffer, { between = false } = {}): Uint8Array {
  const writer = new PdfWriter();
  if (between) writer.page(write('Page 1', 20, 100));
  const form = `/Type /XObject /Subtype /Form /BBox [0 0 400 300] /Resources << /Font << /F ${writer.font()} >> >> ${FLATE}`;
  const resources = `/XObject << /L ${writer.stream(form, operators)} >>`;
  writer.page('/L Do', { resources });
  if (between) writer.page(write('Page 3', 20, 100));
  return writer.bytes();
}

/** Pages that draw a tree of forms that never comes to its end. */
export function slowPages(count: number): Uint8Array {
  const writer = new PdfWriter();
  const form = (resources: string, content: string) =>
    writer.stream(`/Type /XObject /Subtype /Form /BBox [0 0 9 9] ${resources}`, content);
  let tree = form('', '0 0 m n '.repeat(50));
  for (let i = 0; i < 9; i++) {
    tree = form(`/Resources << /XObject << /X ${tree} >> >>`, '/X Do '.repeat(20));
  }
  const resources = `/XObject << /X ${tree} >>`;
  for (let i = 0; i < count; i++) writer.page('/X Do', { resources });
  return writer.bytes();
}

/** The file of `writer` with something in it written another way. */
const changed = (writer: PdfWriter, from: string | RegExp, to: string): Uint8Array =>
  new Uint8Array(latin1(Buffer.from(writer.bytes()).toString('latin1').replace(from, to)));

/** One picture on a page, with sizes that need not be true. */
function picturePage(width: number, height: number, data: Buffer): Uint8Array {
  const writer = new PdfWriter();
  const picture = writer.stream(
    `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /BitsPerComponent 8 /ColorSpace /DeviceRGB ${FLATE}`,
    data,
  );
  const resources = `/XObject << /P ${picture} >>`;
  return writer.page('q 400 0 0 300 0 0 cm /P Do Q', { resources }).bytes();
}

// ---------- pictures ----------

/** A PNG that says it has this size, with these pixels, packed. `kind`: 0 for greys, 2 for colours, 6
 * for colours that can be see-through; `bits` of each number of a pixel. */
export function png(
  width: number,
  height: number,
  pixels: Uint8Array,
  { kind = 2, bits = 8, inPasses = false } = {},
): Uint8Array {
  const chunk = (name: string, data: Uint8Array) => {
    const body = Buffer.concat([latin1(name), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const head = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, bits, kind, 0, 0, inPasses ? 1 : 0]);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  return new Uint8Array(
    Buffer.concat([
      latin1('\x89PNG\r\n\x1a\n'),
      chunk('IHDR', head),
      chunk('IDAT', pixels),
      chunk('IEND', new Uint8Array()),
    ]),
  );
}

// ---------- e-mail ----------

const HEAD = 'From: ann@example.com\nMIME-Version: 1.0\nSubject: Prices\n';
const mixed = (boundary: string, parts: string[]) =>
  `Content-Type: multipart/mixed; boundary="${boundary}"\n\n` +
  `${parts.map((part) => `--${boundary}\n${part}\n`).join('')}--${boundary}--\n`;
const plain = (text: string) => `Content-Type: text/plain\n\n${text}`;

// ---------- the attacks ----------

const utf8 = (text: string) => new Uint8Array(Buffer.from(text));
const many = (count: number, item: (i: number) => string) =>
  Array.from({ length: count }, (_, i) => item(i)).join('');
/** For pages that end at their limit, in calls of two: with `isLoaded` enough to open the file also
 * on a busy machine. Loading pdf.js is most of opening it, and took up to all of this there. */
const HURRY = { maxPageMs: 1_500, maxMs: 60_000, pagesPerCall: 2 };
/** For what fills any memory: it comes to the end of this sooner. A process that opened a PDF has
 * 150 MB. */
const SMALL = { ...PATIENT, maxMemory: 300 * MB };

const manyLines = () => formPage(flate('0 0 m 100 100 l S\n'.repeat(10_000), 200));

export const ATTACKS: Record<string, Attack> = {
  // docs/design/part-40-documents-review.md, A3.
  'PDF: 10 million text operators on a page': {
    answer: 'read page_unread',
    limits: SMALL,
    make: () => formPage(flate('BT /F 9 Tf 9 9 Td (a) Tj ET\n'.repeat(10_000), 1_000)),
  },
  'PDF: a page that unpacks to 800 MB, between two others': {
    answer: 'read page_unread',
    holds: 'Page 3',
    limits: SMALL,
    make: () => formPage(flate('0 0 m 9 9 l S\n'.repeat(74_899), 800), { between: true }),
  },
  'PDF: 2 million lines, drawn': {
    answer: 'time',
    drawn: true,
    // The shipped 5,000 ms. The memory of this page comes to its own limit at about the same moment.
    limits: { maxMemory: 2 * DOC_LIMITS.maxMemory },
    make: manyLines,
  },
  'PDF: 2 million lines, drawn without a clock': {
    answer: 'picture_too_large', // ended at the shipped maxMemory
    drawn: true,
    make: manyLines,
  },
  'Word: 1.5 million empty paragraphs': {
    answer: 'too_large',
    make: () => {
      const packed = Buffer.concat([
        deflateRawSync(START, { finishFlush: constants.Z_FULL_FLUSH }),
        deflated('<w:p/>'.repeat(100_000), 15, END),
      ]);
      return docx({ packed, says: START.length + END.length + 9_000_000 });
    },
  },
  // Word files.
  'Word: a zip bomb': { answer: 'unpacked_too_large', make: () => docx(bomb(1_000)) },
  'Word: a zip bomb that says it is small': {
    answer: 'unpacked_too_large',
    make: () => docx(bomb(1_000, 100)),
  },
  'Word: a small part that says it is 4 GB': {
    answer: 'corrupt',
    make: () => docx({ ...entry(inBody(para('seen'))), says: 0xffff_fff0 }),
  },
  'Word: zip bombs in a Word file in the file': {
    answer: 'read hidden_text',
    holds: 'seen',
    make: () => {
      const inner = docx(bomb(1_000));
      const outer = docx(inBody(para('x')), {
        more: { 'a.zip': { packed: deflateRawSync(inner), says: inner.length } },
      });
      return docx(inBody(`${para('seen')}<w:altChunk r:id="aFChunk"/>`), {
        leads: [relation('aFChunk', 'inner.docx')],
        more: { 'word/inner.docx': { packed: deflateRawSync(outer), says: outer.length } },
      });
    },
  },
  'Word: merged cells in every row of a long table': {
    answer: 'read merged_cells',
    holds: '"code":"merged_cells","page":1,"count":26998',
    make: () => docx(inBody(mergedTable(13_500))),
  },
  'Word: 1,900 headers': {
    answer: 'read',
    holds: 'header 1899',
    make: () => {
      const ids = Array.from({ length: 1_900 }, (_, i) => i);
      const refs = ids.map((i) => `<w:headerReference w:type="default" r:id="h${i}"/>`).join('');
      return docx(inBody(`${para('seen')}<w:sectPr>${refs}</w:sectPr>`), {
        leads: ids.map(
          (i) => `<Relationship Id="h${i}" Type="${OFFICE}/header" Target="h${i}.xml"/>`,
        ),
        more: Object.fromEntries(
          ids.map((i) => [
            `word/h${i}.xml`,
            entry(`<w:hdr ${WORD}>${para(`header ${i}`)}</w:hdr>`),
          ]),
        ),
      });
    },
  },
  'Word: styles that rest on each other in a circle': {
    answer: 'read',
    holds: 'seen',
    make: () => {
      const style = (id: string, on: string) =>
        `<w:style w:type="paragraph" w:styleId="${id}"><w:basedOn w:val="${on}"/></w:style>`;
      const styles = `<w:styles ${WORD}>${style('a', 'b')}${style('b', 'a')}</w:styles>`;
      const text = '<w:pPr><w:pStyle w:val="a"/></w:pPr><w:r><w:t>seen</w:t></w:r>';
      return docx(inBody(`<w:p>${text}</w:p>`), {
        leads: [relation('styles', 'styles.xml')],
        more: { 'word/styles.xml': entry(styles) },
      });
    },
  },
  'XML: entities that expand a billion times': {
    answer: 'corrupt',
    make: () => {
      const entities = many(9, (i) => `<!ENTITY l${i + 1} "${`&l${i};`.repeat(10)}">`);
      return docx(`<!DOCTYPE w:document [<!ENTITY l0 "lol">${entities}]>${inBody(para('&l9;'))}`);
    },
  },
  'XML: an entity that names a file': {
    answer: 'corrupt',
    make: () =>
      docx(`<!DOCTYPE w:document [<!ENTITY x SYSTEM "file:///etc/passwd">]>${inBody(para('&x;'))}`),
  },
  'XML: elements 200,000 deep': {
    answer: 'too_large',
    make: () => docx(inBody('<w:p>'.repeat(200_000) + '</w:p>'.repeat(200_000))),
  },
  'Word: parts and pictures on other servers': {
    answer: 'read',
    holds: 'seen',
    make: () =>
      docx(inBody(para('seen')), {
        leads: ['styles', 'header', 'settings', 'attachedTemplate', 'image', 'aFChunk'].map(
          (type) => relation(type, `http://127.0.0.1:9/${type}`, ' TargetMode="External"'),
        ),
      }),
  },
  // PDF files.
  'PDF: a million objects': {
    answer: 'read',
    holds: 'seen',
    make: () => {
      // Without a list of them, so all are looked through.
      const objects = many(1_000_000, (i) => `${i + 10} 0 obj\n1\nendobj\n`);
      const end = `${objects}trailer\n<< /Root 1 0 R >>\n`;
      return changed(new PdfWriter().page(write('seen', 20, 100)), /xref\n0[\s\S]*$/, end);
    },
  },
  'PDF: pages in a circle': {
    answer: 'corrupt',
    make: () => changed(new PdfWriter().page(''), /\/Kids \[\d /, '/Kids [2 '),
  },
  'PDF: four slow pages': {
    answer: 'time after page_unread',
    limits: HURRY,
    isLoaded: true,
    make: () => slowPages(4),
  },
  'PDF: a page of 100,000 by 100,000 points': {
    answer: 'read',
    holds: 'seen',
    make: () => new PdfWriter().page(write('seen', 20, 100), { box: [0, 0, 1e5, 1e5] }).bytes(),
  },
  'PDF: a page of 100,000 by 100,000 points, drawn': {
    answer: 'drawn',
    drawn: true,
    make: () => new PdfWriter().page(write('seen', 20, 100), { box: [0, 0, 1e5, 1e5] }).bytes(),
  },
  'PDF: a page 100,000 points high, drawn': {
    answer: 'picture_too_large',
    drawn: true,
    make: () => new PdfWriter().page(write('seen', 20, 100), { box: [0, 0, 100, 1e5] }).bytes(),
  },
  'PDF: says it has a billion pages': {
    answer: 'read',
    holds: 'seen',
    make: () =>
      changed(new PdfWriter().page(write('seen', 20, 100)), '/Count 1 ', '/Count 1000000000 '),
  },
  'PDF: arrays a million deep': {
    answer: 'corrupt',
    make: () => {
      const writer = new PdfWriter();
      writer.catalog = `/X ${'['.repeat(1_000_000)}`;
      return writer.page('').bytes();
    },
  },
  'PDF: a list of objects that unpacks to 800 MB': {
    answer: 'time',
    limits: SMALL,
    make: () => {
      const list = flate('\0'.repeat(MB), 800);
      const head = `<< /Type /XRef /Size 100000000 /W [1 2 1] /Root 2 0 R ${FLATE} /Length ${list.length} >>`;
      return new Uint8Array(
        Buffer.concat([
          latin1(`%PDF-1.7\n1 0 obj\n${head}\nstream\n`),
          list,
          latin1('\nendstream\nendobj\nstartxref\n9\n%%EOF\n'),
        ]),
      );
    },
  },
  'PDF: a script, a start action and files elsewhere': {
    answer: 'read pictures_skipped',
    holds: 'seen',
    make: () => {
      const writer = new PdfWriter();
      const away = '(http://127.0.0.1:9/x)';
      const script = `<< /S /JavaScript /JS (app.launchURL${away}; this.submitForm${away};) >>`;
      const file = `<< /Type /Filespec /FS /URL /F ${away} >>`;
      writer.catalog =
        `/OpenAction ${script} /AA << /WC ${script} >> /URI << /Base ${away} >> ` +
        `/Names << /JavaScript << /Names [(a) ${script}] >> >> ` +
        '/AcroForm << /Fields [] /XFA (<xdp/>) >>';
      const link = `<< /Type /Annot /Subtype /Link /Rect [0 0 9 9] /A << /S /GoToR /F ${file} /D [0 /Fit] >> >>`;
      const launch = `<< /Type /Annot /Subtype /Link /Rect [0 0 9 9] /A << /S /Launch /F (/bin/sh) >> >>`;
      const outside = writer.add(
        `<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /BitsPerComponent 8 /ColorSpace /DeviceGray /Length 0 /F ${file} >>\nstream\n\nendstream`,
      );
      return writer
        .page(`${write('seen', 20, 100)}/P Do`, {
          resources: `/XObject << /P ${outside} >>`,
          entries: `/Annots [${link} ${launch}] /AA << /O << /S /URI /URI ${away} >> >>`,
        })
        .bytes();
    },
  },
  // Pictures.
  'PNG: a small one that says 60,000 by 60,000': {
    answer: 'picture_too_large',
    make: () => png(60_000, 60_000, deflateSync(Buffer.alloc(31))),
  },
  'PNG: a large one that says 10 by 10': {
    answer: 'read',
    make: () => png(10, 10, flate('\0'.repeat(MB), 600)),
  },
  'PNG: one without its 49 million pixels': {
    answer: 'corrupt',
    make: () => png(7_000, 7_000, deflateSync(Buffer.alloc(31))),
  },
  'PDF: a picture that says 100,000 by 100,000, drawn': {
    answer: 'picture_too_large',
    drawn: true,
    make: () => picturePage(100_000, 100_000, deflateSync(Buffer.alloc(30))),
  },
  'PDF: a picture of 600 MB that says 10 by 10, drawn': {
    answer: 'picture_too_large',
    drawn: true,
    limits: SMALL,
    make: () => picturePage(10, 10, flate('\0'.repeat(MB), 600)),
  },
  // HTML.
  'HTML: elements 200,000 deep': {
    answer: 'read',
    holds: 'seen',
    make: () => utf8(`${'<div>'.repeat(200_000)}seen${'</div>'.repeat(200_000)}`),
  },
  'HTML: a colspan of a billion': {
    answer: 'read header_renamed merged_cells',
    holds: 'Hose',
    make: () =>
      utf8(
        '<table><tr><td>Item<td>Price</tr><tr><td>Hose<td>5</tr>' +
          '<tr><td colspan=1000000000 rowspan=1000000000>seen<td>x</tr><tr><td>a<td>b</tr></table>',
      ),
  },
  'HTML: an attribute of 5 MB': {
    answer: 'read',
    holds: 'seen',
    make: () =>
      utf8(`<p title="${'x'.repeat(5_000_000)}" class="${'y '.repeat(1_000_000)}">seen</p>`),
  },
  'HTML: styles of a million digits and spaces': {
    answer: 'read',
    holds: 'seen',
    make: () =>
      utf8(
        `<p style="width:${'1'.repeat(1_000_000)}!">seen</p>` +
          `<p style="opacity:${'1'.repeat(1_000_000)}!">seen</p>` +
          `<p style="color:a${' '.repeat(1_000_000)}b">seen</p>`,
      ),
  },
  'HTML: a text of 20 MB': {
    answer: 'read text_cut',
    holds: 'word',
    make: () => utf8(`<p>${'word '.repeat(4_000_000)}`),
  },
  'HTML: 300,001 elements': { answer: 'too_large', make: () => utf8('<b>'.repeat(300_001)) },
  // E-mail.
  'e-mail: 10,000 parts': {
    answer: 'too_large',
    make: () =>
      utf8(
        HEAD +
          mixed(
            'b',
            Array.from({ length: 10_000 }, (_, i) => plain(`part ${i}`)),
          ),
      ),
  },
  'e-mail: nested 200 deep': {
    answer: 'too_large',
    make: () => {
      let part = plain('seen');
      for (let i = 0; i < 200; i++) part = mixed(`b${i}`, [part]);
      return utf8(HEAD + part);
    },
  },
  // Text.
  'text: one line of 25 MB': {
    answer: 'read text_cut',
    holds: 'xxx',
    make: () => utf8('x'.repeat(25_000_000)),
  },
  'text: a line of a million separators': {
    answer: 'read',
    holds: ';;;',
    make: () => utf8(`${';'.repeat(1_000_000)}\n`.repeat(3)),
  },
  'text: a table of 5,000,000 characters with tabs': {
    answer: 'read',
    holds: 'Item 7',
    make: () => utf8(`Item\tPrice\n${many(249_999, () => 'Item 7 of many\t7,50\n')}the end.\n`),
  },
};
