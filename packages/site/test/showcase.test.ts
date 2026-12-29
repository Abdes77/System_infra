// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createSiteCheck } from '../src/check/index.ts';
import { SHOWCASE_DESIGNS, showcaseSite } from '../src/examples/index.ts';
import { DATA_SAMPLES } from '../src/examples/samples.ts';
import { createShowcase } from '../src/examples/showcase.ts';
import { PARTS, type PartDef, type SITE_COLOR_ROLES, siteCss, weakPairs } from '../src/index.ts';
import { createRenderer } from '../src/render/page.tsx';
import { all, byClass, one, read, testBase, words } from './render/read.ts';
import { optionsFor } from './support/hostile.ts';
import { ALL_PARTS, TEST_DATA, TEST_SAMPLES } from './support/test-parts.tsx';

const LANGUAGES = ['en', 'ar'] as const;
const parts = ALL_PARTS.filter((part) => Object.hasOwn(TEST_SAMPLES, part.key));
const loaded = { ...DATA_SAMPLES, ...TEST_DATA };
const showcase = createShowcase(parts, TEST_SAMPLES, loaded);
const [first] = SHOWCASE_DESIGNS as [(typeof SHOWCASE_DESIGNS)[0]];
const samplesOf = (part: PartDef<unknown>) => TEST_SAMPLES[part.key] ?? [];

describe('the designs', () => {
  it('are three that differ, and between them have every radius, font and header', () => {
    expect(SHOWCASE_DESIGNS).toHaveLength(3);
    const said = (name: 'radius' | 'font' | 'header') =>
      SHOWCASE_DESIGNS.map((design) => design[name]);
    expect(said('radius')).toEqual(['small', 'large', 'none']);
    expect(said('font')).toEqual(['system', 'manrope', 'alexandria']);
    expect(new Set(said('header'))).toEqual(new Set(['bar', 'center']));
    for (const role of [
      'page',
      'main',
      'accent',
      'link',
    ] satisfies (typeof SITE_COLOR_ROLES)[number][]) {
      expect(new Set(SHOWCASE_DESIGNS.map(({ colors }) => colors[role])).size).toBe(3);
    }
    expect(new Set(SHOWCASE_DESIGNS.map(siteCss)).size).toBe(3);
  });

  it('can be read', () => {
    for (const { colors } of SHOWCASE_DESIGNS) expect(weakPairs(colors)).toEqual([]);
  });
});

describe('the site over the test parts', () => {
  it('has every variant of every sample on the page of its part, and says nothing twice', () => {
    expect(parts.length).toBeGreaterThan(8);
    const { doc } = showcase(first, 'en');
    for (const part of parts) {
      const page = doc.pages.find(({ key }) => key === part.key);
      expect(page?.sections.map(({ variant, content }) => [variant, content])).toEqual(
        samplesOf(part).flatMap((sample) => part.variants.map((variant) => [variant, sample])),
      );
    }
    const ids = doc.pages.flatMap((page) => page.sections.map(({ id }) => id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(LANGUAGES)('is shown whole in %s, in each design', (language) => {
    const render = createRenderer(parts);
    for (const design of SHOWCASE_DESIGNS) {
      const { doc, data } = showcase(design, language);
      expect(doc.design).toBe(design);
      expect(doc.languages[0]).toBe(language);
      for (const page of doc.pages) {
        const root = read(render({ doc, pageKey: page.key, language, data, base: testBase() }));
        expect(one('html', root).attribs.lang).toBe(language);
        const shown = byClass('part', one('main', root)).filter(({ name }) => name === 'section');
        expect(shown.map(({ attribs }) => [attribs.id, attribs.class])).toEqual(
          page.sections.map((s) => [`s-${s.id}`, `part part-${s.part} v-${s.variant}`]),
        );
      }
    }
  });

  it('is a document the check accepts, and every page of it can be reached', () => {
    for (const language of LANGUAGES) {
      const { doc, imageIds } = showcase(first, language);
      const result = createSiteCheck(parts)(doc, optionsFor(parts, new Set(imageIds)));
      expect(result.ok ? result.notes.map(({ code }) => code) : result.problems).toEqual([]);
    }
  });

  it('has a page for each address of a sample, so that its links are links', () => {
    const { doc, data } = showcase(first, 'en');
    const html = createRenderer(parts)({
      doc,
      pageKey: 'every',
      language: 'en',
      data,
      base: testBase(),
    });
    const [section] = byClass('part-every', read(html));
    expect(doc.pages.map(({ key }) => key)).toContain('about');
    expect(byClass('action', section as never).map(words)).toEqual(['Go']);
    expect(all('a', section as never).map(words)).toContain('a page');
  });

  it('gives each loader every value of its samples', () => {
    const { doc, data } = showcase(first, 'en');
    const part = parts.find(({ key }) => key === 'reach') as PartDef<unknown>;
    const ids = doc.pages.find(({ key }) => key === 'reach')?.sections.map(({ id }) => id) ?? [];
    const seen = new Set(ids.map((id) => data[id]?.['profile.current']));
    expect(part.data).toEqual(['profile.current']);
    expect(seen).toEqual(new Set(DATA_SAMPLES['profile.current']));
  });

  it('gives a part with one variant and one sample every value of its loaders too', () => {
    const reach = parts.find(({ key }) => key === 'reach') as PartDef<unknown>;
    const small = { ...reach, variants: reach.variants.slice(0, 1) };
    const [sample] = samplesOf(reach);
    const values = ['a', 'b', 'c'];
    const site = createShowcase([small], { reach: [sample] }, { 'profile.current': values });
    const { doc, data } = site(first, 'en');
    const sections = doc.pages.find(({ key }) => key === 'reach')?.sections ?? [];
    expect(sections.map(({ content }) => content)).toEqual([sample, sample, sample]);
    expect(sections.map(({ id }) => data[id]?.['profile.current'])).toEqual(values);
    expect(new Set(sections.map(({ id }) => id)).size).toBe(3);
    const none = createShowcase([small], {}, { 'profile.current': values })(first, 'en');
    expect(none.doc.pages.find(({ key }) => key === 'reach')?.sections).toEqual([]);
  });
});

describe.each(LANGUAGES)('the site of the package in %s', (language) => {
  it('has a page with nothing but the frame, first and with a menu, whatever parts there are', () => {
    for (const site of [showcaseSite, createShowcase([], {}, {})]) {
      const { doc } = site(first, language);
      expect(doc.pages[0]).toMatchObject({ key: 'frame', path: '/', sections: [] });
      expect(doc.nav[0]).toBe('frame');
    }
  });

  it('has a page for each part', () => {
    const { doc } = showcaseSite(first, language);
    const pages = doc.pages.filter(({ sections }) => sections.length > 0);
    expect(pages.map(({ key }) => key)).toEqual(PARTS.map(({ key }) => key));
  });
});
