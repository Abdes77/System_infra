// IBM code page 437 (PC8), the encoding SIE files use (`#FORMAT PC8`, design D19). Bytes 0x00 to
// 0x7F are ASCII, control characters included; bytes 0x80 to 0xFF are the characters below.
//
// The table of the upper 128 characters is copied from iconv-lite 0.7.3
// (`encodings/sbcs-data-generated.js`, entry `cp437`), MIT licence:
// Copyright (c) 2011 Alexander Shtuchkin. Permission is hereby granted, free of charge, to any
// person obtaining a copy of this software and associated documentation files (the "Software"),
// to deal in the Software without restriction, including without limitation the rights to use,
// copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
// permit persons to whom the Software is furnished to do so, subject to the following conditions:
// The above copyright notice and this permission notice shall be included in all copies or
// substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY
// KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
// FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS
// BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
// OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
// IN THE SOFTWARE.
// Changes: split into rows of 16 characters; 0xFF (U+00A0) written as an escape.

const UPPER =
  'ÇüéâäàåçêëèïîìÄÅ' + // 0x80
  'ÉæÆôöòûùÿÖÜ¢£¥₧ƒ' + // 0x90
  'áíóúñÑªº¿⌐¬½¼¡«»' + // 0xA0
  '░▒▓│┤╡╢╖╕╣║╗╝╜╛┐' + // 0xB0
  '└┴┬├─┼╞╟╚╔╩╦╠═╬╧' + // 0xC0
  '╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀' + // 0xD0
  'αßΓπΣσµτΦΘΩδ∞φε∩' + // 0xE0
  '≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0'; // 0xF0

/** Byte of each upper character, by its code point. */
const ENCODE = new Map<number, number>();
for (let i = 0; i < 128; i++) ENCODE.set(UPPER.charCodeAt(i), 0x80 + i);

const QUESTION_MARK = 0x3f;

/** The text of `bytes` read as code page 437. */
export function cp437Decode(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += b < 0x80 ? String.fromCharCode(b) : UPPER.charAt(b - 0x80);
  return out;
}

/**
 * `text` as code page 437 bytes, one byte per code point. A code point outside the page (an
 * astral one or a lone surrogate included) becomes `?` (0x3F).
 */
export function cp437Encode(text: string): Uint8Array {
  const out: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0) as number;
    if (cp < 0x80) out.push(cp);
    else out.push(ENCODE.get(cp) ?? QUESTION_MARK);
  }
  return Uint8Array.from(out);
}
