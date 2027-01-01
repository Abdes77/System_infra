// The one implementation of `PageSource` (src/intake/documents/pictures.ts). Test code: the server's
// source may import only types of `@erp/intake-docs`, and no running server reads a document. The
// only file outside that package that draws a page or cuts a picture.
import {
  type Band,
  cropPlace,
  cutBands,
  DocReadError,
  drawPage,
  type PageImage,
  type ReaderRunner,
  type Turn,
  wholeImage,
} from '@erp/intake-docs';
import { processRunner } from '@erp/intake-docs/process';
import {
  type Cut,
  type HiddenState,
  NoPictureError,
  type PageSource,
  type Strip,
} from '../../../src/intake/documents/pictures.ts';

export interface PageSourceOptions {
  /** What the source states of a page; without it the member is missing: this file can not know. */
  hiddenText?: HiddenState | ((page: number) => HiddenState | undefined);
  runner?: ReaderRunner;
}

const failure = (error: unknown): unknown => {
  if (error instanceof DocReadError) {
    return new NoPictureError(error.code === 'time' ? 'again' : 'never');
  }
  return error instanceof RangeError ? new NoPictureError('never') : error;
};

const part = (value: number): number => Math.min(1, Math.max(0, value));

/** A strip of the drawn page, rounded to whole pixel rows. */
function stripBand(image: PageImage, whole: Band, { from, share }: Strip): Band {
  const all = image.height;
  const top = Math.round(from * all);
  const bottom = Math.round((from + share) * all);
  // `cropPlace` rounds outwards: a quarter of a pixel is taken off at both ends.
  const box = whole.toPage({ x0: 0, x1: 1, y0: (top + 0.25) / all, y1: (bottom - 0.25) / all });
  return {
    id: `${image.page}-${image.turn}-${top}-${bottom}`,
    page: image.page,
    turn: image.turn,
    width: image.width,
    height: bottom - top,
    jpeg: cropPlace(image, box, 0).jpeg,
    toPage: ({ x0, y0, x1, y1 }) =>
      whole.toPage({
        x0,
        y0: (top + part(y0) * (bottom - top)) / all,
        x1,
        y1: (top + part(y1) * (bottom - top)) / all,
      }),
  };
}

function cutOf(image: PageImage, cut: Cut): Band[] {
  if (cut === 'bands') return cutBands(image);
  const whole = wholeImage(image);
  return cut === 'whole' ? [whole] : cut.strips.map((strip) => stripBand(image, whole, strip));
}

export function pageSource(
  bytes: Uint8Array,
  options: PageSourceOptions = {},
): PageSource & { readonly drawn: { page: number; turn: Turn; width: number; cut: Cut }[] } {
  const runner = options.runner ?? processRunner();
  const drawn: { page: number; turn: Turn; width: number; cut: Cut }[] = [];
  // A page is drawn once for a source.
  const images = new Map<string, PageImage>();
  return {
    drawn,
    async draw({ page, turn, width, cut, signal }) {
      drawn.push({ page, turn, width, cut });
      if (signal?.aborted) throw new NoPictureError('again');
      const key = `${page} ${turn} ${width}`;
      try {
        let image = images.get(key);
        if (!image) {
          image = await drawPage({ bytes, page, turn, width, signal }, runner);
          images.set(key, image);
        }
        const hidden =
          typeof options.hiddenText === 'function' ? options.hiddenText(page) : options.hiddenText;
        return {
          page,
          turn,
          width: image.width,
          height: image.height,
          pieces: cutOf(image, cut),
          ...(hidden === undefined ? {} : { hiddenText: hidden }),
        };
      } catch (error) {
        throw failure(error);
      }
    },
  };
}

/** A page of a PDF as the bytes of a photo: material for tests. */
export async function photoOf(bytes: Uint8Array, page = 1): Promise<Uint8Array> {
  return (await drawPage({ bytes, page }, processRunner())).jpeg;
}

/** A JPEG, a PNG or a WebP: no text objects. */
function isPhoto(bytes: Uint8Array): boolean {
  const start = Buffer.from(bytes.subarray(0, 12)).toString('latin1');
  return (
    start.startsWith('\xff\xd8\xff') ||
    start.startsWith('\x89PNG') ||
    (start.startsWith('RIFF') && start.endsWith('WEBP'))
  );
}

interface Stream {
  dict: string;
  from: number;
  to: number;
}

/** The content streams of a page of a **made-up** PDF, whose objects stand one after the other and
 * in no object stream; null when they are not found so. */
function contentsOf(file: string, page: number): Stream[] | null {
  const body = (number: string): { at: number; text: string } | null => {
    const found = new RegExp(`(?<![0-9])${number} 0 obj\\s`).exec(file);
    return found ? { at: found.index, text: file.slice(found.index) } : null;
  };
  const kids = /\/Kids\s*\[([^\]]*)\]/.exec(file)?.[1];
  const kid = [...(kids ?? '').matchAll(/(\d+) 0 R/g)][page - 1]?.[1];
  if (kid === undefined) return null;
  const own = body(kid)?.text.split('endobj', 1)[0];
  const contents = /\/Contents\s*(\[[^\]]*\]|\d+ 0 R)/.exec(own ?? '')?.[1];
  if (contents === undefined) return null;
  const streams: Stream[] = [];
  for (const [, number] of contents.matchAll(/(\d+) 0 R/g)) {
    const object = body(number as string);
    const head = object && /^\d+ 0 obj\s*(<<[\s\S]*?>>)\s*stream\r?\n/.exec(object.text);
    const length = head && /\/Length (\d+)(?! 0 R)/.exec(head[1] as string)?.[1];
    if (!object || !head || !length) return null;
    const from = object.at + head[0].length;
    streams.push({ dict: head[1] as string, from, to: from + Number(length) });
  }
  return streams;
}

const TEXT_OBJECT = /(?<!\S)BT(?!\S)[\s\S]*?(?<!\S)ET(?!\S)/g;

/**
 * `hiddenText` of a page of **made-up** material, measured, not guessed: a PDF page is drawn with
 * and without its text objects. `unknown` where that can not be done.
 */
export async function hiddenTextOf(bytes: Uint8Array, page = 1): Promise<HiddenState> {
  if (isPhoto(bytes)) return 'none';
  const file = Buffer.from(bytes).toString('latin1');
  // Text may also stand in a form, or packed away: neither is looked into here.
  if (!file.startsWith('%PDF') || /\/Subtype\s*\/Form|\/Encrypt/.test(file)) return 'unknown';
  const streams = contentsOf(file, page);
  if (!streams || streams.some(({ dict }) => dict.includes('/Filter'))) return 'unknown';
  let without = file;
  for (const { from, to } of streams) {
    const blanked = file.slice(from, to).replace(TEXT_OBJECT, (text) => ' '.repeat(text.length));
    without = without.slice(0, from) + blanked + without.slice(to);
  }
  if (without === file) return 'none';
  const runner = processRunner();
  const [all, bare] = await Promise.all(
    [bytes, new Uint8Array(Buffer.from(without, 'latin1'))].map((one) =>
      drawPage({ bytes: one, page }, runner),
    ),
  );
  return Buffer.from((all as PageImage).jpeg).equals((bare as PageImage).jpeg) ? 'none' : 'some';
}
