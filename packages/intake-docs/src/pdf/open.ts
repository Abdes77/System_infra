// Opens a PDF with pdfjs-dist, or says why it is none that can be read (design 10.1, D14).
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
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
    maxImageSize: maxPixels,
    stopAtErrors,
    verbosity: 0,
  });
}

export async function openPdf(
  bytes: Uint8Array,
  limits: Pick<DocLimits, 'maxPages' | 'maxPixels'>,
): Promise<OpenPdf | DocErrorCode> {
  const task = await load(bytes, limits.maxPixels);
  let strict: ReturnType<typeof load> | undefined;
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
