// What the pretended networks find and count in a text, written from autobuild/archive/TPO9/steps/TPO9-DEFINITIONS.md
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

/**
 * The dots and hyphens at the end of a mail host, from the first of them on: without the look behind, the
 * search would begin anew at each sign of a run that another sign follows. Exported for its test only.
 */
export const HOST_END = /(?<![.-])[.-]+$/;

/** Mail addresses (3), but for what lies inside a certain address. */
function mailsIn(text: string, certain: readonly Span[]): Span[] {
  const found: Span[] = [];
  for (const { 0: run, index } of text.matchAll(/[^\s<>()",;:]+/gu)) {
    const at = run.indexOf('@');
    if (at < 1 || at !== run.lastIndexOf('@')) continue;
    const host = (/^[\p{L}\p{M}\p{N}.-]+/u.exec(run.slice(at + 1))?.[0] ?? '').split(HOST_END)[0];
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

/** Without those that begin in the path of an address without `http(s)://`: that one goes on over them. */
function outsideDoubtful(
  certain: readonly FoundAddress[],
  doubtful: readonly FoundAddress[],
): FoundAddress[] {
  let next = 0;
  return certain.filter(({ from }) => {
    while (next < doubtful.length && (doubtful[next]?.to ?? 0) <= from) next += 1;
    return from <= (doubtful[next]?.from ?? Infinity);
  });
}

const inOrder = <T extends Span>(spans: readonly T[]) => [...spans].sort((a, b) => a.from - b.from);

/** All addresses of a text, in order (1, 2), and its mail addresses (3). */
export function placesIn(text: string): { addresses: FoundAddress[]; mails: Span[] } {
  const all = look(text, true, []);
  const mails = mailsIn(text, all);
  // X counts `a.com/?to=https://b.com` as one address.
  const certain = outsideDoubtful(all, look(text, false, mails));
  const doubtful = look(text, false, inOrder([...certain, ...mails]));
  return { addresses: inOrder([...certain, ...doubtful]), mails };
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
const YEAR = '(?:19|20)\\d{2}';
const DATE = [
  `${YEAR}[./-]\\d{1,2}[./-]\\d{1,2}`,
  ...['\\.', '-', '/'].map((sign) => `${DAY}${sign}${MONTH}${sign}(?:${YEAR}|\\d{2})`),
  // The month first, as in the United States, where no dots stand in a date.
  ...['-', '/'].map((sign) => `${MONTH}${sign}${DAY}${sign}(?:${YEAR}|\\d{2})`),
].join('|');
const DAY_ALONE = `${DAY}[./]${MONTH}\\.?|${MONTH}/${DAY}`;
const HOUR = '(?:[01]?\\d|2[0-4])\\.[0-5]\\d';
/** What reads as a date, an hour of the day, a share of one or `24/7`, or as two of a kind from one to the other. */
const NO_NUMBER = [
  // Of two dates each may lack its year (`01.02.-03.02.2027`, `01/02-05/02`), the first its month too.
  `(?:${DATE}|${DAY_ALONE})[/-](?:${DATE}|${DAY_ALONE})`,
  `(?:${DAY}\\.[/-])?(?:${DATE})`,
  `${HOUR}(?:-${HOUR})?`,
  '0\\.\\d+(?:-0\\.\\d+)?',
  '24/7',
].join('|');
const PLAIN = new RegExp(`(?<!\\d[./-]?)(?:${NO_NUMBER})(?![./-]?\\d)`, 'g');
/** An amount written in groups of three, `1 050 000`, or two from one to the other. */
const GROUPS = '[1-9]\\d{0,2}(?:[ \\u00a0]\\d{3}){1,5}';
const AMOUNT = new RegExp(
  `(?<![\\d+(]|\\d[ \\u00a0./()-]{1,2})${GROUPS}(?:\\.\\d{1,2})?(?:-(?:${GROUPS}|[1-9]\\d{3}))?` +
    // Two digits or more behind it go on: then it was the beginning of something else.
    '(?!\\d|[./-]\\d|[ \\u00a0](?:[1-9]\\d|000))',
  'g',
);

const BETWEEN = '[ \\u00a0.\\-/()]';
const LETTER = '[\\p{L}\\p{N}]';
const TOUCHES = new RegExp(LETTER, 'u');
/** What a number without `+` does not follow: it would be that of a model or article (`XJ-0042 1200`). */
const NO_ARTICLE = `(?<!${LETTER}[-_/#])`;
/** Behind other digits a number begins only after a blank, and never with `000`. */
const NO_REST = `(?<!\\d[.\\-/()]{1,2})(?!(?<=\\d${BETWEEN}{1,2})\\(?000)`;
/** A bracket may stand between a word and the number; what stands behind a `+` belongs to that one. */
const HEAD = `(?:(?<!\\d)\\(|(?<!${LETTER}|[(+]))`;
/**
 * Three, three and four behind other digits: only after a blank, a `/` or the 1 of the country, and not
 * where blanks alone stand between, which is how an amount is written.
 */
const NO_REST_334 =
  `(?:(?<!\\d[.\\-()]{1,2})|(?<=(?<!\\d)1[.\\-()]{1,2}))` +
  `(?!(?<=\\d${BETWEEN}{1,2})\\d{3}${BETWEEN}{1,2}\\d{3}[ \\u00a0])`;
const PHONES = [
  `\\+\\d(?:${BETWEEN}{0,2}\\d){5,14}(?!${LETTER})`,
  `${NO_ARTICLE}${NO_REST}${HEAD}0(?:${BETWEEN}{0,2}\\d){5,14}(?!${LETTER})`,
  `(?:${NO_ARTICLE}|(?<=\\d[-/]))${NO_REST_334}(?:${HEAD}|(?<=(?<!\\d)1)\\()\\d{3}${BETWEEN}{1,2}\\d{3}${BETWEEN}{1,2}\\d{4}(?!${LETTER})`,
].map((one) => new RegExp(one, 'u'));

/** Whether a phone number stands in the text (6). */
export function hasPhone(text: string): boolean {
  const { addresses, mails } = placesIn(text);
  const none: Span[] = [...addresses, ...mails];
  for (const pattern of [PLAIN, AMOUNT]) {
    for (const { 0: one, index } of text.matchAll(pattern)) {
      none.push({ from: index, to: index + one.length });
    }
  }
  none.sort((a, b) => a.from - b.from);
  let rest = '';
  let at = 0;
  // What is taken out still touches what stands beside it, as the letter or digit it ends with.
  const edge = (sign = '') => (TOUCHES.test(sign) ? 'x' : BLANK);
  for (const { from, to } of none) {
    if (to <= at) continue;
    rest += text.slice(at, from) + edge(text[from]) + BLANK + edge(text[to - 1]);
    at = to;
  }
  rest += text.slice(at);
  return PHONES.some((one) => one.test(rest));
}

/** No half of a surrogate pair (7). */
export const isWellFormed = (text: string): boolean => !/\p{Surrogate}/u.test(text);
/**
 * White space and the signs that show nothing (7). `\s` holds U+FEFF already: named once more beside it, the
 * time would double with each one that stands before another sign. Exported for its test only.
 */
export const NOTHING_SHOWN = /^[\s\u200B\u2060\u00AD]*$/;
/** Nothing left after them. */
export const isEmpty = (text: string): boolean => NOTHING_SHOWN.test(text);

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
