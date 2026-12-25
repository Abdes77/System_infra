// The text of a style as CSS cuts it: brackets, strings, comments, escapes, and the declarations of
// a rule. What they mean is told by html-values.ts and html-select.ts.

const OPENS: ReadonlyMap<string, string> = new Map([
  ['(', ')'],
  ['[', ']'],
  ['{', '}'],
]);

/** The index of the first of `stops` in `css` that stands in no bracket, or the end. */
export function until(css: string, from: number, stops: string): number {
  const open: string[] = [];
  for (let i = from; i < css.length; i++) {
    const letter = css[i] as string;
    if (letter === '\\') {
      i++;
      continue;
    }
    if (open.length === 0 && stops.includes(letter)) return i;
    const close = OPENS.get(letter);
    if (close) open.push(close);
    else if (letter === open.at(-1)) open.pop();
  }
  return css.length;
}

/** `css` parted at each `sign` that stands in no bracket. */
export function partsOf(css: string, sign: string): string[] {
  const parts: string[] = [];
  for (let at = 0; at <= css.length; ) {
    const end = until(css, at, sign);
    parts.push(css.slice(at, end));
    at = end + 1;
  }
  return parts;
}

/** To CSS and to the names of classes these are letters like others, but not to the patterns here; the
 * last one is a K that becomes a common one in small letters. */
const NO_SPACES = /[\v\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff\u212a]/g;
/** `text` with signs in their place that no text means and that are no space anywhere. */
export const lettered = (text: string): string =>
  text.replace(NO_SPACES, (sign) => String.fromCharCode(0xe000 + (sign.charCodeAt(0) & 0xfff)));

/** Stands where a comment was: between two values it is a space, in a selector it is none. */
export const COMMENT = '\f';

/** `css` without comments, strings and addresses, in which any sign can stand. In place of a string
 * stands its place in `strings`, when they are asked for. */
export function bare(from: string, strings?: string[]): string {
  // The same as a line end to CSS.
  const css = lettered(from).replaceAll(COMMENT, '\n');
  if (!/["'(]|\/\*/.test(css)) return css;
  let out = '';
  let kept = 0;
  const skip = (from: number, to: number, instead: string) => {
    out += css.slice(kept, from) + instead;
    kept = to;
  };
  for (let i = 0; i < css.length; i = Math.max(i + 1, kept)) {
    const letter = css[i];
    if (letter === '\\') i++;
    else if (letter === '"' || letter === "'") {
      let end = i + 1;
      while (end < css.length && css[end] !== letter && css[end] !== '\n') {
        end += css[end] === '\\' ? 2 : 1;
      }
      skip(i, end + 1, strings ? `"${strings.push(css.slice(i + 1, end)) - 1}"` : '""');
    } else if (letter === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      skip(i, end < 0 ? css.length : end + 2, COMMENT);
    } else if (letter === '(' && css.slice(Math.max(0, i - 3), i).toLowerCase() === 'url') {
      let start = i + 1;
      while (/\s/.test(css[start] ?? '')) start++;
      if (css[start] === '"' || css[start] === "'") continue;
      const end = css.indexOf(')', start);
      skip(i, end < 0 ? css.length : end + 1, '()');
    }
  }
  return out + css.slice(kept);
}

/** Letters can be written by their number: `n\6fne`. */
export const withoutEscapes = (text: string): string =>
  text.includes('\\')
    ? text.replace(/\\(?:([0-9a-f]{1,6})\s?|\n|([\s\S]))/gi, (_, hex?: string, letter = '') => {
        if (!hex) return letter;
        const code = Number.parseInt(hex, 16);
        return code > 0 && code <= 0x10ffff ? lettered(String.fromCodePoint(code)) : '\ufffd';
      })
    : text;

/** The same for a value or the name of a rule: a sign written so is a part of a word, and none that
 * parts two words, begins a number or opens a bracket. */
export const wordsWithoutEscapes = (text: string): string =>
  text.includes('\\')
    ? text.replace(/\\(?:[\da-f]{1,6}\s?|[^\n\da-f])/gi, (sign, at: number) => {
        const letter = withoutEscapes(sign);
        const isInside = /[\w\u0080-\uffff-]/.test(text[at - 1] ?? '');
        return /^(?:[a-z_]|[^\0-\x7f])$/iu.test(letter) || (isInside && /^[\d-]$/.test(letter))
          ? letter
          : '\ue0ff';
      })
    : text;

/** `name: value` as a style says it. */
export interface Said {
  name: string;
  value: string;
  important: boolean;
}

/** One declaration; null for what is none. */
export function saidIn(one: string): Said | null {
  const colon = one.indexOf(':');
  if (colon < 0) return null;
  const own = wordsWithoutEscapes(one.slice(0, colon)).trim();
  // Only the names a page makes up itself differ by their capitals.
  const name = own.startsWith('--') ? own : own.toLowerCase();
  const said = wordsWithoutEscapes(one.slice(colon + 1)).trim();
  // Without a pattern: one that begins with `\s*` takes hours for a value of many spaces.
  const mark = said.lastIndexOf('!');
  const important =
    mark >= 0 &&
    said
      .slice(mark + 1)
      .trim()
      .toLowerCase() === 'important';
  return { name, value: important ? said.slice(0, mark).trimEnd() : said, important };
}

/** What `css`, the inside of a rule or of a `style` attribute, declares; `css` is `bare`. A rule
 * inside of the rule is passed over. */
export function saidOf(css: string): Said[] {
  const found: Said[] = [];
  for (let at = 0; at < css.length; ) {
    const end = until(css, at, ';{');
    const one = css.slice(at, end);
    if (css[end] === '{' && !/^\s*--/.test(one)) {
      at = until(css, end + 1, '}') + 1;
      continue;
    }
    const stop = css[end] === '{' ? until(css, at, ';') : end;
    const said = saidIn(css.slice(at, stop));
    if (said) found.push(said);
    at = stop + 1;
  }
  return found;
}

/** The words of a value; brackets hold one together. */
export function wordsOf(value: string): string[] {
  const words: string[] = [];
  for (let at = 0; at < value.length; ) {
    const end = until(value, at, ' \t\n\r\f,/');
    if (end > at) words.push(value.slice(at, end));
    at = end + 1;
  }
  return words;
}
