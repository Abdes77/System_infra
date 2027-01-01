// Reads a PDF back for the print suites (T10PS09): its pages and the text of each, with the Node
// build of pdfjs-dist (Apache-2.0, a development dependency of the root package only).
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

export type PdfReading = { pages: number; text: string[] };

const opened = (bytes: Uint8Array) =>
  getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });

/** The page count and the text of every page (items joined with a space). */
export async function readPdf(bytes: Uint8Array): Promise<PdfReading> {
  const task = opened(bytes);
  const doc = await task.promise;
  try {
    const text: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const parts: string[] = [];
      for (const item of content.items) {
        if ('str' in item) parts.push(item.str);
      }
      text.push(parts.join(' '));
    }
    return { pages: doc.numPages, text };
  } finally {
    await task.destroy();
  }
}

/** A piece of text on a page, in points: its two ends from the left edge, its base line from the
 * bottom edge, and the size of its font. */
export type PlacedText = { text: string; left: number; right: number; y: number; size: number };

/** The pieces of text of page `n` (from 1) with their places, and the width of the page. */
export async function placesOf(
  bytes: Uint8Array,
  n = 1,
): Promise<{ width: number; items: PlacedText[] }> {
  const task = opened(bytes);
  const doc = await task.promise;
  try {
    const page = await doc.getPage(n);
    const [x0 = 0, , x1 = 0] = page.view;
    const items: PlacedText[] = [];
    for (const item of (await page.getTextContent()).items) {
      if (!('str' in item) || item.str.trim() === '') continue;
      const [a, b, , , x, y] = item.transform as number[];
      const left = (x as number) - x0;
      items.push({
        text: item.str,
        left,
        right: left + item.width,
        y: y as number,
        size: Math.hypot(a as number, b as number),
      });
    }
    return { width: x1 - x0, items };
  } finally {
    await task.destroy();
  }
}

/** Text for comparing: NFKC (Chromium may write Arabic presentation forms), without whitespace
 * and without direction marks (U+200E, U+200F, U+061C, U+202A to U+202E, U+2066 to U+2069). */
export function comparable(text: string): string {
  return text.normalize('NFKC').replace(/[\s‎‏؜‪-‮⁦-⁩]/g, '');
}
