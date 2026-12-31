// Text a person typed, as one line of a subject, a preheader or a mail. A file of its own with no
// imports: a mail template uses it, and the mails are imported by sign-in, which must not load the
// print renderer (`../print/email.ts` passes both names on).

/** The longest subject or preheader, in characters. */
export const EMAIL_LINE_MAX = 200;

// Control characters (C0, C1, among them CR, LF and U+0085) and the line and paragraph separators.
const BREAKS = /[\p{Cc}\p{Zl}\p{Zp}]+/gu;

/**
 * `value` as one line of plain text: every run of control characters and line breaks becomes one
 * space, spaces are folded and trimmed, and at most `EMAIL_LINE_MAX` characters are kept (never
 * half of a character that takes two code units).
 */
export function plainLine(value: string): string {
  const line = value.replace(BREAKS, ' ').replace(/ {2,}/g, ' ').trim();
  return [...line].slice(0, EMAIL_LINE_MAX).join('').trim();
}

/**
 * Whether `value` has anything a reader sees: a character that is no blank and not one that is
 * ignored when shown (zero-width characters, the soft hyphen, the marks of direction).
 */
export function hasSomethingToSee(value: string): boolean {
  return /[^\s\p{Default_Ignorable_Code_Point}]/u.test(value);
}

// What a mail program makes a link of: a scheme, `www.`, or a host with a path, a port, a question
// or a fragment behind it. A host is labels joined by dots, the last one of two or more characters
// that starts with a letter, so `v2.final` has to be followed by one of those; a dot may end it, as
// in `evil.test./a`. Four numbers joined by dots are a host too. A backslash counts as a slash: a
// browser reads it so, and `\\host\share` is an address to some mail programs. What stands before
// the host hides nothing: only a character of a label itself is excluded there.
const SCHEME = /:(?:\/\/|\\\\)/u;
const WWW = /(?<![\p{L}\p{N}])www\./iu;
const MORE = String.raw`(?::\d|[\/\\]|[?#]\S)`;
const HOST_WITH_MORE = new RegExp(
  String.raw`(?<![\p{L}\p{M}\p{N}-])(?:[\p{L}\p{M}\p{N}-]+\.)+\p{L}[\p{L}\p{M}\p{N}-]+\.?${MORE}`,
  'u',
);
const NUMBERS_WITH_MORE = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:\d{1,3}\.){3}\d{1,3}\.?${MORE}`,
  'u',
);

/**
 * Whether a mail program would read a web address in `value`. It is judged on a copy as that
 * program reads it: compatibility forms folded (NFKC), ignored characters taken out and the
 * ideographic full stop read as a dot. A bare name with a dot and an e-mail address are none.
 */
export function holdsWebAddress(value: string): boolean {
  const read = value
    .normalize('NFKC')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .replaceAll('\u3002', '.');
  return [SCHEME, WWW, HOST_WITH_MORE, NUMBERS_WITH_MORE].some((form) => form.test(read));
}
