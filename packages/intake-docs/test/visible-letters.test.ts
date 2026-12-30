// @vitest-environment node
// Which letters of a page of a PDF a person sees, each judged by itself (D8): pages with text that
// nobody sees beside text that everybody does, and pages of everyday forms that are read whole.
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
    [
      'in outlines next to nothing wide',
      page(`${SEEN}${write('Quizmark', 100, 100, '1 Tr .01 w')}`),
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
    const { runs, why, unsure, dense } = await look(make);
    expect(runs.map(({ text }) => text).sort()).toEqual([...expected].sort());
    expect({ why, unsure, dense }).toEqual({ why: '', unsure: 0, dense: undefined });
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
