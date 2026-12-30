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
  /** Whether a picture of the file has a `/Decode`, which says what its numbers mean, as far as that is
   * told from the file as it is: not of one in packed operators. pdf.js works it into the pixels it
   * keeps, and does so again each time it reads a page with the picture, so only the first time are they
   * right. */
  hasDecode(): boolean;
  /** The same of a picture that stands between operators that are not packed. pdf.js reads such a one
   * again each time it comes to the operators, also on one page. */
  hasInlineDecode(): boolean;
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

/** Entries of a picture, by their whole names, of which a letter can be its number. They are never
 * packed or locked, only the pixels are. `/D` is short for `/Decode`, and pdf.js knows it everywhere.
 * A mask that is `/None` is none. */
const END = '(?!\\w|#[46][0-9a-f]|#5[0-9a]|#7[0-9a])';
const DECODE = new RegExp(`/(?:D|#44)((?:e|#65)(?:c|#63)(?:o|#6f)(?:d|#64)(?:e|#65))?${END}`, 'gi');
const MASK = new RegExp(
  `/(?:S|#53)(?:M|#4d)(?:a|#61)(?:s|#73)(?:k|#6b)${END}(?!\\s{0,4}/None${END})`,
  'gi',
);
/** So many bytes are searched at once, and so many more are looked at for the end of a name. */
const AT_ONCE = 1_000_000;
const MORE = 64;
/** So many bytes in all are looked at to follow entries, in one search of a file. Where that is not
 * enough, the answer is the careful one. */
const MAX_FOLLOWED = 3_000_000;
/** What it costs beside them to begin with one. */
const EACH = 50;

/** 1 for each byte that is one of these characters. */
const codes = (text: string): Uint8Array => {
  const out = new Uint8Array(256);
  for (const code of Buffer.from(text, 'latin1')) out[code] = 1;
  return out;
};
const BLANK = codes('\0\t\n\f\r ');
const LINE_END = codes('\r\n');
const HEX_END = codes('>');
const IN_NUMBER = codes('0123456789+-.');
/** What ends a name, a number or a word. */
const BETWEEN = codes('\0\t\n\f\r ()<>[]{}/%');
const codeOf = (character: string) => character.charCodeAt(0);
const [PERCENT, OPEN, CLOSE] = [codeOf('%'), codeOf('('), codeOf(')')];
const [LESS, GREATER, SLASH] = [codeOf('<'), codeOf('>'), codeOf('/')];
const [ESCAPE, LIST, LIST_END] = [codeOf('\\'), codeOf('['), codeOf(']')];

/** Behind all bytes that are, or are not, of these. */
function past(all: Buffer, from: number, end: number, these: Uint8Array, is = 1) {
  let at = from;
  while (at < end && these[all[at] as number] === is) at++;
  return at;
}

/** Behind blanks and comments. */
function pastBlanks(all: Buffer, from: number, end: number): number {
  let at = past(all, from, end, BLANK);
  while (at < end && all[at] === PERCENT)
    at = past(all, past(all, at, end, LINE_END, 0), end, BLANK);
  return at;
}

/** Behind a string, in which others can stand. */
function pastString(all: Buffer, from: number, end: number): number {
  let [at, depth] = [from, 0];
  do {
    if (all[at] === ESCAPE) at++;
    else if (all[at] === OPEN) depth++;
    else if (all[at] === CLOSE) depth--;
    at++;
  } while (at < end && depth > 0);
  return Math.min(at, end);
}

/** Whether a list or a string can begin here, or the place of one in the file, `5 0 R`; and how far
 * that was read. Much else in a file has a `/D` too. */
function listAt(all: Buffer, from: number, end: number): [is: boolean, at: number] {
  const [one, next] = [all[from], all[from + 1]];
  if (one === LIST || one === OPEN || (one === LESS && next !== LESS)) return [true, from];
  let at = from;
  for (let begin = -1; begin !== at; ) {
    begin = at;
    at = pastBlanks(all, past(all, at, end, IN_NUMBER), end);
  }
  return [at > from && all[at] === codeOf('R'), at];
}

/** Goes on from an entry to the end of those around it, as pdf.js reads them, each byte once. `from`:
 * behind its name. What is no value counts as one, and what stands where a name should is skipped. */
function follow(all: Buffer, from: number, end: number): [is: 'stream' | 'ID' | null, at: number] {
  const [isList, begin] = listAt(all, pastBlanks(all, from, end), end);
  if (!isList) return [null, begin];
  // Whether each of those that this is in is a list, and whether a name was read whose value is next.
  const lists = [false];
  let [at, isValue] = [begin, true];
  while (at < end) {
    const [one, next, inList] = [all[at] as number, all[at + 1], lists.at(-1) === true];
    const isNamed = isValue;
    isValue = false;
    if (one === OPEN) at = pastString(all, at, end);
    // pdf.js reads none of it then.
    else if (one === CLOSE) return [null, at];
    else if (one === SLASH) {
      at = past(all, at + 1, end, BETWEEN, 0);
      isValue = !inList && !isNamed;
    } else if (one === LIST || (one === LESS && next === LESS)) {
      at += one === LIST ? 1 : 2;
      if (inList || isNamed) lists.push(one === LIST);
    } else if (one === LESS) at = past(all, at, end, HEX_END, 0) + 1;
    else if (one === LIST_END) {
      at++;
      if (inList) lists.pop();
    } else if (one === GREATER && next === GREATER) {
      at = pastBlanks(all, at + 2, end);
      if (inList || isNamed) continue;
      if (all.toString('latin1', at, at + 6) === 'stream') return ['stream', at];
      lists.pop();
      if (lists.length === 0) return [null, at];
    } else if (BETWEEN[one]) at++;
    else {
      const word = at;
      at = past(all, at, end, BETWEEN, 0);
      // pdf.js ends a word that it knows, whatever comes behind it.
      if (lists.length === 1 && all.toString('latin1', word, at).includes('ID')) return ['ID', at];
    }
    at = pastBlanks(all, at, end);
  }
  return [null, at];
}

function has(
  bytes: Uint8Array,
  entry: RegExp,
  isIt: (found: RegExpExecArray, after: () => 'stream' | 'ID' | null) => boolean = () => true,
): boolean {
  let left = MAX_FOLLOWED;
  const all = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let from = 0; from < all.length; from += AT_ONCE) {
    const text = all.toString('latin1', from, from + AT_ONCE + MORE);
    for (const found of text.matchAll(entry)) {
      if (found.index >= AT_ONCE) break;
      // What the entries are followed by, when they are those of a picture: `ID` when it stands between
      // the operators.
      const after = () => {
        const end = from + found.index + found[0].length;
        const [is, at] = follow(all, end, Math.min(all.length, end + left));
        left -= EACH + at - end;
        return is;
      };
      if (isIt(found, after) || left <= 0) return true;
    }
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
  let inline: boolean | undefined;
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
          decode ??= has(bytes, DECODE, ([, long], after) => !!long || after() !== null);
          return decode;
        },
        hasInlineDecode: () => {
          inline ??= has(bytes, DECODE, (_, after) => after() === 'ID');
          return inline;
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
