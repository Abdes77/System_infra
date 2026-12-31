// @vitest-environment node
// What is known of a page says that a letter is seen, and it is wrong: a drawing has the last word.
import { afterEach, expect, it, vi } from 'vitest';
import type { Drawn } from '../src/pdf/glyphs.ts';
import { openPdf } from '../src/pdf/open.ts';
import { lookAtPage } from '../src/pdf/runs.ts';
import { PdfWriter, write } from './pdf-write.ts';

/** Makes what the walk over a page found wrong. */
let wrong: (drawn: Drawn) => void = () => {};
vi.mock('../src/pdf/glyphs.ts', async (original) => {
  const all = await original<typeof import('../src/pdf/glyphs.ts')>();
  return {
    ...all,
    walk: (...from: Parameters<typeof all.walk>) => {
      const drawn = all.walk(...from);
      wrong(drawn);
      return drawn;
    },
  };
});
afterEach(() => {
  wrong = () => {};
});

const SEEN = write('Seen', 20, 250);
const WORD = write('Quizmark', 100, 100, '0 g');
const look = async (content: string) => {
  const bytes = new PdfWriter().page(SEEN + content).bytes();
  const pdf = await openPdf(bytes, { maxPages: 1, maxPixels: 50_000_000 });
  if (typeof pdf === 'string') throw new Error(pdf);
  try {
    const { why, unsure } = await lookAtPage(pdf, 1);
    return { hidden: [...why].map(([{ text }]) => text).join(''), unsure };
  } finally {
    await pdf.close();
  }
};
const noShapes = (drawn: Drawn) => {
  drawn.shapes = [];
};
const black = ({ glyphs }: Drawn) => {
  for (const glyph of glyphs) glyph.paints = [{ color: [0, 0, 0], alpha: 1 }];
};

it.each<[string, string, (drawn: Drawn) => void]>([
  ['under a shape it does not know of', `${WORD}1 g 90 90 110 30 re f`, noShapes],
  [
    'under one that leaves the edge of each letter',
    `${WORD}${WORD.replace('0 g', '1 g')}`,
    ({ glyphs }) => {
      glyphs.splice(12);
    },
  ],
  [
    'on a shape of their colour it does not know of',
    `.5 g 90 90 110 30 re f ${WORD.replace('0 g', '.53 g')}`,
    noShapes,
  ],
  ['in a colour it takes for another', WORD.replace('0 g', '.99 g'), black],
  [
    'in a colour it takes for another, on a shape',
    `.5 g 90 90 110 30 re f ${WORD.replace('0 g', '.53 g')}`,
    (drawn) => {
      noShapes(drawn);
      black(drawn);
    },
  ],
  [
    'cut away by what it does not know of',
    `q 0 0 5 5 re W n ${WORD} Q`,
    ({ glyphs }) => {
      for (const glyph of glyphs) glyph.clip = { x0: 0, y0: 0, x1: 400, y1: 300 };
    },
  ],
])('finds letters that nobody sees: %s', async (_name, content, how) => {
  wrong = how;
  const { hidden, unsure } = await look(content);
  expect(hidden.length + unsure).toBeGreaterThanOrEqual('Quizmark'.length);
});

it('does not doubt letters that everybody sees', async () => {
  expect(await look(`${WORD}.9 g 90 60 110 30 re f 0 g ${write('- il.,', 100, 70)}`)).toEqual({
    hidden: '',
    unsure: 0,
  });
});
