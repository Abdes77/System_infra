// `drawPage` (design 10.1). The page is drawn in a process of its own, which the caller's runner
// starts, as for `readDocument`.
import { DOC_LIMITS, type DocLimits } from '../limits.ts';
import { openReader } from '../process/parent.ts';
import type { PageImage, ReaderRunner, Turn } from '../types.ts';
import { checkImage } from './bands.ts';
import { DocReadError, NO_SUCH_PAGE } from './errors.ts';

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
  { bytes, page, width, turn = 0, signal }: DrawPageInput,
  runner: ReaderRunner,
  limits: DocLimits,
): Promise<PageImage> {
  const isCount = (value: number) => Number.isSafeInteger(value) && value >= 1;
  if (!isCount(page)) throw new RangeError('pages are counted from 1');
  if (width !== undefined && !isCount(width)) throw new RangeError('the width is a whole number');
  if (![0, 90, 180, 270].includes(turn)) throw new RangeError('a turn is 0, 90, 180 or 270');
  if (signal?.aborted) throw new DocReadError('time');
  if (bytes.length === 0) throw new DocReadError('empty');
  if (bytes.length > limits.maxBytes) throw new DocReadError('too_large');

  const reader = openReader(runner, limits);
  try {
    const input = { bytes, page, turn, ...(width !== undefined && { width }) };
    const drawn = await reader.run({ task: 'draw', input }, signal);
    if (!drawn.ok) {
      if (drawn.detail === NO_SUCH_PAGE) throw new RangeError('the document has no such page');
      throw new DocReadError(drawn.code);
    }
    const { image } = drawn;
    if (image.page !== page || image.turn !== turn) throw new DocReadError('corrupt');
    checkImage(image);
    return image;
  } finally {
    await reader.close();
  }
}
