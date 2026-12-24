// @vitest-environment node
// A variant may show no picture although its content has one. It must not take the place of the
// first picture the page does show, which would then be loaded late.
import { expect, it } from 'vitest';
import { EXAMPLE_SITES } from '../../src/examples/index.ts';
import { renderPage, type SiteDoc } from '../../src/index.ts';
import { all, read, testBase } from '../render/read.ts';
import { both, picture } from '../support/part-page.ts';

const title = both('A title', 'عنوان');
const words = { title, body: title, picture: picture('hidden') };
const item = { name: title, text: null, price: null, picture: picture('hidden'), to: null };
const hero = { title, intro: null, action: null, secondAction: null, picture: picture('hidden') };

it.each([
  ['hero', 'plain', hero],
  ['text', 'plain', words],
  ['text', 'highlight', words],
  ['services', 'prices', { title, intro: null, items: [item] }],
])('%s, %s, leaves the first picture to the section that shows one', (part, variant, content) => {
  const [example] = EXAMPLE_SITES;
  if (example === undefined) throw new Error('no example');
  const doc: SiteDoc = structuredClone(example.doc);
  const [page] = doc.pages;
  if (page === undefined) throw new Error('no page');
  const shown = (id: string) => ({
    id,
    part: 'text',
    variant: 'picture',
    content: { ...words, picture: picture(id) },
    facts: [],
  });
  page.sections = [{ id: 's1', part, variant, content, facts: [] }, shown('one'), shown('two')];
  const html = renderPage({ doc, pageKey: page.key, language: 'en', data: {}, base: testBase() });
  expect(html).not.toContain('/hidden/');
  const images = all('img', read(html)).map(({ attribs }) => attribs);
  expect(images.map((i) => i.loading ?? i.fetchpriority)).toEqual(['high', 'lazy']);
});
