// The chat's colours, worked out from a company's one colour and the design pack. Pure.
// Text on a filled part is black or white (one of the two always reaches 4.5:1). The edge, which is
// also the focus ring, is the colour itself, or the nearest shade of it that reaches 3:1 against
// every surface behind it. No colour is written here as a text; they are made from numbers.

/** A colour is one number: eight bits each of red, green and blue. */
const WHITE = 0xffffff;
const SHIFTS = [16, 8, 0];
export const toText = (value: number): string => `#${value.toString(16).padStart(6, '0')}`;

/** `#rrggbb` as a number. */
export const parse = (text: string): number => Number(`0x${text.slice(1)}`);

/** One of the three, from 0 to 255, as light. */
const linear = (part: number): number => {
  const c = (part & 255) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

const luminance = (value: number): number =>
  0.2126 * linear(value >> 16) + 0.7152 * linear(value >> 8) + 0.0722 * linear(value);

const mix = (a: number, b: number, part: number): number =>
  SHIFTS.reduce(
    (out, at) =>
      out | (Math.round(((a >> at) & 255) * (1 - part) + ((b >> at) & 255) * part) << at),
    0,
  );

/** Black or white, whichever is further from it; the two are equally far at a luminance of 0.179. */
const against = (value: number): number => (luminance(value) < 0.179 ? WHITE : 0);

/** `behind` is the surface the edge is hardest to see on: the darkest light one, the lightest dark one. */
export function shades(brand: number, behind: number): [text: number, hover: number, edge: number] {
  const text = against(brand);
  // Away from the text, so that it only gets easier to read; a colour already at that end goes back.
  let hover = mix(brand, WHITE - text, 0.12);
  if (hover === brand) hover = mix(brand, text, 0.12);
  const far = luminance(behind) + 0.05;
  let edge = brand;
  for (let part = 1; ; part++) {
    const near = luminance(edge) + 0.05;
    // At least 3:1, whichever of the two is the lighter one.
    if (near >= 3 * far || far >= 3 * near) return [text, hover, edge];
    edge = mix(brand, against(behind), part / 20);
  }
}

/** The main colour of the dark pack, and its other colours that differ from the light ones. The
 * build gives the light ones alone. */
export const DARK_PRIMARY = 0x8fb3de;
/** In the order of `DARK_NAMES`. */
export const DARK = [0xf1f5f9, 0x122033, 0x1b2c44, 0xa9b6c8, 0x243247, 0xf28b82, 0xe0a64f];
export const DARK_NAMES = 'foreground card muted muted-foreground border destructive signal';

/**
 * The rules that set the chat's colours, after its own styles: `colors` are the pack's light values
 * as declarations, `own` the company's colour.
 */
export function themeRules(colors: string, own?: string): string {
  // The build fails on a name the pack does not have, so each of these is there.
  const value = (name: string) => new RegExp(`--${name}:(#\\w+)`).exec(colors)?.[1] as string;
  /** A scheme's main colour: the variables for `.chat`, and the rule of its hover shade. */
  const scheme = (brand: string, behind: number, own = ''): string => {
    const [text, hover, edge] = shades(parse(brand), behind).map(toText);
    return `.chat{${own};--primary:${brand};--primary-foreground:${text};--ring:${edge}}.bubble:hover,.main:hover:enabled{background:${hover}}`;
  };
  let dark = 'color-scheme:dark';
  DARK_NAMES.split(' ').forEach((name, i) => {
    dark += `;--${name}:${toText(DARK[i] as number)}`;
  });
  const light = scheme(own || value('primary'), parse(value('muted')), colors);
  const night = scheme(own || toText(DARK_PRIMARY), DARK[2] as number, dark);
  return `${light}@media (prefers-color-scheme:dark){${night}}`;
}
