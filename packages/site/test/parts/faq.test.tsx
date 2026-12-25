// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { faq } from '../../src/parts/faq/index.tsx';
import { all, byClass, hrefs, ORIGIN, one, words } from '../render/read.ts';
import { both, empties, longest, show } from '../support/part-page.ts';

const item = {
  question: both('When?', 'متى؟'),
  answer: both('## Soon\n\nSee [about](about).', '## قريبًا\n\nانظر [هنا](about).'),
};
const content = { title: both('Questions', 'أسئلة'), items: [item, item] };

describe.each(faq.variants)('%s', (variant) => {
  it('has each question as a heading, and its answer as Markdown below that level', () => {
    const { section } = show('faq', variant, content);
    expect(all('h3', section).map(words)).toEqual(['When?', 'When?']);
    expect(all('h4', section).map(words)).toEqual(['Soon', 'Soon']);
    expect(hrefs(section)).toEqual([`${ORIGIN}/en/about`, `${ORIGIN}/en/about`]);
    expect(empties(section)).toEqual([]);
  });

  it('holds one item and forty of the longest', () => {
    expect(all('h3', show('faq', variant, { ...content, items: [item] }).section)).toHaveLength(1);
    const long = { question: longest(200), answer: longest(1_500) };
    const items = Array.from({ length: 40 }, () => long);
    const { section } = show('faq', variant, { title: longest(120), items });
    expect(all('h3', section).map(words)).toEqual(items.map(() => long.question.en));
    expect(all('p', section)).toHaveLength(40);
  });

  it('folds nothing away that is not there', () => {
    const blank = both('', ' ');
    const items = [
      { question: item.question, answer: blank },
      { question: blank, answer: both('Alone.', 'وحده.') },
      { question: blank, answer: blank },
    ];
    const { section } = show('faq', variant, { ...content, items });
    expect(all('details', section)).toEqual([]);
    expect(byClass('item', section).map(words)).toEqual(['When?', 'Alone.']);
    expect(empties(section)).toEqual([]);
  });

  it('is the same from right to left', () => {
    const { section, dir } = show('faq', variant, content, 'ar');
    expect(dir).toBe('rtl');
    expect(all('h3', section).map(words)).toEqual(['متى؟', 'متى؟']);
  });
});

it('folds each answer behind its question with `details`, closed, and needs no script', () => {
  const { section } = show('faq', 'folded', content);
  const details = all('details', section);
  expect(details).toHaveLength(2);
  expect(details.map(({ attribs }) => attribs.open)).toEqual([undefined, undefined]);
  for (const entry of details) expect(words(one('h3', one('summary', entry)))).toBe('When?');
  expect(all('details', show('faq', 'open', content).section)).toEqual([]);
  expect(faq.script).toBeNull();
});

it('takes 1 to 40 items', () => {
  const sized = (length: number) =>
    faq.schema.safeParse({ ...content, items: Array.from({ length }, () => item) }).success;
  expect([0, 1, 40, 41].map(sized)).toEqual([false, true, true, false]);
});
