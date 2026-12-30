// The visible text of a page of a PDF as runs, and what kind of page it is (design 10.1).
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { DocNotice, DocPage } from '../types.ts';
import { type Glyph, type Matrix, type PageFont, walk } from './glyphs.ts';
import { inkReader } from './ink.ts';
import { isRightToLeft, plainLetters, written } from './letters.ts';
import type { OpenPdf } from './open.ts';
import { decoded, type HiddenForm, hiddenGlyphs, isPicture, pictureShare } from './visible.ts';

/**
 * Text that stands together. `box` and `baseline` are points of the upright page from its top left
 * corner, `height` is the size of the letters. Text that is turned on the upright page has a box
 * around all of it, taller than `height`, and the lower edge of that box as its `baseline`.
 */
export interface TextRun {
  text: string;
  box: { x0: number; y0: number; x1: number; y1: number };
  height: number;
  baseline: number;
  dir: 'ltr' | 'rtl';
  /** It cannot be told whether a person sees it. */
  maybeHidden?: true;
}

export interface PageRead {
  /** The upright page in points. */
  width: number;
  height: number;
  kind: DocPage['kind'];
  runs: TextRun[];
  /** Characters a person does not see, without white space. */
  hidden: number;
  /** Those of which it cannot be told, and why, when that is so of the whole page. */
  unsure: number;
  doubt?: string;
  /** Pictures on the page, those that cannot be shown included. */
  pictures: number;
  /** Text on the page could not be read, because its font is damaged. */
  unread?: true;
}

export const RUN_RULES = Object.freeze({
  /** Baselines this near, in text heights, are one. */
  baseline: 0.3,
  /** Letters nearer than this many spaces are one run. */
  gap: 1.5,
  /** A space, in text heights, where the page draws none, and the least gap that is one. */
  space: 0.28,
  leastSpace: 0.1,
  /** Letters set apart have gaps of their own, up to this. */
  tracking: 0.15,
  /** The same letter this near is the same one drawn twice, as some do for bold. */
  twice: 0.1,
  /** How far letters reach over and under the baseline. */
  above: 0.82,
  below: 0.24,
  /** The least width of a run, in text heights. A font can say that its letters take no room: they
   * are drawn on each other, and their box would have nothing in it. */
  wide: 0.1,
  /** Fewer visible characters on a page with pictures over this part of it: a picture page. */
  pictureChars: 20,
  pictureShare: 0.5,
});

/** A letter with its marks, on a page turned so that its text runs level: `a` along the line, `b`
 * down the page. */
interface Letter {
  text: string;
  a0: number;
  a1: number;
  b: number;
  size: number;
  /** Its number in the order the page draws them. */
  at: number;
  /** What it is made of: its glyph and those of its marks. */
  glyphs: Glyph[];
}

const middleOf = (sorted: number[]): number => sorted[Math.floor(sorted.length / 2)] ?? 0;

/** The glyphs of one direction as letters: a mark without a width goes to the letter it is on. */
function lettersOf(glyphs: readonly Glyph[], turn: number): Letter[] {
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const all = glyphs.map((glyph, at) => {
    const [from, to] = [glyph.x0 * cos + glyph.y0 * sin, glyph.x1 * cos + glyph.y1 * sin];
    return {
      text: glyph.text.trim() ? plainLetters(glyph.text) : ' ',
      a0: Math.min(from, to),
      a1: Math.max(from, to),
      b: glyph.y0 * cos - glyph.x0 * sin,
      size: glyph.size,
      at,
      glyphs: [glyph],
    };
  });
  const isMark = all.map(({ text }) => /^\p{M}+$/u.test(text));
  const isBeside = (letter: Letter | undefined, mark: Letter): letter is Letter =>
    letter !== undefined &&
    letter.text !== ' ' &&
    Math.abs(letter.b - mark.b) <= mark.size &&
    Math.max(letter.a0 - mark.a0, mark.a0 - letter.a1) <= mark.size;
  const near = (from: number, step: 1 | -1) => {
    let i = from + step;
    while (isMark[i]) i += step;
    return all[i];
  };
  const marks = new Map<Letter, string>();
  const out: Letter[] = [];
  all.forEach((letter, i) => {
    if (!isMark[i]) {
      if (letter.text !== '') out.push(letter);
      return;
    }
    const [before, after] = [near(i, -1), near(i, 1)];
    // A mark is written after its letter, so it comes before it where Arabic is drawn from left to
    // right. Its place does not say it: a mark can begin over the letter beside its own.
    const turned = isRightToLeft(letter.text) && before && after && before.a0 < after.a0;
    const on = (turned ? [after, before] : [before, after]).find((one) => isBeside(one, letter));
    if (on) {
      marks.set(on, (marks.get(on) ?? '') + letter.text);
      on.glyphs.push(...letter.glyphs);
    } else out.push(letter);
  });
  for (const [letter, text] of marks) letter.text += text;
  return out;
}

/** Letters of one baseline each; the smaller of two sizes says how near is the same. */
function rowsOf(letters: Letter[]): Letter[][] {
  const rows: { b: number; size: number; letters: Letter[] }[] = [];
  for (const letter of letters.toSorted((one, two) => one.b - two.b)) {
    let row: (typeof rows)[number] | undefined;
    for (let i = rows.length - 1; i >= 0; i--) {
      const other = rows[i] as (typeof rows)[number];
      const off = letter.b - other.b;
      if (off <= RUN_RULES.baseline * Math.min(letter.size, other.size)) row = other;
      // Rows come in order: those before are farther away.
      if (row || off > letter.size) break;
    }
    if (row) {
      row.size = Math.min(row.size, letter.size);
      row.letters.push(letter);
    } else rows.push({ b: letter.b, size: letter.size, letters: [letter] });
  }
  return rows.map((row) => row.letters);
}

interface Joined {
  letters: Letter[];
  /** Before each letter: how wide, in text heights, and whether the page draws a space there. */
  gaps: { wide: number; space: boolean }[];
  /** The same letters printed once more in the place of one. */
  twice: Map<Letter, Letter[]>;
}

/** The runs of one baseline: their letters from left to right, and the gap before each of them. */
function runsOf(row: Letter[]): Joined[] {
  const runs: Joined[] = [];
  let run: Joined | undefined;
  let end = 0;
  let blanks: Letter[] = [];
  for (const letter of row.toSorted((one, two) => one.a0 - two.a0)) {
    if (letter.text === ' ') {
      blanks.push(letter);
      continue;
    }
    const last = run?.letters.at(-1);
    if (run && last) {
      const size = Math.min(last.size, letter.size);
      const twice = run.letters
        .slice(-3)
        .find((o) => o.text === letter.text && letter.a0 - o.a0 < RUN_RULES.twice * size);
      if (twice) {
        const same = run.twice.get(twice);
        if (same) same.push(letter);
        else run.twice.set(twice, [letter]);
        continue;
      }
      const gap = letter.a0 - end;
      const drawn = blanks.reduce((sum, { a0, a1 }) => sum + a1 - a0, 0) / (blanks.length || 1);
      const space = Math.max(drawn, RUN_RULES.space * size);
      if (gap < RUN_RULES.gap * space) {
        run.letters.push(letter);
        run.gaps.push({ wide: gap / size, space: blanks.length > 0 && gap > 0.05 * size });
        end = Math.max(end, letter.a1);
        blanks = [];
        continue;
      }
    }
    run = { letters: [letter], gaps: [{ wide: 0, space: false }], twice: new Map() };
    runs.push(run);
    end = letter.a1;
    blanks = [];
  }
  return runs;
}

/** Whether a space stands before a letter of a run, by its number. */
function spacesOf({ gaps }: Joined): (i: number) => boolean {
  const wide = gaps.slice(1).map((gap) => gap.wide);
  // Letters set apart on purpose: every gap is wide, so a space is wider than that.
  const usual = wide.length > 2 ? middleOf(wide.sort((one, two) => one - two)) : 0;
  const own = Math.min(Math.max(usual, 0), RUN_RULES.tracking);
  return (i) => {
    const gap = gaps[i];
    return gap?.space === true || (gap?.wide ?? 0) > own + RUN_RULES.leastSpace;
  };
}

/** The letters of a run with the spaces between them, from left to right. */
function spaced(run: Joined): string[] {
  const isAfterSpace = spacesOf(run);
  return run.letters.flatMap(({ text }, i) => (isAfterSpace(i) ? [' ', text] : [text]));
}

const isDigit = (one: Letter | undefined) => /\p{N}/u.test(one?.text ?? '');
/** What can stand by itself before, in or behind a number. */
const isSign = (word: readonly Letter[]) =>
  word.length === 1 && /^[-+\u2212\u2013.,'\u2019]$/.test(word[0]?.text ?? '');

/** The words of letters on one baseline, those printed twice with both. Numbers with a space between
 * them are one: such a space can stand between the thousands. So are a number and a sign that is set
 * apart from it, and digits with a point between them. `isApart`: every space parts them. */
function wordsOf(row: Letter[], isApart = false): Letter[][] {
  return runsOf(row).flatMap((run) => {
    const isAfterSpace = spacesOf(run);
    const parts: Letter[][] = [];
    run.letters.forEach((letter, i) => {
      if (i === 0 || isAfterSpace(i)) parts.push([letter]);
      else parts.at(-1)?.push(letter);
    });
    const words: Letter[][] = [];
    let isAfterSign = false;
    for (const part of parts) {
      const last = words.at(-1);
      const isNumber = isDigit(last?.at(-1));
      const isOn = isSign(part) ? isNumber : isDigit(part[0]) && (isNumber || isAfterSign);
      if (last && isOn && !isApart) last.push(...part);
      else words.push(part);
      isAfterSign = isSign(part);
    }
    return words.map((word) =>
      word.flatMap((letter) => [letter, ...(run.twice.get(letter) ?? [])]),
    );
  });
}

const NONE: ReadonlySet<Glyph> = new Set();

const degrees = (angle: number) => (Math.round((angle * 180) / Math.PI) + 360) % 360;

/** Those that run the same way together: text is joined with that of its own direction only. */
function byDirection(
  glyphs: readonly Glyph[],
  part: (glyph: Glyph) => unknown = () => '',
): Glyph[][] {
  const ways = new Map<string, Glyph[]>();
  for (const glyph of glyphs) {
    const key = `${degrees(glyph.angle)} ${glyph.vertical} ${part(glyph)}`;
    const same = ways.get(key);
    if (same) same.push(glyph);
    else ways.set(key, [glyph]);
  }
  return [...ways.values()];
}

const SAYS = /[\p{L}\p{N}]/u;

/** How much of a letter lies under others. They are asked of from left to right. */
function underOf(letters: readonly Letter[]): (letter: Letter) => number {
  const places: [from: number, to: number][] = [];
  for (const { a0, a1 } of letters.toSorted((one, two) => one.a0 - two.a0)) {
    const last = places.at(-1);
    if (last && a0 <= last[1]) last[1] = Math.max(last[1], a1);
    else places.push([a0, a1]);
  }
  return ({ a0, a1 }) => {
    let [low, high] = [0, places.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((places[middle]?.[1] ?? 0) <= a0) low = middle + 1;
      else high = middle;
    }
    let under = 0;
    for (let i = low; (places[i]?.[0] ?? a1) < a1; i++) {
      const [from, to] = places[i] as [number, number];
      under += Math.min(a1, to) - Math.max(a0, from);
    }
    return under;
  };
}

/** Whether a letter goes on where the other ends, which is how the letters of one text follow, with a
 * gap of so many text heights at most: 0.5 when a space can be between them. */
const follows = (last: Letter, next: Letter, gap = 0.5): boolean => {
  const near = gap * Math.max(last.size, next.size);
  const isNear = (from: number, to: number) => Math.abs(from - to) <= near;
  return next.a0 >= (last.a0 + last.a1) / 2
    ? isNear(next.a0, last.a1)
    : next.a1 <= (last.a0 + last.a1) / 2 && isNear(next.a1, last.a0);
};

/** Letters of a row that are left out, those of one text together: in the order drawn each goes on
 * where the last one ends, and all are left out for the same reason. So a digit that is covered is not
 * taken for one of another text that lies in the same place. */
interface Rest {
  letters: Letter[];
  /** Letters that are given, drawn just before and after them. */
  beside: Letter[];
}
function restsOf(
  row: readonly Letter[],
  isLeft: (letter: Letter) => boolean,
  whyOf: (letter: Letter) => unknown,
): Rest[] {
  const rests: Rest[] = [];
  let rest: Rest | undefined;
  let last: Letter | undefined;
  for (const letter of row.toSorted((one, two) => one.at - two.at)) {
    if (letter.text === ' ') {
      rest?.letters.push(letter);
      // What stands after a space is no part of the word before it.
      if (!rest) last = undefined;
      continue;
    }
    const isOn = last !== undefined && follows(last, letter);
    if (!isLeft(letter)) {
      const isBeside = rest?.letters.at(-1)?.text !== ' ';
      if (rest && isOn && isBeside) rest.beside.push(letter);
      rest = undefined;
    } else if (rest && isOn && last && whyOf(last) === whyOf(letter)) rest.letters.push(letter);
    else {
      const given = last !== undefined && isOn && !isLeft(last) ? [last] : [];
      rest = { letters: [letter], beside: given };
      rests.push(rest);
    }
    last = letter;
  }
  return rests;
}

/** Whether a letter is one of these once more, a little beside it: not as far as the next letter. */
function copyOf(letters: readonly Letter[]): (letter: Letter) => boolean {
  const byText = new Map<string, number[]>();
  for (const { text, a0 } of letters.toSorted((one, two) => one.a0 - two.a0)) {
    const same = byText.get(text);
    if (same) same.push(a0);
    else byText.set(text, [a0]);
  }
  return ({ text, a0, a1, size }) => {
    const places = byText.get(text) ?? [];
    const wide = a1 - a0;
    const near = Math.min(Math.max(0.6 * wide, 0.2 * size), 0.9 * wide);
    let [low, high] = [0, places.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((places[middle] ?? 0) < a0 - near) low = middle + 1;
      else high = middle;
    }
    return (places[low] ?? Number.POSITIVE_INFINITY) <= a0 + near;
  };
}

/** Of letters that are left out, those that a person misses: in whose place no other stands. A word that
 * lies under another is no part of it, also where it is a little longer. `cut`: letters that are given,
 * of words that go on under another word, as a number does that is longer than its cell. */
function missingOf(
  row: readonly Letter[],
  isLeft: (letter: Letter) => boolean,
  whyOf: (letter: Letter) => unknown,
): { missing: Set<Letter>; cut: Set<Letter> } {
  const given = row.filter((letter) => !isLeft(letter));
  const under = underOf(given.filter(({ text }) => SAYS.test(text)));
  const isCopy = copyOf(given);
  // Of the word of each, how much of a letter lies under it.
  const ownOf = new Map<Letter, ReturnType<typeof underOf>>();
  for (const word of wordsOf(given, true)) {
    const own = underOf(word);
    for (const letter of word) ownOf.set(letter, own);
  }
  const [missing, cut] = [new Set<Letter>(), new Set<Letter>()];
  for (const { letters, beside } of restsOf(row, isLeft, whyOf)) {
    for (const word of wordsOf(letters)) {
      const rest = word.filter((letter) => 2 * under(letter) <= letter.a1 - letter.a0);
      if (2 * rest.length >= word.length) {
        for (const letter of rest) if (!isCopy(letter)) missing.add(letter);
        continue;
      }
      if (2 * word.filter(isCopy).length >= word.length) continue;
      for (const last of beside.filter((one) =>
        word.some((letter) => follows(one, letter, RUN_RULES.tracking)),
      )) {
        const own = ownOf.get(last) ?? (() => 0);
        // Of what is written over a part of a word, the word is made.
        const isOther = word.some((letter) => 2 * own(letter) < under(letter));
        if (isOther || whyOf(word[0] as Letter) === 'outside') cut.add(last);
      }
    }
  }
  return { missing, cut };
}

/** The glyphs of the words and numbers of which a part is not given for certain and the rest is: what
 * is left of one says something else than the page. */
export function brokenWords(
  glyphs: readonly Glyph[],
  hidden: ReadonlyMap<Glyph, unknown>,
  unsure: ReadonlySet<Glyph>,
): Glyph[] {
  const isLeftOut = (glyph: Glyph) => hidden.has(glyph) || unsure.has(glyph);
  const isLeft = ({ glyphs: own }: Letter) => own.some(isLeftOut);
  const whyOf = ({ glyphs: own }: Letter) => hidden.get(own.find(isLeftOut) as Glyph);
  return byDirection(glyphs).flatMap((same) => {
    if (!same.some(isLeftOut)) return [];
    return rowsOf(lettersOf(same, (same[0] as Glyph).angle)).flatMap((row) => {
      if (!row.some((letter) => isLeft(letter) && letter.text !== ' ')) return [];
      const { missing, cut } = missingOf(row, isLeft, whyOf);
      const words = wordsOf(row.filter((letter) => !isLeft(letter) || missing.has(letter)));
      return words.flatMap((word) => {
        // One far larger or smaller than those beside it is no letter of their word.
        const isOwn = (letter: Letter, one: Letter | undefined) =>
          one !== undefined && letter.size * 2 >= one.size && letter.size <= one.size * 2;
        const isBeside = (letters: Letter[]) => {
          let last: Letter | undefined;
          return letters.some((letter) => {
            if (missing.has(letter)) return isOwn(letter, last);
            if (SAYS.test(letter.text)) last = letter;
            return cut.has(letter);
          });
        };
        const isBroken = isBeside(word) || isBeside(word.toReversed());
        return isBroken ? word.flatMap((letter) => letter.glyphs) : [];
      });
    });
  });
}

/** The visible glyphs of a page, joined; runs come from top to bottom and from left to right. Those
 * in `unsure`, perhaps hidden, are joined with each other only: no letter of them stands in a word
 * that is seen. */
export function joinGlyphs(glyphs: readonly Glyph[], unsure: ReadonlySet<Glyph> = NONE): TextRun[] {
  const out: TextRun[] = [];
  for (const same of byDirection(glyphs, (glyph) => unsure.has(glyph))) {
    const { angle, vertical } = same[0] as Glyph;
    const mark = unsure.has(same[0] as Glyph) && { maybeHidden: true as const };
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const [above, below] = vertical ? [0.5, 0.5] : [RUN_RULES.above, RUN_RULES.below];
    for (const joined of rowsOf(lettersOf(same, angle)).flatMap(runsOf)) {
      const { letters } = joined;
      const { b, size } = letters.reduce((most, one) => (one.size > most.size ? one : most));
      const start = (letters[0] as Letter).a0;
      const end = letters.reduce(
        (last, { a1 }) => Math.max(last, a1),
        start + RUN_RULES.wide * size,
      );
      const corners = [start, end].flatMap((a) =>
        [b - above * size, b + below * size].map((down) => [
          a * cos - down * sin,
          a * sin + down * cos,
        ]),
      ) as [number, number][];
      const xs = corners.map(([x]) => x);
      const ys = corners.map(([, y]) => y);
      const box = {
        x0: Math.min(...xs),
        y0: Math.min(...ys),
        x1: Math.max(...xs),
        y1: Math.max(...ys),
      };
      const baseline = degrees(angle) === 0 ? start * sin + b * cos : box.y1;
      out.push({ ...written(spaced(joined)), box, height: size, baseline, ...mark });
    }
  }
  return out.sort((one, two) => one.baseline - two.baseline || one.box.x0 - two.box.x0);
}

const characters = (text: string): number => [...text.replace(/\s/g, '')].length;

/** pdf.js's font of that name, as the walk wants it. */
export function fontOf(page: PDFPageProxy, id: string): PageFont | 'failed' | undefined {
  const font: unknown = page.commonObjs.has(id) ? page.commonObjs.get(id) : undefined;
  // In place of a font that it could not load, pdf.js has the words of the error.
  return typeof font === 'string' ? 'failed' : (font as PageFont | undefined);
}

/** All that a page draws, from pdf.js's operators for it, and the pixels of its pictures. For reading
 * and for the drawing of a page (pictures/hidden.ts): both judge the same glyphs. */
export async function walkPage(
  document: PDFDocumentProxy,
  page: PDFPageProxy,
  isLate: () => boolean,
) {
  const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { width, height, transform } = page.getViewport({ scale: 1 });
  const operators = await page.getOperatorList();
  const layers = await document.getOptionalContentConfig();
  const drawn = walk(operators, {
    OPS,
    base: transform as Matrix,
    page: { x0: 0, y0: 0, x1: width, y1: height },
    fontOf: (id) => fontOf(page, id),
    layerOn: (layer) => layers.isVisible(layer),
    inkOf: await inkReader(page, isLate),
  });
  return { width, height, operators, drawn, pixels: await decoded(page, drawn.pictures) };
}

/** What `readPage` finds, with the hidden glyphs and why each is hidden: for the tests. */
export async function lookAtPage(
  pdf: OpenPdf,
  number: number,
  lookMs = Number.POSITIVE_INFINITY,
): Promise<PageRead & { why: Map<Glyph, HiddenForm> }> {
  const end = performance.now() + lookMs;
  const isLate = () => performance.now() >= end;
  const page = await pdf.document.getPage(number);
  try {
    const { width, height, operators, drawn, pixels } = await walkPage(pdf.document, page, isLate);
    const onPage = drawn.pictures.filter(isPicture);
    const shown = onPage.filter((picture) => pixels.get(picture));
    const {
      hidden: why,
      unsure: doubted,
      doubt,
    } = await hiddenGlyphs(page, drawn, pixels, isLate, {
      hasDecode: pdf.hasDecode,
      hasInlineDecode: pdf.hasInlineDecode,
      hasMask: pdf.hasMask,
      withFresh: (use) => pdf.withFresh(number, use),
    });
    if (doubt === null) {
      for (const glyph of brokenWords(drawn.glyphs, why, doubted)) {
        why.delete(glyph);
        doubted.add(glyph);
      }
    }
    let hidden = 0;
    for (const glyph of why.keys()) hidden += characters(plainLetters(glyph.text));
    const runs = joinGlyphs(
      drawn.glyphs.filter((glyph) => !why.has(glyph)),
      doubted,
    );

    const count = (isMarked: boolean) =>
      runs.reduce(
        (sum, { text, maybeHidden = false }) =>
          maybeHidden === isMarked ? sum + characters(text) : sum,
        0,
      );
    const [seen, unsure] = [count(false), count(true)];
    // Letters that are only perhaps seen do not make a scan a page of text, unless nobody looked.
    const few = seen + (doubt === null ? 0 : unsure) < RUN_RULES.pictureChars;
    const picture = few && pictureShare(shown, { width, height }) >= RUN_RULES.pictureShare;
    // Only a page with next to nothing on it is worth a second look for a picture that is too large.
    const unread = drawn.lost && { unread: true as const };
    const lost =
      few && !picture && !unread && (await pdf.leftOut(number, operators.fnArray.length));
    const kind = picture ? 'picture' : seen + unsure + shown.length > 0 ? 'text' : 'empty';
    const pictures = onPage.length + (lost ? 1 : 0);
    const counts = { hidden, unsure, ...(doubt !== null && { doubt }), pictures };
    return { width, height, kind, runs, ...counts, ...unread, why };
  } finally {
    page.cleanup();
  }
}

/** Reads a page, 1 to `pdf.pages`. Rejects when pdf.js cannot read it. When `lookMs` have passed
 * since the page was begun, no more time goes into telling which of its text is hidden. */
export async function readPage(pdf: OpenPdf, page: number, lookMs?: number): Promise<PageRead> {
  const { why: _, ...read } = await lookAtPage(pdf, page, lookMs);
  return read;
}

/** What the reader of a document says about a page: what was not given and how much, never what. */
export function pageNotices(page: number, read: PageRead): DocNotice[] {
  const { hidden, unsure, doubt, kind, pictures, unread } = read;
  return [
    ...(unread ? [{ code: 'page_unread' as const, page }] : []),
    ...(hidden > 0 ? [{ code: 'hidden_text' as const, page, count: hidden }] : []),
    // Of a picture page no text is given but what is read from the picture.
    ...(unsure > 0 && kind !== 'picture'
      ? [{ code: 'hidden_unsure' as const, page, count: unsure, ...(doubt && { detail: doubt }) }]
      : []),
    // The pictures of a picture page are read; those of other pages, and one too large, are not.
    ...(pictures > 0 && kind !== 'picture'
      ? [{ code: 'pictures_skipped' as const, page, count: pictures }]
      : []),
  ];
}
