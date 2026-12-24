// What the pretended networks find and count in a text, written from autobuild/steps/TPO9-DEFINITIONS.md
// (the numbers in brackets) and apart from the check: neither side reads the other's code, and
// `test/pure.test.ts` holds that. Where a definition leaves room, the stricter reading stands here.
import emojiRegex from 'emoji-regex';
import tlds from 'tlds' with { type: 'json' };
import type { CountWay } from '../rules.ts';

export interface Span {
  from: number;
  to: number;
}
export interface FoundAddress extends Span {
  /** With `http://` or `https://` (1); else only a doubtful one (2). */
  certain: boolean;
}

const TLDS: ReadonlySet<string> = new Set(tlds);

/** Letters with accents to U+024F, and digits: what labels and paths are made of. */
const SIGN = 'A-Za-z0-9\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u024F';
const LABEL = `[${SIGN}](?:[${SIGN}-]*[${SIGN}])?`;
/** Not directly after one of these: `a@b.example.com`, `my_host.example.com`, `/b.example.com`. */
const NOT_AFTER = '(?<![A-Za-z0-9@#$_./-])';
/** A certain one may follow a letter with an accent, which is no beginning of its own then. */
const START = new RegExp(`${NOT_AFTER}https?://(?=[${SIGN}])`, 'gi');
const DOUBTFUL_START = new RegExp(`${NOT_AFTER}(?=[${SIGN}])`, 'gi');
/** After a name (1). No longer word than 256 signs is read, so that `a.com:a.com:...` stays quick. */
const USER_INFO = `(?::[A-Za-z0-9._~:!$&'*+,;=%-]{0,256})?@`;
const BLANK = '\uFFFC';

const hits = (a: Span, all: readonly Span[]) => all.some((b) => a.from < b.to && b.from < a.to);

/** The text `pattern` finds exactly at `at`, or ''. */
function take(pattern: string, text: string, at: number): string {
  const sticky = new RegExp(pattern, 'y');
  sticky.lastIndex = at;
  return sticky.exec(text)?.[0] ?? '';
}

/** Where the address whose host begins at `at` ends, or null when none begins there (1). */
function endOfAddress(text: string, at: number): number | null {
  const host = take(`${LABEL}(?:\\.${LABEL})+`, text, at);
  if (host === '' || text[at + host.length] === '_') return null;
  // User info is `host@` or `host:word@`. In `example.com,@anna` the address ends at the comma.
  if (take(USER_INFO, text, at + host.length) !== '') return null;
  // The longest host with a known last label: X reads `example.com.nosuch` as `example.com` too.
  const labels = host.split('.');
  while (labels.length > 1 && !TLDS.has((labels.at(-1) ?? '').toLowerCase())) labels.pop();
  if (labels.length < 2) return null;
  let end = at + labels.join('.').length;
  if (end < at + host.length) return end;
  end += take(':[0-9]{1,5}(?![0-9])', text, end).length;
  const tail = take(`[/?#][${SIGN}._~:/?#@!$&'*+,;=%-]*`, text, end);
  let kept = tail.length;
  while (kept > 0 && !new RegExp(`[${SIGN}_=#/-]`).test(tail[kept - 1] ?? '')) kept -= 1;
  return end + kept;
}

/** Mail addresses (3), but for what lies inside a certain address. */
function mailsIn(text: string, certain: readonly Span[]): Span[] {
  const found: Span[] = [];
  for (const { 0: run, index } of text.matchAll(/[^\s<>()",;:]+/gu)) {
    const at = run.indexOf('@');
    if (at < 1 || at !== run.lastIndexOf('@')) continue;
    const host = (/^[\p{L}\p{M}\p{N}.-]+/u.exec(run.slice(at + 1))?.[0] ?? '').split(/[.-]+$/)[0];
    const labels = (host ?? '').split('.');
    if (labels.length < 2 || labels.includes('')) continue;
    if (!/^\p{L}{2,}$/u.test(labels.at(-1) ?? '')) continue;
    const span = { from: index, to: index + at + 1 + (host ?? '').length };
    if (!hits(span, certain)) found.push(span);
  }
  return found;
}

function look(text: string, wantCertain: boolean, taken: readonly Span[]): FoundAddress[] {
  const found: FoundAddress[] = [];
  const start = new RegExp(wantCertain ? START : DOUBTFUL_START);
  let next = 0;
  for (let hit = start.exec(text); hit !== null; hit = start.exec(text)) {
    const from = hit.index;
    const host = from + hit[0].length;
    // Mails and certain addresses come in order, and so do the starts.
    while (next < taken.length && (taken[next]?.to ?? 0) <= from) next += 1;
    const end = endOfAddress(text, host);
    const isTaken = end !== null && hits({ from, to: end }, taken.slice(next, next + 1));
    if (end !== null && !isTaken) {
      found.push({ from, to: end, certain: wantCertain });
      start.lastIndex = end;
      continue;
    }
    // No other part of the same label can begin one.
    start.lastIndex = Math.max(host, from + take(`[${SIGN}-]+`, text, from).length, from + 1);
  }
  return found;
}

/** All addresses of a text, in order (1, 2), and its mail addresses (3). */
export function placesIn(text: string): { addresses: FoundAddress[]; mails: Span[] } {
  const certain = look(text, true, []);
  const mails = mailsIn(text, certain);
  const taken = [...certain, ...mails].sort((a, b) => a.from - b.from);
  const addresses = [...certain, ...look(text, false, taken)].sort((a, b) => a.from - b.from);
  return { addresses, mails };
}

const HASHTAG = /(?<![\p{L}\p{Nd}\p{M}_&/])[#＃](?=[\p{Nd}\p{M}_]*\p{L})[\p{L}\p{M}\p{Nd}_]+/gu;
const MENTION = /(?<![\p{L}\p{Nd}\p{M}_@.+-])[@＠][A-Za-z0-9_]+(?:\.+[A-Za-z0-9_]+)*/gu;

/** How many hashtags and mentions stand outside the addresses (4, 5). */
export function marksIn(text: string): { hashtags: number; mentions: number } {
  const { addresses, mails } = placesIn(text);
  const outside = (pattern: RegExp, spans: readonly Span[]) => {
    const sorted = [...spans].sort((a, b) => a.from - b.from);
    let next = 0;
    let n = 0;
    for (const { index } of text.matchAll(pattern)) {
      while (next < sorted.length && (sorted[next]?.to ?? 0) <= index) next += 1;
      // Only one that begins inside: in `＃日example.com` the hashtag stands before the address.
      if (index < (sorted[next]?.from ?? Infinity)) n += 1;
    }
    return n;
  };
  return {
    hashtags: outside(HASHTAG, addresses),
    mentions: outside(MENTION, [...addresses, ...mails]),
  };
}

const DAY = '(?:[012]?\\d|3[01])';
const MONTH = '(?:0?[1-9]|1[0-2])';
const DATE = [
  '\\d{4}[./-]\\d{1,2}[./-]\\d{1,2}',
  ...['\\.', '-', '/'].flatMap((sign) => [
    `${DAY}${sign}${MONTH}${sign}(?:\\d{4}|\\d{2})`,
    `${MONTH}${sign}${DAY}${sign}(?:\\d{4}|\\d{2})`,
  ]),
].join('|');
/** A date, or the span from one to another, the first of which may lack its year or month (`01.02.-03.02.2027`). */
const DATES = new RegExp(
  `(?<![\\d./-])(?:(?:${DATE}|${DAY}\\.(?:${MONTH}\\.)?)[/-])?(?:${DATE})(?![./-]?\\d)`,
  'g',
);
const PHONE = /(?<![\p{L}\p{N}])\(?(?:\+|(?=0))\d(?:[ \u00a0.\-/()]{0,2}\d){5,14}(?![\p{L}\p{N}])/u;
const PHONE_334 =
  /(?<![\p{L}\p{N}])\(?\d{3}[ \u00a0.\-/()]{1,2}\d{3}[ \u00a0.\-/()]{1,2}\d{4}(?![\p{L}\p{N}])/u;

/** Whether a phone number stands in the text (6). */
export function hasPhone(text: string): boolean {
  let rest = '';
  let at = 0;
  for (const { from, to } of placesIn(text).addresses) {
    rest += text.slice(at, from) + BLANK;
    at = to;
  }
  rest += text.slice(at);
  rest = rest.replace(DATES, BLANK);
  return PHONE.test(rest) || PHONE_334.test(rest);
}

/** No half of a surrogate pair (7). */
export const isWellFormed = (text: string): boolean => !/\p{Surrogate}/u.test(text);
/** Nothing left after white space and the signs that show nothing (7). */
export const isEmpty = (text: string): boolean =>
  /^(?:\s|\u200B|\u2060|\uFEFF|\u00AD)*$/.test(text);

const LIGHT = [
  [0, 4351],
  [8192, 8205],
  [8208, 8223],
  [8242, 8247],
] as const;
const weightOf = (sign: string): number => {
  const code = sign.codePointAt(0) ?? 0;
  return LIGHT.some(([from, to]) => code >= from && code <= to) ? 1 : 2;
};

/** The weight of what stands between the addresses (9). */
function plainWeight(text: string): number {
  let weight = 0;
  const rest = text.replace(emojiRegex(), () => {
    weight += 2;
    return '';
  });
  for (const sign of rest) weight += weightOf(sign);
  return weight;
}

/**
 * The text in NFC. In pieces of at most 256 marks: the time of `normalize` grows with the square of a run
 * of marks, and nobody writes a longer one.
 */
const composed = (text: string): string =>
  (text.match(/\P{M}*\p{M}{1,256}|\P{M}+/gu) ?? []).map((piece) => piece.normalize('NFC')).join('');

/** The length of a text as a network counts it (8, 9). */
export function lengthOf(text: string, way: CountWay): number {
  if (way === 'utf16') return text.length;
  if (way === 'codepoint') return [...text].length;
  const nfc = composed(text);
  let weight = 0;
  let at = 0;
  for (const { from, to, certain } of placesIn(nfc).addresses) {
    // Every sign of a host or a path weighs 1.
    weight += plainWeight(nfc.slice(at, from)) + (certain ? 23 : Math.max(23, to - from));
    at = to;
  }
  return weight + plainWeight(nfc.slice(at));
}
