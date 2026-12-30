// The task `draw` of the reading process: a page of a PDF, or a photo, as one JPEG; or, with `cut`,
// the pictures cut out of it, each a JPEG, and the page itself as none.
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDF_ASSETS } from '../assets.ts';
import { kindOf } from '../kind.ts';
import type { DocLimits } from '../limits.ts';
import type { DrawEmit, Task } from '../process/entry.ts';
import type { DrawTaskInput } from '../process/protocol.ts';
import type { DocErrorCode, Turn } from '../types.ts';
import { type Canvas, cutOut, encoded, release, whiteCanvas } from './canvas.ts';
import { NO_SUCH_PAGE } from './errors.ts';
import { channel, likeABrowser, MAX_KEPT_PIXELS, withPlainColours } from './pdf-pictures.ts';
import { drawPicture, openPicture } from './picture.ts';
import { cutPlan } from './plan.ts';
import { isDrawable, PAGE_QUALITY, PAGE_WIDTH } from './sizes.ts';

interface Wanted {
  bytes: Uint8Array;
  page: number;
  width: number;
  turn: Turn;
  limits: DocLimits;
}
type Drawn = Canvas | DocErrorCode | typeof NO_SUCH_PAGE;

export const drawHere: Task<DrawTaskInput, DrawEmit> = async (input, emit) => {
  const { page, turn = 0, width = PAGE_WIDTH, cut, places } = input;
  const kind = await kindOf(input.bytes);
  if ('code' in kind) return kind;
  const wanted = { ...input, turn, width };
  let drawn: Drawn = 'unknown_format'; // Word, HTML, e-mail and text have no pages to draw
  if (kind.format === 'pdf') drawn = await drawPdf(wanted);
  else if (kind.format === 'image') drawn = await drawPhoto(wanted);
  if (drawn === NO_SUCH_PAGE) return { code: 'empty', detail: NO_SUCH_PAGE };
  if (typeof drawn === 'string') return { code: drawn };
  const size = { width: drawn.width, height: drawn.height };
  if (cut === undefined) {
    await emit.picture({ ...size, page, turn, jpeg: encoded(drawn, PAGE_QUALITY) });
    return;
  }
  try {
    await emit.drawn({ ...size, page, turn });
    let number = 0;
    for (const { from, to } of cutPlan(size, { turn, cut, places })) {
      number++;
      await emit.cut({ number, ...to, jpeg: cutOut(drawn, from, to) });
    }
  } finally {
    release(drawn);
  }
};

async function drawPhoto(wanted: Wanted): Promise<Drawn> {
  const { bytes, page, width, turn, limits } = wanted;
  const { maxPixels } = limits;
  if (page !== 1) return NO_SUCH_PAGE;
  const photo = await openPicture(bytes, maxPixels);
  return typeof photo === 'string' ? photo : drawPicture(photo, { width, turn, maxPixels });
}

// ---------- a page of a PDF ----------

/** What pdf.js says, and says nowhere else, about a picture it leaves out: too many pixels, or not
 * to be decoded. The rest of the page is drawn as if nothing were missing. */
const TOO_LARGE = 'Image exceeded maximum allowed size';
const FAILED = /Unable to decode (?:inline )?image|getOperatorList - ignoring/;

async function drawPdf({ bytes, page: number, width, turn, limits }: Wanted): Promise<Drawn> {
  const { maxPixels, maxPages } = limits;
  let isTooLarge = false;
  let hasFailed = false;
  likeABrowser();
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // @ts-expect-error: pdf.js has no types for its other half.
  const { WorkerMessageHandler } = await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
  const [near, far] = channel();
  WorkerMessageHandler.initializeFromPort(far);
  const worker = new pdfjs.PDFWorker({ port: near as unknown as null });
  const { warn } = console;
  console.warn = (said: unknown) => {
    const text = String(said);
    if (text.includes(TOO_LARGE)) isTooLarge = true;
    else if (FAILED.test(text)) hasFailed = true;
  };
  const task = pdfjs.getDocument({
    // A copy: pdf.js takes the bytes over, and wants no `Buffer`.
    data: withPlainColours(new Uint8Array(bytes)),
    worker,
    ...PDF_ASSETS,
    useWorkerFetch: false,
    useSystemFonts: false,
    enableXfa: false,
    maxImageSize: maxPixels,
    isOffscreenCanvasSupported: true,
    isImageDecoderSupported: true,
    canvasMaxAreaInBytes: 4 * MAX_KEPT_PIXELS,
    disableWorkerRendering: true,
    verbosity: pdfjs.VerbosityLevel.WARNINGS,
  });
  try {
    const document = await task.promise;
    if (document.numPages > maxPages) return 'too_many_pages';
    if (number > document.numPages) return document.numPages > 0 ? NO_SUCH_PAGE : 'empty';
    const page = await document.getPage(number);
    const canvas = await render(page, { width, turn, maxPixels });
    if (isTooLarge) return 'picture_too_large';
    return canvas && hasFailed && isBlank(canvas) ? 'corrupt' : (canvas ?? 'picture_too_large');
  } catch (error) {
    // Nobody is asked for a password, so a file that opens without one is drawn.
    return (error as Error | null)?.name === 'PasswordException' ? 'encrypted' : 'corrupt';
  } finally {
    await task.destroy();
    worker.destroy();
    console.warn = warn;
  }
}

/** Null when the picture would have too many pixels. */
async function render(
  page: PDFPageProxy,
  { width, turn, maxPixels }: { width: number; turn: Turn; maxPixels: number },
): Promise<Canvas | null> {
  const rotation = (page.rotate + turn) % 360;
  const scale = width / page.getViewport({ scale: 1, rotation }).width;
  const viewport = page.getViewport({ scale, rotation });
  const size = { width, height: Math.max(1, Math.round(viewport.height)) };
  if (!isDrawable(size, maxPixels)) return null;
  const { canvas } = whiteCanvas(size);
  await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;
  return canvas;
}

/** Nothing but the paper: a page whose picture could not be decoded must not pass for an empty one. */
function isBlank(canvas: Canvas): boolean {
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  return data.every((part) => part === 255);
}
