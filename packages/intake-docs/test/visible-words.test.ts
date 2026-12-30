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

  it('is left out on a picture that stands between the operators', async () => {
    const inline =
      'q 300 0 0 60 90 80 cm BI /W 2 /H 2 /BPC 8 /CS /G /D [1 0] ID \xff\xff\xff\xff EI Q\n';
    const make = page(SEEN + inline + write('Quizmark', 100, 100, '0 g'));
    expect((await look(make)).texts).toEqual(['Seen']);
    const white = page(SEEN + inline + write('Quizmark', 100, 100, '1 g'));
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
