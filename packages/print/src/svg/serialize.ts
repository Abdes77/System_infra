// The only way an `SvgNode` becomes text (design part 10, section 4.1), and part of the escaping
// wall of the HTML builder: tags only from the `SvgNode` union, attributes only from a fixed
// allow-list, values checked by kind, every kept value and text escaped. Nothing here throws:
// what is not allowed is dropped silently. The output holds no `xmlns`, `href`, `style`, event
// handler or address; an inline `<svg>` in HTML needs none of them.
import { PRINT_LIMITS, type SvgNode } from '../model.ts';

/** The elements a drawing may hold; `Svg.tsx` of `@erp/blocks` draws by the same two lists. */
export const SVG_TAGS: ReadonlySet<string> = new Set<SvgNode['tag']>([
  'svg',
  'g',
  'rect',
  'line',
  'polyline',
  'path',
  'circle',
  'text',
  'title',
]);

/** Attributes whose value is a length or a number. */
const NUMERIC = new Set([
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'width',
  'height',
  'stroke-width',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
  'font-size',
]);
/** Attributes whose value is a colour. */
const COLOUR = new Set(['fill', 'stroke']);
/** Attributes whose value is a list of numbers and path letters. */
const GEOMETRY = new Set(['d', 'points', 'viewBox']);
/** Attributes whose value is free text, checked against the address and style patterns. */
const PLAIN = new Set([
  'stroke-dasharray',
  'stroke-linecap',
  'stroke-linejoin',
  'text-anchor',
  'dominant-baseline',
  'font-weight',
  'role',
  'aria-label',
  'preserveAspectRatio',
  'shape-rendering',
]);
const TRANSFORM = 'transform';
/** The attributes a drawing may hold. */
export const SVG_ATTRIBUTES: ReadonlySet<string> = new Set([
  ...NUMERIC,
  ...COLOUR,
  ...GEOMETRY,
  ...PLAIN,
  TRANSFORM,
]);

const NUMBER_TEXT = /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?:%|mm|cm|in|pt|px|em)?$/i;
const HEX = /^#[0-9a-f]{6}$/i;
const CHART_VAR = /^var\(--chart-[1-9], #[0-9a-f]{6}\)$/i;
const GEOMETRY_TEXT = /^[0-9eE.,+\-\s MmLlHhVvCcSsQqTtAaZz]*$/;
const NUM = '-?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?';
const TRANSFORM_TEXT = new RegExp(
  `^\\s*(?:(?:translate|rotate|scale)\\(\\s*${NUM}(?:\\s*[,\\s]\\s*${NUM})*\\s*\\)\\s*)+$`,
  'i',
);
/** A value that could load something: `url(`, a scheme (`javascript:`), `expression(`, `@import`. */
const LOADS = /url\(|[a-z][a-z0-9+.-]*:|expression\(|@import/i;

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** A C0 control character or DEL, other than tab, line feed and carriage return. */
const isControl = (code: number) =>
  (code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127;

/** A UTF-16 surrogate that is not part of a pair (iterating a string yields it on its own). */
const isLoneSurrogate = (ch: string) =>
  ch.length === 1 && ch.charCodeAt(0) >= 0xd800 && ch.charCodeAt(0) <= 0xdfff;

function withoutControls(text: string): string {
  let out = '';
  for (const ch of text) if (!isControl(ch.charCodeAt(0)) && !isLoneSurrogate(ch)) out += ch;
  return out;
}

/**
 * Escapes `&`, `<`, `>`, `"` and `'`, and leaves out control characters other than tab and line
 * ends, and lone surrogates (they are not text and would reach the document as U+FFFD or worse).
 */
function escapeSvg(text: string): string {
  return withoutControls(text).replace(/[&<>"']/g, (c) => ESCAPES[c] ?? '');
}

/** Rounds a finite number to three decimals and writes it without exponent noise. */
function numberText(n: number): string {
  const rounded = Math.round(n * 1000) / 1000;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/** The text of an allowed attribute value, or null when the value is dropped. */
function checkedValue(name: string, raw: unknown): string | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    if (COLOUR.has(name) || name === TRANSFORM) return null;
    return numberText(raw);
  }
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (NUMERIC.has(name)) return NUMBER_TEXT.test(value) ? value : null;
  if (COLOUR.has(name)) {
    return HEX.test(value) || CHART_VAR.test(value) || value === 'none' || value === 'currentColor'
      ? value
      : null;
  }
  if (GEOMETRY.has(name)) return GEOMETRY_TEXT.test(value) ? value : null;
  if (name === TRANSFORM) return TRANSFORM_TEXT.test(value) ? value : null;
  // Whitespace, control characters and backslashes are taken out before the pattern is tried,
  // so `u r l(`, `java\tscript:` and CSS escapes do not slip past it.
  const squeezed = withoutControls(value).replace(/[\s\\]/g, '');
  return LOADS.test(squeezed) ? null : value;
}

function attrsText(attrs: unknown): string {
  if (!attrs || typeof attrs !== 'object') return '';
  let out = '';
  for (const [name, raw] of Object.entries(attrs as Record<string, unknown>)) {
    if (!SVG_ATTRIBUTES.has(name)) continue;
    const value = checkedValue(name, raw);
    if (value !== null) out += ` ${name}="${escapeSvg(value)}"`;
  }
  return out;
}

/**
 * Writes an `SvgNode` tree as SVG markup for inline use in HTML. Tags outside the `SvgNode`
 * union are dropped with their children; so are nodes deeper than `PRINT_LIMITS.depth` and
 * nodes beyond `PRINT_LIMITS.nodes`, which also ends a tree that refers to itself.
 */
export function svgToString(node: SvgNode): string {
  let budget: number = PRINT_LIMITS.nodes;
  const write = (n: unknown, depth: number): string => {
    if (!n || typeof n !== 'object') return '';
    const { tag, attrs, children, text } = n as Partial<SvgNode>;
    if (typeof tag !== 'string' || !SVG_TAGS.has(tag)) return '';
    if (depth > PRINT_LIMITS.depth || budget <= 0) return '';
    budget -= 1;
    let inner = typeof text === 'string' ? escapeSvg(text) : '';
    if (Array.isArray(children)) for (const child of children) inner += write(child, depth + 1);
    return `<${tag}${attrsText(attrs)}>${inner}</${tag}>`;
  };
  return write(node, 1);
}
