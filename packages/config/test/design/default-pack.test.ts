// The token snapshot (TDSNS02, QDSN.5): the design pack `default` is today's look. Every colour token
// and the radius of `default.json` equal the `:root` and `.dark` blocks of the UI stylesheet, and
// spacing, fonts and shadows equal Tailwind's own theme as installed (read from its `theme.css`), so
// applying `default` changes nothing on screen.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  appliedDesign,
  DESIGN_COLOR_TOKENS,
  type DesignPack,
  designPack,
} from '../../src/design/index.ts';

const uiDir = new URL('../../../ui/', import.meta.url);
const stylesheet = readFileSync(new URL('src/styles.css', uiDir), 'utf8');
const tailwindTheme = readFileSync(new URL('node_modules/tailwindcss/theme.css', uiDir), 'utf8');
const pack = JSON.parse(
  readFileSync(new URL('../../src/design/packs/default.json', import.meta.url), 'utf8'),
) as DesignPack;
const shadowSizes = ['xs', 'sm', 'md', 'lg'] as const;

/** A CSS value with its line breaks and runs of spaces collapsed to one space. */
function normalise(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** The custom properties declared in a piece of CSS, first declaration wins, comments removed. */
function declarations(css: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[\w-]+)\s*:\s*([^;{}]+);/g)) {
    const [, name, value] = m;
    if (name && value !== undefined && !out.has(name)) out.set(name, normalise(value));
  }
  return out;
}

/** The body of the one top-level rule of the stylesheet whose selector is exactly `selector`. */
function block(selector: string): Map<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const found = [...stylesheet.matchAll(new RegExp(`^${escaped}\\s*\\{([^}]*)\\}`, 'gm'))];
  expect(found, `${selector} blocks in styles.css`).toHaveLength(1);
  return declarations(found[0]?.[1] ?? '');
}

const root = block(':root');
const dark = block('.dark');
const theme = declarations(tailwindTheme);

describe('pack default equals the stylesheet', () => {
  it('is the pack the registry returns', () => {
    expect(designPack('default')).toEqual(pack);
  });

  it('has every light colour token in :root with the same value', () => {
    for (const token of DESIGN_COLOR_TOKENS) {
      expect(root.get(`--${token}`), `--${token} in :root`).toBe(
        normalise(pack.colors.light[token]),
      );
    }
  });

  it('has every dark colour token in .dark with the same value', () => {
    for (const token of DESIGN_COLOR_TOKENS) {
      expect(dark.get(`--${token}`), `--${token} in .dark`).toBe(
        normalise(pack.colors.dark[token]),
      );
    }
  });

  it('has the radius in :root', () => {
    expect(root.get('--radius')).toBe(normalise(pack.radius));
  });

  it('has the shadow variables in :root with the pack values', () => {
    for (const size of shadowSizes) {
      expect(root.get(`--design-shadow-${size}`), `--design-shadow-${size}`).toBe(
        normalise(pack.shadows[size]),
      );
    }
  });

  it('declares nothing in :root and .dark that the pack does not hold', () => {
    const colours = DESIGN_COLOR_TOKENS.map((token) => `--${token}`);
    const shadows = shadowSizes.map((size) => `--design-shadow-${size}`);
    expect([...root.keys()].sort()).toEqual([...colours, '--radius', ...shadows].sort());
    expect([...dark.keys()].sort()).toEqual([...colours].sort());
  });
});

describe('pack default equals the installed Tailwind theme', () => {
  it('has the spacing unit of theme.css', () => {
    expect(theme.get('--spacing')).toBeDefined();
    expect(normalise(pack.spacing)).toBe(theme.get('--spacing'));
  });

  it('has the sans and mono fonts of theme.css', () => {
    expect(theme.get('--font-sans')).toBeDefined();
    expect(theme.get('--font-mono')).toBeDefined();
    expect(normalise(pack.fonts.sans)).toBe(theme.get('--font-sans'));
    expect(normalise(pack.fonts.mono)).toBe(theme.get('--font-mono'));
  });

  it('has the shadows of theme.css', () => {
    for (const size of shadowSizes) {
      expect(theme.get(`--shadow-${size}`), `--shadow-${size} in theme.css`).toBeDefined();
      expect(normalise(pack.shadows[size]), `shadows.${size}`).toBe(theme.get(`--shadow-${size}`));
    }
  });
});

describe('appliedDesign(default)', () => {
  it('adds no variable in either mode', () => {
    expect(appliedDesign(pack)).toMatchInlineSnapshot(`
      {
        "key": "default",
        "layout": "sidebar",
        "mode": "light",
        "sidebarVariant": "sidebar",
        "variables": {},
      }
    `);
    expect(appliedDesign(pack, 'dark').variables).toEqual({});
  });
});
