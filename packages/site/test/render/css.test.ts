// @vitest-environment node
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createSiteCss } from '../../src/css.ts';
import { EXAMPLE_SITES } from '../../src/examples/index.ts';
import {
  contrast,
  designFrom,
  PARTS,
  SITE_COLOR_PAIRS,
  SITE_COLOR_ROLES,
  SITE_FONTS,
  type SiteDesign,
  siteCss,
  weakPairs,
} from '../../src/index.ts';
import { PAGE_PARTS } from '../support/test-parts.tsx';

const repo = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const design = (change: object = {}): SiteDesign => ({
  colors: designFrom({ main: '#8a3b12', accent: null, dark: false }),
  radius: 'small',
  font: 'system',
  density: 'normal',
  header: 'bar',
  ...change,
});
const defaults = designFrom({ main: null, accent: null, dark: false });

type Rule = { selector: string; values: Map<string, string> };
/** Every rule, those inside `@media` too, with its declarations. */
function rules(css: string): Rule[] {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selector: (m[1] as string).trim(),
    values: new Map(
      (m[2] as string)
        .split(';')
        .filter(Boolean)
        .map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()]),
    ),
  }));
}
const rule = (css: string, selector: string): Map<string, string> => {
  const found = rules(css).find((r) => r.selector === selector);
  if (!found) throw new Error(`no rule ${selector}`);
  return found.values;
};

const three: [string, SiteDesign][] = EXAMPLE_SITES.map(({ key, doc }) => [key, doc.design]);

describe.each(three)('the style sheet of %s', (_key, given) => {
  const css = siteCss(given);
  const outside = css.replace(/:root\{[^}]*\}/, '');

  it('has its variables on :root', () => {
    const root = rule(css, ':root');
    for (const role of SITE_COLOR_ROLES) expect(root.get(`--${role}`)).toBe(given.colors[role]);
    for (const name of ['--radius', '--space', '--font']) expect(root.get(name)).toBeTruthy();
  });

  it('has no colour outside :root', () => {
    expect(outside).not.toMatch(/#[0-9a-f]{3}|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i);
    for (const { selector, values } of rules(outside)) {
      for (const [name, value] of values) {
        if (/color$/.test(name) || name === 'background') {
          expect([selector, name, value]).toEqual([
            selector,
            name,
            expect.stringMatching(/^var\(--[a-zA-Z]+\)$/),
          ]);
        } else if (/^(?:border|outline)(?:-(?:block|inline)-(?:start|end))?$/.test(name)) {
          expect(value).toMatch(/^\dpx solid var\(--[a-zA-Z]+\)$/);
        } else if (/shadow|fill|stroke|image/.test(name)) {
          throw new Error(`${selector} has ${name}`);
        }
      }
    }
  });

  it('names variables that exist', () => {
    const known = new Set(rule(css, ':root').keys());
    for (const [, name] of css.matchAll(/var\((--[a-zA-Z]+)/g)) expect(known).toContain(name);
  });

  it('puts a text only on a background it can be read on', () => {
    const inArea: Record<string, string> = { '--anchor': '--link', '--edge': '--line' };
    const role = (value: string | undefined) => {
      const name = value?.slice('var('.length, -1) ?? '';
      return (inArea[name] ?? name).slice(2);
    };
    let pairs = 0;
    for (const { selector, values } of rules(outside)) {
      const back = values.get('background');
      const front = values.get('color');
      if (!back || !front) continue;
      pairs++;
      expect([selector, role(front), role(back)]).toSatisfy(([, a, b]: string[]) =>
        SITE_COLOR_PAIRS.some(
          (p) =>
            p.min === 4.5 && ((p.front === a && p.back === b) || (p.front === b && p.back === a)),
        ),
      );
    }
    expect(pairs).toBeGreaterThan(5);
  });

  it('has no physical direction, no import and no address but the fonts', () => {
    expect(outside).not.toMatch(
      /(?<![\w-])(?:left|right|top|bottom)\b|-(?:left|right|top|bottom)\b/,
    );
    for (const { selector, values } of rules(outside)) {
      for (const [name, value] of values) {
        expect([selector, name]).not.toEqual([
          selector,
          expect.stringMatching(/^(?:width|height)$/),
        ]);
        // Four values would name the sides one by one; up to three are the same on both.
        if (/^(?:margin|padding|inset|border-radius)$/.test(name)) {
          expect([selector, value.split(' ').length]).toSatisfy(([, n]: [string, number]) => n < 4);
        }
      }
    }
    expect(css).not.toMatch(/@import|expression|javascript|<|\\/i);
    const addresses = [...css.matchAll(/url\(([^)]*)\)/g)].map((m) => m[1]);
    const fonts = SITE_FONTS.map(({ file }) => `"${file}"`);
    for (const address of addresses) expect(fonts).toContain(address);
  });
});

describe('a design', () => {
  it('chooses its fonts, and only those are named', () => {
    const fonts = (font: string) => {
      const css = siteCss(design({ font }));
      return {
        faces: [...css.matchAll(/@font-face\{font-family:(\w+)/g)].map((m) => m[1]).sort(),
        family: rule(css, ':root').get('--font')?.split(',').slice(0, 3),
        css,
      };
    };
    expect(fonts('system')).toMatchObject({ faces: [] });
    expect(fonts('manrope')).toMatchObject({ faces: ['Manrope'] });
    expect(fonts('manrope').family?.slice(0, 2)).toEqual(['Manrope', 'system-ui']);
    expect(fonts('alexandria')).toMatchObject({
      faces: ['Alexandria', 'Manrope'],
      family: ['Alexandria', 'Manrope', 'system-ui'],
    });
    const { css } = fonts('alexandria');
    expect(css.match(/font-display:swap/g)).toHaveLength(2);
    expect(css.match(/unicode-range:U\+0600-06FF/g)).toHaveLength(1);
    for (const { file, source } of SITE_FONTS) {
      expect(css).toContain(`url("${file}")`);
      expect(existsSync(join(repo, source))).toBe(true);
    }
  });

  it('changes radius, spacing and header', () => {
    const base = siteCss(design());
    expect(siteCss(design())).toBe(base);
    for (const change of [{ radius: 'none' }, { density: 'airy' }, { header: 'center' }]) {
      expect(siteCss(design(change))).not.toBe(base);
    }
    const dark = design({ colors: designFrom({ main: null, accent: null, dark: true }) });
    expect(rule(siteCss(dark), ':root').get('color-scheme')).toBe('dark');
    expect(rule(base, ':root').get('color-scheme')).toBe('light');
  });

  it('gives the default for a value that is none', () => {
    const attack = 'red;}body{background:url(//a.example.com)';
    const main = designFrom({ main: null, accent: null, dark: false }).main;
    for (const bad of [attack, '#8A3B12', '#8a3b12\n', '#fff', 'red', null, 7, ['#8a3b12'], {}]) {
      const css = siteCss(design({ colors: { ...design().colors, main: bad } }));
      expect(rule(css, ':root').get('--main')).toBe(main);
      expect(css).not.toContain('example.com');
    }
    const plain = siteCss(design());
    for (const bad of [attack, 'constructor', '__proto__', null, 7, ['none']]) {
      const names = { radius: bad, font: bad, density: bad, header: bad };
      expect(siteCss(design(names))).toBe(plain);
    }
  });

  it('that is broken can still be read', () => {
    const colors = designFrom({ main: '#f2a541', accent: null, dark: true });
    for (const role of SITE_COLOR_ROLES) {
      const root = rule(siteCss(design({ colors: { ...colors, [role]: 'x' } })), ':root');
      const shown = Object.fromEntries(SITE_COLOR_ROLES.map((r) => [r, root.get(`--${r}`)]));
      expect(weakPairs(shown as SiteDesign['colors'])).toEqual([]);
      expect(contrast(shown.text ?? '', shown.page ?? '')).toBeGreaterThan(4.5);
      expect(shown[role]).toBe(defaults[role]);
    }
    for (const broken of [null, undefined, 1, [], {}, { colors: null }, { colors: [] }]) {
      const root = rule(siteCss(broken as unknown as SiteDesign), ':root');
      for (const role of SITE_COLOR_ROLES) expect(root.get(`--${role}`)).toBe(defaults[role]);
    }
  });
});

describe('the base', () => {
  const css = siteCss(design());

  it('has a focus ring that is seen on every ground', () => {
    expect(rule(css, ':focus-visible').get('outline')).toBe('3px solid var(--ring)');
    expect(rule(css, ':root').get('--ring')).toBe('var(--focus)');
    expect(rule(css, '.on-surface').get('--ring')).toBe('var(--focus)');
    expect(rule(css, '.on-main').get('--ring')).toBe('var(--onMain)');
    expect(rule(css, '.on-accent').get('--ring')).toBe('var(--onAccent)');
    expect(css).not.toMatch(/outline:(?:0|none)/);
  });

  it('shows exactly one of the two menus', () => {
    const [narrow, wide] = css.split('@media (min-width:48rem){') as [string, string];
    expect(rule(narrow, '.menu-wide').get('display')).toBe('none');
    expect(rules(narrow).some((r) => r.selector === '.menu-narrow')).toBe(false);
    expect(rule(wide, '.menu-wide').get('display')).toBe('flex');
    expect(rule(wide, '.menu-narrow').get('display')).toBe('none');
  });

  it('has targets of 44 px and respects reduced motion', () => {
    for (const target of ['.links a', '.site-name', '.menu-narrow summary', '.action', '.skip']) {
      expect(rule(css, target).get('min-block-size')).toBe('44px');
    }
    expect(css).toContain('@media (prefers-reduced-motion:reduce)');
  });

  it.each(PARTS.map((part) => [part.key, part.css ?? '']))(
    'is not touched by the CSS of %s, which names its own sections alone',
    (key, ofPart) => {
      for (const { selector } of rules(ofPart)) {
        for (const one of selector.split(/,(?![^(]*\))/)) {
          expect(one.trim()).toMatch(new RegExp(`^\\.part-${key}(?![\\w-])`));
        }
      }
    },
  );

  it('is followed by the CSS of the parts', () => {
    const alone = createSiteCss([])(design());
    expect(createSiteCss(PAGE_PARTS)(design())).toBe(`${alone}.part-pictures{gap:var(--space)}`);
    expect(css).toBe(alone + PARTS.map((part) => part.css ?? '').join(''));
  });
});
