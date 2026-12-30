// The seam through which the reading of tables out of documents gets pictures of pages (TIMPU3),
// and the check of what comes back. The server parses no document and decodes no picture
// (part-40.md 15.1): only types of `@erp/intake-docs` here. Who draws stands behind `PageSource`;
// its one implementation is test code, until a reader's own call takes its place.
//
// Hidden text. A picture that shows text which a person may not see is not sent: `hiddenText` of a
// drawn page says whether it does, and everything but `none`, also a missing field, means "hold
// back" (the caller does that). The limit: the field knows text objects only. Faint writing that is
// part of a scan's or a photo's own pixels is not found.
import type { Band, Box, Turn } from '@erp/intake-docs';
import { imageDimensionsFromData } from 'image-dimensions';
import { checkFiles } from '../../adapters/model-files.ts';
import { type BandPiece, LIMITS, type Limits, type WholePiece } from './types.ts';

export type HiddenState = 'none' | 'some' | 'unknown';
/** Fractions of the height of the page as it was drawn and turned. */
export interface Strip {
  from: number;
  share: number;
}
export type Cut = 'bands' | 'whole' | { strips: Strip[] }; // 1 to 20 strips
export interface DrawInput {
  page: number;
  turn: Turn;
  width: number;
  cut: Cut;
  signal?: AbortSignal;
}
export interface DrawnPieces {
  page: number;
  turn: Turn;
  width: number;
  height: number;
  pieces: Band[];
  hiddenText?: HiddenState;
}
/** The bytes of a drawing belong to the caller: a source never writes into them again. */
export interface PageSource {
  draw(input: DrawInput): Promise<DrawnPieces>;
}

/** What `draw` rejects with. `again`: another try may help; `never`: this page has no picture. */
export class NoPictureError extends Error {
  readonly how: 'again' | 'never';

  constructor(how: 'again' | 'never') {
    super(`no picture of the page (${how})`);
    this.name = 'NoPictureError';
    this.how = how;
  }
}

/** The strip of a whole band, from its place on the upright page. */
export function stripOf(turn: Turn, onPage: Box): Strip {
  const { x0, y0, x1, y1 } = onPage;
  if (turn === 0) return { from: y0, share: y1 - y0 };
  if (turn === 90) return { from: x0, share: x1 - x0 };
  if (turn === 180) return { from: 1 - y1, share: y1 - y0 };
  return { from: 1 - x1, share: x1 - x0 };
}

/** The bands of a drawn page of this height in pixel rows: `bandRows` high, each beginning
 * `bandOverlapRows` over the end of the one before, the last one shorter. */
export function bandStrips(height: number, limits?: Partial<Limits>): Strip[] {
  const { bandRows, bandOverlapRows } = { ...LIMITS, ...limits };
  const strips: Strip[] = [];
  if (!Number.isSafeInteger(height) || height < 1) return strips;
  for (let top = 0, end = 0; end < height; top = end - bandOverlapRows) {
    end = Math.min(height, top + bandRows);
    strips.push({ from: top / height, share: (end - top) / height });
  }
  return strips;
}

/** `height`: of the drawn page. The id names the pixel rows. */
export function bandPiece(page: number, turn: Turn, strip: Strip, height: number): BandPiece {
  const y0 = strip.from;
  const y1 = strip.from + strip.share;
  const id = `b${page}-${turn}-${Math.round(y0 * height)}-${Math.round(y1 * height)}`;
  return { id, page, kind: 'band', turn, y0, y1 };
}

export function wholePiece(page: number, turn: Turn): WholePiece {
  return { id: `w${page}-${turn}`, page, kind: 'whole', turn };
}

/** Two halves of whole pixel rows with the same overlap as bands; null when a half would have fewer
 * than `smallestBandRows` rows. */
export function halveBand(
  piece: BandPiece,
  height: number,
  limits?: Partial<Limits>,
): [BandPiece, BandPiece] | null {
  const { bandOverlapRows, smallestBandRows } = { ...LIMITS, ...limits };
  const top = Math.round(piece.y0 * height);
  const bottom = Math.round(piece.y1 * height);
  const half = Math.ceil((bottom - top + bandOverlapRows) / 2);
  if (half < smallestBandRows || half >= bottom - top) return null;
  const part = (from: number): BandPiece =>
    bandPiece(piece.page, piece.turn, { from: from / height, share: half / height }, height);
  return [part(top), part(bottom - half)];
}

const isCount = (value: number, most = Number.MAX_SAFE_INTEGER): boolean =>
  Number.isSafeInteger(value) && value >= 1 && value <= most;

/** Under one pixel row, by more than fractions of a height lose in rounding. */
const UNDER_A_ROW = 1 - 1e-6;

/** Whether this piece stands where it was asked for and has that size. */
function isAt(piece: Band, drawn: DrawnPieces, want: Strip | null): boolean {
  if (piece.page !== drawn.page || piece.turn !== drawn.turn) return false;
  const got = stripOf(piece.turn, piece.toPage({ x0: 0, y0: 0, x1: 1, y1: 1 }));
  // Within a pixel row; also false for what is no number.
  const near = (rows: number, wanted: number): boolean => Math.abs(rows - wanted) < UNDER_A_ROW;
  const rows = drawn.height;
  const { from, share } = want ?? { from: 0, share: 1 };
  if (!near(got.from * rows, from * rows)) return false;
  if (!near((got.from + got.share) * rows, (from + share) * rows)) return false;
  if (!isCount(piece.width) || !isCount(piece.height)) return false;
  // The whole page may be given in any size.
  return !want || (piece.width === drawn.width && near(piece.height, share * rows));
}

/** Whether the picture has the size the piece states: the model is told that size, and the places
 * in its answer are read by it. From the header, nothing is decoded. */
function isStatedSize({ jpeg, width, height }: Band): boolean {
  const size = imageDimensionsFromData(jpeg);
  return size?.width === width && size.height === height;
}

/**
 * `other`: not what was asked for; `refused`: a piece the adapter would refuse (`checkFiles`).
 * `asked.height`: how high the page was drawn in an earlier run. `hiddenText` is not judged here.
 * Throws nothing, whatever it is given.
 */
export function checkDrawn(
  asked: DrawInput & { height?: number },
  drawn: DrawnPieces,
): 'fits' | 'other' | 'refused' {
  try {
    const { width, height, pieces } = drawn;
    if (drawn.page !== asked.page || drawn.turn !== asked.turn) return 'other';
    if (!isCount(width, asked.width) || !isCount(height, LIMITS.drawnPixels / width)) {
      return 'other';
    }
    if (asked.height !== undefined && height !== asked.height) return 'other';
    const { cut } = asked;
    let wanted: (Strip | null)[];
    if (cut === 'bands') wanted = bandStrips(height);
    else wanted = cut === 'whole' ? [null] : cut.strips;
    if (!Array.isArray(pieces) || pieces.length !== wanted.length) return 'other';
    if (!wanted.every((want, at) => isAt(pieces[at] as Band, drawn, want))) return 'other';
    try {
      // One by one: the limit of files is that of one message.
      for (const { jpeg } of pieces) checkFiles([{ mediaType: 'image/jpeg', bytes: jpeg }]);
    } catch {
      return 'refused';
    }
    return pieces.every(isStatedSize) ? 'fits' : 'other';
  } catch {
    return 'other';
  }
}
