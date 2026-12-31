// The kind of a document, from its bytes (docs/design/part-40-documents.md 10.1, "Kind"), and the
// encoding of a text.
import { Buffer } from 'node:buffer';
import { fileTypeFromBuffer } from 'file-type';
import type { DocFormat } from './types.ts';

type Kind = { format: DocFormat } | { code: 'unknown_format' | 'heic' };

const UNKNOWN: Kind = { code: 'unknown_format' };

/** What `file-type` calls the kinds there is an answer for. */
const BINARY: Readonly<Record<string, Kind>> = {
  pdf: { format: 'pdf' },
  docx: { format: 'docx' },
  jpg: { format: 'image' },
  png: { format: 'image' },
  apng: { format: 'image' },
  webp: { format: 'image' },
  gif: { format: 'image' },
  heic: { code: 'heic' },
  // Written in letters, but no text for a person.
  rtf: UNKNOWN,
  ps: UNKNOWN,
  eps: UNKNOWN,
};

/** How much of a text is looked at: the header lines of an e-mail can be long. */
const SAMPLE_BYTES = 65_536;
/** Of a text's bytes at most this part are control characters other than space, tab and line ends. */
const MAX_CONTROLS = 0.02;

/** The tags a page or a fragment of one can start with. */
const TAGS = new Set(
  (
    'html head title meta link style script base body article section nav aside header footer ' +
    'main address h1 h2 h3 h4 h5 h6 p hr br pre blockquote center div span font ol ul li dl dt dd ' +
    'figure a b i u s em strong small mark sub sup q cite code img ' +
    'table caption colgroup col thead tbody tfoot tr th td'
  ).split(' '),
);

/** The kind of a document that is not empty. `hint` counts only when the bytes are a text. */
export async function kindOf(bytes: Uint8Array, hint?: 'text' | 'html' | 'eml'): Promise<Kind> {
  // First, because `file-type` takes some of the marks for sound.
  const mark = markOf(bytes);
  // A program that takes a PDF for a text sets a mark in front of it; readers open it all the same.
  if (mark === 'utf-8' && startsWith(bytes.subarray(3), '%PDF-')) return { format: 'pdf' };
  if (mark === null) {
    const known = BINARY[(await fileTypeFromBuffer(bytes))?.ext ?? ''];
    // `file-type` looks at the first three letters only, and "GIFT CARDS" is a text.
    if (known && (!startsWith(bytes, 'GIF') || startsWith(bytes, 'GIF8'))) return known;
    // Every other name it gives is not believed: to it "BMW parts" is a picture and "solid oak" a
    // model. What is no text shows in the bytes.
  }
  if (!isText(bytes, mark)) return UNKNOWN;
  // A character cut in two at the end of the sample does no harm here.
  const start = new TextDecoder(mark ?? 'utf-8')
    .decode(bytes.subarray(0, SAMPLE_BYTES))
    .trimStart();
  // The parser would read the first of several messages and take the others for its text, with
  // what is hidden in them.
  if ((hint ?? 'eml') === 'eml' && ENVELOPE.test(start) && isMailbox(bytes, mark)) return UNKNOWN;
  if (hint) return { format: hint };
  if (startsAsHtml(start)) return { format: 'html' };
  return { format: startsAsMail(start, bytes.length > SAMPLE_BYTES) ? 'eml' : 'text' };
}

function startsWith(bytes: Uint8Array, letters: string): boolean {
  return [...letters].every((letter, i) => bytes[i] === letter.charCodeAt(0));
}

function isText(bytes: Uint8Array, mark: Mark | null): boolean {
  if (mark === 'utf-16le' || mark === 'utf-16be') {
    // The character NUL; half of the bytes of a plain text are NUL here.
    for (let i = 0; i + 1 < bytes.length; i += 2) if (!bytes[i] && !bytes[i + 1]) return false;
    return true;
  }
  if (bytes.includes(0)) return false;
  const sample = bytes.subarray(0, SAMPLE_BYTES);
  let controls = 0;
  // 9 to 13 are the tab and the ends of lines and pages; 27 changes the letters in Japanese mail.
  for (const byte of sample) {
    if (byte < 9 || (byte > 13 && byte < 32 && byte !== 27) || byte === 127) controls++;
  }
  return controls <= sample.length * MAX_CONTROLS;
}

function startsAsHtml(start: string): boolean {
  if (/^<(?:!--|!doctype\s+html\b)/i.test(start)) return true;
  if (/^<\?xml\s/i.test(start)) {
    return /^\s*<(?:!doctype\s+html|html)\b/i.test(start.slice(start.indexOf('?>') + 2));
  }
  const tag = /^<([a-z][a-z0-9]*)(?=[\s/>])/i.exec(start)?.[1];
  return tag !== undefined && TAGS.has(tag.toLowerCase());
}

/** The line a mailbox (mbox) has above each message: `From ann@example.com Mon Jan  5 10:00:00 2026`.
 * The time is looked for once: a line of many times would else be gone through for each of them. */
const ENVELOPE = /^From \S+ (?=[^\r\n]*\d\d:\d\d)[^\r\n]*(?:\r\n|\r|\n)/;

/** A mailbox with more than one message. Its first line that is not empty is an `ENVELOPE`. */
function isMailbox(bytes: Uint8Array, mark: Mark | null): boolean {
  const all =
    mark === 'utf-16le' || mark === 'utf-16be'
      ? Buffer.from(decodeText(bytes).text)
      : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  const isEnvelope = (at: number) => {
    const lines = all.toString('latin1', at, at + 400);
    const end = ENVELOPE.exec(lines)?.[0].length;
    return end !== undefined && /^[!-9;-~]+:/.test(lines.slice(end));
  };
  // A byte order mark and blank lines can stand before it.
  if (!isEnvelope(all.indexOf('From '))) return false;
  for (let at = all.indexOf('\nFrom '); at >= 0; at = all.indexOf('\nFrom ', at + 1)) {
    // Behind an empty line only, and looked at by its bytes first: there can be millions.
    const before = all[at - 1] === 13 ? all[at - 2] : all[at - 1];
    if (before === 10 && (all[at + 6] ?? 0) > 32 && isEnvelope(at + 1)) return true;
  }
  return false;
}

/** Header lines and, unless the sample ends inside of them (`more`), an empty line or the end. */
function startsAsMail(start: string, more: boolean): boolean {
  let sure = false;
  const lines = start.replace(ENVELOPE, '').split(/\r\n|\r|\n/);
  for (const [i, line] of lines.entries()) {
    if (line === '') return sure;
    if (/^(?:from|received|mime-version):/i.test(line)) sure = true;
    else if (i > 0 && /^[ \t]/.test(line))
      continue; // goes on from the line above
    else if (!/^[!-9;-~]+:/.test(line)) return sure && more && i === lines.length - 1;
  }
  return sure;
}

// ---------- encoding ----------

type Mark = 'utf-8' | 'utf-16le' | 'utf-16be';

/** The encoding a byte order mark names. */
function markOf(bytes: Uint8Array): Mark | null {
  const [a, b, c] = bytes;
  if (a === 0xef && b === 0xbb && c === 0xbf) return 'utf-8';
  if (a === 0xff && b === 0xfe) return 'utf-16le';
  if (a === 0xfe && b === 0xff) return 'utf-16be';
  return null;
}

/** A text without its byte order mark. `guessed` names the encoding (notice `encoding_guessed`)
 * when the bytes do not show it, or are not whole in the one they name. */
export function decodeText(bytes: Uint8Array): { text: string; guessed?: string } {
  const mark = markOf(bytes);
  try {
    return { text: new TextDecoder(mark ?? 'utf-8', { fatal: true }).decode(bytes) };
  } catch {
    const guessed = mark ?? 'windows-1252';
    return { text: new TextDecoder(guessed).decode(bytes), guessed };
  }
}
