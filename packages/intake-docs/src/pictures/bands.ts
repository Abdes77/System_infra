// The pictures a model gets of a drawn page, cut out of it in the caller's process: bands, the
// whole, a crop (design D5, 10.1). Fractions are of the upright page, whichever way it was turned.
import type { Image } from '@napi-rs/canvas';
import type { Band, Box, PageImage, Turn } from '../types.ts';
import {
  encoded,
  forget,
  hasLastRow,
  headerSize,
  isDrawable,
  oneBaselineJpeg,
  pictureOf,
  type Size,
  whiteCanvas,
} from './canvas.ts';
import { DocReadError } from './errors.ts';

/** A band of a page 1,344 wide takes at most 48 x 32 = 1,536 picture tokens. */
const BAND_HEIGHT = 896;
/** So much of the band before is in a band again: a line cut by one is whole in the other. */
const OVERLAP = 84;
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

/** Throws when the picture is not what its page says. It comes from the process that read a
 * stranger's bytes, so its header is looked at before anything here decodes it. */
export function checkImage({ jpeg, width, height }: PageImage): void {
  const size = headerSize(jpeg);
  const isJpeg = jpeg[0] === 0xff && jpeg[1] === 0xd8;
  if (!isJpeg || size?.width !== width || size.height !== height) throw new DocReadError('corrupt');
  if (!isDrawable(size)) throw new DocReadError('picture_too_large');
  // The native decoder sees only one whole baseline JPEG as our own encoder writes it: its bytes
  // bounded, no foreign marker, profile, thumbnail or anything behind its end (TIMPU1S17).
  if (!oneBaselineJpeg(jpeg, width, height)) throw new DocReadError('corrupt');
}

/** Gives `use` the decoded picture, whose memory is given back after it: for each value of a page
 * one is decoded. */
function withPicture<Result>(image: PageImage, use: (picture: Image) => Result): Result {
  checkImage(image);
  const picture = pictureOf(image.jpeg);
  if (!picture) throw new DocReadError('corrupt');
  try {
    // One that cannot be decoded, or is cut off, would be drawn as white paper.
    if (picture.width !== image.width || picture.height !== image.height || !hasLastRow(picture)) {
      throw new DocReadError('corrupt');
    }
    return use(picture);
  } finally {
    forget(picture);
  }
}

/** A part of the picture in whole pixels, as a JPEG of the size `to`. */
function cut(picture: Image, from: Size & { x: number; y: number }, to: Size = from): Uint8Array {
  const { canvas, context } = whiteCanvas(to);
  context.drawImage(
    picture,
    ...([from.x, from.y, from.width, from.height] as const),
    ...([0, 0, to.width, to.height] as const),
  );
  return encoded(canvas);
}

/** `from` and `share`: which part of the picture the band shows, from its top and of its height. */
function band(
  { page, turn }: PageImage,
  name: string | number,
  picture: Size & { jpeg: Uint8Array },
  { from, share }: { from: number; share: number },
): Band {
  return {
    id: `${page}-${turn}-${name}`,
    page,
    turn,
    ...picture,
    toPage: ({ x0, y0, x1, y1 }) =>
      through(UPRIGHT[turn], {
        x0,
        y0: from + part(y0) * share,
        x1,
        y1: from + part(y1) * share,
      }),
  };
}

/** The page from top to bottom in pieces no model shrinks, each beginning a little over the end of
 * the one before. Throws a `DocReadError` when `image` is not one `drawPage` gave. */
export function cutBands(image: PageImage): Band[] {
  const { width, height: all } = image;
  return withPicture(image, (picture) => {
    const bands: Band[] = [];
    for (let y = 0, end = 0; end < all; y = end - OVERLAP) {
      end = Math.min(all, y + BAND_HEIGHT);
      const height = end - y;
      const jpeg = cut(picture, { x: 0, y, width, height });
      const shows = { from: y / all, share: height / all };
      bands.push(band(image, bands.length + 1, { jpeg, width, height }, shows));
    }
    return bands;
  });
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

/** The whole page in one picture. Throws as `cutBands`. */
export function wholeImage(image: PageImage): Band {
  const { width, height } = image;
  const size = wholeSize(image);
  const jpeg = withPicture(image, (picture) => cut(picture, { x: 0, y: 0, width, height }, size));
  return band(image, 'whole', { jpeg, ...size }, { from: 0, share: 1 });
}

/** What stands at a place of the page, with a little around it. `margin` is in fractions of the page
 * too. Whatever `box` is, there is a picture, of a pixel at least. Throws as `cutBands`. */
export function cropPlace(image: PageImage, box: Box, margin = MARGIN): { jpeg: Uint8Array } {
  const more = part(margin);
  const upright = through(UPRIGHT[0], box);
  const { x0, y0, x1, y1 } = through(TURNED[image.turn], {
    x0: upright.x0 - more,
    y0: upright.y0 - more,
    x1: upright.x1 + more,
    y1: upright.y1 + more,
  });
  const span = (from: number, to: number, side: number): [number, number] => {
    const start = Math.min(side - 1, Math.floor(from * side));
    return [start, Math.max(1, Math.min(side, Math.ceil(to * side)) - start)];
  };
  const [x, width] = span(x0, x1, image.width);
  const [y, height] = span(y0, y1, image.height);
  return { jpeg: withPicture(image, (picture) => cut(picture, { x, y, width, height })) };
}
