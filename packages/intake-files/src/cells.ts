// The text of a cell: numbers without an exponent, long texts cut.

/**
 * The shortest decimal that reads back to the same double, never with an exponent (`1e21` is
 * `1000000000000000000000`, `-0` is `0`); `null` for what is no number.
 */
export function numberText(value: number): string | null {
  if (!Number.isFinite(value)) return null;
  const text = String(value);
  if (!text.includes('e')) return text;
  const [, sign = '', whole = '', fraction = '', exponent] =
    /^(-?)(\d+)(?:\.(\d+))?e([+-]\d+)$/.exec(text) ?? [];
  // With an exponent `whole` is one digit, and the point moves past all other digits.
  const digits = whole + fraction;
  const point = 1 + Number(exponent);
  return point > 0
    ? `${sign}${digits.padEnd(point, '0')}`
    : `${sign}0.${'0'.repeat(-point)}${digits}`;
}

/**
 * The text of a number written in JSON. An integer a double cannot hold exactly keeps its digits,
 * since it is an id; so does one too large for any double.
 */
export function jsonNumberText(source: string): string | null {
  const value = Number(source);
  return /^-?\d+$/.test(source) && !Number.isSafeInteger(value) ? source : numberText(value);
}

/**
 * At most `max` UTF-16 units of a text, never ending in half a surrogate pair. A cut text is a copy,
 * since a slice would keep the whole of a long one in memory.
 */
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  const splits = /^[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test(text.slice(Math.max(max - 1, 0), max + 1));
  return ownText(text.slice(0, splits ? max - 1 : max));
}

/**
 * The same text in memory of its own. V8 keeps the whole of a long text for a slice of 13 characters
 * or more, so 20 characters out of a piece of 64 kB would hold all of it.
 */
export const ownText = (text: string): string =>
  text.length < 13 ? text : Buffer.from(text, 'utf16le').toString('utf16le');
