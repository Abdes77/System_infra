// The schema of a design pack (TDSNS01, QDSN.1): a valid pack parses; every refusal has its code;
// no value outside the closed grammar reaches the page.
import { describe, expect, it } from 'vitest';
import { DESIGN_COLOR_TOKENS } from '../../src/design/index.ts';
import {
  isDesignColor,
  isDesignFontList,
  isDesignRadius,
  isDesignShadow,
  isDesignSpacing,
  parseDesignPack,
} from '../../src/design/schema.ts';
import { packWith, validPack } from './fixtures.ts';

function codes(value: unknown) {
  const result = parseDesignPack(value);
  expect(result.ok).toBe(false);
  return result.ok ? [] : result.issues;
}

describe('parseDesignPack', () => {
  it('parses a valid pack', () => {
    const result = parseDesignPack(validPack());
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.pack.key).toBe('fixture');
  });

  it('parses a pack with a sidebar variant', () => {
    expect(parseDesignPack(packWith((p) => (p.components = { sidebar: 'inset' }))).ok).toBe(true);
  });

  it('refuses an unknown top-level key', () => {
    expect(codes(packWith((p) => (p.css = 'body{}')))).toEqual([
      { path: 'css', code: 'unknown_key' },
    ]);
  });

  it('refuses unknown keys at every level', () => {
    expect(codes(packWith((p) => (p.colors.light.extra = '#fff')))).toEqual([
      { path: 'colors.light.extra', code: 'unknown_key' },
    ]);
    expect(codes(packWith((p) => ((p.fonts as Record<string, string>).serif = 'Georgia')))).toEqual(
      [{ path: 'fonts.serif', code: 'unknown_key' }],
    );
    expect(codes(packWith((p) => (p.components = { button: 'pill' })))).toEqual([
      { path: 'components.button', code: 'unknown_key' },
    ]);
  });

  it('refuses a bad colour', () => {
    expect(codes(packWith((p) => (p.colors.light.primary = 'red')))).toEqual([
      { path: 'colors.light.primary', code: 'bad_color' },
    ]);
  });

  it('refuses a colour token that is not a string as a bad colour', () => {
    for (const bad of [5, null, { r: 0 }]) {
      expect(codes(packWith((p) => (p.colors.light.primary = bad)))).toEqual([
        { path: 'colors.light.primary', code: 'bad_color' },
      ]);
    }
  });

  it.each([
    'oklch(1 0 0); background:url(x)',
    'var(--x)',
    'red',
    'expression(1)',
    'url(x)',
    '#fff;}',
    '@import "x"',
    'oklch(1 0 0) }',
  ])('refuses the injection %s as a colour', (attempt) => {
    expect(codes(packWith((p) => (p.colors.dark.background = attempt)))).toEqual([
      { path: 'colors.dark.background', code: 'bad_color' },
    ]);
  });

  it('refuses a missing token in light and in dark', () => {
    expect(codes(packWith((p) => delete p.colors.light.ring))).toEqual([
      { path: 'colors.light.ring', code: 'missing_token' },
    ]);
    expect(codes(packWith((p) => delete p.colors.dark['chart-3']))).toEqual([
      { path: 'colors.dark.chart-3', code: 'missing_token' },
    ]);
  });

  it('refuses an unknown layout and sidebar variant', () => {
    expect(codes(packWith((p) => (p.layout = 'grid')))).toEqual([
      { path: 'layout', code: 'unknown_variant' },
    ]);
    expect(codes(packWith((p) => (p.components = { sidebar: 'drawer' })))).toEqual([
      { path: 'components.sidebar', code: 'unknown_variant' },
    ]);
  });

  it('refuses schema 2 and a missing version', () => {
    expect(codes(packWith((p) => (p.schema = 2)))).toEqual([
      { path: 'schema', code: 'bad_version' },
    ]);
    expect(codes(packWith((p) => delete p.schema))).toEqual([
      { path: 'schema', code: 'bad_version' },
    ]);
  });

  it('refuses bad values', () => {
    expect(codes(packWith((p) => (p.radius = '3rem')))).toEqual([
      { path: 'radius', code: 'bad_value' },
    ]);
    expect(codes(packWith((p) => (p.spacing = '1rem')))).toEqual([
      { path: 'spacing', code: 'bad_value' },
    ]);
    expect(codes(packWith((p) => (p.key = 'Bad Key')))).toContainEqual({
      path: 'key',
      code: 'bad_value',
    });
    expect(codes(packWith((p) => (p.nameKey = 'common:other')))).toEqual([
      { path: 'nameKey', code: 'bad_value' },
    ]);
    expect(codes(packWith((p) => (p.appearance = 'sepia')))).toEqual([
      { path: 'appearance', code: 'bad_value' },
    ]);
    expect(codes(packWith((p) => (p.radius = 4)))).toEqual([{ path: 'radius', code: 'bad_value' }]);
  });

  it('refuses a } in a font and other font injections', () => {
    for (const sans of [
      'Inter }',
      'Inter; color: red',
      'url(x)',
      'var(--x)',
      '"Inter',
      'a,,b',
      '',
    ]) {
      expect(codes(packWith((p) => ((p.fonts as Record<string, string>).sans = sans)))).toEqual([
        { path: 'fonts.sans', code: 'bad_value' },
      ]);
    }
  });

  it('refuses a bad shadow', () => {
    expect(
      codes(packWith((p) => ((p.shadows as Record<string, string>).md = '0 1px red'))),
    ).toEqual([{ path: 'shadows.md', code: 'bad_value' }]);
  });

  it('refuses a missing field and a value that is not an object', () => {
    expect(codes(packWith((p) => delete p.fonts))).toEqual([
      { path: 'fonts', code: 'missing_key' },
    ]);
    expect(codes('pack')).toEqual([{ path: '', code: 'bad_value' }]);
  });

  it('requires every colour token in both sets', () => {
    expect(Object.keys(validPack().colors as object)).toEqual(['light', 'dark']);
    const issues = codes(packWith((p) => (p.colors.dark = {})));
    expect(issues).toHaveLength(DESIGN_COLOR_TOKENS.length);
    expect(issues.every((i) => i.code === 'missing_token')).toBe(true);
  });
});

describe('value grammar', () => {
  it('accepts the colour forms', () => {
    for (const c of [
      '#fff',
      '#2563eb',
      '#2563eb80',
      'oklch(1 0 0)',
      'oklch(0.5 0.1 120 / 50%)',
      'oklch(97% 0.013 17.38)',
      'rgb(0 0 0)',
      'rgb(0 0 0 / 0.05)',
      'rgb(12 34 56 / 10%)',
    ]) {
      expect(isDesignColor(c), c).toBe(true);
    }
  });

  it('refuses everything else as a colour', () => {
    for (const c of [
      '#ff',
      '#fffff',
      'oklch(1 0)',
      'oklch(1, 0, 0)',
      'rgb(0,0,0)',
      'rgba(0 0 0)',
      'hsl(0 0% 0%)',
      'transparent',
      'currentColor',
      ' #fff',
      'OKLCH(1 0 0)',
      'oklch(1 0 0 / 1) url(x)',
    ]) {
      expect(isDesignColor(c), c).toBe(false);
    }
  });

  it('bounds radius and spacing', () => {
    expect(['0', '0.625rem', '2rem', '32px', '0px'].every(isDesignRadius)).toBe(true);
    expect(['2.1rem', '33px', '-1px', '1em', '1', ''].some(isDesignRadius)).toBe(false);
    expect(['0.125rem', '0.5rem', '0.25rem', '2px', '8px'].every(isDesignSpacing)).toBe(true);
    expect(['0.1rem', '0.6rem', '1px', '9px', '0', '4'].some(isDesignSpacing)).toBe(false);
  });

  it('checks font lists', () => {
    expect(isDesignFontList('Inter, "Noto Sans", sans-serif')).toBe(true);
    expect(isDesignFontList(Array.from({ length: 17 }, () => 'a').join(', '))).toBe(false);
    expect(isDesignFontList(`"${'a'.repeat(300)}"`)).toBe(false);
  });

  it('checks shadows', () => {
    expect(isDesignShadow('none')).toBe(true);
    expect(isDesignShadow('0 1px 2px 0 rgb(0 0 0 / 0.05)')).toBe(true);
    expect(isDesignShadow('-1px -2px #000')).toBe(true);
    expect(isDesignShadow('0 1px -2px #000')).toBe(false); // blur is never negative
    expect(isDesignShadow('inset 0 1px #000')).toBe(false);
    expect(isDesignShadow('0 1px 2px 3px 4px #000')).toBe(false);
    expect(isDesignShadow(Array.from({ length: 5 }, () => '0 1px #000').join(', '))).toBe(false);
    expect(isDesignShadow('0 1px var(--x)')).toBe(false);
  });
});
