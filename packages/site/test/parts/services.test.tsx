// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { ServicesContent } from '../../src/parts/services/index.tsx';
import { services } from '../../src/parts/services/index.tsx';
import { all, byClass, hrefs, ORIGIN, one, words } from '../render/read.ts';
import { both, empties, longest, picture, show } from '../support/part-page.ts';

type Item = ServicesContent['items'][0];
const bare: Item = {
  name: both('Doors', 'أبواب'),
  text: null,
  price: null,
  picture: null,
  to: null,
};
const rich: Item = {
  name: both('Windows', 'نوافذ'),
  text: both('Old ones made new.', 'نجدد القديم منها.'),
  price: both('from €90', 'من 90 يورو'),
  picture: picture('window'),
  to: 'about',
};
const content: ServicesContent = {
  title: both('What we do', 'ماذا نفعل'),
  intro: both('All of it by hand.', 'كل ذلك يدويًا.'),
  items: [bare, rich, { ...rich, name: both('Stairs', 'سلالم'), picture: picture('stairs') }],
};

describe.each(services.variants)('%s', (variant) => {
  it('is a list with a heading for each name, which is the link', () => {
    const { section } = show('services', variant, content);
    expect(words(one('h2', section))).toBe('What we do');
    expect(all('li', section)).toHaveLength(3);
    expect(all('h3', section).map(words)).toEqual(['Doors', 'Windows', 'Stairs']);
    expect(all('a', section).map(words)).toEqual(['Windows', 'Stairs']);
    expect(hrefs(section)).toEqual([`${ORIGIN}/en/about`, `${ORIGIN}/en/about`]);
    expect(byClass('price', section).map(words)).toEqual(['from €90', 'from €90']);
  });

  it('has nothing for what is null', () => {
    const { section } = show('services', variant, { ...content, intro: null, items: [bare] });
    expect(all('p', section)).toEqual([]);
    expect(all('img', section)).toEqual([]);
    expect(all('a', section)).toEqual([]);
    expect(byClass('pictured', section)).toEqual([]);
    expect(empties(section)).toEqual([]);
  });

  it('shows a name whose address may not be followed as plain text', () => {
    for (const to of ['http://a.example.com/', 'nowhere', `java${'script:x'}`]) {
      const { section } = show('services', variant, { ...content, items: [{ ...bare, to }] });
      expect(words(one('h3', section))).toBe('Doors');
      expect(all('a', section)).toEqual([]);
    }
  });

  it('holds 24 items with the longest texts', () => {
    const [name, text, price] = [longest(80), longest(400), longest(60)];
    const items = Array.from({ length: 24 }, () => ({ ...rich, name, text, price }));
    const { section } = show('services', variant, { title: longest(120), intro: null, items });
    expect(all('h3', section).map(words)).toEqual(items.map(() => name.en));
    expect(byClass('price', section).map(words)).toEqual(items.map(() => price.en));
    for (const about of byClass('about', section)) expect(words(one('p', about))).toBe(text.en);
  });

  it('is the same from right to left', () => {
    const { section, dir } = show('services', variant, content, 'ar');
    expect(dir).toBe('rtl');
    expect(all('h3', section).map(words)).toEqual(['أبواب', 'نوافذ', 'سلالم']);
  });
});

it('shows pictures in `cards` and `list`, and loads the first one there is at once', () => {
  expect(all('img', show('services', 'prices', content).section)).toEqual([]);
  for (const variant of ['cards', 'list']) {
    const pictures = all('img', show('services', variant, content).section);
    expect(pictures.map(({ attribs }) => attribs.alt)).toEqual([
      'The alt of window',
      'The alt of stairs',
    ]);
    expect(pictures.map(({ attribs }) => attribs.loading)).toEqual([undefined, 'lazy']);
  }
});

it('asks for small files where the picture is small', () => {
  const [img] = all('img', show('services', 'list', content).section);
  expect(img?.attribs.sizes).toBe('(min-width: 48rem) 11rem, 6rem');
});

it('takes 1 to 24 items', () => {
  const sized = (length: number) =>
    services.schema.safeParse({ ...content, items: Array.from({ length }, () => bare) }).success;
  expect([0, 1, 24, 25].map(sized)).toEqual([false, true, true, false]);
});
