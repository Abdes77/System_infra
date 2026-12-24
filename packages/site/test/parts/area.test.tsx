// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { area } from '../../src/parts/area/index.tsx';
import { all, byClass, hrefs, one, words } from '../render/read.ts';
import { both, empties, longest, show } from '../support/part-page.ts';

const MAP = 'https://maps.example.com/?q=town';
const content = {
  title: both('Where we work', 'أين نعمل'),
  intro: both('Near the workshop.', 'قرب الورشة.'),
  places: ['Oxford', 'أكسفورد'],
  map: MAP,
};

describe.each(area.variants)('%s', (variant) => {
  it('lists the places, each in its own direction, and links the map', () => {
    const { section } = show('area', variant, content);
    expect(all('li', section).map(words)).toEqual(['Oxford', 'أكسفورد']);
    expect(all('bdi', section)).toHaveLength(2);
    expect(hrefs(section)).toEqual([MAP]);
    expect(words(one('a', section))).toBe('Show on a map');
  });

  it('has nothing for what is null', () => {
    const { section } = show('area', variant, { ...content, intro: null, map: null });
    expect(all('p', section)).toEqual([]);
    expect(all('a', section)).toEqual([]);
    expect(empties(section)).toEqual([]);
  });

  it('links only to an `https:` map', () => {
    for (const map of ['http://a.example.com/', 'about', 'mailto:a@example.com']) {
      expect(all('a', show('area', variant, { ...content, map }).section)).toEqual([]);
    }
  });

  it('holds one place and sixty of the longest', () => {
    const single = show('area', variant, { ...content, places: ['A'] });
    expect(all('li', single.section)).toHaveLength(1);
    const places = Array.from({ length: 60 }, () => longest(80).en as string);
    const { section } = show('area', variant, { ...content, title: longest(120), places });
    expect(all('li', section).map(words)).toEqual(places);
  });

  it('is the same from right to left', () => {
    const { section, dir } = show('area', variant, content, 'ar');
    expect(dir).toBe('rtl');
    expect(words(one('h2', section))).toBe('أين نعمل');
    expect(words(one('a', section))).toBe('عرض على الخريطة');
  });
});

it('gives each tag a surface of its own, and the list none', () => {
  expect(byClass('on-surface', show('area', 'tags', content).section)).toHaveLength(2);
  expect(byClass('on-surface', show('area', 'list', content).section)).toEqual([]);
});

it('takes 1 to 60 places', () => {
  const sized = (length: number) =>
    area.schema.safeParse({ ...content, places: Array.from({ length }, () => 'A') }).success;
  expect([0, 1, 60, 61].map(sized)).toEqual([false, true, true, false]);
});
