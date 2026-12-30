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
  return s
    .replace(/\p{Surrogate}/gu, '')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .replace(lines ? /\t/g : /[\t\n]/g, ' ')
    .replace(lines ? /(?!\n)[\p{Cc}\u2028\u2029]/gu : /[\p{Cc}\u2028\u2029]/gu, '')
    .normalize('NFC')
    .trim();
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
