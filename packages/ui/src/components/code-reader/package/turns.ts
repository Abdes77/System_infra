// Which attempt a frame of the camera gets. Each one looks at the frame from other angles, so a
// code that lies still is read again only when its angle comes round, and between two such frames
// it would seem to have gone away. So the attempt that last read something gets every other frame,
// while the frames between go on through the angles for another code. A bar code counts after two
// equal readings (`confirm.ts`), so the frame after one that found a bar code is looked at the
// same way once more.
import type { CodeFormat, FoundCode } from '../types.ts';

/** Bar codes of lines; the others correct their own errors and count at once. */
export const isLines = (format: CodeFormat) =>
  format === 'code_128' || format === 'code_39' || format === 'ean_13' || format === 'ean_8';

/** So often in a row the kept attempt may read nothing until it is given up. Chosen, not measured. */
const MISSES = 4;

export function createTurns() {
  // Its own count from 0: the page counts since the camera opened, and this way may come in later.
  let attempt = -1;
  /** The one of the last frame. */
  let given = -1;
  /** The one that last read something. */
  let kept: number | null = null;
  /** How often in a row the kept one read nothing since. */
  let misses = 0;
  let again = false;

  return {
    /** The attempt for the next frame. */
    next(): number {
      if (again) again = false;
      else if (kept !== null && given !== kept) given = kept;
      else {
        attempt += 1;
        given = attempt;
      }
      return given;
    },
    /** What that attempt read. */
    read(codes: readonly FoundCode[]): void {
      if (codes.length > 0) {
        // One that read a code the last time too needs no second look.
        const known = given === kept && misses === 0;
        again = !known && codes.some((code) => isLines(code.format));
        kept = given;
        misses = 0;
      } else if (given === kept) {
        misses += 1;
        if (misses === MISSES) kept = null;
      }
    },
  };
}
