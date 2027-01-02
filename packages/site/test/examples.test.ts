// @vitest-environment node
import { dirOf } from '@erp/i18n/text';
import { describe, expect, it } from 'vitest';
import { EXAMPLE_SITES, STAFF_EXAMPLE } from '../src/examples/index.ts';
import * as site from '../src/index.ts';
import {
  checkSite,
  fieldsOf,
  PARTS,
  renderPage,
  SITE_LIMITS,
  siteDocSchema,
} from '../src/index.ts';
import { testBase } from './render/read.ts';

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

const sectionsOf = (doc: (typeof EXAMPLE_SITES)[number]['doc']) =>
  doc.pages.flatMap((page) => page.sections);

it('between them, and with the one for staff, they show every variant of every part', () => {
  const shown = new Set(
    [...EXAMPLE_SITES, STAFF_EXAMPLE].flatMap(({ doc }) =>
      sectionsOf(doc).map((s) => `${s.part} ${s.variant}`),
    ),
  );
  const all = PARTS.flatMap(({ key, variants }) => variants.map((name) => `${key} ${name}`));
  expect([...shown].sort()).toEqual(all.sort());
});

it('one page has eight sections or more', () => {
  const most = EXAMPLE_SITES.flatMap(({ doc }) => doc.pages.map((page) => page.sections.length));
  expect(Math.max(...most)).toBeGreaterThanOrEqual(8);
});

// Reviews appear only as quotes: no star and no figure of rating, in no page.
it('no page shows a star or says anything of a rating', () => {
  const said = /[★☆⭐✭✮✯✰🌟]|\brating\b|ratingValue|aggregateRating/iu;
  for (const { doc } of EXAMPLE_SITES) {
    for (const language of doc.languages) {
      for (const page of doc.pages) {
        const html = renderPage({ doc, pageKey: page.key, language, data: {}, base: testBase() });
        expect([page.key, language, said.exec(html)?.[0]]).toEqual([page.key, language, undefined]);
      }
    }
  }
});

describe.each(EXAMPLE_SITES)('$key', ({ doc, imageIds }) => {
  it('has four pages or more with something on them', () => {
    expect(doc.pages.filter(({ sections }) => sections.length > 0).length).toBeGreaterThanOrEqual(
      4,
    );
  });

  it('passes the check with what the parts themselves ask for, and without a note', () => {
    const result = checkSite(doc, {
      features: PARTS.flatMap(({ feature }) => feature ?? []),
      entitlements: PARTS.flatMap(({ entitlement }) => entitlement ?? []),
      imageIds: new Set(imageIds),
    });
    expect(result).toMatchObject({ ok: true });
    const notes = result.ok ? result.notes.map(({ code }) => code) : [];
    for (const code of ['translation_missing', 'quotes_without_fact', 'front_page_missing']) {
      expect(notes).not.toContain(code);
    }
  });

  it('opens with a hero that has an action, and has sections on another page too', () => {
    expect(doc.pages[0]?.sections[0]).toMatchObject({
      part: 'hero',
      content: { action: { to: expect.any(String) } },
    });
    expect(doc.pages.filter(({ sections }) => sections.length > 0).length).toBeGreaterThan(1);
  });

  it('has every text of its sections in every language, and names the pictures it shows', () => {
    const images = new Set<unknown>();
    for (const section of sectionsOf(doc)) {
      const part = PARTS.find(({ key }) => key === section.part);
      if (part === undefined) throw new Error(`no part ${section.part}`);
      for (const { kind, path, value } of fieldsOf(part.schema, section.content)) {
        if (kind === 'image') images.add(value);
        if (kind !== 'text' && kind !== 'markdown') continue;
        const said = Object.entries(value as object).filter(([, words]) => words.trim() !== '');
        expect([section.id, path, said.map(([language]) => language)]).toEqual([
          section.id,
          path,
          doc.languages,
        ]);
      }
    }
    expect([...images].sort()).toEqual(imageIds);
  });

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
    // Whether the legal details and the privacy text stand on two pages or on one.
    const legal = doc.pages.flatMap((p) =>
      p.sections.filter((s) => s.part === 'legal').map((s) => ({ page: p.key, says: s.variant })),
    );
    const says = legal.map((s) => s.says).sort();
    expect([['full'], ['imprint', 'privacy']]).toContainEqual(says);
    expect(doc.footer).toEqual(expect.arrayContaining(legal.map((s) => s.page)));
    expect(new Set(legal.map((s) => s.page)).size).toBe(says.length);
    expect(doc.legal.email).toMatch(/\.example\.com$/);
  });
});
