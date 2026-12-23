// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { cta } from '../../src/parts/cta/index.tsx';
import { all, byClass, hrefs, ORIGIN, one, words } from '../render/read.ts';
import { both, empties, longest, show } from '../support/part-page.ts';

const content = {
  title: both('Shall we look?', 'هل نلقي نظرة؟'),
  text: both('It is free.', 'إنها مجانية.'),
  action: { label: both('Book', 'احجز'), to: 'about' },
  secondAction: { label: both('Call', 'اتصل'), to: 'tel:+46 31 390 06 14' },
};

describe.each(cta.variants)('%s', (variant) => {
  it('has a title, a text and both actions', () => {
    const { section } = show('cta', variant, content);
    expect(words(one('h2', section))).toBe('Shall we look?');
    expect(all('a', section).map(words)).toEqual(['Book', 'Call']);
    expect(hrefs(section)).toEqual([`${ORIGIN}/en/about`, 'tel:+46313900614']);
  });

  it('has nothing for what is null', () => {
    const { section } = show('cta', variant, { ...content, text: null, secondAction: null });
    expect(all('p', section)).toEqual([]);
    expect(all('a', section)).toHaveLength(1);
    expect(empties(section)).toEqual([]);
  });

  it('holds the longest texts, from right to left too', () => {
    const long = {
      title: longest(120),
      text: longest(300),
      action: { label: longest(60), to: 'about' },
      secondAction: null,
    };
    for (const language of ['en', 'ar'] as const) {
      const { section, dir } = show('cta', variant, long, language);
      expect(dir).toBe(language === 'ar' ? 'rtl' : 'ltr');
      expect(words(one('p', section))).toBe(long.text[language]);
      expect(words(one('a', section))).toBe(long.action.label[language]);
    }
  });
});

it('stands on the main colour, on the surface or on the page, with the action that fits', () => {
  const of = (variant: string) => {
    const { section } = show('cta', variant, content);
    const [first] = all('a', section);
    return [
      byClass('on-main', section).length,
      byClass('on-surface', section).length,
      first?.attribs.class,
    ];
  };
  expect(of('band')).toEqual([1, 0, 'action action-band']);
  expect(of('box')).toEqual([0, 1, 'action']);
  expect(of('plain')).toEqual([0, 0, 'action']);
});

it('keeps no room for an action without words', () => {
  const action = { label: both('', ' '), to: 'about' };
  const { section } = show('cta', 'band', { ...content, action, secondAction: null });
  expect(all('a', section)).toEqual([]);
  expect(byClass('actions', section).map(({ children }) => children.length)).toEqual([0]);
  expect(cta.css).toContain('.part-cta .actions:empty{display:none}');
});

it('needs its action', () => {
  expect(cta.schema.safeParse({ ...content, action: null }).success).toBe(false);
});
