// @vitest-environment node
// The frame of a page, read back with htmlparser2.
import { describe, expect, it } from 'vitest';
import { EXAMPLE_SITES } from '../../src/examples/index.ts';
import { renderPage, type SiteBase, type SiteData } from '../../src/index.ts';
import { createRenderer } from '../../src/render/page.tsx';
import { PAGE_PARTS, testSite } from '../support/test-parts.tsx';
import { all, byClass, hrefs, ORIGIN, one, read, testBase, words } from './read.ts';

const render = createRenderer(PAGE_PARTS);
type Doc = ReturnType<typeof testSite>;

function show(
  change: (doc: Doc) => void = () => {},
  options: { page?: string; language?: string; base?: Partial<SiteBase>; data?: SiteData } = {},
) {
  const doc = testSite();
  change(doc);
  const { page = 'home', language = 'sv', base, data = {} } = options;
  const html = render({ doc, pageKey: page, language, data, base: testBase(base) });
  return { html, dom: read(html) };
}
const meta = (dom: ReturnType<typeof read>, name: string) =>
  all('meta', dom)
    .filter((m) => m.attribs.name === name)
    .map((m) => m.attribs.content);
const links = (dom: ReturnType<typeof read>, rel: string) =>
  all('link', dom).filter((l) => l.attribs.rel === rel);
const hero = (title: unknown, id = 'h0') => ({
  id,
  part: 'hero',
  variant: 'plain',
  content: { title, action: null },
  facts: [],
});
const pictures = (id: string, widths: number[]) => ({
  id,
  part: 'pictures',
  variant: 'plain',
  content: {
    pictures: widths.map((width) => ({ image: 'img-1', alt: { sv: 'x' }, width, height: 100 })),
  },
  facts: [],
});

describe('the caller', () => {
  it('must name a page and a language the site has', () => {
    const call = (pageKey: string, language: string, doc: unknown = testSite()) =>
      render({ doc: doc as Doc, pageKey, language, data: {}, base: testBase() });
    expect(() => call('nowhere', 'sv')).toThrow(RangeError);
    expect(() => call('home', 'de')).toThrow(RangeError);
    expect(() => call('home', 'sv-SE')).toThrow(RangeError);
    expect(() => call('constructor', 'sv')).toThrow(RangeError);
    for (const doc of [null, 1, [], {}]) {
      expect(() => call('home', 'sv', doc)).toThrow(RangeError);
    }
  });

  it('gets the parts of the package from `renderPage`', () => {
    for (const { doc } of EXAMPLE_SITES) {
      for (const page of doc.pages) {
        for (const language of doc.languages) {
          const html = renderPage({ doc, pageKey: page.key, language, data: {}, base: testBase() });
          const dom = read(html);
          expect(one('html', dom).attribs).toEqual({
            lang: language,
            dir: language === 'ar' ? 'rtl' : 'ltr',
          });
          expect(all('h1', dom)).toHaveLength(1);
        }
      }
    }
  });
});

describe('the head', () => {
  it('starts with the character set, also with a preload of long addresses', () => {
    const image = (id: string, width: number) => `${ORIGIN}/${'x'.repeat(400)}/${id}/${width}`;
    const { html, dom } = show((d) => d.pages[0].sections.unshift(pictures('p', [4000])), {
      base: { image },
    });
    expect(html.startsWith('<!DOCTYPE html><html ')).toBe(true);
    expect(links(dom, 'preload')).toHaveLength(1);
    expect(one('head', dom).children[0]).toMatchObject({
      name: 'meta',
      attribs: { charset: 'utf-8' },
    });
    const end = html.indexOf('>', html.search(/charset/i));
    expect(Buffer.byteLength(html.slice(0, end), 'utf8')).toBeLessThan(1024);
  });

  it('has a title of page and site, or of the site alone when they are equal', () => {
    expect(words(one('title', show().dom))).toBe('home sv – A site');
    expect(words(one('title', show(undefined, { language: 'en', page: 'about' }).dom))).toBe(
      'about en – A site',
    );
    const same = show((d) => {
      d.pages[0].title = { sv: 'A site' };
    });
    expect(words(one('title', same.dom))).toBe('A site');
    const none = show((d) => {
      d.pages[0].title = {};
    });
    expect(words(one('title', none.dom))).toBe('A site');
  });

  it('has the description, the viewport, the style sheet and the canonical address', () => {
    const { dom } = show(undefined, { language: 'en', page: 'about' });
    expect(meta(dom, 'description')).toEqual(['About about en']);
    expect(meta(dom, 'viewport')).toEqual(['width=device-width, initial-scale=1']);
    expect(links(dom, 'stylesheet').map((l) => l.attribs.href)).toEqual(['/_s/site.css']);
    expect(links(dom, 'canonical').map((l) => l.attribs.href)).toEqual([`${ORIGIN}/en/about`]);
    expect(links(dom, 'alternate').map((l) => [l.attribs.hreflang, l.attribs.href])).toEqual([
      ['sv', `${ORIGIN}/sv/about`],
      ['en', `${ORIGIN}/en/about`],
      ['x-default', `${ORIGIN}/sv/about`],
    ]);
    const without = show((d) => {
      d.pages[0].description = { sv: ' ' };
    });
    expect(meta(without.dom, 'description')).toEqual([]);
  });

  it('is `noindex` for such a page and in a preview, which has no public address', () => {
    expect(meta(show().dom, 'robots')).toEqual([]);
    const hidden = show((d) => {
      d.pages[0].noindex = true;
    });
    expect(meta(hidden.dom, 'robots')).toEqual(['noindex']);
    expect(links(hidden.dom, 'canonical')).toHaveLength(1);
    const preview = show(undefined, { base: { preview: true } });
    expect(meta(preview.dom, 'robots')).toEqual(['noindex']);
    expect(links(preview.dom, 'canonical')).toEqual([]);
    expect(links(preview.dom, 'alternate')).toEqual([]);
  });

  it('loads the script, deferred, only when the page names a module', () => {
    // The block of structured data is read and never run: every page has one, without a `src`.
    const scripts = (dom: ReturnType<typeof read>) => {
      const found = all('script', dom).map((s) => s.attribs);
      const isData = (a: Record<string, string>) => a.type === 'application/ld+json';
      expect(found.filter(isData)).toEqual([{ type: 'application/ld+json' }]);
      return found.filter((a) => !isData(a));
    };
    const bare = (d: Doc) => {
      d.nav = [];
    };
    expect(scripts(show(bare).dom)).toEqual([]);
    expect(scripts(show().dom)).toEqual([{ src: '/_s/site.js', defer: '' }]);
    const module = show((d) => {
      bare(d);
      d.pages[0].sections.push(pictures('p', [100]));
    });
    expect(scripts(module.dom)).toHaveLength(1);
    expect(byClass('part-pictures', module.dom)[0]?.attribs).toEqual({
      id: 's-p',
      class: 'part part-pictures v-plain',
      'data-module': 'pictures',
    });
  });
});

describe('the body', () => {
  it('has landmarks, those of one kind with different names, and a skip link first', () => {
    const { dom } = show();
    for (const name of ['header', 'main', 'footer']) expect(all(name, dom)).toHaveLength(1);
    expect(all('nav', dom).map((n) => n.attribs['aria-label'])).toEqual([
      'Huvudmeny',
      'Språk',
      'Fler sidor',
    ]);
    const [skip] = all('a', dom);
    expect([skip?.attribs.href, words(skip)]).toEqual(['#main', 'Hoppa till innehållet']);
    expect(one('main', dom).attribs.id).toBe('main');
  });

  it('names its page and its version', () => {
    expect(one('body', show().dom).attribs).toEqual({ 'data-page': 'home', 'data-version': 'v1' });
    const { dom } = show(undefined, { page: 'about', base: { version: null } });
    expect(one('body', dom).attribs).toEqual({ 'data-page': 'about' });
  });

  it('has the same links in the wide menu and in the one that opens without script', () => {
    const { dom } = show(
      (d) => {
        d.nav = ['about', 'home', 'about', 'nowhere', 'constructor'];
      },
      { page: 'about' },
    );
    const details = one('details', dom);
    expect(details.attribs).toEqual({ class: 'menu-narrow', 'data-module': 'menu' });
    expect(words(one('summary', details))).toBe('Meny');
    const wide = byClass('menu-wide', dom)[0];
    const read = (root: typeof details | undefined) =>
      root &&
      all('a', root).map((a) => [a.attribs.href, a.attribs['aria-current'] ?? null, words(a)]);
    expect(read(wide)).toEqual([
      [`${ORIGIN}/sv/about`, 'page', 'about sv'],
      [`${ORIGIN}/sv/home`, null, 'home sv'],
    ]);
    expect(read(details)).toEqual(read(wide));
  });

  it('leads from the name of the site to the page at `/`, if there is one', () => {
    const [name] = byClass('site-name', show(undefined, { page: 'about' }).dom);
    expect([name?.name, name?.attribs.href, words(name)]).toEqual([
      'a',
      `${ORIGIN}/sv/home`,
      'A site',
    ]);
    const without = show((d) => {
      d.pages[0].path = '/start';
    });
    expect(byClass('site-name', without.dom)[0]?.name).toBe('span');
  });

  it('links the page in every language, each by its own name', () => {
    const { dom } = show(
      (d) => {
        d.languages = ['sv', 'ar', 'en-GB', 'en-US', 'xx'];
      },
      { page: 'about' },
    );
    const nav = byClass('site-languages', dom)[0];
    expect(nav && all('a', nav).map((a) => [a.attribs, words(a)])).toEqual(
      (
        [
          ['sv', 'ltr', 'Svenska'],
          ['ar', 'rtl', 'العربية'],
          ['en-GB', 'ltr', 'English (GB)'],
          ['en-US', 'ltr', 'English (US)'],
          ['xx', 'ltr', 'xx'],
        ] as const
      ).map(([lang, dir, name]) => [
        {
          href: `${ORIGIN}/${lang}/about`,
          lang,
          dir,
          hreflang: lang,
          ...(lang === 'sv' ? { 'aria-current': 'true' } : {}),
        },
        name,
      ]),
    );
    const single = show((d) => {
      d.languages = ['sv'];
    });
    expect(byClass('site-languages', single.dom)).toEqual([]);
  });

  it('marks the English of the catalog in a language the catalog lacks', () => {
    const { dom } = show(
      (d) => {
        d.languages = ['fa', 'sv'];
      },
      { language: 'fa' },
    );
    expect(one('html', dom).attribs).toEqual({ lang: 'fa', dir: 'rtl' });
    const [skip] = all('a', dom);
    expect(skip && one('span', skip).attribs).toEqual({ lang: 'en', dir: 'ltr' });
  });
});

describe('the one h1', () => {
  it('is the title of the page without a hero in first place', () => {
    const { dom } = show((d) => d.pages[0].sections.push(hero({ sv: 'Late' })));
    expect(all('h1', dom).map(words)).toEqual(['home sv']);
    expect(all('h2', dom).map(words)).toContain('Late');
  });

  it('is written by a hero in first place, and no second one', () => {
    const { dom } = show((d) =>
      d.pages[0].sections.unshift(hero({ sv: 'First' }), hero({ sv: 'Second' }, 'h1')),
    );
    expect(all('h1', dom).map(words)).toEqual(['First']);
    expect(all('h2', dom).map(words)).toContain('Second');
  });

  it('counts the first section that is shown, and is there with an empty title too', () => {
    const { dom } = show((d) => {
      d.pages[0].sections = [
        { ...hero({ sv: 'Refused' }), content: 1 },
        hero({ sv: ' ' }),
        ...d.pages[0].sections,
      ];
    });
    expect(all('h1', dom).map(words)).toEqual(['home sv']);
  });
});

describe('the footer', () => {
  const footer = (change: (doc: Doc) => void) => one('footer', show(change).dom);
  const legal = (variant: string, content: unknown = { title: { sv: 'x' } }) => ({
    id: `l-${variant}`,
    part: 'legal',
    variant,
    content,
    facts: [],
  });
  const at = (key: string) => `${ORIGIN}/sv/${key}`;

  it('links the legal details and the privacy text also when it names nothing, once', () => {
    for (const list of [[], ['legal'], ['legal', 'legal'], null]) {
      const found = footer((d) => {
        d.footer = list;
      });
      expect(hrefs(found)).toEqual([at('legal')]);
    }
  });

  it('keeps its own order and adds what is missing, from two pages too', () => {
    const two = (d: Doc) => {
      d.pages[2].sections = [legal('imprint')];
      d.pages.push({ ...d.pages[2], key: 'privacy', path: '/p', sections: [legal('privacy')] });
    };
    expect(
      hrefs(
        footer((d) => {
          two(d);
          d.footer = [];
        }),
      ),
    ).toEqual([at('legal'), at('privacy')]);
    expect(
      hrefs(
        footer((d) => {
          two(d);
          d.footer = ['privacy', 'about'];
        }),
      ),
    ).toEqual([at('privacy'), at('about'), at('legal')]);
  });

  it('cannot be led to a page that does not show them', () => {
    const change = (sections: unknown[]) => (d: Doc) => {
      d.footer = [];
      d.pages[1].sections = sections;
    };
    const taken = { ...hero({ sv: 'x' }), id: 'l-full' };
    for (const sections of [
      [legal('full', { title: 1 })],
      [legal('other')],
      [taken, legal('full')],
      [{ ...legal('full'), id: '"' }],
    ]) {
      expect(hrefs(footer(change(sections)))).toEqual([at('legal')]);
    }
    expect(hrefs(footer(change([legal('full')])))).toEqual([at('about')]);
  });

  it('names a legal page without a visible title from the catalog', () => {
    const found = footer((d) => {
      d.footer = [];
      d.pages[2].title = { sv: String.fromCharCode(0x200b), en: '' };
    });
    expect(all('a', found).map(words)).toEqual(['Företagsuppgifter']);
  });

  it('has the name of the company and what the server adds', () => {
    const { dom } = show(undefined, { base: { footerSlot: <a href="/_s/report">Report</a> } });
    const found = one('footer', dom);
    expect(all('p', found).map(words)).toEqual(['A']);
    expect(hrefs(found)).toEqual([at('legal'), '/_s/report']);
  });
});

describe('sections', () => {
  it('get their id, part and variant', () => {
    const { dom } = show();
    expect(all('section', dom).map((s) => s.attribs)).toEqual([
      { id: 's-s1', class: 'part part-every v-plain' },
      { id: 's-s2', class: 'part part-gated v-plain' },
    ]);
  });

  it.each<[string, (section: Doc) => void]>([
    ['an unknown part', (s) => Object.assign(s, { part: 'constructor' })],
    ['an unknown variant', (s) => Object.assign(s, { variant: 'toString' })],
    ['a content its schema refuses', (s) => Object.assign(s.content, { more: 1 })],
    ['an id that is none', (s) => Object.assign(s, { id: 'a b' })],
    ['the id of an earlier one', (s) => Object.assign(s, { id: 's1' })],
  ])('with %s are left out alone', (_name, change) => {
    const { dom } = show((d) => change(d.pages[0].sections[1]));
    expect(all('section', dom).map((s) => s.attribs.id)).toEqual(['s-s1']);
  });

  it('get their own data only', () => {
    const notes = (id: string, data: unknown) => {
      const { dom } = show((d) => d.pages[0].sections.splice(0, 2, pictures(id, [])), {
        data: data as SiteData,
      });
      return all('p', one('main', dom)).map(words);
    };
    expect(notes('p', { p: { 'test.note': '<b>x' } })).toEqual(['<b>x']);
    expect(notes('constructor', {})).toEqual([]);
    for (const data of [null, undefined, { p: null }, { p: 'x' }, { q: { 'test.note': 'x' } }]) {
      expect(notes('p', data)).toEqual([]);
    }
  });

  it('load the first picture of the page at once and every other one late', () => {
    const { dom } = show((d) => {
      d.pages[0].sections = [
        hero({ sv: 'x' }),
        pictures('empty', []),
        pictures('p', [700, 4000]),
        ...d.pages[0].sections,
        pictures('q', [300]),
      ];
    });
    const images = all('img', dom).map((i) => i.attribs);
    expect(images.map((i) => i.loading ?? i.fetchpriority)).toEqual([
      'high',
      'lazy',
      'lazy',
      'lazy',
    ]);
    expect(images[0]?.srcset).toBe('/_s/image/img-1/480 480w, /_s/image/img-1/700 700w');
    expect(images[0]?.src).toBe('/_s/image/img-1/700');
    expect(images[1]?.srcset?.split(', ')).toHaveLength(4);
    expect(images[1]?.src).toBe('/_s/image/img-1/960');
    expect(images[1]).toMatchObject({ width: '4000', height: '100', alt: 'x' });
    expect(links(dom, 'preload').map((l) => l.attribs.imagesrcset)).toEqual([images[0]?.srcset]);
  });
});

describe('the same bytes', () => {
  const turned = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(turned);
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(
      Object.entries(value)
        .reverse()
        .map(([name, member]) => [name, turned(member)]),
    );
  };

  it('come from the same input, whatever the order of its members', () => {
    for (const page of ['home', 'about', 'legal']) {
      for (const language of ['sv', 'en']) {
        const { html } = show(undefined, { page, language });
        expect(show(undefined, { page, language }).html).toBe(html);
        const doc = turned(testSite()) as Doc;
        expect(Object.keys(doc)[0]).toBe('pages');
        expect(render({ doc, pageKey: page, language, data: {}, base: testBase() })).toBe(html);
      }
    }
  });
});
