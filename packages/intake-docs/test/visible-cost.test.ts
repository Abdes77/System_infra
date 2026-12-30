// @vitest-environment node
// What telling the hidden text of a PDF page may cost (D8): the memory of a page with many drawings or
// large pictures, and that each part of the work stops when the time for it is over.
import { deflateSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Matrix } from '../src/pdf/glyphs.ts';
import { type OpenPdf, openPdf } from '../src/pdf/open.ts';
import { lookAtPage } from '../src/pdf/runs.ts';
import { Smaller } from '../src/pdf/smaller.ts';
import { readDocument } from '../src/read.ts';
import { type PageOptions, PdfWriter, write } from './pdf-write.ts';
import { watchedRunner } from './watch.ts';

/** docs/DECISIONS.md, "Tests that start an entry": the machine may be slow to start a process. */
const SPAWN_TIMEOUT = 70_000;
/** The clock is not what these pages are about: all of their drawings are made. */
const PATIENT = { maxPageMs: 60_000, maxMs: 60_000 };
/** The mark at which a reading process is ended (src/process/host.ts), in MB. */
const MARK = 471;

type Add = (writer: PdfWriter) => { content: string } & PageOptions;

/** As a caller gets it, from a process with the memory that every reading process has. */
async function read(add: Add, pages: number) {
  const writer = new PdfWriter();
  for (let i = 0; i < pages; i++) {
    const { content, ...options } = add(writer);
    writer.page(content, options);
  }
  const runner = watchedRunner();
  const result = await readDocument({ bytes: writer.bytes(), limits: PATIENT }, runner);
  if (!result.ok) throw new Error(result.code);
  const { lines, notices } = result.document;
  return {
    marked: lines.filter(({ maybeHidden }) => maybeHidden).length,
    ordinary: lines.filter(({ maybeHidden }) => !maybeHidden).length,
    unread: notices.filter(({ code }) => code === 'page_unread').length,
    details: notices.flatMap(({ detail }) => detail ?? []),
    processes: runner.pids.length,
    peak: runner.watched[0]?.peak ?? 0,
  };
}

describe('the memory of a page', () => {
  const SIDE = 1_000;
  const box = [0, 0, SIDE, SIDE];
  /** Words over each other in two corners, so that all of the page is drawn. */
  const HEAP =
    Array.from({ length: 6 }, (_, i) =>
      write('Overlapping', 40 + 4 * i, 40 + 2 * i, `.${i + 1} g`, 24),
    ).join('') +
    write('Far', 900, 960, '.4 g', 24) +
    write('Fax', 901, 961, '.5 g', 24);
  const cuts = (count: number) =>
    Array.from(
      { length: count },
      (_, i) =>
        `q BT /F 60 Tf 7 Tr ${60 + 200 * i} ${200 + 180 * i} Td (CUT) Tj ET .${i + 2} .3 .6 rg 0 0 ${SIDE} ${SIDE} re f Q\n`,
    ).join('');
  const SMALL = `q BT /F 40 Tf 5 Tr 60 600 Td (IOIO) Tj ET ${write('Small words', 60, 605, '0 g', 6)} Q\n`;
  const stencil: Add = (writer) => {
    const picture = writer.stream(
      '/Type /XObject /Subtype /Image /ImageMask true /BitsPerComponent 1 /Width 8 /Height 8',
      new Uint8Array(8).fill(170),
    );
    const content = `q .9 g 900 0 0 900 50 50 cm /P Do Q ${HEAP}${cuts(3)}${SMALL}`;
    return { content, box, resources: `/XObject << /P ${picture} >>` };
  };

  it.each<[string, Add, number]>([
    ['a page with many drawings', () => ({ content: HEAP + cuts(4), box }), 1],
    ['eight of them', () => ({ content: HEAP + cuts(4), box }), 8],
    ['with small words in a cut', () => ({ content: HEAP + cuts(3) + SMALL, box }), 2],
    ['with a stencil all over the page too', stencil, 1],
  ])(
    'is enough: %s',
    async (_title, add, pages) => {
      const { unread, processes, peak } = await read(add, pages);
      expect({ unread, processes }).toEqual({ unread: 0, processes: 1 });
      expect(peak).toBeLessThan(MARK);
    },
    SPAWN_TIMEOUT,
  );

  /** An A4 page that is a scan, with 60 lines of black letters on it. `times`: drawn larger than that. */
  const scan =
    (width: number, height: number, colors: 1 | 3, times = 1): Add =>
    (writer) => {
      const picture = writer.stream(
        `/Type /XObject /Subtype /Image /BitsPerComponent 8 /Width ${width} /Height ${height} ` +
          `/ColorSpace /${colors === 1 ? 'DeviceGray' : 'DeviceRGB'} /Filter /FlateDecode`,
        deflateSync(new Uint8Array(width * height * colors).fill(230), { level: 1 }),
      );
      const words = Array.from({ length: 60 }, (_, i) =>
        write('Printed on a scan', 40, 40 + 12 * i, '0 g', 10),
      );
      const content = `q ${595 * times} 0 0 ${842 * times} 0 0 cm /P Do Q ${words.join('')}`;
      return { content, box: [0, 0, 595, 842], resources: `/XObject << /P ${picture} >>` };
    };

  it.each([
    ['one grey page', 1, scan(3_508, 4_960, 1)],
    ['three grey pages', 3, scan(3_508, 4_960, 1)],
    // Of all pages measured, one in colours of this size with a `/Decode` takes the most: 462 MB of the
    // 471 of the mark. More pixels a page do not fit (design, part 40, section 10.1).
    ['one page in colours, as large as it may be', 1, scan(4_096, 5_800, 3)],
    ['three pages in colours', 3, scan(3_508, 4_960, 3)],
  ] as const)(
    'is enough for the words on a large scan: %s',
    async (_title, pages, add) => {
      const found = await read(add, pages);
      expect(found).toMatchObject({ unread: 0, marked: 0, ordinary: 60 * pages, processes: 1 });
      expect(found.peak).toBeLessThan(MARK);
    },
    SPAWN_TIMEOUT,
  );

  it('is given back before a page is drawn: the pixels it was read with', async () => {
    const writer = new PdfWriter();
    const { content, ...options } = scan(40, 56, 1)(writer);
    const bytes = writer.page(content, options).bytes();
    const pdf = await openPdf(bytes, { maxPages: 1, maxPixels: 10_000 });
    if (typeof pdf === 'string') throw new Error(pdf);
    const page = await pdf.document.getPage(1);
    const kept: number[] = [];
    const render = page.render.bind(page);
    page.render = (how) => {
      kept.push([...(page.objs as Iterable<unknown>)].length);
      return render(how);
    };
    const { runs } = await lookAtPage(pdf, 1);
    await pdf.close();
    expect(runs).toHaveLength(60);
    expect(kept.length).toBeGreaterThan(1);
    expect(kept[0]).toBe(0);
  });

  it('is not needed for a larger scan when the words on it are those of its scanner', async () => {
    // An A4 page at 600 dots an inch, about 35 million pixels, with invisible words.
    const writer = new PdfWriter();
    const { content, ...options } = scan(4_960, 7_016, 1)(writer);
    const bytes = writer.page(content.replace(' Q ', ' Q 3 Tr '), options).bytes();
    const pdf = await openPdf(bytes, { maxPages: 1, maxPixels: 50_000_000 });
    if (typeof pdf === 'string') throw new Error(pdf);
    const render = vi.spyOn(await pdf.document.getPage(1), 'render');
    const fresh = vi.spyOn(pdf, 'withFresh');
    const { runs, doubt, hidden, unsure, kind } = await lookAtPage(pdf, 1);
    await pdf.close();
    expect({ runs, doubt, unsure, kind }).toEqual({
      ...{ runs: [], doubt: undefined, unsure: 0, kind: 'picture' },
    });
    expect(hidden).toBe(60 * 'Printedonascan'.length);
    expect([render.mock.calls.length, fresh.mock.calls.length]).toEqual([0, 0]);
  });

  /** About 7 million pixels, of one bit each. */
  const large: Add = (writer) => {
    const [width, height] = [2_600, 2_600];
    const picture = writer.stream(
      `/Type /XObject /Subtype /Image /ImageMask true /Width ${width} /Height ${height} ` +
        '/BitsPerComponent 1 /Filter /FlateDecode',
      deflateSync(new Uint8Array((width / 8) * height).fill(170)),
    );
    const words = Array.from({ length: 60 }, (_, i) =>
      write('Printed on a scan', 40, 40 + 12 * i, '.9 g', 10),
    );
    const content = `q .9 g 595 0 0 842 0 0 cm /P Do Q ${words.join('')}`;
    return { content, box: [0, 0, 595, 842], resources: `/XObject << /P ${picture} >>` };
  };

  it.each([
    ['decoded, being a stencil', large],
    ['decoded', scan(5_800, 8_200, 1)],
    ['drawn', scan(4_000, 5_600, 1, 10)],
  ])(
    'is not tried with a picture too large to be %s: the page is doubtful, and says why',
    async (_title, add) => {
      const { unread, ordinary, marked, details } = await read(add, 1);
      expect({ unread, ordinary, marked }).toEqual({ unread: 0, ordinary: 0, marked: 60 });
      expect(details).toEqual(['the pictures of the page are too large to check for hidden text']);
    },
    SPAWN_TIMEOUT,
  );
});

describe('a picture drawn with fewer pixels', () => {
  const page = { objs: new Map(), commonObjs: new Map() } as unknown as ConstructorParameters<
    typeof Smaller
  >[0];
  const smaller = new Smaller(page, [[2, 0, 0, 1, 0, 0]], 1);
  const size = { width: 4, height: 2 };
  const dataOf = (picture: object) => (smaller.of(picture) as { data: unknown }).data;

  it('has the mean of those that lie there, in each kind of pixels', () => {
    // Two columns are made of four, and one row of two.
    const bits = Uint8Array.of(0b1100_0000, 0b1000_0000);
    expect(smaller.of({ ...size, kind: 1, data: bits })).toMatchObject({
      ...{ width: 2, height: 1, kind: 3 },
      data: Uint8ClampedArray.of(191, 191, 191, 255, 0, 0, 0, 255),
    });
    const row = [10, 20, 30, 30, 40, 50, 0, 0, 0, 200, 100, 0];
    expect(dataOf({ ...size, kind: 2, data: Uint8Array.from([...row, ...row]) })).toEqual(
      Uint8ClampedArray.of(20, 30, 40, 255, 100, 50, 0, 255),
    );
    // What is not there has no colour.
    const clear = [200, 100, 0, 255, 9, 9, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    expect(dataOf({ ...size, kind: 3, data: Uint8Array.from([...clear, ...clear]) })).toEqual(
      Uint8ClampedArray.of(200, 100, 0, 128, 0, 0, 0, 0),
    );
  });

  it.each<[string, Matrix, number, number]>([
    ['upright', [4, 0, 0, 8, 0, 0], 4, 8],
    ['by 90 degrees', [0, 4, -8, 0, 0, 0], 4, 8],
    ['by about 30 degrees', [6.93, 4, -4, 6.93, 0, 0], 9, 9],
  ])('is as large as it is drawn, turned or not: %s', (_title, place, width, height) => {
    const large = { width: 40, height: 40, kind: 2, data: new Uint8Array(4_800) };
    expect(new Smaller(page, [place], 1).of(large)).toMatchObject({ width, height });
  });

  it('is drawn as it is when its size is not known', () => {
    const large = { width: 40, height: 40, kind: 2, data: new Uint8Array(4_800) };
    const places: Matrix[] = [
      [Number.NaN, 0, 0, 1, 0, 0],
      [2, 0, 0, Number.NaN, 0, 0],
    ];
    expect(new Smaller(page, places, 1).of(large)).toBeNull();
  });

  it('is drawn as it is when that has hardly more', () => {
    expect(smaller.of({ width: 3, height: 1, kind: 2, data: new Uint8Array(9) })).toBeNull();
    expect(smaller.of('not there')).toBeNull();
  });
});

describe('letters on a picture that is drawn with fewer pixels', () => {
  afterEach(() => vi.restoreAllMocks());
  type Words = [text: string, x: number, y: number, color: string][];
  /** A square picture of one grey, with a line of another one pixel wide after every `apart`. */
  const lined = (writer: PdfWriter, side: number, grey: number, line = grey, apart = side) =>
    rowsOf(writer, side, (y) => (y % apart === 0 ? line : grey));
  const rowsOf = (writer: PdfWriter, side: number, greyOf: (row: number) => number) => {
    const rows = Array.from({ length: side }, (_, y) => Buffer.alloc(side, greyOf(y)));
    return writer.stream(
      `/Type /XObject /Subtype /Image /BitsPerComponent 8 /Width ${side} /Height ${side} ` +
        '/ColorSpace /DeviceGray /Filter /FlateDecode',
      deflateSync(Buffer.concat(rows), { level: 1 }),
    );
  };
  async function seen(pictures: (writer: PdfWriter) => string[], content: string) {
    const writer = new PdfWriter();
    const names = pictures(writer).map((picture, i) => `/P${i} ${picture}`);
    const bytes = writer.page(content, { resources: `/XObject << ${names.join(' ')} >>` }).bytes();
    const pdf = await openPdf(bytes, { maxPages: 1, maxPixels: 50_000_000 });
    if (typeof pdf === 'string') throw new Error(pdf);
    const { runs, doubt } = await lookAtPage(pdf, 1);
    await pdf.close();
    expect(doubt).toBeUndefined();
    return runs.map(({ text, maybeHidden }) => (maybeHidden ? `${text}(?)` : text)).sort();
  }
  const wordsOf = (words: Words) =>
    words.map(([text, x, y, color]) => write(text, x, y, color)).join('');
  const LARGE = 'q 380 0 0 180 10 110 cm /P0 Do Q\n';
  const SMALL = 'q 100 0 0 40 40 30 cm /P1 Do Q\n';

  it.each([
    ['the large one first', LARGE + SMALL],
    ['the small one first', SMALL + LARGE],
  ])('is told on a small one beside a large one: %s', async (_title, both) => {
    // The large one is grey with a white band, and the small one nearly white.
    const pictures = (writer: PdfWriter) => [
      rowsOf(writer, 2_400, (y) => (y >= 1_000 && y < 1_200 ? 255 : 128)),
      lined(writer, 1_500, 250),
    ];
    const under = wordsOf([
      ['Below', 50, 34, '0 g'],
      ['Beneath', 50, 150, '0 g'],
    ]);
    const on = wordsOf([
      ['Blank', 50, 58, '1 g'],
      ['Shown', 50, 46, '0 g'],
      ['Alike', 50, 170, '.5 g'],
      ['Band', 50, 204, '1 g'],
      ['Print', 90, 204, '.5 g'],
      ['White', 50, 230, '1 g'],
    ]);
    expect(await seen(pictures, under + both + on)).toEqual(['Print', 'Shown', 'White']);
  });

  it.each([
    ['light', 100, 255],
    ['dark', 235, 0],
  ])(
    'is told where %s lines are finer than the drawing, as on the picture itself',
    async (_title, grey, line) => {
      const colorOf = (value: number) => `${(value / 255).toFixed(3)} g`;
      const pictures = (writer: PdfWriter) => [lined(writer, 2_400, grey, line, 40)];
      const content =
        LARGE +
        wordsOf([
          ['Ground', 50, 150, colorOf(grey)],
          ['Nearly', 50, 200, colorOf(grey + 8)],
          ['Line', 50, 230, colorOf(line)],
          ['Other', 50, 260, colorOf(180)],
        ]);
      const small = await seen(pictures, content);
      expect(small).toEqual(['Line', 'Other']);
      const asItIs = vi.spyOn(Smaller.prototype, 'of').mockReturnValue(null);
      expect(await seen(pictures, content)).toEqual(small);
      expect(asItIs).toHaveBeenCalled();
    },
  );
});

describe('letters on a picture that is turned', () => {
  // Two quarters are grey and two are white.
  const quarters = (writer: PdfWriter) => {
    const side = 2_400;
    const row = (isGrey: boolean) =>
      Buffer.alloc(side, isGrey ? 128 : 255).fill(isGrey ? 255 : 128, side / 2);
    const rows = Array.from({ length: side }, (_, y) => row(y < side / 2));
    return writer.stream(
      `/Type /XObject /Subtype /Image /BitsPerComponent 8 /Width ${side} /Height ${side} ` +
        '/ColorSpace /DeviceGray /Filter /FlateDecode',
      deflateSync(Buffer.concat(rows), { level: 1 }),
    );
  };

  it.each<[string, string, [x: number, y: number][]]>([
    [
      'by 90 degrees',
      '0 180 -380 0 390 110',
      [
        [80, 150],
        [280, 240],
        [280, 150],
        [80, 240],
      ],
    ],
    [
      'by about 30 degrees',
      '173.2 100 -100 173.2 150 15',
      [
        [106, 166],
        [243, 129],
        [156, 79],
        [193, 216],
      ],
    ],
  ])('are told by the part they stand on: %s', async (_title, place, [one, two, three, four]) => {
    const at = (text: string, [x, y]: [number, number] = [0, 0]) => write(text, x, y, '1 g');
    const writer = new PdfWriter();
    const content =
      `${write('Under', ...(one as [number, number]))}q ${place} cm /P Do Q\n` +
      at('One', one) +
      at('Two', two) +
      at('Three', three) +
      at('Four', four);
    const bytes = writer
      .page(content, { resources: `/XObject << /P ${quarters(writer)} >>` })
      .bytes();
    const pdf = await openPdf(bytes, { maxPages: 1, maxPixels: 50_000_000 });
    if (typeof pdf === 'string') throw new Error(pdf);
    const { runs, doubt } = await lookAtPage(pdf, 1);
    await pdf.close();
    expect(doubt).toBeUndefined();
    expect(runs.map(({ text, maybeHidden }) => [text, maybeHidden ?? false]).sort()).toEqual([
      ['One', false],
      ['Two', false],
    ]);
  });
});

describe('the time of a page', () => {
  const opened: OpenPdf[] = [];
  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(opened.splice(0).map((pdf) => pdf.close()));
  });
  async function open(content: string, fonts?: (writer: PdfWriter) => Record<string, string>) {
    const writer = new PdfWriter();
    const own = fonts && { fonts: { F: writer.font(), ...fonts(writer) } };
    const pdf = await openPdf(writer.page(content, own).bytes(), { maxPages: 1, maxPixels: 100 });
    if (typeof pdf === 'string') throw new Error(pdf);
    opened.push(pdf);
    return pdf;
  }
  /** The time is over when it is asked for by this function for the `most`th time, and stays so. */
  function overIn(name: string, most = 1) {
    let [asked, isOver] = [0, false];
    vi.spyOn(performance, 'now').mockImplementation(() => {
      // This function, the clock, whoever wants to know whether it is late, and who asked that.
      const line = new Error().stack?.split('\n').find((one) => one.includes(name));
      if (line && ++asked >= most) isOver = true;
      return isOver ? 1e9 : 0;
    });
  }
  const LATE = 'page too dense to check for hidden text';
  const SEEN = write('Seen', 20, 250);
  const WHITE = write('Quizmark', 100, 100, '1 g');
  const LARGE = write('Quizmark', 0, 60, '1 g', 150);

  it.each<[string, string, string, number?]>([
    ['the outlines of the letters are read', SEEN, 'at outlineOf'],
    ['each letter is looked at', SEEN, 'at hiddenGlyphs'],
    ['the page is drawn', SEEN + WHITE, 'onContinue'],
    ['the drawings are compared', SEEN + LARGE, 'at inTime'],
    ['it is told how a letter is hidden', SEEN + WHITE, 'at hiddenGlyphs', 2],
  ])('is over while %s: all of it is doubtful', async (_title, content, name, most) => {
    const pdf = await open(content);
    // pdf.js asks whether to go on when this clock says that it drew for long.
    let ticks = 0;
    if (name === 'onContinue') vi.spyOn(Date, 'now').mockImplementation(() => (ticks += 1_000));
    overIn(name, most);
    const { runs, doubt } = await lookAtPage(pdf, 1, 1_000);
    expect(doubt).toBe(LATE);
    expect(runs.length).toBeGreaterThan(0);
    expect(runs.every(({ maybeHidden }) => maybeHidden)).toBe(true);
    // What was not looked at then is not taken for known.
    vi.restoreAllMocks();
    const again = await lookAtPage(pdf, 1);
    expect(again.runs.map(({ text, maybeHidden = false }) => [text, maybeHidden])).toEqual([
      ['Seen', false],
    ]);
  });

  it('is over while the glyphs of a Type 3 font are read', async () => {
    const pdf = await open(`${SEEN}BT /T 12 Tf 100 100 Td (AAA) Tj ET`, (writer) => ({
      T: writer.type3({ A: '600 0 0 0 500 700 d1 0 0 500 700 re f' }),
    }));
    // The three letters of `Seen` come first.
    overIn('ink.ts', 4);
    expect((await lookAtPage(pdf, 1, 1_000)).doubt).toBe(LATE);
    vi.restoreAllMocks();
    const { runs, doubt } = await lookAtPage(pdf, 1);
    expect([runs.map(({ text }) => text), doubt]).toEqual([['Seen', 'AAA'], undefined]);
  });
});
