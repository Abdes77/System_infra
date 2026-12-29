// @vitest-environment node
// A document nobody checked, broken in one place at a time: every page of it is still rendered, and
// nothing of it becomes an element, an attribute or an address.
import { describe, expect, it } from 'vitest';
import { createRenderer } from '../../src/render/page.tsx';
import { PAGE_PARTS, testSite } from '../support/test-parts.tsx';
import { all, read, testBase } from './read.ts';

const render = createRenderer(PAGE_PARTS);
type Doc = ReturnType<typeof testSite>;

const MARK = 'zq7';
const TEXTS = [
  `"><img src=x onerror=${MARK}>`,
  `'><svg onload=${MARK}>`,
  `</title></script></style><script src=//${MARK}.example.com></script>`,
  `<!--${MARK}`,
  `javascript:${MARK}`,
  `//${MARK}.example.com`,
  `https://a.example.com/" onclick="${MARK}`,
  `[${MARK}](javascript:${MARK}) [b](data:text/html,${MARK}) <b>${MARK}</b>`,
  `${String.fromCharCode(0)}${MARK}${String.fromCharCode(0x202e, 0xd800)}`,
  `red;}body{background:url(//${MARK})`,
];
const WRONG = [null, 7, true, [], {}, '', '__proto__', 'constructor', [null], { sv: 7 }];

type Path = (string | number)[];
/** The place of every value in the document, containers too. */
function places(value: unknown, at: Path = []): Path[] {
  const below =
    typeof value === 'object' && value !== null
      ? Object.entries(value).flatMap(([name, member]) =>
          places(member, [...at, Array.isArray(value) ? Number(name) : name]),
        )
      : [];
  return at.length === 0 ? below : [at, ...below];
}
function put(doc: Doc, path: Path, value: unknown): void {
  let node = doc;
  for (const step of path.slice(0, -1)) node = node[step];
  node[path.at(-1) as string] = value;
}

const shape = (html: string) =>
  all('*', read(html)).map((e) => ({ name: e.name, attribs: e.attribs, element: e }));

// What a page of the test parts is made of when nothing is wrong with it.
const known = (() => {
  const names = new Set(['div', 'span', 'strong', 'em', 'code', 'ol', 'ul', 'li', 'p']);
  const attributes = new Set<string>(['class', 'lang', 'dir']);
  for (const page of ['home', 'about', 'legal']) {
    const doc = testSite();
    const html = render({ doc, pageKey: page, language: 'sv', data: {}, base: testBase() });
    for (const { name, attribs } of shape(html)) {
      names.add(name);
      for (const attribute of Object.keys(attribs)) attributes.add(attribute);
    }
  }
  return { names, attributes };
})();

const TEXT_ATTRIBUTES = new Set(['alt', 'content', 'title', 'aria-label']);
const ADDRESSES = ['href', 'src', 'srcset', 'imagesrcset'];
const FROM_FIELDS = new Set([
  '#main',
  'https://a.example.com/',
  'mailto:a@example.com',
  'tel:+46313900612',
]);

/** What a page holds that it may not. */
function intrusions(html: string, given: ReadonlySet<string>): string[] {
  const found: string[] = [];
  for (const { name, attribs } of shape(html)) {
    if (!known.names.has(name)) found.push(`element ${name}`);
    for (const [attribute, value] of Object.entries(attribs)) {
      if (!known.attributes.has(attribute)) found.push(`attribute ${attribute}`);
      if (value.includes(MARK) && !TEXT_ATTRIBUTES.has(attribute)) {
        found.push(`${attribute}=${value}`);
      }
      if (!ADDRESSES.includes(attribute)) continue;
      const list = attribute.endsWith('srcset')
        ? value.split(', ').map((entry) => entry.split(' ')[0] as string)
        : [value];
      for (const address of list) {
        if (!given.has(address) && !FROM_FIELDS.has(address)) found.push(`address ${address}`);
      }
    }
  }
  if (html.includes('<!--')) found.push('a comment');
  // biome-ignore lint/suspicious/noControlCharactersInRegex: these may not be in a page
  if (/[\u0000-\u0008\u202a-\u202e]/.test(html)) found.push('a control character');
  return found;
}

/** Renders every page a caller can name, in every language the document lists. */
function renderAll(doc: Doc): { pages: number; found: string[] } {
  const found: string[] = [];
  let pages = 0;
  const strings = (list: unknown): string[] =>
    Array.isArray(list) ? list.filter((v) => typeof v === 'string') : [];
  const keys = strings(Array.isArray(doc.pages) ? doc.pages.map((p: Doc) => p?.key) : []);
  for (const pageKey of keys) {
    for (const language of strings(doc.languages)) {
      const base = testBase();
      const html = render({ doc, pageKey, language, data: {}, base });
      pages++;
      expect(all('h1', read(html))).toHaveLength(1);
      found.push(...intrusions(html, base.given));
    }
  }
  return { pages, found };
}

describe('one bad value', () => {
  const paths = places(testSite());

  it('is tried in every place', () => {
    expect(paths.length).toBeGreaterThan(150);
    expect(renderAll(testSite())).toEqual({ pages: 6, found: [] });
  });

  it.each([...TEXTS, ...WRONG].map((value) => [JSON.stringify(value), value] as const))(
    '%s, everywhere: no exception and no intrusion',
    (_name, value) => {
      let pages = 0;
      for (const path of paths) {
        const doc = testSite();
        put(doc, path, value);
        const result = renderAll(doc);
        pages += result.pages;
        expect([path.join('.'), result.found]).toEqual([path.join('.'), []]);
      }
      expect(pages).toBeGreaterThan(paths.length * 3);
    },
    30_000,
  );

  it('may be the name of a member, or its absence', () => {
    for (const path of paths) {
      const doc = testSite();
      let node = doc;
      for (const step of path.slice(0, -1)) node = node[step];
      const last = path.at(-1) as string;
      if (Array.isArray(node)) continue;
      const value = node[last];
      delete node[last];
      expect([path.join('.'), renderAll(doc).found]).toEqual([path.join('.'), []]);
      for (const name of [TEXTS[0] as string, '__proto__']) {
        Object.defineProperty(node, name, { value, enumerable: true, configurable: true });
        expect([path.join('.'), renderAll(doc).found]).toEqual([path.join('.'), []]);
      }
    }
  }, 30_000);
});

it('the search for intrusions finds each kind', () => {
  const base = testBase();
  const page = { doc: testSite(), pageKey: 'home', language: 'sv', data: {}, base };
  const html = render(page);
  expect(intrusions(html, base.given)).toEqual([]);
  for (const planted of [
    '<b>x</b>',
    '<p onclick="x">x</p>',
    `<p class="${MARK}">x</p>`,
    '<a href="//b.example.com">x</a>',
    '<img srcset="/_s/image/img-1/480 480w, /x 960w">',
    '<!--x-->',
    String.fromCharCode(0x202e),
  ]) {
    const found = intrusions(html.replace('</main>', `${planted}</main>`), base.given);
    expect([planted, found.length]).toEqual([planted, 1]);
  }
});

it('a content of 100,000 levels leaves its section out', () => {
  let deep: unknown = 1;
  for (let i = 0; i < 100_000; i++) deep = i % 2 ? [deep] : { a: deep };
  for (const place of ['content', 'title', 'extra']) {
    const doc = testSite();
    const [section] = doc.pages[0].sections;
    if (place === 'content') section.content = deep;
    else section.content[place] = deep;
    const html = render({ doc, pageKey: 'home', language: 'sv', data: {}, base: testBase() });
    expect(all('section', read(html)).map((e) => e.attribs.id)).toEqual(['s-s2']);
  }
});

describe('a text that is kept', () => {
  it.each(TEXTS)('%s is shown as it is', (text) => {
    const clean = [...text].filter((c) => !/[\0\u202e\ud800]/.test(c)).join('');
    const doc = testSite();
    doc.name = text;
    doc.legal.companyName = text;
    for (const page of doc.pages) {
      page.title = { sv: text };
      page.description = { sv: text };
    }
    const base = testBase();
    const html = render({ doc, pageKey: 'about', language: 'sv', data: {}, base });
    expect(intrusions(html, base.given)).toEqual([]);
    const page = shape(html);
    const only = (name: string) => {
      const { element } = page.find((e) => e.name === name) ?? {};
      return element?.children.map((c) => ('data' in c ? c.data : '')).join('');
    };
    expect(only('title')).toBe(clean);
    expect(only('h1')).toBe(clean);
    expect(only('p')).toBe(clean);
    expect(page.find((e) => e.attribs.name === 'description')?.attribs.content).toBe(clean);
  });
});

it('a language list or a page list far over the limit costs no more than its length', () => {
  const doc = testSite();
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const regions = [...letters].flatMap((a) => [...letters].map((b) => `${a}${b}`));
  doc.languages = [
    'sv',
    ...['aa', 'bb', 'cc', 'dd'].flatMap((l) => regions.map((r) => `${l}-${r}`)),
  ];
  const [, about] = doc.pages;
  for (let i = 0; i < 5_000; i++) doc.pages.push({ ...about, key: `p${i}`, sections: [] });
  doc.nav = doc.pages.map((p: Doc) => p.key);
  const start = performance.now();
  const html = render({ doc, pageKey: 'home', language: 'sv', data: {}, base: testBase() });
  expect(performance.now() - start).toBeLessThan(3_000);
  expect(html.match(/hrefLang=/g)?.length).toBe(5 + 1 + 5);
});
