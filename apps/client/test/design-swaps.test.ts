// The proof of identity of TDSNS05 (QDSN.5): each hard-coded colour or rem size that moved to a
// design token compiles, under the design pack `default`, to exactly what it compiled to before.
// Each old/new pair is compiled with the helper of `design-tokens.test.ts`; every `var(--x)` is
// read as its value in pack `default` (light and dark), or else as the value of Tailwind's theme;
// colours are compared after converting both to sRGB, lengths after evaluating the spacing calc().
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileStyles, defaultPack, utilityRule } from './design-tokens.test.ts';

const repoRoot = join(import.meta.dirname, '..', '..', '..');

type Rgba = readonly [number, number, number, number];

/** The number of a CSS number or percentage (`50%` is 0.5 when `percent` is 1). */
function amount(text: string, percent = 1): number {
  return text.endsWith('%') ? (Number(text.slice(0, -1)) / 100) * percent : Number(text);
}

function gamma(linear: number): number {
  return linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
}

/** OKLCH to sRGB (Björn Ottosson's OKLab matrices, as CSS Color 4). */
function oklchToSrgb(l: number, c: number, h: number, alpha: number): Rgba {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l3 = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m3 = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s3 = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    gamma(4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3),
    gamma(-1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3),
    gamma(-0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3),
    alpha,
  ];
}

/** The sRGB colour of a CSS colour value, or undefined when the value is not a colour. */
function toSrgb(value: string): Rgba | undefined {
  const text = value.trim();
  const hex = /^#([0-9a-f]{3,8})$/i.exec(text)?.[1];
  if (hex !== undefined) {
    const digits = hex.length <= 4 ? [...hex].map((d) => d + d) : (hex.match(/../g) ?? []);
    const [r = 0, g = 0, b = 0, a = 255] = digits.map((d) => Number.parseInt(d, 16));
    return [r / 255, g / 255, b / 255, a / 255];
  }
  const oklch = /^oklch\(\s*([\d.]+%?)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+%?))?\s*\)$/.exec(
    text,
  );
  if (oklch) {
    const [, l = '0', c = '0', h = '0', a = '1'] = oklch;
    return oklchToSrgb(amount(l), Number(c), Number(h), amount(a));
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+%?))?\s*\)$/.exec(text);
  if (rgb) {
    const [, r = '0', g = '0', b = '0', a = '1'] = rgb;
    return [Number(r) / 255, Number(g) / 255, Number(b) / 255, amount(a)];
  }
  // Mixing with `transparent` in any space keeps the colour and scales its alpha (the mix is
  // premultiplied and transparent is all zeros), which is the only mix the swaps produce.
  const mix = /^color-mix\(in [a-z]+,\s*(.+)\s+([\d.]+%),\s*transparent\)$/.exec(text);
  if (mix) {
    const base = toSrgb(mix[1] ?? '');
    if (base === undefined) return undefined;
    return [base[0], base[1], base[2], base[3] * amount(mix[2] ?? '0')];
  }
  return undefined;
}

/** Replaces each `var(--x)` by its value in `values`, again until none is left. */
function resolve(value: string, values: ReadonlyMap<string, string>): string {
  let out = value;
  for (let round = 0; round < 10 && out.includes('var(--'); round++) {
    out = out.replace(/var\((--[\w-]+)\)/g, (whole, name: string) => values.get(name) ?? whole);
  }
  expect(out, `unresolved variable in ${value}`).not.toContain('var(');
  return out;
}

/** `calc(<n>rem * <m>)` as `<n·m>rem`; any other value unchanged. */
function evaluateLength(value: string): string {
  const calc = /^calc\(([\d.]+)rem \* ([\d.]+)\)$/.exec(value);
  return calc ? `${Number(calc[1]) * Number(calc[2])}rem` : value;
}

/** Each declaration of a rule (the ones inside a nested `@supports` too), by property. */
function declarations(rule: string): Array<[string, string]> {
  return [...rule.matchAll(/^\s*([a-z-]+):\s*([^;{}]+);/gm)].map((m) => [m[1] ?? '', m[2] ?? '']);
}

const swaps = [
  ['text-white', 'text-destructive-foreground'],
  ['bg-black/50', 'bg-overlay'],
  ['min-w-[8rem]', 'min-w-32'],
  ['max-h-[40rem]', 'max-h-160'],
] as const;

describe('the class swaps of TDSNS05 under pack default', async () => {
  const output = await compileStyles(swaps.flat());
  // Tailwind's own theme values (`--color-white`, `--color-black`), then the pack's.
  const theme = new Map<string, string>();
  for (const [, name = '', value = ''] of output.matchAll(/(--[\w-]+):\s*([^;{}]+);/g)) {
    if (!theme.has(name)) theme.set(name, value.trim());
  }

  for (const mode of ['light', 'dark'] as const) {
    const values = new Map(theme);
    values.set('--spacing', (defaultPack as unknown as { spacing: string }).spacing);
    for (const [token, value] of Object.entries(defaultPack.colors[mode])) {
      values.set(`--${token}`, value);
    }

    for (const [before, after] of swaps) {
      it(`${before} equals ${after} (${mode})`, () => {
        const oldRule = utilityRule(output, before);
        const newRule = utilityRule(output, after);
        expect(oldRule, before).toBeDefined();
        expect(newRule, after).toBeDefined();
        const oldDecls = declarations(oldRule ?? '');
        const newDecls = declarations(newRule ?? '');
        expect(newDecls).toHaveLength(1);
        const [property, newValue] = newDecls[0] ?? ['', ''];
        const expected = evaluateLength(resolve(newValue, values));
        expect(oldDecls.length).toBeGreaterThan(0);
        for (const [oldProperty, oldValue] of oldDecls) {
          expect(oldProperty, before).toBe(property);
          const actual = evaluateLength(resolve(oldValue, values));
          const oldColour = toSrgb(actual);
          const newColour = toSrgb(expected);
          if (oldColour === undefined || newColour === undefined) {
            expect(oldColour, `${actual} vs ${expected}`).toBeUndefined();
            expect(actual, before).toBe(expected);
          } else {
            oldColour.forEach((channel, i) => {
              expect(channel, `${before} channel ${i}`).toBeCloseTo(newColour[i] ?? Number.NaN, 3);
            });
          }
        }
      });
    }
  }

  it('compares colours in sRGB', () => {
    expect(toSrgb('#fff')).toEqual([1, 1, 1, 1]);
    const white = toSrgb('oklch(1 0 0)') ?? [];
    for (const channel of white) expect(channel).toBeCloseTo(1, 4);
    const half = toSrgb('color-mix(in oklab, #000 50%, transparent)');
    expect(half).toEqual(toSrgb('oklch(0 0 0 / 50%)'));
    expect(half).toEqual([0, 0, 0, 0.5]);
    expect(toSrgb('oklch(0.5 0 0)')).not.toEqual(toSrgb('#000'));
  });
});

describe('the chart palette', () => {
  const former = ['#2563eb', '#16a34a', '#f59e0b', '#dc2626', '#7c3aed'];
  const palettes = [
    join(repoRoot, 'packages', 'blocks', 'src', 'blocks', 'chart', 'Component.tsx'),
    join(repoRoot, 'packages', 'blocks', 'src', 'blocks', 'calendar', 'entries.ts'),
  ];

  it('is read from the tokens without a fallback', () => {
    for (const file of palettes) {
      const source = readFileSync(file, 'utf8');
      const used = source.match(/var\(--chart-\d[^)]*\)/g) ?? [];
      expect(used, file).toEqual(former.map((_, i) => `var(--chart-${i + 1})`));
    }
  });

  it('resolves under pack default to the former fallback colours', () => {
    for (const mode of ['light', 'dark'] as const) {
      former.forEach((hex, i) => {
        const value = (defaultPack.colors[mode] as Record<string, string>)[`chart-${i + 1}`];
        expect(value, `chart-${i + 1} (${mode})`).toBeDefined();
        expect(toSrgb(value ?? ''), `chart-${i + 1} (${mode})`).toEqual(toSrgb(hex));
      });
    }
  });
});
