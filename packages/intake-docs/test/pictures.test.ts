// @vitest-environment node
// Pages drawn, photos read, and what is cut out of them (TIMPU1S09). The pages are drawn by the
// real reading process, most of them one after another in one.
import { readFileSync } from 'node:fs';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { createCanvas, Image } from '@napi-rs/canvas';
import { beforeAll, describe, expect, it } from 'vitest';
import { DOC_LIMITS, type DocLimits } from '../src/limits.ts';
import { cropPlace, cutBands, wholeImage } from '../src/pictures/bands.ts';
import { headerSize } from '../src/pictures/canvas.ts';
import { type DrawPageInput, drawPage, drawWith } from '../src/pictures/draw.ts';
import { DocReadError, NO_SUCH_PAGE } from '../src/pictures/errors.ts';
import { type DrawResult, openReader } from '../src/process/parent.ts';
import type { DrawInput, ReadInput } from '../src/process/protocol.ts';
import { documentBytes, type ExpectedDocument, madeUpDocuments } from '../src/testing/index.ts';
import type { Band, Box, DocResult, PageImage, Turn } from '../src/types.ts';
import { nodeRunner } from './node-runner.ts';
import { PdfWriter, write } from './pdf-write.ts';
import { readMany } from './read-many.ts';

/** docs/DECISIONS.md, "Tests that start an entry": the machine may be slow to start a process. */
const SPAWN_TIMEOUT = 70_000;
const TURNS: Turn[] = [0, 90, 180, 270];
const MARKER = 'Planted words 7391';

// ---------- pictures and pages made here ----------

type Rgb = readonly [number, number, number];
const WHITE: Rgb = [255, 255, 255];
const RED: Rgb = [230, 20, 20];
const GREEN: Rgb = [20, 160, 20];
const BLUE: Rgb = [20, 20, 230];
const BLACK: Rgb = [0, 0, 0];
const YELLOW: Rgb = [240, 200, 0];
type Rect = [number, number, number, number, Rgb];
type Format = 'jpeg' | 'png' | 'webp';

function encode(width: number, height: number, rects: Rect[], format: Format = 'jpeg'): Uint8Array {
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  for (const [x, y, w, h, color] of [[0, 0, width, height, WHITE] as Rect, ...rects]) {
    context.fillStyle = `rgb(${color.join()})`;
    context.fillRect(x, y, w, h);
  }
  const bytes = format === 'png' ? canvas.encodeSync('png') : canvas.encodeSync(format, 90);
  canvas.width = 0;
  return new Uint8Array(bytes);
}

const latin1 = (text: string) => Buffer.from(text, 'latin1');
const joined = (...parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts));

/** An EXIF block: the turn mark, and a description. */
function exif(mark: number, { little = false, text = '' } = {}): Buffer {
  const out = Buffer.alloc(38 + text.length + 1);
  const short = (value: number, at: number) =>
    little ? out.writeUInt16LE(value, at) : out.writeUInt16BE(value, at);
  const long = (value: number, at: number) =>
    little ? out.writeUInt32LE(value, at) : out.writeUInt32BE(value, at);
  out.write(little ? 'II' : 'MM', 0, 'latin1');
  short(42, 2);
  long(8, 4);
  short(2, 8);
  short(0x010e, 10); // the description, a text
  short(2, 12);
  long(text.length + 1, 14);
  long(38, 18);
  short(0x0112, 22); // the mark, one short number
  short(3, 24);
  long(1, 26);
  short(mark, 30);
  out.write(text, 38, 'latin1');
  return out;
}

const block = (kind: number, ...data: Uint8Array[]) => {
  const body = Buffer.concat(data);
  return joined(Uint8Array.of(0xff, kind, (body.length + 2) >> 8, (body.length + 2) & 255), body);
};
/** A JPEG with blocks behind its start. */
const withBlocks = (jpeg: Uint8Array, ...blocks: Uint8Array[]) =>
  joined(jpeg.subarray(0, 2), ...blocks, jpeg.subarray(2));
const marked = (jpeg: Uint8Array, mark: number, options?: Parameters<typeof exif>[1]) =>
  withBlocks(jpeg, block(0xe1, latin1('Exif\0\0'), exif(mark, options)));

/** A PNG with parts behind its header. */
function withParts(png: Uint8Array, parts: [string, Uint8Array][]): Uint8Array {
  const chunks = parts.map(([name, data]) => {
    const body = joined(latin1(name), data);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return joined(length, body, sum);
  });
  return joined(png.subarray(0, 33), ...chunks, png.subarray(33));
}

/** A page a picture covers. */
function scan(data: Uint8Array, entries: string, box = [0, 0, 595, 842]): Uint8Array {
  const writer = new PdfWriter();
  const picture = writer.stream(`/Type /XObject /Subtype /Image ${entries}`, data);
  const content = `q ${box[2]} 0 0 ${box[3]} 0 0 cm /P Do Q`;
  return writer.page(content, { box, resources: `/XObject << /P ${picture} >>` }).bytes();
}
const sized = (width: number, height: number, more: string, colours = '/DeviceRGB') =>
  `/Width ${width} /Height ${height} /BitsPerComponent 8 /ColorSpace ${colours} ${more}`;

const rows = (page: number, text = 'Milk 1 l 12,50') =>
  Array.from({ length: Math.floor(page / 20) }, (_, i) => write(text, 5, 20 * i + 5)).join('');
const textPage = (width: number, height: number, rotate = 0) =>
  new PdfWriter().page(rows(height), { box: [0, 0, width, height], rotate }).bytes();

/** An A4 page with a mark of its own colour near each corner, in points from the top left one. */
const MARKS: { color: Rgb; box: [number, number, number, number] }[] = [
  { color: RED, box: [30, 40, 90, 80] },
  { color: GREEN, box: [480, 55, 560, 85] },
  { color: BLUE, box: [25, 700, 65, 790] },
  { color: YELLOW, box: [500, 760, 570, 800] },
];
const MARK_PAGE = new PdfWriter()
  .page(
    MARKS.map(
      ({ color, box: [x0, y0, x1, y1] }) =>
        `${color.map((part) => part / 255).join(' ')} rg ${x0} ${842 - y1} ${x1 - x0} ${y1 - y0} re f\n`,
    ).join(''),
    { box: [0, 0, 595, 842] },
  )
  .bytes();
const placeOf = ([x0, y0, x1, y1]: number[]): Box => ({
  x0: (x0 as number) / 595,
  y0: (y0 as number) / 842,
  x1: (x1 as number) / 595,
  y1: (y1 as number) / 842,
});

// ---------- looking at pictures ----------

interface Pixels {
  width: number;
  height: number;
  /** Red, green, blue and opacity of each pixel. */
  data: Uint8ClampedArray;
}
const looked = new WeakMap<Uint8Array, Pixels>();
function look(jpeg: Uint8Array): Pixels {
  const before = looked.get(jpeg);
  if (before) return before;
  const image = new Image();
  image.src = jpeg;
  const { width, height } = image;
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const pixels = { width, height, data: context.getImageData(0, 0, width, height).data };
  looked.set(jpeg, pixels);
  return pixels;
}
/** Whether the pixel has this colour, up to `by` in each part. */
function has({ width, data }: Pixels, x: number, y: number, color: Rgb, by = 40): boolean {
  const i = 4 * (y * width + x);
  for (let part = 0; part < 3; part++) {
    if (Math.abs((data[i + part] as number) - (color[part] as number)) >= by) return false;
  }
  return true;
}

/** The box around the pixels of a colour, in pixels; null when there is none. */
function find(pixels: Pixels, color: Rgb): [number, number, number, number] | null {
  const { width, height, data } = pixels;
  const [red, green, blue] = color;
  const found = [width, height, 0, 0] as [number, number, number, number];
  for (let i = 0; i < data.length; i += 4) {
    // As `has`, but a page has millions of them.
    if (Math.abs((data[i] as number) - red) >= 60) continue;
    if (Math.abs((data[i + 1] as number) - green) >= 60) continue;
    if (Math.abs((data[i + 2] as number) - blue) >= 60) continue;
    const [x, y] = [(i >> 2) % width, Math.floor((i >> 2) / width)];
    found[0] = Math.min(found[0], x);
    found[1] = Math.min(found[1], y);
    found[2] = Math.max(found[2], x + 1);
    found[3] = Math.max(found[3], y + 1);
  }
  return found[2] > 0 ? found : null;
}

const madeImage = (width: number, height: number): PageImage => ({
  width,
  height,
  page: 1,
  turn: 0,
  jpeg: encode(width, height, [[0, height / 2, width, 10, BLACK]]),
});

// ---------- one process for many ----------

/** Draws each, one after another, in one process (a new one after it was ended). */
async function drawMany(inputs: DrawInput[], own: Partial<DocLimits> = {}): Promise<DrawResult[]> {
  const reader = openReader(nodeRunner(), { ...DOC_LIMITS, ...own });
  try {
    const out: DrawResult[] = [];
    for (const input of inputs) out.push(await reader.run({ task: 'draw', input }));
    return out;
  } finally {
    await reader.close();
  }
}
function image(result: DrawResult | undefined): PageImage {
  if (!result?.ok) throw new Error(`not drawn: ${result?.code}`);
  return result.image;
}
const code = (result: DrawResult | DocResult | undefined) => (result?.ok ? 'ok' : result?.code);
const size = ({ width, height }: { width: number; height: number }) => [width, height];

/** Cases that are drawn or read in the process they share, by name. */
function shared<Input, Result>(run: (inputs: Input[]) => Promise<Result[]>) {
  const cases = new Map<string, Input>();
  const results = new Map<string, Result>();
  return {
    add: (name: string, input: Input) => cases.set(name, input),
    get: (name: string) => results.get(name),
    async run() {
      const all = await run([...cases.values()]);
      [...cases.keys()].forEach((name, i) => {
        results.set(name, all[i] as Result);
      });
    },
  };
}
const drawn = shared<DrawInput, DrawResult>(drawMany);
const read = shared<ReadInput, DocResult>(readMany);

const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));

// The marks 1 to 8: at which side of the upright picture the first row and the first column of the
// file stand (the EXIF standard, tag 274).
const SIDES = [
  'top left',
  'top right',
  'bottom right',
  'bottom left',
  'left top',
  'right top',
  'right bottom',
  'left bottom',
];
const CORNERS: Record<string, Rgb> = {
  'top left': RED,
  'top right': GREEN,
  'bottom left': BLUE,
  'bottom right': BLACK,
};
const OTHER: Record<string, string> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
};
/** The file of a photo that is 400 by 200 when it stands upright, with a colour in each corner. */
function stored(mark: number, format: Format = 'jpeg'): Uint8Array {
  const [row, column] = (SIDES[mark - 1] as string).split(' ') as [string, string];
  const color = (one: string, two: string) =>
    (CORNERS[`${one} ${two}`] ?? CORNERS[`${two} ${one}`]) as Rgb;
  const [width, height] = mark < 5 ? [400, 200] : [200, 400];
  const [right, low] = [width - 40, height - 40];
  return encode(
    width,
    height,
    [
      [0, 0, 40, 40, color(row, column)],
      [right, 0, 40, 40, color(row, OTHER[column] as string)],
      [0, low, 40, 40, color(OTHER[row] as string, column)],
      [right, low, 40, 40, color(OTHER[row] as string, OTHER[column] as string)],
    ],
    format,
  );
}
for (let mark = 1; mark <= 8; mark++) {
  const bytes = marked(stored(mark), mark, { little: mark % 2 === 0 });
  drawn.add(`mark ${mark}`, { bytes, page: 1 });
  read.add(`mark ${mark}`, { bytes });
}
/** A WebP of the canvas, which has the long form of the header, with an EXIF block. */
function markedWebp(webp: Uint8Array, mark: number): Uint8Array {
  const block = exif(mark);
  const out = Buffer.concat([
    webp,
    latin1('EXIF'),
    Buffer.alloc(4),
    block,
    Buffer.alloc(block.length % 2),
  ]);
  out.writeUInt32LE(block.length, webp.length + 4);
  out.writeUInt32LE(out.length - 8, 4);
  if (out.toString('latin1', 12, 16) !== 'VP8X') throw new Error('another form of WebP');
  out[20] = (out[20] as number) | 0x08; // there is EXIF
  return new Uint8Array(out);
}
const webp = markedWebp(stored(6, 'webp'), 6);
drawn.add('mark 6 in a WebP', { bytes: webp, page: 1, turn: 90 });
read.add('mark 6 in a WebP', { bytes: webp });

for (const turn of TURNS) drawn.add(`marks ${turn}`, { bytes: MARK_PAGE, page: 1, turn });
drawn.add('across', { bytes: textPage(842, 595), page: 1 });
drawn.add('turned by the file', { bytes: textPage(595, 842, 90), page: 1 });
drawn.add('receipt', { bytes: textPage(226, 1490), page: 1 });
drawn.add('card', { bytes: textPage(241, 156), page: 1, width: 700 });
drawn.add('strip, 1,344 wide', { bytes: textPage(100, 2_700), page: 1 });
drawn.add('strip', { bytes: textPage(100, 2_700), page: 1, width: 640 });
drawn.add('very high', { bytes: textPage(100, 100_000), page: 1 });
drawn.add('very wide', { bytes: textPage(100_000, 100), page: 1 });
drawn.add('very wide, turned', { bytes: textPage(100_000, 100), page: 1, turn: 90 });

for (const kind of ['ccitt', 'jbig2', 'jpx']) {
  drawn.add(kind, { bytes: fixture(`picture-${kind}.pdf`), page: 1 });
}
const FLATE = '/Filter /FlateDecode';
const JPEG = '/Filter /DCTDecode';
const small = encode(300, 200, [[30, 20, 60, 40, RED]]);
// pdf.js takes calibrated colours pixel by pixel, too slow for a scan of 600 dots an inch. These
// would make red blue: it stays red only when they are taken as plain ones, at once.
const CALIBRATED = '[ /CalRGB << /WhitePoint [1 1 1] /Matrix [0 0 1 0 1 0 1 0 0] >> ]';
drawn.add('calibrated', { bytes: scan(small, sized(300, 200, JPEG, CALIBRATED)), page: 1 });
/** Three pictures, each on a page of its own (one page with all took near 5 s, its clock, when other
 * test files ran beside this one), that pdf.js makes smaller, as it does with one over 32,768 pixels
 * a side or 12.5 megapixels, and that are no JPEG: of one bit, a mask that is painted red, and of
 * three colours. Each has a box from about 1/10 to 2/10 of its sides. */
function longPictures(): Uint8Array {
  const [across, down] = [33_000, 200];
  const pixels = (bytes: number, ink: number[]) => {
    const out = Buffer.alloc((across * down * bytes) | 0, 255);
    const box = Buffer.alloc((across / 10) * bytes, Buffer.from(ink));
    const row = across * bytes;
    for (let y = 20; y < 40; y++) box.copy(out, y * row + Math.ceil(row / 10));
    return deflateSync(out, { level: 1 });
  };
  const writer = new PdfWriter();
  const kinds: [string, Uint8Array][] = [
    ['/BitsPerComponent 1 /ColorSpace /DeviceGray', pixels(1 / 8, [0])],
    ['/BitsPerComponent 1 /ImageMask true', pixels(1 / 8, [0])],
    ['/BitsPerComponent 8 /ColorSpace /DeviceRGB', pixels(3, [...BLUE])],
  ];
  kinds.forEach(([kind, data], i) => {
    const entries = `/Type /XObject /Subtype /Image /Width ${across} /Height ${down}`;
    const resources = `/XObject << /P ${writer.stream(`${entries} ${kind} ${FLATE}`, data)} >>`;
    const content = `q .9 .08 .08 rg 100 0 0 52 ${100 * i} 0 cm /P Do Q\n`;
    writer.page(content, { box: [0, 0, 300, 52], resources });
  });
  return writer.bytes();
}
const long = longPictures();
for (const page of [1, 2, 3]) drawn.add(`long picture ${page}`, { bytes: long, page });
drawn.add('60 megapixels', {
  bytes: scan(deflateSync(new Uint8Array(100)), sized(10_000, 6_000, FLATE)),
  page: 1,
});
/** A JPEG or PNG whose header states another size. */
function stating(bytes: Uint8Array, width: number, height: number): Uint8Array {
  const out = Buffer.from(bytes);
  if (out[0] === 0x89) {
    out.writeUInt32BE(width, 16);
    out.writeUInt32BE(height, 20);
    out.writeUInt32BE(crc32(out.subarray(12, 29)), 29);
  } else {
    const at = out.indexOf(Uint8Array.of(0xff, 0xc0));
    out.writeUInt16BE(height, at + 5);
    out.writeUInt16BE(width, at + 7);
  }
  return new Uint8Array(out);
}
// The page says it is small, and its data end long before those pixels do.
drawn.add('60 megapixels in secret', {
  bytes: scan(stating(small, 10_000, 6_000), sized(300, 200, JPEG)),
  page: 1,
});
for (const format of ['jpeg', 'png'] as const) {
  const bytes = stating(encode(300, 200, [], format), 60_000, 60_000);
  drawn.add(`60,000 by 60,000, ${format}`, { bytes, page: 1 });
  read.add(`60,000 by 60,000, ${format}`, { bytes });
}
const NO_PICTURE = sized(300, 200, JPEG);
drawn.add('a picture that is none', { bytes: scan(latin1('no JPEG'), NO_PICTURE), page: 1 });
const beside = new PdfWriter();
const none = beside.stream(`/Type /XObject /Subtype /Image ${NO_PICTURE}`, 'no JPEG');
beside.page('q 100 0 0 50 0 0 cm /P Do Q 0 0 1 rg 200 0 100 50 re f', {
  box: [0, 0, 300, 100],
  resources: `/XObject << /P ${none} >>`,
});
drawn.add('one beside a blue shape', { bytes: beside.bytes(), page: 1, width: 300 });

const whole = encode(600, 800, [[0, 600, 600, 100, BLACK]]);
const progressive = fixture('progressive.jpg');
drawn.add('a JPEG in passes', { bytes: progressive, page: 1 });
const CUT: Record<string, Uint8Array> = {
  'a JPEG cut off': whole.subarray(0, whole.length / 2),
  'a JPEG with nothing behind its header': whole.subarray(0, 620),
  // It has every row, but blurred.
  'a JPEG in passes cut off': progressive.subarray(0, progressive.length * 0.6),
  'a PNG cut off': encode(600, 800, [[9, 9, 99, 99, RED]], 'png').subarray(0, 900),
  'a WebP cut off': encode(600, 800, [[9, 9, 99, 99, RED]], 'webp').subarray(0, 200),
};
for (const [name, bytes] of Object.entries(CUT)) {
  drawn.add(name, { bytes, page: 1 });
  read.add(name, { bytes });
}

/** A GIF that says it has 40 by 40 pixels, with frames of other sizes, each with its own colours and
 * some of them not in its corner. */
function gif(...frames: [width: number, height: number, x?: number, y?: number][]): Uint8Array {
  const sizes = (...all: number[]) => all.flatMap((n) => [n & 255, n >> 8]);
  const colours = [255, 255, 255, 0, 0, 0];
  // A remark, then the frame with one pixel in it.
  const parts = frames.flatMap(([width, height, x = 0, y = 0]) => [
    ...[0x21, 0xfe, 2, 0x2c, 0x2c, 0],
    ...[0x2c, ...sizes(x, y, width, height), 0x80, ...colours, 2, 2, 0x44, 1, 0],
  ]);
  const head = [...latin1('GIF89a'), ...sizes(40, 40), 0x80, 0, 0, ...colours];
  return new Uint8Array([...head, ...parts, 0x3b]);
}
const GIFS: Record<string, [bytes: Uint8Array, code: string]> = {
  'a GIF': [gif([40, 40], [20, 20]), 'ok'],
  'a GIF with a frame of 480 megapixels': [gif([24_000, 20_000]), 'picture_too_large'],
  'a GIF whose second frame has them': [gif([40, 40], [24_000, 20_000]), 'picture_too_large'],
  'a GIF whose frame of one pixel is far outside': [
    gif([1, 1, 24_000, 20_000]),
    'picture_too_large',
  ],
  'a GIF with a frame as wide and one as high': [gif([24_000, 1, 0, 20_000]), 'picture_too_large'],
  'a GIF without an end': [gif([40, 40]).subarray(0, 25), 'corrupt'],
};
for (const [name, [bytes]] of Object.entries(GIFS)) {
  drawn.add(name, { bytes, page: 1 });
  read.add(name, { bytes });
}

// One pixel of 40 is black and the rest lets the paper through.
const glass = createCanvas(400, 100);
glass.getContext('2d').fillRect(0, 0, 10, 100);
drawn.add('glass', { bytes: new Uint8Array(glass.encodeSync('png')), page: 1 });

const secretive: Record<string, Uint8Array> = {
  jpeg: withBlocks(
    marked(stored(6), 6, { text: MARKER }),
    block(0xe1, latin1(`http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>${MARKER}</x:xmpmeta>`)),
    block(0xfe, latin1(MARKER)),
  ),
  png: withParts(encode(400, 200, [], 'png'), [
    ['tEXt', latin1(`Comment\0${MARKER}`)],
    ['eXIf', exif(1, { text: MARKER })],
  ]),
};
for (const [name, bytes] of Object.entries(secretive)) {
  drawn.add(`secretive ${name}`, { bytes, page: 1 });
  read.add(`secretive ${name}`, { bytes });
}
const heic = joined(latin1('\0\0\0\x18ftypheic\0\0\0\0mif1heic'), new Uint8Array(64));
drawn.add('no such page of a photo', { bytes: whole, page: 2 });
drawn.add('heic', { bytes: heic, page: 1 });
drawn.add('word', { bytes: fixture('clean-07-saved-by-libreoffice.docx'), page: 1 });
drawn.add('locked', { bytes: new PdfWriter().page('').bytes({ user: 'u', owner: 'o' }), page: 1 });
drawn.add('damaged', { bytes: latin1('%PDF-1.7\nand nothing else'), page: 1 });

// ---------- the made-up scans and photos ----------

const PICTURED = madeUpDocuments().filter(({ group }) => /^(?:scan|photo|hand)$/.test(group));
/** The size of each page in points or pixels, upright, from the file itself. */
async function pagesOf(document: ExpectedDocument): Promise<[number, number][]> {
  if (document.format === 'pdf') {
    const boxes = latin1Of(documentBytes(document)).matchAll(/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g);
    return [...boxes].map(([, width, height]) => [Number(width), Number(height)]);
  }
  const photo = new Image();
  photo.src = documentBytes(document);
  await photo.decode(); // before it, the size is that of the picture not yet turned
  return [[photo.width, photo.height]];
}
const latin1Of = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');

interface MadeUp {
  id: string;
  /** Its pages, and the size each picture has. */
  pages: [number, number][];
  sizes: number[][];
  /** Of the first of its values, one in the middle and the last: how far the ink is from the paper. */
  ink: number[];
}
const madeUp: MadeUp[] = [];
/** Draws and looks at the documents; gives the milliseconds of each page in one warm process. */
async function drawMadeUp(documents: ExpectedDocument[]): Promise<number[]> {
  const reader = openReader(nodeRunner(), DOC_LIMITS);
  const times: number[] = [];
  try {
    for (const document of documents) {
      const { id, tables } = document;
      const bytes = documentBytes(document);
      const pages = await pagesOf(document);
      const found = tables.flatMap(({ places }) => places.flat()).filter((place) => place?.box);
      const middle = [found[0], found[found.length >> 1], found.at(-1)];
      const one: MadeUp = { id, pages, sizes: [], ink: [] };
      for (let page = 1; page <= pages.length; page++) {
        // Its second page lies upside down, and the expected places are those of it set upright.
        const turn = id === 'scan-05' && page === 2 ? 180 : 0;
        const start = performance.now();
        const result = await reader.run({ task: 'draw', input: { bytes, page, turn } });
        times.push(performance.now() - start);
        const pixels = look(image(result).jpeg);
        one.sizes.push(size(pixels));
        for (const place of middle) {
          if (place?.box && place.page === page) one.ink.push(contrast(pixels, place.box));
        }
      }
      madeUp.push(one);
    }
  } finally {
    await reader.close();
  }
  return times.slice(1); // the first page also loads the parser
}

// ---------- large ones, each in a process of its own ----------

/** A colour scan of an A4 page: a red box from 1/10 to 2/10 of its sides, and lines. */
const largeScan = (name: string, width: number, height: number): Uint8Array =>
  scan(inflateSync(fixture(name)), sized(width, height, JPEG));
function manyLines(): Uint8Array {
  const writer = new PdfWriter();
  const lines = deflateSync(latin1('0 0 m 100 100 l S\n'.repeat(2_000_000)), { level: 1 });
  const form = `/Type /XObject /Subtype /Form /BBox [0 0 595 842] ${FLATE}`;
  return writer
    .page('/L Do', { resources: `/XObject << /L ${writer.stream(form, lines)} >>` })
    .bytes();
}
const answer = (input: DrawPageInput, own: Partial<DocLimits> = {}) =>
  drawWith(input, nodeRunner(), { ...DOC_LIMITS, ...own }).then(
    (one) => one,
    (error: Error) => error,
  );
let alone: Record<string, PageImage | Error> = {};
function aloneImage(name: string): PageImage {
  const page = alone[name];
  if (page instanceof Error || !page) throw page;
  return page;
}
async function drawAlone(): Promise<void> {
  const aborted = new AbortController();
  aborted.abort();
  const later = new AbortController();
  setTimeout(() => later.abort(), 300);
  const lines = manyLines();
  const small = textPage(200, 100);
  const cases = {
    'A4 at 600 dots an inch': () =>
      answer({ bytes: largeScan('scan-600.jpg.z', 4_960, 7_016), page: 1 }),
    'just under maxPixels': () =>
      answer({ bytes: largeScan('scan-max.jpg.z', 5_940, 8_416), page: 1 }),
    '2 million lines': () => answer({ bytes: lines, page: 1 }, { maxPageMs: 700 }),
    'aborted before': () => answer({ bytes: small, page: 1, signal: aborted.signal }),
    'aborted while it is drawn': () => answer({ bytes: lines, page: 1, signal: later.signal }),
    'no such page': () => answer({ bytes: small, page: 2 }),
    'over maxMemory': () => answer({ bytes: small, page: 1 }, { maxMemory: 90 * 2 ** 20 }),
  };
  const done = await Promise.all(Object.values(cases).map((run) => run()));
  alone = Object.fromEntries(Object.keys(cases).map((name, i) => [name, done[i] as Error]));
}

beforeAll(async () => {
  const half = (rest: number) => drawMadeUp(PICTURED.filter((_, i) => i % 2 === rest));
  const [one, two] = await Promise.all([half(0), half(1), drawn.run(), read.run(), drawAlone()]);
  const times = [...one, ...two];
  const mean = times.reduce((sum, ms) => sum + ms, 0) / times.length;
  console.log(`Speed drawing: ${Math.round(mean)} ms a page`);
}, SPAWN_TIMEOUT);

describe('a drawn page', () => {
  it('is 1,344 wide whichever way it is turned, or as wide as asked', () => {
    const names = ['marks 0', 'marks 90', 'marks 180', 'marks 270', 'across', 'turned by the file'];
    expect(names.map((name) => size(image(drawn.get(name))))).toEqual([
      [1_344, 1_902],
      [1_344, 950],
      [1_344, 1_902],
      [1_344, 950],
      [1_344, 950],
      [1_344, 950],
    ]);
    expect(size(image(drawn.get('card')))).toEqual([700, 453]);
  });

  it('is turned clockwise', () => {
    // Where the red mark, at the top left of the upright page, stands.
    const at = TURNS.map((turn) => {
      const pixels = look(image(drawn.get(`marks ${turn}`)).jpeg);
      const [x0, y0] = find(pixels, RED) as [number, number, number, number];
      return `${x0 < pixels.width / 2 ? 'left' : 'right'} ${y0 < pixels.height / 2 ? 'top' : 'bottom'}`;
    });
    expect(at).toEqual(['left top', 'right top', 'right bottom', 'left bottom']);
  });

  it('is picture_too_large over 12 megapixels, before there is a canvas', () => {
    const names = ['strip, 1,344 wide', 'very high', 'very wide, turned'];
    expect(names.map((name) => code(drawn.get(name)))).toEqual(Array(3).fill('picture_too_large'));
    expect(size(image(drawn.get('very wide')))).toEqual([1_344, 1]);
    expect(size(image(drawn.get('strip')))).toEqual([640, 17_280]);
  });

  it('says why there is none', () => {
    const why = (name: string) => code(drawn.get(name));
    expect(['heic', 'word', 'locked', 'damaged'].map(why)).toEqual([
      'heic',
      'unknown_format',
      'encrypted',
      'corrupt',
    ]);
  });
});

describe('drawPage', () => {
  it('rejects with a DocReadError whose message is its code', async () => {
    const codes = [
      '2 million lines',
      'aborted before',
      'aborted while it is drawn',
      'over maxMemory',
    ];
    const errors = codes.map((name) => alone[name]);
    for (const error of errors) expect(error).toBeInstanceOf(DocReadError);
    expect(errors.map((error) => (error as DocReadError).code)).toEqual([
      'time',
      'time',
      'time',
      'picture_too_large',
    ]);
    expect(errors.map((error) => (error as DocReadError).message)).toEqual([
      'time',
      'time',
      'time',
      'picture_too_large',
    ]);
    const empty = drawPage({ bytes: new Uint8Array(), page: 1 }, nodeRunner());
    await expect(empty).rejects.toMatchObject({ code: 'empty' });
    const large = answer({ bytes: whole, page: 1 }, { maxBytes: 100 });
    expect(await large).toMatchObject({ code: 'too_large' });
  });

  it('rejects with a RangeError for what the document does not have', async () => {
    expect(alone['no such page']).toBeInstanceOf(RangeError);
    expect(drawn.get('no such page of a photo')).toMatchObject({ detail: NO_SUCH_PAGE });
    const wrong = [
      { page: 0 },
      { page: 1.5 },
      { page: 1, width: 0 },
      { page: 1, turn: 45 as Turn },
    ];
    for (const input of wrong) {
      expect(await answer({ bytes: whole, ...input })).toBeInstanceOf(RangeError);
    }
  });
});

describe('pictures in a PDF', () => {
  it.each(['A4 at 600 dots an inch', 'just under maxPixels'])('%s', (name) => {
    const page = aloneImage(name);
    expect(size(page)).toEqual([1_344, 1_902]);
    const box = find(look(page.jpeg), RED) as number[];
    [134, 190, 269, 380].forEach((side, i) => {
      expect(Math.abs((box[i] as number) - side)).toBeLessThanOrEqual(2);
    });
  });

  it.each(['ccitt', 'jbig2', 'jpx'])('%s: the ink is where it was put', (name) => {
    // The box from 40, 30 to 80, 60 of a page of 200 by 100 points.
    const box = find(look(image(drawn.get(name)).jpeg), BLACK) as number[];
    [269, 202, 538, 403].forEach((side, i) => {
      expect(Math.abs((box[i] as number) - side)).toBeLessThanOrEqual(2);
    });
  });

  it('of calibrated colours is drawn with plain ones', () => {
    // The box from 30, 20 to 90, 60 of a picture of 300 by 200.
    const pixels = look(image(drawn.get('calibrated')).jpeg);
    expect(has(pixels, 269, 380, RED) && has(pixels, 900, 1_500, WHITE)).toBe(true);
  });

  it('that are made smaller and are no JPEG keep their place and colour', () => {
    [BLACK, RED, BLUE].forEach((color, i) => {
      const pixels = look(image(drawn.get(`long picture ${i + 1}`)).jpeg);
      expect(size(pixels)).toEqual([1_344, 233]);
      const box = find(pixels, color) as number[];
      [448 * i + 45, 23, 448 * i + 90, 47].forEach((side, j) => {
        expect(Math.abs((box[j] as number) - side), `${i}`).toBeLessThanOrEqual(2);
      });
    });
  });

  it('of 60 megapixels is picture_too_large', () => {
    expect(code(drawn.get('60 megapixels'))).toBe('picture_too_large');
    expect(code(drawn.get('60 megapixels in secret'))).toBe('corrupt');
  });

  it('that cannot be decoded is no white page', () => {
    expect(code(drawn.get('a picture that is none'))).toBe('corrupt');
    // The rest of a page is drawn.
    const pixels = look(image(drawn.get('one beside a blue shape')).jpeg);
    expect(has(pixels, 250, 75, BLUE) && has(pixels, 50, 75, WHITE)).toBe(true);
  });
});

describe('a photo', () => {
  const cornerIs = (pixels: Pixels, name: string, color: Rgb) =>
    has(
      pixels,
      name.includes('left') ? 20 : pixels.width - 20,
      name.includes('top') ? 20 : pixels.height - 20,
      color,
    );

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('with the turn mark %i stands upright', (mark) => {
    const result = read.get(`mark ${mark}`);
    expect(result).toEqual({
      ok: true,
      document: {
        format: 'image',
        pages: [{ page: 1, kind: 'picture', width: 400, height: 200 }],
        lines: [],
        tables: [],
        attachments: [],
        notices: [],
      },
      resume: null,
    });
    // At most twice as wide as it is.
    const pixels = look(image(drawn.get(`mark ${mark}`)).jpeg);
    expect(size(pixels)).toEqual([800, 400]);
    for (const [name, color] of Object.entries(CORNERS)) {
      expect(cornerIs(pixels, name, color), name).toBe(true);
    }
  });

  it('is turned from there, also one the canvas set upright', () => {
    const pixels = look(image(drawn.get('mark 6 in a WebP')).jpeg);
    expect(size(pixels)).toEqual([400, 800]);
    expect(cornerIs(pixels, 'top right', RED)).toBe(true);
    expect(cornerIs(pixels, 'top left', BLUE)).toBe(true);
    expect(read.get('mark 6 in a WebP')).toMatchObject({
      document: { pages: [{ width: 400, height: 200 }] },
    });
  });

  it('lies on white paper', () => {
    const pixels = look(image(drawn.get('glass')).jpeg);
    expect(has(pixels, 5, 50, BLACK, 5) && has(pixels, 400, 50, WHITE, 5)).toBe(true);
  });

  it('whose header states 60,000 by 60,000 is picture_too_large before it is decoded', () => {
    for (const format of ['jpeg', 'png']) {
      expect(code(read.get(`60,000 by 60,000, ${format}`))).toBe('picture_too_large');
      expect(code(drawn.get(`60,000 by 60,000, ${format}`))).toBe('picture_too_large');
    }
  });

  it.each(Object.entries(GIFS))('%s is told by its frames', (name, [, wanted]) => {
    expect([code(read.get(name)), code(drawn.get(name))]).toEqual([wanted, wanted]);
  });

  it('that comes in passes is drawn when it is whole', () => {
    const pixels = look(image(drawn.get('a JPEG in passes')).jpeg);
    expect(size(pixels)).toEqual([800, 400]);
    expect(has(pixels, 240, 180, BLACK) && has(pixels, 600, 180, WHITE)).toBe(true);
  });

  it.each(Object.keys(CUT))('%s is corrupt', (name) => {
    expect([code(read.get(name)), code(drawn.get(name))]).toEqual(['corrupt', 'corrupt']);
  });

  it('leaves nothing of its hidden data in any output', () => {
    // What the canvas writes into every JPEG: the plain header and its colours.
    const plain = blocksOf(encode(8, 8, []));
    for (const [name, bytes] of Object.entries(secretive)) {
      expect(latin1Of(bytes)).toContain(MARKER);
      expect(JSON.stringify(read.get(`secretive ${name}`))).not.toContain(MARKER);
      const page = image(drawn.get(`secretive ${name}`));
      const outputs = [
        page,
        ...cutBands(page),
        wholeImage(page),
        cropPlace(page, { x0: 0, y0: 0, x1: 1, y1: 1 }),
      ];
      expect(outputs.length).toBeGreaterThan(3);
      for (const { jpeg } of outputs) {
        expect(latin1Of(jpeg)).not.toMatch(/Planted|Exif|adobe|xmp/i);
        expect(blocksOf(jpeg)).toEqual(plain);
      }
    }
  });
});

/** The blocks before the pixels of a JPEG that are neither tables nor sizes. */
function blocksOf(jpeg: Uint8Array): string[] {
  const out: string[] = [];
  for (let at = 2; jpeg[at + 1] !== 0xda; ) {
    const end = at + 2 + (((jpeg[at + 2] as number) << 8) | (jpeg[at + 3] as number));
    const kind = jpeg[at + 1] as number;
    if (kind >= 0xe0) out.push(latin1Of(jpeg.subarray(at, end)));
    at = end;
  }
  return out;
}

describe('bands', () => {
  /** Where each band begins on the page, and its height, in pixels. */
  const rowsOf = (page: PageImage, bands = cutBands(page)) =>
    bands.map(({ toPage, height }) => {
      const { y0, y1 } = toPage({ x0: 0, y0: 0, x1: 1, y1: 1 });
      expect(Math.round((y1 - y0) * page.height)).toBe(height);
      return [Math.round(y0 * page.height), height];
    });

  it('cover A4 upright and across, a receipt and a card, each with 84 of the one before', () => {
    const upright = image(drawn.get('marks 0'));
    expect(rowsOf(upright)).toEqual([
      [0, 896],
      [812, 896],
      [1_624, 278],
    ]);
    expect(rowsOf(image(drawn.get('across')))).toEqual([
      [0, 896],
      [812, 138],
    ]);
    expect(rowsOf(image(drawn.get('card')))).toEqual([[0, 453]]);
    const long = rowsOf(image(drawn.get('receipt')));
    expect(long).toHaveLength(11);
    expect(long).toEqual(long.map((_, i) => [812 * i, i < 10 ? 896 : 741]));
    // The longest page a drawing can have, 100 by 2,700 points.
    const strip = image(drawn.get('strip'));
    const start = performance.now();
    const bands = cutBands(strip);
    const held = Math.round(performance.now() - start);
    console.log(
      `Bands of a page of 100 x 2,700 points: ${bands.length}, the caller held ${held} ms`,
    );
    const all = rowsOf(strip, bands);
    expect(all).toHaveLength(22);
    expect(all).toEqual(all.map((_, i) => [812 * i, i < 21 ? 896 : 228]));
    expect(bands.map(({ id }) => id).slice(0, 2)).toEqual(['1-0-1', '1-0-2']);
    expect(new Set(bands.map(({ id }) => id)).size).toBe(22);
    for (const { jpeg, width, height } of bands) {
      expect(headerSize(jpeg)).toEqual({ width, height });
      expect(Math.ceil(width / 28) * Math.ceil(height / 28)).toBeLessThanOrEqual(1_536);
    }
  });

  it('of a page that ends just at a band leave no rest', () => {
    expect(rowsOf(madeImage(300, 896))).toEqual([[0, 896]]);
    expect(rowsOf(madeImage(300, 897))).toEqual([
      [0, 896],
      [812, 85],
    ]);
  });

  it.each(TURNS)('lead back to the page within 2 pixels, turned by %i', (turn) => {
    const page = image(drawn.get(`marks ${turn}`));
    const [across, down] = turn % 180 === 0 ? [1_344, 1_902] : [950, 1_344];
    const found = new Set<Rgb>();
    for (const band of [...cutBands(page), wholeImage(page)]) {
      const pixels = look(band.jpeg);
      for (const { color, box } of MARKS) {
        const [x0, y0, x1, y1] = find(pixels, color) ?? [0, 0, 0, 0];
        // Cut in two by the end of the band: it is whole in another.
        if (x1 === 0 || (!band.id.endsWith('whole') && (y0 === 0 || y1 === band.height))) continue;
        found.add(color);
        const [w, h] = size(band) as [number, number];
        const place = band.toPage({ x0: x0 / w, y0: y0 / h, x1: x1 / w, y1: y1 / h });
        const right = placeOf(box);
        // A pixel of the whole picture is more than one of the page.
        const near = Math.max(2, (2 * page.width) / band.width);
        for (const side of ['x0', 'x1'] as const) {
          expect(Math.abs(place[side] - right[side]) * across).toBeLessThanOrEqual(near);
        }
        for (const side of ['y0', 'y1'] as const) {
          expect(Math.abs(place[side] - right[side]) * down).toBeLessThanOrEqual(near);
        }
      }
    }
    expect(found.size).toBe(4);
  });

  it('give a place inside of the page for any box', () => {
    const [first] = cutBands(image(drawn.get('marks 90'))) as [Band];
    const boxes = [
      { x0: -3, y0: -1, x1: 9, y1: 2 },
      { x0: 0.9, y0: 0.8, x1: 0.2, y1: 0.1 },
      { x0: Number.NaN, y0: Number.POSITIVE_INFINITY, x1: Number.NEGATIVE_INFINITY, y1: 0.5 },
    ];
    for (const box of boxes) {
      const { x0, y0, x1, y1 } = first.toPage(box);
      expect(0 <= x0 && x0 <= x1 && x1 <= 1 && 0 <= y0 && y0 <= y1 && y1 <= 1).toBe(true);
    }
  });

  it('are not cut out of a picture that is not what it says', () => {
    const page = image(drawn.get('card'));
    const wrong: [PageImage, string][] = [
      [{ ...page, width: 699 }, 'corrupt'],
      [{ ...page, jpeg: encode(700, 453, [], 'png') }, 'corrupt'],
      [{ ...page, jpeg: page.jpeg.subarray(0, 100) }, 'corrupt'],
      // Its header is right, but the rows below would be white paper.
      [{ ...page, jpeg: page.jpeg.subarray(0, page.jpeg.length / 2) }, 'corrupt'],
      [
        { ...page, width: 60_000, height: 60_000, jpeg: stating(page.jpeg, 60_000, 60_000) },
        'picture_too_large',
      ],
    ];
    for (const [one, why] of wrong) {
      for (const cut of [
        cutBands,
        wholeImage,
        (it: PageImage) => cropPlace(it, placeOf([1, 1, 9, 9])),
      ]) {
        expect(() => cut(one)).toThrow(expect.objectContaining({ code: why }));
      }
    }
  });
});

describe('the whole page in one picture', () => {
  const tokens = (width: number, height: number) => Math.ceil(width / 28) * Math.ceil(height / 28);

  it('has at most 1,536 tokens and 1,568 pixels a side, and is no smaller than it must be', () => {
    const pages = [
      image(drawn.get('marks 0')),
      image(drawn.get('across')),
      image(drawn.get('strip')),
      image(drawn.get('very wide')),
      madeImage(3_000, 300),
    ];
    for (const page of pages) {
      const { id, jpeg, width, height } = wholeImage(page);
      expect(id).toBe('1-0-whole');
      expect(headerSize(jpeg)).toEqual({ width, height });
      expect(tokens(width, height)).toBeLessThanOrEqual(1_536);
      expect(Math.max(width, height)).toBeLessThanOrEqual(1_568);
      expect(Math.abs(width / height / (page.width / page.height) - 1)).toBeLessThan(0.05);
      const isWhole = width === page.width;
      const more = 1 + 28 / Math.min(width, height);
      const isFull =
        Math.max(width, height) === 1_568 || tokens(width * more, height * more) > 1_536;
      expect(isWhole || isFull).toBe(true);
    }
    expect(size(wholeImage(image(drawn.get('card'))))).toEqual([700, 453]);
  });
});

describe('a crop', () => {
  it.each(TURNS)('shows the mark at each corner, turned by %i', (turn) => {
    const page = image(drawn.get(`marks ${turn}`));
    for (const { color, box } of MARKS) {
      const exact = look(cropPlace(page, placeOf(box), 0).jpeg);
      const [w, h] = [(box[2] - box[0]) / 595, (box[3] - box[1]) / 842];
      const [width, height] = turn % 180 === 0 ? [w, h] : [h, w];
      expect(Math.abs(exact.width - width * page.width)).toBeLessThanOrEqual(2);
      expect(Math.abs(exact.height - height * page.height)).toBeLessThanOrEqual(2);
      for (const x of [3, exact.width - 4]) {
        for (const y of [3, exact.height - 4]) expect(has(exact, x, y, color)).toBe(true);
      }
      // By default a little of the page around it.
      const around = look(cropPlace(page, placeOf(box)).jpeg);
      expect(around.width).toBeGreaterThan(exact.width + 10);
      expect(has(around, 1, 1, WHITE)).toBe(true);
    }
  });

  it('of a box outside of the page, with swapped sides or without a size is a picture', () => {
    const page = image(drawn.get('marks 270'));
    const of = (box: number[], margin?: number) =>
      size(look(cropPlace(page, placeOf(box), margin).jpeg));
    expect(of([700, 900, 800, 950], 0)).toEqual([1, 1]);
    expect(of([-9, -9, -5, -5], 0)).toEqual([1, 1]);
    expect(of([300, 300, 300, 300], 0)).toEqual([1, 1]);
    expect(of([90, 80, 30, 40])).toEqual(of([30, 40, 90, 80]));
    expect(of([0, 0, 595, 842], 5)).toEqual([1_344, 950]);
    expect(of([Number.NaN, 0, Number.NaN, 0], Number.NaN)).toEqual([1, 1]);
  });
});

describe('the memory of the caller', () => {
  it('is given back after each crop', () => {
    // 44 MB when it is decoded, and nothing here lets the garbage collector run.
    const page = image(drawn.get('strip'));
    const crop = () => cropPlace(page, { x0: 0.1, y0: 0.1, x1: 0.2, y1: 0.101 });
    crop();
    const before = process.memoryUsage().rss;
    for (let i = 0; i < 3; i++) crop();
    expect((process.memoryUsage().rss - before) / 2 ** 20).toBeLessThan(80);
  });
});

describe('the made-up scans, photos and handwritten pages', () => {
  it('are drawn, each page in its size, with ink at the places of their values', () => {
    expect(madeUp).toHaveLength(26);
    for (const { id, pages, sizes, ink } of madeUp) {
      const wanted = pages.map(([width, height]) => [1_344, Math.round((1_344 * height) / width)]);
      expect(sizes, id).toEqual(wanted);
      // One scan and one photo hold no value.
      expect(ink, id).toHaveLength(/^(?:scan-06|photo-08)$/.test(id) ? 0 : 3);
      for (const difference of ink) expect(difference, id).toBeGreaterThan(60);
    }
  });
});

/** The difference between the paper and the ink in a box, which is dark or light: how far the ends
 * of its pixels, a few specks left out, are from most of them. */
function contrast({ width, height, data }: Pixels, { x0, y0, x1, y1 }: Box): number {
  const light: number[] = [];
  for (let y = Math.floor(y0 * height); y < Math.ceil(y1 * height); y++) {
    for (let x = Math.floor(x0 * width); x < Math.ceil(x1 * width); x++) {
      const i = 4 * (y * width + x);
      light.push(((data[i] as number) + (data[i + 1] as number) + (data[i + 2] as number)) / 3);
    }
  }
  light.sort((one, two) => one - two);
  const part = (share: number) => light[Math.floor(share * (light.length - 1))] ?? 0;
  return Math.max(part(0.6) - part(0.02), part(0.98) - part(0.4));
}
