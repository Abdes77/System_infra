// @vitest-environment node
// The catalogs, and how a text is taken from them.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import ar from '../../locales/ar.json' with { type: 'json' };
import en from '../../locales/en.json' with { type: 'json' };
import sv from '../../locales/sv.json' with { type: 'json' };
import { LANGUAGE_PATTERN } from '../../src/index.ts';
import { languageName, siteText } from '../../src/text.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const catalogs: Record<string, Record<string, string>> = { ar, en, sv };

describe('the catalogs', () => {
  it('are the three files, with the same keys in the same order and no empty text', () => {
    expect(readdirSync(join(root, 'locales')).sort()).toEqual(['ar.json', 'en.json', 'sv.json']);
    for (const catalog of Object.values(catalogs)) {
      expect(Object.keys(catalog)).toEqual(Object.keys(en));
      expect(Object.keys(catalog)).toEqual(Object.keys(catalog).sort());
      for (const text of Object.values(catalog)) expect(text.trim()).not.toBe('');
    }
  });

  it('have the same placeholders', () => {
    const names = (text: string | undefined) => (text?.match(/\{[^{}]*\}/g) ?? []).sort();
    for (const [key, text] of Object.entries(en)) {
      for (const catalog of [ar, sv] as Record<string, string>[]) {
        expect([key, names(catalog[key])]).toEqual([key, names(text)]);
      }
    }
  });

  it('hold no text that nothing uses', () => {
    const sources = (readdirSync(join(root, 'src'), { recursive: true }) as string[])
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => readFileSync(join(root, 'src', file), 'utf8'))
      // The page of a report is the server's (`/_s/report`), with the words of these catalogs.
      .concat(readFileSync(join(root, '../server/src/sites/report-page.tsx'), 'utf8'))
      .join('\n');
    const unused = Object.keys(en).filter((key) =>
      key.startsWith('language.')
        ? !LANGUAGE_PATTERN.test(key.slice('language.'.length))
        : !sources.includes(`'${key}'`) && !sources.includes(`"${key}"`),
    );
    expect(unused).toEqual([]);
  });

  it('call a language by its own name in every catalog', () => {
    for (const [key, name] of Object.entries(en)) {
      if (!key.startsWith('language.')) continue;
      expect([key, catalogs.sv?.[key], catalogs.ar?.[key]]).toEqual([key, name, name]);
    }
  });
});

describe('siteText', () => {
  it('takes the exact language, else its first part, else English and says so', () => {
    expect(siteText('frame.menu', 'sv')).toEqual({ text: 'Meny', lang: null });
    expect(siteText('frame.menu', 'sv-SE')).toEqual({ text: 'Meny', lang: null });
    expect(siteText('frame.menu', 'ar')).toEqual({ text: ar['frame.menu'], lang: null });
    expect(siteText('frame.menu', 'en-GB')).toEqual({ text: 'Menu', lang: null });
    for (const other of ['de', 'constructor', '__proto__', '']) {
      expect(siteText('frame.menu', other)).toEqual({ text: 'Menu', lang: 'en' });
    }
  });

  it('fills placeholders in one pass', () => {
    // No text of the frame has a placeholder yet: one is put into the catalog for the test.
    const catalog = en as Record<string, string>;
    const before = catalog['frame.menu'] as string;
    catalog['frame.menu'] = '{a} and {b}, {c}, {toString}';
    try {
      expect(siteText('frame.menu', 'en', { a: '{b}', b: "$& $1 $' {a}" }).text).toBe(
        "{b} and $& $1 $' {a}, {c}, {toString}",
      );
    } finally {
      catalog['frame.menu'] = before;
    }
  });
});

it('languageName tells two languages with one first part apart', () => {
  expect(languageName('sv', ['sv', 'en'])).toBe('Svenska');
  expect(languageName('sv-SE', ['sv-SE', 'en'])).toBe('Svenska');
  expect(languageName('en-GB', ['en', 'en-GB'])).toBe('English (GB)');
  expect(languageName('en', ['en', 'en-GB'])).toBe('English');
  expect(languageName('xx-YY', ['xx-YY'])).toBe('xx-YY');
});
