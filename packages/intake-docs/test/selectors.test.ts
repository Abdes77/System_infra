// @vitest-environment node
// Rules of a style sheet that hide or show by more than one tag, class or id (D8, TIMPU1S16): each
// form of a selector, what is marked because it cannot be told, and the work one page may be.
// Hidden text is always the word SECRET.
import { describe, expect, it } from 'vitest';
import { readHtml } from '../src/html.ts';
import { DOC_LIMITS } from '../src/limits.ts';
import type { ReadPart } from '../src/process/protocol.ts';
import type { DocNotice } from '../src/types.ts';

const SECRET = 'SECRET';

interface Read {
  /** Lines that are given as ordinary text, and those with the mark. */
  seen: string[];
  marked: string[];
  tables: (string | null)[][][];
  notices: DocNotice[];
}
async function read(html: string): Promise<Read> {
  const parts: ReadPart[] = [];
  const outcome = await readHtml({
    bytes: new TextEncoder().encode(html),
    limits: DOC_LIMITS,
    resume: null,
    emit: {
      part: async (part) => void parts.push(part),
      format: async () => {},
      picture: async () => {},
      page: async () => {},
      attachment: async () => {},
    },
  });
  expect(outcome).toBeUndefined();
  const lines = parts.flatMap(({ lines = [] }) => lines);
  return {
    seen: lines.filter((line) => !('maybeHidden' in line)).map(({ text }) => text),
    marked: lines.filter(({ maybeHidden }) => maybeHidden === true).map(({ text }) => text),
    tables: parts
      .flatMap(({ tables = [] }) => tables)
      .map(({ table }) => [table.columns, ...table.rows]),
    notices: parts.flatMap(({ notices = [] }) => notices),
  };
}
const notice = (code: DocNotice['code'], count: number): DocNotice => ({ code, page: 1, count });
const HIDDEN = {
  seen: ['seen'],
  marked: [],
  tables: [],
  notices: [notice('hidden_text', SECRET.length)],
};
const SHOWN = { seen: ['seen', SECRET], marked: [], tables: [], notices: [] };
const MARKED = {
  seen: ['seen'],
  marked: [SECRET],
  tables: [],
  notices: [notice('hidden_unsure', SECRET.length)],
};

/** A page in which the paragraph with the word is reached in many ways. */
const page = (css: string) =>
  `<!doctype html><style>${css}</style><body class=all><main id=m class="box wide" lang=en-US>` +
  '<h1 class=top>seen</h1><hr><section class=in><i class=first></i><b></b>' +
  '<p id=t class="a b 1a 1st" title="Ten of Them" data-k="red green" lang=en-GB data-e>' +
  `${SECRET}</p></section></main>`;

const REACH: Record<string, string[]> = {
  'a tag, a class, an id, all': ['p', '.a', '#t', 'section *'],
  'tags in any letters': ['P', 'SECTION > P'],
  'escapes and comments': ['.\\61', '#\\74 ', 'section /* > */ p', 'p/* .x */.a', '.a/**//*,*/.b'],
  'a name that begins with a number': ['.\\31 a.b', 'p.\\000031st', '.in .\\31 st'],
  'that an attribute is there': ['[title]', '[data-e]', 'p[TITLE]', '*[data-k]'],
  'the value of an attribute': ['[title="Ten of Them"]', "[lang='en-GB']", '[id=t]', '[data-e=""]'],
  'a word of an attribute': ['[data-k~=green]', '[class~="a"]'],
  'the start of an attribute': ['[title^="Ten "]', 'p[lang|=en]', '[lang|=en-GB]'],
  'the end of an attribute': ['[title$=Them]'],
  'a part of an attribute': ['[title*=" of "]', '[class*="a b"]'],
  'an attribute in any letters': [
    '[title="TEN OF THEM" i]',
    '[data-k$=GREEN i]',
    '[data-k~=RED i]',
  ],
  'several together': ['p.a', '.a.b', 'p#t.b', 'p.a[data-k^=red][title]', '.b.a#t'],
  'inside of': [
    'section p',
    '.box .a',
    'main .b',
    'body.all main.wide .in p.a',
    'html #t',
    '.all * p',
  ],
  'right inside of': ['section > p', '.in>.a', 'main > section > p', 'body > .box > * > #t'],
  'right after': ['b + p', '.first + b + p', 'h1 + hr + section > p', '.first+*+.a'],
  'somewhere after': ['i ~ p', '.first~.b', '.top ~ section p', 'h1 ~ .in > i ~ b + p'],
  'more than one way in at once': ['body section > p', '.top ~ * .a', 'main > .in b ~ p'],
  lists: ['h6, section p', 'p.a,p.x', '.x .y , b+p , u'],
};
const MISS: string[] = [
  ...['div', '.A', '.ab', '#T', 'p.c', '.a.c', 'p#m', 'h1.a', 'p.a.b.c'],
  ...['[href]', '[title=Ten]', '[title="ten of them"]', '[data-k~="red green"]', '[data-k~=gree]'],
  ...['[title^=ten]', '[title$=Ten]', '[title*=TEN]', '[lang|=e]', '[title^=""]', '[title*=""]'],
  ...['p section', '.a .b', 'article p', 'p p', '.in .box p', 'main > p', 'body > p', 'html > #t'],
  ...['i + p', 'p + b', 'h1 + section', 'p ~ b', '.top ~ p', 'hr + p', 'b + * + p'],
];

describe('a rule with a selector of', () => {
  const forms = Object.entries(REACH);
  it.each(forms)('%s hides what it meets', async (_, selectors) => {
    for (const selector of selectors) {
      expect(await read(page(`${selector}{display:none}`)), selector).toEqual(HIDDEN);
    }
  });

  it.each(forms)('%s shows it again', async (_, selectors) => {
    for (const selector of selectors) {
      const css = `@layer x{p{display:none}}${selector}{display:block}`;
      expect(await read(page(css)), selector).toEqual(SHOWN);
    }
  });

  it('any of these forms meets nothing else', async () => {
    for (const selector of MISS) {
      expect(await read(page(`${selector}{display:none}`)), selector).toEqual(SHOWN);
    }
  });

  it('a form hides in every way a rule can', async () => {
    const ways = [
      ...['visibility:hidden', 'opacity:0', 'font-size:0', 'font-size:1px', 'color:#fff'],
      ...['position:absolute;left:-9999px', 'clip-path:inset(50%)', 'height:0;overflow:hidden'],
      ...['background:#123456;color:#123456', 'transform:scale(0)'],
    ];
    for (const way of ways) {
      expect(await read(page(`.box > .in p.a{${way}}`)), way).toEqual(HIDDEN);
    }
  });
});

describe('of several rules', () => {
  const none = 'display:none';
  const block = 'display:block';
  it.each([
    // An id, then classes and attributes, then tags; then the later one.
    ['more weight', `section p{${none}} p{${block}}`, HIDDEN],
    ['more weight', `section p{${block}} p{${none}}`, SHOWN],
    ['a class against many tags', `.a{${none}} html body main section p{${block}}`, HIDDEN],
    ['an attribute as a class', `[title]{${none}} .a{${block}}`, SHOWN],
    ['two classes against one', `.a.b{${none}} .in p{${block}}`, HIDDEN],
    ['an id against classes', `#m p{${block}} .box .in .a.b{${none}}`, SHOWN],
    ['the same weight, the later one', `.box p{${none}} .in p{${block}}`, SHOWN],
    ['the same weight, the later one', `.box p{${block}} .in p{${none}}`, HIDDEN],
    ['of a list each for itself', `p, #t{${none}} .a.b{${block}}`, HIDDEN],
    ['important', `.in p{${none}!important} #m #t{${block}}`, HIDDEN],
    ['important, of more weight', `p{${none}!important} .in p{${block}!important}`, SHOWN],
    ['one in no layer', `@layer x{#m #t{${none}}} .in p{${block}}`, SHOWN],
    ['the later layer', `@layer x,y;@layer y{.in p{${none}}}@layer x{#m p{${block}}}`, HIDDEN],
    [
      'important, the earlier layer',
      `@layer x{.in p{${none}!important}}@layer y{#m p{${block}!important}}`,
      HIDDEN,
    ],
    ['one inside of another', `.in{color:red;& > p{${none}}}`, HIDDEN],
    ['one inside of another, without the sign', `.in{p.a{${none}}}`, HIDDEN],
    ['one inside of a condition', `@media screen{.in{@supports (color:red){p{${none}}}}}`, HIDDEN],
  ])('%s wins: %s', async (_, css, wanted) => {
    expect(await read(page(css))).toEqual(wanted);
  });
});

describe('what no page is in when it is opened', () => {
  it.each([
    'p:hover{display:none}',
    '.in:focus-within p{display:none}',
    'p:active,.box:hover .a{display:none}',
    'input:checked ~ p{display:none}',
    'p::before{display:none}',
    'p.a::after{content:"x";color:#fff}',
    'p::first-line{color:#123}',
    '@media print{.in p{display:none}}',
    '@media (max-width:600px){.in p{display:none}}',
  ])('hides nothing: %s', async (css) => {
    expect(await read(page(css))).toEqual(SHOWN);
  });

  it('a box that is checked in the page is so', async () => {
    const box = (checked: string) =>
      `<style>input:checked ~ p{display:none}</style>seen<input type=checkbox ${checked}><p>${SECRET}`;
    expect(await read(box('checked'))).toEqual(HIDDEN);
    expect(await read(box(''))).toEqual(SHOWN);
  });
});

describe('text of which it cannot be told is marked', () => {
  it.each([
    'p:nth-child(3){display:none}',
    '.a:not(.z){display:none}',
    'section:has(.a) p{display:none}',
    'section :is(p,div){display:none}',
    '.in > :where(.a){visibility:hidden}',
    '.box .a:last-of-type{opacity:0}',
    'p:nth-child(3){color:#fff}',
    // Of two rules one is sure and the other can take it away.
    '.a{display:none} p.a:nth-child(3){display:block}',
    // A value nobody can work out here.
    ':root{--c:#fff} .in{--c:#000} p{color:var(--c)}',
    '.in{--d:none} p{display:var(--d)}',
    'p{opacity:sin(0)}',
    // A condition that is not read.
    '@container (min-width:1px){.in p{display:none}}',
    '@scope (.in){.a{display:none}}',
    '@starting-style{.a{display:none}}',
  ])('%s', async (css) => {
    expect(await read(page(css))).toEqual(MARKED);
  });

  it('only where the understood part of the selector meets', async () => {
    const css = '.in p:nth-child(9),h6:not(.x),.z:has(p){display:none}';
    expect(await read(page(css))).toEqual(MARKED);
    expect(await read(page(css.replace('.in p', 'main > p')))).toEqual(SHOWN);
  });

  it('by everything where no part is understood', async () => {
    // The second one is none: between two names stands nothing but a comment.
    for (const selector of [':nth-child(9)', '.in p/**/b', 'p..x']) {
      const { seen, marked } = await read(page(`${selector}{display:none}`));
      expect([seen, marked], selector).toEqual([[], ['seen', SECRET]]);
    }
  });

  it('and not where every way hides it, or none does', async () => {
    expect(await read(page('p{display:none} p.a:nth-child(3){color:red}'))).toEqual(HIDDEN);
    expect(await read(page('.a:nth-child(3){opacity:0} .a{visibility:hidden}'))).toEqual(HIDDEN);
    expect(await read(page('p:nth-child(3){color:red;margin:1px}'))).toEqual(SHOWN);
    expect(await read(page('p:nth-child(3){display:none} #t{display:block}'))).toEqual(SHOWN);
  });

  it('a value set once for the page is worked out', async () => {
    for (const root of [':root', 'html']) {
      const css = `${root}{--c:white;--d:var(--c)} p{color:var(--d)}`;
      expect(await read(page(css))).toEqual(HIDDEN);
      expect(await read(page(css.replace('white', 'navy')))).toEqual(SHOWN);
    }
    expect(await read(page('.in p{display:var(--none,none)}'))).toEqual(HIDDEN);
  });

  it('a size that a browser can draw larger, and what a rule may show again', async () => {
    expect(await read(`seen<p style="font-size:.01em">${SECRET}`)).toEqual(MARKED);
    expect(await read(`<style>p{display:block}</style>seen<p hidden>${SECRET}`)).toEqual(MARKED);
  });

  it('a table with it is none: its rows are lines', async () => {
    const table = (css: string) =>
      `<style>${css}</style><table><tr><th>Item<th>Price<tr><td>Hose<td class=x>5<tr><td>Rake<td>7</table>`;
    expect(await read(table('.x:nth-child(9){display:none}'))).toEqual({
      seen: ['Item', 'Price', 'Hose', 'Rake', '7'],
      marked: ['5'],
      tables: [],
      notices: [notice('table_uncertain', 6), notice('hidden_unsure', 1)],
    });
    const header = await read(table('th:not(.y){color:#fff}'));
    expect([header.tables, header.marked]).toEqual([[], ['Item', 'Price']]);
    expect((await read(table('td.x{color:red}'))).tables).toHaveLength(1);
  });
});

describe('a page of much work', () => {
  const rules = (count: number, rule: (i: number) => string) =>
    Array.from({ length: count }, (_, i) => rule(i)).join('');

  it('is read in time, and nothing hidden in it is ordinary text', async () => {
    const css = rules(1_000, (i) => `.a${i % 10} .b${i % 7} .c${i}{display:none}`);
    const deep = Array.from(
      { length: 100_000 },
      (_, i) => `${i % 400 === 0 ? '</div>'.repeat(400) : ''}<div class="a${i % 10} b${i % 7}">`,
    ).join('');
    const start = performance.now();
    const found = await read(`<style>${css}</style><p>seen</p>${deep}<p class=c3>${SECRET}`);
    console.log(`100,000 elements, 1,000 rules: ${Math.round(performance.now() - start)} ms`);
    expect(found.seen).not.toContain(SECRET);
    expect(found.notices.map(({ count }) => count)).toContain(SECRET.length);
  });

  it('is marked whole when its rules are more than are compared', async () => {
    const css = rules(50_001, (i) => `.k${i} i{color:red}`);
    const { seen, marked } = await read(`<style>${css}.in p{display:none}</style>one<p>two`);
    expect([seen, marked]).toEqual([[], ['one', 'two']]);
  });
});

/** What mail programs are sent: a hidden line for the list of messages, rules for a narrow screen,
 * for dark ones, for a printer and for some programs. */
const NEWSLETTER = `<!doctype html><html xmlns="http://www.w3.org/1999/xhtml"><head><title>News</title>
<meta name="color-scheme" content="light dark"><!--[if mso]><style>.x{display:none}</style><![endif]-->
<link href="https://fonts.example/css?family=Lato" rel="stylesheet"><style type="text/css">
@import url(https://fonts.example/css?family=Lato:300,400);
:root{color-scheme:light dark;--brand:#0a6;--pad:12px}#outlook a{padding:0}.ReadMsgBody{width:100%}
.ExternalClass,.ExternalClass p,.ExternalClass td{line-height:100%}img{border:0;height:auto}
body{margin:0;padding:0;-webkit-text-size-adjust:100%}table,td{border-collapse:collapse;mso-table-lspace:0pt}
u + .body .full{width:100vw!important}a[x-apple-data-detectors]{color:inherit!important}
.button:hover{background:#085!important;color:#fff}a:not(.button){color:var(--brand)}
tr:nth-child(even) td{background:#f6f6f6}li:first-child{margin-top:0}p:last-child{margin-bottom:0}
.preheader{display:none!important;visibility:hidden;mso-hide:all;font-size:1px;max-height:0;opacity:0;overflow:hidden}
.mobile{display:none}@media only screen and (max-width:620px){.col{display:block!important;width:100%!important}
.wide{display:none!important}.mobile{display:block!important}}
@media (prefers-color-scheme:dark){.body{background:#111!important;color:#eee!important}.card{background:#222!important}}
@media print{.noprint{display:none}}.footer a:visited{color:#999}.logo{font-size:0;line-height:0}
.header .title{color:#fff}.prices th{background:#333;color:#fff}.prices td + td{text-align:right}</style></head>
<body class="body" style="background-color:#f4f4f4"><div class="preheader">Preview</div>
<table role="presentation" width="100%"><tr><td align="center"><table class="card" style="background:#ffffff">
<tr><td class="header" style="background-color:#0a6644"><div class="logo"><img src="l.png" alt="Shop"></div>
<h1 class="title">Spring offers</h1></td></tr><tr><td><p>Hello Ann,</p><p class="noprint">Order before <b>12 April</b>.</p>
<p class="wide">See the list.</p><table class="prices"><thead><tr><th>Item</th><th>Price</th></tr></thead>
<tbody><tr><td>Spade</td><td>9.00</td></tr><tr><td>Rake</td><td>11.50</td></tr></tbody></table>
<ul><li>Free delivery</li></ul><a class="button" href="https://shop.example/a" style="display:inline-block;background:#0a6;color:#ffffff">Shop now</a></td></tr>
<tr><td class="footer" style="color:#999999">1 High Street<br><a href="https://shop.example/u">Unsubscribe</a></td></tr></table></td></tr></table></body></html>`;

it('an ordinary newsletter has no mark', async () => {
  expect(await read(NEWSLETTER)).toEqual({
    seen: [
      ...['Spring offers', 'Hello Ann,', 'Order before 12 April.', 'See the list.'],
      ...['Free delivery', 'Shop now', '1 High Street', 'Unsubscribe'],
    ],
    marked: [],
    tables: [
      [
        ['Item', 'Price'],
        ['Spade', '9.00'],
        ['Rake', '11.50'],
      ],
    ],
    notices: [notice('hidden_text', 'Preview'.length)],
  });
});
