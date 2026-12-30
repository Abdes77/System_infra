// What an address looks like in a text, and which address a person may open from a pack (Q48.103,
// design D11). Both are read by our own code; the work grows with the length of the text and no
// faster, because a whole pack goes through here.

// ---------- a text that looks like an address ----------

/**
 * The signs Unicode sorts when a text is normalised, which takes the square of their number: marks,
 * and the two Japanese ones that turn into marks. No word of any language has 30 in a row.
 */
const MARKS = /([\p{M}\uFF9E\uFF9F]{30})[\p{M}\uFF9E\uFF9F]+/gu;
const HIDDEN = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;
/** The full stop of Chinese and Japanese, which a browser reads as a dot of a host. */
const WIDE_DOT = /\u3002/g;
const SPACE = /[\s\u0085]+/;
/** What a browser takes out of an address before it reads it. */
const DROPPED = /[\t\n\r]/g;
/** What may stand before the first sign of a word; `/`, `\`, `@` and `:` belong to the word. */
const LEADING = /^[^\p{L}\p{M}\p{N}/\\@:]+/u;

const SCHEME = /^(?:https?|ftp|wss?|blob|mailto|javascript|vbscript):/;
/** Schemes that are also plain words: "Technical data: engine" is no address. */
const WORD_SCHEME = /^(?:file|tel|sms|data):./su;
const HOST_START = /^(?:[/\\]{2}|www\.)/;
/**
 * The same three inside a word, behind any sign that cannot belong to a name or a path: a bracket, a
 * quotation mark of any language, `=`, `*`, or the `:` of `[x]:javascript:y`.
 */
const INSIDE =
  /[^\p{L}\p{M}\p{N}/\\@._-][._-]*(?:(?:https?|ftp|wss?|blob|mailto|javascript|vbscript):|(?:file|tel|sms|data):[^\s\u0085]|[/\\]{2}|www\.)/u;

const IPV4 =
  /(?<![0-9])(?<![0-9]\.)(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9]?[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9]?[0-9])(?!\.?[0-9])/;

/** Everything that can be a dotted name, as long as it goes on; its labels are read one by one. */
const CHAIN = /[\p{L}\p{M}\p{N}_.-]+/gu;
const LAST_LABEL = /^(?:[\p{L}\p{M}]{2,}|xn--.*)$/u;
/** A path, a query, a fragment or a port behind a name. */
const GOES_ON = /[/\\?#][^\s\u0085]|:[0-9]/y;

/** Addresses that have the form of an abbreviation, and abbreviations that have that of a name. */
const SHORT_HOSTS: ReadonlySet<string> = new Set(['t.co', 'g.co']);
const ABBREVIATIONS: ReadonlySet<string> = new Set([
  'o.dyl',
  'o.likn',
  'reg.nr',
  'org.nr',
  'art.nr',
  'tel.nr',
  'ref.nr',
  'tot.vikt',
]);

const isFiller = (sign: string | undefined) => sign === '-' || sign === '_';
const letters = (label: string) => [...label].length;

function goesOn(text: string, at: number): boolean {
  GOES_ON.lastIndex = at;
  return GOES_ON.test(text);
}

/** The text as a reader and a browser take it: one form of each sign, and nothing hidden. */
function readable(text: string): string {
  return text
    .replace(MARKS, '$1')
    .normalize('NFKC')
    .toLowerCase()
    .replace(HIDDEN, '')
    .replace(WIDE_DOT, '.');
}

/** Whether the labels between `from` and `to` name a host, by what they are and what follows. */
function isHost(text: string, from: number, to: number): boolean {
  // A hyphen or underscore at an end is punctuation here: `_example.com_`.
  let start = from;
  let end = to;
  while (start < end && isFiller(text[start])) start++;
  while (end > start && (isFiller(text[end - 1]) || text[end - 1] === '.')) end--;
  const name = text.slice(start, end);
  const labels = name.split('.');
  const last = labels.at(-1) as string;
  if (labels.length < 2 || !LAST_LABEL.test(last)) return false;
  if (goesOn(text, end)) return true;
  if (ABBREVIATIONS.has(name)) return false;
  return (
    letters(last) >= 3 ||
    labels.every((label) => letters(label) >= 2) ||
    (labels.length >= 3 && text[end] !== '.') ||
    SHORT_HOSTS.has(name)
  );
}

/** `x@y.z`: the labels between `from` and `to` stand behind an `@` with something before it. */
function isMailbox(text: string, from: number, to: number): boolean {
  if (text[from - 1] !== '@' || from < 2 || SPACE.test(text[from - 2] as string)) return false;
  const dot = text.lastIndexOf('.', to - 1);
  return dot > from && /^\p{L}/u.test(text.slice(dot + 1, dot + 3));
}

function hasDottedName(text: string): boolean {
  for (const { 0: chain, index } of text.matchAll(CHAIN)) {
    // Two dots in a row end a name.
    let from = index;
    for (const run of chain.split(/(\.{2,}|^\.|\.$)/)) {
      const to = from + run.length;
      if (run.includes('.', 1) && (isMailbox(text, from, to) || isHost(text, from, to)))
        return true;
      from = to;
    }
  }
  return false;
}

const wordsOf = (text: string) => text.split(SPACE).map((word) => word.replace(LEADING, ''));
const hasScheme = (word: string) => SCHEME.test(word) || WORD_SCHEME.test(word);

/** Printable ASCII with space, tab, line feed, vertical tab, form feed and carriage return. */
const PLAIN_ASCII = /^[\t\n\v\f\r -~]*$/;
/** Each rule below needs one of these four signs, or this word. */
const ADDRESS_MARK = /[./:\\]|localhost/i;

/**
 * Whether a reader or a browser could take something in the text for an address. Most texts of a
 * pack are plain ASCII with none of the marks and are answered at once: NFKC changes no ASCII.
 */
export function looksLikeAddress(text: string): boolean {
  if (PLAIN_ASCII.test(text) && !ADDRESS_MARK.test(text)) return false;
  return readsAsAddress(text);
}

/** `looksLikeAddress` without its shortcut; exported for its test only. */
export function readsAsAddress(text: string): boolean {
  const read = readable(text);
  const joined = read.replace(DROPPED, '');
  return (
    read.includes('://') ||
    read.includes('localhost') ||
    IPV4.test(read) ||
    wordsOf(read).some((word) => HOST_START.test(word) || hasScheme(word)) ||
    wordsOf(joined).some(hasScheme) ||
    INSIDE.test(read) ||
    INSIDE.test(joined) ||
    hasDottedName(read)
  );
}

// ---------- the address of a link ----------

const LINK_LENGTH = 500;
/** `https://`, the host, then a path or a query; printable ASCII without `\`, `"`, `<`, `>`, `#`. */
const LINK = /^https:\/\/([^/?]*)([/?][!$-;=?-[\]-~]*)?$/;
const HOST_LABEL = /^(?!xn--)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const PLACEHOLDER = /\{(?:maker|model|variant|year)\}/g;
const RUN = /[\p{L}\p{N}]+/gu;
const DIGIT = /\p{N}/gu;

/** A plain dotted name; a last label that begins with a digit would be read as an IP address. */
function isPlainHost(host: string): boolean {
  const labels = host.split('.');
  const last = labels.at(-1) as string;
  return (
    labels.length >= 2 &&
    host.length <= 253 &&
    labels.every((label) => HOST_LABEL.test(label)) &&
    /^[a-z]/.test(last) &&
    last !== 'localhost'
  );
}

/** Whether a number of a unit, a person or a business could stand in the text, filled in. */
function hasFilledIn(text: string): boolean {
  return (readable(text).match(RUN) ?? []).some(
    (run) => [...run].length >= 12 && (run.match(DIGIT)?.length ?? 0) >= 4,
  );
}

/** Whether `outsideLink` accepts the text as the address a person's browser opens. */
export function isLinkAddress(text: string): boolean {
  if (text.length > LINK_LENGTH) return false;
  const parts = LINK.exec(text);
  if (parts === null) return false;
  const host = parts[1] as string;
  if (!isPlainHost(host)) return false;
  try {
    const rest = decodeURIComponent((parts[2] ?? '').replace(PLACEHOLDER, ' '));
    // A byte that is still encoded was encoded twice and could hide any of this.
    if (/[{}]|%[0-9a-f]{2}/i.test(rest) || hasFilledIn(rest)) return false;
    // What a browser reads has to be what was read here.
    const url = new URL(text);
    return url.protocol === 'https:' && url.host === host && url.username === '';
  } catch {
    return false;
  }
}
