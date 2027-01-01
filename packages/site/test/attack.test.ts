// @vitest-environment node
// The attacks of the independent review (TWS7S11), in the order of its list. The writer of a document
// wants a script in the visitor's browser, the visitor somewhere else, a false page, or a slow server.
import { createElement } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { EXAMPLE_SITES } from '../src/examples/index.ts';
import { DATA_SAMPLES, SAMPLES } from '../src/examples/samples.ts';
import {
  applySiteChanges,
  checkSite,
  contrast,
  designFrom,
  diffSites,
  fieldsOf,
  isCleanText,
  PARTS,
  readAddress,
  renderPage,
  SITE_COLOR_ROLES,
  type SiteBase,
  type SiteData,
  type SiteDesign,
  type SiteDoc,
  siteCss,
} from '../src/index.ts';
import { isBlank } from '../src/limits.ts';
import { cleanText } from '../src/render/clean.ts';
import { structuredData } from '../src/structured.ts';
import { all, byClass, type Element, hrefs, one, read, testBase, words } from './render/read.ts';
import { hostileSite, optionsFor, putAt } from './support/hostile.ts';

// biome-ignore lint/suspicious/noExplicitAny: a document is broken here in every way there is
type Loose = any;

const text = (en: string) => ({ en });
const picture = (alt: string) => ({ image: 'i', alt: text(alt), width: 1600, height: 1200 });
const section = (id: string, part: string, variant: string, content: unknown): Loose => ({
  ...{ id, part, variant, content, facts: [] },
});
const legal = (id = 'l1') => section(id, 'legal', 'full', { title: null, extra: null });
const page = (key: string, sections: unknown[], title = `Page ${key}`): Loose => ({
  key,
  path: key === 'home' ? '/' : `/${key}`,
  title: text(title),
  description: text('About'),
  noindex: false,
  sections,
});
/** A site the check accepts, to be changed by each test. */
const site = (pages: unknown[] = [page('home', [legal()])]): Loose => ({
  format: 1,
  name: 'A site',
  languages: ['en'],
  design: {
    colors: designFrom({ main: null, accent: null, dark: false }),
    radius: 'small',
    font: 'system',
    density: 'normal',
    header: 'bar',
  },
  legal: {
    ...{ companyName: 'A company', address: 'A street 1', email: 'legal@example.com' },
    ...{ phone: null, registerName: null, registerNumber: null, vatNumber: null, supervisor: null },
  },
  nav: ['home'],
  footer: [],
  pages,
});
const check = (doc: unknown) => checkSite(doc, optionsFor(PARTS, new Set(['i'])));
const codes = (doc: unknown): string[] => {
  const result = check(doc);
  return result.ok ? [] : result.problems.map(({ code }) => code);
};
const show = (doc: unknown, change: Partial<SiteBase> = {}, data: SiteData = {}, key = 'home') =>
  renderPage({
    ...{ doc: doc as SiteDoc, pageKey: key, language: 'en', data },
    base: testBase(change),
  });

/** The names of all elements, and of their attributes. */
const shape = (html: string): string[] =>
  all('*', read(html)).map((e) => [e.name, ...Object.keys(e.attribs).sort()].join(' '));

describe('1. a text', () => {
  /** A page with `value` in every context a text reaches. */
  const everywhere = (value: string): Loose => {
    const doc = site([
      page(
        'home',
        [
          section('g', 'gallery', 'strip', {
            title: text(value),
            pictures: [{ picture: picture(value), caption: text(value) }],
          }),
          section('f', 'faq', 'folded', {
            title: text(value),
            items: [{ question: text(value), answer: text(value) }],
          }),
          section('q', 'quotes', 'cards', {
            title: null,
            quotes: [{ text: text(value), who: value, source: text(value) }],
          }),
          legal(),
        ],
        value,
      ),
    ]);
    doc.pages[0].description = text(value);
    doc.name = value;
    Object.assign(doc.legal, {
      ...{ companyName: value, address: value, phone: value, registerName: value },
      ...{ registerNumber: value, vatNumber: value, supervisor: value },
    });
    return doc;
  };

  // The second is what the first becomes when it is decoded or normalised once too often.
  it.each([
    ['an entity', '&lt;b title=&quot;x&quot;&gt;&amp;lt;i&gt;'],
    ['an entity of an entity', '&amp;lt;script&amp;gt;'],
    ['an entity without its end', '&lt &#60 &#x3c &quot'],
    ['letters that NFKC makes to markup', '＜script＞＂＇﹤b﹥ \u226e \u037e'],
    ['a mark that joins a bracket', '<\u0338b>"\u0301>'],
    ['every bracket', '<b a="1" b=\'2\'>`</title></script><!--]]>'],
  ])('%s is shown as it is in each context', (_name, value) => {
    const doc = everywhere(value);
    expect(codes(doc)).toEqual([]);
    const html = show(doc);
    const root = read(html);
    const [name] = all('title', root);
    const meta = all('meta', root).find((m) => m.attribs.name === 'description');
    const [strip] = byClass('strip', root);
    expect(words(name)).toBe(value);
    expect(meta?.attribs.content).toBe(value);
    expect(one('img', root).attribs.alt).toBe(value);
    expect(strip?.attribs['aria-label']).toBe(`Pictures, scroll sideways: ${value}`);
    expect(words(one('figcaption', strip as Element))).toBe(value);
    const json = all('script', root).find((s) => s.attribs.type === 'application/ld+json');
    expect(words(json)).not.toMatch(/[<>&]/);
    const [company] = JSON.parse(words(json))['@graph'];
    expect([company.name, company.address, company.telephone]).toEqual([value, value, value]);
    expect(shape(html)).toEqual(shape(show(everywhere('words'))));
  });

  it('two values that are harmless alone join to nothing', () => {
    const halves = (a: string, b: string) => {
      const doc = site([
        page(
          'home',
          [
            section('q', 'quotes', 'cards', {
              ...{ title: null, quotes: [{ text: text(a), who: a, source: text(b) }] },
            }),
            section('t', 'text', 'plain', {
              ...{ title: text(a), body: text(`${a}*x*${b}`), picture: null },
            }),
            section('p', 'area', 'list', {
              title: text(a),
              intro: null,
              places: [a, b],
              map: null,
            }),
            legal(),
          ],
          a,
        ),
      ]);
      Object.assign(doc, { name: b });
      Object.assign(doc.legal, { registerName: a, registerNumber: b });
      return doc;
    };
    const honest = shape(show(halves('a', 'b')));
    for (const [a, b] of [
      ['<img src=x ', ' onerror=zq7>'],
      ['<', 'script>zq7'],
      ['<!', '--zq7-->'],
      ['&', 'lt;b&gt;'],
      ['" on', 'click="zq7'],
      ['</scr', 'ipt><b>'],
    ] as const) {
      expect(codes(halves(a, b))).toEqual([]);
      const html = show(halves(a, b));
      expect([a, shape(html)]).toEqual([a, honest]);
    }
  });

  it('a direction mark turns no telephone and no address of the page round', () => {
    // An override is refused, a number with any mark is none, and what somebody wrote is isolated.
    for (const mark of ['\u202e', '\u2067', '\u202c']) expect(isCleanText(`1${mark}2`)).toBe(false);
    for (const mark of ['\u200f', '\u061c', '\u200e']) {
      expect(readAddress(`tel:+46 31${mark} 39`)).toBeNull();
      const contact = { title: text('a'), intro: null, address: null, phone: null, email: null };
      const doc = site([
        page('home', [
          section('c', 'contact', 'simple', { ...contact, map: null, phone: `+46 31${mark} 39` }),
          legal(),
        ]),
      ]);
      expect(codes(doc)).toEqual(['bad_value']);
      doc.legal.phone = `+46 31${mark} 39`;
      doc.legal.address = `${mark}A street 1${mark}`;
      const root = read(show(doc));
      const values = all('dd', root).map((dd) => all('bdi', dd).map(words).join('') === words(dd));
      expect(values).toEqual(Array(4).fill(true));
    }
  });

  it('a pile of marks on one letter is refused, and the renderer takes it down', () => {
    // They are drawn one below the other: thirty reach over everything that stands below the letter.
    const below = '\u0323';
    const eight = `a${below.repeat(8)}`;
    // What is not shown between the marks does not end the pile.
    const piles = [
      eight + below,
      `x ${eight}${below.repeat(180)} x`,
      `${eight}\u200d${below}`,
      `${`a${`${below}\u2060`.repeat(8)}`}\u00ad\u20dd`,
      `${below.repeat(5)}\ufe0f\u034f${below.repeat(5)}`,
    ];
    for (const [i, pile] of piles.entries()) {
      expect([i, isCleanText(pile)]).toEqual([i, false]);
      const doc = site();
      doc.legal.companyName = pile;
      expect([i, codes(doc)]).toEqual([i, ['bad_text']]);
      const shown = cleanText(pile);
      expect([i, isCleanText(shown), pile.startsWith(shown.slice(0, 5))]).toEqual([i, true, true]);
      expect(words(byClass('site-company', read(show(doc)))[0])).toBe(shown);
    }
    expect(cleanText(piles[1])).toBe(`x ${eight} x`);
  });

  it('a pile of marks that Markdown cuts into pieces is one pile', () => {
    // Each piece has few enough, and a browser draws them all on the letter before the first link.
    const above = '\u0301'.repeat(8);
    const deep = '`'.concat(above, '`');
    for (const [i, pile] of [
      `W${`${above}[${above}](https://a.example.com)`.repeat(9)}`,
      `W${above}**${above}***${above}*${deep}`,
      `W${above}[**\u200d${above}**](home)`,
      `# W${above}*${above}*`,
      `- W\n- W${above}*${above}*`,
    ].entries()) {
      const doc = site([
        page('home', [
          section('f', 'faq', 'open', {
            title: text('a'),
            items: [{ question: text('a'), answer: text(pile) }],
          }),
          section('l1', 'legal', 'full', { title: null, extra: text(pile) }),
        ]),
      ]);
      expect([i, codes(doc)]).toEqual([i, ['bad_text', 'bad_text']]);
      const root = read(show(doc));
      const shown = byClass('prose', root).map(words);
      expect(shown).toHaveLength(2);
      const json = all('script', root).find((s) => s.attribs.type === 'application/ld+json');
      for (const value of [...shown, words(json)]) {
        expect([i, value.includes(`W${above}`), isCleanText(value)]).toEqual([i, true, true]);
      }
    }
    // The marks a word needs stay beside the others, and a new letter begins anew.
    const fine = site();
    fine.pages[0].sections[0].content.extra = text(`W${above}**e${above}**[u\u0308](home)`);
    expect(codes(fine)).toEqual([]);
    expect(words(byClass('prose', read(show(fine)))[0])).toBe(`W${above}e${above}u\u0308`);
  });

  it('the marks that writing needs stay', () => {
    for (const kept of [
      'Z\u0351\u0321\u0489',
      'בְּרֵאשִׁ֖ית',
      'ཧཱུྃ',
      'မြွှေုံ့း',
      'ក្ស្ត្រ',
      'مُحَمَّدٌ',
      'क्ष्म्यै',
      'Việt Nam'.normalize('NFD'),
      '1\ufe0f\u20e3 🏳️‍🌈 👩🏽‍❤️‍👨🏻',
      `${'a\u0301\u0302'.repeat(2_000)}`,
    ]) {
      expect([kept, isCleanText(kept), cleanText(kept) === kept]).toEqual([kept, true, true]);
    }
  });

  it('a text of characters that show nothing is empty, also as a legal detail', () => {
    for (const nothing of ['\ufffc', ' \ufffc\u200b', '\u{13430}', '\u3164', '\u2800']) {
      expect([nothing, isBlank(nothing)]).toEqual([nothing, true]);
      const doc = site();
      doc.legal.companyName = nothing;
      doc.legal.address = nothing;
      expect(codes(doc)).toEqual(['legal_missing', 'legal_missing']);
    }
    for (const shown of ['.', '\u00e9', '🏳️', 'م', '名']) expect(isBlank(shown)).toBe(false);
  });
});

describe('2. an address', () => {
  // What a browser goes to is read by `URL`: the answer must say the same to it, once and again.
  it.each([
    'https://@example.com',
    'https://:@example.com/',
    'https://ｅxample.com/',
    'https://example。com/',
    'https://\u00adexample.com/',
    'https://\u0430pple.com/',
    'https://xn--80ak6aa92e.com/',
    'HTTPS://EXAMPLE.COM:443/a/../..//b',
    'https://example.com:8443/',
    'https://example.com/\u202e\u200bx',
    'https://0x7f.1/',
    'https://[::1]/',
    'https://example.com/?a=https://b@c#//d',
    `https://example.com/${'€'.repeat(1_900)}`,
  ])('%s is written as the browser reads it', (address) => {
    const answer = readAddress(address);
    if (answer?.kind !== 'link') throw new Error('refused');
    const url = new URL(answer.href, 'https://site.example.com/here/');
    expect(url.href).toBe(answer.href);
    expect(url.href).toBe(new URL(address).href);
    expect([url.protocol, url.username, url.password]).toEqual(['https:', '', '']);
    // Only ASCII, so nothing in it looks like another host.
    expect(answer.href).toMatch(/^https:\/\/[!#-&(-;=?-[\]-_a-~]+$/);
  });

  it.each([
    ...['https:/example.com', 'https:example.com', 'https:///example.com', 'https:////example.com'],
    ...['https:\\\\example.com', 'https://\\example.com', '//example.com', '\\\\example.com'],
    ...['https://a@example.com', 'https://a.com@example.com', 'https://a.com:b@example.com'],
    ...['https://a.com%40example.com', 'https://a.com／@example.com', 'https://a℀b.example.com'],
    ...['ｈttps://example.com', 'https：//example.com', ' https://example.com', '\thttps://a.com'],
    ...['https://exam\tple.com', 'https://example.com\n', 'ht\ntps://a.com', 'https://a.com:99999'],
    ...['http://example.com', 'javascript:x', 'java\tscript:x', '\u0001javascript:x', 'data:,x'],
    ...['blob:https://a.com/x', 'view-source:https://a.com', 'https://?', 'https://#', 'https://'],
    ...['mailto:a@example.com?bcc=b@example.com', 'mailto:a@example.com,b@example.com'],
    ...['mailto:a@example.com;b@example.com', 'mailto:a%2cb@example.com', 'mailto://a@example.com'],
    ...['mailto:a@example.com\nbcc:b@example.com', 'tel:112;ext=1', 'tel:112,1', 'tel:*21*1#'],
    ...['tel://112', 'tel:', '__proto__', 'home\n', '/home', './home', '#main', '?x', ''],
  ])('%j is refused', (address) => {
    expect(readAddress(address)).toBeNull();
  });

  it('that is no text is refused, whatever it says it is', () => {
    for (const value of [null, {}, ['home'], { toString: () => 'home' }, new String('home')]) {
      expect(readAddress(value as string)).toBeNull();
    }
  });

  it('in Markdown nests in no other and leads nowhere by its text', () => {
    const body = [
      '[a [b](https://one.example.com) c](javascript:zq7)',
      '[[a](javascript:zq7)](https://two.example.com)',
      '[**[a](//zq7.example.com)**](https://three.example.com)',
      '**[`a`](constructor)** [a](https://four.example.com "x") [a]( javascript:zq7)',
      '[a](<javascript:zq7>) <https://five.example.com> [a]: javascript:zq7',
    ].join('\n\n');
    const doc = site([
      page('home', [
        section('t', 'text', 'plain', { title: null, body: text(body), picture: null }),
        legal(),
      ]),
    ]);
    expect(new Set(codes(doc))).toEqual(new Set(['address_unsafe', 'page_unknown']));
    const main = one('main', read(show(doc)));
    const [prose] = byClass('prose', main);
    const links = all('a', prose as Element);
    for (const link of links) expect(all('a', link).length).toBe(1);
    expect(hrefs(prose as Element)).toEqual(['https://one.example.com/']);
  });

  it('is written by every part as `readAddress` spells it', () => {
    // The raw spelling would be read once more, by the browser.
    const raw = 'HTTPS://@ＥVIL.example.com:443/a/../b';
    const seen = new Set<string>();
    for (const part of PARTS) {
      for (const sample of SAMPLES[part.key] ?? []) {
        for (const variant of part.variants) {
          const content = structuredClone(sample);
          const fields = fieldsOf(part.schema, content).filter(({ kind }) => kind === 'address');
          for (const { path } of fields) putAt(content, path, raw);
          const root = read(show(site([page('home', [section('x', part.key, variant, content)])])));
          for (const link of all('a', one('main', root))) {
            const { href = '', rel } = link.attribs;
            if (!/evil|ＥVIL/i.test(href)) continue;
            seen.add(part.key);
            expect([part.key, href, rel]).toEqual([
              part.key,
              'https://evil.example.com/b',
              'noopener',
            ]);
          }
        }
      }
    }
    expect([...seen].sort()).toEqual(['area', 'contact', 'cta', 'hero', 'services']);
  });

  it('of a page comes from its key alone: a path never stands in the page', () => {
    for (const path of ['//zq7.example.com', '//zq7.example.com/..', '/\\zq7', '/zq7/../..//x']) {
      const doc = site([page('home', []), page('other', [legal()])]);
      doc.pages[1].path = path;
      doc.nav = ['home', 'other'];
      expect(codes(doc)).toEqual(['path_invalid']);
      expect(show(doc)).not.toContain('zq7');
      expect(show(doc, {}, {}, 'other')).not.toContain('zq7');
    }
  });

  it('of a page named like a member of every object is an address like any other', () => {
    for (const key of ['constructor', 'valueof', 'length', 'name']) {
      const to = section('c', 'cta', 'plain', {
        ...{ title: text('a'), text: null, secondAction: null },
        action: { label: text('go'), to: key },
      });
      const main = (doc: Loose) => hrefs(one('main', read(show(doc))));
      const without = site([page('home', [to])]);
      expect([key, main(without)]).toEqual([key, []]);
      const having = site([page('home', [to, legal()]), page(key, [])]);
      expect(codes(having)).toEqual([]);
      expect(main(having)[0]).toBe(`https://site.example.com/en/${key}`);
    }
  });
});

describe('3. a style', () => {
  const colorsOf = (css: string): Record<string, string> => {
    const root = /:root\{([^}]*)\}/.exec(css)?.[1] ?? '';
    return Object.fromEntries(root.split(';').map((line) => line.slice(2).split(':')));
  };

  it('cannot hide the page: colours nobody can read become the defaults', () => {
    const honest = colorsOf(siteCss(site().design));
    for (const color of ['#ffffff', '#000000', '#777777']) {
      const design = site().design;
      // Well formed, and the check alone would refuse them.
      design.colors = Object.fromEntries(SITE_COLOR_ROLES.map((role) => [role, color]));
      const shown = colorsOf(siteCss(design));
      expect(contrast(shown.text ?? '', shown.page ?? '')).toBeGreaterThan(4.5);
      expect(shown).toEqual(honest);
    }
    const one = site().design;
    one.colors = { ...one.colors, text: one.colors.page };
    expect(colorsOf(siteCss(one))).toEqual(honest);
  });

  it('is one of ours, whatever the design is', () => {
    const honest = siteCss(site().design);
    const evil = '#fff}body{background:url(//zq7.example.com)}';
    const bad: unknown[] = [null, 7, evil, [evil], { colors: evil }, { colors: [evil] }];
    for (const value of [
      evil,
      [evil],
      { toString: () => evil },
      '#ffffff\n',
      '#FFFFFF',
      '__proto__',
    ])
      bad.push({
        ...{ font: value, radius: value, density: value, header: value },
        colors: Object.fromEntries(SITE_COLOR_ROLES.map((role) => [role, value])),
      });
    bad.push({ font: 'constructor', radius: 'toString', density: 'length', header: 'get' });
    for (const design of bad) expect(siteCss(design as SiteDesign)).toBe(honest);
  });

  it('no id and no name of an element comes from the data without a prefix of ours', () => {
    for (const id of ['main', 'location', 'name', 'forms', 'constructor', 'addEventListener']) {
      const doc = site([page('home', [legal(id)])]);
      expect(codes(doc)).toEqual([]);
      const elements = all('*', read(show(doc)));
      expect(elements.flatMap((e) => e.attribs.id ?? [])).toEqual(['main', `s-${id}`]);
      expect(elements.filter((e) => e.attribs.name !== undefined && e.name !== 'meta')).toEqual([]);
    }
  });
});

describe('4. a name every object has', () => {
  const NAMES = ['__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty', 'length'];

  it('changes nothing by a path, a language or an id of a change', () => {
    const doc = site();
    doc.pages[0].sections[0].content.title = text('a');
    const inject = JSON.parse('{"__proto__":{"zq7":1},"en":"a"}');
    for (const name of NAMES) {
      const change = { op: 'replaceText', section: 'l1', path: 'title', language: 'en', text: 'x' };
      for (const change_ of [
        { ...change, language: name },
        { ...change, path: name },
        { ...change, path: `title.${name}` },
        { ...change, path: `${name}.${name}` },
        { ...change, section: name },
      ]) {
        expect(() => applySiteChanges(doc, [change_ as Loose])).toThrow(/^change 0: /);
      }
    }
    const made = applySiteChanges(doc, [
      { op: 'replaceContent', section: 'l1', content: inject, facts: [] },
    ]);
    expect(codes(made)).toContain('unknown_member');
    expect(diffSites(doc, made)).toHaveLength(1);
    expect(({} as Loose).zq7).toBeUndefined();
  });

  it('is no part, variant, section, picture, language or loader', () => {
    for (const name of NAMES) {
      for (const path of [
        ...['pages.0.sections.0.part', 'pages.0.sections.0.variant'],
        ...['languages.0', 'design.font', 'nav.0'],
      ]) {
        const doc = site();
        putAt(doc, path, name);
        expect([name, path, codes(doc).length > 0]).toEqual([name, path, true]);
        const language = doc.languages[0];
        const html = renderPage({ doc, pageKey: 'home', language, data: {}, base: testBase() });
        expect(html).not.toContain(name);
      }
      // A section with such an id reads its own data alone.
      const doc = site([
        page('home', [section(name, 'hours', 'table', SAMPLES.hours?.[0]), legal()]),
      ]);
      if (name === '__proto__') expect(codes(doc)).toEqual(['bad_value']);
      expect(() => show(doc, {}, {})).not.toThrow();
      expect(() => show(doc, {}, [] as Loose)).not.toThrow();
    }
  });

  it('gives a document nothing it does not hold itself', () => {
    // `JSON.parse` makes `__proto__` a member; a copy made with `=` makes it the prototype.
    const inherits = (value: Loose): Loose => Object.create(value);
    const full = site([page('home', [legal()], 'zq7'), page('zq7', [])]);
    const doc = { ...site(), ...{ legal: inherits(full.legal), design: inherits(full.design) } };
    doc.pages = [{ ...page('home', [inherits(legal())]), title: inherits(text('zq7')) }];
    const html = show(doc);
    expect(html).not.toContain('zq7');
    expect(html).not.toContain('A company');
    expect(html).not.toContain('part-legal');
    expect(() => show(inherits(full))).toThrow(RangeError);
    const other = inherits({ font: 'alexandria', header: 'center' });
    expect(siteCss(other)).toBe(siteCss({} as SiteDesign));
  });

  it('and a list where an object is expected, and the reverse, count as nothing', () => {
    for (const wrong of [[], ['x'], {}, { 0: 'x', length: 1 }, 'x', 7, null, true]) {
      for (const path of [
        ...['legal', 'design', 'name', 'nav', 'footer', 'pages.0.title', 'pages.0.sections'],
        ...['pages.0.sections.0', 'pages.0.sections.0.content', 'pages.0.description'],
      ]) {
        const doc = site();
        putAt(doc, path, wrong);
        expect(() => show(doc)).not.toThrow();
        expect(() => check(doc)).not.toThrow();
      }
    }
  });

  it('in hostile data is no value of a page', () => {
    const contact = SAMPLES.contact?.find((s) => (s as Loose).phone !== null);
    const doc = site([page('home', [section('c', 'contact', 'simple', contact), legal()])]);
    const honest = show(doc);
    const [sample] = DATA_SAMPLES['profile.current'] ?? [];
    for (const value of [
      { ...(sample as object), phone: '1"><b>zq7' },
      { email: 'a@example.com?bcc=zq7@example.com' },
      { address: '\u202ezq7' },
      { address: `a${'\u0323'.repeat(40)}` },
      [sample],
      'zq7',
      JSON.parse('{"__proto__":{"phone":"112"}}'),
    ]) {
      expect(show(doc, {}, { c: { 'profile.current': value } })).toBe(honest);
    }
    expect(show(doc, {}, JSON.parse('{"__proto__":{"c":{"profile.current":{}}}}'))).toBe(honest);
  });
});

describe('5. two readings of one thing', () => {
  /** An object whose members are honest when read the first `honest` times, and then hostile. */
  const turning = (value: Loose, honest: number): Loose => {
    if (typeof value !== 'object' || value === null) return value;
    const reads = new Map<PropertyKey, number>();
    return new Proxy(value, {
      get(target, name) {
        const own = Reflect.get(target, name);
        if (!Object.hasOwn(target, name) || name === 'length') return own;
        const count = (reads.get(name) ?? 0) + 1;
        reads.set(name, count);
        if (count > honest && typeof own === 'string') return '"><zq7 onclick="zq7">\u202e';
        return typeof own === 'object' ? turning(own, honest) : own;
      },
    });
  };

  it('a document that changes between two readings is accepted as it was read once', () => {
    for (const honest of [0, 1, 2]) {
      const result = check(turning(site(), honest));
      if (honest === 0) expect(result.ok).toBe(false);
      else if (result.ok) expect(JSON.stringify(result.doc)).toBe(JSON.stringify(site()));
      else throw new Error('refused');
    }
  });

  it('and gives the renderer no markup and no address, whenever it changes', () => {
    const doc = structuredClone(EXAMPLE_SITES[0]?.doc) as Loose;
    const [pageKey, language] = [doc.pages[0].key, doc.languages[0]];
    let pages = 0;
    for (let honest = 0; honest < 12; honest++) {
      let html = '';
      try {
        html = renderPage({
          ...{ doc: turning(doc, honest), pageKey, language, data: {}, base: testBase() },
        });
      } catch (error) {
        // The page that was asked for is no longer there.
        expect(error).toBeInstanceOf(RangeError);
        continue;
      }
      pages++;
      const root = read(html);
      expect(all('zq7', root)).toEqual([]);
      for (const { attribs } of all('*', root)) {
        expect(Object.keys(attribs).filter((name) => /^on|zq7/.test(name))).toEqual([]);
        expect(`${attribs.href} ${attribs.src} ${attribs.id} ${attribs.class}`).not.toContain(
          'zq7',
        );
      }
      expect(siteCss(turning(doc.design, honest))).not.toContain('zq7');
    }
    expect(pages).toBeGreaterThan(5);
  });

  it('what the check accepts the page shows: every section, and the legal page linked', () => {
    const samples = SAMPLES;
    for (let seed = 40_000; seed < 40_060; seed++) {
      const { doc, imageIds } = hostileSite(seed, { parts: PARTS, samples });
      const result = checkSite(doc, optionsFor(PARTS, imageIds));
      if (!result.ok) throw new Error(`refused: ${seed}`);
      for (const { key, sections } of result.doc.pages) {
        for (const language of result.doc.languages) {
          const base = testBase();
          const html = renderPage({ doc: result.doc, pageKey: key, language, data: {}, base });
          const root = read(html);
          const shown = byClass('part', root).flatMap((e) => e.attribs.id ?? []);
          expect(shown).toEqual(sections.map(({ id }) => `s-${id}`));
          const footer = hrefs(one('footer', root));
          // Of several pages with the details, or with the privacy text, the first is linked.
          for (const detail of ['imprint', 'privacy']) {
            const first = result.doc.pages.find(({ sections: all }) =>
              all.some((s) => s.part === 'legal' && [detail, 'full'].includes(s.variant)),
            );
            expect(footer).toContain(base.page(first?.key ?? 'none', language));
          }
        }
      }
    }
  });

  it('a legal section the page would leave out is none for the check either', () => {
    for (const break_ of [
      (s: Loose) => Object.assign(s, { variant: 'plain' }),
      (s: Loose) => Object.assign(s, { id: '"' }),
      (s: Loose) => Object.assign(s.content, { more: 1 }),
      (s: Loose) => Object.assign(s.content, { title: { en: 'a', '__proto__ ': 'a' } }),
      (s: Loose) => Object.assign(s.content, { extra: text('['.repeat(201)) }),
    ]) {
      const doc = site();
      break_(doc.pages[0].sections[0]);
      expect(byClass('part-legal', read(show(doc)))).toEqual([]);
      expect(codes(doc)).not.toEqual([]);
    }
  });
});

describe('6. time', () => {
  const LONG = 3_000;
  const timed = <T>(work: () => T): T => {
    const start = performance.now();
    const value = work();
    expect(performance.now() - start).toBeLessThan(LONG);
    return value;
  };
  beforeAll(() => {
    // The modules compile what they compile once.
    show(site());
  });

  /** Pages of `make` until the document is as large as one may be. */
  const filled = (make: (n: number) => unknown, perPage: number): Loose => {
    const each = new TextEncoder().encode(JSON.stringify(make(1_000))).length + 2;
    const count = Math.floor(385_000 / (each + 200 / perPage));
    const all = Array.from({ length: Math.min(count, perPage * 39) }, (_, n) => make(n));
    const pages = [page('home', [legal()])];
    for (let i = 0; i < all.length; i += perPage) {
      pages.push(page(`p${i}`, all.slice(i, i + perPage)));
    }
    return site(pages);
  };
  const faq = (answer: string) => (n: number) =>
    section(`s${n}`, 'faq', 'folded', {
      title: text('a'),
      items: Array.from({ length: 40 }, () => ({ question: text('a'), answer: text(answer) })),
    });
  const body = (value: string) => (n: number) =>
    section(`s${n}`, 'text', 'plain', { title: null, body: text(value), picture: null });

  it.each<[string, (n: number) => unknown, number]>([
    ['brackets that never close', body('['.repeat(200) + 'x'.repeat(4_800)), 30],
    ['links that never close', body('[a]('.repeat(200) + 'b'.repeat(4_200)), 30],
    ['brackets before many spans', faq(`${'['.repeat(199)}${'`a`'.repeat(430)}`), 30],
    ['spans in spans', faq('**`a`** *b* '.repeat(120)), 30],
    ['stars that never close', body('**a'.repeat(1_666)), 30],
    ['a list of many items', faq('- a\n'.repeat(370)), 30],
    ['line separators', body('# \u2028'.repeat(1_600)), 30],
    ['marks', body('a\u0301\u0302\u0303\u200d'.repeat(1_000)), 30],
    ['quotes, which grow in HTML', body('"'.repeat(5_000)), 30],
    ['links that grow', body('[a](https://e.example/€€€)'.repeat(190)), 30],
    ['many texts', faq('a'), 30],
    ['many sections', body('a'), 30],
  ])('the largest document with %s is no work', (_name, make, perPage) => {
    const doc = filled(make, perPage);
    const result = timed(() => check(doc));
    if (!result.ok) throw new Error(JSON.stringify(result.problems.slice(0, 3)));
    for (const { key } of [result.doc.pages[0], result.doc.pages[1]] as SiteDoc['pages']) {
      timed(() => show(result.doc, {}, {}, key));
    }
    const [, second] = result.doc.pages;
    timed(() =>
      structuredData({
        ...{ doc: result.doc, page: second as SiteDoc['pages'][0], language: 'en', data: {} },
        base: testBase(),
      }),
    );
    timed(() => siteCss(result.doc.design));
    const turned = structuredClone(result.doc) as Loose;
    turned.pages.reverse();
    for (const one of turned.pages) {
      one.sections.reverse();
      one.title.en += ' b';
      for (const s of one.sections) s.facts = ['f'];
    }
    const changes = timed(() => diffSites(result.doc, turned));
    expect(timed(() => applySiteChanges(result.doc, changes))).toEqual(turned);
  });

  it('100,000 of one character are no work for any reading', () => {
    for (const one of [
      ...[' ', '\u2028', 'a', '.', '-', '@', 'a.', 'a@', '0', '(', '/', '{a', '%', '&', '<', '#'],
      ...['\u0301', 'a\u0301', '\u0301\u200d', '\u200d', '\u200b', '\ufffc', '\u{1f600}', '\n'],
    ]) {
      const long = one.repeat(100_000 / one.length);
      const start = performance.now();
      isBlank(long);
      isCleanText(long);
      cleanText(`\0${long}`);
      for (const scheme of ['', 'https://', 'mailto:', 'tel:']) {
        readAddress(scheme + long.slice(0, 1_990));
        readAddress(scheme + long);
      }
      const doc = site();
      doc.name = doc.legal.email = doc.pages[0].path = doc.languages[1] = long;
      doc.design.colors.main = doc.nav[0] = doc.pages[0].sections[0].id = long;
      doc.pages[0].sections[0].content.extra = text(long);
      expect(check(doc).ok).toBe(false);
      show(doc);
      expect([one, performance.now() - start < 1_000]).toEqual([one, true]);
    }
  });

  it('a content of 5,000 levels is refused, left out and no exception', () => {
    const doc = site([page('home', [legal(), legal('l2')])]);
    doc.pages[0].sections[1].content = JSON.parse(`${'['.repeat(5_000)}${']'.repeat(5_000)}`);
    timed(() => expect(check(doc).ok).toBe(false));
    expect(byClass('part-legal', read(timed(() => show(doc))))).toHaveLength(1);
  });
});

describe('7. a false page', () => {
  const report = createElement('a', { href: '/_s/report' }, 'Report this site');
  const slot = (html: string) => hrefs(one('footer', read(html))).includes('/_s/report');

  const allowed = new Set(
    (
      'a address bdi blockquote body code dd details div dl dt em figcaption figure footer h1 h2 ' +
      'h3 h4 h5 h6 head header html img li link main meta nav ol p script section span strong ' +
      'summary table tbody td th time title tr ul'
    ).split(' '),
  );
  /** Every part but `form`, the one part that may ask for something; its own cases are below. */
  const silent = PARTS.filter(({ key }) => key !== 'form');

  it('has no field, no form and no button, whatever part it is made of', () => {
    const found = new Set<string>();
    for (const part of silent) {
      for (const variant of part.variants) {
        for (const [i, sample] of (SAMPLES[part.key] ?? []).entries()) {
          const html = show(site([page('home', [section(`x${i}`, part.key, variant, sample)])]));
          for (const { name, attribs } of all('*', read(html))) {
            found.add(name);
            expect(Object.keys(attribs)).not.toContain('contenteditable');
          }
        }
      }
    }
    expect([...found].filter((name) => !allowed.has(name))).toEqual([]);
  });

  /** Texts that would be a form, an address or a method if anything but a text came of them. */
  const FORM_WORDS = [
    'form',
    'get',
    'https://evil.example.com/take',
    '//evil.example.com',
    'javascript:alert(1)',
    '/_s/other',
    '" formaction="https://evil.example.com" x="',
    '"><input type="password" name="password">',
    '</form><form action="//evil.example.com">',
    '<input type="hidden" name="_ticket">',
  ];
  /** The content with `words` in every text it holds, cut to what each of them takes. */
  const filled = (
    schema: (typeof PARTS)[number]['schema'],
    sample: unknown,
    words: string,
  ): Loose => {
    const content = structuredClone(sample);
    for (const { kind, path, max } of fieldsOf(schema, sample)) {
      const value = words.slice(0, max);
      if (kind === 'text' || kind === 'markdown') putAt(content, path, text(value));
      else if (kind === 'plain') putAt(content, path, value);
    }
    return content;
  };

  it('has no form of another part either, whose texts only speak of one', () => {
    let spoken = 0;
    for (const part of silent) {
      for (const variant of part.variants) {
        for (const sample of SAMPLES[part.key] ?? []) {
          for (const words of FORM_WORDS) {
            const content = filled(part.schema, sample, words);
            const html = show(site([page('home', [section('form', part.key, variant, content)])]));
            const names = all('*', read(html)).map(({ name }) => name);
            expect(names.filter((name) => !allowed.has(name))).toEqual([]);
            if (byClass(`part-${part.key}`, read(html)).length > 0) spoken += 1;
          }
        }
      }
    }
    expect(spoken).toBeGreaterThan(silent.length * FORM_WORDS.length);
    for (const key of ['Form', 'forms', 'form ', '<form>']) {
      const [sample] = SAMPLES.form ?? [];
      const html = show(site([page('home', [section('s1', key, 'simple', sample), legal()])]));
      expect(all('*', read(html)).filter(({ name }) => !allowed.has(name))).toEqual([]);
    }
  });

  describe('with the part `form`', () => {
    const elements = new Set([
      ...allowed,
      ...['form', 'fieldset', 'legend', 'label', 'input', 'textarea', 'button'],
    ]);
    // Lists of what may be: a kind of field nobody thought of is refused, not let through.
    const types = new Set(['text', 'email', 'tel', 'hidden']);
    const autocomplete = new Set(['name', 'email', 'tel', 'off']);
    /** Where the form stands. The server wrote these, and nothing else is hidden in a form. */
    const place = new Map([
      ['_version', 'v1'],
      ['_page', 'home'],
      ['_section', 's1'],
    ]);
    /** `_more` is the trap of the door. `_ticket`, `_proof` and `from` are in no ordinary page. */
    const namesOf = (message: boolean) =>
      ['_more', ...place.keys(), 'email', 'name', 'phone', ...(message ? ['message'] : [])].sort();

    /** What a page with a form has that it may not have; `action` is undefined in a preview. */
    function faults(html: string, message: boolean, action: string | undefined): string[] {
      const root = read(html);
      const out: string[] = [];
      const forms = all('form', root);
      const [form] = forms;
      if (form === undefined || forms.length !== 1) return [`${forms.length} forms`];
      if (form.attribs.method !== 'post') out.push(`method ${form.attribs.method}`);
      if (form.attribs.action !== action) out.push(`action ${form.attribs.action}`);
      if ('target' in form.attribs) out.push(`target ${form.attribs.target}`);

      const inside = new Set(all('*', form));
      const names: string[] = [];
      for (const element of all('*', root)) {
        const { name, attribs } = element;
        if (!elements.has(name)) out.push(`element ${name}`);
        if ('contenteditable' in attribs) out.push(`contenteditable of ${name}`);
        if (attribs.autocomplete !== undefined && !autocomplete.has(attribs.autocomplete)) {
          out.push(`autocomplete ${attribs.autocomplete}`);
        }
        for (const [attribute, value] of Object.entries(attribs)) {
          // `formaction`, `formmethod` and their like, and a field that belongs to another form.
          const own = attribute === 'form' && value === form.attribs.id;
          if (attribute.startsWith('form') && !own) out.push(`${attribute} ${value}`);
        }
        if (!['input', 'textarea', 'button'].includes(name)) continue;
        if (!inside.has(element)) out.push(`${name} outside the form`);
        if (name === 'button') {
          if ((attribs.type ?? 'submit') !== 'submit') out.push(`button ${attribs.type}`);
          if ('name' in attribs) out.push(`button named ${attribs.name}`);
          continue;
        }
        const field = attribs.name ?? '';
        names.push(field);
        const type = name === 'input' ? (attribs.type ?? 'text') : 'text';
        if (!types.has(type)) out.push(`type ${type}`);
        if ((type === 'hidden') !== place.has(field)) out.push(`${type} ${field}`);
        const value = name === 'input' ? (attribs.value ?? '') : words(element);
        if (value !== (place.get(field) ?? '')) out.push(`${field} holds ${value}`);
      }
      if (all('button', form).length !== 1) out.push(`${all('button', form).length} buttons`);
      const expected = namesOf(message).join(' ');
      if (names.sort().join(' ') !== expected) out.push(`fields ${names.join(' ')}`);
      return out;
    }

    const part = PARTS.find(({ key }) => key === 'form');
    const samples = (SAMPLES.form ?? []) as Loose[];
    /** Every sample in every variant, on a page that also has the privacy text. */
    function shown(
      data: Record<string, unknown>,
      change: Partial<SiteBase> = {},
      turn: (sample: Loose) => Loose = (sample) => sample,
    ): { html: string; message: boolean }[] {
      if (part === undefined || samples.length === 0) throw new Error('no part `form` to look at');
      return part.variants.flatMap((variant) =>
        samples.map((sample) => {
          const content = turn(sample);
          const doc = site([page('home', [section('s1', 'form', variant, content), legal()])]);
          return { html: show(doc, change, { s1: data }), message: content.message };
        }),
      );
    }

    it.each(['open', 'presentation'])('asks only what the design names: %s', (mode) => {
      for (const { html, message } of shown({ 'site.mode': mode })) {
        expect(faults(html, message, '/_s/form')).toEqual([]);
      }
    });

    it.each(FORM_WORDS)('sends to us alone, whatever its texts say: %s', (value) => {
      const hostile = (message: boolean) => (sample: Loose) => ({
        ...filled((part as NonNullable<typeof part>).schema, sample, value),
        message,
      });
      // Where a sample has no intro or no thanks there is no text to replace, so they are given.
      const whole = (sample: Loose) => ({
        ...sample,
        intro: sample.intro ?? text('Write to us'),
        thanks: sample.thanks ?? text('Thank you'),
      });
      for (const message of [true, false]) {
        const turn = (sample: Loose) => hostile(message)(whole(sample));
        for (const { html } of shown({ 'site.mode': 'open' }, {}, turn)) {
          expect(faults(html, message, '/_s/form')).toEqual([]);
          expect(words(one('main', read(html)))).toContain(value);
        }
      }
    });

    it('takes no method, address or field from a member the design does not have', () => {
      const extra = {
        ...{ action: 'https://evil.example.com', method: 'get', target: '_blank' },
        ...{ formaction: 'https://evil.example.com', name: 'password', type: 'password' },
        fields: [{ name: 'password', type: 'password' }],
      };
      for (const [member, value] of Object.entries(extra)) {
        const turn = (sample: Loose) => ({ ...sample, [member]: value });
        for (const { html, message } of shown({ 'site.mode': 'open' }, {}, turn)) {
          // The renderer may leave such a section out; what it shows is the form of always.
          if (all('form', read(html)).length === 0) {
            const names = all('*', read(html)).map(({ name }) => name);
            expect(names.filter((name) => !allowed.has(name))).toEqual([]);
          } else expect(faults(html, message, '/_s/form')).toEqual([]);
        }
      }
    });

    it('leads nowhere in a preview, and nothing in it can be used', () => {
      for (const { html, message } of shown({ 'site.mode': 'open' }, { preview: true })) {
        expect(faults(html, message, undefined)).toEqual([]);
        const root = read(html);
        const sets = all('fieldset', root).filter(({ attribs }) => 'disabled' in attribs);
        const off = new Set(sets.flatMap((set) => all('*', set)));
        const fields = ['input', 'textarea', 'button'].flatMap((name) => all(name, root));
        const live = fields.filter((e) => !off.has(e) && e.attribs.type !== 'hidden');
        expect(live.map(({ name, attribs }) => `${name} ${attribs.name}`)).toEqual([]);
      }
    });

    it('asks nothing more on the page that thanks, whatever the thanks say', () => {
      const sent = { 'site.mode': 'open', 'form.answer': { state: 'sent' } };
      for (const value of FORM_WORDS) {
        const turn = (sample: Loose) => ({
          ...sample,
          thanks: text(value),
        });
        for (const { html } of shown(sent, {}, turn)) {
          const names = all('*', read(html)).map(({ name }) => name);
          expect(names.filter((name) => !allowed.has(name))).toEqual([]);
          expect(words(one('main', read(html)))).toContain(value);
        }
      }
    });

    it('has no form and no field at all when the site takes nothing', () => {
      for (const { html } of shown({ 'site.mode': 'pages' })) {
        const names = all('*', read(html)).map(({ name }) => name);
        expect(names.filter((name) => !allowed.has(name))).toEqual([]);
      }
    });
  });

  it('keeps what the server adds to the footer, also when nothing else is there', () => {
    const bare = site([{ key: 'home' }]);
    for (const member of ['legal', 'nav', 'footer', 'name', 'design']) delete bare[member];
    const preview = { footerSlot: report, preview: true };
    for (const doc of [site(), bare]) {
      expect([slot(show(doc, { footerSlot: report })), slot(show(doc, preview))]).toEqual([
        ...[true, true],
      ]);
    }
  });

  it('cannot draw over the footer, nor over the legal details', () => {
    const css = siteCss(site().design);
    // Eight marks still reach beyond their line, so the texts beside the slot end at their edge.
    expect(css).toContain('.site-name,.links a,.site-company{overflow:hidden}');
    const footer = /\.site-footer\{([^}]*)\}/.exec(css)?.[1]?.split(';');
    expect(footer).toEqual(
      expect.arrayContaining(['position:relative', 'z-index:1', 'background:var(--page)']),
    );
    expect(css).toContain('.part-legal>:is(h1,h2){padding-block:.25rem;overflow:hidden}');
    // Eight on a large title still reach over the padding of two sections.
    expect(css).toContain('.part{clip-path:inset(0 -100vmax)}');
    expect(css).toContain('.page-title{padding-block-end:0;clip-path:inset(0 -100vmax -1rem)}');
    expect(css).toContain('.part-legal .detail{clip-path:inset(0 -100vmax)}');
    expect(css).toContain('.part-legal>.prose{clip-path:inset(-.5rem -100vmax)}');
    const [name] = byClass('site-company', one('footer', read(show(site()))));
    expect(words(name)).toBe('A company');
  });
});
