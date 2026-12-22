import { describe, expect, it } from 'vitest';
import { cp437Decode, cp437Encode } from '../../src/index.ts';

const ALL = Uint8Array.from({ length: 256 }, (_, i) => i);

describe('cp437Decode', () => {
  it('gives one character per byte, ASCII below 0x80, control characters included', () => {
    const text = cp437Decode(ALL);
    expect(text.length).toBe(256);
    for (let i = 0; i < 0x80; i++) expect(text.charCodeAt(i)).toBe(i);
  });

  it('maps the upper half to the code page characters', () => {
    const text = cp437Decode(ALL);
    const upper = text.slice(0x80);
    expect(new Set(upper).size).toBe(128);
    for (const ch of upper) expect(ch.charCodeAt(0)).toBeGreaterThanOrEqual(0xa0);
    expect(text[0x80]).toBe('Ç');
    expect(text[0x9e]).toBe('₧');
    expect(text[0x9f]).toBe('ƒ');
    expect(text[0xb0]).toBe('░');
    expect(text[0xc4]).toBe('─');
    expect(text[0xdb]).toBe('█');
    expect(text[0xe1]).toBe('ß');
    expect(text[0xe6]).toBe('\u00b5');
    expect(text[0xf8]).toBe('°');
    expect(text[0xfe]).toBe('■');
    expect(text[0xff]).toBe('\u00a0');
  });

  it('decodes an empty input as an empty text', () => {
    expect(cp437Decode(new Uint8Array(0))).toBe('');
  });
});

describe('cp437Encode', () => {
  it('gives the 256 bytes back from their decoded text', () => {
    const back = cp437Encode(cp437Decode(ALL));
    expect(back).toBeInstanceOf(Uint8Array);
    expect(Array.from(back)).toEqual(Array.from(ALL));
  });

  it.each([
    ['Å', 0x8f],
    ['Ä', 0x8e],
    ['Ö', 0x99],
    ['å', 0x86],
    ['ä', 0x84],
    ['ö', 0x94],
    ['é', 0x82],
    ['É', 0x90],
    ['ü', 0x81],
    ['Ü', 0x9a],
  ])('writes %s as its byte', (ch, byte) => {
    expect(Array.from(cp437Encode(ch))).toEqual([byte]);
    expect(cp437Decode(Uint8Array.of(byte))).toBe(ch);
  });

  it('writes a code point outside the page as ?', () => {
    expect(Array.from(cp437Encode('a€b'))).toEqual([0x61, 0x3f, 0x62]);
    expect(Array.from(cp437Encode('\u0300'))).toEqual([0x3f]); // a combining accent
    expect(Array.from(cp437Encode('Æ\u00c3'))).toEqual([0x92, 0x3f]); // Ã is not in the page
  });

  it('writes an astral code point as one ?', () => {
    expect(Array.from(cp437Encode('x😀y'))).toEqual([0x78, 0x3f, 0x79]);
  });

  it('writes a lone surrogate as ?', () => {
    expect(Array.from(cp437Encode('a\ud83db'))).toEqual([0x61, 0x3f, 0x62]);
    expect(Array.from(cp437Encode('\ude00'))).toEqual([0x3f]);
  });

  it('keeps control characters as their bytes', () => {
    expect(Array.from(cp437Encode('\t\r\n\u0000\u007f'))).toEqual([9, 13, 10, 0, 0x7f]);
  });
});
