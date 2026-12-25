// What the page and the worker say to each other. Apart from the worker's files, so that the page
// does not bring the package with it.
import type { CodeFormat, DetectOptions, FoundCode } from '../types.ts';

/** The most pixels of the longer side the reader looks at. */
export const LONGEST_SIDE = 1280;

/** `id` is never used twice. The first question opens the reader: it gives the formats and no frame. */
export type Question =
  | { id: number; formats: readonly CodeFormat[] }
  | { id: number; frame: ImageBitmap; options: DetectOptions };

/** `failed` without a reason: the text of an error can hold what was read. */
export type Answer = { id: number; codes: FoundCode[] } | { id: number; failed: true };
