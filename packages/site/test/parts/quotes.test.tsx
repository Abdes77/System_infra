// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { quotes } from '../../src/parts/quotes/index.tsx';
import { all, byClass, one, words } from '../render/read.ts';
import { both, empties, longest, show } from '../support/part-page.ts';

const full = {
  text: both('They came on time.', 'جاؤوا في الموعد.'),
  who: 'Maria',
  source: both('An e-mail', 'رسالة'),
};
const bare = { text: both('Good bread.', 'خبز طيب.'), who: null, source: null };
const content = { title: both('Said of us', 'قيل عنا'), quotes: [full, bare] };

describe.each(quotes.variants)('%s', (variant) => {
  it('quotes word for word, with who and where below', () => {
    const { section } = show('quotes', variant, content);
    expect(all('blockquote', section).map(words)).toEqual([full.text.en, bare.text.en]);
    expect(all('figcaption', section)).toHaveLength(1);
    expect(byClass('who', section).map(words)).toEqual(['Maria']);
    expect(byClass('source', section).map(words)).toEqual(['An e-mail']);
    expect(empties(section)).toEqual([]);
  });

  it('has no heading without a title and no caption without a name or a source', () => {
    const { section } = show('quotes', variant, { title: null, quotes: [bare] });
    expect(all('h2', section)).toEqual([]);
    expect(all('figcaption', section)).toEqual([]);
    expect(empties(section)).toEqual([]);
  });

  it('leaves out a quote without words, and its name with it', () => {
    const silent = { ...full, text: both('', ' ') };
    const { section } = show('quotes', variant, { title: null, quotes: [silent, bare] });
    expect(all('blockquote', section).map(words)).toEqual([bare.text.en]);
    expect(byClass('who', section)).toEqual([]);
    expect(byClass('large', section)).toHaveLength(variant === 'single' ? 1 : 0);
    const none = show('quotes', variant, { ...content, quotes: [silent] }).section;
    expect(all('ul', none)).toEqual([]);
    expect(empties(none)).toEqual([]);
  });

  it('shows no star and no rating', () => {
    const { html } = show('quotes', variant, content);
    expect(html).not.toMatch(/[★☆⭐]|\brating\b|aggregateRating/i);
  });

  it('holds twelve of the longest', () => {
    const long = { text: longest(600), who: longest(80).en as string, source: longest(120) };
    const twelve = Array.from({ length: 12 }, () => long);
    const { section } = show('quotes', variant, { title: longest(120), quotes: twelve });
    expect(all('blockquote', section).map(words)).toEqual(twelve.map(() => long.text.en));
  });

  it('is the same from right to left', () => {
    const { section, dir } = show('quotes', variant, content, 'ar');
    expect(dir).toBe('rtl');
    expect(words(one('h2', section))).toBe('قيل عنا');
    expect(all('blockquote', section).map(words)).toEqual([full.text.ar, bare.text.ar]);
  });
});

it('`single` shows the first one large and the rest below; `cards` all alike', () => {
  const three = { ...content, quotes: [full, bare, full] };
  const single = show('quotes', 'single', three).section;
  expect(all('li', single).map(({ attribs }) => attribs.class)).toEqual([
    'large',
    'on-surface',
    'on-surface',
  ]);
  expect(byClass('large', show('quotes', 'cards', three).section)).toEqual([]);
});

it('takes 1 to 12 quotes', () => {
  const sized = (length: number) =>
    quotes.schema.safeParse({ ...content, quotes: Array.from({ length }, () => bare) }).success;
  expect([0, 1, 12, 13].map(sized)).toEqual([false, true, true, false]);
});
