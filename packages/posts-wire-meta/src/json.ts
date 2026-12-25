// JSON whose long whole numbers keep every digit. Meta sends some ids as bare numbers of 17 digits; a
// JavaScript number holds only 15 to 16. The engine's own JSON does the work: TypeScript's library does
// not know this part of it yet. Taken over from packages/ads-wire-meta/src/json.ts.
const parse = JSON.parse as (
  text: string,
  reviver: (key: string, value: unknown, context: { source?: string }) => unknown,
) => unknown;

const utf8 = new TextDecoder('utf-8', { fatal: true });

/** Whether a number as written (`13.0`, `1.5e3`) is whole: no digit but 0 stands behind the point. */
function isWhole(source: string): boolean {
  const [, int = '', part = '', power = '0'] =
    /^-?(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(source) ?? [];
  const digits = int + part;
  const behind = part.length - Number(power);
  return behind <= 0 || !/[1-9]/.test(digits.slice(Math.max(0, digits.length - behind)));
}

/**
 * The JSON of a body; undefined for what is no JSON or no UTF-8. Whole numbers beyond
 * `Number.MAX_SAFE_INTEGER` become a bigint with every digit, so that no reader takes one for a text. A
 * number that rounding made whole (`3001.00000000000000001`) is null. Never throws.
 */
export function readJson(body: Uint8Array): unknown {
  try {
    return parse(utf8.decode(body), (_key, value, { source }) => {
      if (typeof value !== 'number' || source === undefined) return value;
      if (Number.isInteger(value) && !isWhole(source)) return null;
      return !Number.isSafeInteger(value) && /^-?\d+$/.test(source) ? BigInt(source) : value;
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
