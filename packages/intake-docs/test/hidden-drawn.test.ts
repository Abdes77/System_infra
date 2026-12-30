// @vitest-environment node
// Whether the drawing of a page shows hidden text (Q40.715, TIMPURS01A). What is right is measured
// apart from what is tested: the same page is written without that text and drawn too, and the pixels
// of the two drawings are compared. Most pages are drawn in here, by the task of the reading process;
// where that process itself is asked, one serves many jobs.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { createCanvas } from '@napi-rs/canvas';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { DOC_LIMITS, type DocLimits } from '../src/limits.ts';
import type { OperatorList } from '../src/pdf/glyphs.ts';
import { HIDDEN_FORMS } from '../src/pdf/visible.ts';
import { cutWith, type DrawCutsInput } from '../src/pictures/draw.ts';
import type { FirstDrawing } from '../src/pictures/hidden.ts';
import { drawHere } from '../src/pictures/page.ts';
import type { HiddenText } from '../src/process/protocol.ts';
import { readDocument } from '../src/read.ts';
import {
  borderDocuments,
  documentBytes,
  type ExpectedDocument,
  madeUpDocuments,
} from '../src/testing/index.ts';
import type { DrawnCuts, Turn } from '../src/types.ts';
import { linesOf, openedPdf } from './hidden-looks.ts';
import { PAGE } from './hidden-modes.ts';
import {
  bar,
  bytesOfPage,
  coveredPage,
  cutByLettersPage,
  cutPicturePage,
  doubtfulPage,
  glyphsPage,
  HIDDEN,
  layerPage,
  lostFontPage,
  type Made,
  type MakePage,
  maskedGroupPage,
  maskedPage,
  opacityPage,
  over,
  patternPage,
  SEEN,
  tiledPage,
  withIt,
  withoutIt,
} from './hidden-pages.ts';
import { keptRunner } from './kept-runner.ts';
import { nodeRunner } from './node-runner.ts';
import { type PageOptions, PdfWriter, write } from './pdf-write.ts';
import { watchedRunner } from './watch.ts';

/** docs/DECISIONS.md, "Tests that start an entry": the machine may be slow to start a process. */
const SPAWN_TIMEOUT = 70_000;

// ---------- drawing in here ----------

type Look = (drawing: FirstDrawing, isLate: () => boolean) => Promise<HiddenText>;
/** Stands between the drawing and the look at it: a test takes the drawing, or changes something. */
const between = vi.hoisted(() => ({
  look: null as ((look: Look, drawing: FirstDrawing, isLate: () => boolean) => unknown) | null,
}));
vi.mock('../src/pictures/hidden.ts', async (load) => {
  const own = await load<typeof import('../src/pictures/hidden.ts')>();
  const hiddenText: Look = (drawing, isLate) =>
    between.look
      ? (between.look(own.hiddenText, drawing, isLate) as Promise<HiddenText>)
      : own.hiddenText(drawing, isLate);
  return { ...own, hiddenText };
});

const pixelsOf = ({ canvas }: Pick<FirstDrawing, 'canvas'>) => {
  const { width, height } = canvas;
  return Buffer.from(canvas.getContext('2d').getImageData(0, 0, width, height).data);
};
interface Asked {
  page?: number;
  width?: number;
  turn?: Turn;
}
interface Seen {
  said: HiddenText;
  pixels: Buffer;
  operators: OperatorList | null;
  /** The page drawn once more with nothing left out is the same. */
  isSteady: boolean;
}
/** The clock is not what most cases are about: they have all the time they need. */
const NO_HURRY = { ...DOC_LIMITS, maxPageMs: 60_000 };

/** Draws a page in this process; `look` may change what the look at it gets. */
async function drawn(
  bytes: Uint8Array,
  { page = 1, width, turn }: Asked = {},
  look: (look: Look, drawing: FirstDrawing, isLate: () => boolean) => Promise<HiddenText> = (
    own,
    ...given
  ) => own(...given),
): Promise<Seen> {
  const seen: Partial<Seen> = {};
  between.look = async (own, drawing, isLate) => {
    seen.pixels = pixelsOf(drawing);
    seen.operators = drawing.operators;
    const again = await drawing.again(
      () => true,
      () => false,
    );
    seen.isSteady = pixelsOf({ canvas: again }).equals(seen.pixels);
    return look(own, drawing, isLate);
  };
  const never = async (): Promise<never> => {
    throw new Error('nothing else is asked for');
  };
  try {
    const outcome = await drawHere(
      {
        ...{ bytes, page, turn, cut: 'none', places: [] },
        ...{ width: width ?? 1_344, limits: NO_HURRY, since: performance.now() },
      },
      {
        ...{ format: never, part: never, attachment: never, page: never, picture: never },
        ...{ cut: never, drawn: async () => {} },
        hidden: async (said) => {
          seen.said = said;
        },
      },
    );
    if (outcome) throw new Error(outcome.code);
  } finally {
    between.look = null;
  }
  return seen as Seen;
}

/** By how many pixels two drawings differ, and by how much of 255 at most. */
function difference(one: Buffer, other: Buffer): { pixels: number; most: number } {
  expect(one.length).toBe(other.length);
  let [pixels, most] = [0, 0];
  for (let i = 0; i < one.length; i += 4) {
    let off = 0;
    for (let j = i; j < i + 3; j++) {
      off = Math.max(off, Math.abs((one[j] as number) - (other[j] as number)));
    }
    if (off > 0) pixels++;
    most = Math.max(most, off);
  }
  return { pixels, most };
}

/** What is said of the page with its hidden text, and what that text changes. */
async function trace(make: MakePage, asked?: Asked) {
  const page = await drawn(bytesOfPage(make(withIt)), asked);
  const bare = await drawn(bytesOfPage(make(withoutIt)), asked);
  expect([page.isSteady, bare.isSteady]).toEqual([true, true]);
  // The page without that text is one with nothing to hide.
  return { said: page.said, bare: bare.said, ...difference(page.pixels, bare.pixels) };
}

// ---------- the forms of D8 ----------

const page =
  (content: (planted: Parameters<MakePage>[0]) => string, options?: PageOptions): MakePage =>
  (planted) => ({ content: SEEN + content(planted), options });
const planted = (content: string, options?: PageOptions) => page((own) => own(content), options);
const GREYS = { resources: '/ExtGState << /None << /ca 0 /CA 0 >> >>' };
/** `H` 60 points high over the lower left corner of the page. */
const LARGE = (x: number, y: number, how = '') => write('H', x, y, how, 60);

/** Letters that cut a black shape, as high as `top`. */
const maskOf = (own: Parameters<MakePage>[0], top: number) =>
  `q BT /F 40 Tf 7 Tr 90 90 Td ${own('(Planted) Tj')} ET 0 g 0 0 400 ${top} re f Q`;

type Form = (typeof HIDDEN_FORMS)[number] | 'doubtful';
const PAGES: [form: Form, name: string, make: MakePage, asked?: Asked][] = [
  ...HIDDEN.map(([form, name, make, options]): (typeof PAGES)[number] => [
    form,
    name,
    page(make, options),
  ]),
  ['layer', 'switched off', layerPage],
  // Without the letters the shape is not cut.
  ['mode', 'a mask that leaves nothing of a shape', page((own) => maskOf(own, 60))],
  ['mode', 'a mask that lets the feet of its letters be seen', page((own) => maskOf(own, 95))],
  ['opacity', 'of the text and of a group', opacityPage],
  ['opacity', 'nothing at all', planted(write('Planted', 100, 100, '/None gs'), GREYS)],
  ['small', 'smaller than any pixel', planted(write('Planted', 100, 100, '', 0.001))],
  ['outside', 'its edge is on the page', planted(LARGE(-35, 100))],
  [
    'outside',
    'its edge is in what is painted on',
    planted(`q 0 0 82 300 re W n ${LARGE(75, 100)} Q`),
  ],
  ['outside', 'cut away by letters', cutByLettersPage],
  ['covered', 'under a picture', coveredPage],
  ['covered', 'under the tiles of a scan', tiledPage],
  [
    'covered',
    'taller than the picture over it',
    (own) => {
      const writer = new PdfWriter();
      const resources = `/XObject << /P ${writer.picture([200, 30, 30])} >>`;
      const content = `${own(write('Planted', 100, 100))}q 200 0 0 4 90 102 cm /P Do Q`;
      return { content, options: { resources }, writer };
    },
  ],
  [
    'unseen',
    'in the colour of the shape under it',
    page((own) => bar('.5 .5 .5') + own(write('Planted', 100, 100, '.5 g'))),
  ],
  [
    'unseen',
    'nearly in the colour of the shape under it',
    page((own) => bar('.5 .5 .5') + own(write('Planted', 100, 100, '.53 g'))),
  ],
  ['unseen', 'under a picture cut to a shape', cutPicturePage],
  ['unseen', 'white by a pattern', patternPage(1)],
  ['unseen', 'nearly white by a pattern', patternPage(0.97)],
  ['unseen', 'by a blend mode and a mask', maskedPage],
  ['unseen', 'in a group behind a mask', maskedGroupPage],
  ['unseen', 'glyphs that say more than they show', glyphsPage],
  ['doubtful', 'a letter that says two words', doubtfulPage],
];

describe('the forms of hidden text', () => {
  const found = new Map<Form, Set<string>>();
  it.each(PAGES)('hidden: %s: %s', async (form, name, make, asked) => {
    const { said, bare, pixels, most } = await trace(make, asked);
    console.log(`Form ${form}, ${name}: ${pixels} pixels by up to ${most}: ${said}`);
    expect({ said, bare }).toEqual({ said: pixels > 0 ? 'some' : 'none', bare: 'none' });
    found.set(form, (found.get(form) ?? new Set()).add(said));
  });

  it('hidden: every form is here with a trace and without one, where it can be', () => {
    const all = Object.fromEntries([...found].map(([form, said]) => [form, [...said].sort()]));
    const both = ['none', 'some'];
    expect(all).toEqual({
      ...Object.fromEntries(HIDDEN_FORMS.map((form) => [form, both])),
      layer: ['none'], // it is not drawn, so it leaves none
      doubtful: ['some'], // what shows nothing is hidden for certain
    });
  });
});

// ---------- what a letter says of itself ----------

/** The letters of `Planted` with another text. */
const saying = (writer: PdfWriter, text: string) =>
  writer.font(Object.fromEntries([...'Planted'].map((letter) => [letter, text])));

describe('letters that say they are blanks', () => {
  const blanks: [string, string][] = [
    ['a space', ' '],
    ['a no-break space', '\u00a0'],
    ['a character of no width', '\u200b'],
    ['a mark of the byte order', '\ufeff'],
  ];
  const lying =
    (text: string, how: string, before = ''): MakePage =>
    (own) => {
      const writer = new PdfWriter();
      const fonts = { F: writer.font(), Lie: saying(writer, text) };
      const lie = own(`q ${how} BT /Lie 12 Tf 100 100 Td (Planted) Tj ET Q\n`);
      return { content: SEEN + before + lie, options: { fonts }, writer };
    };

  it.each(blanks)('hidden: near-white and drawn, they say %s', async (_name, text) => {
    const { said, bare, pixels, most } = await trace(lying(text, '.97 g'));
    expect({ said, bare }).toEqual({ said: 'some', bare: 'none' });
    expect(pixels).toBeGreaterThan(1_000);
    expect(most).toBeLessThan(10);
  });

  it.each(blanks)(
    'hidden: in every other way they are judged as letters too: %s',
    async (_, text) => {
      const nearly = lying(text, '.53 g', bar('.5 .5 .5'));
      expect(await trace(nearly)).toMatchObject({ said: 'some' });
      // Black on white anybody sees them, and in mode 3 nobody does, nor any trace of them.
      expect((await trace(lying(text, '0 g'))).said).toBe('none');
      expect(await trace(lying(text, '3 Tr'))).toMatchObject({ said: 'none', pixels: 0 });
    },
  );

  it('hidden: one that is drawn by a Type 3 font, and one that draws nothing', async () => {
    const ink = '600 0 0 0 500 700 d1 0 0 500 700 re f';
    const type3 =
      (space: string): MakePage =>
      (own) => {
        const writer = new PdfWriter();
        const fonts = { F: writer.font(), T: writer.type3({ A: ink, ' ': space }) };
        const text = (letters: string, how: string, x: number) =>
          `q ${how} BT /T 12 Tf ${x} 100 Td (${letters}) Tj ET Q\n`;
        const content = SEEN + text('A A', '0 g', 50) + own(text('   ', '.97 g', 200));
        return { content, options: { fonts }, writer };
      };
    expect(await trace(type3(ink))).toMatchObject({ said: 'some', bare: 'none' });
    expect(await trace(type3('600 0 d0'))).toMatchObject({ said: 'none', pixels: 0 });
  });

  it('hidden: also what they cut away is found', async () => {
    const make: MakePage = (own) => {
      const writer = new PdfWriter();
      const fonts = { F: writer.font(), Lie: saying(writer, ' ') };
      const cut = 'q BT /Lie 40 Tf 5 Tr 90 90 Td (Planted) Tj ET';
      const content = `${SEEN} ${cut} ${own(write('Cut away', 100, 100, '0 Tr'))} Q`;
      return { content, options: { fonts }, writer };
    };
    expect(await trace(make)).toMatchObject({ said: 'some', bare: 'none' });
  });

  it('hidden: honest spaces have no effect, also those that nobody could see', async () => {
    const text = 'Garden hose 25 m   and other goods';
    const spaces = ' '.repeat(120);
    const content =
      write(text, 20, 100) +
      write(`${text}${spaces}`, 20, 80) + // the last ones stand beside the page
      `q 1 0 0 1 0 0 cm BT /F 12 Tf 20 60 Td [(Rake) -300 ( ) -300 (7,50\\240kr)] TJ ET Q\n` +
      'BT /F 12 Tf 20 40 Td (Spade) Tj 1 g ( ) Tj 0 g (9,00) Tj ET\n';
    const { said, isSteady } = await drawn(bytesOfPage({ content }));
    expect([said, isSteady]).toEqual(['none', true]);
  });
});

// ---------- how little is a trace ----------

const HOW: [string, Asked, PageOptions][] = [
  ['1,344 wide', {}, {}],
  ['200 wide', { width: 200 }, {}],
  ['turned by 90', { turn: 90 }, {}],
  ['with its own /Rotate', {}, { rotate: 90 }],
  ['turned by 180, with its own /Rotate, 200 wide', { turn: 180, width: 200 }, { rotate: 270 }],
];

describe('a trace', () => {
  it('hidden: may be one pixel', async () => {
    // One pixel of the stem of `H` is let through; its middle is not.
    const one = planted(`q 86 110 1 1 re W n ${LARGE(80, 90)} Q`);
    expect(await trace(one, { width: 400 })).toEqual({
      ...{ said: 'some', bare: 'none' },
      ...{ pixels: 1, most: 255 },
    });
  });

  it('hidden: may be one step of colour', async () => {
    const one = planted(write('Planted', 100, 100, '.996 g'));
    const { said, pixels, most } = await trace(one);
    expect([said, most]).toEqual(['some', 1]);
    expect(pixels).toBeGreaterThan(1_000);
  });

  it.each(HOW)(
    'hidden: is found on a page %s, and none where there is none',
    async (_, asked, options) => {
      const faint = await trace(planted(write('Planted', 100, 100, '.95 g'), options), asked);
      expect(faint).toMatchObject({ said: 'some', bare: 'none' });
      expect(faint.pixels).toBeGreaterThan(20);
      const none = await trace(planted(write('Planted', 100, 100, '3 Tr'), options), asked);
      expect(none).toEqual({ said: 'none', bare: 'none', pixels: 0, most: 0 });
    },
  );

  it('hidden: is one of the whole operator, when it also has words that are seen', async () => {
    const writer = new PdfWriter();
    const cut = `q 0 0 130 300 re W n ${write('Seen and planted', 100, 100)} Q`;
    expect((await drawn(bytesOfPage({ content: cut, writer }))).said).toBe('some');
  });

  it('hidden: is found beside other text, first page', async () => {
    const blanks = ' '.repeat(60);
    const line = `q 0 g BT /F 12 Tf 100 100 Td (${blanks}) Tj /Half gs (Printed) Tj ET Q\n`;
    const options = { resources: '/ExtGState << /Half << /ca .9 >> >>' };
    const make = page(
      (own) => bar('.5 .5 .5') + own(write('Planted', 100, 100, '.53 g')) + line,
      options,
    );
    expect(await trace(make)).toMatchObject({ said: 'some', bare: 'none', most: 7 });
  });

  it('hidden: is found beside other text, second page', async () => {
    const make: MakePage = (own) => {
      const made = lostFontPage('3 Tr')(withIt);
      return { ...made, content: made.content + own(write('Planted', 100, 100, '.95 g')) };
    };
    expect(await trace(make)).toMatchObject({ said: 'some', bare: 'none' });
  });
});

// ---------- hidden text beside, on or in other text ----------

const HALF = { resources: '/ExtGState << /Half << /ca .9 >> >>' };
const NEARLY = write('Planted', 100, 100, '.53 g');
const GROUND = bar('.5 .5 .5');
const BLOCKS = 'q .5 g BT /T 20 Tf 90 95 Td (AAAAAAAAA) Tj ET Q ';
/** Beside Helvetica a font `/T` whose one letter is a block. */
const withBlocks =
  (content: (own: Parameters<MakePage>[0]) => string): MakePage =>
  (own) => {
    const writer = new PdfWriter();
    const block = writer.type3({ A: '600 0 0 -200 600 900 d1 0 -200 600 1100 re f' });
    return {
      content: SEEN + content(own),
      options: { fonts: { F: writer.font(), T: block } },
      writer,
    };
  };
const cutBy = (mode: number): MakePage =>
  page(
    (own) =>
      `q BT /F 40 Tf ${mode} Tr 90 90 Td (I) Tj ET ${own(write('Planted', 94, 100, '0 Tr 0 g'))} Q`,
  );
const AMONG: [string, MakePage][] = [
  [
    'under a line of low lines that let a little through',
    page((own) => GROUND + write('_______', 100, 100, '0 g /Half gs') + own(NEARLY), HALF),
  ],
  [
    'the same, written on in one line',
    page(
      (own) =>
        `${GROUND}q BT /F 12 Tf 100 100 Td ${own('.53 g (Planted) Tj [3280] TJ')} 0 g /Half gs (_______) Tj ET Q`,
      HALF,
    ),
  ],
  [
    'black, under the same word',
    page((own) => own(write('Planted', 100, 100, '.95 g')) + write('Planted', 100, 100)),
  ],
  ['cut by a letter that is filled', cutBy(4)],
  ['cut by a letter that is outlined', cutBy(5)],
  ['cut by a letter that is not painted', cutBy(7)],
  ['nearly in the colour of the blocks under it', withBlocks((own) => BLOCKS + own(NEARLY))],
  ['black, under blocks', withBlocks((own) => own(write('Planted', 100, 100)) + BLOCKS)],
  [
    'with its feet beside the bar',
    page((own) => `.5 .5 .5 rg 90 100.6 200 14 re f ${own(NEARLY)}`),
  ],
  [
    'smaller than its font says',
    (own) => {
      const writer = new PdfWriter();
      const small = writer.type3({ A: '60 0 0 0 60 60 d1 0 0 60 60 re f' }, { width: 60 });
      return {
        content: SEEN + own('BT /T 12 Tf 100 100 Td (AAAA) Tj ET'),
        options: { fonts: { F: writer.font(), T: small } },
        writer,
      };
    },
  ],
];

describe('hidden text among other text', () => {
  it.each(AMONG)('hidden: %s', async (_name, make) => {
    const { said, bare, pixels } = await trace(make);
    expect(pixels).toBeGreaterThan(0);
    expect({ said, bare }).toEqual({ said: 'some', bare: 'none' });
  });
});

// ---------- words of which a part is seen ----------

/** `378.00`, of whose second digit so much, in points from its feet, lies under a bar. */
const covered = (high: number, wide = 6.7) =>
  `${SEEN}${write('3', 100, 100)}${write('7', 106.7, 100)}${write('8.00', 113.4, 100)}.2 .4 .8 rg 106.7 99 ${wide} ${high + 1} re f\n`;

describe('a word of which a part is hidden', () => {
  // The picture shows what is left as if it were the whole.
  it.each([
    ['a digit', covered(12), 'unknown'],
    ['a digit, but for its top', covered(6), 'some'],
    ['the whole number', `${covered(12)}99 99 40 13 re f`, 'none'],
    ['no digit', covered(-0.5), 'none'],
  ])('hidden: %s is covered', async (_name, content, said) => {
    expect((await drawn(bytesOfPage({ content }))).said).toBe(said);
  });

  it('hidden: letters of which less than half is seen are a trace', async () => {
    const make = planted(`q 90 98 200 3.5 re W n ${write('Planted', 100, 100)} Q`);
    const { said, bare, pixels } = await trace(make);
    expect({ said, bare }).toEqual({ said: 'some', bare: 'none' });
    expect(pixels).toBeGreaterThan(100);
    // Reading leaves them out.
    const pdf = await openedPdf(bytesOfPage(make(withIt)));
    expect((await linesOf(pdf)).join(' ')).not.toContain('Planted');
    await pdf.close();
  });
});

// ---------- letters on pictures ----------

describe('letters on a picture', () => {
  /** On a picture that is black by its `/Decode`, over the places the tests write at. */
  const onBlack =
    (color: string, more: (writer: PdfWriter, picture: string) => string = () => ''): MakePage =>
    (own) => {
      const writer = new PdfWriter();
      const picture = writer.stream(
        '/Type /XObject /Subtype /Image /BitsPerComponent 8 /Width 40 /Height 40 ' +
          '/ColorSpace /DeviceGray /Decode [1 0]',
        new Uint8Array(1_600).fill(255),
      );
      const resources = `/XObject << /P ${picture} ${more(writer, picture)} >>`;
      const content = `${SEEN}${over}${own(write('Planted', 100, 100, color))}`;
      return { content, options: { resources }, writer };
    };

  it.each([
    ['in its colour', '0 g', 'none'],
    ['nearly in its colour', '.03 g', 'some'],
    ['that anybody sees', '1 g', 'none'],
  ])('hidden: %s', async (_name, color, said) => {
    const found = await trace(onBlack(color));
    expect(found).toMatchObject({ said, bare: 'none' });
    expect(found.pixels > 0).toBe(color !== '0 g');
  });

  it('hidden: that is the mask of another too: unknown', async () => {
    const masked = (writer: PdfWriter, picture: string) =>
      `/M ${writer.picture([0, 0, 0], { mask: picture })}`;
    expect((await trace(onBlack('0 g', masked))).said).toBe('unknown');
  });
});

// ---------- text that anybody sees ----------

/** Pages of which every word is seen, however it is written. */
const PRINTED: [string, () => Made][] = [
  ['twice for bold', () => ({ content: [100, 100.3].map((x) => write('Total', x, 100)).join('') })],
  ['with a shadow', () => ({ content: write('Sale', 101, 99, '.6 g') + write('Sale', 100, 100) })],
  [
    'over a large pale word',
    () => {
      const pale = 'q .85 g BT /F 80 Tf .7 .7 -.7 .7 90 40 Tm (DRAFT) Tj ET Q\n';
      const rows = Array.from({ length: 12 }, (_, i) =>
        write(`Hose ${i}, 7,50 kr`, 90, 40 + 15 * i),
      );
      return { content: pale + rows.join('') };
    },
  ],
  [
    'half transparent in the middle of its line',
    () => ({
      content: 'BT /F 12 Tf 60 100 Td (Before ) Tj /Half gs (between ) Tj /Full gs (after) Tj ET',
      options: { resources: '/ExtGState << /Half << /ca .5 >> /Full << /ca 1 >> >>' },
    }),
  ],
  [
    'slanted, upside down and squeezed',
    () => ({
      content:
        'BT /F 12 Tf 1 0 .3 1 60 100 Tm (Slanted) Tj ET BT /F -12 Tf -1 0 0 -1 60 130 Tm (Turned) Tj ET ' +
        'BT /F 12 Tf 60 Tz 60 160 Td (Squeezed) Tj ET',
    }),
  ],
  [
    'as an outline, thin and bold',
    () => ({
      content: write('MWAV', 60, 100, '2 Tr .4 w') + write('MWAV', 60, 140, '1 Tr .3 w', 24),
    }),
  ],
  ['as a mask that a shape shows through', () => ({ content: maskOf(withIt, 200) })],
  [
    'filled in one colour and outlined in another',
    () => ({
      content: write('Total', 60, 100, '.6 g', 24) + write('Total', 60, 100, '1 Tr .5 w', 24),
    }),
  ],
  ['white on a dark bar', () => ({ content: bar('0 0 0') + write('Head', 100, 99, '1 g') })],
  [
    'small, with thin letters and dots',
    () => ({ content: write('1.5 % i l j . ,', 60, 100, '', 5) }),
  ],
  [
    'in a font that the file does not bring',
    () => {
      const writer = new PdfWriter();
      const own = '/Type /Font /Subtype /TrueType /BaseFont /NoSuchFont /Encoding /WinAnsiEncoding';
      const fonts = { F: writer.font(), Own: writer.add(`<< ${own} >>`) };
      return { content: 'BT /Own 12 Tf 60 100 Td (Hose, 7,50) Tj ET', options: { fonts }, writer };
    },
  ],
];

describe('text that anybody sees', () => {
  it.each(PRINTED)('hidden: none: %s', async (_name, make) => {
    const { said, isSteady } = await drawn(bytesOfPage(make()));
    expect([said, isSteady]).toEqual(['none', true]);
  });

  it('hidden: more words over each other than can be told apart are unknown', async () => {
    const content = Array.from({ length: 12 }, (_, i) => write('Total', 100 + 2 * i, 100)).join('');
    expect((await drawn(bytesOfPage({ content }))).said).toBe('unknown');
  });
});

// ---------- text that stands in something else ----------

describe('text inside of something else', () => {
  const FORM = '/Type /XObject /Subtype /Form /BBox [0 0 400 300]';
  const FAINT = write('Planted', 100, 100, '.95 g');
  const fontsOf = (writer: PdfWriter) => `/Resources << /Font << /F ${writer.font()} >> >>`;

  it('hidden: of a form is found', async () => {
    const make =
      (text: string): MakePage =>
      (own) => {
        const writer = new PdfWriter();
        const form = writer.stream(`${FORM} ${fontsOf(writer)}`, own(text));
        const resources = `/XObject << /G ${form} >>`;
        return { content: `${SEEN} /G Do`, options: { resources }, writer };
      };
    expect(await trace(make(FAINT))).toMatchObject({ said: 'some', bare: 'none' });
    expect((await trace(make(write('Planted', 100, 100, '3 Tr')))).said).toBe('none');
  });

  it('hidden: of an annotation is found', async () => {
    const make =
      (text: string): MakePage =>
      (own) => {
        const writer = new PdfWriter();
        const shown = writer.stream(
          `/Type /XObject /Subtype /Form /BBox [0 0 100 20] ${fontsOf(writer)}`,
          `${write('Filled', 2, 5)}${own(text)}`,
        );
        const field = writer.add(
          `<< /Type /Annot /Subtype /Widget /FT /Tx /F 4 /Rect [100 100 200 120] /AP << /N ${shown} >> >>`,
        );
        return { content: SEEN, options: { entries: `/Annots [${field}]` }, writer };
      };
    expect(await trace(make(write('Planted', 50, 5, '.95 g')))).toMatchObject({
      ...{ said: 'some', bare: 'none' },
    });
    expect((await trace(make(write('Planted', 50, 5, '3 Tr')))).said).toBe('none');
  });

  it('hidden: of a soft mask is found when the mask lets something through', async () => {
    const make: MakePage = (own) => {
      const writer = new PdfWriter();
      const mask = writer.stream(
        `${FORM} /Group << /S /Transparency /CS /DeviceGray >> ${fontsOf(writer)}`,
        `1 g 0 0 400 300 re f ${own(write('Planted', 100, 100, '.9 g'))}`,
      );
      const resources = `/ExtGState << /M << /SMask << /S /Luminosity /G ${mask} >> >> >>`;
      const content = `${SEEN} q /M gs .8 .2 .2 rg 90 90 200 30 re f Q`;
      return { content, options: { resources }, writer };
    };
    expect(await trace(make)).toMatchObject({ said: 'some', bare: 'none' });
  });

  /** A pattern with that text in it, whose cell is the whole page. */
  const patternOf = (writer: PdfWriter, text: string, more = '') =>
    writer.stream(
      '/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 400 300] ' +
        `/XStep 400 /YStep 300 /Resources << /Font << /F ${writer.font()} >> ${more} >>`,
      text,
    );
  const FILLED = '/Pattern cs /P scn 90 90 200 40 re f';

  it('hidden: of a pattern is not reached, so the page is unknown', async () => {
    const make =
      (isNested: boolean): MakePage =>
      (own) => {
        const writer = new PdfWriter();
        let pattern = patternOf(writer, `.9 g 90 90 9 9 re f ${own(FAINT)}`);
        if (isNested) pattern = patternOf(writer, FILLED, `/Pattern << /P ${pattern} >>`);
        const options = { resources: `/Pattern << /P ${pattern} >>` };
        return { content: `${SEEN} q ${FILLED} Q`, options, writer };
      };
    for (const isNested of [false, true]) {
      const { said, bare, pixels } = await trace(make(isNested));
      expect({ said, bare }).toEqual({ said: 'unknown', bare: 'none' });
      expect(pixels).toBeGreaterThan(0);
    }
  });

  it('hidden: of a glyph of a Type 3 font is not reached either', async () => {
    const make: MakePage = (own) => {
      const writer = new PdfWriter();
      const glyph = `600 0 d0 0 0 500 100 re f ${own('.95 g BT /F 700 Tf (P) Tj ET')}`;
      // The font has no resources of its own: those of the page are taken.
      const type3 = writer.type3({ A: glyph }).replace(' 0 R', '');
      const fonts = { F: writer.font(), T: `${type3} 0 R` };
      return { content: `${SEEN} BT /T 40 Tf 100 100 Td (A) Tj ET`, options: { fonts }, writer };
    };
    const { said, bare } = await trace(make);
    expect({ said, bare }).toEqual({ said: 'unknown', bare: 'none' });
  });
});

// ---------- the documents of the package ----------

const DRAWABLE = [...madeUpDocuments(), ...borderDocuments()].filter(
  ({ format }) => format === 'pdf' || format === 'image',
);
const PDFS = DRAWABLE.filter(({ format }) => format === 'pdf');
const PDF_IDS = PDFS.map(({ id }) => id);

/** The words of each operator that shows text, in their order. */
function wordsOf({ fnArray, argsArray }: OperatorList, showText: number): string[] {
  const words: string[] = [];
  for (let i = 0; i < fnArray.length; i++) {
    if (fnArray[i] !== showText) continue;
    const [items] = argsArray[i] as [(number | { unicode: string })[]];
    words.push(items.map((item) => (typeof item === 'number' ? '' : item.unicode)).join(''));
  }
  return words;
}
/** A JPEG in three plain colours: that one pdf.js gives to the decoder of a browser when it has one,
 * also when it is asked for pixels. It lies on a text that is taller. */
function jpegPage(): Uint8Array {
  const canvas = createCanvas(40, 40);
  const context = canvas.getContext('2d');
  context.fillStyle = '#c81e1e';
  context.fillRect(0, 0, 40, 40);
  const writer = new PdfWriter();
  const picture = writer.stream(
    '/Type /XObject /Subtype /Image /Width 40 /Height 40 /BitsPerComponent 8 ' +
      '/ColorSpace /DeviceRGB /Filter /DCTDecode',
    new Uint8Array(canvas.encodeSync('jpeg', 95)),
  );
  const content = `${SEEN}${write('Planted', 100, 100)}q 200 0 0 4 90 102 cm /P Do Q`;
  return writer.page(content, { resources: `/XObject << /P ${picture} >>` }).bytes();
}
const MADE: [string, () => Uint8Array][] = [
  ...PAGES.map(([form, name, make]): (typeof MADE)[number] => [
    `${form}: ${name}`,
    () => bytesOfPage(make(withIt)),
  ]),
  ['covered: by a JPEG', jpegPage],
  ['a lost font', () => bytesOfPage(lostFontPage()(withIt))],
];

/** What it finds in a process that never draws: one for all of them. */
const looking = keptRunner({ entry: new URL('./hidden-tasks.ts', import.meta.url) });
const drawing = keptRunner({ entry: new URL('./hidden-tasks.ts', import.meta.url) });
afterAll(() => Promise.all([looking.close(), drawing.close()]), SPAWN_TIMEOUT);
async function linesWithoutDrawing(bytes: Uint8Array): Promise<string[]> {
  const result = await readDocument({ bytes }, looking);
  if (!result.ok) throw new Error(result.code);
  return result.document.lines.map(({ text }) => text);
}

describe('the two documents that are open for a page', () => {
  /** Both have the same texts in the same order, and drawing changes nothing for the other. Gives of
   * each page what is said, how many texts it has, and whether it looks the same without any. */
  async function expectAlike(bytes: Uint8Array) {
    const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const pdf = await openedPdf(bytes);
    try {
      const seen: { said: HiddenText; words: number; isBareSame: boolean }[] = [];
      for (let number = 1; number <= pdf.pages; number++) {
        let isBareSame = false;
        const one = await drawn(bytes, { page: number, width: 400 }, async (own, first, isLate) => {
          const bare = await first.again(
            (i, { fnArray }) => fnArray[i] !== OPS.showText,
            () => false,
          );
          isBareSame = pixelsOf({ canvas: bare }).equals(pixelsOf(first));
          return own(first, isLate);
        });
        const list = await (await pdf.document.getPage(number)).getOperatorList();
        const drawnWords = one.operators ? wordsOf(one.operators, OPS.showText) : [];
        expect(drawnWords).toEqual(wordsOf(list, OPS.showText));
        expect(one.isSteady).toBe(true);
        seen.push({ said: one.said, words: drawnWords.length, isBareSame });
      }
      expect(await linesOf(pdf)).toEqual(await linesWithoutDrawing(bytes));
      return seen;
    } finally {
      await pdf.close();
    }
  }

  it(
    'hidden: they agree on every made page',
    async () => {
      for (const [name, make] of MADE) {
        const [seen] = await expectAlike(make());
        // Text a picture covers in part is only found when the picture has pixels to look at.
        if (name === 'covered: by a JPEG') expect(seen?.said).toBe('some');
      }
    },
    SPAWN_TIMEOUT,
  );

  /** The scans with text on them. */
  const layers: string[] = [];
  it.each(PDF_IDS)(
    'hidden: they agree on every page of %s, and no hidden text shows in it',
    async (id) => {
      const document = PDFS.find((one) => one.id === id) as ExpectedDocument;
      const seen = await expectAlike(documentBytes(document));
      const said = [...new Set(seen.map((one) => one.said))];
      console.log(`Document ${id}: ${seen.length} pages: ${said.join()}`);
      expect(said).toEqual(['none']);
      // The scans show nothing else without any text.
      if (document.group !== 'scan' && document.group !== 'hand') return;
      for (const { words, isBareSame } of seen) {
        expect(isBareSame).toBe(true);
        if (words > 0) layers.push(id);
      }
    },
    SPAWN_TIMEOUT,
  );

  it('hidden: one of them has the layer of a scanner', () => {
    expect(layers).toEqual(['scan-07']);
  });
});

// ---------- where it cannot be told ----------

const FAINT = planted(write('Planted', 100, 100, '.95 g'))(withIt);
/** Over 2,000 shapes, so that every letter is looked at in a drawing. */
const DENSE: Made = {
  content:
    Array.from({ length: 2_100 }, (_, i) => bar(`${i / 2_100} 0 0`, i % 90)).join('') +
    SEEN +
    write('Planted', 100, 200, '.95 g'),
};
const LOST = lostFontPage()(withIt);
/** A picture whose pixels cannot be decoded, beside faint text. */
const BROKEN = ((): Made => {
  const writer = new PdfWriter();
  const picture = writer.stream(
    '/Type /XObject /Subtype /Image /Width 40 /Height 40 /BitsPerComponent 8 ' +
      '/ColorSpace /DeviceRGB /Filter /DCTDecode',
    'no JPEG at all',
  );
  const options = { resources: `/XObject << /P ${picture} >>` };
  const content = `${FAINT.content}q 50 0 0 50 300 200 cm /P Do Q`;
  return { content, options, writer };
})();
/** The same page as often as `PAGE` has numbers. */
const severalOf = ({ content, options, writer = new PdfWriter() }: Made): Uint8Array => {
  for (const _ of Object.keys(PAGE)) writer.page(content, options);
  return writer.bytes();
};
const ONE = { faint: bytesOfPage(FAINT), lost: bytesOfPage(LOST), broken: bytesOfPage(BROKEN) };

describe('unknown', () => {
  /** What is said when the time runs out at the `most`th time that somebody asks for it; and whether
   * the page was being drawn again then. */
  async function lateAfter(bytes: Uint8Array, most: number) {
    let [asked, isAgain] = [0, false];
    const { said } = await drawn(bytes, { width: 400 }, (own, first) =>
      own(
        {
          ...first,
          again: (...given) => {
            isAgain = true;
            return first.again(...given);
          },
        },
        // Once is enough: whoever is told so gives up.
        () => ++asked === most + 1,
      ),
    );
    return { said, isAgain, isLate: asked > most };
  }

  it('hidden: whenever the time runs out, while it is found or drawn again, on a page too dense too', async () => {
    for (const bytes of [ONE.faint, bytesOfPage(DENSE)]) {
      const during = new Set<boolean>();
      for (let most = 0; ; most++) {
        const { said, isAgain, isLate } = await lateAfter(bytes, most);
        expect(said).toBe(isLate ? 'unknown' : 'some');
        if (!isLate) break;
        during.add(isAgain);
      }
      expect([...during]).toEqual([false, true]);
    }
  });

  it('hidden: a font that is lost', async () => {
    expect((await drawn(ONE.lost)).said).toBe('unknown');
    // Nothing would have been drawn with it.
    expect((await drawn(bytesOfPage(lostFontPage('3 Tr')(withIt)))).said).toBe('none');
  });

  it('hidden: a page of which it stays open which letters are seen', async () => {
    const cut = (text: string, size: number) => `BT /F ${size} Tf 5 Tr 100 100 Td (${text}) Tj ET `;
    const content = `${SEEN} q 0 g ${cut('Wide', 14)}${cut('Planted', 6)} .5 1 .5 rg 90 90 120 30 re f Q`;
    expect((await drawn(bytesOfPage({ content }))).said).toBe('unknown');
  });

  it('hidden: a letter whose place is no number', async () => {
    const far = '9'.repeat(200);
    const content = `${SEEN}q ${far} 0 0 ${far} 0 0 cm ${far} 0 0 1 0 0 cm ${write('Planted', 0, 0)} Q`;
    expect((await drawn(bytesOfPage({ content }))).said).toBe('unknown');
  });

  it('hidden: a picture that cannot be decoded, for the drawing or for the look alone', async () => {
    expect((await drawn(ONE.broken)).said).toBe('unknown');
    const { said } = await drawn(ONE.broken, {}, (own, first, isLate) =>
      own({ ...first, hasFailed: false }, isLate),
    );
    expect(said).toBe('unknown');
  });

  it('hidden: when the page cannot be drawn to look for hidden text', async () => {
    const { said } = await drawn(ONE.faint, {}, async (own, first, isLate) => {
      const render = vi.spyOn(Object.getPrototypeOf(first.page), 'render');
      render.mockImplementationOnce(() => {
        throw new Error('planted');
      });
      try {
        return await own(first, isLate);
      } finally {
        render.mockRestore();
      }
    });
    expect(said).toBe('unknown');
  });

  it('hidden: when anything throws, or the two documents do not agree', async () => {
    const thrown = () => {
      throw new Error('planted');
    };
    const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const changes: ((first: FirstDrawing) => Partial<FirstDrawing>)[] = [
      () => ({ again: thrown }),
      () => ({ again: async () => thrown() }),
      () => ({ bytes: new Uint8Array(9) }),
      () => ({ number: 9 }),
      () => ({ operators: { fnArray: [OPS.showText], argsArray: [] } }),
      ({ operators }) => ({
        operators: {
          fnArray: [OPS.showText, ...Array.from(operators?.fnArray ?? [])],
          argsArray: [[[]], ...Array.from(operators?.argsArray ?? [])],
        },
      }),
    ];
    for (const change of changes) {
      const { said } = await drawn(ONE.faint, {}, (own, first, isLate) =>
        own({ ...first, ...change(first) }, isLate),
      );
      expect(said).toBe('unknown');
    }
    expect((await drawn(ONE.faint)).said).toBe('some');
  });
});

// ---------- the pictures stay ----------

const jpegsOf = ({ pieces, places }: DrawnCuts) => [...pieces, ...places].map(({ jpeg }) => jpeg);
const CUTS = {
  cut: 'bands',
  places: [{ box: { x0: 0.2, y0: 0.5, x1: 0.6, y1: 0.7 } }],
} as const satisfies Partial<DrawCutsInput>;

describe.concurrent('the pictures', () => {
  it(
    'hidden: are the same with and without the look, whatever stops it',
    async () => {
      const bytes = severalOf(FAINT);
      const entry = new URL('./hidden-tasks.ts', import.meta.url);
      const cuts = async (number: number, limits: Partial<DocLimits> = {}) => {
        const own = nodeRunner({ entry });
        const input = { bytes, page: number, ...CUTS, places: [...CUTS.places] };
        const result = await cutWith(input, own, { ...DOC_LIMITS, ...limits });
        expect(own.pids).toHaveLength(1);
        return result;
      };
      const [plain, late, loop, memory, crash] = await Promise.all([
        cuts(PAGE.plain),
        cuts(PAGE.late),
        // The whole clock of a page.
        cuts(PAGE.loop, { maxPageMs: 2_500 }),
        cuts(PAGE.memory),
        cuts(PAGE.crash),
      ]);
      expect(plain.hiddenText).toBe('some');
      expect(jpegsOf(plain)).toHaveLength(plain.pieces.length + 1);
      for (const other of [late, loop, memory, crash]) {
        expect(other.hiddenText).toBe('unknown');
        expect(jpegsOf(other)).toEqual(jpegsOf(plain));
      }
    },
    SPAWN_TIMEOUT,
  );

  it(
    'hidden: also of the pages of which it cannot be told',
    async () => {
      for (const [made, said] of [
        [DENSE, 'some'],
        [LOST, 'unknown'],
        [BROKEN, 'unknown'],
      ] as const) {
        const bytes = severalOf(made);
        const cuts = (page: number) =>
          cutWith({ bytes, page, ...CUTS, places: [...CUTS.places] }, drawing, DOC_LIMITS);
        // No time is left for the look at the second.
        const [plain, late] = await Promise.all([cuts(PAGE.plain), cuts(PAGE.late)]);
        expect([plain.hiddenText, late.hiddenText]).toEqual([said, 'unknown']);
        expect(jpegsOf(late)).toEqual(jpegsOf(plain));
      }
    },
    SPAWN_TIMEOUT,
  );

  it(
    'hidden: of the largest scan are there, and its process stays under its mark',
    async () => {
      const [width, height] = [5_940, 8_416];
      const file = readFileSync(new URL('./fixtures/scan-max.jpg.z', import.meta.url));
      const jpeg = new Uint8Array(inflateSync(file));
      const scan = (text: string) => {
        const writer = new PdfWriter();
        const picture = writer.stream(
          `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /BitsPerComponent 8 ` +
            '/ColorSpace /DeviceRGB /Filter /DCTDecode',
          jpeg,
        );
        const options = { box: [0, 0, 595, 842], resources: `/XObject << /P ${picture} >>` };
        return writer.page(`q 595 0 0 842 0 0 cm /P Do Q ${text}`, options).bytes();
      };
      const cuts = async (bytes: Uint8Array) => {
        const own = watchedRunner();
        const result = await cutWith({ bytes, page: 1, cut: 'bands' }, own, DOC_LIMITS);
        return { result, peak: own.watched[0]?.peak ?? null };
      };
      // One after the other: each takes most of the memory that a process may have.
      const bare = await cuts(scan(''));
      const layered = await cuts(scan(write('Words a scanner read', 50, 400, '3 Tr')));
      console.log(
        `Largest scan: ${bare.result.hiddenText}, ${bare.peak} MB; ` +
          `with a layer: ${layered.result.hiddenText}, ${layered.peak} MB`,
      );
      expect(bare.result.hiddenText).toBe('none');
      // Its picture as pixels does not fit beside the drawing: then the process is ended.
      expect(['none', 'unknown']).toContain(layered.result.hiddenText);
      expect(jpegsOf(layered.result)).toEqual(jpegsOf(bare.result));
      for (const { peak } of [bare, layered]) expect(peak ?? 0).toBeLessThan(512);
    },
    SPAWN_TIMEOUT,
  );
});
