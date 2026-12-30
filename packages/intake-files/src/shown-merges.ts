// The merged ranges of a sheet. Only the first cell of one is seen; `<mergeCells>` stands after the
// rows, so a sheet whose count ended early is searched for it as text.
import { EntryFault } from './archive.ts';
import { reference } from './xlsx-sheet.ts';
import { decoded, textOf } from './xml.ts';

export interface Range {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

/** The range of a `ref` such as `A1:C3`; `null` for one that covers no cell or cannot be read. */
export function rangeOf(ref: string): Range | null {
  const [from, to, more] = ref.replaceAll('$', '').trim().split(':');
  if (!from || !to || more !== undefined) return null;
  try {
    const a = reference(from);
    const b = reference(to);
    return {
      top: Math.min(a.row, b.row),
      left: Math.min(a.column, b.column),
      bottom: Math.max(a.row, b.row),
      right: Math.max(a.column, b.column),
    };
  } catch (error) {
    if (error instanceof EntryFault) return null;
    throw error;
  }
}

const WORD = 'mergeCell';
/** No tag of a workbook is longer (`xml.ts`). */
const LONGEST_TAG = 1_048_576;
const ATTRIBUTE = /\s+([^\s=/>"'<]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
const END = /\s*\/?>/y;
const SPACE = /[\s/]/;
const noSteps = () => {};

/**
 * Gives `found` the `ref` of every `mergeCell` tag of a part, wherever it stands, also in a comment:
 * too much left out is right, too little is not.
 */
export async function searchMerges(
  pieces: AsyncIterable<Uint8Array>,
  found: (ref: string) => void,
): Promise<void> {
  let held = '';
  const scan = (isLast: boolean) => {
    let from = 0;
    for (;;) {
      const at = held.indexOf(WORD, from);
      if (at < 0) {
        // The end may be the beginning of the word.
        held = held.slice(Math.max(from, held.length - WORD.length + 1));
        return;
      }
      from = at + WORD.length;
      let end = from;
      if (end < held.length && !SPACE.test(held.charAt(end))) continue;
      let ref: string | undefined;
      for (;;) {
        ATTRIBUTE.lastIndex = end;
        const match = ATTRIBUTE.exec(held);
        if (!match) break;
        if (match[1] === 'ref') ref = match[2] ?? match[3];
        end = ATTRIBUTE.lastIndex;
      }
      END.lastIndex = end;
      if (!isLast && !END.test(held)) {
        const isShort = held.length - at <= LONGEST_TAG;
        // Cut in two by the pieces, unless it is longer than any tag.
        if (isShort && !held.includes('<', from)) {
          held = held.slice(at);
          return;
        }
        if (!isShort) throw new EntryFault('corrupt');
      }
      if (ref !== undefined) found(decoded(ref, noSteps));
    }
  };
  for await (const text of textOf(pieces)) {
    held += text;
    scan(false);
  }
  scan(true);
}
