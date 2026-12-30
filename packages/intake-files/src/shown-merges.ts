// The merged ranges of a sheet. Only the first cell of one is seen; `<mergeCells>` stands after the
// rows, so a sheet whose count ended early is searched for it as text.
import { EntryFault } from './archive.ts';
import type { Budget } from './limits.ts';
import type { KeptRow } from './shown-sheet.ts';
import { reference } from './xlsx-sheet.ts';
import { decoded } from './xml.ts';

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

/** Leaves out the cells a merged range covers: all of it but its first. */
export function cover(rows: KeptRow[], range: Range, budget: Budget): number {
  let covered = 0;
  // The first row of the range that is kept.
  let low = 0;
  for (let high = rows.length; low < high; ) {
    const middle = (low + high) >> 1;
    if ((rows[middle] as KeptRow).at < range.top) low = middle + 1;
    else high = middle;
  }
  for (let i = low; i < rows.length; i++) {
    const { at, columns, values } = rows[i] as KeptRow;
    if (at > range.bottom) break;
    let c = 0;
    for (let high = columns.length; c < high; ) {
      const middle = (c + high) >> 1;
      if ((columns[middle] as number) < range.left) c = middle + 1;
      else high = middle;
    }
    const from = c;
    for (; c < columns.length && (columns[c] as number) <= range.right; c++) {
      if (at === range.top && columns[c] === range.left) continue;
      if (values[c] !== null) covered++;
      values[c] = null;
    }
    budget.takeSteps(1 + c - from);
  }
  return covered;
}

const WORD = 'mergeCell';
/** No tag of a workbook is longer (`xml.ts`). */
const LONGEST_TAG = 1_048_576;
const ATTRIBUTE = /\s+([^\s=/>"'<]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
const END = /\s*\/?>/y;
const SPACE = /[\s/]/;
const noSteps = () => {};

/**
 * Gives `found` the `ref` of every `mergeCell` tag of a text that comes in pieces, wherever it
 * stands, also in a comment: too much left out is right, too little is not.
 */
export class MergeSearch {
  readonly #budget: Budget;
  readonly #found: (ref: string) => void;
  #held = '';

  constructor(budget: Budget, found: (ref: string) => void) {
    this.#budget = budget;
    this.#found = found;
  }

  add(text: string): void {
    this.#held += text;
    this.#scan(false);
  }

  end(): void {
    this.#scan(true);
  }

  #scan(isLast: boolean): void {
    const held = this.#held;
    let from = 0;
    for (;;) {
      const at = held.indexOf(WORD, from);
      if (at < 0) {
        // The end may be the beginning of the word.
        this.#held = held.slice(Math.max(from, held.length - WORD.length + 1));
        return;
      }
      from = at + WORD.length;
      this.#budget.takeSteps(1);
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
          this.#held = held.slice(at);
          return;
        }
        if (!isShort) throw new EntryFault('corrupt');
      }
      if (ref !== undefined) this.#found(decoded(ref, noSteps));
    }
  }
}
