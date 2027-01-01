// What the tests of picture pages share (TIMPU3S04): documents of made-up scans, a source that
// "draws" them without a process (a JPEG here is a header with a size), and a model that sees
// perfectly: it knows a picture by its bytes, and answers what stands wholly in it. No real drawing,
// so these tests stay fast; page-source.test.ts draws.
import type { Band, Box, DocPage, FoundTable, Turn } from '@erp/intake-docs';
import type { ModelTurn } from '../../../src/adapters/model.ts';
import { openingSchema } from '../../../src/intake/documents/answer.ts';
import { toBundle } from '../../../src/intake/documents/bundle.ts';
import type { ReadResult } from '../../../src/intake/documents/extract.ts';
import {
  bandPiece,
  bandStrips,
  type DrawInput,
  type DrawnPieces,
  type PageSource,
  type Strip,
  wholePiece,
} from '../../../src/intake/documents/pictures.ts';
import type {
  DocLine,
  ExtractedRow,
  ExtractState,
  Layout,
} from '../../../src/intake/documents/types.ts';
import {
  type Asked,
  askedPieces,
  dishes,
  freshState,
  type Options,
  read,
  rightModel,
  START,
  turnOf,
  type World,
  world,
} from './extract-support.ts';

// ---------- the document ----------

/** What stands on a made-up scan: dishes, one below the other, with their prices. */
interface Facts {
  /** How far the page has to be turned until its writing stands upright. */
  turn: Turn;
  layout: Layout;
  first: number;
  count: number;
}
interface MadeUpPage {
  page: DocPage;
  lines: DocLine[];
  facts?: Facts;
}
export interface MadeUp {
  pages: DocPage[];
  lines: DocLine[];
  facts: Map<number, Facts>;
}

/** A picture page of 30 dishes, as high as A4: three bands. */
export function scan(
  page: number,
  first: number,
  { width = 595, height = 842, ...more }: Partial<Facts> & { width?: number; height?: number } = {},
): MadeUpPage {
  return {
    page: { page, kind: 'picture', width, height },
    lines: [],
    facts: { turn: 0, layout: 'table', first, count: 30, ...more },
  };
}

/** A page of text with dishes, one a line. Its line numbers are those of its dishes. */
export const textPage = (page: number, first: number, count = 20): MadeUpPage => ({
  page: { page, kind: 'text', width: 595, height: 842 },
  lines: dishes(count, first, page),
});

export const documentOf = (...pages: MadeUpPage[]): MadeUp => ({
  pages: pages.map(({ page }) => page),
  lines: pages.flatMap(({ lines }) => lines),
  facts: new Map(pages.flatMap(({ page, facts }) => (facts ? [[page.page, facts] as const] : []))),
});

export const foundTable = (page: number, dish: number): FoundTable => ({
  number: 1,
  page,
  table: { name: 'Menu', columns: ['Dish', 'Price'], rows: [[`Dish ${dish}`, `${dish}.50`]] },
  places: [[null, null]],
});

// ---------- the source ----------

/** What a picture shows, found by its bytes. */
interface Shown {
  page: number;
  turn: Turn;
  strip: Strip;
  /** Of the whole drawn page. */
  rows: number;
  isWhole: boolean;
  width: number;
  height: number;
}
const shownBy = new WeakMap<Uint8Array, Shown>();

const headers = new Map<string, readonly number[]>();
/** The header of a baseline JPEG of this size, which is what the adapter reads of one. */
export function jpegOf(width: number, height: number, words = ''): Uint8Array {
  const key = `${width} ${height}`;
  let header = headers.get(key);
  if (!header) {
    const two = (n: number) => [n >> 8, n & 255];
    const frame = [0xff, 0xc0, 0, 17, 8, ...two(height), ...two(width), 3, 1, 34, 0, 2, 17, 1];
    header = [0xff, 0xd8, ...frame, 3, 17, 1, 0xff, 0xd9];
    headers.set(key, header);
  }
  return Uint8Array.from([...header, ...Buffer.from(words)]);
}

/** From a place on the drawn and turned page to the page as the file shows it. */
function upright(turn: Turn, { x0, y0, x1, y1 }: Box): Box {
  if (turn === 0) return { x0, y0, x1, y1 };
  if (turn === 90) return { x0: y0, y0: 1 - x1, x1: y1, y1: 1 - x0 };
  if (turn === 180) return { x0: 1 - x1, y0: 1 - y1, x1: 1 - x0, y1: 1 - y0 };
  return { x0: 1 - y1, y0: x0, x1: 1 - y0, y1: x1 };
}

function pieceOf(
  shown: Omit<Shown, 'width' | 'height'>,
  size: { width: number; height: number },
  words = '',
): Band {
  const jpeg = jpegOf(size.width, size.height, words);
  shownBy.set(jpeg, { ...shown, ...size });
  const { from, share } = shown.strip;
  return {
    id: 'made-up',
    page: shown.page,
    turn: shown.turn,
    jpeg,
    ...size,
    toPage: ({ x0, y0, x1, y1 }) =>
      upright(shown.turn, { x0, y0: from + y0 * share, x1, y1: from + y1 * share }),
  };
}

/** The field `hiddenText` is not there at all. */
export const MISSING = Symbol('missing');

export interface SourceOptions {
  /** What is stated of hidden text; `none` without it. */
  hidden?: (input: DrawInput, index: number) => unknown;
  /** Changes, delays or refuses a drawing. */
  change?: (
    drawn: DrawnPieces,
    input: DrawInput,
    index: number,
  ) => DrawnPieces | Promise<DrawnPieces>;
  /** Stands in the bytes of every picture. */
  words?: string;
}
export interface MadeUpSource extends PageSource {
  readonly drawn: DrawInput[];
  /** The most drawings under way at once. */
  most: number;
}

export function sourceOf(document: MadeUp, options: SourceOptions = {}): MadeUpSource {
  const { hidden = () => 'none', change = (drawn) => drawn, words } = options;
  let now = 0;
  const made: MadeUpSource = {
    drawn: [],
    most: 0,
    async draw(input) {
      const index = made.drawn.push(input) - 1;
      now += 1;
      made.most = Math.max(made.most, now);
      try {
        const { page, turn, width, cut } = input;
        const size = document.pages.find((one) => one.page === page) as DocPage;
        const [w, h] = turn % 180 === 0 ? [size.width, size.height] : [size.height, size.width];
        const rows = Math.ceil((h * width) / w);
        const strips = cut === 'bands' ? bandStrips(rows) : cut === 'whole' ? [] : cut.strips;
        const pieces = strips.map((strip) =>
          pieceOf(
            { page, turn, strip, rows, isWhole: false },
            { width, height: Math.round(strip.share * rows) },
            words,
          ),
        );
        if (cut === 'whole') {
          const strip = { from: 0, share: 1 };
          const small = { width: 800, height: Math.round((800 * rows) / width) };
          pieces.push(pieceOf({ page, turn, strip, rows, isWhole: true }, small, words));
        }
        const stated = hidden(input, index);
        const drawn = {
          ...{ page, turn, width, height: rows, pieces },
          ...(stated === MISSING ? {} : { hiddenText: stated }),
        } as DrawnPieces;
        return await change(drawn, input, index);
      } finally {
        now -= 1;
      }
    },
  };
  return made;
}

/** What was asked of the source, in words: `1 whole`, `1 bands`, `2 bands at 90`, `1 0-490 812-1302`. */
export const drawings = (source: MadeUpSource): string[] =>
  source.drawn.map(({ page, turn, cut, width }) => {
    const at = turn === 0 ? '' : ` at ${turn}`;
    if (typeof cut === 'string') return `${page} ${cut}${at}`;
    // The made-up scans are A4: their rows from the width.
    const rows = Math.ceil(turn % 180 === 0 ? (842 * width) / 595 : (595 * width) / 842);
    const strips = cut.strips.map(({ from, share }) =>
      [from, from + share].map((part) => Math.round(part * rows)).join('-'),
    );
    return `${page} ${strips.join(' ')}${at}`;
  });

// ---------- the model ----------

const shownIn = ({ input }: Asked): Shown | undefined => {
  const [message] = input.messages;
  const file = message?.role === 'user' ? message.files?.[0] : undefined;
  return file && shownBy.get(file.bytes);
};

/** `look 1`, the id of a piece of a picture, or as `askedPieces` names a request about text. */
export function nameOf(asked: Asked): string {
  const shown = shownIn(asked);
  if (!shown) return askedPieces([asked])[0] as string;
  const { page, turn, strip, rows, isWhole } = shown;
  if (asked.input.output === openingSchema) return `look ${page}`;
  return (isWhole ? wholePiece(page, turn) : bandPiece(page, turn, strip, rows)).id;
}

/** The entries that stand wholly in the picture; none when the page lies wrong. */
function rowsIn({ page, turn, strip, rows, width, height }: Shown, facts: Facts) {
  if (facts.layout === 'none' || facts.turn !== turn) return [];
  const [top, bottom] = [strip.from * rows, (strip.from + strip.share) * rows];
  const scale = height / (bottom - top);
  const step = Math.floor((rows - 80) / facts.count);
  if (step < 30) throw new Error(`test: too many dishes on page ${page}`);
  return Array.from({ length: facts.count }, (_, i) => i).flatMap((i) => {
    const y = 40 + i * step;
    if (y < top || y + 28 > bottom) return [];
    const number = facts.first + i;
    return [
      {
        box: [50, (y - top) * scale, width - 50, (y + 28 - top) * scale],
        cells: [`Dish ${number}`, `${number}.50`],
        unsure: [],
      },
    ];
  });
}

/** The right answer about a picture. */
export function seen(asked: Asked, document: MadeUp): unknown {
  const shown = shownIn(asked) as Shown;
  const facts = document.facts.get(shown.page) as Facts;
  if (asked.input.output === openingSchema) {
    return facts.layout === 'none'
      ? { tables: [], layout: 'none', turn: 0 }
      : {
          tables: [{ name: '', columns: ['Dish', 'Price'] }],
          layout: facts.layout,
          turn: facts.turn,
        };
  }
  const rows = rowsIn(shown, facts);
  const half = shown.width / 2;
  const columns = [
    { name: 'Dish', left: 50, right: half },
    { name: 'Price', left: half, right: shown.width - 50 },
  ];
  return { tables: rows.length === 0 ? [] : [{ table: 't1', columns, rows }] };
}

/** Another answer than the right one; `undefined`: the right one. */
export type Instead = (
  name: string,
  asked: Asked,
  index: number,
) => ModelTurn | undefined | Promise<ModelTurn | undefined>;
export const FAILED = (): ModelTurn => turnOf(undefined);

export interface PictureWorld extends World {
  /** The turns so far, by name. */
  names: () => string[];
}

export function pictureWorld(document: MadeUp, instead: Instead = () => undefined): PictureWorld {
  const made = world(
    async (asked, index) =>
      (await instead(nameOf(asked), asked, index)) ??
      (shownIn(asked) ? turnOf(seen(asked, document)) : rightModel(asked, index)),
  );
  return Object.assign(made, { names: () => made.asked.map(nameOf) });
}

// ---------- the reading ----------

/** One run over all pages, with pictures, unless `options` say otherwise. */
export const readPictures = (
  document: MadeUp,
  source: PageSource,
  state: ExtractState = freshState(),
  options: Options = {},
): Promise<ReadResult> =>
  read(document.lines, state, {
    pages: document.pages.map(({ page }) => page),
    setting: 'all',
    pictures: { source, pages: document.pages },
    ...options,
  });

/** The dishes of each table of the bundle. */
export const dishesIn = (
  { state, rows }: { state: ExtractState; rows: readonly ExtractedRow[] },
  tables: readonly FoundTable[] = [],
): unknown[][] =>
  toBundle(state, rows, tables).tables.map((table) => table.rows.map(([dish]) => dish));

/** Everything a state has open, text first. */
export const openIds = ({ open, openPictures = [] }: ExtractState): string[] =>
  [...open, ...openPictures].map(({ piece }) => piece.id);

/** Text, a scan, text: stopped when the first piece of text and all three bands had failed, so that
 * pieces of both kinds are open. Page 3 was not asked about yet. */
export async function bothOpen(): Promise<{ document: MadeUp; state: ExtractState }> {
  const document = documentOf(textPage(1, 1), scan(2, 21), textPage(3, 51));
  const made = pictureWorld(document, (name) => {
    if (name === 'opening' || name.startsWith('look')) return undefined;
    made.clock.now = START + 3_600_000 - 9_999;
    return FAILED();
  });
  const { state } = await readPictures(document, sourceOf(document));
  return { document, state: throughJson(state) };
}

export const throughJson = (state: ExtractState): ExtractState =>
  JSON.parse(JSON.stringify(state)) as ExtractState;
