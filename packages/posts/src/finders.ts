// Where the addresses, hashtags and mentions of a text stand: one rule for all
// (autobuild/archive/TPO9/steps/TPO9-DEFINITIONS.md, rules 1 to 5). Not exported by the entry.
//
// Every function is linear in the length of the text: each scan moves forward only, and no pattern
// can walk back over more than the run it has just read.
import tlds from 'tlds' with { type: 'json' };

/** A part of the text, `from` included and `to` not, in UTF-16. */
export interface Found {
  from: number;
  to: number;
}
export interface FoundAddress extends Found {
  /** It begins with `http://` or `https://`. */
  certain: boolean;
}

const TOP_LEVEL: ReadonlySet<string> = new Set(tlds);

/** Letters with accents to U+024F, and digits. */
const LABEL_SIGN = 'A-Za-z0-9\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u024F';
const LABEL = new RegExp(`[${LABEL_SIGN}]+(?:-+[${LABEL_SIGN}]+)*`, 'y');
const LABEL_START = new RegExp(`[${LABEL_SIGN}]`, 'y');
const SCHEME = /https?:\/\//iy;
/** A port has five digits at most: `example.com:0812345678` is an address and a phone number behind it. */
const PORT = /:[0-9]{1,5}(?![0-9])/y;
/** What may stand between a `:` and the `@` of a user name with password. */
const USER_INFO = /:[A-Za-z0-9._~!$&'*+,;=%:-]*/y;
const PATH = new RegExp(`[/?#][${LABEL_SIGN}._~:/?#@!$&'*+,;=%-]*`, 'y');
const PATH_END = new RegExp(`[${LABEL_SIGN}_=#/-]`);
/** An address does not begin directly after one of these. */
const BEFORE_ADDRESS = /[A-Za-z0-9@#$_./-]/;

/** The end of the sticky `pattern` at `at`, or -1. */
function endOf(pattern: RegExp, text: string, at: number): number {
  pattern.lastIndex = at;
  return pattern.test(text) ? pattern.lastIndex : -1;
}

/**
 * The end of a user name's password at `at`, or -1. `run` holds the last one read: every address of
 * `a.com:a.com:a.com` begins inside the same run, which is read once and not once for each of them.
 */
function infoEndOf(text: string, at: number, run: Found): number {
  if (text[at] !== ':') return -1;
  if (at < run.from || at >= run.to) {
    run.from = at;
    run.to = endOf(USER_INFO, text, at);
  }
  return run.to;
}

/**
 * The address whose host begins at `at`, with its end; `to` is null when there is none, and `next` then
 * says where to look on. `run` is that of `infoEndOf`, one for each text.
 */
function hostAt(text: string, at: number, run: Found): { to: number | null; next: number } {
  let end = endOf(LABEL, text, at);
  if (end < 0) return { to: null, next: at + 1 };
  // The end of the longest host with a known last label: X reads `example.com.nosuch` as `example.com`.
  let known = -1;
  while (text[end] === '.') {
    const after = endOf(LABEL, text, end + 1);
    if (after < 0) break;
    if (TOP_LEVEL.has(text.slice(end + 1, after).toLowerCase())) known = after;
    end = after;
  }
  const none = { to: null, next: end };
  if (known < 0) return none;
  if (text[end] === '_' || text[end] === '@') return none;
  const info = infoEndOf(text, end, run);
  if (info >= 0 && text[info] === '@') return { to: null, next: info };
  if (known < end) return { to: known, next: known };
  const port = endOf(PORT, text, end);
  if (port >= 0) end = port;
  let to = endOf(PATH, text, end);
  if (to < 0) return { to: end, next: end };
  while (to > end && !PATH_END.test(text[to - 1] as string)) to -= 1;
  return { to, next: to };
}

/**
 * Where to look on after a run of labels read from `at` to `end`: at a scheme that ends the run behind a
 * letter with an accent (`éhttps://`), else at `end`.
 */
function schemeAtEndOf(text: string, at: number, end: number): number {
  for (const length of [4, 5]) {
    const from = end - length;
    if (from > at && endOf(SCHEME, text, from) >= 0) return from;
  }
  return end;
}

/** Addresses with and without `http(s)://`, a mail address's parts among them. */
function scanAddresses(text: string): FoundAddress[] {
  const found: FoundAddress[] = [];
  const run: Found = { from: 0, to: 0 };
  let at = 0;
  while (at < text.length) {
    if (at > 0 && BEFORE_ADDRESS.test(text[at - 1] as string)) {
      at += 1;
      continue;
    }
    const scheme = endOf(SCHEME, text, at);
    const certain = scheme >= 0;
    const host = certain ? scheme : at;
    if (endOf(LABEL_START, text, host) < 0) {
      at += 1;
      continue;
    }
    const { to, next } = hostAt(text, host, run);
    if (to !== null) found.push({ from: at, to, certain });
    at = Math.max(certain ? next : schemeAtEndOf(text, at, next), at + 1);
  }
  return found;
}

/** A run of signs a mail address may hold, and `@`. */
const CHUNK = /[^\s<>()",;:]+/g;
const MAIL_LABEL = '[\\p{L}\\p{M}\\p{N}]+(?:-+[\\p{L}\\p{M}\\p{N}]+)*';
const MAIL_HOST = new RegExp(`${MAIL_LABEL}(?:\\.${MAIL_LABEL})+`, 'uy');
const LAST_LABEL = /^\p{L}[\p{L}\p{M}]*\p{L}[\p{M}]*$/u;

/** Mail addresses (rule 3). */
export function mailsIn(text: string): Found[] {
  const found: Found[] = [];
  for (const match of text.matchAll(CHUNK)) {
    const chunk = match[0];
    const sign = chunk.indexOf('@');
    if (sign < 1 || chunk.indexOf('@', sign + 1) >= 0) continue;
    const end = endOf(MAIL_HOST, chunk, sign + 1);
    if (end < 0) continue;
    const host = chunk.slice(sign + 1, end);
    if (!LAST_LABEL.test(host.slice(host.lastIndexOf('.') + 1))) continue;
    found.push({ from: match.index, to: match.index + end });
  }
  return found;
}

/** `items` without those that begin inside one of `ranges`; both in the order of the text. */
function outside<T extends Found>(items: readonly T[], ranges: readonly Found[]): T[] {
  let k = 0;
  return items.filter(({ from }) => {
    while (k < ranges.length && (ranges[k] as Found).to <= from) k += 1;
    const range = ranges[k];
    return range === undefined || from < range.from;
  });
}

/** Addresses (rules 1 and 2). A mail address holds no doubtful one; what begins in a certain one is none. */
export function addressesIn(text: string): FoundAddress[] {
  const all = scanAddresses(text);
  const certain = all.filter((a) => a.certain);
  const mails = outside(mailsIn(text), certain);
  const doubtful = new Set(
    outside(
      all.filter((a) => !a.certain),
      mails,
    ),
  );
  return all.filter((a) => a.certain || doubtful.has(a));
}

const HASHTAG = /[#＃]([\p{L}\p{M}\p{Nd}_]+)/gu;
const BEFORE_HASHTAG = /[\p{L}\p{M}\p{Nd}_&/]$/u;
const LETTER = /\p{L}/u;

/** Hashtags (rule 4), the sign included. */
export function hashtagsIn(text: string): Found[] {
  const found: Found[] = [];
  for (const match of text.matchAll(HASHTAG)) {
    const from = match.index;
    // Two units, so that a letter outside the first plane is seen whole.
    if (BEFORE_HASHTAG.test(text.slice(Math.max(0, from - 2), from))) continue;
    if (!LETTER.test(match[1] as string)) continue;
    found.push({ from, to: from + match[0].length });
  }
  return outside(found, addressesIn(text));
}

const MENTION = /[@＠][A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*/g;
const BEFORE_MENTION = /[\p{L}\p{M}\p{Nd}_@.+-]$/u;

/** Mentions (rule 5), the sign included. */
export function mentionsIn(text: string): Found[] {
  const found: Found[] = [];
  for (const match of text.matchAll(MENTION)) {
    const from = match.index;
    if (BEFORE_MENTION.test(text.slice(Math.max(0, from - 2), from))) continue;
    found.push({ from, to: from + match[0].length });
  }
  return outside(outside(found, addressesIn(text)), mailsIn(text));
}
