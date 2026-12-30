// @vitest-environment node
// The colours worked out from a company's colour: 4,096 of them over the whole space, on a light and
// on a dark screen. The contrast is worked out here again, from the standard, not by the chat's code.
import { describe, expect, it } from 'vitest';
import pack from '../../config/src/design/packs/vanyre.json' with { type: 'json' };
import { DARK, DARK_NAMES, DARK_PRIMARY, parse, shades, themeRules, toText } from '../src/color.ts';
import { COLORS } from './colors.ts';

const light = pack.colors.light as Record<string, string>;
const dark = pack.colors.dark as Record<string, string>;

function luminance(text: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = Number.parseInt(text.slice(at, at + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string): number => {
  const [x, y] = [luminance(a) + 0.05, luminance(b) + 0.05];
  return x > y ? x / y : y / x;
};

/** 16 steps of each of red, green and blue. */
const COLOURS = Array.from(
  { length: 4096 },
  (_, i) =>
    `#${[i >> 8, (i >> 4) & 15, i & 15].map((n) => (n * 17).toString(16).padStart(2, '0')).join('')}`,
);

/** The rules of one scheme: what is set, and the hover shade. */
function read(rules: string) {
  const set = (name: string) => new RegExp(`.*;--${name}:([^;}]+)`).exec(rules)?.[1] ?? '';
  return {
    brand: set('primary'),
    text: set('primary-foreground'),
    ring: set('ring'),
    hover: /\.main:hover:enabled\{background:([^}]+)\}/.exec(rules)?.[1] ?? '',
  };
}

function schemes(own?: string) {
  const [day = '', night = ''] = themeRules(COLORS, own).split(
    '@media (prefers-color-scheme:dark)',
  );
  return [
    { name: 'light', colors: light, ...read(day) },
    { name: 'dark', colors: dark, ...read(night) },
  ];
}

/** What is wrong with the colours of one company colour; nothing when all is well. */
function faults(own?: string): string[] {
  return schemes(own).flatMap(({ name, colors, brand, text, ring, hover }) => {
    const found: string[] = [];
    const say = (what: string) => found.push(`${own} ${name}: ${what}`);
    if (own && brand !== own) say(`the company's colour is ${brand}`);
    if (!['#000000', '#ffffff'].includes(text)) say(`the text is ${text}`);
    if (!(contrast(text, brand) >= 4.5)) say('text on the colour');
    if (!(contrast(text, hover) >= 4.5)) say('text on the hover shade');
    if (hover === brand) say('no hover shade');
    // The edge of the bubble and the buttons, and the focus ring.
    for (const behind of ['card', 'muted', 'background']) {
      if (!(contrast(ring, colors[behind] as string) >= 3)) say(`the edge on ${behind}`);
    }
    // A colour that is seen well enough by itself is its own edge.
    const enough = ['card', 'muted'].every((n) => contrast(brand, colors[n] as string) >= 3);
    if (enough && ring !== brand.toLowerCase()) say('the edge is another colour without need');
    return found;
  });
}

describe('any company colour', () => {
  it('4,096 colours, both schemes: 4.5:1 for text, 3:1 for the edge and the focus ring', () => {
    expect(new Set(COLOURS).size).toBe(4096);
    expect(COLOURS.flatMap(faults)).toEqual([]);
  });

  it('without one, the pack’s main colour of each scheme', () => {
    expect(schemes().map(({ brand }) => brand)).toEqual([light.primary, toText(DARK_PRIMARY)]);
    expect(toText(DARK_PRIMARY)).toBe(dark.primary?.toLowerCase());
    expect(faults()).toEqual([]);
  });

  it('a dark screen takes the pack’s dark colours, number for number', () => {
    const names = DARK_NAMES.split(' ');
    expect(names).toHaveLength(DARK.length);
    const night = themeRules(COLORS).split('@media (prefers-color-scheme:dark)')[1] ?? '';
    expect(night).toContain('color-scheme:dark');
    for (const [i, name] of names.entries()) {
      expect(toText(DARK[i] as number)).toBe(dark[name]?.toLowerCase());
      expect(night).toContain(`;--${name}:${dark[name]?.toLowerCase()}`);
    }
    // What the styles use and the dark pack changes is all among them.
    const used = ['foreground', 'card', 'muted', 'muted-foreground', 'border', 'destructive'];
    for (const name of [...used, 'signal', 'signal-foreground']) {
      if (light[name] !== dark[name]) expect(names).toContain(name);
    }
  });

  it('numbers and texts go into each other', () => {
    expect(parse('#0a7F5c')).toBe(0x0a7f5c);
    expect(toText(0x0a7f5c)).toBe('#0a7f5c');
    expect(shades(0x000000, 0xffffff)).toEqual([0xffffff, 0x1f1f1f, 0x000000]);
  });
});
