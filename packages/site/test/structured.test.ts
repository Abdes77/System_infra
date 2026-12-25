// @vitest-environment node
// What a search engine reads: exact data for one page of each example, the rules of each node, the
// escape that stands between a text of the document and the page, and that no rating is written.
import { DomUtils, parseDocument } from 'htmlparser2';
import type { BreadcrumbList, FAQPage, Graph, LocalBusiness } from 'schema-dts';
import { describe, expect, it } from 'vitest';
import { EXAMPLE_SITES } from '../src/examples/index.ts';
import { DATA_SAMPLES, SAMPLES } from '../src/examples/samples.ts';
import { PARTS, renderPage, type SiteData, type SiteDoc } from '../src/index.ts';
import { jsonForScript, structuredData } from '../src/structured.ts';
import { ORIGIN, testBase } from './render/read.ts';
import { HOSTILE_TEXTS, hostileSite } from './support/hostile.ts';

const CONTEXT = 'https://schema.org';

/** A document a test may change. */
// biome-ignore lint/suspicious/noExplicitAny: tests break documents on purpose
type Doc = any;

const example = (key: string): SiteDoc => {
  const found = EXAMPLE_SITES.find((s) => s.key === key);
  if (!found) throw new Error(`no example ${key}`);
  return found.doc;
};
const copy = (key: string): Doc => structuredClone(example(key));

/** The content of the first section of a site that fits. */
function contentOf<T>(doc: SiteDoc, fits: (s: { id: string; part: string }) => boolean): T {
  const found = doc.pages.flatMap((p) => p.sections).find(fits);
  if (!found) throw new Error('no such section');
  return found.content as T;
}

/** The data blocks of a page, as a parser of HTML reads them. */
const blocks = (html: string): string[] =>
  DomUtils.getElementsByTagName('script', parseDocument(html))
    .filter((s) => s.attribs.type === 'application/ld+json')
    .map((s) => DomUtils.textContent(s));

interface Ask {
  language?: string;
  data?: SiteData;
  preview?: boolean;
}

/** The graph in the rendered page, or null when the page has none. */
function graphIn(doc: Doc, pageKey: string, ask: Ask = {}): Graph | null {
  const { language = 'en', data = {}, preview = false } = ask;
  const base = testBase({ preview });
  const found = blocks(renderPage({ doc, pageKey, language, data, base }));
  expect(found.length).toBeLessThanOrEqual(1);
  return found[0] === undefined ? null : (JSON.parse(found[0]) as Graph);
}

const node = <T>(graph: Graph | null, ...types: string[]): T | undefined =>
  graph?.['@graph'].find((n) => types.includes((n as { '@type': string })['@type'])) as
    | T
    | undefined;
type Business = Exclude<LocalBusiness, string>;
const businessOf = (graph: Graph | null): Record<string, unknown> =>
  node<Business>(graph, 'LocalBusiness', 'Organization') as unknown as Record<string, unknown>;
const typesOf = (graph: Graph | null) =>
  graph?.['@graph'].map((n) => (n as { '@type': string })['@type']);
const crumbs = (graph: Graph | null) =>
  (
    node<Exclude<BreadcrumbList, string>>(graph, 'BreadcrumbList')?.itemListElement as
      | { position: number; name: string; item: string }[]
      | undefined
  )?.map(({ position, name, item }) => [position, name, item]);
const asked = (graph: Graph | null) =>
  (
    node<Exclude<FAQPage, string>>(graph, 'FAQPage')?.mainEntity as
      | { name: string; acceptedAnswer: { text: string } }[]
      | undefined
  )?.map((q) => [q.name, q.acceptedAnswer.text]);

const periods = (graph: Graph | null) =>
  (
    businessOf(graph).openingHoursSpecification as
      | { dayOfWeek: string; opens: string; closes: string }[]
      | undefined
  )?.map((o) => `${o.dayOfWeek.slice(o.dayOfWeek.lastIndexOf('/') + 1)} ${o.opens}-${o.closes}`);

const opening = (day: string, opens: string, closes: string) => ({
  '@type': 'OpeningHoursSpecification',
  dayOfWeek: `https://schema.org/${day}`,
  opens,
  closes,
});

describe('the three examples', () => {
  it('have one graph on every page in every language, with the nodes the page calls for', () => {
    for (const { doc } of EXAMPLE_SITES) {
      for (const language of doc.languages) {
        for (const page of doc.pages) {
          const graph = graphIn(doc, page.key, { language });
          const faq = page.sections.some((s) => s.part === 'faq');
          expect([page.key, typesOf(graph)]).toEqual([
            page.key,
            page.noindex
              ? undefined
              : [
                  'LocalBusiness',
                  ...(page.path === '/' ? [] : ['BreadcrumbList']),
                  ...(faq ? ['FAQPage'] : []),
                ],
          ]);
        }
      }
    }
  });

  it('craftsman: the front page', () => {
    const doc = example('craftsman');
    const graph = graphIn(doc, 'home');
    const { legal } = doc;
    const { days } = contentOf<{ days: { from: string; to: string }[][] }>(
      doc,
      (s) => s.part === 'hours',
    );
    const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const shown = contentOf<{ phone: string | null; email: string | null }>(
      doc,
      (s) => s.part === 'contact',
    );
    expect(graph).toEqual({
      '@context': CONTEXT,
      '@graph': [
        {
          '@type': 'LocalBusiness',
          name: legal.companyName,
          url: `${ORIGIN}/en/home`,
          address: legal.address,
          email: shown.email ?? legal.email,
          telephone: shown.phone ?? legal.phone,
          vatID: legal.vatNumber,
          openingHoursSpecification: days.flatMap((day, i) =>
            day.map(({ from, to }) => opening(names[i] as string, from, to)),
          ),
        },
      ],
    });
    expect(legal.vatNumber).not.toBeNull();
    expect(periods(graph)?.length).toBeGreaterThan(3);
  });

  it('restaurant: the page to visit, with `24:00` written `23:59`', () => {
    const graph = graphIn(example('restaurant'), 'visit');
    const { legal } = example('restaurant');
    expect(graph).toEqual({
      '@context': CONTEXT,
      '@graph': [
        {
          '@type': 'LocalBusiness',
          name: legal.companyName,
          url: `${ORIGIN}/en/home`,
          address: legal.address,
          email: 'salam@narenj.example.com',
          telephone: '+46 40 628 04 21',
          ...(legal.vatNumber === null ? {} : { vatID: legal.vatNumber }),
          openingHoursSpecification: [
            opening('Tuesday', '11:30', '14:30'),
            opening('Tuesday', '17:00', '22:00'),
            opening('Wednesday', '11:30', '14:30'),
            opening('Wednesday', '17:00', '22:00'),
            opening('Thursday', '11:30', '14:30'),
            opening('Thursday', '17:00', '22:00'),
            opening('Friday', '11:30', '14:30'),
            opening('Friday', '17:00', '23:59'),
            opening('Saturday', '12:00', '23:59'),
            opening('Sunday', '12:00', '21:00'),
          ],
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: ['home', 'visit'].map((key, at) => ({
            '@type': 'ListItem',
            position: at + 1,
            name: example('restaurant').pages.find((p) => p.key === key)?.title.en,
            item: `${ORIGIN}/en/${key}`,
          })),
        },
      ],
    });
  });

  it('consultancy: the services, with its questions as plain text', () => {
    const doc = example('consultancy');
    const graph = graphIn(doc, 'services');
    const { items } = contentOf<{
      items: { question: { en: string }; answer: { en: string } }[];
    }>(doc, (s) => s.id === 'services-faq');
    expect(typesOf(graph)).toEqual(['LocalBusiness', 'BreadcrumbList', 'FAQPage']);
    expect(crumbs(graph)).toEqual([
      [1, doc.pages[0]?.title.en, `${ORIGIN}/en/home`],
      [2, doc.pages.find((p) => p.key === 'services')?.title.en, `${ORIGIN}/en/services`],
    ]);
    expect(asked(graph)?.map(([q]) => q)).toEqual(items.map((i) => i.question.en));
    for (const [, answer] of asked(graph) ?? []) expect(answer).not.toMatch(/\*\*|\]\(|`/);
    expect(asked(graph)?.[0]?.[1]).toBe(
      items[0]?.answer.en.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*/g, ''),
    );
  });

  it('are in the language of the page', () => {
    const doc = example('restaurant');
    for (const language of ['sv', 'ar']) {
      const graph = graphIn(doc, 'groups', { language });
      const page = doc.pages.find((p) => p.key === 'groups');
      expect(crumbs(graph)?.at(-1)).toEqual([
        2,
        page?.title[language],
        `${ORIGIN}/${language}/groups`,
      ]);
      const { items } = contentOf<{ items: { question: Record<string, string> }[] }>(
        doc,
        (s) => s.id === 'groups-faq',
      );
      expect(asked(graph)?.map(([q]) => q)).toEqual(items.map((i) => i.question[language]));
      expect(businessOf(graph).url).toBe(`${ORIGIN}/${language}/home`);
    }
  });
});

describe('the business', () => {
  const strip = (doc: Doc, key: string) => {
    for (const page of doc.pages) {
      page.sections = page.sections.filter((s: Doc) => s.part !== key);
    }
  };

  it('is an organization, without hours, when no contact section has an address', () => {
    const without = copy('craftsman');
    strip(without, 'contact');
    const unsaid = copy('craftsman');
    for (const page of unsaid.pages) {
      for (const s of page.sections) if (s.part === 'contact') s.content.address = null;
    }
    for (const doc of [without, unsaid]) {
      const business = businessOf(graphIn(doc, 'home'));
      expect(business['@type']).toBe('Organization');
      expect(business.address).toBe(doc.legal.address);
      expect(business).not.toHaveProperty('openingHoursSpecification');
    }
  });

  it('leaves empty members out', () => {
    const doc = copy('craftsman');
    strip(doc, 'contact');
    doc.name = '';
    doc.legal = { ...doc.legal, companyName: ' ', address: '', email: '', phone: null };
    doc.legal.vatNumber = '\u200b';
    expect(businessOf(graphIn(doc, 'home'))).toEqual({
      '@type': 'Organization',
      url: `${ORIGIN}/en/home`,
    });
  });

  it('has the phone and e-mail that `contact` shows before those of the legal details', () => {
    const doc = copy('restaurant');
    doc.legal.phone = '+46 40 000 00 00';
    doc.legal.email = 'office@example.com';
    const business = businessOf(graphIn(doc, 'menu'));
    expect([business.telephone, business.email]).toEqual([
      '+46 40 628 04 21',
      'salam@narenj.example.com',
    ]);
  });

  const week = Array.from({ length: 7 }, (_, i) =>
    i === 0 ? [{ from: '07:00', to: '09:00' }] : [],
  );
  const newer = {
    'profile.current': {
      hours: week,
      phone: '+46 40 111 11 11',
      email: 'new@example.com',
      address: 'New street 1',
    },
  };
  const data = { 'visit-hours': newer, 'visit-contact': newer };

  it('takes a newer `profile.current` of a section that the page shows', () => {
    const graph = graphIn(example('restaurant'), 'visit', { data });
    const business = businessOf(graph);
    expect([business.telephone, business.email, business.address]).toEqual([
      '+46 40 111 11 11',
      'new@example.com',
      'New street 1',
    ]);
    expect(periods(graph)).toEqual(['Monday 07:00-09:00']);
    // On a page that does not show the sections the document stands.
    const elsewhere = graphIn(example('restaurant'), 'menu', { data });
    expect(businessOf(elsewhere).telephone).toBe('+46 40 628 04 21');
    expect(periods(elsewhere)?.length).toBe(10);
  });

  it('keeps the document beside a `profile.current` that does not fit', () => {
    const plain = graphIn(example('restaurant'), 'visit');
    for (const broken of [
      null,
      'text',
      { ...newer['profile.current'], hours: week.slice(1) },
      { ...newer['profile.current'], email: 'none' },
    ]) {
      const loaded = { 'profile.current': broken };
      const graph = graphIn(example('restaurant'), 'visit', {
        data: { 'visit-hours': loaded, 'visit-contact': loaded },
      });
      expect(graph).toEqual(plain);
    }
  });

  it('has the hours of the first section of the site on every page', () => {
    const doc = copy('restaurant');
    const hours = doc.pages.flatMap((p: Doc) => p.sections).find((s: Doc) => s.part === 'hours');
    const second = structuredClone(hours);
    second.id = 'second-hours';
    second.content.days = week;
    doc.pages.at(-1).sections.push(second);
    const first = periods(graphIn(example('restaurant'), 'visit'));
    expect(first?.length).toBe(10);
    for (const page of doc.pages) {
      if (!page.noindex) expect(periods(graphIn(doc, page.key))).toEqual(first);
    }
  });

  it('has the name of the site when the legal details have none', () => {
    const doc = copy('restaurant');
    doc.legal.companyName = '';
    expect(businessOf(graphIn(doc, 'home')).name).toBe(doc.name);
  });

  it('takes nothing of a newer value that `contact` leaves out', () => {
    const doc = copy('restaurant');
    for (const page of doc.pages) {
      for (const s of page.sections) {
        if (s.part === 'contact')
          Object.assign(s.content, { address: null, phone: null, email: null });
      }
    }
    const business = businessOf(graphIn(doc, 'visit', { data }));
    expect([business.address, business.telephone, business.email]).toEqual([
      doc.legal.address,
      doc.legal.phone,
      doc.legal.email,
    ]);
  });
});

describe('breadcrumbs', () => {
  const doc = copy('consultancy');
  const page = (key: string, path: string) => ({
    key,
    path,
    title: { en: `Page ${key}`, sv: `Sida ${key}` },
    description: {},
    noindex: false,
    sections: [],
  });
  doc.pages.push(
    page('deep', '/work/public/roads'),
    page('mid', '/work/public'),
    page('top', '/work'),
    page('near', '/work/pub'),
  );

  it('go from the front page through each parent path to the page', () => {
    expect(crumbs(graphIn(doc, 'deep'))).toEqual([
      [1, doc.pages[0].title.en, `${ORIGIN}/en/home`],
      [2, 'Page top', `${ORIGIN}/en/top`],
      [3, 'Page mid', `${ORIGIN}/en/mid`],
      [4, 'Page deep', `${ORIGIN}/en/deep`],
    ]);
  });

  it('take the default language, then the name of the site, for a title that is missing', () => {
    const partly = structuredClone(doc);
    const titled = (key: string) => partly.pages.find((p: Doc) => p.key === key);
    const [main, other] = partly.languages;
    titled('mid').title = { [main]: 'Only here' };
    titled('top').title = {};
    expect(crumbs(graphIn(partly, 'deep', { language: other }))?.map((c) => c[1])).toEqual([
      doc.pages[0].title[other],
      partly.name,
      'Only here',
      doc.pages.find((p: Doc) => p.key === 'deep').title[other],
    ]);
  });

  it('are left out when the page is the only step, or has no path', () => {
    const lone = structuredClone(doc);
    lone.pages[0].path = '/start';
    expect(crumbs(graphIn(lone, 'top'))).toBeUndefined();
    const lost = structuredClone(doc);
    lost.pages.find((p: Doc) => p.key === 'deep').path = 7;
    expect(crumbs(graphIn(lost, 'deep'))).toBeUndefined();
  });

  it('are not on the front page', () => {
    expect(crumbs(graphIn(doc, 'home'))).toBeUndefined();
  });
});

describe('the questions', () => {
  const doc = copy('consultancy');
  const services = doc.pages.find((p: Doc) => p.key === 'services');
  const faq = services.sections.find((s: Doc) => s.part === 'faq');
  faq.content.items = [
    {
      question: { en: 'What?' },
      answer: {
        en: '## Head\n\n**Bold** and *slanted* `code`, [a page](team), [no page](nowhere).\n\n- one\n- two',
      },
    },
    { question: { en: 'Unanswered?' }, answer: { en: ' ' } },
    { question: {}, answer: { en: 'Unasked.' } },
  ];

  it('are those the page shows, the answers without the marks of Markdown', () => {
    expect(asked(graphIn(doc, 'services'))).toEqual([
      ['What?', 'Head\nBold and slanted code, a page, no page.\none\ntwo'],
    ]);
  });

  it('take the default language where the language of the page has no text', () => {
    const [main, other] = doc.languages;
    const partly = structuredClone(doc);
    partly.pages
      .find((p: Doc) => p.key === 'services')
      .sections.find((s: Doc) => s.part === 'faq').content.items = [
      { question: { [main]: 'Q main', [other]: 'Q other' }, answer: { [main]: 'A main' } },
    ];
    expect(asked(graphIn(partly, 'services', { language: other }))).toEqual([
      ['Q other', 'A main'],
    ]);
  });

  it('are only on the page whose `faq` its schema accepts', () => {
    const broken = structuredClone(doc);
    broken.pages
      .find((p: Doc) => p.key === 'services')
      .sections.find((s: Doc) => s.part === 'faq').content.extra = 1;
    expect(asked(graphIn(broken, 'services'))).toBeUndefined();
    expect(asked(graphIn(doc, 'home'))).toBeUndefined();
  });
});

describe('nothing is written', () => {
  it('in a preview and on a `noindex` page', () => {
    const doc = copy('craftsman');
    expect(graphIn(doc, 'home', { preview: true })).toBeNull();
    doc.pages[0].noindex = true;
    expect(graphIn(doc, 'home')).toBeNull();
    const empty = { '@context': CONTEXT, '@graph': [] };
    const page = doc.pages[0];
    const input = { doc, page, language: 'en', data: {}, base: testBase() };
    expect(structuredData(input)).toEqual(empty);
  });
});

/** Words of ratings as the name of a member or the type of a node; a text may say anything. */
function ratings(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(ratings);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([name, inner]) => [
    ...[name, ...(name === '@type' ? [String(inner)] : [])].filter((word) =>
      /rating|review/i.test(word),
    ),
    ...ratings(inner),
  ]);
}

describe('a hostile document', () => {
  const input = { parts: PARTS, samples: SAMPLES, loaded: DATA_SAMPLES };

  it('puts one block at most into a page, without `<`, from addresses of `base` alone', () => {
    let read = 0;
    for (let seed = 0; seed < 60; seed++) {
      const { doc, data } = hostileSite(seed, input);
      for (const page of doc.pages) {
        const language = doc.languages[0] as string;
        const base = testBase();
        const html = renderPage({ doc, pageKey: page.key, language, data, base });
        const found = blocks(html);
        expect(found.length).toBeLessThanOrEqual(1);
        for (const text of found) {
          read++;
          expect(text).not.toContain('<');
          const graph = JSON.parse(text) as Graph;
          expect(ratings(graph)).toEqual([]);
          const addresses = [businessOf(graph).url, ...(crumbs(graph) ?? []).map((c) => c[2])];
          for (const address of addresses) {
            if (address !== undefined) expect(base.given).toContain(address);
          }
        }
      }
    }
    expect(read).toBeGreaterThan(50);
  });

  it('writes no rating, whatever the document holds', () => {
    const [current] = DATA_SAMPLES['profile.current'] ?? [];
    for (const { doc } of EXAMPLE_SITES) {
      for (const language of doc.languages) {
        for (const page of doc.pages) {
          const data = Object.fromEntries(
            page.sections.map((s) => [s.id, { 'profile.current': current }]),
          );
          const graph = graphIn(doc, page.key, { language, data });
          expect(JSON.stringify(graph)).not.toMatch(/rating|review/i);
        }
      }
    }
    const doc = copy('restaurant');
    Object.assign(doc, { aggregateRating: { ratingValue: 5 }, review: [{ '@type': 'Review' }] });
    Object.assign(doc.legal, { ratingValue: '5' });
    Object.assign(doc.pages[0], { aggregateRating: 5 });
    expect(ratings(graphIn(doc, 'home'))).toEqual([]);
  });

  it('has a test for ratings that bites', () => {
    expect(ratings({ '@graph': [{ '@type': 'Rating', aggregateRating: 1 }] })).toEqual([
      'Rating',
      'aggregateRating',
    ]);
  });
});

describe('jsonForScript', () => {
  const texts = [
    ...HOSTILE_TEXTS,
    '<b>',
    '</script>',
    '<!--',
    '</SCRIPT ',
    'a\u2028b\u2029c',
    'high \ud800 and low \udc00',
  ];

  it('leaves no way out of the element, and parsing gives the value back', () => {
    for (const text of texts) {
      const value = {
        name: text,
        mainEntity: [{ name: text, acceptedAnswer: { text } }],
      };
      const json = jsonForScript(value);
      expect([text, /[<>&\u2028\u2029]/.test(json)]).toEqual([text, false]);
      const html = `<head><script type="application/ld+json">${json}</script></head><p>after</p>`;
      const found = blocks(html);
      expect(found).toEqual([json]);
      expect(JSON.parse(found[0] as string)).toEqual(value);
    }
  });

  it('writes each of the five as its escape', () => {
    expect(jsonForScript('<>&\u2028\u2029')).toBe('"\\u003c\\u003e\\u0026\\u2028\\u2029"');
  });

  it('reaches the page as it was written', () => {
    const doc = copy('craftsman');
    const name = 'A </script><!-- <b> & "B" \u2028';
    doc.legal.companyName = name;
    const html = renderPage({ doc, pageKey: 'home', language: 'en', data: {}, base: testBase() });
    const [text = ''] = blocks(html);
    expect(html).toContain(`<script type="application/ld+json">${text}</script>`);
    expect(text).toBe(jsonForScript(JSON.parse(text)));
    expect(businessOf(JSON.parse(text) as Graph).name).toBe(name);
  });
});
