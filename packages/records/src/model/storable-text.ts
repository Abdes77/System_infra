/**
 * Text PostgreSQL does not store as given: a NUL character, or half of a surrogate pair (`text`
 * refuses the first and silently replaces the second, `jsonb` refuses both). Input holding it is
 * an issue of the input, never a failed statement. Pure, so that the browser can ask it too.
 */
export function unstorableText(text: string): boolean {
  return text.includes('\u0000') || /\p{Cs}/u.test(text);
}
