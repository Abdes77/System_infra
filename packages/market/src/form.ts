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
  return compose(scan(s, lines).seen);
}

// The last two are marks of format that have no width and that Unicode does not count as ignorable.
const HIDDEN =
  /[\p{Surrogate}\p{Default_Ignorable_Code_Point}\p{Cc}\u2028\u2029\ufff9-\ufffb\u{13430}-\u{1343f}]/u;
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

/** What a reader cannot see: `cleanText` takes it out or makes a space of it. */
export const isHidden = (code: number): boolean => kindOf(code) === IS_HIDDEN;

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

/** What there is of a text: its code points, its bytes in UTF-8 and the most marks in a row. */
type Size = Readonly<{ length: number; bytes: number; marks: number }>;

/** What is kept of a text, in the parts that one call can make a string of. */
const kept = new Uint16Array(4_096);

/**
 * The first half of `cleanText`, what a reader can see, not yet in NFC, with its size and whether the
 * text as given holds half a surrogate pair. One pass, whose cost is linear.
 */
export function scan(s: string, lines: boolean): Size & { seen: string; broken: boolean } {
  // What `kept` held before it was emptied. Up to the first change nothing is written.
  let out = '';
  let used = -1;
  const keep = (unit: number) => {
    if (used === kept.length) {
      out += String.fromCharCode.apply(null, kept as unknown as number[]);
      used = 0;
    }
    kept[used] = unit;
    used += 1;
  };
  let next = 0;
  let length = 0;
  let bytes = 0;
  let marks = 0;
  let row = 0;
  let broken = false;
  for (let at = 0; at < s.length; at = next) {
    const code = codeAt(s, at);
    next = at + (code > 0xffff ? 2 : 1);
    const kind = kindOf(code);
    if (kind === IS_HIDDEN && !(lines && code === 10)) {
      if (used < 0) {
        out = s.slice(0, at);
        used = 0;
      }
      if ((code & 0xfffff800) === 0xd800) broken = true;
      if (code !== 9 && code !== 10) continue;
      keep(32);
    } else if (used >= 0) {
      keep(s.charCodeAt(at));
      if (next > at + 1) keep(s.charCodeAt(at + 1));
    }
    length += 1;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    row = kind === IS_MARK ? row + 1 : 0;
    if (row > marks) marks = row;
  }
  if (used > 0) {
    out += String.fromCharCode.apply(null, kept.subarray(0, used) as unknown as number[]);
  }
  const all = used < 0 ? s : out;
  const seen = all.trim();
  if (seen.length !== all.length) ({ length, bytes, marks } = measure(seen));
  return { seen, broken, length, bytes, marks };
}

export function measure(s: string): Size {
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
 * limit looks at the size that `scan` found first.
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
