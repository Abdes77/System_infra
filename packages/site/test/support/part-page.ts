// One section of a part of the product on a page, read back, for the tests of the parts.
import type { SiteDoc, Text } from '../../src/index.ts';
import { designFrom, PARTS, siteDocSchema } from '../../src/index.ts';
import { createRenderer } from '../../src/render/page.tsx';
import { byClass, type Element, one, read, testBase } from '../render/read.ts';

export const both = (en: string, ar: string): Text => ({ en, ar });
/** A text of exactly `length` characters in both languages, in words of nine letters. */
export const longest = (length: number): Text => {
  const fill = (word: string) =>
    `${word} `
      .repeat(length)
      .slice(0, length - 1)
      .concat('.');
  return both(fill('carpentry'), fill('النجارةال'));
};
export const picture = (image: string) => ({
  image,
  alt: both(`The alt of ${image}`, `وصف ${image}`),
  width: 1600,
  height: 1200,
});

export interface Shown {
  html: string;
  section: Element;
  dir: string | undefined;
}

const render = createRenderer(PARTS);

/** The section as the first of the front page; the site also has a page `about`. */
export function show(
  part: string,
  variant: string,
  content: unknown,
  language: 'en' | 'ar' = 'en',
): Shown {
  const known = PARTS.find(({ key }) => key === part);
  if (!known?.variants.includes(variant)) throw new Error(`no ${part}, ${variant}`);
  // What the schema refuses would be left out without a word.
  known.schema.parse(content);
  type Page = SiteDoc['pages'][0];
  const page = (key: string, path: string, sections: Page['sections'] = []): Page => ({
    key,
    path,
    title: both(`Page ${key}`, `صفحة ${key}`),
    description: both(`About ${key}`, `عن ${key}`),
    noindex: false,
    sections,
  });
  const home = page('home', '/', [{ id: 's1', part, variant, content, facts: [] }]);
  const doc = siteDocSchema.parse({
    format: 1,
    name: 'A site',
    languages: ['en', 'ar'],
    design: {
      colors: designFrom({ main: null, accent: null, dark: false }),
      radius: 'small',
      font: 'system',
      density: 'normal',
      header: 'bar',
    },
    legal: {
      companyName: 'A company',
      address: 'A street 1',
      email: 'legal@example.com',
      phone: null,
      registerName: null,
      registerNumber: null,
      vatNumber: null,
      supervisor: null,
    },
    nav: [],
    footer: ['about'],
    pages: [home, page('about', '/about')],
  });
  const html = render({ doc, pageKey: 'home', language, data: {}, base: testBase() });
  const root = read(html);
  const [section] = byClass(`part-${part}`, one('main', root));
  if (section === undefined) throw new Error('the section is not in the page');
  return { html, section, dir: one('html', root).attribs.dir };
}

/** Elements that hold nothing at all: a part leaves out what it has no words for. */
export const empties = (section: Element): string[] =>
  byTag(section)
    .filter((e) => e.children.length === 0 && !['img', 'br'].includes(e.name))
    .map((e) => `${e.name}.${e.attribs.class ?? ''}`);
const byTag = (root: Element): Element[] =>
  root.children.flatMap((child) => ('attribs' in child ? [child, ...byTag(child)] : []));
