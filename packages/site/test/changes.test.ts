import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  applySiteChanges,
  canonicalSite,
  diffSites,
  type SiteChange,
  SiteChangeError,
  type SiteDoc,
  type SitePage,
  type SiteSection,
  siteChangeSchema,
} from '../src/index.ts';
import { faults, freeze, listFault, makePair, makePool, pairFault } from './changes-cases.ts';

const siteChangeKinds = [
  'addPage',
  'addSection',
  'moveSection',
  'removePage',
  'removeSection',
  'replaceContent',
  'replaceText',
  'setDesign',
  'setPage',
  'setSite',
  'setVariant',
];

const pool = makePool(50);
const base = pool.docs[0] as SiteDoc;

const text = (id: string, body: Record<string, string> = { en: id, ar: id }): SiteSection => ({
  id,
  part: 'text',
  variant: 'plain',
  content: { title: null, body, picture: null },
  facts: [],
});
const page = (key: string, ...sections: SiteSection[]): SitePage => ({
  key,
  path: key === 'home' ? '' : key,
  title: { en: key },
  description: { en: key },
  noindex: false,
  sections,
});
const site = (...pages: SitePage[]): SiteDoc => freeze({ ...base, pages });

const doc = site(page('home', text('a'), text('b')), page('about', text('c'), text('d')));

/** The list from `a` to `b`, after proving that it leads there and changes no input. */
function difference(a: SiteDoc, b: SiteDoc): SiteChange[] {
  const before = canonicalSite(a);
  const changes = diffSites(a, b);
  expect(canonicalSite(applySiteChanges(a, freeze(changes)))).toBe(canonicalSite(b));
  expect(canonicalSite(a)).toBe(before);
  return changes;
}
const ops = (changes: SiteChange[]) => changes.map((c) => c.op);

describe('diffSites', () => {
  it('has nothing for equal documents', () => {
    expect(diffSites(doc, doc)).toEqual([]);
    expect(diffSites(doc, structuredClone(doc))).toEqual([]);
  });

  it('moves a section out of a page that goes', () => {
    const b = site(page('home', text('a'), text('d'), text('b')));
    expect(ops(difference(doc, b))).toEqual(['moveSection', 'removePage']);
  });

  it('adds a page that takes a section from an old one', () => {
    const b = site(
      page('home', text('a')),
      page('new', text('e'), text('b')),
      page('about', text('c'), text('d')),
    );
    const changes = difference(doc, b);
    expect(ops(changes)).toEqual(['addPage', 'moveSection']);
    expect(changes[0]).toMatchObject({ index: 1, page: { sections: [{ id: 'e' }] } });
  });

  it('puts pages in another order with one change', () => {
    const b = site(doc.pages[1] as SitePage, doc.pages[0] as SitePage);
    expect(ops(difference(doc, b))).toEqual(['setPage']);
  });

  it('replaces the content when a language is taken from a text or added', () => {
    const bodies: Record<string, string>[] = [{ en: 'a' }, { en: 'a', ar: 'a', sv: 'a' }];
    for (const body of bodies) {
      const b = site(page('home', text('a', body), text('b')), doc.pages[1] as SitePage);
      expect(ops(difference(doc, b))).toEqual(['replaceContent']);
    }
  });

  it('writes a text when only texts differ, with the facts when they differ too', () => {
    const changed = { ...text('a', { en: 'new', ar: 'a' }), facts: ['f2'] };
    const b = site(page('home', changed, text('b')), doc.pages[1] as SitePage);
    expect(difference(doc, b)).toEqual([
      { op: 'replaceText', section: 'a', path: 'body', language: 'en', text: 'new', facts: ['f2'] },
    ]);
  });

  it('replaces the content when only facts differ, and for a part it does not know', () => {
    const odd = (n: number) => ({ ...text('a'), part: 'unheard', content: { n } });
    const a = site(page('home', odd(1)));
    expect(ops(difference(a, site(page('home', odd(2)))))).toEqual(['replaceContent']);
    const facts = site(page('home', { ...text('a'), facts: ['f1'] }));
    expect(ops(difference(site(page('home', text('a'))), facts))).toEqual(['replaceContent']);
  });

  it('takes another part under the same id as a removal and an addition', () => {
    const other: SiteSection = { ...text('b'), part: 'hero', content: {} };
    const b = site(page('home', text('a'), other), doc.pages[1] as SitePage);
    expect(ops(difference(doc, b))).toEqual(['removeSection', 'addSection']);
  });

  it('does so also on a page that goes', () => {
    const other: SiteSection = { ...text('c'), part: 'hero', content: {} };
    const b = site(page('home', text('a'), text('b'), other));
    expect(ops(difference(doc, b))).toEqual(['removeSection', 'addSection', 'removePage']);
  });

  it('changes the places of two sections with one move', () => {
    const b = site(page('home', text('b'), text('a')), doc.pages[1] as SitePage);
    expect(ops(difference(doc, b))).toEqual(['moveSection']);
  });

  it('moves what it names anyway and not an equal neighbour', () => {
    const [home, about] = doc.pages as [SitePage, SitePage];
    const say = (id: string, changed: string) =>
      text(id, { en: id === changed ? 'new' : id, ar: id });
    for (const id of ['a', 'b']) {
      const changes = difference(doc, site(page('home', say('b', id), say('a', id)), about));
      expect(changes).toMatchObject([
        { op: 'moveSection', section: id },
        { op: 'replaceText', section: id },
      ]);
    }
    const title = { en: 'New' };
    for (const pages of [
      [about, { ...home, title }],
      [{ ...about, title }, home],
    ]) {
      expect(ops(difference(doc, site(...pages)))).toEqual(['setPage']);
    }
  });

  it('says what a page, the design and the site say of themselves', () => {
    const [home, about] = doc.pages as [SitePage, SitePage];
    const b: SiteDoc = freeze({
      ...doc,
      name: 'Another',
      nav: ['about'],
      design: { ...doc.design, font: doc.design.font === 'system' ? 'manrope' : 'system' },
      pages: [{ ...home, title: { en: 'New' } }, about],
    });
    expect(ops(difference(doc, b))).toEqual(['setPage', 'setDesign', 'setSite']);
  });

  it('does not fail on a document with an id or a key twice', () => {
    const twice = site(page('home', text('a'), text('a')), page('home', text('a')));
    expect(() => diffSites(doc, twice)).not.toThrow();
    expect(() => diffSites(twice, doc)).not.toThrow();
  });

  it('has generated pairs that take every kind of change', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 500; seed++) {
      for (const c of diffSites(...makePair(seed, pool))) seen.add(c.op);
    }
    expect([...seen].sort()).toEqual(siteChangeKinds);
  });

  it(
    'leads from one document to the other for 500 generated pairs',
    () => expect(faults(pool, 500, pairFault)).toEqual([]),
    60_000,
  );
});

/** The error of a list, which must leave the input as it was. */
function refused(changes: unknown, from: SiteDoc = doc): [number, string] {
  const before = canonicalSite(from);
  try {
    applySiteChanges(from, changes as SiteChange[]);
  } catch (error) {
    expect(error).toBeInstanceOf(SiteChangeError);
    expect(canonicalSite(from)).toBe(before);
    const { index, code } = error as SiteChangeError;
    return [index, code];
  }
  throw new Error('the list was taken');
}

const write = (path: string, language = 'en', section = 'a'): SiteChange => ({
  op: 'replaceText',
  section,
  path,
  language,
  text: 'x',
});

describe('applySiteChanges', () => {
  it('shares what it does not touch', () => {
    const made = applySiteChanges(doc, [write('body')]);
    expect(made.pages[1]).toBe(doc.pages[1]);
    expect(made.pages[0]?.sections[1]).toBe(doc.pages[0]?.sections[1]);
    expect(made.design).toBe(doc.design);
    expect(made.legal).toBe(doc.legal);
  });

  it(
    'keeps what 500 random lists do not name',
    () => expect(faults(pool, 500, listFault)).toEqual([]),
    60_000,
  );

  it('has a code for each fault and names the number of the change', () => {
    const good = write('body');
    const move = { op: 'moveSection', section: 'a', page: 'home', index: 0 };
    const added = { op: 'addSection', page: 'home', index: 0, section: text('e') };
    expect(refused([good, { op: 'removeSection', section: 'zz' }])).toEqual([1, 'section_unknown']);
    expect(refused([{ op: 'removePage', page: 'zz' }])).toEqual([0, 'page_unknown']);
    expect(refused([{ ...move, page: 'zz' }])).toEqual([0, 'page_unknown']);
    expect(refused([write('nothing')])).toEqual([0, 'path_unknown']);
    expect(refused([write('body', 'sv')])).toEqual([0, 'path_unknown']);
    expect(refused([write('title')])).toEqual([0, 'not_a_text']);
    expect(refused([{ ...added, section: text('c') }])).toEqual([0, 'id_taken']);
    expect(refused([{ op: 'addPage', index: 0, page: page('new', text('c')) }])[1]).toBe(
      'id_taken',
    );
    const double = page('new', text('e'), text('e'));
    expect(refused([{ op: 'addPage', index: 0, page: double }])[1]).toBe('id_taken');
    expect(refused([{ op: 'addPage', index: 0, page: page('about') }])[1]).toBe('key_taken');
    expect(refused([good, good, { ...added, index: 3 }])).toEqual([2, 'index_out_of_range']);
    expect(refused([{ ...move, index: 2 }])).toEqual([0, 'index_out_of_range']);
  });

  it('refuses what is no change', () => {
    const bad = [
      null,
      'removePage',
      { op: 'eraseSite' },
      { op: '__proto__' },
      { op: 'removePage' },
      { op: 'removePage', page: 1 },
      { op: 'removePage', page: 'home', more: true },
      { op: 'replaceContent', section: 'a', facts: [] },
      { op: 'moveSection', section: 'a', page: 'home', index: '0' },
      { op: 'moveSection', section: 'a', page: 'home', index: Number.NaN },
      { op: 'addSection', page: 'home', index: 0, section: { id: 'e' } },
    ];
    for (const one of bad) expect(refused([one])).toEqual([0, 'bad_change']);
    expect(refused('no list')).toEqual([0, 'bad_change']);
  });

  it('can be given to a model as a JSON schema', () => {
    expect(() => z.toJSONSchema(siteChangeSchema)).not.toThrow();
  });

  it('leaves Object.prototype alone for hostile paths, indexes and ids', () => {
    const names = Object.getOwnPropertyNames(Object.prototype);
    const paths = ['__proto__', 'constructor', 'length', 'body.__proto__', 'body.constructor'];
    for (const path of [...paths, 'body.en.length', 'toString', '', '.', 'body.']) {
      expect(refused([write(path)])[1]).toBe('path_unknown');
    }
    for (const language of ['__proto__', 'constructor', 'toString']) {
      expect(refused([write('body', language)])[1]).toBe('path_unknown');
    }
    const list = site(page('home', { ...text('a'), content: { items: [{ name: { en: 'n' } }] } }));
    for (const path of ['items.length', 'items.00.name', 'items.-1', 'items.at']) {
      expect(refused([write(path)], list)[1]).toBe('path_unknown');
    }
    for (const index of [-1, 1.5, 1e9]) {
      const changes = [
        { op: 'addSection', page: 'home', index, section: text('e') },
        { op: 'moveSection', section: 'a', page: 'about', index },
        { op: 'addPage', index, page: page('new') },
      ];
      for (const one of changes) {
        expect(refused([one])[1]).toBe('index_out_of_range');
      }
      const { path, title, description, noindex } = page('home');
      const set = { op: 'setPage', page: 'home', index, path, title, description, noindex };
      expect(refused([set])[1]).toBe('index_out_of_range');
    }
    for (const id of ['__proto__', 'constructor', 'toString']) {
      expect(refused([{ op: 'removeSection', section: id }])[1]).toBe('section_unknown');
      expect(refused([{ op: 'removePage', page: id }])[1]).toBe('page_unknown');
      const made = applySiteChanges(doc, [
        { op: 'addPage', index: 0, page: page(id, text(id)) },
        write('body', 'en', id),
      ]);
      expect(made.pages).toHaveLength(3);
    }
    const hostile = JSON.parse(
      '{"op":"replaceContent","section":"a","content":{"__proto__":{"zq7":1}},"facts":[]}',
    ) as SiteChange;
    applySiteChanges(doc, [hostile]);
    expect(Object.getOwnPropertyNames(Object.prototype)).toEqual(names);
    expect(({} as { zq7?: number }).zq7).toBeUndefined();
  });

  it('takes a frozen input and keeps it also when the last change of a list fails', () => {
    const changes = freeze<SiteChange[]>([
      write('body'),
      { op: 'removePage', page: 'about' },
      { op: 'removeSection', section: 'c' },
    ]);
    expect(refused(changes)).toEqual([2, 'section_unknown']);
  });
});
