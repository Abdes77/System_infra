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
