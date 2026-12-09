// Parses a V8 `error.stack` into Sentry's structured frames (TOBS01). Written here: nothing
// installed parses V8 stacks and a new dependency is not this track's to add. No line of the
// stack leaves this file except as a parsed frame, after the header (name and message) is cut.
import { scrubSecrets } from '../adapters/scrub.ts';

export interface StackFrame {
  filename: string;
  function: string;
  lineno: number;
  colno: number;
  in_app: boolean;
}

const MAX_FRAMES = 50;
const LOCATION = /^(.*):(\d+):(\d+)$/;
const FRAME_LINE = /^\s+at (.+)$/;

const SCHEME_CHAR = /[A-Za-z0-9+.-]/;
const LETTER = /[A-Za-z]/;

/** One run of non-space text cut at the first `?` or `#` after its first `<scheme>://`. */
function cutQuery(word: string): string {
  for (let i = word.indexOf('://'); i !== -1; i = word.indexOf('://', i + 1)) {
    // The scheme is the run of scheme characters before `://`; it needs a letter. The runs
    // before two `://` never overlap, so the walks back stay linear in the word's length.
    let letter = false;
    for (let s = i - 1; s >= 0 && SCHEME_CHAR.test(word[s] as string); s--) {
      if (LETTER.test(word[s] as string)) letter = true;
    }
    if (!letter) continue;
    const q = word.slice(i + 3).search(/[?#]/);
    return q < 0 ? word : word.slice(0, i + 3 + q);
  }
  return word;
}

/**
 * `text` with the query and fragment of every URL removed (up to the next space). Linear in the
 * length of the text: an error message can hold a whole request body (F-09, F-12), and a pattern
 * retried at every position took seconds per 100 kB.
 */
export function stripQueries(text: string): string {
  return text.replace(/\S+/g, cutQuery);
}

/** Scrubbed, query-free text. */
export function cleanText(text: string): string {
  return stripQueries(scrubSecrets(text));
}

/** The message without lines that look like stack lines: they must never reach a report. */
export function messageText(message: string): string {
  return cleanText(
    message
      .split('\n')
      .filter((line) => !FRAME_LINE.test(line))
      .join('\n'),
  );
}

function bodyAfterHeader(err: Error, stack: string): string | null {
  const header = err.message ? `${err.name}: ${err.message}` : err.name;
  if (stack.startsWith(header)) return stack.slice(header.length);
  const lines = stack.split('\n');
  const messageLines = err.message.split('\n');
  const last = messageLines.at(-1) ?? '';
  // The header holds at least as many lines as the message: an earlier line that happens to
  // hold the last one is still inside the header.
  const at = lines.findIndex((line, i) => i >= messageLines.length - 1 && line.includes(last));
  if (at < 0) return null;
  return `\n${lines.slice(at + 1).join('\n')}`;
}

function parseLine(line: string): StackFrame | null {
  const m = FRAME_LINE.exec(line);
  if (!m) return null;
  let rest = (m[1] as string).trimEnd();
  let fn = '';
  let location = rest;
  const paren = /^(.+?) \((.+)\)$/.exec(rest);
  if (paren) {
    fn = paren[1] as string;
    location = paren[2] as string;
  } else {
    rest = rest.replace(/^async /, '');
    location = rest;
  }
  fn = fn.replace(/^async /, '');
  if (/^eval at /.test(location)) location = location.slice(location.lastIndexOf(', ') + 2);
  const loc = LOCATION.exec(location);
  if (!loc) return null;
  let file = loc[1] as string;
  file = file.replace(/^file:\/\//, '');
  file = file.replace(/[?#].*$/, '');
  if (!file) return null;
  const filename = cleanText(file);
  return {
    filename,
    function: cleanText(fn || '<anonymous>'),
    lineno: Number(loc[2]),
    colno: Number(loc[3]),
    in_app: !(filename.includes('/node_modules/') || filename.startsWith('node:')),
  };
}

/** The frames of an error's stack, oldest first, at most 50 (the newest ones). */
export function parseStack(err: Error): StackFrame[] {
  const stack = typeof err.stack === 'string' ? err.stack : '';
  const body = stack ? bodyAfterHeader(err, stack) : null;
  if (body === null) return [];
  const frames: StackFrame[] = [];
  for (const line of body.split('\n')) {
    const frame = parseLine(line);
    if (frame) frames.push(frame);
  }
  return frames.slice(0, MAX_FRAMES).reverse();
}
