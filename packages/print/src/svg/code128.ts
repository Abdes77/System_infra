// Code 128 (ISO/IEC 15417), own code: code set B for printable ASCII 32 to 126, code set C for
// runs of digits where that gives fewer symbols; start, data, modulo-103 check, stop; a quiet
// zone of ten modules on each side. The bars are drawn as `rect` nodes in module units.
import type { SvgNode } from '../model.ts';

/**
 * Bar and space widths of symbol values 0 to 106, in modules, bar first. Each of 0 to 105 has
 * six elements over 11 modules; 106 (stop) has seven over 13.
 */
export const CODE128_PATTERNS: readonly string[] = [
  '212222',
  '222122',
  '222221',
  '121223',
  '121322',
  '131222',
  '122213',
  '122312',
  '132212',
  '221213',
  '221312',
  '231212',
  '112232',
  '122132',
  '122231',
  '113222',
  '123122',
  '123221',
  '223211',
  '221132',
  '221231',
  '213212',
  '223112',
  '312131',
  '311222',
  '321122',
  '321221',
  '312212',
  '322112',
  '322211',
  '212123',
  '212321',
  '232121',
  '111323',
  '131123',
  '131321',
  '112313',
  '132113',
  '132311',
  '211313',
  '231113',
  '231311',
  '112133',
  '112331',
  '132131',
  '113123',
  '113321',
  '133121',
  '313121',
  '211331',
  '231131',
  '213113',
  '213311',
  '213131',
  '311123',
  '311321',
  '331121',
  '312113',
  '312311',
  '332111',
  '314111',
  '221411',
  '431111',
  '111224',
  '111422',
  '121124',
  '121421',
  '141122',
  '141221',
  '112214',
  '112412',
  '122114',
  '122411',
  '142112',
  '142211',
  '241211',
  '221114',
  '413111',
  '241112',
  '134111',
  '111242',
  '121142',
  '121241',
  '114212',
  '124112',
  '124211',
  '411212',
  '421112',
  '421211',
  '212141',
  '214121',
  '412121',
  '111143',
  '111341',
  '131141',
  '114113',
  '114311',
  '411113',
  '411311',
  '113141',
  '114131',
  '311141',
  '411131',
  '211412',
  '211214',
  '211232',
  '2331112',
];

export const START_B = 104;
export const START_C = 105;
export const CODE_B = 100;
export const CODE_C = 99;
export const STOP = 106;
export const QUIET_MODULES = 10;
export const MAX_CODE128_CHARS = 80;

/** Millimetres per module of the drawing (a nominal 0.33 mm narrow bar). */
export const MODULE_MM = 0.33;

const isDigit = (c: number) => c >= 48 && c <= 57;

/** The modulo-103 check: the start value plus each data value times its position (from 1). */
export function code128Check(values: readonly number[]): number {
  let sum = values[0] ?? 0;
  for (let i = 1; i < values.length; i++) sum += (values[i] ?? 0) * i;
  return sum % 103;
}

/**
 * The symbol values of `value`: start, data, check and stop, with the fewest symbols over code
 * sets B and C (set B on a tie). Null for an empty value, more than 80 characters or a
 * character outside ASCII 32 to 126.
 */
export function code128Values(value: string): number[] | null {
  const n = value.length;
  if (n === 0 || n > MAX_CODE128_CHARS) return null;
  const codes: number[] = [];
  for (let i = 0; i < n; i++) {
    const c = value.charCodeAt(i);
    if (c < 32 || c > 126) return null;
    codes.push(c);
  }
  const pair = (i: number) => i + 1 < n && isDigit(codes[i] ?? 0) && isDigit(codes[i + 1] ?? 0);
  // Fewest symbols to encode codes[i..] while in set B (costB) or set C (costC).
  const costB = new Array<number>(n + 1).fill(0);
  const costC = new Array<number>(n + 1).fill(0);
  const INF = Number.MAX_SAFE_INTEGER;
  for (let i = n - 1; i >= 0; i--) {
    const inC = pair(i) ? 1 + (costC[i + 2] ?? 0) : INF;
    costB[i] = Math.min(1 + (costB[i + 1] ?? 0), inC === INF ? INF : 1 + inC);
    costC[i] = Math.min(inC, 2 + (costB[i + 1] ?? 0));
  }
  const startInC = pair(0) && (costC[0] ?? INF) < (costB[0] ?? INF);
  const out: number[] = [startInC ? START_C : START_B];
  let set: 'B' | 'C' = startInC ? 'C' : 'B';
  let i = 0;
  while (i < n) {
    if (set === 'B') {
      const viaC = pair(i) ? 2 + (costC[i + 2] ?? 0) : INF;
      if (viaC < 1 + (costB[i + 1] ?? 0)) {
        out.push(CODE_C);
        set = 'C';
        continue;
      }
      out.push((codes[i] ?? 32) - 32);
      i += 1;
    } else {
      if (pair(i) && 1 + (costC[i + 2] ?? 0) <= 2 + (costB[i + 1] ?? 0)) {
        out.push(((codes[i] ?? 48) - 48) * 10 + ((codes[i + 1] ?? 48) - 48));
        i += 2;
        continue;
      }
      out.push(CODE_B);
      set = 'B';
    }
  }
  out.push(code128Check(out), STOP);
  return out;
}

/** A Code 128 symbol as an SVG tree, or null when the value cannot be encoded. */
export function code128Svg(value: string, heightMm = 15): SvgNode | null {
  const values = code128Values(value);
  if (!values) return null;
  const bars: SvgNode[] = [];
  let x = QUIET_MODULES;
  for (const v of values) {
    const widths = CODE128_PATTERNS[v] ?? '';
    for (let k = 0; k < widths.length; k++) {
      const w = Number(widths[k]);
      if (k % 2 === 0)
        bars.push({ tag: 'rect', attrs: { x, y: 0, width: w, height: 1, fill: '#000000' } });
      x += w;
    }
  }
  const total = x + QUIET_MODULES;
  const height = Number.isFinite(heightMm) && heightMm > 0 ? heightMm : 15;
  return {
    tag: 'svg',
    attrs: {
      role: 'img',
      viewBox: `0 0 ${total} 1`,
      width: `${Math.round(total * MODULE_MM * 100) / 100}mm`,
      height: `${height}mm`,
      preserveAspectRatio: 'none',
      'shape-rendering': 'crispEdges',
    },
    children: [
      { tag: 'title', attrs: {}, text: value },
      { tag: 'rect', attrs: { x: 0, y: 0, width: total, height: 1, fill: '#ffffff' } },
      ...bars,
    ],
  };
}
