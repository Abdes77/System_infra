// The limits on what any reader of a file gives (TAS9 design D13), applied at this one place to
// the lines of every reader, also those added later: marks that hide or turn text are removed,
// and the content is cut to a size. Whatever is left out is said in a notice. Every step is a
// single pass, so the time is linear in the text. Pure: no database, no I/O, no log line.
import { UNSAFE_CHARS } from '../../files/detect.ts';

export interface ContentLine {
  n: number;
  page: number;
  text: string;
}

/** The most characters (UTF-16 code units) of one file, each line end counted as one. */
export const MAX_CONTENT_CHARS = 200_000;
export const MAX_CONTENT_LINES = 50_000;
/** The longest line; a longer one becomes several lines. */
export const MAX_LINE_CHARS = 2_000;

/** A half of a surrogate pair without its other half: under `u` a whole pair never matches. */
const LONE_HALF = /\p{Cs}/gu;
/** The invisible tag characters, which can carry a text no person sees. */
export const TAG_CHARS = /[\u{E0000}-\u{E007F}]+/gu;
/** The marks of a file name (C0, C1, DEL, direction marks) but for the tab, in runs. */
const MARKS = new RegExp(`(?:(?!\\t)${UNSAFE_CHARS.source})+`, 'g');
/** The two line ends that are no control characters. */
const LINE_ENDS = /[\u2028\u2029]/g;

/** Where a slice from 0 to `end` may end so that no surrogate pair is cut in two. */
function pairEnd(text: string, end: number): number {
  if (end >= text.length) return text.length;
  const code = text.charCodeAt(end - 1);
  return code >= 0xd800 && code <= 0xdbff ? end - 1 : end;
}

/** A line is cleaned in pieces: one very long run of marks would overflow the stack of a match. */
const CLEAN_CHARS = 65_536;

/**
 * The text without the marks, and with a space for each line end inside it, so that only the
 * server's numbers start a line. It stops once more is kept than a content holds, so the time does
 * not grow with what is left out anyway.
 */
export function cleaned(text: string): { text: string; removed: boolean } {
  let out = '';
  let removed = false;
  for (let at = 0; at < text.length && out.length <= MAX_CONTENT_CHARS; ) {
    const end = pairEnd(text, at + CLEAN_CHARS);
    // Halves first: removing a mark between two lone halves must not make a pair of them.
    const whole = text.slice(at, end).replace(LONE_HALF, '\uFFFD').replace(LINE_ENDS, ' ');
    const kept = whole.replace(MARKS, '').replace(TAG_CHARS, '');
    if (kept.length !== whole.length) removed = true;
    out += kept;
    at = end;
  }
  return { text: out, removed };
}

function split(text: string): string[] {
  if (text.length <= MAX_LINE_CHARS) return [text];
  const parts: string[] = [];
  for (let at = 0; at < text.length; ) {
    const end = pairEnd(text, at + MAX_LINE_CHARS);
    parts.push(text.slice(at, end));
    at = end;
  }
  return parts;
}

/**
 * The lines of a reader within the limits, numbered anew from 1, with its notices and those of
 * the limits, each once. What is over is left out at a whole line of the reader; only when no
 * text would remain is that line cut inside.
 */
export function limitContent(
  lines: readonly ContentLine[],
  notices: readonly string[],
): { lines: ContentLine[]; notices: string[] } {
  const out: ContentLine[] = [];
  const said = new Set(notices);
  // `used` counts the line ends too; `held` is the text alone.
  let used = 0;
  let held = 0;
  const add = (page: number, text: string): void => {
    out.push({ n: out.length + 1, page, text });
    used += text.length + 1;
    held += text.length;
  };
  for (const line of lines) {
    const { text, removed } = cleaned(line.text);
    if (removed) said.add('marks_removed');
    // A line longer than the whole budget is never split in full.
    const parts = split(text.slice(0, MAX_CONTENT_CHARS + 1));
    const fits =
      used + text.length + parts.length <= MAX_CONTENT_CHARS &&
      out.length + parts.length <= MAX_CONTENT_LINES;
    if (fits) {
      if (parts.length > 1) said.add('line_split');
      for (const part of parts) add(line.page, part);
      continue;
    }
    said.add('text_cut');
    if (held === 0) {
      for (const part of parts) {
        const room = MAX_CONTENT_CHARS - used - 1;
        if (room <= 0 || out.length >= MAX_CONTENT_LINES) break;
        add(line.page, part.slice(0, pairEnd(part, room)));
        if (parts.length > 1) said.add('line_split');
      }
    }
    break;
  }
  return { lines: out, notices: [...said] };
}
