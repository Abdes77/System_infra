// The pieces a document is asked in (TIMPU2). They depend on the lines, the pages and the limits
// only: no clock and no chance, so that a later turn, and another run, cuts the document the same way.
// `line` numbers have gaps (found tables are not lines): lines are counted, numbers never subtracted.
import { type DocLine, LIMITS, type Limits, type LinePiece, type PiecePlan } from './types.ts';
import { visibleLines } from './visible.ts';

/** A piece ends before a heading once it holds this many lines: a section starts its own piece. */
const LINES_BEFORE_HEADING = 10;

/** False for a line of white space only. */
export const hasText = (line: DocLine): boolean => /\S/.test(line.text);

/**
 * The lines of the pages asked for, in three parts: those the model may be shown, those past the
 * limit of characters, and those of pages past the limit of pages.
 */
function split(lines: readonly DocLine[], pages: readonly number[], limits: Limits) {
  const asked = [...new Set(pages)].sort((a, b) => a - b);
  const read = new Set(asked.slice(0, limits.pagesPerDocument));
  const unread = new Set(asked.slice(limits.pagesPerDocument));
  const chosen: DocLine[] = [];
  const pastText: DocLine[] = [];
  const pastPages: DocLine[] = [];
  let characters = 0;
  for (const line of lines) {
    if (unread.has(line.page)) pastPages.push(line);
    if (!read.has(line.page)) continue;
    // The sum only grows: after the first line past the limit every later one is past it too.
    characters += line.text.length;
    (characters > limits.charsPerDocument ? pastText : chosen).push(line);
  }
  return { chosen, pastText, pastPages };
}

/** The piece from the first of these lines to the last; they stand on one page. */
export const pieceOf = (lines: readonly DocLine[]): LinePiece => {
  const first = lines[0] as DocLine;
  const last = lines[lines.length - 1] as DocLine;
  return {
    id: `l${first.line}-${last.line}`,
    page: first.page,
    kind: 'lines',
    from: first.line,
    to: last.line,
  };
};

function cutIntoPieces(lines: readonly DocLine[], limits: Limits): LinePiece[] {
  const pieces: LinePiece[] = [];
  let group: DocLine[] = [];
  let characters = 0;
  let worthAsking = false;
  const close = (): void => {
    // Lines of white space alone hold nothing to ask for.
    if (worthAsking) pieces.push(pieceOf(group));
    group = [];
    characters = 0;
    worthAsking = false;
  };
  for (const line of lines) {
    const first = group[0];
    if (
      first !== undefined &&
      (line.page !== first.page ||
        group.length >= limits.pieceLines ||
        characters + line.text.length > limits.pieceChars ||
        (line.role === 'heading' && group.length >= LINES_BEFORE_HEADING))
    ) {
      close();
    }
    group.push(line);
    characters += line.text.length;
    worthAsking ||= hasText(line);
  }
  close();
  return pieces;
}

/** Everything the model is ever shown comes from this list. */
export function chosenLines(
  lines: readonly DocLine[],
  pages: readonly number[],
  limits?: Partial<Limits>,
): DocLine[] {
  return split(lines, pages, { ...LIMITS, ...limits }).chosen;
}

/** `document`: as read, all its lines. The numbers of the pieces are the request's (visible.ts). */
export function planPieces(
  document: { lines: readonly DocLine[] },
  pages: readonly number[],
  limits?: Partial<Limits>,
): PiecePlan {
  const all: Limits = { ...LIMITS, ...limits };
  const { chosen, pastText, pastPages } = split(visibleLines(document.lines).lines, pages, all);
  const over = (lines: DocLine[], why: 'pages' | 'text'): PiecePlan['over'] =>
    cutIntoPieces(lines, all).map((piece) => ({ piece, why }));
  return {
    pieces: cutIntoPieces(chosen, all),
    over: [...over(pastText, 'text'), ...over(pastPages, 'pages')],
  };
}

export function linesOf(piece: LinePiece, lines: readonly DocLine[]): DocLine[] {
  return lines.filter(
    (line) => line.page === piece.page && line.line >= piece.from && line.line <= piece.to,
  );
}

/**
 * Two halves by number of lines, the first the longer. `null` when a half would have fewer than
 * `smallestLines` lines, or would hold white space only and so be no piece.
 */
export function halve(
  piece: LinePiece,
  lines: readonly DocLine[],
  limits?: Partial<Limits>,
): [LinePiece, LinePiece] | null {
  const { smallestLines } = { ...LIMITS, ...limits };
  const own = linesOf(piece, lines);
  const middle = Math.ceil(own.length / 2);
  if (own.length - middle < smallestLines) return null;
  const first = own.slice(0, middle);
  const second = own.slice(middle);
  if (!first.some(hasText) || !second.some(hasText)) return null;
  return [pieceOf(first), pieceOf(second)];
}

/** The lines of the opening turn, out of the chosen lines; a second try sees their first half. */
export function openingLines(
  lines: readonly DocLine[],
  tries: number,
  limits?: Partial<Limits>,
): DocLine[] {
  const all: Limits = { ...LIMITS, ...limits };
  let count = 0;
  let characters = 0;
  for (const line of lines) {
    characters += line.text.length;
    if (count > 0 && (count >= all.openingLines || characters > all.openingChars)) break;
    count += 1;
  }
  return lines.slice(0, tries === 0 ? count : Math.ceil(count / 2));
}
