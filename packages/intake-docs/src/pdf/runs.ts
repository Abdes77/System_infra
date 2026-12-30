// The visible text of a page of a PDF as runs, and what kind of page it is (design 10.1).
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
  /** What it is made of: its glyph and those of its marks. */
  glyphs: Glyph[];
}

const middleOf = (sorted: number[]): number => sorted[Math.floor(sorted.length / 2)] ?? 0;

/** The glyphs of one direction as letters: a mark without a width goes to the letter it is on. */
function lettersOf(glyphs: readonly Glyph[], turn: number): Letter[] {
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const all = glyphs.map((glyph) => {
    const [from, to] = [glyph.x0 * cos + glyph.y0 * sin, glyph.x1 * cos + glyph.y1 * sin];
    return {
      text: glyph.text.trim() ? plainLetters(glyph.text) : ' ',
      a0: Math.min(from, to),
      a1: Math.max(from, to),
      b: glyph.y0 * cos - glyph.x0 * sin,
      size: glyph.size,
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
        .some((o) => o.text === letter.text && letter.a0 - o.a0 < RUN_RULES.twice * size);
      if (twice) continue;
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
    run = { letters: [letter], gaps: [{ wide: 0, space: false }] };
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

/** The words of letters on one baseline. Numbers with a space between them are one: such a space
 * can stand between the thousands. */
function wordsOf(row: Letter[]): Letter[][] {
  const words: Letter[][] = [];
  for (const run of runsOf(row)) {
    const isAfterSpace = spacesOf(run);
    run.letters.forEach((letter, i) => {
      const isDigit = (one: Letter | undefined) => /\p{N}/u.test(one?.text ?? '');
      const isNumber = isDigit(run.letters[i - 1]) && isDigit(letter);
      if (i === 0 || (isAfterSpace(i) && !isNumber)) words.push([letter]);
      else words.at(-1)?.push(letter);
    });
  }
  return words;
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

/** Of letters that are left out, those in whose place no other stands. A word that lies under another
 * is no part of it, also where it is a little longer. */
function missingOf(row: readonly Letter[], isLeft: (letter: Letter) => boolean): Letter[] {
  // What lies under the letters that are given, from left to right.
  const places: [from: number, to: number][] = [];
  for (const { a0, a1 } of row
    .filter((letter) => !isLeft(letter) && SAYS.test(letter.text))
    .toSorted((one, two) => one.a0 - two.a0)) {
    const last = places.at(-1);
    if (last && a0 <= last[1]) last[1] = Math.max(last[1], a1);
    else places.push([a0, a1]);
  }
  let at = 0;
  const isUnder = ({ a0, a1 }: Letter): boolean => {
    while ((places[at]?.[1] ?? Number.POSITIVE_INFINITY) <= a0) at++;
    let under = 0;
    for (let i = at; (places[i]?.[0] ?? a1) < a1; i++) {
      const [from, to] = places[i] as [number, number];
      under += Math.min(a1, to) - Math.max(a0, from);
    }
    return 2 * under > a1 - a0;
  };
  return wordsOf(row.filter((letter) => isLeft(letter) || letter.text === ' ')).flatMap((word) => {
    const rest = word.filter((letter) => !isUnder(letter));
    return 2 * rest.length >= word.length ? rest : [];
  });
}

/** The glyphs of the words and numbers of which a part is not given for certain and the rest is: what
 * is left of one says something else than the page. */
function brokenWords(
  glyphs: readonly Glyph[],
  hidden: ReadonlyMap<Glyph, unknown>,
  unsure: ReadonlySet<Glyph>,
): Glyph[] {
  const isLeftOut = (glyph: Glyph) => hidden.has(glyph) || unsure.has(glyph);
  const isLeft = ({ glyphs: own }: Letter) => own.some(isLeftOut);
  return byDirection(glyphs).flatMap((same) => {
    if (!same.some(isLeftOut)) return [];
    return rowsOf(lettersOf(same, (same[0] as Glyph).angle)).flatMap((row) => {
      if (!row.some((letter) => isLeft(letter) && letter.text !== ' ')) return [];
      const missing = new Set(missingOf(row, isLeft));
      const words = wordsOf(row.filter((letter) => !isLeft(letter) || missing.has(letter)));
      return words.flatMap((word) => {
        const given = word.filter((letter) => !missing.has(letter) && SAYS.test(letter.text));
        const size = given.reduce((most, letter) => Math.max(most, letter.size), 0);
        // One far larger or smaller than the word is no letter of it.
        const isOwn = (letter: Letter) => letter.size * 2 >= size && letter.size <= size * 2;
        const isBroken = given.length > 0 && word.some((one) => missing.has(one) && isOwn(one));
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

/** What `readPage` finds, with the hidden glyphs and why each is hidden: for the tests. */
export async function lookAtPage(
  pdf: OpenPdf,
  number: number,
  lookMs = Number.POSITIVE_INFINITY,
): Promise<PageRead & { why: Map<Glyph, HiddenForm> }> {
  const end = performance.now() + lookMs;
  const isLate = () => performance.now() >= end;
  const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const page = await pdf.document.getPage(number);
  try {
    const { width, height, transform } = page.getViewport({ scale: 1 });
    const operators = await page.getOperatorList();
    const layers = await pdf.document.getOptionalContentConfig();
    const drawn = walk(operators, {
      OPS,
      base: transform as Matrix,
      page: { x0: 0, y0: 0, x1: width, y1: height },
      fontOf: (id) => {
        const font: unknown = page.commonObjs.has(id) ? page.commonObjs.get(id) : undefined;
        // In place of a font that it could not load, pdf.js has the words of the error.
        return typeof font === 'string' ? 'failed' : (font as PageFont | undefined);
      },
      layerOn: (layer) => layers.isVisible(layer),
      inkOf: await inkReader(page, isLate),
    });
    const pixels = await decoded(page, drawn.pictures);
    const onPage = drawn.pictures.filter(isPicture);
    const shown = onPage.filter((picture) => pixels.get(picture));
    const {
      hidden: why,
      unsure: doubted,
      doubt,
    } = await hiddenGlyphs(page, drawn, pixels, isLate, {
      hasDecode: pdf.hasDecode,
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
