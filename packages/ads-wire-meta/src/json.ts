// JSON whose long whole numbers keep every digit. Meta sends some ids as bare numbers of 17 digits
// and wants one back that way; a JavaScript number holds only 15 to 16. The engine's own JSON does
// the work: TypeScript's library does not know these two parts of it yet.
const parse = JSON.parse as (
  text: string,
  reviver: (key: string, value: unknown, context: { source?: string }) => unknown,
) => unknown;
const { rawJSON } = JSON as unknown as { rawJSON: (text: string) => object };

const utf8 = new TextDecoder('utf-8', { fatal: true });

/** Whole numbers beyond `Number.MAX_SAFE_INTEGER` become text with every digit. Throws on no JSON. */
export function parseJson(text: string): unknown {
  return parse(text, (_key, value, { source }) => {
    if (typeof value !== 'number' || Number.isSafeInteger(value)) return value;
    return source !== undefined && /^-?\d+$/.test(source) ? source : value;
  });
}

/** `parseJson` of a body; throws on bytes that are no UTF-8. */
export function readJson(bytes: Uint8Array): unknown {
  return parseJson(utf8.decode(bytes));
}

/** A whole number that `writeJson` writes without quotes, digit for digit. */
export function bareNumber(digits: string): object {
  if (typeof digits !== 'string' || !/^(?:0|[1-9]\d*)$/.test(digits)) {
    throw new TypeError('a bare number must be a whole number in digits');
  }
  return rawJSON(digits);
}

/** `JSON.stringify` that also knows `bareNumber`; throws on a value that has no JSON. */
export function writeJson(value: unknown): string {
  const text: string | undefined = JSON.stringify(value);
  if (text === undefined) throw new TypeError('the value has no JSON');
  return text;
}

/** Half a character (a lone surrogate) cannot be sent or stored: it becomes the replacement sign. */
export const wellFormed = (text: string): string => text.replace(/\p{Cs}/gu, '\uFFFD');
