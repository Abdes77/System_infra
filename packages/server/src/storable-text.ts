/**
 * Text PostgreSQL does not store as given: a NUL character, or half of a surrogate pair (`text`
 * refuses the first and silently replaces the second, `jsonb` refuses both). Input holding it is
 * an issue of the input, never a failed statement.
 */
export function unstorableText(text: string): boolean {
  return text.includes('\u0000') || /\p{Cs}/u.test(text);
}

/** What stands for a character the database cannot store (U+FFFD). */
const UNSTORABLE = '\uFFFD';

/**
 * JSON text as `jsonb` can hold it, for a value that must be stored whatever it holds. `jsonb`
 * refuses the escapes `\u0000` and half a surrogate pair (`\ud800` to `\udfff`; `JSON.stringify`
 * writes a whole pair as the character itself), so every such escape, in a key or a value, becomes
 * U+FFFD. The pattern reads each escape from its backslash, so the text `\\u0000` (an escaped
 * backslash, then `u0000`) is kept.
 */
export function storableJson(json: string): string {
  return json.replace(/\\(?:u(?:0000|[dD][89a-fA-F][0-9a-fA-F]{2})|[\s\S])/g, (found) =>
    found.length === 6 ? UNSTORABLE : found,
  );
}
