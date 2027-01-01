// What the reading of a document will take, said before anything is sent (TIMPU2, design part 40,
// D13 and D15): pages, turns, tokens and minutes. The input is counted on the real requests, so it
// follows the system texts and the schemas. Every factor is calculated, not measured: there is no
// model key. Nothing is asked here; no clock and no chance.
//
// Pictures: whether a drawn page shows text that a person may not see is known only once it is drawn,
// so every picture page is counted as sent: the most in that respect. The caller has to tell the
// person beforehand that some of `picturePages` may not be sent. A page is counted as it lies in the
// file: one that lies on its side can take more bands once it is turned upright.
import type { Band, DocPage } from '@erp/intake-docs';
import { z } from 'zod';
import { pictureTokens } from '../../adapters/model-files.ts';
import { openingSchema, pieceSchema } from './answer.ts';
import { drawnWidth, pictureChoice } from './picture-pages.ts';
import { buildPictureOpening, buildPicturePiece, pictureSchema } from './picture-request.ts';
import { bandPiece, bandStrips } from './pictures.ts';
import { openingLines } from './pieces.ts';
import { buildExtractRequest, buildOpeningRequest, foundForOpening } from './request.ts';
import {
  type DocLine,
  type Estimate,
  type ExtractRequest,
  type FoundTable,
  LIMITS,
  type LinePiece,
  type PiecePlan,
  type SendSetting,
} from './types.ts';
import { countLeftOut, visibleLines } from './visible.ts';

/** Every factor of the estimate. Calculated, not measured. */
export const ESTIMATE = {
  asciiPerToken: 4, // ASCII letters, spaces, line breaks: the usual figure for English
  signsPerToken: 2, // digits, punctuation, signs: price lists are full of them, they split finely
  wordsPerToken: 2, // other Latin letters, Greek, Cyrillic, Arabic, Hebrew: words split more finely
  othersPerToken: 1, // every other character: Han, kana, Thai, emoji
  formatOverhead: 300, // tokens a request: what the provider adds for structured output
  knownTables: 200, // tokens a piece: names of the known tables and the header line
  openingOutput: 1_000, // a short answer and the model's own thinking
  pieceThinking: 1_000, // as above, for a piece
  answerPerTextToken: 2, // every value once, with quotes, line numbers and column names
  turnSeconds: 12, // one turn, under the 15 s it may take
  pictureOutput: 2_000, // a band: a third of a page's 3,000 to 6,000 (design part 40, D15)
} as const;

const SPACE = /\s/u;
/** Scripts and characters that are about a token each, also their punctuation. */
const WIDE = /[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Thai}\p{Emoji_Presentation}]/u;
const SIGNS = /[\p{N}\p{P}\p{S}]/u;
const WORDS =
  /[\p{scx=Latin}\p{scx=Greek}\p{scx=Cyrillic}\p{scx=Arabic}\p{scx=Hebrew}]|[\u0300-\u036F]/u;

// How much of the largest share one character takes; all shares divide it.
const WHOLE = ESTIMATE.asciiPerToken;
const ASCII_SHARE = WHOLE / ESTIMATE.asciiPerToken;
const SIGN_SHARE = WHOLE / ESTIMATE.signsPerToken;
const WORD_SHARE = WHOLE / ESTIMATE.wordsPerToken;
const OTHER_SHARE = WHOLE / ESTIMATE.othersPerToken;

function shareOf(char: string): number {
  const code = char.codePointAt(0) as number;
  if (code < 128) {
    const low = code | 32;
    if (low >= 97 && low <= 122) return ASCII_SHARE;
    // Space, tab and the line breaks; the other control characters are signs.
    return code === 32 || (code >= 9 && code <= 13) ? ASCII_SHARE : SIGN_SHARE;
  }
  if (SPACE.test(char)) return ASCII_SHARE;
  if (code > 0xffff || WIDE.test(char)) return OTHER_SHARE;
  if (SIGNS.test(char)) return SIGN_SHARE;
  return WORDS.test(char) ? WORD_SHARE : OTHER_SHARE;
}

/** Our estimate of a text's input tokens, rounded up; 0 only for an empty text. */
export function textTokens(text: string): number {
  let shares = 0;
  for (const char of text) shares += shareOf(char);
  return Math.ceil(shares / WHOLE);
}

const SCHEMAS = {
  opening: openingSchema,
  piece: pieceSchema,
  look: openingSchema,
  picture: pictureSchema,
};
type RequestKind = keyof typeof SCHEMAS;
const schemaTexts = new Map<RequestKind, number>();

function schemaTokens(kind: RequestKind): number {
  let tokens = schemaTexts.get(kind);
  if (tokens === undefined) {
    tokens = textTokens(JSON.stringify(z.toJSONSchema(SCHEMAS[kind])));
    schemaTexts.set(kind, tokens);
  }
  return tokens;
}

/** The input of one turn: its two texts, its schema and what the provider adds. A picture is counted
 * apart (`pictureTokens`). `look`: the first turn about a picture; `picture`: a band. */
export function requestTokens(
  request: Pick<ExtractRequest, 'system' | 'user'>,
  kind: RequestKind,
): number {
  return (
    textTokens(request.system) +
    textTokens(request.user) +
    schemaTokens(kind) +
    ESTIMATE.formatOverhead
  );
}

interface Input {
  plan: PiecePlan;
  /** As read, all its lines: those perhaps hidden are left out here. */
  document: {
    lines: readonly DocLine[];
    pages: readonly DocPage[];
    tables: readonly FoundTable[];
  };
  pages: readonly number[];
  setting: SendSetting;
  /** The caller can have pages drawn: picture pages are read too. */
  pictures?: true;
}

/** Where each line number stands in `lines`. */
const positions = (lines: readonly DocLine[]): Map<number, number> =>
  new Map(lines.map((line, at) => [line.line, at]));

/** The lines of a piece: they follow each other. */
function ownLines(
  piece: LinePiece,
  lines: readonly DocLine[],
  at: ReadonlyMap<number, number>,
): { start: number; end: number; own: DocLine[] } {
  const start = at.get(piece.from);
  const last = at.get(piece.to);
  if (start === undefined || last === undefined) {
    throw new Error(`piece ${piece.id} has no lines in this document`);
  }
  return { start, end: last + 1, own: lines.slice(start, last + 1) };
}

/**
 * The lines `buildExtractRequest` can show of a piece when no table is known: the nearest heading,
 * the context of its page and its own. Given only these, it builds the same request as from the
 * whole document, without going through the document once for each piece.
 */
function windowOf(
  piece: LinePiece,
  lines: readonly DocLine[],
  at: ReadonlyMap<number, number>,
  headingBefore: readonly (DocLine | undefined)[],
): { window: DocLine[]; own: DocLine[] } {
  const { start, end, own } = ownLines(piece, lines, at);
  const samePage = (line: DocLine): boolean => line.page === piece.page;
  const before = lines.slice(Math.max(0, start - LIMITS.contextBefore), start).filter(samePage);
  const after = lines.slice(end, end + LIMITS.contextAfter).filter(samePage);
  const heading = headingBefore[start];
  const far = heading && !before.includes(heading) ? [heading] : [];
  return { window: [...far, ...before, ...own, ...after], own };
}

const none = (): Estimate => ({
  pages: [],
  picturePages: [],
  lines: 0,
  characters: 0,
  turns: 0,
  tokensIn: 0,
  tokensOut: 0,
  tokens: 0,
  minutes: 0,
  over: 0,
  hiddenLines: 0,
});

/** A picture of this size, without bytes: the request's text depends on the size only. */
const blank = (width: number, height: number): Band => ({
  id: '',
  page: 1,
  turn: 0,
  jpeg: new Uint8Array(),
  width,
  height,
  toPage: (box) => box,
});

/** The bands of a picture page as it lies: how high it is drawn and which rows each shows. */
function bandsOf(page: DocPage, width: number) {
  const height = Math.ceil((page.height * width) / page.width);
  return bandStrips(height).map((strip) => ({
    piece: bandPiece(page.page, 0, strip, height),
    picture: blank(width, Math.round(strip.share * height)),
    height,
  }));
}

/**
 * The turns about pictures: one look for the document, then every band of every page. At most
 * `turns` are counted. A look shows a whole page or a band, never more tokens than a full band.
 */
function pictureTurns(
  pages: readonly { page: DocPage; width: number }[],
  found: readonly FoundTable[],
  turns: number,
): { turns: number; tokensIn: number; tokensOut: number } {
  const sum = { turns: 0, tokensIn: 0, tokensOut: 0 };
  const first = pages[0];
  if (!first || turns < 1) return sum;
  const look = blank(first.width, LIMITS.bandRows);
  sum.turns = 1;
  sum.tokensIn =
    requestTokens(buildPictureOpening({ picture: look, tables: [], found }), 'look') +
    pictureTokens(look);
  sum.tokensOut = ESTIMATE.openingOutput;
  for (const { page, width } of pages) {
    for (const { piece, picture, height } of bandsOf(page, width)) {
      if (sum.turns >= turns) return sum;
      const request = buildPicturePiece({ picture, piece, height, tables: [] });
      sum.turns += 1;
      sum.tokensIn +=
        requestTokens(request, 'picture') + pictureTokens(picture) + ESTIMATE.knownTables;
      sum.tokensOut += ESTIMATE.pictureOutput;
    }
  }
  return sum;
}

const ascending = (numbers: Iterable<number>): number[] =>
  [...new Set(numbers)].sort((a, b) => a - b);

/** The turns about the text: the opening and one for each piece. `past`: lines past a limit. */
function countText(
  estimate: Estimate,
  { plan, pages }: Input,
  lines: readonly DocLine[],
  found: readonly FoundTable[],
  past: ReadonlySet<DocLine>,
): void {
  const asked = new Set(pages);
  // The chosen lines, as the plan has them: whatever limits it was made with.
  const chosen = lines.filter((line) => asked.has(line.page) && !past.has(line));
  const at = positions(chosen);
  const headingBefore: (DocLine | undefined)[] = [];
  let heading: DocLine | undefined;
  for (const line of chosen) {
    headingBefore.push(heading);
    if (line.role === 'heading') heading = line;
  }

  const opening = buildOpeningRequest({ lines: openingLines(chosen, 0), found });
  estimate.tokensIn = requestTokens(opening, 'opening');
  estimate.tokensOut = ESTIMATE.openingOutput;
  estimate.turns = Math.min(LIMITS.turnsPerDocument, 1 + plan.pieces.length);

  plan.pieces.forEach((piece, index) => {
    const { window, own } = windowOf(piece, chosen, at, headingBefore);
    estimate.lines += own.length;
    for (const line of own) estimate.characters += line.text.length;
    // The opening is the first turn: no more than the limit of turns is ever made.
    if (index >= estimate.turns - 1) return;
    const request = buildExtractRequest({ piece, lines: window, tables: [] });
    estimate.tokensIn += requestTokens(request, 'piece') + ESTIMATE.knownTables;
    const answer = textTokens(own.map((line) => line.text).join('\n'));
    estimate.tokensOut += Math.min(
      LIMITS.outputTokens,
      ESTIMATE.pieceThinking + ESTIMATE.answerPerTextToken * answer,
    );
  });
}

export function estimateReading(input: Input): Estimate {
  const { plan, document, setting } = input;
  if (setting === 'none') return none();
  const asked = new Set(input.pages);
  const estimate = none();
  const visible = visibleLines(document.lines);
  const { lines } = visible;
  estimate.hiddenLines = countLeftOut(visible, input.pages);
  estimate.picturePages = ascending(
    document.pages.filter((p) => p.kind === 'picture' && asked.has(p.page)).map((p) => p.page),
  );
  const drawn = input.pictures
    ? pictureChoice({ pages: input.pages, docPages: document.pages, setting }).ask.flatMap((n) => {
        const page = document.pages.find((p) => p.page === n) as DocPage;
        const width = drawnWidth(page, 0);
        return width === null ? [] : [{ page, width }];
      })
    : [];
  estimate.pages = ascending([
    ...plan.pieces.map((piece) => piece.page),
    ...drawn.map(({ page }) => page.page),
  ]);

  const all = positions(lines);
  const past = new Set<DocLine>();
  for (const { piece } of plan.over) {
    for (const line of ownLines(piece, lines, all).own) past.add(line);
  }
  estimate.over = past.size;
  // As the run sends them: the first requests show no other table and no longer name.
  const found = foundForOpening(document.tables, input.pages, LIMITS);
  if (plan.pieces.length > 0) countText(estimate, input, lines, found, past);

  const pictures = pictureTurns(drawn, found, LIMITS.turnsPerDocument - estimate.turns);
  const openings = (estimate.turns > 0 ? 1 : 0) + (pictures.turns > 0 ? 1 : 0);
  estimate.turns += pictures.turns;
  estimate.tokensIn += pictures.tokensIn;
  estimate.tokensOut += pictures.tokensOut;
  if (estimate.turns === 0) return estimate;

  estimate.tokens = estimate.tokensIn + estimate.tokensOut;
  // Each opening is a round of its own.
  const rounds = openings + Math.ceil((estimate.turns - openings) / LIMITS.sideBySide);
  estimate.minutes = Math.ceil((rounds * ESTIMATE.turnSeconds) / 60);
  return estimate;
}
