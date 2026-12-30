// @vitest-environment node
// More of which text of a page of a PDF a person sees (D8): words of which only a part shows, letters
// on pictures and inside of what other letters cut, thin outlines, and what is said of a doubtful page.
import { afterAll, describe, expect, it } from 'vitest';
import { type OpenPdf, openPdf } from '../src/pdf/open.ts';
import { lookAtPage, pageNotices } from '../src/pdf/runs.ts';
import { readDocument } from '../src/read.ts';
import { keptRunner } from './kept-runner.ts';
import { type PageOptions, PdfWriter, write } from './pdf-write.ts';

const runner = keptRunner();
const opened: OpenPdf[] = [];
afterAll(async () => {
  await runner.close();
  await Promise.all(opened.map((pdf) => pdf.close()));
});

type Make = (writer: PdfWriter) => { content: string } & PageOptions;
const page =
  (content: string, resources: (writer: PdfWriter) => string = () => ''): Make =>
  (writer) => ({ content, resources: resources(writer), fonts: { F: writer.font() } });
const bytesOf = (make: Make): Uint8Array => {
  const writer = new PdfWriter();
  const { content, ...options } = make(writer);
  return writer.page(content, options).bytes();
};

/** As a caller gets it: from a process of its own. */
async function read(make: Make) {
  const result = await readDocument({ bytes: bytesOf(make) }, runner);
  if (!result.ok) throw new Error(result.code);
  const { lines, notices } = result.document;
  const texts = (isMarked: boolean) =>
    lines.filter(({ maybeHidden = false }) => maybeHidden === isMarked).map(({ text }) => text);
  return {
    ordinary: texts(false),
    marked: texts(true),
    codes: notices.map(({ code }) => code).filter((code) => code !== 'pictures_skipped'),
  };
}

async function look(make: Make, lookMs?: number) {
  const pdf = await openPdf(bytesOf(make), { maxPages: 1, maxPixels: 50_000_000 });
  if (typeof pdf === 'string') throw new Error(pdf);
  opened.push(pdf);
  const { why, ...found } = await lookAtPage(pdf, 1, lookMs);
  const texts = found.runs.map(({ text, maybeHidden }) => (maybeHidden ? `${text}(?)` : text));
  return { ...found, texts, why: [...why].map(([{ text }]) => text).join('') };
}

const SEEN = write('Seen', 20, 250);

/** Widths of Helvetica, in parts of its size; every digit is as wide as most small letters. */
const WIDE: Record<string, number> = {
  ' ': 0.278,
  '.': 0.278,
  ',': 0.278,
  '-': 0.333,
  T: 0.611,
  t: 0.278,
  l: 0.222,
  k: 0.5,
  r: 0.333,
  P: 0.667,
  i: 0.222,
};
const SIZE = 12;
/** Where a text of size 12 that begins at 100 has reached after so many of its characters. */
const after = (text: string, count: number) =>
  100 + SIZE * [...text].slice(0, count).reduce((sum, one) => sum + (WIDE[one] ?? 0.556), 0);
/** A white box over characters of it. */
const over = (text: string, from: number, count = 1) =>
  `1 g ${after(text, from)} 97 ${after(text, from + count) - after(text, from)} 12 re f 0 g\n`;
const covered = (text: string, from: number, count = 1) =>
  page(SEEN + write(text, 100, 100) + over(text, from, count));

describe('a word or number of which a part is covered', () => {
  const TOTAL = 'Total 378.00 kr';
  const parts = (operators: string) =>
    page(`${SEEN}BT /F 12 Tf 100 100 Td ${operators} ET ${over(TOTAL, 7)}`);
  /** A stamp that is turned, with a frame around it. */
  const STAMP =
    'q .94 .34 -.34 .94 150 92 cm .8 .1 .1 RG .8 .1 .1 rg 4 w 0 0 90 34 re S BT /F 24 Tf 12 9 Td (PAID) Tj ET Q ';

  it.each<[string, Make, string]>([
    ['a digit in the middle', covered(TOTAL, 7), '378.00'],
    ['its first digit', covered(TOTAL, 6), '378.00'],
    ['its last digit', covered(TOTAL, 11), '378.00'],
    ['two digits', covered(TOTAL, 7, 2), '378.00'],
    ['its point', covered(TOTAL, 9), '378.00'],
    ['its sign', covered('Total -378.00 kr', 6), '-378.00'],
    ['the first group of a number', covered('Total 12 378,00 kr', 6, 2), '12 378,00'],
    ['the last group of a number', covered('Total 12 378 kr', 9, 3), '12 378'],
    ['a letter', covered('Total paid kr', 8), 'paid'],
    ['a digit under the frame of a stamp', page(SEEN + write(TOTAL, 100, 100) + STAMP), '378.00'],
    ['a digit that is shown by itself', parts('(Total 3) Tj (7) Tj (8.00 kr) Tj'), '378.00'],
    ['a digit set a little apart', parts('[(Total 3) -20 (7) 20 (8.00 kr)] TJ'), '378.00'],
    [
      'a digit in a text written out of order',
      page(
        `${SEEN}${write('8.00', after(TOTAL, 8), 100)}${write('7', after(TOTAL, 7), 100)}` +
          `${over(TOTAL, 7)}${write('Total 3', 100, 100)}`,
      ),
      '378.00',
    ],
    [
      'a digit that is neither filled nor outlined',
      page(`${SEEN}q BT /F 12 Tf 100 100 Td (Total 3) Tj 3 Tr (7) Tj 0 Tr (8.00 kr) Tj ET Q`),
      '378.00',
    ],
  ])('is doubtful as a whole: %s', async (_title, make, word) => {
    const { texts, why } = await look(make);
    expect(texts).toContain('Seen');
    expect(texts).toContain(`${word}(?)`);
    // What is left as ordinary text is no part of it.
    for (const text of texts.filter((one) => !one.endsWith('(?)')))
      expect(text).not.toMatch(/[\d.]/);
    expect(why).toBe('');
    const { ordinary, marked, codes } = await read(make);
    expect(ordinary).not.toContainEqual(expect.stringMatching(/\d/));
    expect(marked.join(' ')).toContain(word);
    expect(codes).toEqual(['hidden_unsure']);
  });

  /** The same text once more, in the same place or near it. */
  const copy = (color: string, x = 100, size = SIZE) => write(TOTAL, x, 100, color, size);
  const both = (hidden: string, before = '') =>
    page(SEEN + hidden + write(TOTAL, 100, 100) + before + over(TOTAL, 7));
  const stamped = (hidden: string) => page(SEEN + hidden + write(TOTAL, 100, 100) + STAMP);
  /** Letters of two sizes; the box is over the 5, or over the 7. */
  const RAISED = page(
    `${SEEN}${write('7', 100, 100, '0 g', 20)}${write('50', 111.2, 100, '0 g', 9)}1 g 111.2 98 5 9 re f`,
  );
  const BESIDE_LARGE = page(
    `${SEEN}${write('378.00', 100, 100)}${write('X', 136.7, 100, '0 g', 26)}1 g 106.7 97 6.6 12 re f`,
  );
  /** A number that is longer than its cell, and what the next cell says. */
  const LONG = '10023456';
  const cell = (end: number, next: string, apart = 2) =>
    page(
      `${SEEN}q 100 90 ${end - 100} 30 re W n ${write(LONG, 100, 100)}Q ` +
        (next && write(next, end + apart, 100)),
    );
  const paintedOver = page(
    `${SEEN}${write(LONG, 100, 100)}.9 g 133.4 95 100 20 re f ${write('Next cell', 134.8, 100, '0 g')}`,
  );
  const bold = page(
    `${SEEN}${write(TOTAL, 100, 100)}${write(TOTAL, 100.4, 100)}1 g ${after(TOTAL, 7)} 97 6.9 12 re f`,
  );

  /** The covered digit is drawn right after the letters of the copy. */
  const outOfOrder = page(
    `${SEEN}${copy('3 Tr')}BT /F 12 Tf 3 Tr ${after(TOTAL, 7)} 100 Td (7) Tj ET 0 Tr ` +
      write('Total 3', 100, 100) +
      write('8.00 kr', after(TOTAL, 8), 100),
  );
  /** It goes on where a text ends that is hidden for another reason. */
  const HUNDRED = 'Total 12 378.00 kr';
  const goesOn = page(
    `${SEEN}BT /F 12 Tf 100 100 Td 3 Tr (Total 12 3) Tj 0 Tr (7) Tj ET ${over(HUNDRED, 10)}` +
      write('Total 12 3', 100, 100) +
      write('8.00 kr', after(HUNDRED, 11), 100),
  );

  it.each<[string, Make, string]>([
    ['drawn right after an invisible copy', outOfOrder, '378.00'],
    ['drawn where an invisible text ends', goesOn, '12 378.00'],
    ['over an invisible copy', both(copy('3 Tr')), '378.00'],
    ['over a white copy', both(copy('1 g')), '378.00'],
    ['under a stamp, over an invisible copy', stamped(copy('3 Tr')), '378.00'],
    ['under a stamp, over a white copy', stamped(copy('1 g')), '378.00'],
    ['under an invisible copy', both('', copy('3 Tr')), '378.00'],
    ['over two invisible copies', both(copy('3 Tr') + copy('3 Tr')), '378.00'],
    ['over two white copies', both(copy('1 g') + copy('1 g')), '378.00'],
    ['over a copy a little to the left', both(copy('3 Tr', 98.5)), '378.00'],
    ['over a white copy a little to the right', both(copy('1 g', 101.5)), '378.00'],
    ['over a copy half a digit away', both(copy('3 Tr', 103)), '378.00'],
    ['over a copy that is a little larger', both(copy('1 g', 100, 13)), '378.00'],
    ['between a large and a small digit', RAISED, '750'],
    ['beside a large letter', BESIDE_LARGE, '378.00'],
    ['cut away at the end of a cell', cell(133.4, ''), LONG],
    ['cut away where the next cell begins', cell(133.4, 'Next cell'), '10023'],
    ['cut away before another number', cell(133.4, '77.00'), '10023'],
    ['cut away right where the next text begins', cell(133.4, 'Next cell', 0.5), '10023'],
    ['painted over by the next cell', paintedOver, '10023'],
    ['a sign with a space', covered('- 378.00', 0), '- 378.00'],
    ['a sign behind it', covered('378.00 -', 7), '378.00 -'],
    ['a point between spaced digits', covered('3 7 8 . 5 0', 6), '3 7 8 . 5 0'],
    ['a digit printed twice', bold, '378.00'],
    [
      'a narrow letter like the one beside it',
      page(`${SEEN}BT /F 12 Tf 80 Tz 100 100 Td (All of it) Tj ET 1 g 108.5 97 2.2 12 re f`),
      'All',
    ],
    ['a digit like the one beside it', covered('Total 377.00 kr', 8), '377.00'],
  ])('is doubtful wherever a part of it is left out: %s', async (_title, make, word) => {
    const { runs } = await look(make);
    const doubtful = runs.filter(({ maybeHidden }) => maybeHidden).map(({ text }) => text);
    expect(doubtful.join(' ')).toContain(word);
    for (const { text, maybeHidden } of runs) if (!maybeHidden) expect(text).not.toMatch(/\d/);
    const { ordinary, codes } = await read(make);
    expect(ordinary).toContain('Seen');
    expect(ordinary).not.toContainEqual(expect.stringMatching(/\d/));
    expect(codes).toContain('hidden_unsure');
  });

  it('is doubtful as a whole in text from right to left', async () => {
    const letters = { a: '\u05d0', b: '\u05d1', c: '\u05d2' };
    const make: Make = (writer) => ({
      content: `${write('cba', 100, 100)}${write('cba', 140, 100)}1 g 146.67 97 6.67 12 re f`,
      fonts: { F: writer.font(letters) },
    });
    expect((await look(make)).texts).toEqual(['\u05d0\u05d1\u05d2', '\u05d0\u05d1\u05d2(?)']);
  });

  it('is doubtful as a whole when it is turned', async () => {
    const make = page(
      `${SEEN}q 0 1 -1 0 200 60 cm ${write('Sum 378.00', 0, 0)}1 g 33.4 -3 6.6 12 re f Q`,
    );
    expect((await look(make)).texts).toContain('378.00(?)');
  });

  it.each<[string, Make, string[], string]>([
    ['a whole number', covered(TOTAL, 6, 6), ['Seen', 'Total', 'kr'], '378.00'],
    [
      'another word written over a covered one',
      page(SEEN + write('Paid', 100, 100) + over('Paid', 0, 4) + write('Open', 100, 100)),
      ['Seen', 'Open'],
      'Paid',
    ],
    [
      'a digit written over a covered one',
      page(SEEN + write(TOTAL, 100, 100) + over(TOTAL, 7) + write('9', after(TOTAL, 7), 100)),
      ['Seen', 'Total 398.00 kr'],
      '7',
    ],
    [
      'digits written over covered ones',
      page(
        SEEN + write(TOTAL, 100, 100) + over(TOTAL, 7, 5) + write('90,50', after(TOTAL, 7), 100),
      ),
      ['Seen', 'Total 390,50 kr'],
      '78.0',
    ],
    [
      'a digit written over a covered one, over an invisible copy',
      page(
        SEEN +
          copy('3 Tr') +
          write(TOTAL, 100, 100) +
          over(TOTAL, 7) +
          write('9', after(TOTAL, 7), 100),
      ),
      ['Seen', 'Total 398.00 kr'],
      'Total378.00kr7',
    ],
    [
      'small letters at the end of a word',
      page(SEEN + write('Total', 100, 100) + write('note', 126.7, 100, '3 Tr', 5)),
      ['Seen', 'Total'],
      'note',
    ],
    [
      'words read by a scanner under the words of the page',
      page(
        SEEN + write('Printed words', 100.5, 100, '3 Tr', 12.4) + write('Printed words', 100, 100),
      ),
      ['Seen', 'Printed words'],
      'Printedwords',
    ],
    [
      'a covered text that begins after a space',
      page(
        `${SEEN}.5 g 100 95 250 20 re f 0 g BT /F 12 Tf 100 100 Td (Seller) Tj .53 g ( Quizmark told) Tj 0 g ( Last) Tj ET`,
      ),
      ['Seen', 'Seller', 'Last'],
      'Quizmarktold',
    ],
  ])('leaves the words beside it as they are: %s', async (_title, make, expected, why) => {
    const found = await look(make);
    expect(found.texts).toEqual(expected);
    expect(found).toMatchObject({ why, unsure: 0 });
  });

  // As scanners write what they read, each piece before or after the one a person sees.
  it.each(
    [-2, 0, 2].flatMap((by): [string, number, string[]][] => [
      ['word by word', by, ['Printed', 'Total', '378.00', 'all']],
      ['letter by letter', by, [...'Printed Total 378.00 all']],
    ]),
  )(
    'leaves words as they are that are written twice, once unseen: %s, %i points away',
    async (_title, by, pieces) => {
      const LINE = 'Printed Total 378.00 all';
      for (const isBefore of [true, false]) {
        let [content, from] = [SEEN, 0];
        for (const piece of pieces) {
          from = LINE.indexOf(piece, from);
          const x = after(LINE, from);
          from += piece.length;
          const both = [write(piece, x + by, 100, '3 Tr'), write(piece, x, 100)];
          if (piece !== ' ') content += (isBefore ? both : both.reverse()).join('');
        }
        const { runs, hidden, unsure } = await look(page(content));
        expect({ hidden, unsure }).toEqual({ hidden: 21, unsure: 0 });
        expect(runs.map(({ text }) => text).join(' ')).toBe(`Seen ${LINE}`);
      }
    },
  );

  it('never makes ordinary text of what is hidden', async () => {
    const make = page(
      `${SEEN}.5 g 100 95 250 20 re f 0 g BT /F 12 Tf 100 100 Td (Seller) Tj .53 g (Quizmark told you) Tj ET`,
    );
    const { texts, why } = await look(make);
    expect(texts).toEqual(['Seen', 'SellerQuizmark(?)']);
    expect(why).toBe('toldyou');
  });
});

describe('text on a picture', () => {
  const PLACE = 'q 300 0 0 60 90 80 cm /P Do Q\n';
  const image = (writer: PdfWriter, entries: string, data: number[]) =>
    writer.stream(
      `/Type /XObject /Subtype /Image /BitsPerComponent 8 ${entries}`,
      Uint8Array.from(data),
    );
  const on =
    (content: string, picture: (writer: PdfWriter) => string): Make =>
    (writer) => ({ content: SEEN + content, resources: `/XObject << /P ${picture(writer)} >>` });

  /** Letters that are blocks, half a font size wide, on a grey picture with black dots under them. */
  const DOTTED: Make = (writer) => {
    const [across, down, fine] = [300, 60, 8];
    const pixels = Array<number>(across * down * fine * fine).fill(128);
    for (let i = 0; i < 8 * 4 * 5; i++) {
      const [letter, column, row] = [Math.floor(i / 20), i % 4, Math.floor(i / 4) % 5];
      // From the left and the lower side of the picture, in points.
      const x = 10 + 7.2 * letter + 6 * ((column + 0.5) / 4);
      const y = 20 + 8.4 * ((row + 0.5) / 5);
      pixels[Math.floor((down - y) * fine) * across * fine + Math.floor(x * fine)] = 0;
    }
    const size = `/Width ${across * fine} /Height ${down * fine} /ColorSpace /DeviceGray`;
    return {
      content: `${SEEN}${PLACE}q .53 g BT /T 12 Tf 100 100 Td (AAAAAAAA) Tj ET Q`,
      resources: `/XObject << /P ${image(writer, size, pixels)} >>`,
      fonts: {
        F: writer.font(),
        T: writer.type3({ A: '600 0 0 0 500 700 d1 0 0 500 700 re f' }),
      },
    };
  };

  it.each<[string, Make]>([
    [
      'that lets a part of its ground through',
      // Black, of which a fifth of the white paper is seen: a dark grey.
      on(PLACE + write('Quizmark', 100, 100, '.216 g'), (writer) =>
        writer.picture([0, 0, 0], { mask: writer.mask(200) }),
      ),
    ],
    [
      'whose colours are turned around',
      on(PLACE + write('Quizmark', 100, 100, '0 g'), (writer) =>
        image(writer, '/Width 1 /Height 1 /ColorSpace /DeviceGray /Decode [1 0]', [255]),
      ),
    ],
    ['that has other colours only here and there', DOTTED],
  ])('is left out when it does not show: %s', async (_title, make) => {
    expect(await read(make)).toEqual({ ordinary: ['Seen'], marked: [], codes: ['hidden_text'] });
  });

  it('is left out on every page that has the same picture', async () => {
    const writer = new PdfWriter();
    const turned = image(
      writer,
      '/Width 40 /Height 40 /ColorSpace /DeviceGray /D#65code [1 0]',
      Array(1_600).fill(255),
    );
    const words = (color: string) => SEEN + PLACE + write('Quizmark', 100, 100, color);
    for (const color of ['0 g', '0 g', '0 g', '0 g', '1 g'])
      writer.page(words(color), { resources: `/XObject << /P ${turned} >>` });
    const pdf = await openPdf(writer.bytes(), { maxPages: 9, maxPixels: 50_000_000 });
    if (typeof pdf === 'string') throw new Error(pdf);
    opened.push(pdf);
    const pages: string[] = [];
    for (let number = 1; number <= pdf.pages; number++) {
      const { runs } = await lookAtPage(pdf, number);
      pages.push(runs.map(({ text }) => text).join(' '));
    }
    expect(pages).toEqual(['Seen', 'Seen', 'Seen', 'Seen', 'Seen Quizmark']);
  });

  it('makes the page doubtful when the picture is the mask of another too', async () => {
    const make: Make = (writer) => {
      const size = '/Width 40 /Height 40 /ColorSpace /DeviceGray';
      const both = image(writer, `${size} /Decode [1 0]`, Array(1_600).fill(255));
      const masked = image(writer, `${size} /S#4dask ${both}`, Array(1_600).fill(0));
      return {
        content: `${SEEN}q 9 0 0 9 300 250 cm /M Do Q ${PLACE}${write('Quizmark', 100, 100, '0 g')}`,
        resources: `/XObject << /M ${masked} /P ${both} >>`,
      };
    };
    const { texts, doubt } = await look(make);
    expect(texts).toEqual(['Seen(?)', 'Quizmark(?)']);
    expect(doubt).toBe('it cannot be told whether all letters of the page are seen');
  });

  /** `/D` is short for `/Decode`. */
  const TURNED = '/Width 40 /Height 40 /ColorSpace /DeviceGray /D [1 0]';
  const turnedOf = (writer: PdfWriter, entries = TURNED) =>
    image(writer, entries, Array(1_600).fill(255));
  const inline = (side: number) =>
    `BI /W ${side} /H ${side} /BPC 8 /CS /G /D [1 0] ID ${'\xff'.repeat(side * side)} EI`;
  const tiled = (writer: PdfWriter, content: string, resources = '') =>
    writer.stream(
      '/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 100 100] /XStep 100 ' +
        `/YStep 100 /Resources << ${resources} >>`,
      `q 100 0 0 100 0 0 cm ${content} Q`,
    );
  const FILLED = '/Pattern cs /T scn 90 80 300 60 re f\n';
  const BLACK = write('Quizmark', 100, 100, '0 g');
  const WHITE = write('Quizmark', 100, 100, '1 g');

  it.each<[string, (writer: PdfWriter) => { content: string; resources?: string }]>([
    [
      'a picture',
      (writer) => ({ content: PLACE, resources: `/XObject << /P ${turnedOf(writer)} >>` }),
    ],
    [
      'a picture that gives it in another place',
      (writer) => {
        const picture = turnedOf(writer, TURNED.replace('[1 0]', `% (\n${writer.add('[1 0]')}`));
        return { content: PLACE, resources: `/XObject << /P ${picture} >>` };
      },
    ],
    [
      'a large one between the operators',
      () => ({ content: `q 300 0 0 60 90 80 cm ${inline(120)} Q\n` }),
    ],
    [
      'one that fills a pattern',
      (writer) => {
        const picture = turnedOf(writer, TURNED.replace('/D', '/Decode'));
        const pattern = tiled(writer, '/Q Do', `/XObject << /Q ${picture} >>`);
        return { content: FILLED, resources: `/Pattern << /T ${pattern} >>` };
      },
    ],
  ])('is told by the colours the file gives: %s', async (_title, ground) => {
    const on =
      (words: string): Make =>
      (writer) => {
        const { content, resources } = ground(writer);
        return { content: SEEN + content + words, ...(resources && { resources }) };
      };
    expect((await look(on(BLACK))).texts).toEqual(['Seen']);
    expect((await look(on(WHITE))).texts).toEqual(['Seen', 'Quizmark']);
  });

  it.each<[string, (writer: PdfWriter) => { content: string; resources: string }]>([
    [
      'between the operators of a form',
      (writer) => {
        const form = writer.stream('/Type /XObject /Subtype /Form /BBox [0 0 1 1]', inline(120));
        const content = `${PLACE}q 300 0 0 60 90 160 cm /P Do Q\n`;
        return { content, resources: `/XObject << /P ${form} >>` };
      },
    ],
    [
      'small, between the operators',
      () => ({
        content: [80, 160].map((y) => `q 300 0 0 60 90 ${y} cm ${inline(2)} Q\n`).join(''),
        resources: '',
      }),
    ],
    [
      'in a pattern, between its operators',
      (writer) => ({
        content: FILLED,
        resources: `/Pattern << /T ${tiled(writer, inline(120))} >>`,
      }),
    ],
  ])('makes the page doubtful when the picture is read twice: %s', async (_title, ground) => {
    const { texts, doubt } = await look((writer) => {
      const { content, resources } = ground(writer);
      return { content: SEEN + content + BLACK, resources };
    });
    expect(texts).toEqual(['Seen(?)', 'Quizmark(?)']);
    expect(doubt).toBe('it cannot be told whether all letters of the page are seen');
  });

  it('is told beside a pattern whose picture is read twice', async () => {
    const make: Make = (writer) => ({
      content: `${SEEN}${FILLED}${write('Quizmark', 100, 200, '1 g')}`,
      resources: `/Pattern << /T ${tiled(writer, inline(120))} >>`,
    });
    const { texts, doubt, why } = await look(make);
    expect({ texts, doubt, why }).toEqual({ texts: ['Seen'], doubt: undefined, why: 'Quizmark' });
  });

  describe('with a picture as the mask', () => {
    const TOTAL = write('Total 378.00 kr', 100, 100);
    const OVER = 'q /M gs 1 g 0 0 400 300 re f Q\n';
    const DRAWN = 'q 100 0 0 14 100 96 cm /P Do Q';
    const UNIT = '/BBox [0 0 1 1]';
    /** White on the left and black on the right, or the other way round. */
    const halves = (writer: PdfWriter, isTurned = false) =>
      image(
        writer,
        '/Width 8 /Height 8 /ColorSpace /DeviceGray',
        Array.from({ length: 64 }, (_, i) => (i % 8 < 4 === isTurned ? 0 : 255)),
      );
    const form = (writer: PdfWriter, content: string, resources: string, entries = '') =>
      writer.stream(
        `/Type /XObject /Subtype /Form ${entries || '/BBox [0 0 400 300]'} /Resources << ${resources} >> ` +
          '/Group << /S /Transparency /CS /DeviceGray >>',
        content,
      );
    const maskOf = (group: string, name = 'M') =>
      `/ExtGState << /${name} << /SMask << /S /Luminosity /G ${group} >> >> >>`;
    const drawnBy =
      (content: string, entries?: string, isTurned?: boolean) => (writer: PdfWriter) =>
        maskOf(form(writer, content, `/XObject << /P ${halves(writer, isTurned)} >>`, entries));

    const HALF = ['Seen', '378.00(?)', 'kr'];
    it.each<[string, string, (writer: PdfWriter) => string, string[]]>([
      ['over the text', TOTAL + OVER, drawnBy(DRAWN), HALF],
      ['of the text', `q /M gs ${TOTAL}Q`, drawnBy(DRAWN, '', true), HALF],
      [
        'of one digit',
        `q /M gs ${TOTAL}Q`,
        drawnBy('1 g 0 0 400 300 re f q 13.4 0 0 14 130 96 cm /P Do Q', '', true),
        ['Seen', 'Total', '378.00(?)', 'kr'],
      ],
      [
        'with a matrix of its own',
        TOTAL + OVER,
        drawnBy('/P Do', `${UNIT} /Matrix [100 0 0 14 100 96]`),
        HALF,
      ],
      [
        'in two sizes',
        `${TOTAL}q 100 0 0 14 100 96 cm /M gs 1 g 0 0 1 1 re f Q ` +
          'q 2 0 0 2 300 200 cm /M gs 0 g 0 0 1 1 re f Q',
        drawnBy('/P Do', UNIT),
        HALF,
      ],
      [
        'in another mask',
        TOTAL + OVER,
        (writer) => {
          const inner = form(writer, DRAWN, `/XObject << /P ${halves(writer)} >>`);
          return maskOf(form(writer, '/I gs 1 g 0 0 400 300 re f', maskOf(inner, 'I')));
        },
        HALF,
      ],
    ])('is told by what the mask lets through: %s', async (_title, content, ground, expected) => {
      const make: Make = (writer) => ({ content: SEEN + content, resources: ground(writer) });
      const { texts, doubt } = await look(make);
      expect({ texts, doubt }).toEqual({ texts: expected, doubt: undefined });
    });
  });

  it('is read on what lets a little through, whatever other pictures the file has', async () => {
    const make: Make = (writer) => {
      const [turned, masked] = [
        turnedOf(writer),
        writer.picture([9, 9, 9], { mask: writer.mask(9) }),
      ];
      const states = '/ExtGState << /Most << /ca .9 >> >>';
      return {
        content: `${SEEN}q 20 0 0 20 300 200 cm /P Do /M Do Q /Most gs .8 g 90 80 300 60 re f 0 g ${BLACK}`,
        resources: `${states} /XObject << /P ${turned} /M ${masked} >>`,
      };
    };
    expect(await look(make)).toMatchObject({ texts: ['Seen', 'Quizmark'], unsure: 0 });
  });

  it('is doubtful, not left out, under a picture of which it is not known what it lets through', async () => {
    const make: Make = (writer) => {
      // Its mask lets all through, and pdf.js has it wrong when it reads it once more.
      const mask = turnedOf(writer);
      const picture = image(
        writer,
        `/Width 40 /Height 40 /ColorSpace /DeviceGray /SMask ${mask}`,
        Array(1_600).fill(0),
      );
      return { content: SEEN + BLACK + PLACE, resources: `/XObject << /P ${picture} >>` };
    };
    const writer = new PdfWriter();
    const { content, ...options } = make(writer);
    const pdf = await openPdf(writer.page(content, options).page(content, options).bytes(), {
      ...{ maxPages: 2, maxPixels: 50_000_000 },
    });
    if (typeof pdf === 'string') throw new Error(pdf);
    opened.push(pdf);
    for (const number of [1, 2]) {
      const { runs, why } = await lookAtPage(pdf, number);
      expect(runs.map(({ text, maybeHidden }) => [text, maybeHidden])).toEqual([
        ['Seen', true],
        ['Quizmark', true],
      ]);
      expect(why.size).toBe(0);
    }
  });

  it('is left out on a picture that stands between the operators', async () => {
    const ground = `q 300 0 0 60 90 80 cm ${inline(2)} Q\n`;
    const make = page(SEEN + ground + BLACK);
    expect((await look(make)).texts).toEqual(['Seen']);
    const white = page(SEEN + ground + WHITE);
    expect((await look(white)).texts).toEqual(['Seen', 'Quizmark']);
  });

  it('is read when it shows, also on a scan', async () => {
    const picture = (writer: PdfWriter) => writer.picture([235, 230, 220]);
    const make = on(PLACE + write('Printed words, 7.50', 100, 100, '0 g'), picture);
    expect(await look(make)).toMatchObject({ texts: ['Seen', 'Printed words, 7.50'], unsure: 0 });
  });
});

describe('text inside of what other letters cut', () => {
  /** `inside` is painted where the words `Invoice 2041` are, which are cut out of the page. */
  const cut = (inside: string, mode = 5) =>
    page(
      `${SEEN}q 0 g BT /F 6 Tf ${mode} Tr 186 229 Td (Invoice 2041) Tj ET\n${inside}` +
        '0.5 1 0.5 rg 183 225.2 39.6 13.8 re f Q\n',
    );
  const small = (mode: string, size = 6) =>
    `q 0.2 g BT /F ${size} Tf ${mode} 189 230 Td (Wbqfjgxp) Tj ET Q\n`;

  it.each<[string, Make]>([
    ['only filled', cut(small('0 Tr'))],
    ['filled, in letters that are filled', cut(small('0 Tr'), 4)],
    ['smaller', cut(small('0 Tr', 4))],
  ])('is left out when it is painted over there: %s', async (_title, make) => {
    const { texts, why } = await look(make);
    expect(texts).toEqual(['Seen', 'Invoice 2041']);
    expect(why).toBe('Wbqfjgxp');
  });

  // Of two texts that both cut in one place it is not known whose outline is seen.
  it.each([5, 4])('makes the page doubtful when it cuts too: mode %i', async (mode) => {
    const { texts, doubt } = await look(cut(small(''), mode));
    expect(texts.every((text) => text.endsWith('(?)'))).toBe(true);
    expect(doubt).toBe('it cannot be told whether all letters of the page are seen');
  });

  /** Red or grey words in what larger ones cut, painted over, `up` points above their baseline. */
  const inner = (mode: number, sizes: [number, number], [on, up]: [number, number], ink: string) =>
    `BT /F ${sizes[0]} Tf ${mode} Tr 186 229 Td (Invoice 2041) Tj ET q ${ink} BT /F ${sizes[1]} Tf ` +
    `0 Tr ${186 + on} ${229 + up} Td (Wbqfjgxp) Tj ET Q 183 225.2 60 13.8 re f Q\n`;
  const IN_WHITE = `q 1 g ${inner(5, [8, 6], [3, 1], '.5 g')}`;

  // In the first drawing some of the letters seem to show.
  it.each<[string, string, string]>([
    ['on white', IN_WHITE, 'Invoice 2041'],
    ['filled', `q 0 g ${inner(4, [7.2, 5.6], [2, 1.5], '1 0 0 rg')}`, 'Invoice 2041'],
    [
      'in two places far apart',
      `${IN_WHITE}q 1 0 0 1 -170 -200 cm ${IN_WHITE}Q `,
      'Invoice 2041 Invoice 2041',
    ],
  ])('is looked at a second time, in a finer drawing: %s', async (_title, content, words) => {
    const { runs, why, unsure } = await look(page(SEEN + content));
    expect(runs.map(({ text }) => text).join(' ')).toBe(`Seen ${words}`);
    expect(why).toBe('Wbqfjgxp'.repeat(words.length > 12 ? 2 : 1));
    expect(unsure).toBe(0);
  });

  it('is read when it is printed twice in a slanted cut', async () => {
    const [WIDTH, HEIGHT, LETTERS] = [430, 160, 6];
    const line = 'Words of the page printed twice '.repeat(9).slice(0, 123);
    let content = `q 5 5 m ${WIDTH - 5} 12 l ${WIDTH - 12} ${HEIGHT - 5} l 12 ${HEIGHT - 12} l h W n\n`;
    for (let y = 30; y < HEIGHT - 30; y += 1.5 * LETTERS)
      content += write(line, 30, y, '0 g', LETTERS) + write(line, 30.2, y - 0.3, '0 g', LETTERS);
    const { hidden, unsure } = await look(() => ({
      content: `${content}Q`,
      box: [0, 0, WIDTH, HEIGHT],
    }));
    expect({ hidden, unsure }).toEqual({ hidden: 0, unsure: 0 });
  });

  it('is read when it shows there', async () => {
    const make = page(
      `${SEEN}q 100 200 m 300 200 l 200 60 l h W n .8 g 90 50 220 160 re f ` +
        `${write('Small words', 170, 180, '0 g', 5)}${write('Larger', 170, 160, '1 g', 14)}Q`,
    );
    expect(await look(make)).toMatchObject({ texts: ['Seen', 'Small words', 'Larger'], unsure: 0 });
  });
});

describe('text drawn with thin lines', () => {
  it.each<[string, string]>([
    ['next to nothing wide', '1 Tr .01 w'],
    ['next to nothing wide, set as a state', '1 Tr /Thin gs'],
    ['filled in white', '2 Tr 1 g .01 w'],
    ['lines with short blanks', '1 Tr .3 w [4 1] 0 d'],
  ])('is read: %s', async (_title, how) => {
    const make = page(
      SEEN + write('Quizmark', 100, 100, how),
      () => '/ExtGState << /Thin << /LW .01 >> >>',
    );
    expect(await read(make)).toEqual({ ordinary: ['Seen', 'Quizmark'], marked: [], codes: [] });
  });

  it.each<[string, string]>([
    ['in white', '1 Tr 1 G .01 w'],
    ['only points of them', '1 Tr .5 w [.05 40] 0 d'],
    ['points far from each other', '1 Tr .5 w [.05 3] 0 d'],
  ])('is left out when it does not show: %s', async (_title, how) => {
    const make = page(SEEN + write('Quizmark', 100, 100, how));
    expect(await read(make)).toEqual({ ordinary: ['Seen'], marked: [], codes: ['hidden_text'] });
  });
});

describe('what is said of a doubtful page', () => {
  const HEAP = Array.from({ length: 20 }, (_, i) =>
    write('Printed', 100 + i / 3, 100 + i / 4, `.${10 + i} g`),
  ).join('');
  const NEARLY = `.5 g 90 95 200 20 re f\n${write('Quizmark', 100, 100, '.53 g')}`;
  const said = async (make: Make, lookMs?: number) => {
    const { texts: _, why: __, ...found } = await look(make, lookMs);
    return pageNotices(1, found).map(({ code, detail }) => [code, detail]);
  };

  it('is why it is so', async () => {
    expect(await said(page(SEEN + HEAP))).toEqual([
      ['hidden_unsure', 'too many letters over each other to tell which are seen'],
    ]);
    expect(await said(page(SEEN + NEARLY), 0)).toEqual([
      ['hidden_unsure', 'page too dense to check for hidden text'],
    ]);
    const titles = Array.from({ length: 9 }, (_, i) => write('Title', 40, 20 + 22 * i, '7 Tr', 20));
    expect(await said(page(SEEN + titles.join('')))).toEqual([
      ['hidden_unsure', 'it cannot be told whether all letters of the page are seen'],
    ]);
    expect(await said(covered('Total 378.00 kr', 7))).toEqual([['hidden_unsure', undefined]]);
  });
});

describe('what a file says of its pictures', () => {
  const opening = async (bytes: Uint8Array) => {
    const pdf = await openPdf(bytes, { maxPages: 1, maxPixels: 100 });
    if (typeof pdf === 'string') throw new Error(pdf);
    opened.push(pdf);
    return pdf;
  };
  const IMAGE = '/Type /XObject /Subtype /Image /Width 1 /Height 1 /BitsPerComponent 8';

  it.each<[string, (writer: PdfWriter) => unknown, boolean]>([
    ['its short name', (writer) => writer.stream(`${IMAGE} /D [1 0]`, 'x'), true],
    ['a string', (writer) => writer.stream(`${IMAGE} /D (10)`, 'x'), true],
    ['the place of one', (writer) => writer.stream(`${IMAGE} /D %\n5 % 0\n0 R`, 'x'), true],
    ['a list with a word in it', (writer) => writer.stream(`${IMAGE} /D [1 0e0]`, 'x'), true],
    ['before a word', (writer) => writer.stream(`${IMAGE} /D [1 0] /X foo`, 'x'), true],
    [
      'before what is no value',
      (writer) => writer.stream(`${IMAGE} /D [1 0] /X >> /Y 1`, 'x'),
      true,
    ],
    [
      'before a list in brackets',
      (writer) => writer.stream(`${IMAGE} /D [1 >> >> 0] /X [[1] 2]`, 'x'),
      true,
    ],
    ['before a comment', (writer) => writer.stream(`${IMAGE} /D [1 0] % >> ) (\n /X 1`, 'x'), true],
    [
      'before a dictionary with data',
      (writer) => writer.add(`<< ${IMAGE} /D [1 0] /X << >>\nstream\n) >>`),
      true,
    ],
    [
      'before a string at the end',
      (writer) => writer.add(`<< ${IMAGE} /D [1 0] /X <0a>>>\nstream\nx\nendstream`),
      true,
    ],
    [
      'with a string and other entries behind it',
      (writer) =>
        writer.stream(`${IMAGE} /D[1 0] /X (endobj \\) >> /Y) /Z << /A <0a> /B true >>`, 'x'),
      true,
    ],
    [
      'with much behind it',
      (writer) => writer.stream(`${IMAGE} /D [1 0] /X (${'long '.repeat(500)})`, 'x'),
      true,
    ],
    ['a number', (writer) => writer.stream(`${IMAGE} /D 1`, 'x'), false],
    ['before what ends the reading', (writer) => writer.stream(`${IMAGE} /D [1 0] )`, 'x'), false],
    ['a place to go to', (writer) => writer.add('<< /S /GoTo /D [1 0 R /Fit] >>'), false],
    [
      'the layers of a file',
      (writer) => writer.add(`<< /OCGs [] /D << /ON [] /Name (${'x'.repeat(900)}) >> >>`),
      false,
    ],
    ['a place among words', (writer) => writer.stream('', '<< /D [1 0 R /Fit] foo >> ID'), false],
    [
      'the name of something else',
      (writer) => writer.stream('', 'q /D gs 1 0 0 1 0 0 cm Q BI ID x EI'),
      false,
    ],
  ])('tells its /Decode: %s', async (_title, add, expected) => {
    const writer = new PdfWriter();
    add(writer);
    expect((await opening(writer.page('').bytes())).hasDecode()).toBe(expected);
  });

  it.each<[string, string, boolean]>([
    ['after a word', 'BI /D [1 0] /X foo ID x EI', true],
    ['after what is no value', 'BI /D [1 0] /X >> ID x EI', true],
    ['in one with others', 'BI /D [1 0] /X /D/Y<0a>/Z(ID)ID x EI', true],
    ['in a list', '<< /D [1 0] /X [ID] >> x', false],
  ])('tells whether it stands between the operators: %s', async (_title, content, expected) => {
    const writer = new PdfWriter();
    writer.stream('', content);
    expect((await opening(writer.page('').bytes())).hasInlineDecode()).toBe(expected);
  });

  /** So many lists among others, none of them a picture's. */
  const listsOf = async (count: number, times = 1) => {
    const writer = new PdfWriter();
    writer.stream('', `<< ${'/D [0] '.repeat(count)}>> x\n`.repeat(times));
    return opening(writer.page('').bytes());
  };

  it('is taken to be there when that costs too much to tell', async () => {
    const few = await listsOf(100);
    expect([few.hasDecode(), few.hasInlineDecode()]).toEqual([false, false]);
    const many = await listsOf(3_000);
    expect([many.hasDecode(), many.hasInlineDecode()]).toEqual([true, true]);
    const names = new PdfWriter();
    names.stream('', `<< ${'/D '.repeat(70_000)}>> x`);
    const other = await opening(names.page('').bytes());
    expect([other.hasDecode(), other.hasInlineDecode()]).toEqual([true, true]);
  });

  it('is told in a moment, however much there is to follow', async () => {
    const pdf = await listsOf(3_000, 100);
    const start = performance.now();
    pdf.hasDecode();
    pdf.hasInlineDecode();
    // It takes a tenth of a second.
    expect(performance.now() - start).toBeLessThan(3_000);
  });

  it('is found wherever it stands in a large file', async () => {
    // The search goes by parts of this many bytes.
    const PART = 1_000_000;
    const bytesWith = (before: number) => {
      const writer = new PdfWriter();
      writer.stream('', 'x'.repeat(before));
      writer.stream(`${IMAGE} /Decode [1 0]`, 'x');
      return writer.page('').bytes();
    };
    const at = Buffer.from(bytesWith(0)).indexOf('/Decode');
    // Five digits more for the length.
    for (const before of [3, 5]) {
      const bytes = bytesWith(PART - at - 5 - before);
      expect(Buffer.from(bytes).indexOf('/Decode')).toBe(PART - before);
      expect((await opening(bytes)).hasDecode()).toBe(true);
    }
  });

  it('is not taken for a longer name that goes on in the next part', async () => {
    const bytesWith = (before: number) => {
      const writer = new PdfWriter();
      writer.stream('', 'x'.repeat(before));
      writer.add('<< /DecodeParms null >>');
      return writer.page('').bytes();
    };
    const at = Buffer.from(bytesWith(0)).indexOf('/DecodeParms');
    // Where a part and what is looked at behind it end.
    const end = 1_000_064 - '/Decode'.length;
    const bytes = bytesWith(end - at - 5);
    expect(Buffer.from(bytes).indexOf('/DecodeParms')).toBe(end);
    expect((await opening(bytes)).hasDecode()).toBe(false);
  });

  it('ends the opening that is made for one page', async () => {
    const pdf = await opening(new PdfWriter().page('').bytes());
    const page = await pdf.withFresh(1, async (own) => own);
    expect((page as unknown as { destroyed: boolean }).destroyed).toBe(true);
    await expect(
      pdf.withFresh(1, async (own) => {
        expect(own).not.toBe(page);
        throw new Error('no more');
      }),
    ).rejects.toThrow('no more');
  });
});
