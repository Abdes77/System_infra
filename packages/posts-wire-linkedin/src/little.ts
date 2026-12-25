// LinkedIn's `little` format (docs/research/posting-linkedin.md, `post.text`): the words of a post go out
// as they were written. Every reserved sign gets its backslash, also where it means nothing, so no
// mention, template or hashtag of LinkedIn's can come out of a customer's words. The one thing written as
// a template is a hashtag. No pattern here walks back over more than the run it has just read, so both
// functions are linear in the length of the text.

const RESERVED = /[\\|{}@[\]()<>#*_~]/g;
const isReserved = (sign: string | undefined): boolean =>
  sign !== undefined && '\\|{}@[]()<>#*_~'.includes(sign);

const escaped = (text: string): string => text.replace(RESERVED, '\\$&');

// What a hashtag is says one pattern of our own, that of `hashtagsIn` of @erp/posts, which its entry does
// not hand out. Addresses are judged by a simpler and wider rule here: a sign in doubt stays an escaped
// sign, which shows the same text.
const HASHTAG = /[#＃]([\p{L}\p{M}\p{Nd}_]+)/gu;
const BEFORE_HASHTAG = /[\p{L}\p{M}\p{Nd}_&/]$/u;
const LETTER = /\p{L}/u;
/** A run of signs without a blank: no address and no hashtag goes past one. */
const RUN = /\S+/g;
const SCHEME = /https?:\/\//i;

interface Hashtag {
  from: number;
  to: number;
  word: string;
}

/** The hashtags of a text, in its order, those in an address left out. */
function hashtagsOf(text: string): Hashtag[] {
  const found: Hashtag[] = [];
  for (const { 0: run, index: start } of text.matchAll(RUN)) {
    // An address is what stands behind a scheme, behind a `/` or a `?`, or behind a `.` that has
    // another `#` somewhere behind it.
    const scheme = run.search(SCHEME);
    const mark = run.search(/[/?]/);
    const dot = run.indexOf('.');
    const hashes = dot < 0 ? 0 : run.slice(dot).split('#').length - 1;
    for (const match of run.matchAll(HASHTAG)) {
      const at = match.index;
      const from = start + at;
      const word = match[1] as string;
      if (!LETTER.test(word)) continue;
      // Two units, so that a letter outside the first plane is seen whole.
      if (BEFORE_HASHTAG.test(text.slice(Math.max(0, from - 2), from))) continue;
      if ((scheme >= 0 && scheme < at) || (mark >= 0 && mark < at)) continue;
      // The sign itself is one of the `#` that were counted, unless it is the wide one.
      if (dot >= 0 && dot < at && hashes - (run[at] === '#' ? 1 : 0) > 0) continue;
      found.push({ from, to: from + match[0].length, word });
    }
  }
  return found;
}

/** The `commentary` of a post for this text. */
export function toLittle(text: string): string {
  let out = '';
  let at = 0;
  for (const { from, to, word } of hashtagsOf(text)) {
    // `#` is reserved and is written with its backslash, `＃` is not.
    const sign = text[from] === '#' ? '\\#' : '＃';
    out += `${escaped(text.slice(at, from))}{hashtag|${sign}|${escaped(word)}}`;
    at = to;
  }
  return out + escaped(text.slice(at));
}

const TEMPLATE = /\{hashtag\|(\\?#|＃)\|/y;
/** The URN behind the name of a mention. */
const MENTIONED = /\(urn:(?:[^\s()\\{}[\]<>@|]|\\[_#*~])*\)/y;
/** These end a text that no `stop` has closed: it is no whole template then. */
const ENDS = '{}[]()<>|@';

/**
 * The text from `from` to the next `stop` without its escapes, with the place behind the `stop`; null
 * when there is none. It never reads past the next sign that could begin another template.
 */
function textUpTo(commentary: string, from: number, stop: '}' | ']') {
  let text = '';
  for (let at = from; at < commentary.length; at += 1) {
    const sign = commentary[at] as string;
    if (sign === stop) return text === '' ? null : { text, end: at + 1 };
    if (sign === '\\' && isReserved(commentary[at + 1])) {
      at += 1;
      text += commentary[at];
    } else if (ENDS.includes(sign)) return null;
    else text += sign;
  }
  return null;
}

/** The template that begins at `at`, as the words it shows; null when none stands there whole. */
function templateAt(commentary: string, at: number): { text: string; end: number } | null {
  if (commentary[at] === '{') {
    TEMPLATE.lastIndex = at;
    const head = TEMPLATE.exec(commentary);
    if (head === null) return null;
    const word = textUpTo(commentary, TEMPLATE.lastIndex, '}');
    const sign = (head[1] as string).replace('\\', '');
    return word && { text: `${sign}${word.text}`, end: word.end };
  }
  if (!commentary.startsWith('@[', at)) return null;
  const name = textUpTo(commentary, at + 2, ']');
  if (name === null) return null;
  MENTIONED.lastIndex = name.end;
  return MENTIONED.test(commentary) ? { text: name.text, end: MENTIONED.lastIndex } : null;
}

/**
 * The words of a `commentary`: its escapes and templates undone, what is no whole template as it is.
 * It never throws.
 */
export function fromLittle(commentary: string): string {
  let out = '';
  let at = 0;
  while (at < commentary.length) {
    const sign = commentary[at] as string;
    if (sign === '\\' && isReserved(commentary[at + 1])) {
      out += commentary[at + 1];
      at += 2;
      continue;
    }
    const template = templateAt(commentary, at);
    out += template === null ? sign : template.text;
    at = template === null ? at + 1 : template.end;
  }
  return out;
}
