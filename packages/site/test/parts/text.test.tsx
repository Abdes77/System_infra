// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { TextContent } from '../../src/parts/text/index.tsx';
import { text } from '../../src/parts/text/index.tsx';
import { all, byClass, hrefs, ORIGIN, one, words } from '../render/read.ts';
import { both, empties, longest, picture, show } from '../support/part-page.ts';

const full: TextContent = {
  title: both('Our wood', 'خشبنا'),
  body: both(
    'From **two** sawmills.\n\n## How it dries\n\n- slowly\n\n[About us](about)',
    'من **منشرتين**.\n\n## كيف يجف\n\n- ببطء\n\n[عنّا](about)',
  ),
  picture: picture('wood'),
};
const nothing: TextContent = { ...full, title: null, picture: null };
const headings = (section: ReturnType<typeof show>['section']) =>
  all('*', section)
    .filter(({ name }) => /^h[1-6]$/.test(name))
    .map((e) => `${e.name} ${words(e)}`);

describe.each(text.variants)('%s', (variant) => {
  it('has the headings of its text one below its title', () => {
    const { section } = show('text', variant, full);
    expect(headings(section)).toEqual(['h2 Our wood', 'h3 How it dries']);
    expect(hrefs(section)).toEqual([`${ORIGIN}/en/about`]);
    expect(words(one('strong', section))).toBe('two');
  });

  it('without a title and a picture leaves no gap in the headings and no empty element', () => {
    const { section } = show('text', variant, nothing);
    expect(headings(section)).toEqual(['h2 How it dries']);
    expect(all('img', section)).toEqual([]);
    expect(byClass('pictured', section)).toEqual([]);
    expect(byClass('titled', section)).toEqual([]);
    expect(empties(section)).toEqual([]);
  });

  it('takes a title without words for none', () => {
    const { section } = show('text', variant, { ...nothing, title: both(' ', '') });
    expect(headings(section)).toEqual(['h2 How it dries']);
  });

  it('holds the longest texts whole', () => {
    const [title, body] = [longest(120), longest(5_000)];
    const { section } = show('text', variant, { ...full, title, body });
    expect(words(one('h2', section))).toBe(title.en);
    expect(words(byClass('prose', section)[0])).toBe(body.en);
  });

  it('is the same from right to left', () => {
    const { section, dir } = show('text', variant, full, 'ar');
    expect(dir).toBe('rtl');
    expect(headings(section)).toEqual(['h2 خشبنا', 'h3 كيف يجف']);
  });
});

it('shows the picture in the variant `picture` alone', () => {
  const pictures = text.variants.map((v) => all('img', show('text', v, full).section).length);
  expect(pictures).toEqual([0, 1, 0]);
});

it('stands on the main colour in the variant `highlight` alone', () => {
  const coloured = text.variants.map((v) => byClass('on-main', show('text', v, full).section));
  expect(coloured.map(({ length }) => length)).toEqual([0, 0, 1]);
});
