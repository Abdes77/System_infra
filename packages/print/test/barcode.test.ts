// @erp/print/svg barcodes. Code 128: a decoder written here reads the bar and space widths back
// from the drawing and recovers the value and a valid check; published worked examples hold.
// QR: the drawn modules equal vectors made once by an independent encoder (fixtures), and the
// format bits read back from the drawing say level M for values across versions 1 to 10.
import qrcode from 'qrcode-generator';
import { describe, expect, it } from 'vitest';
import type { SvgNode } from '../src/index.ts';
import {
  CODE128_PATTERNS,
  code128Check,
  code128Values,
  QUIET_MODULES,
} from '../src/svg/code128.ts';
import { barcodeSvg, svgToString } from '../src/svg/index.ts';
import vectors from './fixtures/qr-vectors.json' with { type: 'json' };

// ---------------------------------------------------------------- Code 128

/** Reads a Code 128 drawing back: bar and space widths, symbol values, the text and the check. */
function decode128(tree: SvgNode) {
  const [, , w] = String(tree.attrs.viewBox).split(' ').map(Number);
  const total = w ?? 0;
  const bars = (tree.children ?? [])
    .filter((n) => n.tag === 'rect' && n.attrs.fill === '#000000')
    .map((n) => ({ x: Number(n.attrs.x), width: Number(n.attrs.width) }))
    .sort((a, b) => a.x - b.x);
  const first = bars[0];
  const last = bars[bars.length - 1];
  if (!first || !last) throw new Error('no bars');
  const quietStart = first.x;
  const quietEnd = total - (last.x + last.width);
  // Alternating bar, space, bar ... widths in modules.
  const widths: number[] = [];
  bars.forEach((bar, i) => {
    widths.push(bar.width);
    const next = bars[i + 1];
    if (next) widths.push(next.x - (bar.x + bar.width));
  });
  const lookup = new Map(CODE128_PATTERNS.map((p, v) => [p, v]));
  const symbols: number[] = [];
  let i = 0;
  while (i < widths.length) {
    const take = widths.length - i === 7 ? 7 : 6;
    const key = widths.slice(i, i + take).join('');
    const v = lookup.get(key);
    if (v === undefined) throw new Error(`unknown pattern ${key} at element ${i}`);
    symbols.push(v);
    i += take;
  }
  // Start, data ..., check, stop.
  const start = symbols[0];
  const stop = symbols[symbols.length - 1];
  const check = symbols[symbols.length - 2];
  const data = symbols.slice(1, -2);
  let set = start === 105 ? 'C' : start === 104 ? 'B' : '?';
  let text = '';
  for (const v of data) {
    if (v === 99) set = 'C';
    else if (v === 100 && set === 'C') set = 'B';
    else if (set === 'C') text += String(v).padStart(2, '0');
    else if (set === 'B' && v <= 94) text += String.fromCharCode(v + 32);
    else throw new Error(`symbol ${v} not expected in set ${set}`);
  }
  // Check: the start value plus each data value times its position, modulo 103.
  let sum = start ?? 0;
  data.forEach((v, k) => {
    sum += v * (k + 1);
  });
  return {
    text,
    symbols,
    start,
    stop,
    check,
    checkOk: sum % 103 === check,
    quietStart,
    quietEnd,
  };
}

const VALUES_128 = [
  'A',
  ' ',
  'Hello, World!',
  '0',
  '12',
  '123',
  '1234',
  '12345',
  '0000000',
  'ABC123456',
  'ABC1234567',
  '9876543210',
  'a1b2c3d4',
  'X00Y',
  'PJJ123C',
  'Item 42 of 1000000',
  '~!@#$%^&*()_+{}|:"<>?`-=[]\\;\',./',
  'INV-2026-000123',
  'end with digits 12345678',
  'trailing space ',
  'ABCDEFGHIJ'.repeat(8),
  '1234567890'.repeat(8),
  '1x'.repeat(40),
];

describe('Code 128', () => {
  it('has 107 patterns: 11 modules each, 13 for stop, an even number of bar modules', () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    expect(new Set(CODE128_PATTERNS).size).toBe(107);
    CODE128_PATTERNS.forEach((p, v) => {
      const widths = [...p].map(Number);
      const sum = widths.reduce((a, b) => a + b, 0);
      const bars = widths.filter((_, k) => k % 2 === 0).reduce((a, b) => a + b, 0);
      expect(sum).toBe(v === 106 ? 13 : 11);
      expect(widths.every((x) => x >= 1 && x <= 4)).toBe(true);
      expect(bars % 2).toBe(0);
    });
    // Start A, B, C and stop as in the symbol table of ISO/IEC 15417.
    expect(CODE128_PATTERNS.slice(103)).toEqual(['211412', '211214', '211232', '2331112']);
  });

  it.each(VALUES_128)('reads %j back from the drawing with a valid check', (value) => {
    const tree = barcodeSvg({ format: 'code128', value });
    expect(tree).not.toBeNull();
    const read = decode128(tree as SvgNode);
    expect(read.text).toBe(value);
    expect(read.checkOk).toBe(true);
    expect(read.stop).toBe(106);
    expect(read.quietStart).toBeGreaterThanOrEqual(QUIET_MODULES);
    expect(read.quietEnd).toBeGreaterThanOrEqual(QUIET_MODULES);
    expect(read.symbols).toEqual(code128Values(value));
  });

  it('uses code set C for digit runs where that is shorter', () => {
    expect(code128Values('12345678')?.[0]).toBe(105);
    expect(code128Values('12345678')).toHaveLength(4 + 3);
    // An odd run: one digit in B, the rest in C (or the reverse), never all in B.
    const odd = code128Values('ABC1234567') ?? [];
    expect(odd).toContain(99);
    expect(odd.length).toBeLessThan(1 + 10 + 2);
    // Two digits in the middle stay in set B: switching would cost more.
    expect(code128Values('X00Y')).not.toContain(99);
  });

  it('matches published worked examples (Wikipedia, "Code 128")', () => {
    // "PJJ123C": data values P 48, J 42, J 42, 1 17, 2 18, 3 19, C 35; with Start A (103) the
    // weighted sum is 878 and the check 54 ("V"). Set B has the same values for these
    // characters; this encoder starts with B (104), so its check is 55.
    expect(code128Check([103, 48, 42, 42, 17, 18, 19, 35])).toBe(54);
    expect(code128Values('PJJ123C')).toEqual([104, 48, 42, 42, 17, 18, 19, 35, 55, 106]);
    // "X00Y" in code set B: "[Start B] 56 16 16 57 [checksum] [Stop]", shorter than switching
    // to C for "00"; check (104 + 56 + 2*16 + 3*16 + 4*57) mod 103 = 56.
    expect(code128Values('X00Y')).toEqual([104, 56, 16, 16, 57, 56, 106]);
    // GS1-128 example: "[Start C] [FNC1] 42 18 40 20 50 [Code A] 16 [Check symbol 92] [Stop]".
    expect(code128Check([105, 102, 42, 18, 40, 20, 50, 101, 16])).toBe(92);
  });

  it('refuses an empty value, a character outside ASCII 32 to 126 and over 80 characters', () => {
    for (const value of [
      '',
      'tab\there',
      'line\n',
      'café',
      'DEL\u007f',
      '\u{1F600}',
      'A'.repeat(81),
    ]) {
      expect(barcodeSvg({ format: 'code128', value })).toBeNull();
    }
    expect(barcodeSvg({ format: 'code128', value: 'A'.repeat(80) })).not.toBeNull();
  });

  it('draws bars as rects, 15 mm high by default', () => {
    const tree = barcodeSvg({ format: 'code128', value: 'ABC' }) as SvgNode;
    expect(tree.attrs.height).toBe('15mm');
    expect((tree.children ?? []).every((n) => n.tag === 'rect' || n.tag === 'title')).toBe(true);
    const taller = barcodeSvg({
      format: 'code128',
      value: 'ABC',
      heightMm: 30,
    }) as SvgNode;
    expect(taller.attrs.height).toBe('30mm');
    expect(svgToString(taller)).toContain('<title>ABC</title>');
  });
});

// ---------------------------------------------------------------- QR

type Vector = {
  value: string;
  version: number;
  mask: number;
  source: string;
  modules: string[];
};

/** Reads the dark modules of a QR drawing back from its one `path`. */
function readQr(tree: SvgNode): string[] {
  const [, , side] = String(tree.attrs.viewBox).split(' ').map(Number);
  const size = (side ?? 0) - 8;
  const grid = Array.from({ length: size }, () => Array<string>(size).fill('0'));
  const paths = (tree.children ?? []).filter((n) => n.tag === 'path');
  expect(paths).toHaveLength(1);
  const d = String(paths[0]?.attrs.d);
  expect(d.replace(/M\d+,\d+h1v1h-1z/g, '')).toBe('');
  for (const m of d.matchAll(/M(\d+),(\d+)h1v1h-1z/g)) {
    const col = Number(m[1]) - 4;
    const row = Number(m[2]) - 4;
    expect(row >= 0 && col >= 0 && row < size && col < size).toBe(true);
    const line = grid[row];
    if (line) line[col] = '1';
  }
  return grid.map((line) => line.join(''));
}

/** BCH(15,5) remainder of the format information (generator x^10+x^8+x^5+x^4+x^2+x+1). */
function bchFormat(data: number): number {
  let v = data << 10;
  for (let bit = 14; bit >= 10; bit--) if ((v >> bit) & 1) v ^= 0x537 << (bit - 10);
  return (data << 10) | v;
}

/** The format information of a matrix, both copies, unmasked: level bits and mask pattern. */
function formatOf(m: string[]) {
  const n = m.length;
  const at = (r: number, c: number) => (m[r]?.[c] === '1' ? 1 : 0);
  // Copy 1, bit 14 to 0: row 8 columns 0-5, 7, 8; then column 8 rows 7, 5-0.
  const one: [number, number][] = [
    [8, 0],
    [8, 1],
    [8, 2],
    [8, 3],
    [8, 4],
    [8, 5],
    [8, 7],
    [8, 8],
    [7, 8],
    [5, 8],
    [4, 8],
    [3, 8],
    [2, 8],
    [1, 8],
    [0, 8],
  ];
  // Copy 2, bit 14 to 0: column 8 rows n-1 to n-7; then row 8 columns n-8 to n-1.
  const two: [number, number][] = [];
  for (let k = 0; k < 7; k++) two.push([n - 1 - k, 8]);
  for (let k = 0; k < 8; k++) two.push([8, n - 8 + k]);
  const read = (cells: [number, number][]) => cells.reduce((v, [r, c]) => (v << 1) | at(r, c), 0);
  const raw1 = read(one);
  const raw2 = read(two);
  const word = raw1 ^ 0b101010000010010;
  const data = word >> 10;
  return {
    same: raw1 === raw2,
    valid: bchFormat(data) === word,
    level: data >> 3,
    mask: data & 7,
    darkModule: at(n - 8, 8) === 1,
  };
}

/** Bytes of each version 1 to 10 in byte mode at level M. */
const CAPACITY_M = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213];

describe('QR', () => {
  const list = vectors as Vector[];

  it('holds at least three independent vectors, one of version 7 or more', () => {
    expect(list.length).toBeGreaterThanOrEqual(3);
    expect(list.some((v) => v.version >= 7)).toBe(true);
  });

  it.each(list.map((v) => [v.value.slice(0, 24), v] as const))(
    'draws the modules of vector %j',
    (_, vector) => {
      const tree = barcodeSvg({ format: 'qr', value: vector.value });
      expect(tree).not.toBeNull();
      const drawn = readQr(tree as SvgNode);
      expect(drawn.length).toBe(17 + 4 * vector.version);
      expect(formatOf(drawn).mask).toBe(vector.mask);
      expect(drawn).toEqual(vector.modules);
    },
  );

  // Two values per version: the most that version holds, and one byte more than the version
  // below holds; some carry multi-byte UTF-8 characters.
  const sized: [number, string][] = [];
  CAPACITY_M.forEach((cap, k) => {
    const version = k + 1;
    const below = k === 0 ? 0 : (CAPACITY_M[k - 1] ?? 0);
    sized.push([version, `${'Q'.repeat(cap - 2)}é`]);
    sized.push([version, `${'x7-'.repeat(80)}`.slice(0, below + 1)]);
  });

  it.each(sized)('version %i: format bits read back say level M (%j)', (version, value) => {
    const tree = barcodeSvg({ format: 'qr', value });
    expect(tree).not.toBeNull();
    const drawn = readQr(tree as SvgNode);
    expect(drawn.length).toBe(17 + 4 * version);
    const f = formatOf(drawn);
    expect(f.same).toBe(true);
    expect(f.valid).toBe(true);
    expect(f.level).toBe(0b00);
    expect(f.darkModule).toBe(true);
  });

  it('refuses a value above version 10, counted in UTF-8 bytes, and an empty value', () => {
    expect(barcodeSvg({ format: 'qr', value: 'a'.repeat(213) })).not.toBeNull();
    expect(barcodeSvg({ format: 'qr', value: 'a'.repeat(214) })).toBeNull();
    expect(barcodeSvg({ format: 'qr', value: 'é'.repeat(106) })).not.toBeNull();
    expect(barcodeSvg({ format: 'qr', value: 'é'.repeat(107) })).toBeNull();
    expect(barcodeSvg({ format: 'qr', value: '' })).toBeNull();
  });

  it('leaves the library global stringToBytes as it was', () => {
    const before = qrcode.stringToBytes;
    barcodeSvg({ format: 'qr', value: 'Grüße, مرحبا' });
    expect(qrcode.stringToBytes).toBe(before);
    expect(qrcode.stringToBytes('é')).toEqual([0xe9]);
  });

  it('draws a quiet zone of four modules and a square of heightMm', () => {
    const tree = barcodeSvg({
      format: 'qr',
      value: 'HELLO',
      heightMm: 30,
    }) as SvgNode;
    expect(tree.attrs.width).toBe('30mm');
    expect(tree.attrs.height).toBe('30mm');
    expect(tree.attrs.viewBox).toBe('0 0 29 29');
    expect(svgToString(tree)).toContain('<title>HELLO</title>');
  });
});
