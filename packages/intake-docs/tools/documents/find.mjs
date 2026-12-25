// Where the values of a table stand in a printed PDF. Every value is looked for in the text that
// `pdfjs-dist` gives for the pages, row after row; one that is not there, runs into its neighbour or
// leaves the page stops the script. The values come from the data, never from here: this finds
// places only.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDF_ASSETS } from '../../src/assets.ts';

/** All in heights of the text. */
const RULES = {
  sameLine: 0.3, // baselines nearer than this are one line
  space: 0.12, // a gap from here on is a space
  apart: 0.6, // a gap from here on parts two cells
  nextLine: 1.7, // the farthest baseline of a wrapped cell's next line
  above: 0.82, // the box above the baseline
  below: 0.24, // and below it
};
/** The box of handwriting, whose letters swing out farther than those of print. */
export const BY_HAND = { above: 0.95, below: 0.42, aside: 0.16 };
const ARABIC = /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]/;

/** The pieces of text of every page: { page, text, x0, x1, base, size, box }, from top to bottom. */
export async function printedText(bytes) {
  const task = getDocument({ ...PDF_ASSETS, data: new Uint8Array(bytes), verbosity: 0 });
  try {
    const document = await task.promise;
    const pages = [];
    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number);
      const { width, height } = page.getViewport({ scale: 1 });
      const { items } = await page.getTextContent();
      pages.push({ page: number, width, height, segments: segmentsOf(items, number, height) });
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

function segmentsOf(items, page, height) {
  const glyphs = [];
  const blanks = [];
  for (const { str, transform, width } of items) {
    if (str === '') continue;
    const [a, b, , , x, y] = transform;
    const size = Math.hypot(a, b);
    const glyph = { text: str.normalize('NFKC'), x0: x, x1: x + width, base: height - y, size };
    (str.trim() === '' ? blanks : glyphs).push(glyph);
  }
  const lines = [];
  for (const glyph of glyphs.sort((p, q) => p.base - q.base)) {
    const line = lines.find((l) => Math.abs(l.base - glyph.base) < RULES.sameLine * glyph.size);
    if (line) line.glyphs.push(glyph);
    else lines.push({ base: glyph.base, glyphs: [glyph] });
  }
  const segments = [];
  for (const { base, glyphs: row } of lines) {
    let current = [];
    for (const glyph of row.sort((p, q) => p.x0 - q.x0)) {
      const last = current.at(-1);
      if (last && glyph.x0 - last.x1 > RULES.apart * glyph.size) {
        segments.push(segment(current, blanks, page, base));
        current = [];
      }
      current.push(glyph);
    }
    segments.push(segment(current, blanks, page, base));
  }
  return segments;
}

/** One piece of text from its glyphs in the order of the page, given back in the order of reading. */
function segment(glyphs, blanks, page, base) {
  const size = Math.max(...glyphs.map((g) => g.size));
  const parts = [];
  glyphs.forEach((glyph, i) => {
    const before = glyphs[i - 1];
    if (before) {
      const blank = blanks.some(
        (b) =>
          Math.abs(b.base - glyph.base) < RULES.sameLine * size &&
          b.x0 >= before.x1 - 0.5 &&
          b.x0 <= glyph.x0,
      );
      if (blank || glyph.x0 - before.x1 > RULES.space * size) parts.push(' ');
    }
    parts.push(glyph.text);
  });
  return {
    page,
    text: parts.some((part) => ARABIC.test(part)) ? rightToLeft(parts) : parts.join(''),
    x0: Math.min(...glyphs.map((g) => g.x0)),
    x1: Math.max(...glyphs.map((g) => g.x1)),
    base,
    size,
  };
}

/** Parts in the order of a page written from right to left: read from the right, numbers and Latin from the left. */
function rightToLeft(parts) {
  const out = [];
  let run = [];
  for (const part of [...parts].reverse()) {
    if (part !== ' ' && !ARABIC.test(part)) {
      run.unshift(part);
      continue;
    }
    out.push(...run, part);
    run = [];
  }
  return [...out, ...run].join('');
}

const overlaps = (a, b) => a.x0 < b.x1 && b.x0 < a.x1;

/** The segments that together hold `value`, the first of them on the line `base`; or null. */
function cellAt(segments, value, column, base) {
  const inColumn = segments.filter((s) => overlaps(s, column));
  const first = inColumn.find((s) => Math.abs(s.base - base) < RULES.sameLine * s.size);
  if (!first) return null;
  const found = [first];
  let text = first.text;
  while (text !== value) {
    if (!value.startsWith(`${text} `)) return null;
    const last = found.at(-1);
    const next = inColumn.find(
      (s) =>
        s.base > last.base + RULES.sameLine * s.size &&
        s.base < last.base + RULES.nextLine * s.size,
    );
    if (!next) return null;
    found.push(next);
    text = `${text} ${next.text}`;
  }
  return found;
}

function headersOf(pages, names) {
  const headers = [];
  for (const { page, segments } of pages) {
    for (const first of segments.filter((s) => s.text === names[0])) {
      const line = segments.filter((s) => Math.abs(s.base - first.base) < RULES.sameLine * s.size);
      const columns = names.map((name) => line.find((s) => s.text === name));
      if (columns.every(Boolean)) headers.push({ page, base: first.base, columns });
    }
  }
  return headers;
}

const round = (n) => Math.round(n * 10_000) / 10_000;

function placeOf(id, value, found, { page, width, height, segments }, reach = RULES) {
  const { above, below, aside = 0 } = reach;
  const box = {
    x0: Math.min(...found.map((s) => s.x0 - aside * s.size)),
    x1: Math.max(...found.map((s) => s.x1 + aside * s.size)),
    y0: Math.min(...found.map((s) => s.base - above * s.size)),
    y1: Math.max(...found.map((s) => s.base + below * s.size)),
  };
  if (box.x0 < 0 || box.y0 < 0 || box.x1 > width || box.y1 > height) {
    throw new Error(`${id}: "${value}" leaves page ${page}`);
  }
  for (const other of segments) {
    if (found.includes(other)) continue;
    const top = other.base - RULES.above * other.size;
    const bottom = other.base + RULES.below * other.size;
    if (overlaps(other, box) && top < box.y1 && bottom > box.y0) {
      throw new Error(`${id}: "${value}" on page ${page} runs into "${other.text}"`);
    }
  }
  return {
    page,
    box: {
      x0: round(box.x0 / width),
      y0: round(box.y0 / height),
      x1: round(box.x1 / width),
      y1: round(box.y1 / height),
    },
  };
}

/**
 * The places of `rows` (texts and nulls) under a header of `names`, from `from` on.
 * `from` and the `end` given back are { page, base }, so that a second table is looked for below the
 * first. Also gives the pages of the header. `reach`: how far a box goes around its letters.
 */
export function findTable(id, pages, table, from = { page: 1, base: 0 }, reach = RULES) {
  const { columns: names, rows } = table;
  const isAfter = (a, b) => a.page > b.page || (a.page === b.page && a.base > b.base);
  const headers = headersOf(pages, names).filter((h) => isAfter(h, from));
  if (headers.length === 0)
    throw new Error(`${id}: the header "${names.join(' | ')}" is not there`);
  const { columns } = headers[0];
  let at = headers[0];
  const places = rows.map((row) => {
    for (const page of pages.slice(at.page - 1)) {
      const bases = [...new Set(page.segments.map((s) => s.base))];
      for (const base of bases) {
        if (!isAfter({ page: page.page, base }, at)) continue;
        const cells = row.map((v, c) =>
          v === null ? null : cellAt(page.segments, v, columns[c], base),
        );
        if (row.some((value, c) => value !== null && cells[c] === null)) continue;
        at = { page: page.page, base };
        return row.map((value, c) =>
          value === null ? null : placeOf(id, value, cells[c], page, reach),
        );
      }
    }
    throw new Error(`${id}: ${whatIsMissing(row, pages, at)}`);
  });
  return { places, end: at, headerPages: headers.map((h) => h.page) };
}

/**
 * The places of marked values of which each is a piece of text of its own, on the page of its row (from 1):
 * for the cards written from right to left, whose letters flow.mjs cannot follow.
 */
export function ownPieces(id, pages, rows) {
  return rows.map((row, r) =>
    row.map((value) => {
      if (value === null) return null;
      const page = pages[r];
      const found = page.segments.filter(({ text }) => text === value.text);
      if (found.length !== 1) {
        throw new Error(`${id}: "${value.text}" stands ${found.length} times on page ${page.page}`);
      }
      return placeOf(id, value.text, found, page);
    }),
  );
}

function whatIsMissing(row, pages, at) {
  const texts = pages.slice(at.page - 1).flatMap((page) => page.segments.map((s) => s.text));
  const value = row.find((v) => v !== null && !texts.includes(v));
  const next = `the row "${row.filter((v) => v !== null).join(' | ')}" is not printed whole`;
  return value === undefined ? next : `"${value}" does not stand on one line; ${next}`;
}
