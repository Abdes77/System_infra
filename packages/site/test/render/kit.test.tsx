// @vitest-environment node
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  Action,
  CatalogText,
  type KitInput,
  Link,
  Markdown,
  Picture,
  SectionTitle,
  T,
} from '../../src/render/kit.tsx';
import { all, ORIGIN, read, testBase } from './read.ts';

const legal = {
  companyName: 'A',
  address: '',
  email: '',
  phone: null,
  registerName: null,
  registerNumber: null,
  vatNumber: null,
  supervisor: null,
};
const input = (change: Partial<KitInput> = {}): KitInput => ({
  language: 'sv',
  base: testBase(),
  site: {
    name: 'Site',
    languages: ['en', 'sv', 'ar'],
    legal,
    pages: [
      { key: 'home', title: { en: 'Home' } },
      { key: 'about', title: { en: 'About', sv: 'Om' } },
    ],
  },
  page: { key: 'home' },
  heading: 2,
  firstPicture: false,
  ...change,
});
const html = renderToStaticMarkup;

describe('T', () => {
  it('shows the language of the page, else the default one marked', () => {
    expect(html(<T input={input()} text={{ en: 'a', sv: 'b & <c>' }} />)).toBe('b &amp; &lt;c&gt;');
    expect(html(<T input={input()} text={{ en: 'a', sv: ' ' }} />)).toBe(
      '<span lang="en">a</span>',
    );
    expect(html(<T input={input({ language: 'ar' })} text={{ en: 'a' }} />)).toBe(
      '<span lang="en" dir="ltr">a</span>',
    );
    expect(html(<T input={input()} text={{ ar: 'x' }} />)).toBe('');
    expect(html(<T input={input()} text={null} />)).toBe('');
  });

  it('drops the characters a text may not hold', () => {
    const bad = [0, 0x1b, 0x85, 0x202e, 0xd800, 0xffff].map((c) => String.fromCharCode(c));
    expect(html(<T input={input()} text={{ sv: `a${bad.join('')}\u{1f600}b` }} />)).toBe(
      'a\u{1f600}b',
    );
  });
});

describe('SectionTitle', () => {
  it('is h1 or h2 as the frame says; only the h1 is there without a text', () => {
    const text = { sv: 'x' };
    expect(html(<SectionTitle input={input({ heading: 1 })} text={text} />)).toBe('<h1>x</h1>');
    expect(html(<SectionTitle input={input()} text={text} />)).toBe('<h2>x</h2>');
    expect(html(<SectionTitle input={input()} text={{}} />)).toBe('');
    expect(html(<SectionTitle input={input({ heading: 1 })} text={null} />)).toBe(
      '<h1><span lang="en">Home</span></h1>',
    );
  });
});

describe('Link and Action', () => {
  const label = { sv: 'Go' };
  it.each([
    ['about', `<a href="${ORIGIN}/sv/about">x</a>`],
    ['https://a.example.com', '<a href="https://a.example.com/" rel="noopener">x</a>'],
    ['mailto:a@example.com', '<a href="mailto:a@example.com">x</a>'],
    ['tel:+46 31', '<a href="tel:+4631">x</a>'],
    ['nowhere', 'x'],
    ['constructor', 'x'],
    ['javascript:x', 'x'],
    ['http://a.example.com', 'x'],
    ['/_s/form', 'x'],
  ])('%s', (to, expected) => {
    expect(
      html(
        <Link input={input()} to={to}>
          x
        </Link>,
      ),
    ).toBe(expected);
  });

  it('an action is a link in one of three looks, or its label alone', () => {
    const looks = (['main', 'quiet', 'band'] as const).map((look) =>
      html(<Action input={input()} action={{ label, to: 'about' }} look={look} />),
    );
    expect(looks).toEqual(
      ['action', 'action action-quiet', 'action action-band'].map(
        (name) => `<a class="${name}" href="${ORIGIN}/sv/about">Go</a>`,
      ),
    );
    expect(html(<Action input={input()} action={{ label, to: 'data:x' }} />)).toBe(
      '<span>Go</span>',
    );
    expect(html(<Action input={input()} action={null} />)).toBe('');
    expect(html(<Action input={input()} action={{ label: {}, to: 'about' }} />)).toBe('');
  });
});

describe('CatalogText', () => {
  const name = 'hours.days';
  const said = (values: Record<string, ReactNode>, language = 'en') =>
    html(<CatalogText input={{ ...input(), language }} name={name} values={values} />);

  it('takes words and elements as values, in one pass', () => {
    expect(said({ from: '{to}', to: "$& $1 <b> $'" })).toBe('{to} to $&amp; $1 &lt;b&gt; $&#x27;');
    expect(said({ from: <b>a</b>, to: 'b' }, 'ar')).toBe('من <b>a</b> إلى b');
    expect(said({ from: <b>a</b>, to: 'b' }, 'de')).toBe('<span lang="en"><b>a</b> to b</span>');
  });

  it('leaves a placeholder without a value as it is', () => {
    expect(said({ from: 'a' })).toBe('a to {to}');
    expect(html(<CatalogText input={{ ...input(), language: 'en' }} name={name} />)).toBe(
      '{from} to {to}',
    );
  });
});

describe('Markdown', () => {
  const headings = (source: string, under?: 1 | 3 | 5) => {
    const page = html(
      <Markdown input={input()} text={{ sv: source }} {...(under ? { under } : {})} />,
    );
    return all('*', read(page)).flatMap((e) => (/^h\d$/.test(e.name) ? [e.name] : []));
  };

  it('starts its headings one below the section and never skips a level', () => {
    expect(headings('# a\n## b\n### c\n# d')).toEqual(['h3', 'h4', 'h5', 'h3']);
    expect(headings('### a\n# b\n### c\n## d\n### e')).toEqual(['h3', 'h3', 'h4', 'h4', 'h5']);
    expect(headings('## a\n### b', 1)).toEqual(['h2', 'h3']);
    expect(headings('# a\n## b\n### c', 5)).toEqual(['h6', 'h6', 'h6']);
  });

  it('makes paragraphs, lists, emphasis, code and links it may follow', () => {
    const source =
      'A **b** *c* `d<` [e](about) [f](nowhere) [g](javascript:x)\n\n- i\n- [j](https://a.example.com)\n\n1. k';
    expect(html(<Markdown input={input()} text={{ sv: source }} />)).toBe(
      `<div class="prose"><p>A <strong>b</strong> <em>c</em> <code>d&lt;</code> <a href="${ORIGIN}/sv/about">e</a> f g</p>` +
        '<ul><li>i</li><li><a href="https://a.example.com/" rel="noopener">j</a></li></ul><ol><li>k</li></ol></div>',
    );
  });

  it('is marked when it is in another language, and absent without a text', () => {
    expect(html(<Markdown input={input({ language: 'ar' })} text={{ en: 'a' }} />)).toBe(
      '<div class="prose" lang="en" dir="ltr"><p>a</p></div>',
    );
    expect(html(<Markdown input={input()} text={null} />)).toBe('');
  });
});

describe('Picture', () => {
  const picture = { image: 'i', alt: { en: 'A "door"' }, width: 480, height: 320 };
  const attributes = (firstPicture: boolean, first?: boolean) => {
    const page = html(
      <Picture
        input={input({ firstPicture })}
        picture={picture}
        sizes="half"
        {...(first === undefined ? {} : { first })}
      />,
    );
    return all('img', read(page))[0]?.attribs;
  };

  it('is eager only as the first of the section that has the first of the page', () => {
    expect(attributes(true, true)).toMatchObject({ fetchpriority: 'high' });
    expect(attributes(true, true)).not.toHaveProperty('loading');
    for (const late of [attributes(true), attributes(true, false), attributes(false, true)]) {
      expect(late).toMatchObject({ loading: 'lazy' });
      expect(late).not.toHaveProperty('fetchpriority');
    }
  });

  it('has its size, its text with the language, and one file when it is small', () => {
    expect(attributes(false)).toEqual({
      class: 'picture',
      src: '/_s/image/i/480',
      srcset: '/_s/image/i/480 480w',
      sizes: '(min-width: 72rem) 35rem, (min-width: 48rem) 50vw, (min-width: 30rem) 100vw, 66vw',
      width: '480',
      height: '320',
      alt: 'A "door"',
      lang: 'en',
      loading: 'lazy',
    });
  });

  // The pixels a phone downloads decide when it shows the largest content (KPI KWS1).
  it.each(['full', 'half', 'third'] as const)(
    '%s: a phone takes no more pixels than are seen',
    (sizes) => {
      const wide = { ...picture, width: 1_920, height: 1_440 };
      const page = html(<Picture input={input()} picture={wide} sizes={sizes} />);
      const attribs = all('img', read(page))[0]?.attribs ?? {};
      const files = [...(attribs.srcset ?? '').matchAll(/ (\d+)w/g)].map((found) =>
        Number(found[1]),
      );
      /** The width `sizes` says for a window: the first entry whose condition holds. */
      const said = (window: number) => {
        for (const entry of (attribs.sizes ?? '').split(', ')) {
          const [, from = '0', size, unit] =
            /^(?:\(min-width: (\d+)rem\) )?(\d+)(rem|vw)$/.exec(entry) ?? [];
          if (window >= Number(from) * 16) {
            return Number(size) * (unit === 'rem' ? 16 : window / 100);
          }
        }
        return Number.NaN;
      };
      /** The file a browser takes in a window so wide, and its pixels for each one of the page. */
      const taken = (window: number, density: number) => {
        const asked = said(window) * density;
        const file = files.find((width) => width >= asked) ?? Number.NaN;
        return { file, sharp: file / (window - 2 * 16) };
      };
      // The simulated phone of Lighthouse took 960 px while the whole width was said.
      expect(taken(412, 1.75).file).toBe(480);
      expect(taken(412, 1.75).sharp).toBeGreaterThan(1.25);
      for (const [window, density] of [
        [360, 3],
        [390, 3],
        [412, 2.625],
        [430, 3],
      ] as const) {
        expect(taken(window, density).file).toBe(960);
        expect(taken(window, density).sharp).toBeGreaterThan(2.4);
      }
      // Where the picture fills the line, no file is narrower than its place on a plain screen.
      for (let window = 320; window < 48 * 16; window++) {
        expect([window, taken(window, 1).sharp >= 1]).toEqual([window, true]);
      }
    },
  );
});
