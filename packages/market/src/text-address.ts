// E-mail and web addresses in a searched form (Q56.1808).
import { isLetter } from './form.ts';
import type { Folded, Span } from './text-fold.ts';

const SPACE = /\s/;
const SPELLED = /[([{]\s*(at|dot)\s*[)\]}]/;

/**
 * `(at)` and `(dot)`, in brackets of any kind and with or without spaces around or in them, written
 * as `@` and `.`. One pass: a space is looked at from one side only.
 */
export function spelledOut(folded: Folded): Folded {
  const { text, from, to } = folded;
  if (!SPELLED.test(text)) return folded;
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
  for (const found of text.matchAll(new RegExp(SPELLED, 'g'))) {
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

// What an address holds besides letters and digits, before its `@` and after it.
const LOCAL = "._%+'-";
const HOST = '.-';

/** The first place of the row of letters, digits and `others` that ends at `end`. */
function back(text: string, end: number, others: string): number {
  let start = end;
  while (start > 0 && end - start < REACH) {
    const isPair = (text.charCodeAt(start - 1) & 0xfc00) === 0xdc00;
    const at = start - (isPair ? 2 : 1);
    if (!others.includes(text[at] as string) && !isLetter(text.codePointAt(at) as number)) break;
    start = at;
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
      const code = text.codePointAt(limit);
      if (code === undefined || !(HOST.includes(text[limit] as string) || isLetter(code))) break;
      limit += code > 0xffff ? 2 : 1;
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

// Any sign ends a name but one that a name goes on with, so that no sign hides an address: brackets,
// quotation marks and commas of every language, `#`, or the `@` of an `(at)` that `spelledOut` has
// joined to it. An address that is one is an e-mail hit and leaves the web hit out.
const ENDING =
  /^(com|net|org|info|biz|eu|shop|store|online|site|app|io|se|no|dk|fi|de|nl|be|fr|es|it|pt|at|ch|pl|uk|ie)(?![\p{L}\p{N}_-])/u;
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
    let first = back(text, dot, HOST);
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
