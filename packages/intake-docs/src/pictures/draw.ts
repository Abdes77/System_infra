// `drawPage` and `drawCuts` (design 10.1, Q40.700). The page is drawn, and cut, in a process of its
// own, which the caller's runner starts, as for `readDocument`. Nothing here decodes a picture or
// loads the canvas.
import { DOC_LIMITS, type DocLimits } from '../limits.ts';
import { openReader, type Reader } from '../process/parent.ts';
import type { Box, Cut, DocErrorCode, DrawnCuts, PageImage, ReaderRunner, Turn } from '../types.ts';
import { DocReadError, NO_SUCH_PAGE } from './errors.ts';
import { bandOf, tidyPlace } from './plan.ts';
import { checkImage } from './sizes.ts';

export interface DrawPageInput {
  bytes: Uint8Array;
  /** From 1. */
  page: number;
  /** Of the picture, in pixels; 1,344 when it is not given. */
  width?: number;
  /** Clockwise, of the page as it is shown. */
  turn?: Turn;
  signal?: AbortSignal;
}

/**
 * A page of a PDF, or a photo, as a JPEG with nothing in it but what a person sees. A photo smaller
 * than `width` is made at most twice as wide as it is. Rejects with a `DocReadError` when there is
 * no picture: `time` when it was ended by `signal` or took too long, `picture_too_large` also when
 * the drawn page would have over 12,000,000 pixels (a narrower one can fit). Rejects with a
 * `RangeError` for a page the document does not have.
 */
export function drawPage(input: DrawPageInput, runner: ReaderRunner): Promise<PageImage> {
  return drawWith(input, runner, DOC_LIMITS);
}

/** `drawPage` within other limits; for the tests, not exported from the package. */
export async function drawWith(
  input: DrawPageInput,
  runner: ReaderRunner,
  limits: DocLimits,
): Promise<PageImage> {
  const { bytes, page, width, turn = 0, signal } = input;
  checkPage(input);
  const job = { bytes, page, turn, ...(width !== undefined && { width }) };
  const { image } = await ask(input, runner, limits, (reader) =>
    reader.run({ task: 'draw', input: job }, signal),
  );
  if (image.page !== page || image.turn !== turn) throw new DocReadError('corrupt');
  checkImage(image);
  return image;
}

/** The caller's mistakes are told before a process is started. */
function checkPage({ page, width, turn = 0 }: DrawPageInput): void {
  const isCount = (value: number) => Number.isSafeInteger(value) && value >= 1;
  if (!isCount(page)) throw new RangeError('pages are counted from 1');
  if (width !== undefined && !isCount(width)) throw new RangeError('the width is a whole number');
  if (![0, 90, 180, 270].includes(turn)) throw new RangeError('a turn is 0, 90, 180 or 270');
}

/** Has one job done in a process of its own; throws when there is no answer. */
async function ask<Answer extends { ok: true }>(
  { bytes, signal }: DrawPageInput,
  runner: ReaderRunner,
  limits: DocLimits,
  run: (reader: Reader) => Promise<Answer | { ok: false; code: DocErrorCode; detail?: string }>,
): Promise<Answer> {
  if (signal?.aborted) throw new DocReadError('time');
  if (bytes.length === 0) throw new DocReadError('empty');
  if (bytes.length > limits.maxBytes) throw new DocReadError('too_large');
  const reader = openReader(runner, limits);
  try {
    const answer = await run(reader);
    if (answer.ok) return answer;
    if (answer.detail === NO_SUCH_PAGE) throw new RangeError('the document has no such page');
    throw new DocReadError(answer.code);
  } finally {
    await reader.close();
  }
}

// ---------- the pictures of a page ----------

const MAX_STRIPS = 20;
const MAX_PLACES = 20;
/** By so much the two fractions of a strip may be over 1 together: they are sums themselves. */
const SPARE = 1e-9;

export interface DrawCutsInput extends DrawPageInput {
  cut: Cut;
  /** At most 20. `box` is of the upright page, and so is `margin`, what is shown around it: 0.01
   * when it is not given. */
  places?: { box: Box; margin?: number }[];
}

/**
 * The pictures a model gets of a page: the page is drawn once, and its pieces and places are cut out
 * of the drawing where it was drawn. Whatever a box is, there is a picture of a pixel at least; with
 * `none` and no places there is only the size. Rejects as `drawPage`, and with a `RangeError` also
 * for strips or places that cannot be.
 */
export function drawCuts(input: DrawCutsInput, runner: ReaderRunner): Promise<DrawnCuts> {
  return cutWith(input, runner, DOC_LIMITS);
}

/** `drawCuts` within other limits; for the tests, not exported from the package. */
export async function cutWith(
  input: DrawCutsInput,
  runner: ReaderRunner,
  limits: DocLimits,
): Promise<DrawnCuts> {
  const { bytes, page, width, turn = 0, signal } = input;
  checkPage(input);
  // Copies: the plan is worked out once here and once in the reading process, from the same numbers.
  const cut = copyOfCut(input.cut);
  const { places: wanted = [] } = input;
  if (wanted.length > MAX_PLACES) throw new RangeError(`at most ${MAX_PLACES} places`);
  const places = wanted.map(tidyPlace);

  const job = { bytes, page, turn, cut, places, ...(width !== undefined && { width }) };
  const { size, pictures, hiddenText } = await ask(input, runner, limits, (reader) =>
    reader.run({ task: 'draw', input: job }, signal),
  );
  const drawn: DrawnCuts = {
    page,
    turn,
    ...size,
    pieces: [],
    places: [],
    hiddenText,
  };
  for (const { planned, jpeg } of pictures) {
    if (planned.name === undefined) drawn.places.push({ jpeg, ...planned.to });
    else drawn.pieces.push(bandOf(drawn, planned, jpeg));
  }
  return drawn;
}

function copyOfCut(cut: Cut): Cut {
  if (cut === 'none' || cut === 'bands' || cut === 'whole') return cut;
  const strips = cut?.strips?.map(({ from, share }) => ({ from, share }));
  if (!strips) throw new RangeError('a cut is none, bands, whole or strips');
  if (strips.length < 1 || strips.length > MAX_STRIPS) {
    throw new RangeError(`1 to ${MAX_STRIPS} strips`);
  }
  for (const { from, share } of strips) {
    // Said so that NaN is refused too.
    if (!(from >= 0 && from < 1 && share > 0 && from + share <= 1 + SPARE)) {
      throw new RangeError('a strip is a part of the page');
    }
  }
  return { strips };
}
