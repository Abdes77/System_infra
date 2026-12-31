// @vitest-environment node
// Which letters of a page of a PDF a person sees, each judged by itself (D8): pages with text that
// nobody sees beside text that everybody does, and pages of everyday forms that are read whole.
import { afterAll, describe, expect, it } from 'vitest';
import type { FontGlyph, PageFont } from '../src/pdf/glyphs.ts';
import { inkReader } from '../src/pdf/ink.ts';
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

/** The content of a page and what it needs, made with the writer of its file. */
type Make = (writer: PdfWriter) => { content: string } & PageOptions;

const STATES =
  '/ExtGState << /Clear << /ca .02 >> /Half << /ca .5 >> /Ninety << /ca .9 >> /Low << /BM /Multiply >> >>';
const page =
  (content: string, fonts: (writer: PdfWriter) => Record<string, string> = () => ({})): Make =>
  (writer) => ({ content, resources: STATES, fonts: { F: writer.font(), ...fonts(writer) } });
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
  // Pictures of a page are told beside its text.
  const told = notices.filter(({ code }) => code !== 'pictures_skipped');
  return { ordinary: texts(false), marked: texts(true), notices: told };
}

async function look(make: Make) {
  const pdf = await openPdf(bytesOf(make), { maxPages: 1, maxPixels: 50_000_000 });
  if (typeof pdf === 'string') throw new Error(pdf);
  opened.push(pdf);
  const { why, ...found } = await lookAtPage(pdf, 1);
  return { ...found, why: [...why].map(([{ text }]) => text).join('') };
}

const SEEN = write('Seen', 20, 250);
const BAR = '.5 .5 .5 rg 90 95 200 20 re f\n';
/** Nearly in the colour of the bar. */
const NEARLY = write('Quizmark', 100, 100, '.53 g');
const BLACK = write('Quizmark', 100, 100, '0 g');
const hidden = (count: number) => [{ code: 'hidden_text', page: 1, count }];

/** A font `/T` whose one letter `A` is drawn by these operators. */
const drawnBy = (glyph: string, width?: number) => (writer: PdfWriter) => ({
  T: writer.type3({ A: glyph }, { width }),
});
const letters = (text: string, x = 100, y = 100, size = 12) =>
  `BT /T ${size} Tf ${x} ${y} Td (${text}) Tj ET\n`;

type Case = [title: string, make: Make, ordinary: string[], count: number];

describe('text nobody sees beside text everybody sees', () => {
  const lost = (writer: PdfWriter) => ({
    Bad: writer.add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /ToUnicode /Unknown >>'),
  });
  const LOST = 'q 3 Tr BT /Bad 12 Tf 20 150 Td (Total) Tj ET Q\n';
  const PLACES: Case[] = [
    [
      'a line of its own after blanks',
      page(
        `${SEEN}${BAR}${NEARLY}q 0 g BT /F 12 Tf 100 100 Td (${' '.repeat(60)}) Tj /Ninety gs (Printed) Tj ET Q`,
      ),
      ['Seen', 'Printed'],
      8,
    ],
    [
      'a line of its own after raised words',
      page(
        `${SEEN}${BAR}${NEARLY}q 0 g BT /F 12 Tf 100 100 Td 120 Ts (Goods in stock) Tj 0 Ts /Ninety gs (Printed) Tj ET Q`,
      ),
      ['Seen', 'Goods in stock', 'Printed'],
      8,
    ],
    [
      'after text in a font that is damaged',
      page(`${SEEN}${LOST}${BAR}${write('_______', 100, 100, '0 g')}${NEARLY}`, lost),
      ['Seen', '_______'],
      8,
    ],
    [
      'after much text in a font that is damaged',
      page(
        `${SEEN}${LOST.repeat(3)}${BAR}${write('Printed', 220, 100, '0 g')}${NEARLY}${write('Last', 20, 50, '/Half gs')}`,
        lost,
      ),
      ['Seen', 'Printed', 'Last'],
      8,
    ],
  ];

  const AMONG: Case[] = [
    [
      'under a line of low lines',
      page(`${SEEN}${BAR}${write('_______', 100, 100, '0 g /Ninety gs')}${NEARLY}`),
      ['Seen', '_______'],
      8,
    ],
    [
      'under low lines of the same line',
      page(
        `${SEEN}${BAR}q BT /F 12 Tf 100 100 Td .53 g (Quizmark) Tj [4000] TJ 0 g /Ninety gs (_______) Tj ET Q`,
      ),
      ['Seen', '_______'],
      8,
    ],
    [
      'on blocks that are letters',
      page(`${SEEN}q .5 g ${letters('A', 90, 95, 200)}Q${NEARLY}`, drawnBy(blockOf(700, 100))),
      ['Seen', 'A'],
      8,
    ],
    [
      'under blocks that are letters',
      page(`${SEEN}${BLACK}q .5 g ${letters('A', 90, 95, 200)}Q`, drawnBy(blockOf(700, 100))),
      ['Seen', 'A'],
      8,
    ],
    [
      'black on a large black letter',
      page(`${SEEN}${write('I', 60, 60, '0 g', 200)}${write('i', 82, 125, '.05 g')}`),
      ['Seen', 'I'],
      1,
    ],
    [
      'written once more in the colour of its ground',
      page(`${SEEN}${BAR}${BLACK}${write('Quizmark', 100, 100, '.5 g')}`),
      ['Seen'],
      16,
    ],
  ];

  const cutBy = (mode: number) =>
    page(
      `${SEEN}q BT /F 40 Tf ${mode} Tr 90 90 Td (I) Tj ET ${write('Quizmark', 94, 100, '0 Tr 0 g')} Q`,
    );
  const CUT: Case[] = [
    ['beside a letter that cuts and is filled', cutBy(4), ['Seen', 'I'], 8],
    ['beside a letter that cuts and is outlined', cutBy(5), ['Seen', 'I'], 8],
    ['beside a letter that only cuts', cutBy(7), ['Seen'], 9],
    [
      'behind a letter that cuts and says it is a blank',
      page(
        `${SEEN}q BT /B 40 Tf 7 Tr 90 90 Td (I) Tj ET ${write('Quizmark', 250, 100, '0 Tr')} Q`,
        (writer) => ({ B: writer.font({ I: ' ' }) }),
      ),
      ['Seen'],
      8,
    ],
    [
      'in a form that is turned with its box',
      (writer) => {
        const form = writer.stream(
          '/Type /XObject /Subtype /Form /BBox [0 0 100 20] /Matrix [.707 .707 -.707 .707 150 60] ' +
            `/Resources << /Font << /F ${writer.font()} >> >>`,
          'BT /F 12 Tf .707 -.707 .707 .707 0 62 Tm (Quizmark) Tj ET',
        );
        return { content: `${SEEN}/Turned Do`, resources: `/XObject << /Turned ${form} >>` };
      },
      ['Seen'],
      8,
    ],
  ];

  const PARTLY: Case[] = [
    [
      'on a bar that ends just above its feet',
      page(`${SEEN}.5 .5 .5 rg 90 100.6 200 14 re f\n${NEARLY}`),
      ['Seen'],
      8,
    ],
    [
      'under a bar that ends just above its feet',
      page(`${SEEN}${BLACK}0 .4 .4 rg 90 101 200 14 re f\n`),
      ['Seen'],
      8,
    ],
    [
      'in letters far smaller than their font',
      page(`${SEEN}${letters('AAAA')}`, drawnBy('60 0 0 0 60 60 d1 0 0 60 60 re f', 60)),
      ['Seen'],
      4,
    ],
    [
      'in letters of which only two points are drawn',
      page(`${SEEN}${letters('AAAA')}`, drawnBy('600 0 d0 0 0 20 20 re f 500 680 20 20 re f')),
      ['Seen'],
      4,
    ],
    [
      'in letters without an outline',
      page(`${SEEN}BT /E 12 Tf 100 100 Td (        ) Tj ET`, (writer) => ({
        E: writer.font({ ' ': 'Q' }),
      })),
      ['Seen'],
      8,
    ],
  ];

  /** Bars side by side, as far from each other as they are wide. */
  const bars = (step: number) =>
    `0 g ${Array.from({ length: 100 }, (_, i) => `${90 + step * i} 90 ${step / 2} 40 re f`).join(' ')}\n`;
  const ON_BARS: Case[] = [
    [
      'that only cuts, on bars',
      page(`${SEEN}${bars(2)}BT /F 12 Tf 7 Tr 100 100 Td (Quizmark) Tj ET`),
      ['Seen'],
      8,
    ],
    [
      'that only cuts, on wider bars and before a shape elsewhere',
      page(`${SEEN}${bars(3)}q BT /F 16 Tf 7 Tr 100 100 Td (Quizmark) Tj ET 250 200 40 40 re f Q`),
      ['Seen'],
      8,
    ],
    [
      'that cuts, on bars that show through it',
      page(`${SEEN}${bars(2)}q /Clear gs 1 g ${write('Quizmark', 100, 100, '4 Tr')}Q`),
      ['Seen'],
      8,
    ],
    [
      'that cuts and is cut away itself, over a line',
      page(
        `${SEEN}q BT /F 40 Tf 5 Tr 73.7 90 Td (IN) Tj ET ${write('8', 100, 100, '1 g 4 Tr', 7)} Q`,
      ),
      ['Seen', 'IN'],
      1,
    ],
  ];

  const picture =
    (entry: (writer: PdfWriter) => string, content: string): Make =>
    (writer) => ({ content, resources: `/XObject << /P ${entry(writer)} >> ${STATES}` });
  const GREY = write('Quizmark', 100, 100, '.5 g');
  const LATER: Case[] = [
    [
      'beside the point of a thick line',
      page(
        `${SEEN}.5 G 40 w 10 M 90 80 m 190 105 l 90 130 l S\n${write('Quizmark', 212, 101, '.53 g', 8)}`,
      ),
      ['Seen'],
      8,
    ],
    [
      'beside the point of a thick closed line',
      page(
        `${SEEN}q .5 G 30 w 10 M 60 90 m 170 105 l 60 120 l h S Q\n${write('Quizmark', 190, 102, '.53 g', 8)}`,
      ),
      ['Seen'],
      8,
    ],
    [
      'under a picture that lets a little through',
      picture(
        (writer) => writer.picture([0, 0, 0]),
        `${SEEN}${GREY}q /Ninety gs 200 0 0 40 90 85 cm /P Do Q`,
      ),
      ['Seen'],
      8,
    ],
    [
      'under a picture with a mask that lets a little through',
      picture(
        (writer) => writer.picture([0, 0, 0], { mask: writer.mask(230) }),
        `${SEEN}${GREY}q 200 0 0 40 90 85 cm /P Do Q`,
      ),
      ['Seen'],
      8,
    ],
  ];

  it.each([...PLACES, ...AMONG, ...CUT, ...ON_BARS, ...PARTLY, ...LATER])(
    'is left out and told: %s',
    async (_title, make, ordinary, count) => {
      expect(await read(make)).toEqual({ ordinary, marked: [], notices: hidden(count) });
    },
  );
});

/** The operators of a glyph that is a block so high and so far below its line. */
function blockOf(height: number, below: number): string {
  return `1000 0 0 -${below} 1000 ${height} d1 0 -${below} 1000 ${height + below} re f`;
}

describe('a page on which it stays open for one letter', () => {
  /** Many words over each other, each a little beside the last. */
  const HEAP = Array.from({ length: 20 }, (_, i) =>
    write('Printed', 100 + i / 3, 100 + i / 4, `.${10 + i} g`),
  ).join('');
  const missing = (writer: PdfWriter) => ({
    N: writer.add(
      '<< /Type /Font /Subtype /TrueType /BaseFont /NoSuchFont /Encoding /WinAnsiEncoding >>',
    ),
  });
  it.each([
    ['more letters over each other than can be told apart', page(SEEN + HEAP)],
    [
      'more texts that cut than are looked at one by one',
      page(
        SEEN +
          Array.from({ length: 9 }, (_, i) => write('Title', 40, 20 + 22 * i, '7 Tr', 20)).join(''),
      ),
    ],
    [
      'a letter that cuts under another',
      page(
        `${SEEN}${BAR}q ${write('Quizmark', 100, 100, '4 Tr 0 g')}Q ${write('Quizmark', 100, 100, '.5 g')}`,
      ),
    ],
    [
      'letters that cut in a font that is not in the file',
      page(`${SEEN}q BT /N 40 Tf 7 Tr 90 90 Td (I) Tj ET ${BLACK} Q`, missing),
    ],
  ])('is doubtful as a whole: %s', async (_title, make) => {
    const { ordinary, marked, notices } = await read(make);
    expect(ordinary).toEqual([]);
    expect(marked[0]).toBe('Seen');
    expect(notices).toContainEqual(expect.objectContaining({ code: 'hidden_unsure', page: 1 }));
  });

  it('is so when drawing finds other text than the walk', async () => {
    const pdf = await openPdf(bytesOf(page(SEEN + BAR + NEARLY)), { maxPages: 1, maxPixels: 100 });
    if (typeof pdf === 'string') throw new Error(pdf);
    opened.push(pdf);
    const own = await pdf.document.getPage(1);
    const getOperatorList = own.getOperatorList.bind(own);
    const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    own.getOperatorList = async (options) => {
      const list = await getOperatorList(options);
      // Without its first text.
      const at = list.fnArray.indexOf(OPS.showText);
      const without = <T>(all: T[]) => all.filter((_, i) => i !== at);
      return { ...list, fnArray: without(list.fnArray), argsArray: without(list.argsArray) };
    };
    const found = await lookAtPage(pdf, 1);
    expect(found.runs.map(({ maybeHidden }) => maybeHidden)).toEqual([true]);
    expect(pageNotices(1, found)).toEqual([
      expect.objectContaining({ code: 'hidden_unsure', count: 8 }),
    ]);
  });
});

describe('everyday pages', () => {
  const rows = Array.from({ length: 12 }, (_, i) => `Row ${i} of goods, hose 25 m, 7.50`);
  const TABLE = rows.map((row, i) => write(row, 40, 200 - 15 * i, '0 g')).join('');
  const greys = rows
    .map((_, i) => `${i % 2 ? '.9' : '.75'} g 36 ${196 - 15 * i} 300 15 re f\n`)
    .join('');
  const frames = rows.map((_, i) => `36 ${196 - 15 * i} 300 15 re S\n`).join('');
  const turned = (how: string) => `q ${how} BT /F 80 Tf .7 .7 -.7 .7 90 40 Tm (DRAFT) Tj ET Q\n`;
  const bold = (by: number, how = '') =>
    write('Bold total', 100, 100, how) + write('Bold total', 100 + by, 100, how);
  const block = drawnBy(blockOf(700, 100));

  it.each<[string, Make, string[]]>([
    [
      'underlined and struck words',
      page(
        `${write('Typing jumpy words', 50, 199)}50 197 110 .8 re f\n` +
          `${write('Lined', 50, 150)}1 w 50 148.5 m 80 148.5 l S\n` +
          `${write('Struck words', 50, 99)}50 102.5 70 .8 re f\n`,
      ),
      ['Typing jumpy words', 'Lined', 'Struck words'],
    ],
    [
      'a white title on a dark bar, and a marked word',
      page(
        `0 g 40 195 300 16 re f\n${write('Head of a table', 50, 199, '1 g')}` +
          `1 1 0 rg 48 96 90 13 re f\n${write('Marked words', 50, 99, '0 g')}`,
      ),
      ['Head of a table', 'Marked words'],
    ],
    ['a table with grey rows', page(greys + TABLE), rows],
    ['a table with frames', page(`${TABLE}.5 w ${frames}`), rows],
    ['a table in rows of nearly one colour', page(`${greys}${TABLE}${frames}`), rows],
    ['bold by printing twice', page(bold(0.3)), ['Bold total']],
    ['printed twice in one place', page(bold(0)), ['Bold total']],
    ['white and bold by printing twice', page(BAR + bold(0.4, '1 g')), ['Bold total']],
    [
      'a title with a shadow',
      page(write('Shadow', 101, 99, '.6 g', 20) + write('Shadow', 100, 100, '0 g', 20)),
      ['Shadow'],
    ],
    [
      'outlined letters',
      page(
        write('Outline', 60, 200, '1 Tr .3 w', 24) +
          write('White', 60, 140, '2 Tr 1 g .8 w', 40) +
          write('Dark', 60, 80, '2 Tr 0 g 1 G .8 w', 40),
      ),
      ['Outline', 'White', 'Dark'],
    ],
    [
      'a title that is filled through its letters',
      page(
        'q BT /F 40 Tf 7 Tr 60 150 Td (TITLE) Tj ET .8 .2 .2 rg 0 0 400 300 re f Q\n' +
          'q BT /F 40 Tf 5 Tr 1 w 60 60 Td (OTHER) Tj ET .2 .2 .8 rg 0 0 400 300 re f Q',
      ),
      ['TITLE', 'OTHER'],
    ],
    [
      'words half let through in the middle of a line',
      page(
        'q BT /F 12 Tf 60 100 Td (Before ) Tj /Half gs (between ) Tj /Ninety gs (after) Tj ET Q',
      ),
      ['Before between after'],
    ],
    [
      'white words on letters that are blocks',
      page(`q .3 g ${letters('A', 90, 95, 200)}Q${write('Printed', 100, 100, '1 g')}`, (writer) =>
        block(writer),
      ),
      ['A', 'Printed'],
    ],
    [
      'small print on a bar',
      page(
        `${BAR}${write('Net 1.5 %, i l j.', 100, 98, '0 g', 3)}` +
          `${write('Net 2.5 %, i l j.', 100, 105, '1 g', 2.2)}`,
      ),
      ['Net 1.5 %, i l j.', 'Net 2.5 %, i l j.'],
    ],
    [
      'a font that is not in the file',
      page('BT /N 12 Tf 60 100 Td (Unknown font, 7.50) Tj ET', (writer) => ({
        N: writer.add(
          '<< /Type /Font /Subtype /TrueType /BaseFont /NoSuchFont /Encoding /WinAnsiEncoding >>',
        ),
      })),
      ['Unknown font, 7.50'],
    ],
    [
      'letters slanted, turned and squeezed',
      page(
        'BT /F 12 Tf 1 0 .3 1 60 100 Tm (Slanted) Tj ET\n' +
          'BT /F -12 Tf -1 0 0 -1 60 130 Tm (Negative) Tj ET\n' +
          'BT /F 12 Tf 60 Tz 60 160 Td (Squeezed) Tj ET',
      ),
      ['Squeezed', 'Negative', 'Slanted'],
    ],
  ])('is read whole: %s', async (_title, make, expected) => {
    const { runs, why, unsure, doubt } = await look(make);
    expect(runs.map(({ text }) => text).sort()).toEqual([...expected].sort());
    expect({ why, unsure, doubt }).toEqual({ why: '', unsure: 0, doubt: undefined });
  });

  it.each([
    ['under', turned('.85 g') + TABLE],
    ['over', TABLE + turned('.8 g /Half gs')],
  ])('is read whole: a table with a large word %s it', async (_title, content) => {
    const { runs, why, unsure } = await look(page(content));
    const level = runs.filter(({ height }) => height < 20).map(({ text }) => text);
    expect(level).toEqual(rows);
    const large = runs.filter(({ height }) => height > 20).map(({ text }) => text);
    expect(large.join('')).toBe('DRAFT');
    expect({ why, unsure }).toEqual({ why: '', unsure: 0 });
  });
});

describe('letters whose box does not say where they paint', () => {
  const VEIL = '/Pale gs 1 g';
  const PALE = '/ExtGState << /Pale << /ca .94 >> /Paler << /ca .95 >> >>';
  const OVER = `q ${VEIL} 95 99 60 9.8 re f Q `;
  /** `LLLL` in a font of the file whose letter has a speck that far above it. */
  const tall =
    (color: string, before: string, after: string, far = 3_700): Make =>
    (writer) => {
      const corners = (x: number, y: number, wide: number, high: number): [number, number][] => [
        [x, y],
        [x + wide, y],
        [x + wide, y + high],
        [x, y + high],
      ];
      const L = [corners(0, 0, 250, 700), corners(0, 0, 550, 250), corners(0, far, 20, 20)];
      const text = `q ${color} BT /O 12 Tf 100 100 Td (LLLL) Tj ET Q `;
      return {
        content: `${SEEN}${before}${text}${after}`,
        box: [0, 0, 400, 500],
        resources: PALE,
        fonts: { F: writer.font(), O: writer.outlines({ L }) },
      };
    };
  /** In a font that no reader has, which says that its letters have no width to speak of. */
  const wide: Make = (writer) => {
    const O = writer.add(
      '<< /Type /Font /Subtype /TrueType /BaseFont /NoSuchFont /FirstChar 32 /LastChar 126 ' +
        `/Widths [${Array(95).fill(1).join(' ')}] /Encoding /WinAnsiEncoding >>`,
    );
    const own = [...'HOSE'].map((one, i) => write(one, 100 + 10 * i, 100, '0 g')).join('');
    const veils = [0, 1, 2, 3].map((i) => `${101.25 + 10 * i} 95 8.75 16 re f `).join('');
    return {
      content: `${SEEN}${own.replaceAll('/F', '/O')}q ${VEIL} ${veils}Q`,
      resources: PALE,
      fonts: { F: writer.font(), O },
    };
  };

  it.each([
    ['tall, under a veil', tall('0 g', '', OVER), ['Seen']],
    ['tall, on their colour', tall('.53 g', '.5 g 95 99 60 9.5 re f ', ''), ['Seen']],
    [
      'very tall and outlined',
      tall('1 Tr .5 w', '', OVER.replace('/Pale', '/Paler'), 25_000),
      ['Seen'],
    ],
    [
      'very tall, filled and outlined',
      tall('2 Tr .5 w', '', OVER.replace('/Pale', '/Paler'), 25_000),
      ['Seen'],
    ],
    // They paint where no letter was thought to be, so nothing is certain of the whole page.
    ['wider than they say', wide, []],
  ])('are not given as ordinary text: %s', async (_title, make, seen) => {
    const { ordinary, notices } = await read(make);
    expect(ordinary).toEqual(seen);
    expect(notices).toHaveLength(1);
  });

  it('are given when nothing hides them', async () => {
    const { ordinary, notices } = await read(tall('0 g', '', ''));
    expect(ordinary.toSorted()).toEqual(['LLLL', 'Seen']);
    expect(notices).toEqual([]);
  });
});

describe('letters among paint that is not known for certain', () => {
  const WORD = write('Quizmark', 100, 100, '0 g');
  /** A font in the file whose `X` has these outlines and says that it is a blank. */
  const blank = (writer: PdfWriter, outlines: [number, number][][]) =>
    writer.outlines({ X: outlines }, { letters: { X: ' ' } });
  const over =
    (outlines: [number, number][][], text: string): Make =>
    (writer) => ({
      content: `${SEEN}${WORD}q ${text} Q`,
      fonts: { F: writer.font(), O: blank(writer, outlines) },
    });
  const square = (x: number, y: number, wide: number, high: number): [number, number][] => [
    [x, y],
    [x + wide, y],
    [x + wide, y + high],
    [x, y + high],
  ];
  const outlined = (mode: number, width: number): Make =>
    page(`${SEEN}q 0 g 1 G ${width} w ${mode} Tr 3 Tc BT /F 12 Tf 100 100 Td (Quizmark) Tj ET Q`);
  const FAR = [square(0, 0, 40, 20), square(32_000, 32_000, 1, 1)];
  const CORNER: [number, number][][] = [
    [
      [0, 0],
      [1_000, 0],
      [1_000, 60],
    ],
  ];
  const FAR_TEXT = 'BT /O 2000 Tf 95 90 Td (X) Tj ET';
  const CORNER_TEXT = 'BT /O 100 Tf 175 107 Td (X) Tj ET';
  const heavy = (color: string, mode: number): Make =>
    page(`${SEEN}q ${color} 0 G 8 w 1 j ${mode} Tr 14 Tc BT /F 12 Tf 60 100 Td (Quizmark) Tj ET Q`);
  /** Every letter has a speck far from it, so that little of its box lies on another. */
  const blots: Make = (writer) => {
    const own = [square(0, 0, 250, 700), square(0, 0, 550, 250), square(0, 4_200, 20, 20)];
    const letters = Object.fromEntries([...'Quizmark'].map((one) => [one, own]));
    const over = [square(0, -20, 560, 760), square(0, -3_600, 20, 20)];
    const text = (what: string) => `BT /O 12 Tf 100 100 Td (${what}) Tj ET `;
    return {
      content: `${SEEN}0 g ${text('Quizmark')}${text('XXXXXXXX')}`,
      fonts: {
        F: writer.font(),
        O: writer.outlines({ ...letters, X: over }, { letters: { X: '-' } }),
      },
    };
  };
  /** Of a font that is not in the file: its letter is taller than any guess. */
  const block: Make = (writer) => ({
    content: `${SEEN}${WORD}q 1 g BT /M 160 Tf 90 -24 Td (M) Tj ET Q`,
    fonts: {
      F: writer.font(),
      M: writer.add(
        '<< /Type /Font /Subtype /TrueType /BaseFont /NoSuchFont /FirstChar 77 /LastChar 77 ' +
          '/Widths [1000] /Encoding << /Type /Encoding /Differences [77 /block] >> ' +
          `/ToUnicode ${writer.toUnicode({ M: ' ' })} >>`,
      ),
    },
  });

  it.each<[string, Make]>([
    ['filled and outlined', outlined(2, 1.6)],
    [
      'filled and outlined, thinner',
      page(`${SEEN}q 0 g 1 G 1 w 2 Tr BT /F 12 Tf 100 100 Td (Quizmark) Tj ET Q`),
    ],
    ['filled and outlined, and cutting', outlined(6, 1.6)],
    ['with ink far away', over(FAR, `1 g ${FAR_TEXT}`)],
    ['with ink far away, outlined too', over(FAR, `1 g 1 G 1 w 2 Tr ${FAR_TEXT}`)],
    ['with a long corner', over(CORNER, `1 G 100 M 24 w 1 Tr ${CORNER_TEXT}`)],
    ['with a long corner, filled too', over(CORNER, `1 g 1 G 100 M 24 w 2 Tr ${CORNER_TEXT}`)],
    ['of no font of the file', block],
    ['with an outline that fills them', heavy('0 g', 2)],
    ['with an outline of another colour that fills them', heavy('.5 g', 2)],
    ['with an outline that fills them, not filled', heavy('0 g', 1)],
    ['under letters of their colour', blots],
  ])('are not given as ordinary text: %s', async (_title, make) => {
    const { ordinary, notices } = await read(make);
    expect(ordinary.join(' ')).not.toMatch(/[Quizmark]{3}/);
    expect(notices).toHaveLength(1);
  });

  it('are given in a font that is not in the file, with their accents', async () => {
    const text = '\\334bersicht \\304nderung \\311tat \\305 \\315';
    const { ordinary, notices } = await read((writer) => ({
      content: `BT /C 12 Tf 40 200 Td (${text}) Tj ET ${write('Seen', 40, 150)}`,
      fonts: {
        F: writer.font(),
        C: writer.add(
          '<< /Type /Font /Subtype /TrueType /BaseFont /Calibri /FirstChar 32 /LastChar 255 ' +
            `/Widths [${Array(224).fill(550).join(' ')}] /Encoding /WinAnsiEncoding >>`,
        ),
      },
    }));
    expect(ordinary).toEqual(['\u00dcbersicht \u00c4nderung \u00c9tat \u00c5 \u00cd', 'Seen']);
    expect(notices).toEqual([]);
  });

  it('are given when they are thin and lie free, though another letter needs a closer look', async () => {
    const make: Make = (writer) => {
      const lines = Array.from({ length: 10 }, (_, i) => {
        const y = 280.3 - 17.37 * i;
        const band = `.91 .93 .96 rg 20 ${(y - 8.75).toFixed(3)} 200 8 re f`;
        return `${band} .53 g BT /O 5 Tf ${(20.13 + 3 * i).toFixed(3)} ${y.toFixed(3)} Td (LLHLL) Tj ET`;
      });
      const thin: [number, number][] = [
        [0, -150],
        [550, -150],
        [550, -100],
        [0, -100],
      ];
      return {
        content: `q .8 g /H gs ${write('Shaded', 20, 20, '.3 g')} Q ${lines.join(' ')}`,
        resources: '/ExtGState << /H << /ca .8 >> >>',
        fonts: {
          F: writer.font(),
          O: writer.outlines(
            { L: [square(0, 0, 250, 700), square(0, 0, 550, 250)], H: [thin] },
            { letters: { H: '_' } },
          ),
        },
      };
    };
    const { ordinary, notices } = await read(make);
    expect(ordinary).toEqual([...Array.from({ length: 10 }, () => 'LL_LL'), 'Shaded']);
    expect(notices).toEqual([]);
  });

  it('are given with a wide outline that leaves them their form', async () => {
    const wide = 'q 0 g 0 G 2 w 1 j 2 Tr 4 Tc BT /F 12 Tf 100 100 Td (Quizmark) Tj ET Q';
    const { ordinary, notices } = await read(page(`${SEEN}${wide}`));
    expect(ordinary.join(' ').replaceAll(' ', '')).toBe('SeenQuizmark');
    expect(notices).toEqual([]);
  });

  it('are given when they are printed bold with an outline of their colour', async () => {
    const bold = 'q 0 g 0 G .3 w 2 Tr BT /F 12 Tf 100 100 Td (Quizmark) Tj ET Q ';
    const { ordinary, notices } = await read(page(`${SEEN}${bold}`));
    expect(ordinary).toEqual(['Seen', 'Quizmark']);
    expect(notices).toEqual([]);
  });
});

describe('letters on a page whose state says less than it seems to', () => {
  const WORD = write('Quizmark', 100, 100, '0 g');
  const HUGE = '9'.repeat(400);
  const MORE =
    '/ExtGState << /Pale << /ca .02 >> /Full << /ca 1 >> /Odd << /ca /None >> >> ' +
    '/Shading << /S << /ShadingType 2 /ColorSpace /DeviceGray /Coords [0 0 400 0] ' +
    '/Extend [true true] /Function << /FunctionType 2 /Domain [0 1] /C0 [1] /C1 [1] /N 1 >> >> >>';
  /** `/T` has one letter `B`, a blank, drawn by `glyph`; `/X` is a form with `inner`. */
  const made =
    (content: string, { glyph = '80 0 d0', unit = 1, inner = '', group = '' } = {}): Make =>
    (writer) => {
      const F = writer.font();
      const form = writer.stream(
        `/Type /XObject /Subtype /Form /BBox [0 0 400 300] /Group << /S /Transparency ${group} >> ` +
          `/Resources << ${MORE} /Font << /F ${F} >> >>`,
        inner,
      );
      return {
        content: `${SEEN}${content}`,
        resources: `${MORE} /XObject << /X ${form} >>`,
        fonts: { F, T: writer.type3({ B: glyph }, { unit, width: 80 }) },
      };
    };
  const drawn = (how: string, y: number) => `${WORD}q ${how} BT /T 1 Tf 95 ${y} Td (B) Tj ET Q`;
  const corner = (how: string) =>
    made(`${WORD}q 1 G ${how} 24 w 275 107 m 175 107 l 275 113 l h S Q`);
  /** Specks all over the letters, too small to be seen each. */
  const specks =
    (color: string, wide: number): Make =>
    (writer) => {
      const all: [number, number][][] = [];
      for (let x = 0; x < 600; x += 50) {
        for (let y = 0; y < 700; y += 50) {
          all.push([
            [x, y],
            [x + wide, y],
            [x + wide, y + wide],
            [x, y + wide],
          ]);
        }
      }
      const glyphs = Object.fromEntries([...'Quizmark'].map((one) => [one, all]));
      return {
        content: `${SEEN}${WORD.replace('/F', '/O').replace('0 g', color)}`,
        fonts: { F: writer.font(), O: writer.outlines(glyphs) },
      };
    };
  /** Of a font pdf.js does not use: it writes the text the letters say in another. */
  const unused: Make = (writer) => ({
    content: `${SEEN}${WORD}q 1 g BT /O 60 Tf 80 90 Td (MMM) Tj ET Q`,
    fonts: {
      F: writer.font(),
      O: writer.outlines({}, { name: 'InvalidPDFjsFont_sans_1', letters: { M: '\u2588' } }),
    },
  });
  /** One letter, of which a box that is turned leaves a line. */
  const turned: Make = (writer) => {
    const glyph = writer.stream('', '100 0 0 0 100 .1 d1 -200 -200 400 400 re f');
    const T = writer.add(
      '<< /Type /Font /Subtype /Type3 /FontBBox [0 0 0 0] /FontMatrix [.01 .01 -.01 .01 0 0] ' +
        `/CharProcs << /g ${glyph} >> /Encoding << /Differences [65 /g] >> /FirstChar 65 ` +
        `/LastChar 65 /Widths [100] /Resources << >> /ToUnicode ${writer.toUnicode({ A: 'Quiz' })} >>`,
    );
    return {
      content: `${SEEN}q 0 g BT /T 12 Tf .7071 .7071 -.7071 .7071 100 100 Tm (A) Tj ET Q`,
      fonts: { F: writer.font(), T },
    };
  };

  it.each<[string, Make]>([
    [
      'lines of a letter as wide as those of the page',
      made(drawn('1 G 60 w', 104), { glyph: '80 0 d0 0 0 m 80 0 l S' }),
    ],
    [
      'a letter that gives back the state of the page',
      made(drawn('1 g', 95), { glyph: '80 0 d0 Q 0 0 80 20 re f', unit: 0.01 }),
    ],
    [
      'a group that gives back the state of the page',
      made('q /Pale gs /X Do Q', { inner: `Q Q /Full gs ${WORD}` }),
    ],
    [
      'a group in shades of grey',
      made('.21 g 90 90 100 30 re f /X Do', {
        inner: WORD.replace('0 g', '1 0 0 rg'),
        group: '/CS /DeviceGray',
      }),
    ],
    ['an opacity that is none', made(`q /Pale gs /Odd gs ${WORD}Q`)],
    ['a width that is none', made(`${WORD}q 1 G 60 w ${HUGE} w 95 104 m 175 104 l S Q`)],
    ['a limit of corners that is none', corner('100 M 0 M')],
    ['a join that is none', corner('100 M 7 j')],
    ['a path that cuts and is left', made(`${WORD}q 300 10 5 5 re W q Q 300 10 5 5 re f /S sh Q`)],
    [
      'a curve that does not say where it begins',
      made(`${WORD}q 1 g 60 90 m 90 -900 l h 60 330 230 330 230 -900 c f Q`),
    ],
    [
      'a curve of a letter that does not say it',
      made(drawn('1 g', 95), {
        glyph: '80 0 d0 -35 -5 m -5 -995 l h -35 235 135 235 135 -995 c f',
      }),
    ],
    [
      'the end of a slanted line',
      made(`${WORD}q 1 G .5 1 -.5 1 122 -420 cm 2 J 1 j 600 w 0 0 m .01 0 l S Q`),
    ],
    [
      'spaces between letters without a size',
      made(
        '.5 g 90 90 80 30 re f q .53 g BT /F 0 Tf 100 100 Td 150 Tc (x) Tj 0 Tc /F 12 Tf (Quizmark) Tj ET Q',
      ),
    ],
    ['ink that is spread too thin', specks('0 g', 7)],
    ['pale ink that is spread thin', specks('.9 g', 22)],
    ['a font that is not used', unused],
    ['a letter cut by a turned box', turned],
  ])('are not given as ordinary text: %s', async (_title, make) => {
    const { ordinary, notices } = await read(make);
    expect(ordinary.join(' ')).not.toMatch(/[Quizmark]{3}/);
    expect(notices).not.toHaveLength(0);
  });

  it.each<[string, Make]>([
    ['a page that gives back a state too many', made(`Q Q ${WORD}Q`)],
    ['a group that gives back a state too many', made('/X Do', { inner: `Q Q ${WORD}` })],
    ['a group in shades of grey', made('/X Do', { inner: WORD, group: '/CS /DeviceGray' })],
    ['a limit of corners that is none', made(`0 M ${WORD}`)],
    [
      'a letter with lines',
      made(`${WORD}${drawn('1 w', 200)}`, { glyph: '80 0 d0 0 0 m 80 0 l S' }),
    ],
  ])('are given when nothing hides them: %s', async (_title, make) => {
    const { ordinary } = await read(make);
    expect(ordinary.toSorted().slice(0, 2)).toEqual(['Quizmark', 'Seen']);
  });
});

describe('letters among numbers that are not taken everywhere as they are', () => {
  const WORD = write('Quizmark', 100, 100, '0 g');
  const VERY = `1${'0'.repeat(39)}`;
  const HUGE = '9'.repeat(400);
  const all = (name: string, content: string): [string, Make][] =>
    [VERY, HUGE].map((far, i) => [`${name}, ${i}`, page(SEEN + content.replaceAll('FAR', far))]);
  const block = (size: number): [number, number][][] => [
    [
      [0, 0],
      [size, 0],
      [size, size],
      [0, size],
    ],
  ];
  const inFont =
    (content: string, fontOf: (writer: PdfWriter) => string): Make =>
    (writer) => ({
      content: SEEN + content,
      fonts: { F: writer.font(), X: fontOf(writer) },
    });
  const stamp =
    (look: string): Make =>
    (writer) => {
      const own = writer.stream(
        `/Type /XObject /Subtype /Form /BBox [0 0 10 10] /Resources << /Font << /F ${writer.font()} >> >>`,
        look,
      );
      const annotation = writer.add(
        `<< /Type /Annot /Subtype /Stamp /F 4 /Rect [300 10 310 20] /AP << /N ${own} >> >>`,
      );
      return { content: SEEN + WORD, entries: `/Annots [${annotation}]` };
    };
  const LARGE = `1${'0'.repeat(25)}`;
  const LITTLE = `.${'0'.repeat(24)}1`;
  const scaled = (by: string) => `${by} 0 0 ${by} 0 0 cm `;

  it.each<[string, Make]>([
    ...all('a shape with such a corner', `${WORD}1 g 90 90 110 30 re FAR 0 m f`),
    ...all('a line with such an end', `${WORD}1 G 30 w 90 105 m 200 105 l FAR 0 m S`),
    ...all('a cut with such a side', `q 0 0 FAR 300 re W n ${WORD} Q`),
    ...[VERY, HUGE].map((far, i): [string, Make] => [
      `a letter with such a shape, ${i}`,
      inFont(`${WORD}1 g BT /X 1 Tf 90 90 Td (B) Tj ET`, (writer) =>
        writer.type3({ B: `1 0 d0 0 0 110 30 re ${far} 0 m f` }, { unit: 1, width: 1 }),
      ),
    ]),
    ['a note that gives back too much', stamp('Q 1 g -9000 -9000 18000 18000 re f')],
    [
      'spaces so wide',
      inFont(
        `${WORD}1 g BT 1 0 0 1 90 60 Tm /X 110 Tf 0 2000 Td [-${HUGE}(X)] TJ (X) Tj ET`,
        (writer) => writer.outlines({ X: block(1_000) }, { letters: { X: ' ' } }),
      ),
    ],
    [
      'places so far away that one is not found again',
      page(
        `${SEEN}${WORD}q 1 0 0 1 1${'0'.repeat(12)} 0 cm 1 0 0 1 -1000000005000 0 cm 1 g ` +
          '90 90 110 30 re f 5090 90 110 30 re f Q',
      ),
    ],
    [
      'sizes that are not found again',
      page(`${SEEN}q ${scaled(LARGE)}${scaled(LARGE)}${scaled(LITTLE)}${scaled(LITTLE)}${WORD} Q`),
    ],
  ])('are not given as ordinary text when nobody sees them: %s', async (_title, make) => {
    const { ordinary, notices } = await read(make);
    expect(ordinary.join(' ')).not.toMatch(/[Quizmark]{3}/);
    expect(notices).not.toHaveLength(0);
  });

  it('are not taken for blanks in a font that is not in the file when they can be a line', async () => {
    const pdf = await openPdf(bytesOf(page(SEEN)), { maxPages: 1, maxPixels: 50_000_000 });
    if (typeof pdf === 'string') throw new Error(pdf);
    opened.push(pdf);
    const inkOf = await inkReader(await pdf.document.getPage(1), () => false);
    const font = { missingFile: true } as PageFont;
    const inkFor = (fontChar: string) => inkOf(font, { fontChar, width: 600 } as FontGlyph)?.box;
    expect([' ', '\u00a0', '\u2009', '\u3000'].map(inkFor)).toEqual([null, null, null, null]);
    expect(inkFor('\u1680')).toMatchObject({ x0: 0, x1: 0.6 });
  });
});
