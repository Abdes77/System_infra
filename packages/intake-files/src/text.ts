// Bytes to text (TIMPR-DETAILS.md, B3 and C1), for every format that is text.
import { isUtf8 } from 'node:buffer';
import chardet from 'chardet';
import iconv from 'iconv-lite';
import type { Budget } from './limits.ts';

export interface Decoded {
  /** Without its byte order mark. */
  readonly text: string;
  /** In lower case, such as `windows-1252`. */
  readonly encoding: string;
  /** No byte order mark said it. */
  readonly guessed: boolean;
}

/** UTF-16 is looked for in this many bytes at most. */
const SAMPLE = 65_536;
/** Of a sample for `chardet`, at most so many stand before the first byte beyond ASCII. */
const BEFORE = 4_096;
/** Of western Windows; taken when nothing better is known. */
const ANSI = 'windows-1252';

const MARKS: [mark: number[], encoding: string][] = [
  [[0xef, 0xbb, 0xbf], 'utf-8'],
  [[0xff, 0xfe], 'utf-16le'],
  [[0xfe, 0xff], 'utf-16be'],
];

const isPrintable = (byte: number | undefined) => byte !== undefined && byte >= 0x20 && byte < 0x7f;

/** Unassigned or half a surrogate pair: what bytes that are no UTF-16 soon give. */
const NO_CHARACTER = /[\p{Cn}\p{Cs}]/u;

/**
 * UTF-16 by its NUL bytes: each letter, separator and row end of ASCII has one, always on the same
 * side. Text of single bytes with a stray NUL has more pairs of two ASCII letters than NULs.
 *
 * So may Chinese and Japanese in UTF-16: a third of their characters, and three quarters of the
 * hiragana, look like such a pair, and the frequent U+4E00 has its NUL on the other side. They are
 * known by giving nothing but characters, which their own row ends do not when read the other way
 * round (U+0A00 is none).
 */
function utf16Order(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  const size = Math.min(bytes.length, SAMPLE);
  let first = 0;
  let second = 0;
  let letters = 0;
  for (let i = 0; i + 1 < size; i += 2) {
    if (bytes[i] === 0) first++;
    if (bytes[i + 1] === 0) second++;
    if (isPrintable(bytes[i]) && isPrintable(bytes[i + 1])) letters++;
  }
  const [most, least] = first > second ? [first, second] : [second, first];
  // One or two NULs are a pattern only where there is little else.
  if (most < 3 && most * 4 < size) return null;
  // The other side may hold a few, since characters such as U+0100 have a NUL there.
  const isMostlyAscii = most > letters && most > 4 * least;
  if (!isMostlyAscii && letters * 8 >= size * 3) return null;
  const orders = ['utf-16le', 'utf-16be'] as const;
  const likely = first > second ? orders[1] : orders[0];
  const sample = Buffer.from(bytes.subarray(0, size));
  const isText = (order: string) =>
    // The sample may end inside a surrogate pair.
    !NO_CHARACTER.test(iconv.decode(sample, order).replace(/[\uD800-\uDBFF]$/, ''));
  if (isText(likely)) return likely;
  return orders.find(isText) ?? (isMostlyAscii ? likely : null);
}

function guess(bytes: Uint8Array, budget: Budget): string | null {
  // No text but UTF-16 holds a NUL, so whatever else has one needs no decoding to be refused.
  if (bytes.includes(0)) return utf16Order(bytes);
  if (isUtf8(bytes)) return 'utf-8';
  const size = budget.takeGuess(bytes.length);
  const first = bytes.findIndex((byte) => byte >= 0x80);
  const from = Math.max(first - Math.min(BEFORE, size / 2), 0);
  const name = chardet.detect(bytes.subarray(from, from + size))?.toLowerCase();
  // It may name one that bytes beyond ASCII without a NUL cannot be, mostly for a few characters.
  if (!name || /^(?:ascii|utf-16|utf-32)/.test(name) || !iconv.encodingExists(name)) return ANSI;
  // ISO-8859-1 differs only in 32 bytes, control characters there and `€` or `“` in Windows.
  return name === 'iso-8859-1' ? ANSI : name;
}

/** At most 1 % control characters; tab, row ends and form feed are none. */
function readable(text: string): boolean {
  let controls = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 0) return false;
    if (c < 0x20 ? c !== 9 && c !== 10 && c !== 12 && c !== 13 : c >= 0x7f && c < 0xa0) controls++;
  }
  return controls * 100 <= text.length;
}

/**
 * The text of a file, or `null` when its bytes are none. After many guesses on one `budget` an
 * encoding is guessed from less of the file. Bytes that are only looked at and not read as a table are
 * not taken from the budget for text: those of the file itself may be all it has.
 */
export function decodeText(bytes: Uint8Array, budget: Budget, isLook = false): Decoded | null {
  const marked = MARKS.find(([mark]) => mark.every((byte, i) => bytes[i] === byte))?.[1];
  const encoding = marked ?? guess(bytes, budget);
  if (!encoding) return null;
  if (!isLook) budget.takeText(bytes.length);
  const text = iconv.decode(
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    encoding,
  );
  return readable(text) ? { text, encoding, guessed: !marked } : null;
}
