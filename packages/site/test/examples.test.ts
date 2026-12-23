// @vitest-environment node
import { dirOf } from '@erp/i18n/text';
import { describe, expect, it } from 'vitest';
import { EXAMPLE_SITES } from '../src/examples/index.ts';
import * as site from '../src/index.ts';
import { SITE_LIMITS, siteDocSchema } from '../src/index.ts';

it('there are three, and the package itself does not export them', () => {
  expect(EXAMPLE_SITES.map((s) => [s.key, s.doc.languages])).toEqual([
    ['craftsman', ['sv', 'en']],
    ['restaurant', ['ar', 'en', 'sv']],
    ['consultancy', ['en', 'sv']],
  ]);
  expect(EXAMPLE_SITES.map((s) => dirOf(s.doc.languages[0] ?? ''))).toEqual(['ltr', 'rtl', 'ltr']);
  expect(Object.keys(site)).not.toContain('EXAMPLE_SITES');
});

it('they look clearly different', () => {
  const different = (pick: (d: (typeof EXAMPLE_SITES)[number]['doc']) => string) =>
    new Set(EXAMPLE_SITES.map((s) => pick(s.doc))).size;
  expect(different((d) => d.design.radius)).toBe(3);
  expect(different((d) => d.design.font)).toBe(3);
  expect(different((d) => d.design.colors.main)).toBe(3);
  expect(different((d) => d.design.colors.page)).toBe(3);
});

describe.each(EXAMPLE_SITES)('$key', ({ doc }) => {
  it('parses unchanged and is far under the limit of bytes', () => {
    expect(siteDocSchema.parse(doc)).toEqual(doc);
    expect(Buffer.byteLength(JSON.stringify(doc), 'utf8')).toBeLessThan(SITE_LIMITS.docBytes);
  });

  it('has every text in every language, and no text twice in one language', () => {
    const all = doc.pages.flatMap((p) => [p.title, p.description]);
    for (const text of all) {
      expect(Object.keys(text)).toEqual(doc.languages);
      for (const value of Object.values(text)) expect(value.trim().length).toBeGreaterThan(3);
    }
    for (const language of doc.languages) {
      expect(new Set(all.map((t) => t[language])).size).toBe(all.length);
    }
  });

  it('has its own keys and paths, links that exist and an address nobody owns', () => {
    const keys = doc.pages.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(doc.pages.map((p) => p.path)).size).toBe(keys.length);
    expect(doc.pages[0]?.path).toBe('/');
    for (const key of [...doc.nav, ...doc.footer]) expect(keys).toContain(key);
    expect(doc.footer).toEqual(expect.arrayContaining(['legal', 'privacy']));
    expect(doc.legal.email).toMatch(/\.example\.com$/);
  });
});
