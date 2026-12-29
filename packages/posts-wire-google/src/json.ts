// JSON whose long whole numbers keep every digit: a JavaScript number holds only 15 to 16. The engine's
// own JSON does the work: TypeScript's library does not know this part of it yet. Taken over from
// packages/posts-wire-meta/src/json.ts (itself from packages/ads-wire-meta/src/json.ts).
const parse = JSON.parse as (
  text: string,
  reviver: (key: string, value: unknown, context: { source?: string }) => unknown,
) => unknown;

const utf8 = new TextDecoder('utf-8', { fatal: true });

/**
 * The JSON of a body; undefined for what is no JSON or no UTF-8. Whole numbers beyond
 * `Number.MAX_SAFE_INTEGER` become text with every digit. Never throws.
 */
export function readJson(body: Uint8Array): unknown {
  try {
    return parse(utf8.decode(body), (_key, value, { source }) => {
      if (typeof value !== 'number' || Number.isSafeInteger(value)) return value;
      return source !== undefined && /^-?\d+$/.test(source) ? source : value;
    });
  } catch {
    // Also a nesting too deep for the engine.
    return undefined;
  }
}

/** Whether a text holds half a character (a cut emoji), which cannot be sent or stored. */
export const hasHalfCharacter = (text: string): boolean => /\p{Cs}/u.test(text);

/** The same text with the replacement sign for each half of a character. */
export const wellFormed = (text: string): string => text.replace(/\p{Cs}/gu, '\uFFFD');
