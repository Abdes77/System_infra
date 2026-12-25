// Which attempt a frame of the camera gets. Each one looks at the frame from other angles, so a
// code that lies still is read again only when its angle comes round, and between two such frames
// it would seem to have gone away. So an attempt that read something is kept and gets every other
// frame, while the frames between go on through the angles for another code. When no single attempt
// reads all that is in view, two are kept and take turns. A bar code counts after two equal
// readings (`confirm.ts`), so the frame after one that found a bar code is looked at the same way
// once more.
import type { CodeFormat, FoundCode } from '../types.ts';

/** Bar codes of lines; the others correct their own errors and count at once. */
export const isLines = (format: CodeFormat) =>
  format === 'code_128' || format === 'code_39' || format === 'ean_13' || format === 'ean_8';

/** So often in a row a kept attempt may read nothing until it is given up. Chosen, not measured. */
export const MISSES = 4;
/** With more, each would come round too seldom. */
const MOST_KEPT = 2;

interface Kept {
  attempt: number;
  /** The codes it read the last time; empty when it read nothing then. */
  names: readonly string[];
  /** How often in a row it read nothing since. */
  misses: number;
}

const nameOf = ({ format, text }: FoundCode) => `${format} ${text}`;

export function createTurns() {
  // Its own count from 0: the page counts since the camera opened, and this way may come in later.
  let attempt = -1;
  /** The one of the last frame. */
  let given = -1;
  /** The one that waits longest comes first. */
  let kept: Kept[] = [];
  let again = false;

  return {
    /** The attempt for the next frame. */
    next(): number {
      const [first] = kept;
      if (again) again = false;
      else if (first && kept.every((one) => one.attempt !== given)) given = first.attempt;
      else {
        attempt += 1;
        given = attempt;
      }
      return given;
    },
    /** What that attempt read. */
    read(codes: readonly FoundCode[]): void {
      const own = kept.find((one) => one.attempt === given);
      const others = kept.filter((one) => one !== own);
      if (codes.length === 0) {
        const misses = (own?.misses ?? 0) + 1;
        if (own) kept = misses < MISSES ? [...others, { ...own, names: [], misses }] : others;
        return;
      }
      const names = codes.map(nameOf);
      const isElsewhere = (name: string) => others.some((one) => one.names.includes(name));
      // One that was read the last time too needs no second look. Another one does, also when it
      // took the place of the first: a slow reader comes back too late for the 1.5 s.
      again = codes.some(
        (code, i) =>
          isLines(code.format) &&
          !own?.names.includes(names[i] ?? '') &&
          !isElsewhere(names[i] ?? ''),
      );
      // Nearly every attempt reads a QR code: one that reads nothing else takes no place away.
      if (names.every(isElsewhere)) {
        kept = others;
        return;
      }
      const useful = others.filter((one) => !one.names.every((name) => names.includes(name)));
      kept = [...useful, { attempt: given, names, misses: 0 }].slice(-MOST_KEPT);
    },
  };
}
