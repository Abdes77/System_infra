// @vitest-environment node
import { describe, expect, it } from 'vitest';
import ar from '../../locales/ar.json' with { type: 'json' };
import en from '../../locales/en.json' with { type: 'json' };
import sv from '../../locales/sv.json' with { type: 'json' };
import type { SiteLegal } from '../../src/index.ts';
import type { LegalContent } from '../../src/parts/legal/index.tsx';
import { legal } from '../../src/parts/legal/index.tsx';
import { PRIVACY_TOPICS } from '../../src/parts/legal/topics.ts';
import { all, byClass, hrefs, one, words } from '../render/read.ts';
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
/** Those of a site that keeps no visits. */
const always = PRIVACY_TOPICS.filter(({ key }) => key !== 'visits').flatMap((t) => t.paragraphs);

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
    const root = pageWith('legal', 'privacy', nothing, { language: l, visits: 'on' }).section;
    const { companyName, address, email } = FULL_LEGAL;
    const said = paragraphs.map(({ text }) =>
      (catalogs[l]?.[text] ?? '')
        .replace('{companyName}', companyName)
        .replace('{address}', address)
        .replace('{email}', email),
    );
    expect(all('p', root).map(words)).toEqual(said);
    expect(words(root)).not.toMatch(/[{}]/);
    expect(hrefs(root)).toEqual([`mailto:${email}`]);
    expect(all('dl', root)).toEqual([]);
  });

  it('speaks of visits wherever an answer on them can be given, and nowhere else', () => {
    const said = (visits: 'on' | 'link' | null) =>
      all('p', pageWith('legal', 'privacy', nothing, { visits }).section).map(words);
    const visits = PRIVACY_TOPICS.find(({ key }) => key === 'visits')?.paragraphs ?? [];
    expect(visits.length).toBeGreaterThan(0);
    expect(said(null)).toHaveLength(always.length);
    expect(said('on').slice(always.length)).toEqual(visits.map(({ text }) => en[text]));
    expect(said('link')).toEqual(said('on'));
    // Still true with it: nothing comes from another company.
    expect(said('on')).toContain(en['legal.base.others']);
  });

  it('has no sentence with a gap where a detail is empty', () => {
    const texts = all('p', section('privacy', EMPTY)).map(words);
    const whole = always.filter(({ needs }) => needs === undefined);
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

describe('the paragraphs', () => {
  const names = (text = '') => (text.match(/\{[^{}]*\}/g) ?? []).sort();

  it('are the same in the three languages, with the same placeholders', () => {
    for (const { key: topic, paragraphs: own } of PRIVACY_TOPICS) {
      const ofTopic = (key: string) => key.startsWith(`legal.${topic}.`);
      const keys = Object.keys(en).filter(ofTopic);
      expect(own.map(({ text }) => text as string).sort()).toEqual(keys);
      for (const catalog of Object.values(catalogs)) {
        expect(Object.keys(catalog).filter(ofTopic)).toEqual(keys);
      }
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
    expect(all('p', root)).toHaveLength(always.length + 1);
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
