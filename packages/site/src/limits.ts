// The limits and patterns of a site document, and the one judge of the characters a string may
// hold. No zod here. Every pattern runs in linear time: the writer of a document is an attacker.

export const SITE_LIMITS = Object.freeze({
  /** Bytes of the document as JSON in UTF-8; measured by the check, not by the schema. */
  docBytes: 400_000,
  pages: 40,
  sectionsPerPage: 30,
  languages: 5,
  navEntries: 12,
  footerEntries: 12,
  factsPerSection: 50,
  /** Lengths are UTF-16 units, as `String.length` counts them. */
  siteName: 120,
  pageTitle: 120,
  pageDescription: 320,
  path: 200,
  legalAddress: 300,
  legalText: 200,
  markdown: 5_000,
  /** `[` in one language of a Markdown text: the parser is quadratic in them. */
  markdownBrackets: 200,
  address: 2_000,
  email: 254,
  imageSide: 10_000,
});

/** A page key, the key of a part, a variant. */
export const KEY_PATTERN = /^[a-z][a-z0-9-]{0,39}$/;
/** The id of a section, a picture or a fact. */
export const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export const LANGUAGE_PATTERN = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?$/;
/** A colour without transparency, so that its contrast can be computed. */
export const COLOR_PATTERN = /^#[0-9a-f]{6}$/;
/** 00:00 to 24:00. */
export const TIME_PATTERN = /^(?:(?:[01][0-9]|2[0-3]):[0-5][0-9]|24:00)$/;
export const PHONE_PATTERN = /^\+?[0-9][0-9 ()./-]{2,29}$/;

// No writing puts more than six or so on a letter. A character that is not shown between two marks
// does not end the pile. No character fits two places of the pattern, so it runs in linear time.
const TOO_MANY_MARKS =
  /((?:\p{M}(?:(?!\p{M})\p{Default_Ignorable_Code_Point})*){8})(?:\p{M}(?:(?!\p{M})\p{Default_Ignorable_Code_Point})*)+/gu;

/**
 * Whether a string holds only characters a document may carry. Refused: control characters
 * (U+0000 to U+001F but tab, line feed and carriage return; U+007F to U+009F), surrogates without
 * their other half, U+FFFE, U+FFFF, and the direction overrides U+202A to U+202E and U+2066 to
 * U+2069, with which a text can show something else than it says; and more than eight combining
 * marks on one letter, which are drawn one below the other over whatever stands there.
 */
export function isCleanText(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c < 0x20) {
      if (c !== 0x09 && c !== 0x0a && c !== 0x0d) return false;
    } else if (c >= 0x7f && c <= 0x9f) {
      return false;
    } else if ((c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069)) {
      return false;
    } else if (c >= 0xd800 && c <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      i++;
    } else if ((c >= 0xdc00 && c <= 0xdfff) || c === 0xfffe || c === 0xffff) {
      return false;
    }
  }
  return value.search(TOO_MANY_MARKS) === -1;
}

/** The text with the first eight marks of each letter that has more. */
export const withFewMarks = (value: string): string => value.replace(TOO_MANY_MARKS, '$1');

/**
 * The same for a text that comes in pieces, one call for each: the marks at the start of a piece
 * count with those at the end of the one before.
 */
export function marksKeeper(): (piece: string) => string {
  let marks = 0;
  return (piece) => {
    let out = '';
    for (const c of piece) {
      if (/\p{M}/u.test(c)) marks++;
      else if (!/\p{Default_Ignorable_Code_Point}/u.test(c)) marks = 0;
      if (marks <= 8) out += c;
    }
    return out;
  };
}

// Anything but white space, what Unicode says is not shown, formats, and three that show nothing all
// the same (the object replacement character, the empty Braille pattern, the musical null note).
const VISIBLE =
  /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Cf}\u{fffc}\u{2800}\u{1d159}]/u;

/** Whether a reader would see nothing of a text. */
export const isBlank = (text: string): boolean => !VISIBLE.test(text);
