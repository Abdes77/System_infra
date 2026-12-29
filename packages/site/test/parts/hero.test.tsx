// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { HeroContent } from '../../src/parts/hero/index.tsx';
import { hero } from '../../src/parts/hero/index.tsx';
import { all, byClass, hrefs, ORIGIN, one, words } from '../render/read.ts';
import { both, empties, longest, picture, show } from '../support/part-page.ts';

const title = both('Roofs that stay dry', 'أسقف تبقى جافة');
const nothing: HeroContent = {
  title,
  intro: null,
  action: null,
  secondAction: null,
  picture: null,
};
const full: HeroContent = {
  title,
  intro: both('We work all winter.', 'نعمل طوال الشتاء.'),
  action: { label: both('Call us', 'اتصل بنا'), to: 'tel:+46 31 390 06 12' },
  secondAction: { label: both('Read more', 'اقرأ المزيد'), to: 'about' },
  picture: picture('roof'),
};

describe.each(hero.variants)('%s', (variant) => {
  it('has its title as the h1 of the page, and nothing for what is null', () => {
    const { html, section } = show('hero', variant, nothing);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(words(one('h1', section))).toBe('Roofs that stay dry');
    expect(all('p', section)).toEqual([]);
    expect(all('a', section)).toEqual([]);
    expect(all('img', section)).toEqual([]);
    expect(byClass('pictured', section)).toEqual([]);
    // The one row that may be empty is not shown then.
    expect(empties(section)).toEqual(['div.actions']);
    expect(hero.css).toContain('.part-hero .actions:empty{display:none}');
  });

  it('has the first action before the second, each with its own look', () => {
    const { section } = show('hero', variant, full);
    const actions = byClass('action', section);
    expect(actions.map(words)).toEqual(['Call us', 'Read more']);
    expect(actions.map(({ attribs }) => attribs.class)).toEqual(['action', 'action action-quiet']);
    expect(hrefs(section)).toEqual(['tel:+46313900612', `${ORIGIN}/en/about`]);
  });

  it('holds the longest texts whole', () => {
    const [long, intro, label] = [longest(120), longest(300), longest(60)];
    const { section } = show('hero', variant, {
      ...full,
      title: long,
      intro,
      action: { label, to: 'about' },
    });
    expect(words(one('h1', section))).toBe(long.en);
    expect(words(one('p', section))).toBe(intro.en);
    expect(words(byClass('action', section)[0])).toBe(label.en);
  });

  it('is the same from right to left, in the words of that language', () => {
    const { section, dir } = show('hero', variant, full, 'ar');
    expect(dir).toBe('rtl');
    expect(words(one('h1', section))).toBe('أسقف تبقى جافة');
    expect(byClass('action', section).map(words)).toEqual(['اتصل بنا', 'اقرأ المزيد']);
    expect(section.attribs.dir).toBeUndefined();
  });
});

it('shows the picture in two variants, loaded at once, and never words on it', () => {
  expect(all('img', show('hero', 'plain', full).section)).toEqual([]);
  for (const variant of ['split', 'panel']) {
    const { section } = show('hero', variant, full);
    const img = one('img', section);
    expect(img.attribs).toMatchObject({ alt: 'The alt of roof', fetchpriority: 'high' });
    expect(img.attribs.loading).toBeUndefined();
    expect((img.parent as typeof section).attribs.class).toBe('pictured');
  }
  const [box] = byClass('words', show('hero', 'panel', full).section);
  expect(box?.attribs.class).toBe('words on-surface');
});

it('puts the action before the picture where the picture would push it down', () => {
  const { html } = show('hero', 'split', full);
  expect(html.indexOf('Call us')).toBeLessThan(html.indexOf('<img'));
});
