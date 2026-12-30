// The one form of text (Q56.1802).

/** A language map: a language code (`en`, `ar`, `ar-XB`) to the text in that language. */
export type Text = Readonly<Record<string, string>>;

/**
 * `s` without anything a reader cannot see: no invisible or direction mark, no control character, in
 * NFC and trimmed. A tab becomes a space, and so does a line feed unless `lines` is true. Half a
 * surrogate pair goes first, so that what is taken out never joins two halves into a new character
 * and a second call changes nothing.
 */
export function cleanText(s: string, lines: boolean): string {
  return compose(visible(s, lines));
}

const HIDDEN = /[\p{Surrogate}\p{Default_Ignorable_Code_Point}\p{Cc}\u2028\u2029]/u;
const MARK = /\p{M}/u;
const LETTER = /[\p{L}\p{N}]/u;
const PLAIN = 1;
const IS_MARK = 2;
const IS_HIDDEN = 3;
const IS_LETTER = 4;

/** What each code point asked about is, so that a character is matched once; 0 is not yet asked. */
const kinds = new Uint8Array(0x110000);

function kindOf(code: number): number {
  if (kinds[code] === 0) {
    const c = String.fromCodePoint(code);
    if (HIDDEN.test(c)) kinds[code] = IS_HIDDEN;
    else if (MARK.test(c)) kinds[code] = IS_MARK;
    else kinds[code] = LETTER.test(c) ? IS_LETTER : PLAIN;
  }
  return kinds[code] as number;
}

/** A letter or a digit of any script that can be seen. */
export const isLetter = (code: number): boolean => kindOf(code) === IS_LETTER;

/** `codePointAt`, which asks a pair of units only where one can begin. */
function codeAt(s: string, at: number): number {
  const unit = s.charCodeAt(at);
  return (unit & 0xfc00) === 0xd800 ? (s.codePointAt(at) as number) : unit;
}

/**
 * The letters and digits of a text in one string, and the place in the text of each unit of
 * that string. Only where each row of them begins is kept: a text has far more letters than rows.
 */
export function lettersOf(text: string): { key: string; placeOf: (unit: number) => number } {
  let key = '';
  const inKey: number[] = [];
  const inText: number[] = [];
  let from = 0;
  const endRow = (at: number) => {
    if (at === from) return;
    inKey.push(key.length);
    inText.push(from);
    key += text.slice(from, at);
  };
  for (let at = 0; at < text.length; ) {
    const code = codeAt(text, at);
    const next = at + (code > 0xffff ? 2 : 1);
    if (!isLetter(code)) {
      endRow(at);
      from = next;
    }
    at = next;
  }
  endRow(text.length);
  const placeOf = (unit: number) => {
    let row = 0;
    for (let end = inKey.length; end - row > 1; ) {
      const half = (row + end) >> 1;
      if ((inKey[half] as number) <= unit) row = half;
      else end = half;
    }
    return (inText[row] as number) + unit - (inKey[row] as number);
  };
  return { key, placeOf };
}

/** The first half of `cleanText`: what a reader can see, not yet in NFC. Its cost is linear. */
export function visible(s: string, lines: boolean): string {
  let out = '';
  let from = 0;
  let next = 0;
  for (let at = 0; at < s.length; at = next) {
    const code = codeAt(s, at);
    next = at + (code > 0xffff ? 2 : 1);
    if (kindOf(code) !== IS_HIDDEN || (lines && code === 10)) continue;
    out += s.slice(from, at);
    if (code === 9 || code === 10) out += ' ';
    from = next;
  }
  return (out + s.slice(from)).trim();
}

/** The code points of `s`, its bytes in UTF-8 and the most marks in a row. */
export function measure(s: string): { length: number; bytes: number; marks: number } {
  let length = 0;
  let bytes = 0;
  let marks = 0;
  let row = 0;
  for (let at = 0; at < s.length; length += 1) {
    const code = codeAt(s, at);
    at += code > 0xffff ? 2 : 1;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    row = kindOf(code) === IS_MARK ? row + 1 : 0;
    if (row > marks) marks = row;
  }
  return { length, bytes, marks };
}

/**
 * The second half. A long run of combining marks costs the square of its length, so a caller with a
 * limit looks at the length of `visible` first.
 */
export function compose(s: string): string {
  return s.normalize('NFC').trim();
}

/** The form in which two spellings of a maker or a model are the same: letters and digits only. */
export function normName(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/ς/g, 'σ');
}
