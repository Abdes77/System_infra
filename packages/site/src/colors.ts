// The colours of a site from one or two colours of a business, by arithmetic alone: every pair in
// `SITE_COLOR_PAIRS` can be read, whatever the seed. The seed is foreign data (read from old
// websites). Contrast and relative luminance are the published WCAG 2 and sRGB formulas.
import type { SiteColorRole, SiteColors } from './doc.ts';

interface ColorPair {
  readonly front: SiteColorRole;
  readonly back: SiteColorRole;
  readonly min: 4.5 | 3;
}

const onGrounds = (front: SiteColorRole, min: 4.5 | 3): ColorPair[] => [
  { front, back: 'page', min },
  { front, back: 'surface', min },
];

/**
 * The only combinations a page ever uses; a pair counts in both directions. On `main` and `accent`
 * as background the focus ring is `onMain` and `onAccent`, never `focus`.
 */
export const SITE_COLOR_PAIRS: readonly ColorPair[] = [
  ...onGrounds('text', 4.5),
  ...onGrounds('muted', 4.5),
  ...onGrounds('link', 4.5),
  { front: 'onMain', back: 'main', min: 4.5 },
  { front: 'onAccent', back: 'accent', min: 4.5 },
  ...onGrounds('line', 3),
  ...onGrounds('focus', 3),
];

type Rgb = readonly [number, number, number]; // 0 to 255
interface Hsl {
  readonly h: number; // degrees
  readonly s: number; // 0 to 1
  readonly l: number; // 0 to 1
}

const HEX = /^#[0-9a-f]{6}$/i;
const SEED = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}(?:[0-9a-f]{2})?)$/i;

const rgbOf = (hex: string): Rgb => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];

/** The relative luminance of `#rrggbb`. */
function luminance(hex: string): number {
  const [r, g, b] = rgbOf(hex).map((value) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const isHex = (value: unknown): value is string =>
  typeof value === 'string' && value.length === 7 && HEX.test(value);

/** The WCAG 2 contrast of two `#rrggbb` colours, 1 to 21; 1 when one cannot be read. */
export function contrast(a: string, b: string): number {
  if (!isHex(a) || !isHex(b)) return 1;
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

/** The pairs of `SITE_COLOR_PAIRS` that `colors` does not reach, with what they have. */
export function weakPairs(
  colors: SiteColors,
): readonly { front: SiteColorRole; back: SiteColorRole; ratio: number; min: number }[] {
  return SITE_COLOR_PAIRS.flatMap(({ front, back, min }) => {
    const ratio = contrast(colors[front], colors[back]);
    return ratio < min ? [{ front, back, ratio, min }] : [];
  });
}

/** A colour of a seed as `#rrggbb` in lower case, or null when it is none. */
function seedColor(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text.length > 9 || !SEED.test(text)) return null;
  const hex = text.toLowerCase();
  if (hex.length === 4) return `#${[...hex.slice(1)].map((c) => c + c).join('')}`;
  return hex.slice(0, 7);
}

function hslOf(hex: string): Hsl {
  const [r, g, b] = rgbOf(hex).map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const sector =
    max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: sector * 60, s: d / (1 - Math.abs(2 * l - 1)), l };
}

/** `#rrggbb`, rounded to eight bits a channel. Each channel rises with `l`. */
function hexOf({ h, s, l }: Hsl): string {
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number): string => {
    const k = (n + h / 30) % 12;
    const value = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(Math.min(1, Math.max(0, value)) * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

/**
 * `start` when it has `min` against every ground, else the colour of the same hue and saturation
 * nearest to it that has, found by halving the lightness between `start` and black (on light
 * grounds) or white (on dark ones). That end always has it, and the answer is always a colour that
 * was judged as written.
 */
function readable(
  start: string,
  tone: Hsl,
  dark: boolean,
  grounds: readonly string[],
  min: number,
): string {
  const holds = (hex: string): boolean => grounds.every((ground) => contrast(hex, ground) >= min);
  if (holds(start)) return start;
  let failing = tone.l;
  let passing = dark ? 1 : 0;
  let found = hexOf({ ...tone, l: passing });
  for (let step = 0; step < 20; step += 1) {
    const middle = (failing + passing) / 2;
    const candidate = hexOf({ ...tone, l: middle });
    if (holds(candidate)) {
      passing = middle;
      found = candidate;
    } else {
      failing = middle;
    }
  }
  return found;
}

const NEUTRAL_BLUE = '#2f5fb3';
const ACCENT_TURN = 150; // degrees of hue from `main`
const TINT = 0.16; // the most saturation a grey takes from `main`

/** White or black on `ground`: the better of the two always has at least 4.58. */
const onColor = (ground: string): string =>
  contrast('#ffffff', ground) >= contrast('#000000', ground) ? '#ffffff' : '#000000';

/** The full set of colours of a site. The same seed gives the same set. */
export function designFrom(seed: {
  main: string | null;
  accent: string | null;
  dark: boolean;
}): SiteColors {
  const dark = seed.dark === true;
  const main = seedColor(seed.main) ?? NEUTRAL_BLUE;
  const brand = hslOf(main);
  const accent = seedColor(seed.accent) ?? hexOf({ ...brand, h: (brand.h + ACCENT_TURN) % 360 });

  const grey = (l: number): Hsl => ({ h: brand.h, s: Math.min(brand.s, TINT), l });
  const page = hexOf(grey(dark ? 0.08 : 0.99));
  const surface = hexOf(grey(dark ? 0.13 : 0.955));
  const grounds = [page, surface];
  const greyOn = (l: number, min: number): string =>
    readable(hexOf(grey(l)), grey(l), dark, grounds, min);

  return {
    page,
    surface,
    text: greyOn(dark ? 0.95 : 0.11, 4.5),
    muted: greyOn(dark ? 0.72 : 0.38, 4.5),
    line: greyOn(dark ? 0.5 : 0.52, 3),
    main,
    onMain: onColor(main),
    accent,
    onAccent: onColor(accent),
    link: readable(main, brand, dark, grounds, 4.5),
    focus: readable(main, brand, dark, grounds, 3),
  };
}
