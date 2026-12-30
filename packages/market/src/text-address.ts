// E-mail and web addresses in a searched form (Q56.1808).
import type { Folded, Span } from './text-fold.ts';

const SPACE = /\s/;

/**
 * `(at)` and `(dot)`, in round or square brackets and with or without spaces around them, written
 * as `@` and `.`. One pass: a space is looked at from one side only.
 */
export function spelledOut(folded: Folded): Folded {
  const { text, from, to } = folded;
  let out = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let done = 0;
  const copy = (until: number) => {
    for (let i = done; i < until; i += 1) {
      starts.push(from[i] as number);
      ends.push(to[i] as number);
    }
    out += text.slice(done, until);
  };
  for (const found of text.matchAll(/[([](at|dot)[)\]]/g)) {
    let before = found.index;
    while (before > done && SPACE.test(text[before - 1] as string)) before -= 1;
    let after = found.index + found[0].length;
    copy(before);
    out += found[1] === 'at' ? '@' : '.';
    starts.push(from[found.index] as number);
    ends.push(to[after - 1] as number);
    while (SPACE.test(text[after] ?? '')) after += 1;
    done = after;
  }
  copy(text.length);
  return { text: out, from: starts, to: ends };
}

/** How far an address is read from its `@` or from the dot before its ending. */
const REACH = 64;

// Each is asked about two units at a time, so that a character of two units is read whole.
const LOCAL = /[\p{L}\p{N}._%+'-]$/u;
const HOST_END = /[\p{L}\p{N}.-]$/u;
const HOST = /^[\p{L}\p{N}.-]/u;

/** The first place of the row of `allowed` characters that ends at `end`. */
function back(text: string, end: number, allowed: RegExp): number {
  let start = end;
  while (start > 0 && end - start < REACH) {
    const found = allowed.exec(text.slice(Math.max(0, start - 2), start));
    if (!found) break;
    start -= found[0].length;
  }
  return start;
}

/** The addresses of `text`, which has been through `spelledOut`. */
export function emails(text: string): Span[] {
  const out: Span[] = [];
  for (let at = text.indexOf('@'); at >= 0; at = text.indexOf('@', at + 1)) {
    let start = back(text, at, LOCAL);
    while (start < at && (text[start] === '.' || text[start] === "'")) start += 1;
    if (start === at) continue;
    let limit = at + 1;
    while (limit - at <= REACH) {
      const found = HOST.exec(text.slice(limit, limit + 2));
      if (!found) break;
      limit += found[0].length;
    }
    const labels = text.slice(at + 1, limit).split('.');
    let length = -1;
    let end = 0;
    for (const [i, label] of labels.entries()) {
      if (label === '') break;
      length += label.length + 1;
      if (i > 0 && /^(\p{L}{2}|xn--)/u.test(label)) end = at + 1 + length;
    }
    while (text[end - 1] === '-') end -= 1;
    if (end > 0) out.push([start, end]);
  }
  return out;
}

// Quotation marks of every language end a name as `"` does, and so does the `@` of an `(at)` that
// `spelledOut` has joined to it: an address that is one is an e-mail hit and leaves the web hit out.
const ENDING =
  /^(com|net|org|info|biz|eu|shop|store|online|site|app|io|se|no|dk|fi|de|nl|be|fr|es|it|pt|at|ch|pl|uk|ie)(?=$|[\s/.,;:!?)\]"'“”„‘’‚«»‹›@])/;
const TRAILING = /[.,;:!?)\]"'“”„‘’‚«»‹›]/;

/** The web addresses of `text`, which has been through `spelledOut`. */
export function webs(text: string): Span[] {
  const found: Span[] = [];
  // `http` or `www.`, up to the next space, without the signs that end a sentence.
  const start = /http|www\./g;
  for (let match = start.exec(text); match; match = start.exec(text)) {
    let end = start.lastIndex;
    while (end < text.length && !SPACE.test(text[end] as string)) end += 1;
    const least = start.lastIndex;
    start.lastIndex = end;
    while (end > least && TRAILING.test(text[end - 1] as string)) end -= 1;
    found.push([match.index, end]);
  }
  // A name and one of the endings.
  for (let dot = text.indexOf('.'); dot >= 0; dot = text.indexOf('.', dot + 1)) {
    const ending = ENDING.exec(text.slice(dot + 1, dot + 9))?.[1];
    if (!ending) continue;
    let first = back(text, dot, HOST_END);
    while (first < dot && (text[first] === '.' || text[first] === '-')) first += 1;
    if (first < dot) found.push([first, dot + 1 + ending.length]);
  }
  found.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const out: [number, number][] = [];
  for (const [from, to] of found) {
    const last = out.at(-1);
    if (last && from < last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}
