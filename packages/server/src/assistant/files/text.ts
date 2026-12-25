// The reader of plain text (TAS9 design D13): bytes become numbered lines. Also the decoding and
// line splitting the table reader shares. The limits are not applied here but in `limits.ts`.
import { type ContentLine, MAX_CONTENT_LINES } from './limits.ts';
import type { FileContent } from './readers.ts';

/** No more bytes are decoded: the most characters a content holds always fit in them. */
export const TEXT_READ_BYTES = 1_048_576;

export interface DecodedText {
  text: string;
  /** The end of the file is not in `text`. */
  partial: boolean;
}

function encodingOf(bytes: Uint8Array): 'utf-8' | 'utf-16le' | 'utf-16be' | null {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  return null;
}

/**
 * The text of the first `TEXT_READ_BYTES` bytes: by the byte order mark, without one UTF-8 when
 * it is sound and else Windows-1252. Null when it holds a NUL character, so it is no text.
 */
export function decodeText(bytes: Uint8Array, complete: boolean): DecodedText | null {
  const head = bytes.subarray(0, TEXT_READ_BYTES);
  const partial = !complete || bytes.length > TEXT_READ_BYTES;
  // With `stream` a character cut in two at the end is held back and is no fault.
  const decode = (encoding: string, fatal = false): string =>
    new TextDecoder(encoding, { fatal }).decode(head, { stream: partial });
  const marked = encodingOf(head);
  let text: string;
  if (marked) text = decode(marked);
  else {
    try {
      text = decode('utf-8', true);
    } catch {
      text = decode('windows-1252');
    }
  }
  return text.includes('\0') ? null : { text, partial };
}

/**
 * The lines of a text, ended by `\r\n`, `\n` or `\r`, on page 1. It stops at one line more than
 * a content may hold, so the limits still see that something is over.
 */
export function textLines(text: string): ContentLine[] {
  const lines: ContentLine[] = [];
  const end = /\r\n|\n|\r/g;
  let at = 0;
  while (at < text.length && lines.length <= MAX_CONTENT_LINES) {
    end.lastIndex = at;
    const found = end.exec(text);
    lines.push({ n: lines.length + 1, page: 1, text: text.slice(at, found?.index ?? text.length) });
    at = found ? end.lastIndex : text.length;
  }
  return lines;
}

export function readText(bytes: Uint8Array, complete: boolean): FileContent {
  const decoded = decodeText(bytes, complete);
  if (!decoded) return { kind: 'other', code: 'damaged' };
  return {
    kind: 'text',
    pages: 1,
    lines: textLines(decoded.text),
    notices: decoded.partial ? ['text_cut'] : [],
  };
}
