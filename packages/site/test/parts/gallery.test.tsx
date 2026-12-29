// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { gallery } from '../../src/parts/gallery/index.tsx';
import { all, byClass, one, words } from '../render/read.ts';
import { both, empties, longest, picture, show } from '../support/part-page.ts';

const content = {
  title: both('Our work', 'أعمالنا'),
  pictures: [
    { picture: picture('one'), caption: both('A door', 'باب') },
    { picture: picture('two'), caption: null },
  ],
};

describe.each(gallery.variants)('%s', (variant) => {
  it('is a list of figures, with a caption where there is one', () => {
    const { section } = show('gallery', variant, content);
    expect(all('figure', section)).toHaveLength(2);
    expect(all('figcaption', section).map(words)).toEqual(['A door']);
    const images = all('img', section);
    expect(images.map(({ attribs }) => attribs.alt)).toEqual(['The alt of one', 'The alt of two']);
    expect(images.map(({ attribs }) => attribs.loading)).toEqual([undefined, 'lazy']);
    // No enlarged view: nothing leads anywhere and nothing opens.
    expect(all('a', section)).toEqual([]);
    expect(all('button', section)).toEqual([]);
    expect(empties(section)).toEqual([]);
  });

  it('has no heading without a title', () => {
    const { section } = show('gallery', variant, { ...content, title: null });
    expect(all('h2', section)).toEqual([]);
    expect(empties(section)).toEqual([]);
  });

  it('holds one picture and thirty with the longest captions', () => {
    const only = show('gallery', variant, { ...content, pictures: content.pictures.slice(0, 1) });
    expect(all('img', only.section)).toHaveLength(1);
    const caption = longest(200);
    const pictures = Array.from({ length: 30 }, () => ({ picture: picture('one'), caption }));
    const { section } = show('gallery', variant, { title: longest(120), pictures });
    expect(all('figcaption', section).map(words)).toEqual(pictures.map(() => caption.en));
  });

  it('is the same from right to left', () => {
    const { section, dir } = show('gallery', variant, content, 'ar');
    expect(dir).toBe('rtl');
    expect(words(one('figcaption', section))).toBe('باب');
  });
});

it('the strip is a region that takes the focus and has a name in the language of the page', () => {
  const region = (title: unknown, language: 'en' | 'ar') =>
    byClass('strip', show('gallery', 'strip', { ...content, title }, language).section)[0]
      ?.attribs ?? {};
  expect(region(content.title, 'en')).toMatchObject({
    tabindex: '0',
    'aria-label': 'Pictures, scroll sideways: Our work',
  });
  expect(region(null, 'en')['aria-label']).toBe('Pictures, scroll sideways');
  expect(region(content.title, 'ar')['aria-label']).toBe('صور، مرِّروا جانبيًا: أعمالنا');
  expect(byClass('strip', show('gallery', 'grid', content).section)).toEqual([]);
  expect(gallery.css).toMatch(/\.strip\{[^}]*overflow-x:auto/);
});

it('takes 1 to 30 pictures, and each needs its picture', () => {
  const sized = (length: number) =>
    gallery.schema.safeParse({
      ...content,
      pictures: Array.from({ length }, () => content.pictures[0]),
    }).success;
  expect([0, 1, 30, 31].map(sized)).toEqual([false, true, true, false]);
  const none = { title: null, pictures: [{ picture: null, caption: null }] };
  expect(gallery.schema.safeParse(none).success).toBe(false);
});
