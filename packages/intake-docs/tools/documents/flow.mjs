// Where the values of running text stand in a printed PDF. The whole text of the data is laid beside
// the whole text of the file, letter by letter in the order the producer wrote it, so each value is
// found where it is meant and not where the same word stands first; and a letter that is missing,
// doubled or in another order stops the script.
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDF_ASSETS } from '../../src/assets.ts';

/** In heights of the text, as in find.mjs. */
const RULES = { sameLine: 0.3, above: 0.82, below: 0.24 };
/** Points at the top and the bottom of a page where Chromium sets the running head and the page number. */
const EDGE = 50;
/** Marks a producer sets by itself: those of a list, and the dots before a price. */
const OWN_MARKS = '•.';

const isBlank = (text) => text.trim() === '';
/** The width of a blank the file leaves as a mere gap, in thousandths of the height of the text. */
const GAP = 280;

/**
 * Gives the width of the letters of a page, asked for one after another: an item of `pdfjs-dist` is a
 * whole line, in Chromium's files of several fonts, and only the drawing knows each letter's width.
 */
async function letterWidths(page) {
  const { fnArray, argsArray } = await page.getOperatorList();
  const drawn = [];
  fnArray.forEach((fn, i) => {
    if (fn !== OPS.showText) return;
    for (const glyph of argsArray[i][0]) {
      if (typeof glyph !== 'object' || glyph === null) continue;
      const letters = [...glyph.unicode.normalize('NFKC')];
      for (const text of letters) drawn.push({ text, width: glyph.width / letters.length });
    }
  });
  let next = 0;
  return (letter) => {
    if (isBlank(letter)) {
      if (!drawn[next] || !isBlank(drawn[next].text)) return GAP;
    } else {
      while (drawn[next] && isBlank(drawn[next].text)) next += 1;
      if (drawn[next]?.text !== letter) {
        throw new Error(`"${letter}" is read where "${drawn[next]?.text}" is drawn`);
      }
    }
    next += 1;
    return drawn[next - 1].width;
  };
}

/** Every visible letter of the file in the order it was written: { text, page, x0, x1, base, size }. */
async function lettersOf(bytes) {
  const task = getDocument({ ...PDF_ASSETS, data: new Uint8Array(bytes), verbosity: 0 });
  try {
    const document = await task.promise;
    const pages = [];
    const letters = [];
    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number);
      const { width, height } = page.getViewport({ scale: 1 });
      pages.push({ width, height });
      const widthOf = await letterWidths(page);
      const { items } = await page.getTextContent();
      for (const { str, transform, width: whole } of items) {
        const [a, b, , , x, y] = transform;
        const parts = [...str.normalize('NFKC')].map((text) => ({ text, wide: widthOf(text) }));
        const sum = parts.reduce((n, part) => n + part.wide, 0);
        let at = x;
        for (const { text, wide } of parts) {
          const x1 = at + (whole * wide) / sum;
          if (!isBlank(text)) {
            letters.push({
              text,
              page: number,
              x0: at,
              x1,
              base: height - y,
              size: Math.hypot(a, b),
            });
          }
          at = x1;
        }
      }
    }
    return { pages, letters };
  } finally {
    await task.destroy();
  }
}

/** For each character of `flow` the letters that print it. */
function align(id, flow, printed) {
  const out = [];
  let next = 0;
  const skipOwn = (wanted) => {
    while (
      printed[next] &&
      printed[next].text !== wanted &&
      OWN_MARKS.includes(printed[next].text)
    ) {
      next += 1;
    }
  };
  for (let i = 0; i < flow.length; i += 1) {
    out[i] = [];
    for (const wanted of flow[i].normalize('NFKC').replace(/\s/g, '')) {
      skipOwn(wanted);
      if (printed[next]?.text !== wanted) {
        const rest = printed.slice(next, next + 20).map(({ text }) => text);
        throw new Error(
          `${id}: "${rest.join('')}" is printed where "${flow.slice(i, i + 20)}" is meant`,
        );
      }
      out[i].push(printed[next]);
      next += 1;
    }
  }
  skipOwn(null);
  if (next < printed.length) throw new Error(`${id}: more is printed than the data holds`);
  return out;
}

const round = (n) => Math.round(n * 10_000) / 10_000;
const boxOf = (letters) => ({
  x0: Math.min(...letters.map((l) => l.x0)),
  x1: Math.max(...letters.map((l) => l.x1)),
  y0: Math.min(...letters.map((l) => l.base - RULES.above * l.size)),
  y1: Math.max(...letters.map((l) => l.base + RULES.below * l.size)),
});

/** The places of the marked values: page, and the box around all lines of the value. */
export async function flowPlaces(data, bytes) {
  const { pages, letters } = await lettersOf(bytes);
  const { pageHead, pageNumbers } = data.style;
  const inText = letters.filter(({ page, base }) => {
    const { height } = pages[page - 1];
    return !(pageHead && base < EDGE) && !(pageNumbers && base > height - EDGE);
  });
  const printed = align(data.id, data.flow, inText);
  const placeOf = ({ text, start, end }) => {
    const stop = (message) => {
      throw new Error(`${data.id}: "${text}" ${message}`);
    };
    const lines = [];
    for (let i = start; i < end; i += 1) {
      for (const letter of printed[i]) {
        const last = lines.at(-1);
        const { base, page } = last?.[0] ?? {};
        if (last && page !== letter.page) stop('stands on two pages');
        if (last && Math.abs(base - letter.base) < RULES.sameLine * letter.size) last.push(letter);
        else if (last && letter.base < base) stop('stands in two columns');
        else if (last && data.flow[i - 1].trim() !== '') stop('is parted inside a word');
        else lines.push([letter]);
      }
    }
    const own = lines.flat();
    const { page } = own[0];
    const { width, height } = pages[page - 1];
    for (const line of lines) {
      const box = boxOf(line);
      for (const other of letters) {
        if (other.page !== page || own.includes(other)) continue;
        const x = (other.x0 + other.x1) / 2;
        const y = other.base - other.size / 4;
        if (box.x0 < x && x < box.x1 && box.y0 < y && y < box.y1) stop(`runs into "${other.text}"`);
      }
    }
    const box = boxOf(own);
    if (box.x0 < 0 || box.y0 < 0 || box.x1 > width || box.y1 > height) stop(`leaves page ${page}`);
    return {
      page,
      box: {
        x0: round(box.x0 / width),
        y0: round(box.y0 / height),
        x1: round(box.x1 / width),
        y1: round(box.y1 / height),
      },
    };
  };
  return data.marked.map(({ rows }) =>
    rows.map((row) => row.map((value) => (value === null ? null : placeOf(value)))),
  );
}
