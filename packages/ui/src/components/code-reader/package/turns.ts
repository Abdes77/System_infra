// Which attempt a frame of the camera gets. Each one looks at the frame from other angles, so a
// code that lies still is read again only when its angle comes round; a bar code counts after two
// equal readings (`confirm.ts`), so the frame after one that held a bar code is looked at the same
// way once more.
import type { CodeFormat, FoundCode } from '../types.ts';

/** Bar codes of lines; the others correct their own errors and count at once. */
export const isLines = (format: CodeFormat) =>
  format === 'code_128' || format === 'code_39' || format === 'ean_13' || format === 'ean_8';

export function createTurns() {
  // Its own count from 0: the page counts since the camera opened, and this way may come in later.
  let attempt = -1;
  let again = false;
  let repeated = false;

  return {
    /** The attempt for the next frame. */
    next(): number {
      repeated = again;
      again = false;
      if (!repeated) attempt += 1;
      return attempt;
    },
    /** What that attempt read. */
    read(codes: readonly FoundCode[]): void {
      again = !repeated && codes.some((code) => isLines(code.format));
    },
  };
}
