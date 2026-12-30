// Opens a PDF with pdfjs-dist, or says why it is none that can be read (design 10.1, D14).
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDF_ASSETS } from '../assets.ts';
import type { DocLimits } from '../limits.ts';
import type { DocErrorCode } from '../types.ts';

export interface OpenPdf {
  document: PDFDocumentProxy;
  /** How many there are, at least 1. */
  pages: number;
  /** Whether pdf.js left something of the page out, which had `operators` when it was read: it does
   * so without a word with a picture of too many pixels. A second opening that stops at the first
   * error gives fewer operators then; what the error was, pdf.js does not hand on. */
  leftOut(page: number, operators: number): Promise<boolean>;
  /** Whether a picture of the file has a `/Decode`, which says what its numbers mean. pdf.js works that
   * into the pixels it keeps, and does so again each time it reads a page with the picture, so only
   * the first time are they right. */
  hasDecode(): boolean;
  /** Whether a picture of the file is the mask of another. pdf.js reads such a one for each of them. */
  hasMask(): boolean;
  /** Runs `use` with a page of an opening of its own, of which nothing was read. */
  withFresh<T>(page: number, use: (page: PDFPageProxy) => Promise<T>): Promise<T>;
  /** Ends pdf.js's work for the document. Whoever opened it calls this, whatever happened. */
  close(): Promise<void>;
}

async function load(bytes: Uint8Array, maxPixels: number, stopAtErrors = false) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // `isEvalSupported` is gone in this version of pdf.js: it makes no code from a file any more.
  return getDocument({
    data: new Uint8Array(bytes), // a copy: pdf.js takes the bytes over, and wants no `Buffer`
    ...PDF_ASSETS,
    useWorkerFetch: false,
    useSystemFonts: false,
    enableXfa: false,
    disableWorkerRendering: true,
    maxImageSize: maxPixels,
    stopAtErrors,
    verbosity: 0,
  });
}

/** Two entries of a picture, by their whole names, of which a letter can be its number. They are never
 * packed or locked, only the pixels are. A mask that is `/None` is none. */
const END = '(?!\\w|#[46][0-9a-f]|#5[0-9a]|#7[0-9a])';
const DECODE = new RegExp(`/(?:D|#44)(?:e|#65)(?:c|#63)(?:o|#6f)(?:d|#64)(?:e|#65)${END}`, 'i');
const MASK = new RegExp(
  `/(?:S|#53)(?:M|#4d)(?:a|#61)(?:s|#73)(?:k|#6b)${END}(?!\\s{0,4}/None${END})`,
  'i',
);
/** So many bytes are searched at once, and so many more are looked at for the end of a name. */
const AT_ONCE = 1_000_000;
const MORE = 64;

function has(bytes: Uint8Array, entry: RegExp): boolean {
  const all = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let from = 0; from < all.length; from += AT_ONCE) {
    const at = all.toString('latin1', from, from + AT_ONCE + MORE).search(entry);
    if (at >= 0 && at < AT_ONCE) return true;
  }
  return false;
}

export async function openPdf(
  bytes: Uint8Array,
  limits: Pick<DocLimits, 'maxPages' | 'maxPixels'>,
): Promise<OpenPdf | DocErrorCode> {
  const task = await load(bytes, limits.maxPixels);
  let strict: ReturnType<typeof load> | undefined;
  let decode: boolean | undefined;
  let mask: boolean | undefined;
  let failed: DocErrorCode;
  try {
    const document = await task.promise;
    const pages = document.numPages;
    if (pages > 0 && pages <= limits.maxPages) {
      return {
        document,
        pages,
        async leftOut(number, operators) {
          strict ??= load(bytes, limits.maxPixels, true);
          try {
            const page = await (await (await strict).promise).getPage(number);
            const { length } = (await page.getOperatorList()).fnArray;
            page.cleanup();
            return length < operators;
          } catch {
            return true;
          }
        },
        hasDecode: () => {
          decode ??= has(bytes, DECODE);
          return decode;
        },
        hasMask: () => {
          mask ??= has(bytes, MASK);
          return mask;
        },
        async withFresh(number, use) {
          const own = await load(bytes, limits.maxPixels);
          try {
            return await use(await (await own.promise).getPage(number));
          } finally {
            await own.destroy();
          }
        },
        async close() {
          await Promise.all([task.destroy(), strict?.then((opened) => opened.destroy())]);
        },
      };
    }
    failed = pages > 0 ? 'too_many_pages' : 'empty';
  } catch (error) {
    // Nobody is asked for a password, so a file that opens without one is read.
    failed = (error as Error | null)?.name === 'PasswordException' ? 'encrypted' : 'corrupt';
  }
  await task.destroy();
  return failed;
}
