// The task `draw` of the reading process: a page of a PDF, or a photo, as one JPEG; or, with `cut`,
// the pictures cut out of it, each a JPEG, and the page itself as none, and last whether the page as
// it was drawn shows text that a person may not see (hidden.ts).
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDF_ASSETS } from '../assets.ts';
import { kindOf } from '../kind.ts';
import type { DocLimits } from '../limits.ts';
import type { DrawEmit, Task } from '../process/entry.ts';
import type { DrawTaskInput, HiddenText } from '../process/protocol.ts';
import type { DocErrorCode, Turn } from '../types.ts';
import { type Canvas, cutOut, encoded, release, whiteCanvas } from './canvas.ts';
import { NO_SUCH_PAGE } from './errors.ts';
import { type Filter, type FirstDrawing, hiddenText } from './hidden.ts';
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
interface OnCanvas {
  canvas: Canvas;
  /** Of what is on the canvas. Never rejects. */
  hiddenText(isLate: () => boolean): Promise<HiddenText>;
  /** Ends the work for the document; the canvas stays. */
  close(): Promise<void>;
}
type Failed = DocErrorCode | typeof NO_SUCH_PAGE;

/** So much of a page's time is left when nothing more goes into looking for hidden text: the answer
 * has to be there before the clock of the caller runs out. */
const RESERVE_MS = 1_000;

export const drawHere: Task<DrawTaskInput, DrawEmit> = async (input, emit) => {
  const { page, turn = 0, width = PAGE_WIDTH, cut, places } = input;
  const kind = await kindOf(input.bytes);
  if ('code' in kind) return kind;
  const wanted = { ...input, turn, width };
  let drawn: OnCanvas | Failed = 'unknown_format'; // Word, HTML, e-mail and text have no pages to draw
  if (kind.format === 'pdf') drawn = await drawPdf(wanted);
  else if (kind.format === 'image') drawn = await drawPhoto(wanted);
  if (drawn === NO_SUCH_PAGE) return { code: 'empty', detail: NO_SUCH_PAGE };
  if (typeof drawn === 'string') return { code: drawn };
  const { canvas } = drawn;
  const size = { width: canvas.width, height: canvas.height };
  if (cut === undefined) {
    await drawn.close();
    await emit.picture({ ...size, page, turn, jpeg: encoded(canvas, PAGE_QUALITY) });
    return;
  }
  try {
    await emit.drawn({ ...size, page, turn });
    let number = 0;
    for (const { from, to } of cutPlan(size, { turn, cut, places })) {
      number++;
      await emit.cut({ number, ...to, jpeg: cutOut(canvas, from, to) });
    }
    // Last: whatever becomes of it, the pictures are with the caller.
    const end = input.since + input.limits.maxPageMs - RESERVE_MS;
    await emit.hidden(await drawn.hiddenText(() => performance.now() >= end));
  } finally {
    release(canvas);
    await drawn.close();
  }
};

async function drawPhoto(wanted: Wanted): Promise<OnCanvas | Failed> {
  const { bytes, page, width, turn, limits } = wanted;
  const { maxPixels } = limits;
  if (page !== 1) return NO_SUCH_PAGE;
  const photo = await openPicture(bytes, maxPixels);
  if (typeof photo === 'string') return photo;
  const canvas = drawPicture(photo, { width, turn, maxPixels });
  if (typeof canvas === 'string') return canvas;
  // It has no text but what is in the picture.
  return { canvas, hiddenText: async () => 'none', close: async () => {} };
}

// ---------- a page of a PDF ----------

/** What pdf.js says, and says nowhere else, about a picture it leaves out: too many pixels, or not
 * to be decoded. The rest of the page is drawn as if nothing were missing. */
const TOO_LARGE = 'Image exceeded maximum allowed size';
const FAILED = /Unable to decode (?:inline )?image|getOperatorList - ignoring/;

async function drawPdf(wanted: Wanted): Promise<OnCanvas | Failed> {
  const { bytes, page: number, width, turn, limits } = wanted;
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
  const close = async (): Promise<void> => {
    await task.destroy();
    worker.destroy();
    likeABrowser(false);
    console.warn = warn;
  };
  async function draw(): Promise<OnCanvas | Failed> {
    const document = await task.promise;
    if (document.numPages > maxPages) return 'too_many_pages';
    if (number > document.numPages) return document.numPages > 0 ? NO_SUCH_PAGE : 'empty';
    const page = await document.getPage(number);
    const how = { width, turn, maxPixels };
    let operators: FirstDrawing['operators'] = null;
    const canvas = await render(page, how, {
      filter: (_, list) => {
        operators = list;
        return true;
      },
    });
    if (isTooLarge || !canvas) return 'picture_too_large';
    if (hasFailed && isBlank(canvas)) return 'corrupt';
    const again: FirstDrawing['again'] = async (filter, isLate) => {
      const other = await render(page, how, { filter, isLate });
      if (!other) throw new RangeError('no canvas');
      return other;
    };
    const drawing = { bytes, number, limits, page, canvas, operators, hasFailed, again };
    return { canvas, hiddenText: (isLate) => hiddenText(drawing, isLate), close };
  }
  const drawn = await draw().catch(
    // Nobody is asked for a password, so a file that opens without one is drawn.
    (error: Error | null) => (error?.name === 'PasswordException' ? 'encrypted' : 'corrupt'),
  );
  if (typeof drawn === 'string') await close();
  return drawn;
}

/** Null when the picture would have too many pixels. Every operator is offered to `filter`. When
 * `isLate` says so, it stops and rejects. */
async function render(
  page: PDFPageProxy,
  { width, turn, maxPixels }: { width: number; turn: Turn; maxPixels: number },
  { filter, isLate }: { filter: Filter; isLate?: () => boolean },
): Promise<Canvas | null> {
  const rotation = (page.rotate + turn) % 360;
  const scale = width / page.getViewport({ scale: 1, rotation }).width;
  const viewport = page.getViewport({ scale, rotation });
  const size = { width, height: Math.max(1, Math.round(viewport.height)) };
  if (!isDrawable(size, maxPixels)) return null;
  const { canvas } = whiteCanvas(size);
  const task = page.render({
    canvas: canvas as unknown as HTMLCanvasElement,
    viewport,
    operationsFilter: filter,
  });
  if (isLate) {
    // pdf.js asks after every few milliseconds of drawing.
    task.onContinue = (goOn: () => void) => {
      if (isLate()) task.cancel();
      else goOn();
    };
  }
  try {
    await task.promise;
    return canvas;
  } catch (error) {
    release(canvas);
    throw error;
  }
}

/** Nothing but the paper: a page whose picture could not be decoded must not pass for an empty one. */
function isBlank(canvas: Canvas): boolean {
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  return data.every((part) => part === 255);
}
