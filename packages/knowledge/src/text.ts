// Text that arrives from outside (a CSV cell, an API field, a web page) on its way into a
// knowledge fact: made clean, no control characters, no runs of blank lines.
// Adapted from packages/knowledge/src/knowledge/text.ts of the owner's repository (THIRD_PARTY.md).

/** Drops control characters (tab and newline stay), unifies line ends, trims. */
export function cleanText(value: string): string {
  let out = '';
  for (const char of value.replaceAll(/\r\n?/g, '\n')) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 9 || code === 10 || (code >= 32 && code !== 127 && code !== 0xfeff)) out += char;
  }
  return out
    .replaceAll(/[ \t]+\n/g, '\n')
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim();
}

/** `cleanText` on one line. */
export function cleanLine(value: string): string {
  return cleanText(value).replaceAll(/\s+/g, ' ');
}
