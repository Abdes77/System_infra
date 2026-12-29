// Writes the bytes of small PDFs for tests: pages with the operators a test gives, fonts, pictures,
// a password, damage. Every string of a body is one byte a character.
import { createHash } from 'node:crypto';

const latin1 = (text: string) => Buffer.from(text, 'latin1');
const md5 = (...parts: (string | Uint8Array)[]) => {
  const hash = createHash('md5');
  for (const part of parts) hash.update(typeof part === 'string' ? latin1(part) : part);
  return hash.digest();
};

function rc4(key: Uint8Array, data: Uint8Array): Buffer {
  const box = Uint8Array.from({ length: 256 }, (_, i) => i);
  const swap = (i: number, j: number) => {
    [box[i], box[j]] = [box[j] as number, box[i] as number];
  };
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + (box[i] as number) + (key[i % key.length] as number)) & 255;
    swap(i, j);
  }
  const out = Buffer.from(data);
  for (let n = 0, i = 0, j = 0; n < out.length; n++) {
    i = (i + 1) & 255;
    j = (j + (box[i] as number)) & 255;
    swap(i, j);
    out[n] = (out[n] as number) ^ (box[((box[i] as number) + (box[j] as number)) & 255] as number);
  }
  return out;
}

/** What fills up a password (PDF 32000-1, 7.6.3.3). */
const PAD = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex');
const ID = '0123456789abcdef';
const hex = (bytes: Uint8Array) => `<${Buffer.from(bytes).toString('hex')}>`;

/** 40 bits of RC4, the oldest way: every reader knows it. */
function lock(user: string, owner: string): { key: Buffer; dict: string } {
  const padded = (password: string) => Buffer.concat([latin1(password), PAD]).subarray(0, 32);
  const o = rc4(md5(padded(owner)).subarray(0, 5), padded(user));
  const key = md5(padded(user), o, Uint8Array.of(252, 255, 255, 255), ID).subarray(0, 5);
  const u = hex(rc4(key, PAD));
  return { key, dict: `<< /Filter /Standard /V 1 /R 2 /P -4 /O ${hex(o)} /U ${u} >>` };
}

export interface PageOptions {
  /** Default: 400 wide and 300 high, from 0. */
  box?: number[];
  crop?: number[];
  rotate?: number;
  /** Beside the fonts: `/XObject << /P 5 0 R >>`. */
  resources?: string;
  /** Names in the operators and references: `/F` is Helvetica when none is given. */
  fonts?: Record<string, string>;
  /** Added to the page itself. */
  entries?: string;
}

export class PdfWriter {
  readonly #bodies: { dict: string; data?: Buffer }[] = [{ dict: '' }, { dict: '' }];
  readonly #pages: string[] = [];
  #helvetica = '';
  /** Added to the catalog. */
  catalog = '';

  #push(body: { dict: string; data?: Buffer }): string {
    this.#bodies.push(body);
    return `${this.#bodies.length} 0 R`;
  }

  /** An object; answers the reference to it. */
  add(body: string): string {
    return this.#push({ dict: body });
  }

  stream(entries: string, data: string | Uint8Array): string {
    const bytes = typeof data === 'string' ? latin1(data) : Buffer.from(data);
    return this.#push({ dict: `<< ${entries} /Length ${bytes.length} >>`, data: bytes });
  }

  /** The table that gives the text of a font's characters. */
  toUnicode(letters: Record<string, string>): string {
    const code = (text: string) => hex(latin1(text));
    const utf16 = (text: string) => hex(Buffer.from(text, 'utf16le').swap16());
    const lines = Object.entries(letters).map(([from, to]) => `${code(from)} ${utf16(to)}`);
    return this.stream(
      '',
      '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Own def ' +
        '1 begincodespacerange <00> <ff> endcodespacerange\n' +
        `${lines.length} beginbfchar\n${lines.join('\n')}\nendbfchar\n` +
        'endcmap end end',
    );
  }

  /** Helvetica, or another of the fonts every reader has. `letters` gives characters another text. */
  font(letters: Record<string, string> = {}, name = 'Helvetica'): string {
    const other = Object.keys(letters).length > 0 ? ` /ToUnicode ${this.toUnicode(letters)}` : '';
    return this.add(
      `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding${other} >>`,
    );
  }

  /** A font whose glyphs are operators in units of `unit`, each `width` wide. Only that of A has
   * its text; every character is at most A. */
  type3(glyphs: Record<string, string>, { unit = 0.001, width = 600 } = {}): string {
    const codes = Object.keys(glyphs).map((letter) => letter.charCodeAt(0));
    const procs = Object.values(glyphs).map((glyph, i) => `/g${i} ${this.stream('', glyph)}`);
    return this.add(
      `<< /Type /Font /Subtype /Type3 /FontBBox [0 0 0 0] /FontMatrix [${unit} 0 0 ${unit} 0 0] ` +
        `/CharProcs << ${procs.join(' ')} >> /Encoding << /Differences ` +
        `[${codes.map((code, i) => `${code} /g${i}`).join(' ')}] >> /FirstChar 0 /LastChar 65 ` +
        `/Widths [${Array(66).fill(width).join(' ')}] /Resources << >> ` +
        `/ToUnicode ${this.toUnicode({ A: 'A' })} >>`,
    );
  }

  /** A picture of `width` by `height` pixels of one colour; `mask` as another picture's reference. */
  picture(rgb: [number, number, number], { width = 2, height = 2, mask = '' } = {}): string {
    const pixels = Buffer.concat(Array(width * height).fill(Uint8Array.from(rgb)));
    return this.stream(
      `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /BitsPerComponent 8 ` +
        `/ColorSpace /DeviceRGB${mask && ` /SMask ${mask}`}`,
      pixels,
    );
  }

  /** A mask for a picture: 0 lets everything through, 255 nothing. */
  mask(value: number): string {
    return this.stream(
      '/Type /XObject /Subtype /Image /Width 1 /Height 1 /BitsPerComponent 8 /ColorSpace /DeviceGray',
      Uint8Array.of(value),
    );
  }

  page(content: string, options: PageOptions = {}): this {
    const { box = [0, 0, 400, 300], crop, rotate, resources = '', entries = '' } = options;
    if (!options.fonts) this.#helvetica ||= this.font();
    const fonts = Object.entries(options.fonts ?? { F: this.#helvetica });
    const names = fonts.map(([name, font]) => `/${name} ${font}`).join(' ');
    this.#pages.push(
      this.add(
        `<< /Type /Page /Parent 2 0 R /MediaBox [${box.join(' ')}] ` +
          `${crop ? `/CropBox [${crop.join(' ')}] ` : ''}${rotate ? `/Rotate ${rotate} ` : ''}` +
          `/Resources << /Font << ${names} >> ${resources} >> ${entries} ` +
          `/Contents ${this.stream('', content)} >>`,
      ),
    );
    return this;
  }

  /** The file. `misplaced` moves every place its table of objects names. */
  bytes(options: { user?: string; owner?: string; misplaced?: boolean } = {}): Uint8Array {
    const { user = '', owner, misplaced = false } = options;
    const locked = owner === undefined ? null : lock(user, owner);
    this.#bodies[0] = { dict: `<< /Type /Catalog /Pages 2 0 R ${this.catalog} >>` };
    this.#bodies[1] = {
      dict: `<< /Type /Pages /Kids [${this.#pages.join(' ')}] /Count ${this.#pages.length} >>`,
    };
    let out = '%PDF-1.7\n%\xe2\xe3\xcf\xd3\n';
    const places = this.#bodies.map(({ dict, data }, i) => {
      const place = out.length;
      out += `${i + 1} 0 obj\n${dict}\n`;
      if (data) {
        const own = locked && md5(locked.key, Uint8Array.of(i + 1, (i + 1) >> 8, 0, 0, 0));
        const written = own ? rc4(own.subarray(0, 10), data) : data;
        out += `stream\n${written.toString('latin1')}\nendstream\n`;
      }
      out += 'endobj\n';
      return place + (misplaced ? 7 : 0);
    });
    const table = out.length;
    out += `xref\n0 ${places.length + 1}\n0000000000 65535 f \n`;
    for (const place of places) out += `${String(place).padStart(10, '0')} 00000 n \n`;
    const encrypt = locked
      ? ` /Encrypt ${locked.dict} /ID [${hex(latin1(ID))} ${hex(latin1(ID))}]`
      : '';
    out += `trailer\n<< /Size ${places.length + 1} /Root 1 0 R${encrypt} >>\n`;
    out += `startxref\n${misplaced ? 0 : table}\n%%EOF\n`;
    return new Uint8Array(latin1(out));
  }
}

/** Operators that write `text` at a place, 12 points high. `how` stands before the text. */
export const write = (text: string, x: number, y: number, how = '', size = 12): string =>
  `q ${how} BT /F ${size} Tf ${x} ${y} Td (${text}) Tj ET Q\n`;
