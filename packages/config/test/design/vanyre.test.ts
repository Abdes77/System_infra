// The built-in pack `vanyre` (the owner's design, 19 December 2026): it parses, opens light with
// the sidebar, sets only what differs from `default`, and every text/background pair of both of
// its colour sets is readable (WCAG 2 contrast 4.5:1 or more). The formulas are the published
// ones, written here (no colour library): OKLCH → OKLab → linear sRGB (Björn Ottosson's OKLab
// matrices), clamped to [0, 1]; relative luminance 0.2126 R + 0.7152 G + 0.0722 B; ratio
// (L1 + 0.05) / (L2 + 0.05).
import { describe, expect, it } from 'vitest';
import {
  appliedDesign,
  DESIGN_COLOR_TOKENS,
  DESIGN_MODES,
  type DesignColorToken,
  type DesignPack,
  designPack,
  designVariables,
} from '../../src/design/index.ts';
import packJson from '../../src/design/packs/vanyre.json' with { type: 'json' };
import { parseDesignPack } from '../../src/design/schema.ts';

const pack = designPack('vanyre') as DesignPack;
const base = designPack('default') as DesignPack;

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** sRGB transfer function, inverse: a gamma-encoded channel (0..1) as linear light. */
function linearize(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** OKLCH (L 0..1, C, H in degrees) as clamped linear sRGB. */
function oklchToLinearSrgb(L: number, C: number, H: number): [number, number, number] {
  const h = (H * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  return [
    clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** Linear sRGB of an opaque `oklch(L C H)` or `#rrggbb` value; throws on anything else. */
function linearRgb(value: string): [number, number, number] {
  const ok = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(value);
  if (ok) {
    const L = Number(ok[1]) / (ok[2] === '%' ? 100 : 1);
    return oklchToLinearSrgb(L, Number(ok[3]), Number(ok[4]));
  }
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value);
  if (hex) {
    return [hex[1], hex[2], hex[3]].map((h) =>
      linearize(Number.parseInt(h as string, 16) / 255),
    ) as [number, number, number];
  }
  throw new Error(`not an opaque colour: ${value}`);
}

function luminance(value: string): number {
  const [r, g, b] = linearRgb(value);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(x: string, y: string): number {
  const a = luminance(x);
  const b = luminance(y);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const PAIRS: [DesignColorToken, DesignColorToken][] = [
  ['background', 'foreground'],
  ['card', 'card-foreground'],
  ['popover', 'popover-foreground'],
  ['primary', 'primary-foreground'],
  ['secondary', 'secondary-foreground'],
  ['muted', 'muted-foreground'],
  ['background', 'muted-foreground'],
  ['accent', 'accent-foreground'],
  ['destructive', 'destructive-foreground'],
  ['sidebar', 'sidebar-foreground'],
  ['sidebar-primary', 'sidebar-primary-foreground'],
  ['sidebar-accent', 'sidebar-accent-foreground'],
  ['signal', 'signal-foreground'],
];

describe('contrast formulas', () => {
  it('give the known WCAG values', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
    // #767676 on white is the well-known 4.54:1.
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
    // oklch white and black are sRGB white and black.
    expect(contrast('oklch(1 0 0)', 'oklch(0 0 0)')).toBeCloseTo(21, 3);
    expect(contrast('oklch(1 0 0)', '#ffffff')).toBeCloseTo(1, 3);
    expect(() => contrast('oklch(0 0 0 / 50%)', '#ffffff')).toThrow();
  });
});

describe('vanyre', () => {
  it('parses with the schema and is the registry’s pack', () => {
    const parsed = parseDesignPack(packJson);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.pack.key).toBe('vanyre');
    expect(pack).toEqual(packJson);
  });

  describe.each(DESIGN_MODES)('%s', (mode) => {
    it.each(PAIRS)('%s / %s has a contrast of 4.5:1 or more', (bg, fg) => {
      const ratio = contrast(pack.colors[mode][bg], pack.colors[mode][fg]);
      expect(ratio, `${bg}/${fg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    });

    it('sets only what differs from default', () => {
      const variables = designVariables(pack, mode);
      const baseColors = base.colors[mode];
      for (const token of DESIGN_COLOR_TOKENS) {
        const differs = pack.colors[mode][token] !== baseColors[token];
        expect(`--${token}` in variables, token).toBe(differs);
        if (differs) expect(variables[`--${token}`], token).toBe(pack.colors[mode][token]);
      }
      // The other variables too: present exactly when the value differs from default's.
      const others: [string, string, string][] = [
        ['--radius', pack.radius, base.radius],
        ['--spacing', pack.spacing, base.spacing],
        ['--font-sans', pack.fonts.sans, base.fonts.sans],
        ['--font-mono', pack.fonts.mono, base.fonts.mono],
        ['--design-shadow-xs', pack.shadows.xs, base.shadows.xs],
        ['--design-shadow-sm', pack.shadows.sm, base.shadows.sm],
        ['--design-shadow-md', pack.shadows.md, base.shadows.md],
        ['--design-shadow-lg', pack.shadows.lg, base.shadows.lg],
      ];
      for (const [name, value, baseValue] of others) {
        expect(variables[name], name).toBe(value === baseValue ? undefined : value);
      }
      expect(Object.keys(variables).length).toBe(
        DESIGN_COLOR_TOKENS.filter((t) => pack.colors[mode][t] !== baseColors[t]).length +
          others.filter(([, v, b]) => v !== b).length,
      );
    });
  });

  it('opens light with the sidebar, the same density and radius, and its own fonts', () => {
    const applied = appliedDesign(pack);
    expect(applied.key).toBe('vanyre');
    expect(applied.mode).toBe('light');
    expect(applied.layout).toBe('sidebar');
    expect(applied.sidebarVariant).toBe('sidebar');
    expect(applied.variables).toEqual(designVariables(pack, 'light'));
    expect(applied.variables['--radius']).toBeUndefined();
    expect(applied.variables['--spacing']).toBeUndefined();
    expect(applied.variables['--font-sans']).toBe(pack.fonts.sans);
    expect(applied.variables['--font-mono']).toBeUndefined();
    expect(pack.fonts.sans.startsWith('Manrope, Alexandria, ')).toBe(true);
  });

  it('keeps the sidebar dark in both modes', () => {
    for (const mode of DESIGN_MODES) {
      expect(luminance(pack.colors[mode].sidebar), mode).toBeLessThan(0.05);
      expect(pack.colors[mode].sidebar).toBe(pack.colors.light.sidebar);
    }
  });
});
