// @vitest-environment node
// One accepted document, one thing changed, one code: at least one case for every code.
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createSiteCheck } from '../../src/check/index.ts';
import {
  definePart,
  SITE_PROBLEM_CODES,
  siteFields,
  type Text,
  textField,
} from '../../src/index.ts';
import { ACCEPTED, REFUSED } from '../address-cases.ts';
import { TEST_OPTIONS, TEST_PARTS, testSite } from '../support/test-parts.tsx';

type Loose = ReturnType<typeof testSite>;
/** A part that refuses a word of its own, as the part `form` does with a question. */
const asking = definePart<{ title: Text }>({
  key: 'asking',
  feature: null,
  entitlement: null,
  variants: ['plain'],
  schema: z.strictObject({ title: textField(80) }).superRefine(({ title }, context) => {
    if (title.sv !== 'secret') return;
    context.addIssue({ code: 'custom', message: 'form_question_forbidden', path: ['title'] });
  }),
  data: [],
  script: null,
  render: () => createElement('p'),
});
const check = createSiteCheck([...TEST_PARTS, asking]);

/** `path code` of each problem of the test site after a change. */
function problems(change: (doc: Loose) => void, options = TEST_OPTIONS): string[] {
  const doc = testSite();
  change(doc);
  const result = check(doc, options);
  return result.ok ? [] : result.problems.map((p) => `${p.path} ${p.code}`);
}
function notes(change: (doc: Loose) => void): string[] {
  const doc = testSite();
  change(doc);
  const result = check(doc, TEST_OPTIONS);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.notes.map((p) => `${p.path} ${p.code}`);
}

const first = (doc: Loose) => doc.pages[0].sections[0];
const content = (doc: Loose) => first(doc).content;
const CONTENT = 'pages.0.sections.0.content';
const invisible = `\t\n ${String.fromCharCode(0x200b, 0x200d, 0xfeff, 0xad, 0x3164, 0x2800, 0x200f)}`;

type Case = readonly [
  code: string,
  path: string,
  what: string,
  change: (doc: Loose) => void,
  options?: typeof TEST_OPTIONS,
];
/** Changes that put a value at a path, or take the member away. */
const parentOf = (doc: Loose, path: string[]) =>
  path.slice(0, -1).reduce((node, step) => node[step], doc);
const set = (path: string, value: unknown) => (doc: Loose) => {
  const steps = path.split('.');
  parentOf(doc, steps)[steps.at(-1) ?? ''] = value;
};
const drop = (path: string) => (doc: Loose) => {
  const steps = path.split('.');
  delete parentOf(doc, steps)[steps.at(-1) ?? ''];
};

const CASES: readonly Case[] = [
  [
    'not_json',
    '',
    'a cycle',
    (d) => {
      content(d).title = d;
    },
  ],
  ['too_large', '', 'over 400,000 bytes', set(`${CONTENT}.who`, 'x'.repeat(400_000))],
  ['bad_version', 'format', 'another format', set('format', 2)],
  ['unknown_member', 'design.shadow', 'in the document', set('design.shadow', 1)],
  ['unknown_member', `${CONTENT}.html`, 'in a content', set(`${CONTENT}.html`, '<b>')],
  [
    'unknown_member',
    `${CONTENT}.__proto__`,
    '`__proto__` in a content',
    (d) => {
      first(d).content = JSON.parse(
        JSON.stringify(content(d)).replace('{', '{"__proto__":{"a":1},'),
      );
    },
  ],
  ['missing', 'format', 'no version', drop('format')],
  ['missing', 'pages.1.title', 'a text of a page', drop('pages.1.title')],
  ['missing', `${CONTENT}.who`, 'in a content', drop(`${CONTENT}.who`)],
  ['missing', `${CONTENT}.picture.image`, 'the picture itself', drop(`${CONTENT}.picture.image`)],
  ['too_many', 'nav', 'entries', set('nav', [...'abcdefghijklm'])],
  [
    'too_many',
    `${CONTENT}.items`,
    'items of a content',
    (d) => {
      content(d).items = Array.from({ length: 21 }, () => content(d).items[0]);
    },
  ],
  [
    'too_many',
    `${CONTENT}.body.sv`,
    'brackets in a Markdown text',
    set(`${CONTENT}.body.sv`, '['.repeat(201)),
  ],
  ['bad_text', 'name', 'a direction override', set('name', `a${String.fromCharCode(0x202e)}`)],
  [
    'bad_text',
    `${CONTENT}.title.en`,
    'half a surrogate pair in a content',
    set(`${CONTENT}.title.en`, String.fromCharCode(0xd800)),
  ],
  ['bad_color', 'design.colors.main', 'a name of a colour', set('design.colors.main', 'red')],
  ['bad_language', 'languages.1', 'in the list', set('languages.1', 'EN')],
  ['bad_language', 'languages', 'a language twice', set('languages', ['sv', 'sv'])],
  [
    'bad_language',
    `${CONTENT}.title.constructor`,
    'as the key of a text',
    set(`${CONTENT}.title.constructor`, 'x'),
  ],
  ['bad_value', 'design.radius', 'a choice there is not', set('design.radius', 'huge')],
  ['bad_value', `${CONTENT}.opens`, 'a time there is not', set(`${CONTENT}.opens`, '25:00')],
  [
    'bad_value',
    `${CONTENT}.extra.count`,
    'a number over its highest, in one of two shapes',
    set(`${CONTENT}.extra`, { kind: 'count', count: 10 }),
  ],
  [
    'unknown_part',
    'pages.0.sections.0.part',
    'no such part',
    set('pages.0.sections.0.part', 'hero'),
  ],
  [
    'unknown_part',
    'pages.0.sections.0.part',
    'a member every object has',
    set('pages.0.sections.0.part', 'constructor'),
  ],
  [
    'unknown_variant',
    'pages.0.sections.0.variant',
    'the variant of another part',
    set('pages.0.sections.0.variant', 'full'),
  ],
  [
    'feature_missing',
    'pages.0.sections.1.part',
    'a feature that is off',
    () => {},
    { ...TEST_OPTIONS, features: ['sites.other'] },
  ],
  [
    'entitlement_missing',
    'pages.1.sections.0.part',
    'not bought',
    () => {},
    { ...TEST_OPTIONS, entitlements: [] },
  ],
  ['duplicate_key', 'nav.1', 'in the navigation', set('nav', ['about', 'about'])],
  ['duplicate_key', 'footer.1', 'in the footer', set('footer', ['legal', 'legal'])],
  [
    'duplicate_key',
    'pages.1.key',
    'two pages',
    (d) => {
      d.pages.splice(1, 0, { ...d.pages[1], path: '/other', sections: [] });
      d.pages[1].key = 'home';
    },
  ],
  ['duplicate_id', 'pages.2.sections.0.id', 'on another page', set('pages.2.sections.0.id', 's1')],
  ['path_duplicate', 'pages.2.path', 'two pages', set('pages.2.path', '/about')],
  ['path_invalid', 'pages.1.path', 'a capital', set('pages.1.path', '/About')],
  ['path_reserved', 'pages.1.path', 'a language of the site', set('pages.1.path', '/en/about')],
  ['page_unknown', 'nav.0', 'in the navigation', set('nav', ['constructor'])],
  ['page_unknown', 'footer.1', 'in the footer', set('footer', ['legal', 'gone'])],
  ['page_unknown', `${CONTENT}.action.to`, 'in a field', set(`${CONTENT}.action.to`, 'gone')],
  [
    'page_unknown',
    `${CONTENT}.body.en`,
    'in a Markdown text',
    set(`${CONTENT}.body.en`, '[x](gone)'),
  ],
  [
    'address_unsafe',
    `${CONTENT}.items.0.to`,
    'in a field',
    set(`${CONTENT}.items.0.to`, 'javascript:x'),
  ],
  [
    'address_unsafe',
    `${CONTENT}.body.sv`,
    'in a Markdown text',
    set(`${CONTENT}.body.sv`, '[x](javascript:x)'),
  ],
  [
    'image_unknown',
    `${CONTENT}.picture.image`,
    'a member every object has',
    set(`${CONTENT}.picture.image`, 'constructor'),
  ],
  [
    'image_alt_missing',
    `${CONTENT}.picture.alt.sv`,
    'only in another language',
    set(`${CONTENT}.picture.alt`, { en: 'A door' }),
  ],
  [
    'image_alt_missing',
    `${CONTENT}.picture.alt.sv`,
    'nothing visible',
    set(`${CONTENT}.picture.alt.sv`, invisible),
  ],
  [
    'image_alt_missing',
    `${CONTENT}.picture.alt`,
    'without the member',
    drop(`${CONTENT}.picture.alt`),
  ],
  [
    'contrast_low',
    'design.colors.onMain',
    'a text on its ground',
    (d) => {
      d.design.colors.onMain = d.design.colors.main;
    },
  ],
  [
    'contrast_low',
    'design.colors.line',
    'a line on both grounds',
    (d) => {
      d.design.colors.line = d.design.colors.page;
    },
  ],
  ...['companyName', 'address', 'email'].map(
    (name): Case => ['legal_missing', `legal.${name}`, 'empty', set(`legal.${name}`, '')],
  ),
  ['legal_missing', 'legal.address', 'nothing visible', set('legal.address', invisible)],
  [
    'legal_page_missing',
    'pages',
    'only the privacy text',
    set('pages.2.sections.0.variant', 'privacy'),
  ],
  [
    'privacy_missing',
    'pages',
    'only the legal details',
    set('pages.2.sections.0.variant', 'imprint'),
  ],
  ['text_too_long', 'pages.0.title.en', 'a title', set('pages.0.title.en', 'x'.repeat(121))],
  [
    'text_too_long',
    'pages.0.description.en',
    'a description',
    set('pages.0.description.en', 'x'.repeat(321)),
  ],
  [
    'text_too_long',
    `${CONTENT}.title.sv`,
    'a text of a part',
    set(`${CONTENT}.title.sv`, 'x'.repeat(81)),
  ],
  [
    'text_too_long',
    'pages.0.sections.1.content.title.sv',
    'over the length its part names, below that of the schema',
    (d) => {
      d.pages[0].sections[1].part = 'short';
      d.pages[0].sections[1].content.title.sv = 'x'.repeat(11);
    },
  ],
  [
    'language_missing',
    'pages.0.title.sv',
    'a title without the default language',
    drop('pages.0.title.sv'),
  ],
  [
    'language_missing',
    `${CONTENT}.extra.note.sv`,
    'a text of a part with nothing visible',
    set(`${CONTENT}.extra.note.sv`, invisible),
  ],
  ['language_unknown', 'pages.0.description.de', 'of a page', set('pages.0.description.de', 'x')],
  [
    'language_unknown',
    `${CONTENT}.items.0.label.de`,
    'of a part',
    set(`${CONTENT}.items.0.label.de`, 'x'),
  ],
  [
    'form_question_forbidden',
    'pages.0.sections.1.content.title',
    'a text that asks for a secret',
    (d) => {
      d.pages[0].sections[1].part = 'asking';
      d.pages[0].sections[1].content.title.sv = 'secret';
    },
  ],
];

describe('checkSite', () => {
  it('accepts the test site, unchanged and without a note', () => {
    expect(check(testSite(), TEST_OPTIONS)).toEqual({ ok: true, doc: testSite(), notes: [] });
  });

  for (const [code, path, what, change, options] of CASES) {
    it(`${code} at "${path}": ${what}`, () => {
      expect(problems(change, options)).toEqual([`${path} ${code}`]);
    });
  }

  it('has a case for every code, and no code twice', () => {
    expect([...new Set(CASES.map(([code]) => code))].sort()).toEqual(
      [...SITE_PROBLEM_CODES].sort(),
    );
    expect(new Set(SITE_PROBLEM_CODES).size).toBe(SITE_PROBLEM_CODES.length);
  });

  it('names at most 200 problems, in the order of the document, each once', () => {
    const many = (d: Loose) => {
      d.nav = ['gone'];
      d.legal.email = '';
      d.pages[2].path = '/about';
      content(d).title.sv = '';
      content(d).link = '#x';
      content(d).body.sv = '[x](#a) [x](#b)';
      d.pages[0].title.sv = '';
      d.pages[1].sections[1].id = 's1';
    };
    expect(problems(many)).toEqual([
      'legal.email legal_missing',
      'nav.0 page_unknown',
      'pages.0.title.sv language_missing',
      `${CONTENT}.title.sv language_missing`,
      `${CONTENT}.body.sv address_unsafe`,
      `${CONTENT}.link address_unsafe`,
      'pages.1.sections.1.id duplicate_id',
      'pages.2.path path_duplicate',
    ]);
    // The order of the members in the document, not that of the schema.
    const turned = Object.fromEntries(Object.entries(testSite()).reverse()) as Loose;
    turned.legal.email = '';
    turned.nav = ['gone'];
    const result = check(turned, TEST_OPTIONS);
    expect(result.ok ? [] : result.problems.map((p) => p.path)).toEqual(['nav.0', 'legal.email']);

    const wrong = problems((d) => {
      d.pages = Array.from({ length: 10 }, () => ({ ...d.pages[0], sections: Array(30).fill(7) }));
    });
    expect(wrong).toHaveLength(200);
    expect(wrong[0]).toBe('pages.0.sections.0 bad_value');
    expect(wrong[199]).toBe('pages.6.sections.19 bad_value');
  });

  it('still names the rest when a part is unknown or its content is refused', () => {
    const found = problems((d) => {
      first(d).part = 'hero';
      d.pages[0].sections[1].content = null;
      d.legal.email = '';
    });
    expect(found).toEqual([
      'legal.email legal_missing',
      'pages.0.sections.0.part unknown_part',
      'pages.0.sections.1.content bad_value',
    ]);
  });
});

it('a picture whose part lets the text alternative be null is refused without one', () => {
  const image = z.string();
  siteFields.add(image, { kind: 'image', max: 64 });
  const loose = definePart<{ image: string; alt: Text | null }>({
    key: 'loose',
    feature: null,
    entitlement: null,
    variants: ['plain'],
    schema: z.strictObject({ image, alt: textField(80).nullable() }),
    data: [],
    script: null,
    render: () => createElement('p'),
  });
  const doc = testSite();
  Object.assign(first(doc), { part: 'loose', content: { image: 'img-1', alt: null } });
  expect(createSiteCheck([...TEST_PARTS, loose])(doc, TEST_OPTIONS)).toEqual({
    ok: false,
    problems: [{ path: `${CONTENT}.alt`, code: 'image_alt_missing' }],
  });
});

describe('paths', () => {
  const path = (value: string) =>
    problems((d) => {
      d.pages[1].path = value;
    });

  it.each([
    ['', 'nothing'],
    ['about', 'no slash'],
    ['//evil.example.com', 'another host'],
    ['//evil', 'another host in the allowed characters'],
    ['/a//b', 'two slashes'],
    ['/about/', 'a slash at the end'],
    ['//', 'two slashes alone'],
    ['/a.b', 'a dot'],
    ['/../a', 'a way up'],
    ['/a b', 'a space'],
    ['/a?b', 'a query'],
    ['/a%2fb', 'an escape'],
    ['/a\\b', 'a backslash'],
    ['/å', 'a letter outside ASCII'],
    ['/about\n', 'a line feed at the end'],
    [`/${'a'.repeat(121)}`, 'too long'],
  ])('%j is invalid: %s', (value) => {
    expect(path(value)).toEqual(['pages.1.path path_invalid']);
  });

  it.each(['/_s', '/_s/form', '/_sx', '/api', '/api/health', '/sv', '/en', '/en/about', '/EN/a'])(
    '%s is reserved',
    (value) => {
      expect(path(value)).toEqual(['pages.1.path path_reserved']);
    },
  );

  it('a language is compared without its case', () => {
    const found = problems((d) => {
      d.languages.push('zh-Hant-TW');
      d.pages[1].path = '/zh-hant-tw/about';
    });
    expect(found).toEqual(['pages.1.path path_reserved']);
  });

  it.each(['/a', '/apis', '/english', '/de', '/about/en', '/a/b-c/1', `/${'a'.repeat(120)}`])(
    '%s is a path',
    (value) => {
      expect(path(value)).toEqual([]);
    },
  );
});

describe('addresses', () => {
  // Markdown ends an address at white space and at `)`, and a text refuses control characters.
  const inMarkdown = (value: string) =>
    /^[^\s)]+$/.test(value) && !/\p{Cc}/u.test(value) && value.length < 1_500;
  const shapes = [
    (a: string) => `[x](${a})`,
    (a: string) => `a **b [x](${a}) c** d`,
    (a: string) => `a *b [x](${a}) c* d`,
    (a: string) => `**[x](https://a.example.com/)** and [**x** y](${a})`,
    (a: string) => `- one\n- two [x](${a})`,
    (a: string) => `1. one\n2. **two [x](${a})**`,
    (a: string) => `text\n\n## A heading [x](${a})`,
  ];
  // A page key is a page of the site or none, which is another code.
  const accepted = ACCEPTED.map(([value]) => value).filter((value) => value.includes(':'));
  const refused = REFUSED.map(([value]) => value);

  it('judges each address of a field as `readAddress` does', () => {
    const at = `${CONTENT}.link`;
    const link = (value: string) =>
      problems((d) => {
        content(d).link = value;
      });
    for (const value of accepted) expect([value, link(value)]).toEqual([value, []]);
    for (const value of refused) {
      const code = value.length > 2_000 ? 'text_too_long' : 'address_unsafe';
      const expected = /[^\P{Cc}\t\n\r]/u.test(value) ? 'bad_text' : code;
      expect([value, link(value)]).toEqual([value, [`${at} ${expected}`]]);
    }
  });

  it('judges each address in Markdown, at any depth', () => {
    const body = (value: string) =>
      problems((d) => {
        content(d).body.en = value;
      });
    // Emphasis ends at a `*`, so an address with one is no link there.
    const usable = (value: string) => inMarkdown(value) && !value.includes('*');
    expect(refused.filter(usable).length).toBeGreaterThan(50);
    for (const shape of shapes) {
      for (const value of accepted.filter(usable)) {
        expect([shape(value), body(shape(value))]).toEqual([shape(value), []]);
      }
      for (const value of refused.filter(usable)) {
        const found = body(shape(value));
        expect([shape(value), found]).toEqual([
          shape(value),
          [`${CONTENT}.body.en address_unsafe`],
        ]);
      }
    }
  });

  it('leaves alone what Markdown shows as text', () => {
    const found = problems((d) => {
      content(d).body.sv = '`[x](javascript:x)` and [x] (javascript:x) and javascript:x';
      content(d).title.sv = '[x](javascript:x)';
    });
    expect(found).toEqual([]);
  });
});

describe('notes', () => {
  it.each<[string, (doc: Loose) => void]>([
    [
      'pages.0.title.en translation_missing',
      (d) => {
        delete d.pages[0].title.en;
      },
    ],
    [
      `${CONTENT}.picture.alt.en translation_missing`,
      (d) => {
        content(d).picture.alt.en = invisible;
      },
    ],
    [
      'pages.1.sections.1.facts quotes_without_fact',
      (d) => {
        d.pages[1].sections[1].facts = [];
      },
    ],
    [
      'pages.2 page_not_linked',
      (d) => {
        d.footer = [];
      },
    ],
  ])('%s', (expected, change) => {
    expect(notes(change)).toEqual([expected]);
  });

  it('front_page_missing: no page with the path `/`', () => {
    const found = notes((d) => {
      d.pages[0].path = '/home';
      d.nav.push('home');
    });
    expect(found).toEqual(['pages front_page_missing']);
  });

  it('a link in a text links a page, a link of a page to itself does not', () => {
    const only = (body: string) =>
      notes((d) => {
        d.footer = [];
        content(d).body = { sv: body, en: 'x' };
      });
    expect(only('- **[x](legal)**')).toEqual([]);
    const self = notes((d) => {
      d.footer = [];
      const { content: every } = first(d);
      d.pages[2].sections.push({ ...first(d), id: 's9', content: { ...every, link: 'legal' } });
    });
    expect(self).toEqual(['pages.2 page_not_linked']);
  });
});
