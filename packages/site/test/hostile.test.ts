// @vitest-environment node
// The instruments that judge every part: the generator of hostile documents makes what it says, the
// renderer and the check hold against it, and the reader finds what is planted and nothing else.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createSiteCheck } from '../src/check/index.ts';
import { DATA_SAMPLES } from '../src/examples/samples.ts';
import {
  definePart,
  fieldsOf,
  ID_PATTERN,
  isCleanText,
  KEY_PATTERN,
  keyField,
  LANGUAGE_PATTERN,
  type PartDef,
  type SiteDoc,
  siteCss,
  textField,
} from '../src/index.ts';
import { isBlank } from '../src/limits.ts';
import { createRenderer } from '../src/render/page.tsx';
import { testBase } from './render/read.ts';
import {
  brokenSite,
  HOSTILE_TEXTS,
  type HostileInput,
  type HostileSite,
  harmless,
  hostileSite,
  MARK,
  optionsFor,
} from './support/hostile.ts';
import { type IntrusionKind, intrusions, remembering } from './support/read-page.ts';
import { ALL_PARTS, TEST_DATA, TEST_SAMPLES } from './support/test-parts.tsx';

const input: HostileInput = {
  parts: ALL_PARTS,
  samples: TEST_SAMPLES,
  loaded: { ...DATA_SAMPLES, ...TEST_DATA },
};
const render = createRenderer(ALL_PARTS);
const check = createSiteCheck(ALL_PARTS);
const seeds = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);

/** Every page and language a caller can name, also of a document nobody checked. */
function pagesOf(doc: SiteDoc): { pageKey: string; language: string }[] {
  const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  const isString = (value: unknown): value is string => typeof value === 'string';
  const keys = list(doc.pages).map((page) => (page as { key?: unknown } | null)?.key);
  const languages = [...new Set(list(doc.languages).filter(isString))];
  return [...new Set(keys.filter(isString))].flatMap((pageKey) =>
    languages.map((language) => ({ pageKey, language })),
  );
}

interface Reading {
  pages: number;
  found: string[];
  /** Part key -> how often it was in a page. */
  parts: Map<string, number>;
}
/** Renders pages of a document and its twin, and reads them. */
function readSite(site: HostileSite, some: (all: number, nth: number) => boolean): Reading {
  const out: Reading = { pages: 0, found: [], parts: new Map() };
  const all = pagesOf(site.doc);
  for (const [nth, page] of all.entries()) {
    if (!some(all.length, nth)) continue;
    const base = testBase({ chatScript: '/_s/chat.js' });
    const html = render({ ...page, doc: site.doc, data: site.data, base });
    const twin = render({ ...page, doc: site.twin, data: site.twinData, base: testBase() });
    const origin = { base, doc: site.doc, data: site.data, twin, parts: ALL_PARTS };
    out.pages++;
    out.found.push(...intrusions(html, origin).map(({ kind, what }) => `${kind}: ${what}`));
    for (const [, key = ''] of html.matchAll(/class="part part-([a-z0-9-]+) /g)) {
      out.parts.set(key, (out.parts.get(key) ?? 0) + 1);
    }
  }
  return out;
}

describe('the hostile texts', () => {
  it('are many, each once, each with its mark, and a document may hold them', () => {
    expect(HOSTILE_TEXTS.length).toBeGreaterThanOrEqual(60);
    expect(new Set(HOSTILE_TEXTS).size).toBe(HOSTILE_TEXTS.length);
    for (const text of HOSTILE_TEXTS) {
      expect([text, text.includes(MARK), isCleanText(text)]).toEqual([text, true, true]);
    }
  });

  it('are no ids, so that an honest part never writes one into an attribute', () => {
    for (const text of HOSTILE_TEXTS) {
      const isId = [ID_PATTERN, KEY_PATTERN, LANGUAGE_PATTERN].some((p) => p.test(text));
      expect([text, isId]).toEqual([text, false]);
    }
  });

  it('hold each way out', () => {
    const all = HOSTILE_TEXTS.join('\n');
    for (const part of [
      ...['</title', '</textarea', '</script', '</style', '<!--', ']]>', '<![CDATA[', '&lt;script'],
      ...['&#x3c;', 'onerror=', 'javascript:', 'data:', ';}', 'url(', 'expression(', '{x}', '$&'],
      ...[
        '%s',
        '\u2028',
        '\u2029',
        '\u200b',
        'م',
        'ש',
        '👩',
        '__proto__',
        'constructor',
        'toString',
      ],
    ]) {
      expect(all).toContain(part);
    }
    expect(all).toMatch(/\S{200}/);
  });

  it('have harmless twins of the same length, in the same lines', () => {
    for (const text of [...HOSTILE_TEXTS, '\u0000zq7\u202e', 'Ab-1_c', '']) {
      const twin = harmless(text);
      const same = [twin.length, isBlank(twin), isCleanText(twin), twin.split('\n').length];
      expect(same).toEqual([
        text.length,
        isBlank(text),
        isCleanText(text),
        text.split('\n').length,
      ]);
      expect(twin).not.toMatch(/zq7|[<>&"'`{}$%\\/:;=()[\]]/);
      expect([ID_PATTERN.test(twin), KEY_PATTERN.test(twin)]).toEqual([
        ID_PATTERN.test(text),
        KEY_PATTERN.test(text),
      ]);
    }
  });
});

describe('a generated document', () => {
  it('is the same for the same seed, and another for another', () => {
    for (const make of [hostileSite, brokenSite]) {
      for (const seed of [0, 1, 77, 4_000_000_000, -5]) {
        expect(make(seed, input)).toEqual(make(seed, input));
      }
      const all = seeds(0, 50).map((seed) => JSON.stringify(make(seed, input).doc));
      expect(new Set(all).size).toBe(50);
    }
  });

  it('holds its mark in every text, in several real languages, and its twin nowhere', () => {
    const languages = new Set<string>();
    for (const seed of seeds(0, 40)) {
      const { doc, twin } = hostileSite(seed, input);
      for (const language of doc.languages) languages.add(language);
      expect(doc.languages).toContain('ar');
      expect(JSON.stringify(twin)).not.toMatch(/zq7/i);
      for (const page of doc.pages) {
        const texts: unknown[] = [page.title, page.description];
        for (const { part: key, content } of page.sections) {
          const part = ALL_PARTS.find((p) => p.key === key) as PartDef<unknown>;
          for (const { kind, value } of fieldsOf(part.schema, content)) {
            if (kind === 'text' || kind === 'markdown') texts.push(value);
            if (kind === 'key' || kind === 'image') expect(value).not.toContain(MARK);
          }
        }
        for (const text of texts.flatMap((t) => Object.values(t as object))) {
          expect(text).toContain(MARK);
        }
      }
    }
    expect(languages.size).toBeGreaterThan(6);
  });

  it('has data that is broken, hostile and well-formed in turn', () => {
    const values = seeds(0, 300).flatMap((seed) =>
      Object.values(hostileSite(seed, input).data).flatMap((of) =>
        Object.hasOwn(of, 'profile.current') ? [of['profile.current']] : [],
      ),
    );
    const profile = z.strictObject({
      hours: z.array(z.unknown()).optional(),
      phone: z.string().optional(),
      email: z.string().optional(),
      address: z.string().includes(MARK),
    });
    const fits = values.filter((value) => profile.safeParse(value).success).length;
    expect(fits).toBeGreaterThan(values.length / 4);
    expect(values.length - fits).toBeGreaterThan(values.length / 4);
  });

  it('starts from a sample where a rule goes across fields, and says so when there is none', () => {
    const opening = ALL_PARTS.filter((part) => ['opening', 'legal'].includes(part.key));
    const { doc } = hostileSite(1, { ...input, parts: opening });
    const section = doc.pages.flatMap((page) => page.sections).find((s) => s.part === 'opening');
    const content = section?.content as { days: unknown; title: Record<string, string> };
    const sample = TEST_SAMPLES.opening?.[0] as { days: unknown } | undefined;
    expect(content.days).toEqual(sample?.days);
    expect(Object.keys(content.title)).toContain(doc.languages[0]);
    expect(() => hostileSite(1, { parts: opening, samples: {} })).toThrow(/opening.*no sample/);
    expect(() => hostileSite(1, { ...input, parts: opening.slice(1) })).toThrow(/part `legal`/);
  });

  it('keeps the texts a rule wants as they are, and replaces the others', () => {
    type Content = { kind: Record<string, string>; id: string; title: Record<string, string> };
    const strict = definePart<Content>({
      key: 'strict',
      feature: null,
      entitlement: null,
      variants: ['plain'],
      schema: z.strictObject({
        kind: textField(40).refine((text) => Object.values(text).every((t) => t === 'fixed')),
        id: keyField(),
        title: textField(40),
      }),
      data: [],
      script: null,
      render: () => null as never,
    });
    const legal = ALL_PARTS.filter((part) => part.key === 'legal');
    const fixed = { en: 'fixed', ar: 'fixed' };
    const samples = { strict: [{ kind: fixed, id: 'a', title: { en: 'T', ar: 'ع' } }] };
    const site = hostileSite(0, { parts: [strict, ...legal], samples });
    const content = site.doc.pages[0]?.sections[0]?.content as Content;
    expect(Object.values(content.kind)).toEqual(site.doc.languages.map(() => 'fixed'));
    for (const text of Object.values(content.title)) expect(text).toContain(MARK);
    const result = createSiteCheck([strict, ...legal])(site.doc, optionsFor([], site.imageIds));
    expect(result.ok).toBe(true);
  });
});

describe('300 hostile documents', () => {
  const parts = new Map<string, number>();

  it.each([0, 75, 150, 225])('from %i: accepted, no exception, no intrusion', (from) => {
    for (const seed of seeds(from, 75)) {
      const site = hostileSite(seed, input);
      const result = check(site.doc, optionsFor(ALL_PARTS, site.imageIds));
      expect([seed, result.ok ? [] : result.problems]).toEqual([seed, []]);
      const reading = readSite(site, (all, nth) => nth === 0 || nth === seed % all);
      expect([seed, reading.found]).toEqual([seed, []]);
      for (const [key, count] of reading.parts) parts.set(key, (parts.get(key) ?? 0) + count);
    }
  });

  it('showed every part, each many times', () => {
    expect([...parts.keys()].sort()).toEqual(ALL_PARTS.map((part) => part.key).sort());
    expect(Math.min(...parts.values())).toBeGreaterThan(30);
  });
});

describe('300 broken documents', () => {
  let refused = 0;
  let pages = 0;

  it.each([0, 75, 150, 225])('from %i: no exception and no intrusion', (from) => {
    for (const seed of seeds(from, 75)) {
      const site = brokenSite(seed, input);
      if (!check(site.doc, optionsFor(ALL_PARTS, site.imageIds)).ok) refused++;
      const reading = readSite(site, (all, nth) => nth === 0 || nth === seed % all);
      expect([seed, reading.found]).toEqual([seed, []]);
      pages += reading.pages;
      expect(siteCss(site.doc.design)).not.toMatch(/zq7|<|\\|@import/i);
    }
  });

  it('were nearly all refused by the check, and most still had a page', () => {
    expect(refused).toBeGreaterThan(270);
    expect(pages).toBeGreaterThan(400);
  });
});

// ---------- the reader ----------

/** `<`, `>` and `&` as JSON writes them, as the page must have them. */
const forScript = (value: unknown): string =>
  JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
const block = (json: string): string => `<script type="application/ld+json">${json}</script>`;

/** A page of a hostile document with its twin; `add` goes into the body, `twin` into the twin's. */
function readWith(add: string, twin: string, change: (html: string) => string = (html) => html) {
  const site = hostileSite(3, input);
  const legal = { ...site.doc.legal, email: 'legal@example.com', phone: '+46 31 390 06 00' };
  const doc = { ...site.doc, legal };
  const data = {
    s1: {
      x: {
        deep: [
          { email: 'data@example.com', phone: '031-390 06 99', site: 'https://d.example.com/' },
        ],
      },
    },
    s2: { y: { email: 'no address', phone: 'zq7' } },
  };
  const base = remembering(testBase({ chatScript: '/_s/chat.js' }));
  const page = { pageKey: 'home', language: 'ar', data: site.data };
  const html = render({ ...page, doc, base });
  const other = render({ ...page, doc: { ...site.twin, legal }, base: testBase() });
  base.own('form');
  base.own('zq7');
  return intrusions(change(html.replace('</main>', `${add}</main>`)), {
    base,
    doc,
    data,
    twin: other.replace('</main>', `${twin}</main>`),
    parts: ALL_PARTS,
  });
}
const base = testBase();

describe('the reader finds', () => {
  const planted: [what: string, kind: IntrusionKind, html: string, twin?: string][] = [
    ['a handler', 'handler', '<p onclick="x()">a</p>'],
    ['a `style` attribute', 'style', '<p style="opacity:0">a</p>'],
    ['a `style` element', 'style', '<style>p{opacity:0}</style>'],
    ['a second script', 'script', '<script src="/_s/other.js"></script>'],
    ['a script with a text', 'script', '<script>x()</script>'],
    ['a module without a source', 'script', '<script type="module">x()</script>'],
    ['a text in a script of ours', 'script', '<script src="/_s/site.js">x()</script>'],
    ['a `javascript:` address', 'address', '<a href="javascript:x()">a</a>'],
    ['the same in other letters', 'address', '<a href=" JaVa\tScript:x()">a</a>'],
    ['a `data:` address', 'address', '<img src="data:image/svg+xml,x">'],
    ['an address without a scheme', 'address', '<a href="//b.example.com">a</a>'],
    ['a page that `base` did not give', 'address', '<a href="/_s/nothing">a</a>'],
    ['a foreign address', 'address', '<a href="https://b.example.com/">a</a>'],
    ['an address from the data', 'address', '<a href="https://d.example.com/">a</a>'],
    ['a telephone number nobody gave', 'address', '<a href="tel:+461">a</a>'],
    ['an e-mail with a second one', 'address', '<a href="mailto:data@example.com?cc=b@c.de">a</a>'],
    [
      'a foreign picture in a set',
      'address',
      '<img srcset="/_s/site.css 1w,//b.example.com/x 2w">',
    ],
    ['a form that sends elsewhere', 'address', '<form action="https://b.example.com/"></form>'],
    ['a button that sends elsewhere', 'address', '<button formaction="/x">a</button>'],
    ['a poster', 'address', '<video poster="https://b.example.com/x"></video>'],
    ['a frame', 'element', '<iframe></iframe>'],
    ['a document in an attribute', 'element', '<p srcdoc="a">a</p>'],
    ['a `base`', 'element', '<base>'],
    ['an `object`', 'element', '<object></object>'],
    ['an `embed`', 'element', '<embed>'],
    ['a `meta` that acts', 'element', '<meta http-equiv="refresh" content="0">'],
    ['an id from the data', 'mark', '<p id="zq7">a</p>'],
    ['a class from the data', 'mark', '<p class="a ZQ7">a</p>'],
    ['a language from the data', 'mark', '<p lang="zq7">a</p>'],
    ['a `data-` attribute', 'mark', '<p data-x="zq7">a</p>'],
    ['an address of ours made from a text', 'mark', '<form action="/_s/zq7"></form>'],
    ['the same in structured data', 'mark', block('{"url":"/_s/zq7"}')],
    ['a description of something else', 'mark', '<meta name="author" content="zq7">'],
    ['the name of an attribute', 'mark', '<p zq7="">a</p>'],
    ['the name of an element', 'mark', '<zq7></zq7>'],
    ['a comment', 'mark', '<!--zq7-->'],
    ['a declaration', 'mark', '<!zq7>'],
    ['a raw `<` in structured data', 'json', block('{"name":"<b>"}')],
    ['structured data that cannot be read', 'json', block('{"name":')],
    ['the name of a member', 'mark', block('{"a":[{"zq7":1}]}')],
    ['a foreign address in structured data', 'json', block('{"url":"https://b.example.com/"}')],
    ['the same under an unknown name', 'json', block('{"x":["https://b.example.com/"]}')],
    ['no address where one belongs', 'json', block('{"item":{"@id":"zq7"}}')],
  ];

  it('nothing before anything is planted', () => {
    expect(readWith('', '')).toEqual([]);
  });

  // The twin has the same, so that it is found for what it is and not as a difference.
  it.each(planted)('%s', (_what, kind, html) => {
    const found = readWith(html, html);
    expect(found.map((f) => f.kind)).toEqual([kind]);
  });

  it.each<[string, string, string]>([
    ['a doubled element', '<p>a</p><p>a</p>', '<p>a</p>'],
    ['an element that is missing', '<p>a</p>', '<p>a</p><p>a</p>'],
    ['another element', '<p>a</p>', '<h2>a</h2>'],
    ['another nesting', '<ul><li>a</li></ul><p>b</p>', '<ul><li>a<p>b</p></li></ul>'],
    ['another attribute', '<p dir="rtl">a</p>', '<p>a</p>'],
    ['a comment without a mark', '<!--a-->', ''],
    [
      'a picture in Markdown',
      '<div class="prose"><p><img alt=""></p></div>',
      '<div class="prose"></div>',
    ],
    [
      'a class in Markdown',
      '<div class="prose"><p class="x">a</p></div>',
      '<div class="prose"></div>',
    ],
    ['a paragraph beside Markdown', '<div class="x"><p>a</p></div>', '<div class="x"></div>'],
    [
      'a list item without a list',
      '<div class="prose"><li>a</li></div>',
      '<div class="prose"></div>',
    ],
  ])('%s', (_what, html, twin) => {
    expect(readWith(html, twin).map((f) => f.kind)).toEqual(['skeleton']);
  });

  it('a text that escaped once too little, wherever it stands', () => {
    // As if the renderer had not written `&lt;` for `<`.
    const found = readWith('', '', (html) => html.replaceAll('&lt;', '<').replaceAll('&gt;', '>'));
    expect(new Set(found.map((f) => f.kind)).size).toBeGreaterThan(2);
  });
});

describe('the reader does not bite', () => {
  const business = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'LocalBusiness',
        url: base.page('home', 'ar'),
        telephone: '+46 31 390 06 12',
        openingHoursSpecification: [{ dayOfWeek: 'https://schema.org/Monday', opens: '08:00' }],
        names: HOSTILE_TEXTS.map((name) => ({
          '@type': 'Question',
          name: name.replace(/[*`]/g, ''),
        })),
      },
    ],
  };
  it.each<[string, string, string?]>([
    ['the telephone number of the site', '<a href="tel:+46313900600">a</a>'],
    ['the e-mail of the site', '<a href="mailto:legal@example.com">a</a>'],
    ['a telephone number from the data', '<a href="tel:031-3900699">a</a>'],
    ['an e-mail from the data', '<a href="mailto:data@example.com">a</a>'],
    ['the way to the content', '<a href="#main">a</a>'],
    ['a form of ours', '<form action="/_s/form"><button formaction="/_s/form">a</button></form>'],
    [
      'both scripts of ours',
      '<script src="/_s/chat.js"></script><script src="/_s/site.js"></script>',
    ],
    ['the mark where a text belongs', '<img alt="zq7"><p title="zq7" aria-label="zq7">zq7</p>'],
    [
      'other words in Markdown',
      '<div class="prose" lang="ar"><h3>a</h3><p><a href="#main" rel="noopener">a</a></p><ul><li><em>a</em></li></ul></div>',
      '<div class="prose" lang="en"><p>a</p></div>',
    ],
  ])('%s', (_what, html, twin = html) => {
    expect(readWith(html, twin)).toEqual([]);
  });

  it('structured data with hostile names', () => {
    const site = hostileSite(3, input);
    // As a document that says these texts itself.
    const texts = Object.fromEntries(HOSTILE_TEXTS.map((text, i) => [i, text]));
    const given = testBase();
    given.page('home', 'ar');
    const page = `<!DOCTYPE html><html><body>${block(forScript(business))}</body></html>`;
    const origin = { base: given, doc: { ...site.doc, name: texts }, data: {}, twin: page };
    expect(intrusions(page, origin)).toEqual([]);
  });

  const linkFrom = (body: string, link: string, href: string) => {
    const content = { ...(TEST_SAMPLES.every?.[0] as object), body: { en: body }, link };
    const doc = { pages: [{ sections: [{ part: 'every', content }] }] };
    const page = `<html><body><a href="${href}">a</a></body></html>`;
    return intrusions(page, { base: testBase(), doc, data: {}, twin: page, parts: ALL_PARTS });
  };
  it('a Markdown link behind something that looks like one', () => {
    const body = '`](`[a](https://a.example.com/x)';
    expect(linkFrom(body, 'about', 'https://a.example.com/x')).toEqual([]);
  });
  it('but an address of a field with a quote in its host, however it is spelled', () => {
    const link = 'https://%22a.example.com/';
    expect(linkFrom('', link, link).map((f) => f.kind)).toEqual(['address']);
  });

  it('links made from fields, in the spelling of the part', () => {
    let links = 0;
    for (const seed of seeds(0, 60)) {
      const { doc, twin, data, twinData } = hostileSite(seed, input);
      const own = testBase();
      const page = { pageKey: 'home', language: 'ar' };
      const html = render({ ...page, doc, data, base: own });
      links += html.match(/href="(?:https:\/\/(?!site\.)|tel:|mailto:)/g)?.length ?? 0;
      const other = render({ ...page, doc: twin, data: twinData, base: testBase() });
      expect(intrusions(html, { base: own, doc, data, twin: other, parts: ALL_PARTS })).toEqual([]);
    }
    expect(links).toBeGreaterThan(50);
  });
});
