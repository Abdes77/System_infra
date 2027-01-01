// @vitest-environment node
import { describe, expect, it } from 'vitest';
import ar from '../../locales/ar.json' with { type: 'json' };
import en from '../../locales/en.json' with { type: 'json' };
import sv from '../../locales/sv.json' with { type: 'json' };
import { EXAMPLE_SITES } from '../../src/examples/index.ts';
import { SAMPLES } from '../../src/examples/samples.ts';
import {
  checkSite,
  PARTS,
  renderPage,
  type SiteDoc,
  type SiteLegal,
  type SitePage,
} from '../../src/index.ts';
import type { LegalContent } from '../../src/parts/legal/index.tsx';
import { legal } from '../../src/parts/legal/index.tsx';
import { PRIVACY_TOPICS } from '../../src/parts/legal/topics.ts';
import { all, byClass, hrefs, one, read, testBase, words } from '../render/read.ts';
import { both, empties, longest } from '../support/part-page.ts';
import { FULL_LEGAL, pageWith } from './page-with.ts';

const nothing: LegalContent = { title: null, extra: null };
const EMPTY: SiteLegal = {
  companyName: '',
  address: '',
  email: '',
  phone: null,
  registerName: null,
  registerNumber: null,
  vatNumber: null,
  supervisor: null,
};
const catalogs: Record<string, Record<string, string>> = { en, sv, ar };
const paragraphs = PRIVACY_TOPICS.flatMap((topic) => topic.paragraphs);
/** What stands on a site without a form: every topic but the one that speaks of forms. */
const withoutForm = PRIVACY_TOPICS.filter(({ key }) => key !== 'form').flatMap(
  (topic) => topic.paragraphs,
);
const ofForm = PRIVACY_TOPICS.filter(({ key }) => key === 'form').flatMap(
  (topic) => topic.paragraphs,
);
type Paragraphs = typeof paragraphs;
/** The paragraphs in one language, filled from the details of `FULL_LEGAL`. */
const filled = (some: Paragraphs, language: string): string[] =>
  some.map(({ text }) =>
    (catalogs[language]?.[text] ?? '')
      .replace('{companyName}', FULL_LEGAL.companyName)
      .replace('{address}', FULL_LEGAL.address)
      .replace('{email}', FULL_LEGAL.email),
  );

const section = (
  variant: string,
  site: SiteLegal = FULL_LEGAL,
  language = 'en',
  content = nothing,
) => pageWith('legal', variant, content, { legal: site, language }).section;
type Section = ReturnType<typeof section>;
const details = (root: Section) =>
  byClass('detail', root).map((row) => [words(one('dt', row)), words(one('dd', row))]);
const headings = (root: Section) =>
  all('*', root).flatMap((e) => (/^h\d$/.test(e.name) ? [`${e.name} ${words(e)}`] : []));
const count = (text: string, part: string) => text.split(part).length - 1;

describe('imprint', () => {
  it('lists every detail under its name', () => {
    const root = section('imprint');
    expect(details(root)).toEqual([
      ['Company', FULL_LEGAL.companyName],
      ['Address', FULL_LEGAL.address],
      ['E-mail', FULL_LEGAL.email],
      ['Telephone', FULL_LEGAL.phone],
      ['Registration', 'Bolagsverket 559999-0001'],
      ['VAT number', FULL_LEGAL.vatNumber],
      ['Supervisory authority', FULL_LEGAL.supervisor],
    ]);
    expect(hrefs(root)).toEqual(['mailto:hello@timber.example.com', 'tel:+46313900612']);
    expect(all('p', root)).toEqual([]);
  });

  it('leaves out what is empty, the list too', () => {
    const named = { ...EMPTY, companyName: 'A company' };
    expect(details(section('imprint', named))).toEqual([['Company', 'A company']]);
    for (const one of ['registerName', 'registerNumber'] as const) {
      expect(details(section('imprint', { ...named, [one]: 'R 1' }))[1]).toEqual([
        'Registration',
        'R 1',
      ]);
    }
    for (const blank of [EMPTY, { ...EMPTY, companyName: ' \n', vatNumber: ' ', phone: '' }]) {
      const root = section('imprint', blank);
      expect(all('dl', root)).toEqual([]);
      expect(words(root)).toBe('');
      expect(headings(section('full', blank))).toEqual(['h2 Privacy']);
    }
  });

  it('shows a telephone that is no number as text', () => {
    const root = section('imprint', { ...FULL_LEGAL, phone: 'Ask at the desk' });
    expect(hrefs(root)).toEqual(['mailto:hello@timber.example.com']);
    expect(words(root)).toContain('Ask at the desk');
  });

  it('keeps the order of numbers from right to left', () => {
    const root = section('imprint', FULL_LEGAL, 'ar');
    const ltr = all('bdi', root).filter((e) => e.attribs.dir === 'ltr');
    expect(ltr.map(words)).toEqual([FULL_LEGAL.email, FULL_LEGAL.phone]);
    expect(details(root)[0]?.[0]).toBe(ar['legal.company']);
  });
});

describe('privacy', () => {
  it.each(['en', 'sv', 'ar'])('says each paragraph once, filled from the details, in %s', (l) => {
    const root = section('privacy', FULL_LEGAL, l);
    expect(all('p', root).map(words)).toEqual(filled(withoutForm, l));
    // Nothing of a form on a site that has none.
    expect(ofForm.length).toBeGreaterThan(0);
    for (const sentence of filled(ofForm, l)) expect(words(root)).not.toContain(sentence);
    expect(words(root)).not.toMatch(/[{}]/);
    expect(hrefs(root)).toEqual([`mailto:${FULL_LEGAL.email}`]);
    expect(all('dl', root)).toEqual([]);
  });

  it('has no sentence with a gap where a detail is empty', () => {
    const texts = all('p', section('privacy', EMPTY)).map(words);
    const whole = withoutForm.filter(({ needs }) => needs === undefined);
    expect(texts).toEqual(whole.map(({ text }) => en[text]));
    expect(texts.join()).not.toMatch(/[{}]/);
    expect(all('p', section('privacy', { ...EMPTY, address: 'Here 1' }))).toHaveLength(
      whole.length + 1,
    );
  });

  it('is marked as English in a language the catalog lacks', () => {
    const root = section('privacy', FULL_LEGAL, 'fa');
    for (const p of all('p', root)) {
      const [span] = all('span', p);
      expect([span?.attribs.lang, span?.attribs.dir]).toEqual(['en', 'ltr']);
      expect(words(span)).toBe(words(p));
    }
  });
});

describe('privacy on a site with a form', () => {
  const LANGUAGES = ['en', 'sv', 'ar'];
  const page = (key: string, sections: SitePage['sections'], change = {}): SitePage => ({
    ...{ key, path: key === 'home' ? '/' : `/${key}` },
    ...{ title: both('A page', 'صفحة'), description: both('Of a site', 'من موقع') },
    ...{ noindex: false, sections },
    ...change,
  });
  const text = (variant: string, id = 'l1') => ({
    ...{ id, part: 'legal', variant, content: nothing, facts: [] },
  });
  const form = (variant = 'simple') => ({
    ...{ id: 'f1', part: 'form', variant, content: SAMPLES.form?.[0], facts: [] },
  });
  const siteOf = (pages: SitePage[], change: Partial<SiteDoc> = {}): SiteDoc => ({
    ...(EXAMPLE_SITES[0] as (typeof EXAMPLE_SITES)[number]).doc,
    ...{ languages: LANGUAGES, legal: FULL_LEGAL, nav: [], footer: [], pages },
    ...change,
  });
  const show = (doc: SiteDoc, pageKey: string, language: string) => {
    const data = { f1: { 'site.mode': 'open' } };
    return read(renderPage({ doc, pageKey, language, data, base: testBase() }));
  };
  const check = (doc: SiteDoc) =>
    checkSite(doc, { features: ['sites.forms'], entitlements: [], imageIds: new Set() });
  const said = (doc: SiteDoc, pageKey: string, language: string) =>
    all('p', byClass('part-legal', show(doc, pageKey, language))[0] as Section).map(words);

  const variants = PARTS.find(({ key }) => key === 'form')?.variants ?? [];
  const places: [string, SiteDoc][] = [
    ...variants.map((variant): [string, SiteDoc] => [
      `on the same page, ${variant}`,
      siteOf([page('home', [form(variant), text('full')])]),
    ]),
    ['below the text', siteOf([page('home', [text('full'), form()])])],
    [
      'on a page before',
      siteOf([page('ask', [form()]), page('home', [text('privacy'), text('imprint', 'l2')])]),
    ],
    [
      'on the last of several pages',
      siteOf([page('home', [text('full')]), page('about', []), page('ask', [form()])]),
    ],
  ];

  it.each(places)('says every topic when the form is %s', (_name, doc) => {
    expect(variants.length).toBeGreaterThan(0);
    expect(check(doc).ok).toBe(true);
    for (const language of LANGUAGES) {
      expect(said(doc, 'home', language)).toEqual(filled(paragraphs, language));
    }
  });

  it('says what has no gap when the company has no address for mail', () => {
    const doc = siteOf([page('home', [text('privacy'), form()])], { legal: EMPTY });
    const whole = paragraphs.filter(({ needs }) => needs === undefined);
    for (const language of LANGUAGES) {
      expect(said(doc, 'home', language)).toEqual(filled(whole, language));
    }
  });

  // No page of a document is a draft: one that is in no menu, or not for search engines, is served
  // to everybody who has its address. So its form counts like any other.
  it.each<[string, Partial<SitePage>, Partial<SiteDoc>]>([
    ['in no menu and linked from nowhere', {}, {}],
    ['kept from search engines', { noindex: true }, { nav: ['home', 'ask'] }],
    ['both', { noindex: true }, {}],
  ])('speaks of a form whose page is %s', (_name, change, menus) => {
    const doc = siteOf([page('home', [text('full')]), page('ask', [form()], change)], menus);
    const result = check(doc);
    expect(result.ok).toBe(true);
    const unlinked = { path: 'pages.1', code: 'page_not_linked' };
    if (result.ok && menus.nav === undefined) expect(result.notes).toContainEqual(unlinked);
    for (const language of LANGUAGES) {
      // The visitor who comes there can send it.
      expect(one('form', show(doc, 'ask', language)).attribs.action).toBe('/_s/form');
      expect(said(doc, 'home', language)).toEqual(filled(paragraphs, language));
    }
  });
});

describe('the paragraphs', () => {
  const names = (text = '') => (text.match(/\{[^{}]*\}/g) ?? []).sort();

  it('are the same in the three languages, with the same placeholders', () => {
    expect(PRIVACY_TOPICS.map(({ key }) => key)).toEqual(expect.arrayContaining(['base', 'form']));
    for (const topic of PRIVACY_TOPICS) {
      const of = (catalog: object) =>
        Object.keys(catalog).filter((key) => key.startsWith(`legal.${topic.key}.`));
      const keys = of(en);
      expect(topic.paragraphs.map(({ text }) => text as string).sort()).toEqual(keys);
      for (const catalog of Object.values(catalogs)) expect(of(catalog)).toEqual(keys);
    }
    for (const { text, needs } of paragraphs) {
      for (const catalog of Object.values(catalogs)) {
        expect([text, names(catalog[text])]).toEqual([text, needs ? [`{${needs}}`] : []]);
      }
    }
  });

  it('name the same articles of the regulation', () => {
    const articles = (text = '') => [...new Set(text.match(/\d+/g) ?? [])].sort();
    for (const { text } of paragraphs) {
      for (const catalog of Object.values(catalogs)) {
        expect([text, articles(catalog[text])]).toEqual([text, articles(en[text])]);
      }
    }
  });
});

describe('full', () => {
  it('has both, each under its own heading, then what the company adds', () => {
    const extra = both('# More\n\nLast words.', '# المزيد\n\nكلمات أخيرة.');
    const root = section('full', FULL_LEGAL, 'en', { ...nothing, extra });
    expect(headings(root)).toEqual(['h2 Company details', 'h2 Privacy', 'h2 More']);
    expect(details(root)).toHaveLength(7);
    expect(all('p', root)).toHaveLength(withoutForm.length + 1);
    expect(words(root).endsWith('Last words.')).toBe(true);
    const titled = { title: both('About us', 'من نحن'), extra };
    expect(headings(section('full', FULL_LEGAL, 'en', titled))).toEqual([
      'h2 About us',
      'h3 Company details',
      'h3 Privacy',
      'h3 More',
    ]);
  });
});

describe.each(legal.variants)('%s', (variant) => {
  it('has no element for what is null, and none that is empty', () => {
    for (const site of [FULL_LEGAL, EMPTY]) {
      const root = section(variant, site);
      expect(empties(root)).toEqual([]);
      expect(byClass('prose', root)).toEqual([]);
    }
    if (variant !== 'full') expect(headings(section(variant))).toEqual([]);
  });

  it('holds the longest values whole, in both directions', () => {
    const content = { title: longest(120), extra: longest(5_000) };
    const long: SiteLegal = {
      ...FULL_LEGAL,
      companyName: 'n'.repeat(200),
      address: 'a'.repeat(300),
      supervisor: 's'.repeat(200),
    };
    for (const language of ['en', 'ar']) {
      const root = section(variant, long, language, content);
      expect(words(one('h2', root))).toBe(content.title[language]);
      expect(words(byClass('prose', root)[0])).toBe(content.extra[language]);
      expect(words(root)).toContain(long.companyName);
      expect(words(root)).toContain(long.address);
      if (variant !== 'privacy') expect(words(root)).toContain(long.supervisor);
    }
  });
});

describe('hostile details', () => {
  const hostile = [
    ...['{companyName}', '{address} {email}', '{toString}', '$&', "$1 $` $'", '$$'],
    ...['<b>x</b>', `<script>${'al'}ert(1)</script>`, '&lt;b&gt;', '"><img src=x>', '__proto__'],
  ];

  it.each(hostile)('%s is shown once, as text', (text) => {
    // Words around it tell the members apart.
    const said = (name: string) => `${name}: ${text};`;
    const site: SiteLegal = {
      companyName: said('company'),
      address: said('address'),
      email: said('email'),
      phone: said('phone'),
      registerName: said('register'),
      registerNumber: said('number'),
      vatNumber: said('vat'),
      supervisor: said('supervisor'),
    };
    const shapeOf = (root: Section) => all('*', root).map((e) => e.name);
    const plain = Object.fromEntries(Object.keys(site).map((name) => [name, `plain ${name}`]));
    const shown = {
      imprint: Object.values(site),
      privacy: [site.companyName, site.address, site.email],
    };
    for (const language of ['en', 'sv', 'ar']) {
      for (const [variant, values] of Object.entries(shown)) {
        const root = section(variant, site, language);
        for (const value of values) {
          expect([value, count(words(root), value as string)]).toEqual([value, 1]);
        }
        expect(count(words(root), text)).toBe(values.length);
        expect(shapeOf(root)).toEqual(
          shapeOf(section(variant, plain as unknown as SiteLegal, language)),
        );
        // None of these is an address, so none is a link.
        expect(hrefs(root)).toEqual([]);
      }
    }
  });
});
