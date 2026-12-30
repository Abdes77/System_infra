// @vitest-environment node
// `drawCuts` (Q40.700): the pictures that the reading process cuts out of a page it has just drawn,
// held against what `cutBands`, `wholeImage` and `cropPlace` cut out of the JPEG of that page. The
// processes are real; one serves many jobs, except where its start or its end is what is tested.
import { createCanvas } from '@napi-rs/canvas';
import { afterAll, describe, expect, it } from 'vitest';
import { DOC_LIMITS } from '../src/limits.ts';
import { cropPlace, cutBands, wholeImage } from '../src/pictures/bands.ts';
import { cutOut, forget, pictureOf } from '../src/pictures/canvas.ts';
import { type DrawCutsInput, drawCuts, drawPage } from '../src/pictures/draw.ts';
import { cutPlan } from '../src/pictures/plan.ts';
import { headerSize } from '../src/pictures/sizes.ts';
import { openReader } from '../src/process/parent.ts';
import {
  borderDocuments,
  documentBytes,
  type ExpectedDocument,
  madeUpDocuments,
} from '../src/testing/index.ts';
import type { Band, Box, Cut, DrawnCuts, PageImage, ReaderRunner, Turn } from '../src/types.ts';
import { keptRunner } from './kept-runner.ts';
import { nodeRunner, runs } from './node-runner.ts';
import { PdfWriter, write } from './pdf-write.ts';
import { look, size } from './pixels.ts';

/** docs/DECISIONS.md, "Tests that start an entry": the machine may be slow to start a process. */
const SPAWN_TIMEOUT = 70_000;
const runner = keptRunner();
afterAll(() => runner.close(), SPAWN_TIMEOUT);

/** The mean difference of two pictures, of 255. The pictures of before went through one JPEG more. */
const MOST = 4;
/** Scans that are plain noise all over. Turned by 90, the first band of each differs from the older one
 * by more than `MOST` through that one JPEG more alone (92, then 85, against 85 once): both rounds
 * have the same grid of 8 pixels there. Upright they keep `MOST` (Q40.700). */
const NOISY: readonly string[] = ['scan-04', 'scan-06', 'scan-11', 'scan-14'];
const MOST_NOISY = 6;
const mostOf = (id: string, turn: Turn): number =>
  turn === 90 && NOISY.includes(id) ? MOST_NOISY : MOST;
/** The same over the means of 2 by 2 pixels, for every picture without exception: noise evens out
 * there, a cut that was moved does not. */
const MOST_EVENED = 2.5;
function difference(one: Uint8Array, other: Uint8Array): number {
  const [a, b] = [look(one), look(other)];
  expect(size(a)).toEqual(size(b));
  let sum = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    for (let part = i; part < i + 3; part++) {
      sum += Math.abs((a.data[part] as number) - (b.data[part] as number));
    }
  }
  return sum / (3 * a.width * a.height);
}
/** The mean difference over the means of 2 by 2 pixels, each colour by itself. */
function evened(one: Uint8Array, other: Uint8Array): number {
  const [a, b] = [look(one), look(other)];
  expect(size(a)).toEqual(size(b));
  const { width, height } = a;
  const off = (i: number) => (a.data[i] as number) - (b.data[i] as number);
  let sum = 0;
  for (let y = 0; y < height; y += 2) {
    // At an odd edge a pixel stands for the one that is not there: the mean is that of those there.
    const down = y + 1 < height ? 4 * width : 0;
    for (let x = 0; x < width; x += 2) {
      const right = x + 1 < width ? 4 : 0;
      const at = 4 * (y * width + x);
      for (let i = at; i < at + 3; i++) {
        sum += Math.abs(off(i) + off(i + right) + off(i + down) + off(i + right + down)) / 4;
      }
    }
  }
  return sum / (3 * Math.ceil(width / 2) * Math.ceil(height / 2));
}
/** What two pictures differ by, in both measures. */
interface Off {
  pixels: number;
  evened: number;
}
const offOf = (one: Uint8Array, other: Uint8Array): Off => ({
  pixels: difference(one, other),
  evened: evened(one, other),
});

const BOXES: Box[] = [
  { x0: 0, y0: 0, x1: 1, y1: 1 },
  { x0: 0.1, y0: 0.2, x1: 0.35, y1: 0.9 },
  { x0: 0.7, y0: 0.6, x1: 0.2, y1: 1.5 },
];
/** The same piece: its id, size and places on the page, and what it shows. Gives the differences. */
function expectSame(piece: Band, before: Band): Off {
  const { id, page, turn, width, height, jpeg } = piece;
  expect({ id, page, turn, width, height }).toEqual({
    id: before.id,
    page: before.page,
    turn: before.turn,
    width: before.width,
    height: before.height,
  });
  expect(headerSize(jpeg)).toEqual({ width, height });
  for (const box of BOXES) {
    const [is, was] = [piece.toPage(box), before.toPage(box)];
    for (const side of ['x0', 'y0', 'x1', 'y1'] as const) {
      expect(Math.abs(is[side] - was[side])).toBeLessThanOrEqual(1e-9);
    }
  }
  return offOf(jpeg, before.jpeg);
}

const DRAWABLE = [...madeUpDocuments(), ...borderDocuments()].filter(
  ({ format }) => format === 'pdf' || format === 'image',
);
/** The first page, and each other one where a value stands; the two long documents repeat theirs. */
function pagesOf({ id, tables }: ExpectedDocument): number[] {
  if (id.startsWith('border')) return [1];
  const all = tables.flatMap(({ places }) => places.flat()).map((place) => place?.page ?? 1);
  return [...new Set([1, ...all])];
}
/** Of the values of a page the first, one in the middle and the last. */
function placesOn({ tables }: ExpectedDocument, page: number): Box[] {
  const boxes = tables
    .flatMap(({ places }) => places.flat())
    .flatMap((place) => (place?.page === page && place.box ? [place.box] : []));
  return [...new Set([boxes[0], boxes[boxes.length >> 1], boxes.at(-1)])].filter(
    (box) => box !== undefined,
  );
}
const documentOf = (id: string) =>
  DRAWABLE.find((document) => document.id === id) as ExpectedDocument;

/** Holds every picture of a page against the older functions, within the limits. */
async function compare(document: ExpectedDocument, page: number, turn: Turn): Promise<void> {
  const input = { bytes: documentBytes(document), page, turn };
  const places = placesOn(document, page).map((box, i) => ({
    box,
    ...(i === 1 && { margin: 0.05 }),
  }));
  // One after the other: the first documents each start a process, and with fifteen starting at once on
  // a busy machine the look for hidden text ran out of its time.
  const before = await drawPage(input, runner);
  const bands = await drawCuts({ ...input, cut: 'bands', places }, runner);
  const whole = await drawCuts({ ...input, cut: 'whole' }, runner);
  for (const drawn of [bands, whole]) {
    const { width, height } = before;
    // No document of the package has hidden text that shows; one scan has the layer of a scanner.
    expect(drawn).toMatchObject({ page, turn, width, height, hiddenText: 'none' });
  }
  expect([whole.pieces.length, whole.places]).toEqual([1, []]);
  const old = cutBands(before);
  expect(bands.pieces).toHaveLength(old.length);
  expect(bands.places).toHaveLength(places.length);
  const all = [
    ...old.map((band, i) => expectSame(bands.pieces[i] as Band, band)),
    expectSame(whole.pieces[0] as Band, wholeImage(before)),
    ...places.map(({ box, margin }, i) => {
      const { jpeg, width, height } = bands.places[i] as DrawnCuts['places'][number];
      expect(headerSize(jpeg)).toEqual({ width, height });
      return offOf(jpeg, cropPlace(before, box, margin).jpeg);
    }),
  ];
  const said = all.map((off) => `${off.pixels.toFixed(2)}/${off.evened.toFixed(2)}`).join();
  const what = `page ${page}, turned by ${turn}: ${said}`;
  for (const off of all) {
    expect(off.pixels, what).toBeLessThanOrEqual(mostOf(document.id, turn));
    expect(off.evened, what).toBeLessThanOrEqual(MOST_EVENED);
  }
}

/** The bands of a page, then the places, each against what is cut out of the drawn page: where it
 * is, or moved by some pixels. */
async function movable(document: ExpectedDocument, turn: Turn, boxes: Box[]) {
  const input = { bytes: documentBytes(document), page: 1, turn };
  const places = boxes.map((box) => ({ box }));
  const [page, drawn] = await Promise.all([
    drawPage(input, runner),
    drawCuts({ ...input, cut: 'bands', places }, runner),
  ]);
  const picture = pictureOf(page.jpeg);
  if (!picture) throw new Error('no picture');
  const plan = cutPlan(page, { turn, cut: 'bands', places });
  return {
    last: plan.length - 1,
    against(at: number, [right, down]: readonly [number, number]): Off {
      const { from, to } = plan[at] as (typeof plan)[number];
      const { jpeg } = [...drawn.pieces, ...drawn.places][at] as { jpeg: Uint8Array };
      const moved = { ...from, x: from.x + right, y: from.y + down };
      return offOf(jpeg, cutOut(picture, moved, to));
    },
    close: () => forget(picture),
  };
}
/** By 8 pixels to each of the four sides. */
const BY_8 = [
  [8, 0],
  [-8, 0],
  [0, 8],
  [0, -8],
] as const;

/** The document whose pages are looked at in all four turns, and which has text and three bands. */
const TEXT = documentOf('text-01');

describe('the pictures of the documents of the package', () => {
  it('cuts: there are documents of every group', () => {
    expect(DRAWABLE).toHaveLength(44);
    expect(new Set(DRAWABLE.map(({ group }) => group)).size).toBe(5);
  });

  // The limits are those of Q40.700, for every picture.
  it.concurrent.each(DRAWABLE)(
    'cuts: $id shows what the older functions showed, upright and turned by 90',
    async (document) => {
      for (const page of pagesOf(document)) {
        for (const turn of [0, 90] as const) {
          await compare(document, page, turn);
        }
      }
    },
    SPAWN_TIMEOUT,
  );

  it.each([180, 270] as const)(
    'cuts: a page of text turned by %i shows it too',
    async (turn) => {
      await compare(TEXT, 1, turn);
    },
    SPAWN_TIMEOUT,
  );

  it(
    'cuts: the same measure is over its limit when a cut is moved by 8 pixels',
    async () => {
      const { against, last, close } = await movable(TEXT, 0, placesOn(TEXT, 1).slice(0, 1));
      const still = [against(1, [0, 0]), against(last, [0, 0])];
      const moved = [
        against(1, [0, 8]),
        against(1, [0, -8]),
        against(1, [8, 0]),
        against(last, [8, 0]),
      ];
      close();
      for (const off of still) {
        expect(off.pixels).toBeLessThanOrEqual(MOST);
        expect(off.evened).toBeLessThanOrEqual(MOST_EVENED);
      }
      for (const off of moved) {
        expect(off.pixels).toBeGreaterThan(MOST);
        expect(off.evened).toBeGreaterThan(MOST_EVENED);
      }
    },
    SPAWN_TIMEOUT,
  );

  /** Both measures are over their limits, the first over the higher one of these scans. */
  const expectCaught = (off: Off, by: readonly [number, number]) => {
    expect(off.pixels, `moved by ${by}`).toBeGreaterThan(MOST_NOISY);
    expect(off.evened, `moved by ${by}`).toBeGreaterThan(MOST_EVENED);
  };

  it.each(NOISY)(
    'cuts: the first band of %s turned by 90 is over both limits when it is moved',
    async (id) => {
      const { against, close } = await movable(documentOf(id), 90, []);
      // One pixel up or down is enough for both.
      for (const by of [...BY_8, [0, 1], [0, -1]] as const) expectCaught(against(0, by), by);
      // Sideways the second limit alone has to find it.
      for (const by of [1, -1]) {
        expect(against(0, [by, 0]).evened).toBeGreaterThan(MOST_EVENED);
      }
      close();
    },
    SPAWN_TIMEOUT,
  );

  it(
    'cuts: so is a place of scan-04 turned by 90, moved by 8 pixels',
    async () => {
      const scan = documentOf('scan-04');
      const { against, last, close } = await movable(scan, 90, placesOn(scan, 1).slice(-1));
      for (const by of BY_8) expectCaught(against(last, by), by);
      close();
    },
    SPAWN_TIMEOUT,
  );
});

// ---------- strips and places ----------

/** `rows` rows of a picture from `y` on, as pixels. */
const rowsOf = (jpeg: Uint8Array, y: number, rows: number) => {
  const { width, data } = look(jpeg);
  return data.subarray(4 * width * y, 4 * width * (y + rows));
};
const meanOf = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
  expect(a.length).toBe(b.length);
  return a.reduce((sum, value, i) => sum + Math.abs(value - (b[i] as number)), 0) / a.length;
};
const cuts = (more: Partial<DrawCutsInput> & { cut: Cut }) =>
  drawCuts({ bytes: documentBytes(TEXT), page: 1, ...more }, runner);
const ALL: Box = { x0: 0, y0: 0, x1: 1, y1: 1 };

describe('bands', () => {
  it('cuts: a heading and the entry under it stand whole in one band, wherever they begin', () => {
    // As high as both together were in scans at the size pages are drawn in.
    const both = 147;
    for (const height of [896, 897, 1_902, 8_861]) {
      const bands = cutPlan({ width: 1_344, height }, { turn: 0, cut: 'bands' });
      const apart: number[] = [];
      for (let y = 0; y + both <= height; y++) {
        const isIn = ({ from }: (typeof bands)[number]) =>
          from.y <= y && y + both <= from.y + from.height;
        if (!bands.some(isIn)) apart.push(y);
      }
      expect(apart, `a page of ${height} rows`).toEqual([]);
    }
    // An A4 page costs no band more.
    expect(cutPlan({ width: 1_344, height: 1_902 }, { turn: 0, cut: 'bands' })).toHaveLength(3);
  });
});

describe('strips', () => {
  it.each([0, 90] as const)(
    'cuts: the two halves of a band show what the band shows, turned by %i',
    async (turn) => {
      const { pieces, height } = await cuts({ cut: 'bands', turn });
      const [first, band] = pieces as [Band, Band];
      // Where the second band begins on the turned page, and its share of it.
      const [from, share] = [(first.height - 150) / height, band.height / height];
      const half = share / 2;
      const halves = await cuts({
        cut: {
          strips: [
            { from, share: half },
            { from: from + half, share: half },
          ],
        },
        turn,
      });
      const [upper, lower] = halves.pieces as [Band, Band];
      expect([upper.id, lower.id]).toEqual([`1-${turn}-s1`, `1-${turn}-s2`]);
      expect([upper.width, lower.width]).toEqual([band.width, band.width]);
      // Out to whole pixels: a row more at most on each side.
      expect(upper.height + lower.height - band.height).toBeGreaterThanOrEqual(0);
      expect(upper.height + lower.height - band.height).toBeLessThanOrEqual(3);
      const rows = Math.floor(band.height / 2) - 2;
      // A row may have been added above.
      const off = (one: Uint8Array, at: number, other: number) =>
        Math.min(
          ...[0, 1].map((more) =>
            meanOf(rowsOf(band.jpeg, at, rows), rowsOf(one, other + more, rows)),
          ),
        );
      expect(off(upper.jpeg, 0, 0)).toBeLessThanOrEqual(MOST);
      const end = (piece: Band) => piece.height - rows - 1;
      expect(off(lower.jpeg, end(band), end(lower))).toBeLessThanOrEqual(MOST);
      // And where they are on the page: together where the band is, within two pixels.
      const [whole, a, b] = [band.toPage(ALL), upper.toPage(ALL), lower.toPage(ALL)];
      const both = {
        x0: Math.min(a.x0, b.x0),
        y0: Math.min(a.y0, b.y0),
        x1: Math.max(a.x1, b.x1),
        y1: Math.max(a.y1, b.y1),
      };
      for (const side of ['x0', 'y0', 'x1', 'y1'] as const) {
        expect(Math.abs(both[side] - whole[side])).toBeLessThanOrEqual(2 / height);
      }
    },
    SPAWN_TIMEOUT,
  );

  it(
    'cuts: 1 strip of all is the whole page, and 20 cover it; a thin one is a pixel high',
    async () => {
      const share = 1 / 20;
      const twenty = Array.from({ length: 20 }, (_, i) => ({ from: i * share, share }));
      const [one, whole, all, thin] = await Promise.all([
        cuts({ cut: { strips: [{ from: 0, share: 1 }] } }),
        cuts({ cut: 'whole' }),
        cuts({ cut: { strips: twenty } }),
        cuts({ cut: { strips: [{ from: 0.999_999_999, share: 1e-9 }] } }),
      ]);
      expect(one.pieces.map(({ id }) => id)).toEqual(['1-0-s1']);
      expect(whole.pieces.map(({ id }) => id)).toEqual(['1-0-whole']);
      expect(size(one.pieces[0] as Band)).toEqual(size(whole.pieces[0] as Band));
      expect(one.pieces[0]?.jpeg).toEqual(whole.pieces[0]?.jpeg);
      expect(all.pieces.map(({ id }) => id)).toEqual(twenty.map((_, i) => `1-0-s${i + 1}`));
      let end = 0;
      for (const { toPage } of all.pieces) {
        const { y0, y1 } = toPage(ALL);
        expect(y0).toBeLessThanOrEqual(end + 1e-9);
        end = y1;
      }
      expect(end).toBeCloseTo(1, 9);
      expect(thin.pieces.map((piece) => piece.height)).toEqual([1]);
    },
    SPAWN_TIMEOUT,
  );
});

describe('hidden text', () => {
  it(
    'cuts: is told of the page as it is drawn, at each width and turn',
    async () => {
      // Near-white on the paper; and the same page with it in mode 3, where nothing is painted.
      const page = (how: string) =>
        new PdfWriter()
          .page(`${write('Seen', 20, 250)}${write('Planted', 100, 100, how)}`, { rotate: 90 })
          .bytes();
      const said = async (more: Partial<DrawCutsInput>) => {
        const of = async (how: string) =>
          (await cuts({ cut: 'none', bytes: page(how), ...more })).hiddenText;
        return Promise.all([of('.95 g'), of('3 Tr')]);
      };
      for (const more of [{}, { width: 200 }, { turn: 90 }] as const) {
        expect(await said(more)).toEqual(['some', 'none']);
      }
    },
    SPAWN_TIMEOUT,
  );
});

/** No process is to be started. */
const noRunner: ReaderRunner = {
  start: () => {
    throw new Error('a process was started');
  },
};

describe('wrong use', () => {
  const half = { from: 0, share: 0.5 };
  const wrong: [string, Partial<DrawCutsInput>][] = [
    ['0 strips', { cut: { strips: [] } }],
    ['21 strips', { cut: { strips: Array(21).fill(half) } }],
    ['a strip from 1', { cut: { strips: [half, { from: 1, share: 0.1 }] } }],
    ['a strip from -0.1', { cut: { strips: [{ from: -0.1, share: 0.5 }] } }],
    ['a strip without a share', { cut: { strips: [{ from: 0, share: 0 }] } }],
    ['a strip over the end', { cut: { strips: [{ from: 0.5, share: 0.6 }] } }],
    ['a strip from NaN', { cut: { strips: [{ from: Number.NaN, share: 0.5 }] } }],
    ['a share of NaN', { cut: { strips: [{ from: 0, share: Number.NaN }] } }],
    ['another cut', { cut: 'half' as Cut }],
    ['21 places', { places: Array(21).fill({ box: ALL }) }],
    ['page 0', { page: 0 }],
    ['a width of 1.5', { width: 1.5 }],
    ['a turn of 45', { turn: 45 as Turn }],
  ];
  it('cuts: is a RangeError before a process is started', async () => {
    for (const [name, more] of wrong) {
      const input = { bytes: documentBytes(TEXT), page: 1, cut: 'none' as const, ...more };
      await expect(drawCuts(input, noRunner), name).rejects.toBeInstanceOf(RangeError);
    }
    // The same runner is asked when nothing is wrong, also with a little over the end.
    const fits = { strips: [{ from: 0.5, share: 0.5 + 5e-10 }] };
    await expect(
      drawCuts({ bytes: documentBytes(TEXT), page: 1, cut: fits }, noRunner),
    ).rejects.toThrow('a process was started');
  });
});

describe('places', () => {
  it(
    'cuts: 20 places in their order, and a box outside, turned round or of no number is a picture',
    async () => {
      const box = (x0: number, y0: number, x1: number, y1: number): Box => ({ x0, y0, x1, y1 });
      const boxes: { box: Box; margin?: number }[] = [
        { box: box(1.2, 1.1, 1.3, 1.4), margin: 0 },
        { box: box(-3, -3, -2, -2), margin: 0 },
        { box: box(0.6, 0.5, 0.2, 0.1) },
        { box: box(0.2, 0.1, 0.6, 0.5) },
        { box: box(Number.NaN, 0, Number.NaN, 0), margin: Number.NaN },
        // No JSON has these: the reading process is given what they stand for.
        { box: box(Number.NEGATIVE_INFINITY, 0.4, Number.POSITIVE_INFINITY, 0.5) },
        { box: box(0.4, 0.4, 0.5, 0.5), margin: Number.POSITIVE_INFINITY },
        ...Array.from({ length: 13 }, (_, i) => ({
          box: box(0, 0, (i + 1) / 20, 0.01),
          margin: 0,
        })),
      ];
      const input = { bytes: documentBytes(TEXT), page: 1, turn: 270 as const };
      const [before, { places, pieces, width, height }] = await Promise.all([
        drawPage(input, runner),
        drawCuts({ ...input, cut: 'none', places: boxes }, runner),
      ]);
      expect([pieces, places.length]).toEqual([[], 20]);
      const sizes = places.map(size);
      expect(sizes).toEqual(
        boxes.map((place) => size(look(cropPlace(before, place.box, place.margin).jpeg))),
      );
      expect([sizes[0], sizes[1], sizes[4]]).toEqual([
        [1, 1],
        [1, 1],
        [1, 1],
      ]);
      expect(sizes[2]).toEqual(sizes[3]);
      expect(sizes[6]).toEqual([width, height]);
    },
    SPAWN_TIMEOUT,
  );

  it(
    'cuts: none and no places give the size alone, and what is said of hidden text',
    async () => {
      const [nothing, page] = await Promise.all([
        cuts({ cut: 'none', turn: 90, width: 700 }),
        drawPage({ bytes: documentBytes(TEXT), page: 1, turn: 90, width: 700 }, runner),
      ]);
      const { width, height } = page;
      expect(nothing).toEqual({
        page: 1,
        turn: 90,
        width,
        height,
        pieces: [],
        places: [],
        hiddenText: 'none',
      });
      expect(width).toBe(700);
    },
    SPAWN_TIMEOUT,
  );
});

// ---------- how it goes and ends ----------

function photo(width: number, height: number): Uint8Array {
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#101010';
  context.fillRect(10, 10, 30, 5);
  return new Uint8Array(canvas.encodeSync('png'));
}

describe('a call', () => {
  it(
    'cuts: a page the document has not is a RangeError, and no document an error with its code',
    async () => {
      await expect(cuts({ cut: 'bands', page: 9 })).rejects.toBeInstanceOf(RangeError);
      const bytes = photo(100, 50);
      await expect(cuts({ cut: 'whole', bytes, page: 2 })).rejects.toBeInstanceOf(RangeError);
      const cases: [Uint8Array, string][] = [
        [new Uint8Array(), 'empty'],
        [new TextEncoder().encode('%PDF-1.7\nand nothing else'), 'corrupt'],
        [new TextEncoder().encode('a plain text'), 'unknown_format'],
        [new Uint8Array(DOC_LIMITS.maxBytes + 1), 'too_large'],
      ];
      for (const [wrong, code] of cases) {
        await expect(cuts({ cut: 'bands', bytes: wrong })).rejects.toMatchObject({
          name: 'DocReadError',
          code,
        });
      }
    },
    SPAWN_TIMEOUT,
  );

  it(
    'cuts: a small photo is made at most twice as wide as it is',
    async () => {
      const bytes = photo(100, 50);
      const { width, height, pieces } = await cuts({ cut: 'bands', bytes });
      expect([width, height, pieces.map(size)]).toEqual([200, 100, [[200, 100]]]);
      expect((await cuts({ cut: 'none', bytes })).hiddenText).toBe('none');
      const narrow = await cuts({ cut: 'whole', bytes, width: 60 });
      expect([narrow.width, narrow.height, narrow.pieces.map(size)]).toEqual([60, 30, [[60, 30]]]);
    },
    SPAWN_TIMEOUT,
  );

  it(
    'cuts: a signal ends it with `time`, and its process with it',
    async () => {
      const bytes = documentBytes(TEXT);
      const before = drawCuts(
        { bytes, page: 1, cut: 'bands', signal: AbortSignal.abort() },
        noRunner,
      );
      await expect(before).rejects.toMatchObject({ code: 'time' });
      const own = nodeRunner();
      const stop = new AbortController();
      const running = drawCuts({ bytes, page: 1, cut: 'bands', signal: stop.signal }, own);
      setTimeout(() => stop.abort(), 50);
      await expect(running).rejects.toMatchObject({ code: 'time' });
      expect(own.pids).toHaveLength(1);
      expect(own.pids.filter(runs)).toEqual([]);
    },
    SPAWN_TIMEOUT,
  );

  it(
    'cuts: one process cuts two pages one after another, and draws a page as before',
    async () => {
      const writer = new PdfWriter();
      for (const text of ['First page 1,00', 'Second page 2,00 and more']) {
        writer.page(write(text, 20, 100), { box: [0, 0, 300, 200] });
      }
      const bytes = writer.bytes();
      const own = nodeRunner();
      const reader = openReader(own, DOC_LIMITS);
      try {
        const of = async (page: number) => {
          const input = { bytes, page, cut: 'whole' as const, places: [{ box: ALL, margin: 0 }] };
          const result = await reader.run({ task: 'draw', input });
          if (!result.ok) throw new Error(result.code);
          expect(result.hiddenText).toBe('none');
          return result.pictures.map(({ jpeg }) => jpeg);
        };
        const [first, second, again] = [await of(1), await of(2), await of(1)];
        expect([first.length, second.length]).toEqual([2, 2]);
        expect(first).toEqual(again);
        expect(first[0]).not.toEqual(second[0]);
        const page = await reader.run({ task: 'draw', input: { bytes, page: 2 } });
        if (!page.ok) throw new Error(page.code);
        const { image }: { image: PageImage } = page;
        expect(difference(second[1] as Uint8Array, image.jpeg)).toBeLessThanOrEqual(MOST);
        expect(own.pids).toHaveLength(1);
      } finally {
        await reader.close();
      }
    },
    SPAWN_TIMEOUT,
  );
});
