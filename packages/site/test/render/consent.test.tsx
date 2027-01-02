// @vitest-environment node
// The question on visits in a page, and the page `/_s/c` (track TWS3; autobuild/SPEC.md Q45.302):
// what stands there, for whom, in which words, and that no document has a say in it.
import { describe, expect, it } from 'vitest';
import ar from '../../locales/ar.json' with { type: 'json' };
import en from '../../locales/en.json' with { type: 'json' };
import sv from '../../locales/sv.json' with { type: 'json' };
import { EXAMPLE_SITES } from '../../src/examples/index.ts';
import { DATA_SAMPLES, SAMPLES } from '../../src/examples/samples.ts';
import {
  ANSWER_COOKIE,
  type Answer,
  type ConsentPageInput,
  PARTS,
  renderConsentPage,
  renderPage,
  type SiteBase,
  type SiteDoc,
  siteCss,
  VISITOR_COOKIE,
} from '../../src/index.ts';
import { createRenderer } from '../../src/render/page.tsx';
import { hostileSite } from '../support/hostile.ts';
import { intrusions, remembering } from '../support/read-page.ts';
import { ALL_PARTS, TEST_DATA, TEST_SAMPLES } from '../support/test-parts.tsx';
import { all, byClass, type Element, hrefs, ORIGIN, one, read, testBase, words } from './read.ts';

const CATALOGS: Record<string, Record<string, string>> = { ar, en, sv };
const first = EXAMPLE_SITES[0]?.doc as SiteDoc;
const inLanguages = (...languages: string[]): SiteDoc => ({ ...first, languages });
const page = (
  doc: SiteDoc,
  visits: SiteBase['visits'],
  language = doc.languages[0] as string,
  pageKey = 'home',
) => renderPage({ doc, pageKey, language, data: {}, base: testBase({ visits }) });
const QUESTION = /<section class="visits .*?<\/section>/s;
const question = (html: string): Element => {
  const [found] = byClass('visits', read(html));
  if (!found) throw new Error('no question');
  return found;
};
const elements = (root: Element): Element[] =>
  root.children.filter((c): c is Element => 'name' in c);
const field = (input: Element) => [input.attribs.type, input.attribs.name, input.attribs.value];

describe('a page of a site', () => {
  it('without the feature has nothing of it; with it, nothing else is another', () => {
    for (const { doc } of EXAMPLE_SITES) {
      for (const language of doc.languages) {
        for (const { key } of doc.pages) {
          const without = page(doc, null, language, key);
          expect(without).not.toMatch(/visits|_s\/c\b|__Host/);
          const added = Object.entries(CATALOGS[language] ?? {})
            .filter(([name]) => name.startsWith('legal.visits.'))
            .map(([, text]) => `<p>${text}</p>`);
          const taken = (html: string) =>
            added
              .reduce((now, text) => now.replace(text, ''), html.replace(QUESTION, ''))
              .replace(/<li><a id="visits-link".*?<\/a><\/li>/, '');
          expect(taken(page(doc, 'on', language, key))).toBe(without);
          expect(page(doc, 'link', language, key)).toBe(
            page(doc, 'on', language, key).replace(QUESTION, ''),
          );
        }
      }
    }
  });

  it('holds the question hidden, the last before the footer, and no dialog', () => {
    const html = page(first, 'on');
    const section = question(html);
    expect(section.attribs).toEqual({
      class: 'visits on-surface',
      hidden: '',
      'data-module': 'visits',
      role: 'region',
      'aria-labelledby': 'visits-title',
    });
    const body = elements(one('body', read(html))).map(({ name }) => name);
    expect(body.slice(-3)).toEqual(['main', 'section', 'footer']);
    const title = one('h2', section);
    expect(title.attribs).toEqual({ id: 'visits-title', tabindex: '-1' });
    expect(html).not.toMatch(/dialog|aria-modal|autofocus| style=/);
  });

  it('asks in the language of the page, in its direction', () => {
    const doc = inLanguages('sv', 'en', 'ar', 'sv-FI');
    for (const language of doc.languages) {
      const catalog = CATALOGS[language.slice(0, 2)] ?? {};
      const html = page(doc, 'on', language);
      expect(one('html', read(html)).attribs.dir).toBe(language === 'ar' ? 'rtl' : 'ltr');
      const section = question(html);
      expect(words(one('h2', section))).toBe(catalog['visits.title']);
      const said = words(section);
      for (const name of 'stats ads time change accept refuse choose boxStats boxAds save'.split(
        ' ',
      )) {
        expect([name, said.includes(catalog[`visits.${name}`] as string)]).toEqual([name, true]);
      }
      // What the script says stands there too, hidden, each once.
      const waits = all('p', section).filter((p) => 'data-say' in p.attribs);
      expect(waits.map((p) => [p.attribs['data-say'], 'hidden' in p.attribs, words(p)])).toEqual(
        ['signal', 'saving', 'saved', 'later'].map((what) => [
          what,
          true,
          catalog[`visits.${what}`],
        ]),
      );
      expect(all('span', section).filter((e) => 'lang' in e.attribs)).toEqual([]);
    }
  });

  it('marks the English where the catalog lacks the language', () => {
    const section = question(page(inLanguages('fa', 'sv'), 'on', 'fa'));
    const spans = all('span', section).filter((e) => 'lang' in e.attribs);
    for (const span of spans) expect(span.attribs).toEqual({ lang: 'en', dir: 'ltr' });
    const plain = (text: string) => text.replaceAll(' ', '');
    expect(plain(spans.map(words).join(''))).toBe(plain(words(section)));
  });

  it('loads the script wherever it asks, and is the same for two visitors', () => {
    const doc = { ...first, nav: [], pages: first.pages.map((p) => ({ ...p, sections: [] })) };
    expect(page(doc, 'on')).toContain('<script src="/_s/site.js" defer="">');
    for (const none of [null, 'link'] as const) expect(page(doc, none)).not.toContain('site.js');
    expect(page(first, 'on')).toBe(page(structuredClone(first), 'on'));
  });

  it('has the link to the answer last in its footer, also when it names no page', () => {
    for (const visits of ['on', 'link'] as const) {
      const footer = one('footer', read(page(first, visits, 'en')));
      const link = all('a', footer).at(-1);
      expect(link?.attribs).toEqual({ id: 'visits-link', href: '/_s/c?language=en' });
      expect(words(link)).toBe(en['frame.visits']);
    }
    const bare = { ...first, footer: [], pages: first.pages.map((p) => ({ ...p, sections: [] })) };
    expect(hrefs(one('footer', read(page(bare, 'on'))))).toEqual(['/_s/c']);
  });
});

describe('the form', () => {
  const section = question(page(first, 'on'));
  const [whole, choice] = all('form', section) as [Element, Element];

  it('has three buttons of one class: accept, refuse, and the one that opens the boxes', () => {
    const buttons = all('button', whole);
    expect(buttons.map((b) => b.attribs)).toEqual(
      ['all', 'none'].map((value) => ({ type: 'submit', class: 'action', name: 'what', value })),
    );
    expect(one('summary', section).attribs).toEqual({ class: 'action' });
    expect(one('details', section).attribs).toEqual({});
    // In one row of the style sheet, in this order.
    const [row] = byClass('visits-buttons', section) as [Element];
    expect(elements(row)).toEqual([whole, one('details', section)]);
  });

  it('has two boxes, none ticked, in a form of their own: Enter in a box never accepts', () => {
    const boxes = all('input', choice).filter((input) => input.attribs.type === 'checkbox');
    expect(boxes.map(field)).toEqual([
      ['checkbox', 'stats', '1'],
      ['checkbox', 'ads', '1'],
    ]);
    expect(page(first, 'on')).not.toContain('checked');
    expect(all('button', choice).map((b) => [b.attribs.name, b.attribs.value])).toEqual([
      ['what', 'chosen'],
    ]);
  });

  it('sends to our own address what the door wants, and no ticket', () => {
    for (const form of [whole, choice]) {
      expect(form.attribs).toEqual({ method: 'post', action: '/_s/c' });
      const rest = all('input', form).filter((input) => input.attribs.type !== 'checkbox');
      expect(rest.map(field)).toEqual([
        ['hidden', 'language', 'sv'],
        ['hidden', '_version', 'v1'],
        ['hidden', '_page', 'home'],
        ['hidden', '_section', 'consent'],
        ['text', '_more', undefined],
      ]);
      // The trap: in no view, no order of the keyboard, and not read out.
      expect(rest.at(-1)?.attribs).toHaveProperty('hidden');
    }
  });

  it('leads to the privacy text where the site has one', () => {
    const legal = first.pages.find((p) =>
      p.sections.some((s) => s.part === 'legal' && s.variant !== 'imprint'),
    )?.key;
    expect(hrefs(section)).toEqual([`${ORIGIN}/sv/${legal}`]);
    const without = first.pages.map((p) => ({
      ...p,
      sections: p.sections.filter((s) => s.part !== 'legal'),
    }));
    expect(hrefs(question(page({ ...first, pages: without }, 'on')))).toEqual([]);
  });
});

describe('the page /_s/c', () => {
  const TODAY = '20270101';
  const show = (given: Partial<ConsentPageInput> = {}, visits: SiteBase['visits'] = 'on') => {
    const input = { doc: first, language: 'en', answer: null, today: TODAY, signal: false };
    const html = renderConsentPage({ ...input, base: testBase({ visits }), ...given });
    return { html, dom: read(html), main: one('main', read(html)) };
  };
  const answer = (what: Answer['what'], basis: Answer['basis'], day = TODAY): Answer => ({
    wording: 1,
    day,
    what,
    basis,
  });
  /** Which texts of the catalog are paragraphs of the page. */
  const says = (given: Partial<ConsentPageInput>, visits?: SiteBase['visits']) => {
    const shown = all('p', show(given, visits).main).map(words);
    return Object.entries(en)
      .filter(([name, text]) => name.startsWith('visits.') && shown.includes(text))
      .map(([name]) => name.slice('visits.'.length));
  };
  const ASKS = ['ads', 'stats'];

  it('is a page of the site with a title of ours, and no page of the document', () => {
    const { html, dom, main } = show();
    expect(all('h1', dom).map(words)).toEqual(['Cookie choices']);
    expect(words(one('title', dom))).toBe(`Cookie choices – ${first.name}`);
    expect(html).toContain('<meta name="robots" content="noindex"/>');
    expect(html).not.toMatch(/canonical|hreflang="x-default"|data-page/);
    expect(byClass('site-name', dom)).toHaveLength(1);
    // The form is the one of the pages, and the hidden question is not there a second time.
    expect(byClass('visits', dom)).toEqual([]);
    const own = all('form', main).map((form) => all('input', form).map(field));
    const inPage = all('form', question(page(first, 'on', 'en'))).map((f) =>
      all('input', f).map(field),
    );
    expect(own).toEqual(inPage);
    expect(one('details', main).attribs).toEqual({});
    expect(html).not.toMatch(/ style=|_ticket/);
    // The script, which adds a signal only it can see, finds the forms.
    expect(html).toContain('<script src="/_s/site.js" defer="">');
    expect(all('form', byClass('visits-page', dom)[0] as Element)).toHaveLength(2);
    expect(byClass('visits-page', dom)[0]?.attribs['data-module']).toBe('answers');
  });

  it('is there in every language of the site, one link each', () => {
    const { dom } = show({ language: 'sv' });
    const nav = byClass('site-languages', dom)[0] as Element;
    expect(hrefs(nav)).toEqual(['/_s/c', '/_s/c?language=en']);
    expect(all('h1', dom).map(words)).toEqual(['Cookieval']);
    const rtl = show({ doc: inLanguages('en', 'ar'), language: 'ar' });
    expect(one('html', rtl.dom).attribs).toEqual({ lang: 'ar', dir: 'rtl' });
    expect(() => show({ language: 'de' })).toThrow(RangeError);
  });

  it.each<[string, Answer | null, boolean, string[]]>([
    ['no answer', null, false, ['nowOpen']],
    ['no answer, with the signal', null, true, ['signal']],
    ['a refusal', answer('none', 'no'), false, ['nowNone']],
    ['a refusal, with the signal', answer('none', 'no'), true, ['nowNone', 'signal']],
    ['a refusal of long ago', answer('none', 'no', '20250101'), false, ['nowNone']],
    ['statistics', answer('stats', 'yes'), false, ['nowStats']],
    ['both', answer('all', 'yes'), false, ['nowAll']],
    ['a yes from before the signal', answer('all', 'yes'), true, ['signal']],
    ['a yes in spite of the signal', answer('all', 'over'), true, ['nowAll', 'nowOver']],
    ['the same without the signal now', answer('stats', 'over'), false, ['nowStats']],
    ['a yes that ran out', answer('all', 'yes', '20260101'), false, ['nowOpen']],
    ['a yes to other words', { ...answer('all', 'yes'), wording: 2 }, false, ['nowOpen']],
    ['nobody asked', answer('all', 'unasked'), false, ['nowUnasked']],
    ['nobody asked, with the signal', answer('all', 'unasked'), true, ['signal']],
  ])('says the present answer: %s', (_what, given, signal, expected) => {
    expect(says({ answer: given, signal })).toEqual([...ASKS, ...expected].sort());
  });

  it('ticks what somebody allowed, never what nobody was asked', () => {
    const ticked = (given: Answer | null, signal = false) =>
      all('input', show({ answer: given, signal }).main)
        .filter((input) => 'checked' in input.attribs)
        .map((input) => input.attribs.name);
    expect(ticked(answer('all', 'yes'))).toEqual(['stats', 'ads']);
    expect(ticked(answer('stats', 'over'), true)).toEqual(['stats']);
    for (const none of [
      null,
      answer('none', 'no'),
      answer('all', 'unasked'),
      answer('all', 'yes', '20260101'),
    ]) {
      expect(ticked(none)).toEqual([]);
    }
    expect(ticked(answer('all', 'yes'), true)).toEqual([]);
  });

  it('says what became of the answer', () => {
    expect(says({ said: 'saved', answer: answer('none', 'no') })).toContain('saved');
    expect(says({ said: 'later' })).toContain('later');
  });

  it('offers the refusal alone where the site keeps nothing new, and says so', () => {
    for (const visits of ['link', null] as const) {
      const { main } = show({}, visits);
      expect(all('button', main).map((b) => b.attribs.value)).toEqual(['none']);
      expect(all('details', main)).toEqual([]);
      expect(says({}, visits)).toEqual(['closed', 'nowOpen']);
      // The sentence of the signal offers a yes, which nobody can give here.
      const refused = answer('none', 'no');
      expect(says({ signal: true }, visits)).toEqual(['closed']);
      expect(says({ signal: true, answer: refused }, visits)).toEqual(['closed', 'nowNone']);
    }
  });

  const place = { versionId: 'v0', pageKey: 'about', sectionId: 'consent' };

  it('asks the question of the door with the same words and its ticket, and one button', () => {
    const body = {
      what: ['chosen'],
      stats: ['1'],
      signal: ['1'],
      language: ['en'],
      from: ['/a?b="><script>'],
      other: ['not ours'],
    };
    const { html, main } = show({ asks: { why: 'confirm', ticket: 't"1', place, body } });
    expect(all('form', main)).toHaveLength(1);
    expect(all('input', main).map(field)).toEqual([
      ['hidden', 'what', 'chosen'],
      ['hidden', 'stats', '1'],
      ['hidden', 'signal', '1'],
      ['hidden', 'language', 'en'],
      ['hidden', 'from', '/a?b="><script>'],
      ['hidden', '_ticket', 't"1'],
      ['hidden', '_version', 'v0'],
      ['hidden', '_page', 'about'],
      ['hidden', '_section', 'consent'],
      ['text', '_more', undefined],
    ]);
    expect(html).not.toContain('"><script>');
    expect(all('button', main).map(words)).toEqual([en['visits.confirmed']]);
    expect(words(one('strong', main))).toBe(en['visits.boxStats']);
    expect(hrefs(main)).toEqual(['/_s/c?language=en']);
  });

  it.each<[Record<string, string[]>, 'accept' | 'refuse' | 'boxStats']>([
    [{ what: ['all'] }, 'accept'],
    [{ what: ['none'], stats: ['1'] }, 'refuse'],
    [{ what: ['chosen'], stats: ['1'], ads: ['1'] }, 'accept'],
    [{ what: ['chosen'], ads: ['1'] }, 'refuse'],
    [{ what: ['chosen'] }, 'refuse'],
  ])('names the answer that waits for its confirmation: %j', (body, name) => {
    const { main } = show({ asks: { why: 'confirm', ticket: 't', place, body } });
    expect(words(one('strong', main))).toBe(en[`visits.${name}`]);
  });

  it('shows the whole question once more, with the ticket, for other words and for none', () => {
    const again = show({ asks: { why: 'again', ticket: 't2', place, body: { what: ['all'] } } });
    expect(all('p', again.main).map(words)).toContain(en['visits.again']);
    for (const what of [['all', 'none'], ['x'], undefined]) {
      const body: Record<string, string[]> = what ? { what } : {};
      const { main } = show({ asks: { why: 'confirm', ticket: 't2', place, body } });
      for (const shown of [main, again.main]) {
        const tickets = all('input', shown).filter((input) => input.attribs.name === '_ticket');
        expect(tickets.map((input) => input.attribs.value)).toEqual(['t2', 't2']);
        expect(all('button', shown).map((b) => b.attribs.value)).toEqual(['all', 'none', 'chosen']);
      }
    }
  });
});

describe('a hostile document', () => {
  const input = {
    parts: ALL_PARTS,
    samples: TEST_SAMPLES,
    loaded: { ...DATA_SAMPLES, ...TEST_DATA },
  };
  const render = createRenderer(ALL_PARTS);
  const honest = (language: string, privacy: string | undefined) => {
    const html = page(inLanguages(language), 'on', language).match(QUESTION)?.[0] ?? '';
    // The one thing that differs: whether and where the privacy text stands.
    return privacy === undefined ? html : html.replace(/href="https:[^"]*"/, privacy);
  };

  it('changes no word of the question and of the link, and adds nothing to either', () => {
    let asked = 0;
    for (let seed = 0; seed < 60; seed++) {
      const site = hostileSite(seed, input);
      const { doc } = site;
      const language = doc.languages[seed % doc.languages.length] as string;
      const pageKey = doc.pages[0]?.key as string;
      const base = remembering(testBase({ visits: 'on' }));
      const html = render({ doc, pageKey, language, data: site.data, base });
      const twinOf = { doc: site.twin, pageKey, language, data: site.twinData };
      const twin = render({ ...twinOf, base: testBase({ visits: 'on' }) });
      const origin = { base, doc, data: site.data, twin, parts: ALL_PARTS };
      expect([seed, intrusions(html, origin)]).toEqual([seed, []]);
      const own = html.match(QUESTION)?.[0] ?? '';
      const named = own.match(/href="https:[^"]*"/)?.[0];
      const fields = (text: string) => text.replaceAll(/name="_page" value="[^"]*"/g, '');
      const expected = honest(language, named);
      if (named !== undefined) {
        asked++;
        expect(fields(own)).toBe(fields(expected));
      }
      const dom = read(html);
      const ids = all('*', dom).flatMap((e) => (e.attribs.id ? [e.attribs.id] : []));
      for (const id of ['visits-title', 'visits-link']) {
        expect(ids.filter((found) => found === id)).toHaveLength(1);
      }
    }
    expect(asked).toBeGreaterThan(30);
  });

  it('cannot take the place of the page /_s/c, nor write into it', () => {
    for (let seed = 0; seed < 30; seed++) {
      const { doc, twin } = hostileSite(seed, {
        parts: PARTS,
        samples: SAMPLES,
        loaded: DATA_SAMPLES,
      });
      const language = doc.languages[0] as string;
      const state = { language, answer: null, today: '20270101', signal: true };
      const base = remembering(testBase({ visits: 'on' }));
      const html = renderConsentPage({ doc, base, ...state });
      const other = renderConsentPage({ doc: twin, base: testBase({ visits: 'on' }), ...state });
      expect([seed, intrusions(html, { base, doc, data: {}, twin: other })]).toEqual([seed, []]);
      const mainOf = (text: string) => text.match(/<main.*<\/main>/s)?.[0];
      expect(mainOf(html)).toBe(mainOf(other));
    }
  });
});

describe('the words', () => {
  const texts = (catalog: Record<string, string>, prefix: string) =>
    Object.entries(catalog).filter(([name]) => name.startsWith(prefix));

  it('name the link of the footer as it is written there, in each language', () => {
    for (const catalog of Object.values(CATALOGS)) {
      const link = catalog['frame.visits'] as string;
      for (const name of ['visits.change', 'legal.visits.unasked', 'legal.visits.back']) {
        expect(catalog[name]).toMatch(new RegExp(`[“”«]${link}[”»]`));
      }
    }
  });

  it('say the same times in each language, and the cookies by their names', () => {
    const numbers = (text = '') => (text.match(/\d+/g) ?? []).sort();
    for (const catalog of Object.values(CATALOGS)) {
      for (const [name, text] of [...texts(en, 'visits.'), ...texts(en, 'legal.visits.')]) {
        expect([name, numbers(catalog[name])]).toEqual([name, numbers(text)]);
      }
      expect(numbers(catalog['visits.time'])).toEqual(['400', '90']);
      expect(numbers(catalog['legal.visits.cookies'])).toEqual(['365', '365', '400']);
      expect(numbers(catalog['legal.visits.time'])).toEqual(['25', '25', '400', '400', '90']);
      for (const cookie of [ANSWER_COOKIE, VISITOR_COOKIE]) {
        expect(catalog['legal.visits.cookies']).toContain(cookie);
      }
    }
  });
});

it('the style sheet never shows what is hidden, and lays the question over the lower edge', () => {
  const css = siteCss(first.design);
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, at = '', is = '']) => [at, is]);
  const own = rules.filter(([at]) => at === '.visits' || at === '.on-surface').map(([, is]) => is);
  expect(own).toHaveLength(2);
  for (const is of own) expect(is).not.toMatch(/(?:^|;)display:/);
  expect(own.join()).toMatch(/position:sticky;.*inset-block-end:0;/);
  // Room for it is kept around what stands in the page, never at the edge of the window: each step of
  // the focus inside the question would push the page on (KWS2 looks at it in a browser).
  expect(css).not.toContain('scroll-padding');
  const room = rules.filter(([, is]) => is?.includes('scroll-margin-block-end')).map(([at]) => at);
  expect(room).toEqual(['body:has(>.visits:not([hidden])) :is(.site-header,main) *']);
});
