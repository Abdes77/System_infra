// Text to bytes for the fixture makers. Encodings are written out here and not taken from a
// package the readers use, so that a fault of such a package cannot hide in its own output.

/** Makes the bytes of one file; the same bytes on every call. */
export type Maker = () => Uint8Array;

export const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

/** Rows ended by `\r\n`, the last one too. */
export const lines = (...rows: string[]): string => rows.map((row) => `${row}\r\n`).join('');

export function joined(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export const utf8Marked = (text: string): Uint8Array => utf8(`\uFEFF${text}`);

/** UTF-16 without a mark; begin the text with `\uFEFF` for one. */
export function utf16(text: string, order: 'le' | 'be'): Uint8Array {
  const out = new Uint8Array(text.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < text.length; i++) view.setUint16(i * 2, text.charCodeAt(i), order === 'le');
  return out;
}

/** The characters used here whose Windows-1252 byte is not their Unicode number. */
const CP1252 = new Map([
  ['€', 0x80],
  ['’', 0x92],
  ['“', 0x93],
  ['”', 0x94],
]);

export function cp1252(text: string): Uint8Array {
  return Uint8Array.from(text, (char) => {
    const byte = CP1252.get(char) ?? char.charCodeAt(0);
    if (byte > 0xff || (byte >= 0x80 && byte < 0xa0 && !CP1252.has(char)))
      throw new Error(`no Windows-1252 byte for ${JSON.stringify(char)}`);
    return byte;
  });
}

/** One ASCII text repeated `times`; fast for millions of bytes. */
export const repeated = (text: string, times: number): Uint8Array =>
  new Uint8Array(Buffer.alloc(text.length * times, text, 'latin1'));
