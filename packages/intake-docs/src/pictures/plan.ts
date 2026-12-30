// Which pictures are cut out of a drawn page, and where each of them is: numbers only. The reading
// process cuts by this plan and the caller expects by it, so nothing here loads the canvas (design
// D5, 10.1; Q40.700). Fractions are of the upright page, whichever way it was turned.
import type { Band, Box, Cut, Turn } from '../types.ts';
import type { Rect, Size } from './sizes.ts';

/** A band of a page 1,344 wide takes at most 48 x 32 = 1,536 picture tokens. */
const BAND_HEIGHT = 896;
/** So much of the band before is in a band again. What is no higher than this stands whole in one of
 * them, wherever it begins: a line, and also a heading with the first entry under it (up to 147 rows in
 * a scan). An entry cut off from its heading would be read under the heading before it. */
const OVERLAP = 150;
/** The provider counts a token for each square of 28 pixels, and shrinks a picture over these. */
const TOKEN_SIDE = 28;
const MAX_TOKENS = 1_536;
const MAX_SIDE = 1_568;
const MARGIN = 0.01;

type Point = [number, number];

/** Where a point of the turned picture is on the upright page, and the other way. */
const UPRIGHT: Record<Turn, (x: number, y: number) => Point> = {
  0: (x, y) => [x, y],
  90: (x, y) => [y, 1 - x],
  180: (x, y) => [1 - x, 1 - y],
  270: (x, y) => [1 - y, x],
};
const TURNED: Record<Turn, (x: number, y: number) => Point> = {
  0: UPRIGHT[0],
  90: UPRIGHT[270],
  180: UPRIGHT[180],
  270: UPRIGHT[90],
};

/** Into 0 to 1; what is no number is 0. */
const part = (value: number): number => Math.min(1, Math.max(0, value || 0));

/** A box through one of the ways above: its sides in order and inside of the page. */
function through(way: (x: number, y: number) => Point, { x0, y0, x1, y1 }: Box): Box {
  const [ax, ay] = way(part(x0), part(y0));
  const [bx, by] = way(part(x1), part(y1));
  return {
    x0: Math.min(ax, bx),
    y0: Math.min(ay, by),
    x1: Math.max(ax, bx),
    y1: Math.max(ay, by),
  };
}

/** The largest size of the same shape that no model shrinks. */
function wholeSize({ width, height }: Size): Size {
  const longer = Math.max(width, height);
  for (let side = Math.min(longer, MAX_SIDE); side > 1; side--) {
    const size = {
      width: Math.max(1, Math.round((width * side) / longer)),
      height: Math.max(1, Math.round((height * side) / longer)),
    };
    const tokens = Math.ceil(size.width / TOKEN_SIDE) * Math.ceil(size.height / TOKEN_SIDE);
    if (tokens <= MAX_TOKENS) return size;
  }
  return { width: 1, height: 1 };
}

/** The pixels that show the fractions `from` to `to` of a side, one at least: where they begin, and
 * how many they are. */
function span(from: number, to: number, side: number): [start: number, length: number] {
  const start = Math.min(side - 1, Math.floor(from * side));
  return [start, Math.max(1, Math.min(side, Math.ceil(to * side)) - start)];
}

/** A place of the page as the plan takes it. `margin` is in fractions of the page too. */
export interface PlaceToCut {
  box: Box;
  margin?: number;
}

/** The same place in numbers from 0 to 1, whatever was given: JSON has no NaN and no infinity, and
 * the reading process must see what the caller sees. */
export const tidyPlace = ({ box, margin = MARGIN }: PlaceToCut): Required<PlaceToCut> => ({
  box: through(UPRIGHT[0], box),
  margin: part(margin),
});

/** What stands at a place, with a little around it. */
function placeRect({ width: across, height: down }: Size, turn: Turn, place: PlaceToCut): Rect {
  const { box, margin } = tidyPlace(place);
  const { x0, y0, x1, y1 } = through(TURNED[turn], {
    x0: box.x0 - margin,
    y0: box.y0 - margin,
    x1: box.x1 + margin,
    y1: box.y1 + margin,
  });
  const [x, width] = span(x0, x1, across);
  const [y, height] = span(y0, y1, down);
  return { x, y, width, height };
}

/** One picture of a drawn page. */
export interface Planned {
  /** The end of its id, for a piece; a place has none. */
  name?: string;
  /** What it shows, in pixels of the drawn page. */
  from: Rect;
  /** The size of its JPEG. */
  to: Size;
}

/** The pieces of a page from top to bottom, each beginning a little over the end of the one before
 * and in a size no model shrinks. */
function bands({ width, height: all }: Size): Planned[] {
  const out: Planned[] = [];
  for (let y = 0, end = 0; end < all; y = end - OVERLAP) {
    end = Math.min(all, y + BAND_HEIGHT);
    const to = { width, height: end - y };
    out.push({ name: `${out.length + 1}`, from: { x: 0, y, ...to }, to });
  }
  return out;
}

function pieces(size: Size, cut: Cut): Planned[] {
  if (cut === 'none') return [];
  if (cut === 'bands') return bands(size);
  if (cut === 'whole') {
    return [{ name: 'whole', from: { x: 0, y: 0, ...size }, to: wholeSize(size) }];
  }
  return cut.strips.map(({ from: top, share }, i) => {
    const [y, height] = span(top, top + share, size.height);
    const from = { x: 0, y, width: size.width, height };
    return { name: `s${i + 1}`, from, to: wholeSize(from) };
  });
}

/** Every picture of a page that was drawn at `size`, in their order: the pieces, then the places. */
export function cutPlan(
  size: Size,
  { turn, cut, places = [] }: { turn: Turn; cut: Cut; places?: readonly PlaceToCut[] },
): Planned[] {
  const { width, height } = size;
  return [
    ...pieces({ width, height }, cut),
    ...places.map((place) => {
      const from = placeRect(size, turn, place);
      return { from, to: { width: from.width, height: from.height } };
    }),
  ];
}

/** A piece of the plan with its JPEG, as the caller gets it. */
export function bandOf(
  { page, turn, height: all }: Size & { page: number; turn: Turn },
  { name, from, to }: Planned,
  jpeg: Uint8Array,
): Band {
  // Which part of the drawn page it shows, from its top and of its height.
  const [top, share] = [from.y / all, from.height / all];
  return {
    id: `${page}-${turn}-${name}`,
    page,
    turn,
    jpeg,
    width: to.width,
    height: to.height,
    toPage: ({ x0, y0, x1, y1 }) =>
      through(UPRIGHT[turn], {
        x0,
        y0: top + part(y0) * share,
        x1,
        y1: top + part(y1) * share,
      }),
  };
}
