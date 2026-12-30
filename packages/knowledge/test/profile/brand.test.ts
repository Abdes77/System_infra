// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  type Brand,
  brandFrom,
  MAX_BRAND_CSS,
  MAX_BRAND_HTML,
  picturesOf,
  styleSheetsOf,
} from '../../src/profile/brand.ts';

const URL_ = 'https://www.bjorkdala.example/';
const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures-brand/${name}.txt`, import.meta.url), 'utf8');
const read = (html: string, ...css: string[]): Brand => brandFrom({ url: URL_, html, css });
const colors = (css: string, html = '<header></header><a href="/x">x</a>') =>
  read(html, css).colors.map(({ value }) => value);
const color = (written: string) => colors(`header { background: ${written} }`)[0];
const logos = (html: string) => read(html).logos;
const addresses = (html: string) => logos(html).map(({ value }) => value);
const json = (value: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(value)}</script>`;

describe('a whole page', () => {
  const html = fixture('site.html');
  const brand = read(html, fixture('framework.css'), fixture('site.css'));

  it('gives the colours of the business, heaviest first, and none of the others', () => {
    expect(brand.colors).toEqual([
      { value: '#0b5d3b', url: URL_, sure: 3 },
      { value: '#f2780d', url: URL_, sure: 2 },
    ]);
  });
  it('gives the logos, best first', () => {
    expect(brand.logos).toEqual([
      {
        value: 'https://www.bjorkdala.example/img/logo-512.png',
        url: URL_,
        sure: 3,
        alt: null,
        kind: 'structured',
      },
      {
        value: 'https://www.bjorkdala.example/img/logo.png',
        url: URL_,
        sure: 3,
        alt: 'Björkdala Rör & Värme',
        kind: 'header',
      },
      {
        value: 'https://www.bjorkdala.example/icon-192.png',
        url: URL_,
        sure: 1,
        alt: null,
        kind: 'icon',
      },
      {
        value: 'https://www.bjorkdala.example/apple-touch-icon.png',
        url: URL_,
        sure: 1,
        alt: null,
        kind: 'icon',
      },
    ]);
  });
  it('names its own style sheets', () => {
    expect(styleSheetsOf(html, URL_)).toEqual([
      'https://www.bjorkdala.example/css/framework.css',
      'https://www.bjorkdala.example/css/site.css?v=4',
    ]);
  });
  it('gives its pictures', () => {
    expect(picturesOf(html, URL_)).toEqual([
      { src: 'https://www.bjorkdala.example/img/logo.png', alt: 'Björkdala Rör & Värme' },
      { src: 'https://www.bjorkdala.example/img/phone.png', alt: null },
      { src: 'https://www.bjorkdala.example/img/van.jpg', alt: 'Vår servicebil' },
      { src: 'https://www.bjorkdala.example/img/team.jpg', alt: 'Teamet' },
      { src: 'https://www.bjorkdala.example/img/safe-water-logo.png', alt: 'Säker vatten logo' },
    ]);
  });
});

describe('ways of writing a colour', () => {
  it.each([
    ['#c03', '#cc0033'],
    ['#c03f', '#cc0033'],
    ['#CC0033', '#cc0033'],
    ['#cc003380', '#cc0033'],
    ['rgb(204, 0, 51)', '#cc0033'],
    ['rgb(204 0 51)', '#cc0033'],
    ['rgb(80%, 0%, 20%)', '#cc0033'],
    ['rgba(204, 0, 51, .8)', '#cc0033'],
    ['rgb(204 0 51 / 80%)', '#cc0033'],
    ['RGB(999 -4 51)', '#ff0033'],
    ['rgb(204 none 51)', '#cc0033'],
    ['hsl(345, 100%, 40%)', '#cc0033'],
    ['hsl(345deg 100% 40%)', '#cc0033'],
    ['hsl(-15 100% 40% / 0.9)', '#cc0033'],
    ['hsla(345, 100%, 40%, 1)', '#cc0033'],
    ['hsl(0.5turn 100% 40%)', '#00cccc'],
    ['hsl(200grad 100% 40%)', '#00cccc'],
    ['teal', '#008080'],
    ['Orange', '#ffa500'],
    ['#c03 !important', '#cc0033'],
    ['url(a.png) no-repeat #c03', '#cc0033'],
    ['linear-gradient(90deg, rgba(0,0,0,.2), #c03 40%, #03c)', '#cc0033'],
    ['rgb(204 0 51 / var(--set-elsewhere))', '#cc0033'],
  ])('reads %s', (written, value) => {
    expect(color(written)).toBe(value);
  });
  it.each([
    'transparent',
    '#cc00337f',
    '#c037',
    'rgba(204, 0, 51, 0.49)',
    'hsl(345 100% 40% / 20%)',
    'oklch(0.6 0.2 20)',
    'color-mix(in srgb, #c03, #03c)',
    '#c0',
    '#cc003',
    'rgb(204, 0)',
    'rgb(204 0 51 1 1)',
    'rgb(204 / 0 51)',
    'rgb(from #c03 r g b)',
    'hsl(10% 100% 40%)',
    'hsl(1e999 100% 40%)',
    'rebeccapurple',
    'inherit',
    'url(#c03)',
  ])('finds none in %s', (written) => {
    expect(color(written)).toBeUndefined();
  });
});

describe('variables', () => {
  it('are resolved from :root, html and body', () => {
    expect(
      colors(
        ':root{--a:#c03} html{--b:#0a5} body{--c:#05a}' +
          'header{background:var(--a)} .btn{background:var(--b)} a{color:var( --c )}',
        '<a class="btn"></a>',
      ),
    ).toEqual(['#cc0033', '#00aa55', '#0055aa']);
  });
  it('are not taken from another rule', () => {
    expect(colors('.x{--a:#c03} header{background:var(--a)}', '<p class="x">')).toEqual([]);
  });
  it('are followed 5 steps and no more', () => {
    const chain = ':root{--a:var(--b);--b:var(--c);--c:var(--d);--d:var(--e);--e:#c03}';
    expect(colors(`${chain}header{background:var(--a)}`)).toEqual(['#cc0033']);
    expect(colors(`:root{--z:var(--a)}${chain}header{background:var(--z)}`)).toEqual([]);
  });
  it('end in a loop', () => {
    const css = ':root{--brand:var(--b);--b:var(--brand)} header{background:var(--brand)}';
    expect(colors(css)).toEqual([]);
    expect(colors(`${css} a{color:rgb(var(--b))}`)).toEqual([]);
  });
  it('have a value to fall back on, for one that is not set', () => {
    expect(colors('header{background:var(--none, var(--none2, #c03))}')).toEqual(['#cc0033']);
    expect(colors(':root{--a:#05a} header{background:var(--a, #c03)}')).toEqual(['#0055aa']);
  });
  it('hold the numbers of a colour', () => {
    expect(colors(':root{--n:204, 0, 51} header{background:rgba(var(--n), var(--o, 1))}')).toEqual([
      '#cc0033',
    ]);
    expect(colors(':root{--n:345 100% 40%} header{background:hsl(var(--n))}')).toEqual(['#cc0033']);
  });
  it('named after the brand count by themselves, those of a state or of text do not', () => {
    expect(read('', ':root{--my-Brand-1:#c03}').colors).toEqual([
      { value: '#cc0033', url: URL_, sure: 2 },
    ]);
    expect(colors(':root{--primary-hover:#c03;--text-primary:#05a;--other:#0a5}')).toEqual([]);
    expect(colors(':root{--primary-border:1px solid #c03;--brand-font:Red Hat}')).toEqual([]);
  });
  it('may be named like a part of an object', () => {
    for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      expect(colors(`header{background:var(${name})}`)).toEqual([]);
      expect(colors(`header{background:var(--${name})}`)).toEqual([]);
      expect(colors(`:root{--${name}:#c03} header{background:var(--${name})}`)).toEqual([
        '#cc0033',
      ]);
    }
    expect(colors('.constructor{background:#c03} .__proto__ .btn{background:#c03}')).toEqual([]);
    expect(colors('header{background:constructor;color:__proto__}')).toEqual([]);
  });
  it('are taken from outside @media first', () => {
    const css = ':root{--brand:#c03} @media (min-width:9px){:root{--brand:#05a;--accent:#0a5}}';
    expect(colors(css)).toEqual(['#cc0033', '#00aa55']);
  });
});

describe('what a colour weighs', () => {
  it('puts the theme colour before a variable, a header, a link and a heading', () => {
    const css =
      'h1{color:#0a5} a{color:#a0a} header{background:#05a} :root{--accent:#c60} h2{color:#088}';
    expect(read('<meta name="theme-color" content="#c03">', css).colors).toEqual([
      { value: '#cc0033', url: URL_, sure: 3 },
      { value: '#cc6600', url: URL_, sure: 2 },
      { value: '#0055aa', url: URL_, sure: 2 },
      { value: '#aa00aa', url: URL_, sure: 1 },
      { value: '#00aa55', url: URL_, sure: 1 },
      { value: '#008888', url: URL_, sure: 1 },
    ]);
  });
  it('adds up the uses, at most three of a kind', () => {
    // Links: 3 × 2 = 6 for the many, which is more than 4 and less than 4 + 4.
    const many = ['p', 'li', 'td', 'dd', 'main', 'ul']
      .map((tag) => `${tag} a{color:#a0a}`)
      .join('');
    expect(colors(`${many} header{background:#05a}`)).toEqual(['#aa00aa', '#0055aa']);
    expect(colors(`${many} header{background:#05a} button{background:#05a}`)).toEqual([
      '#0055aa',
      '#aa00aa',
    ]);
  });
  it('knows a button and a header by tag, class, type and role', () => {
    for (const selector of [
      'button',
      '.btn',
      '.button',
      '.btn-buy',
      '[type=submit]',
      'input[type="submit"]',
      'nav',
      '.navbar',
      '#header',
      '[role=banner]',
      'body > .wrap ~ header.top',
    ]) {
      const html = '<div class="btn button btn-buy navbar wrap top">';
      expect(read(html, `${selector}{background:#c03}`).colors, selector).toEqual([
        { value: '#cc0033', url: URL_, sure: 2 },
      ]);
    }
  });
  it('knows an element by the class it carries on this page', () => {
    const html = '<header class="stripe"><button class="go">x</button></header><p class="note">';
    expect(colors('.stripe{background:#c03}', html)).toEqual(['#cc0033']);
    expect(colors('.go{background:#c03}', html)).toEqual(['#cc0033']);
    expect(colors('.note{background:#c03;color:#c03}', html)).toEqual([]);
  });
  it('leaves the header of an article and the parts inside a header out', () => {
    expect(colors('article header{background:#c03} header p{background:#05a}')).toEqual([]);
  });
  it('lets a later rule replace an earlier one', () => {
    expect(colors('a{color:#05a} a{color:#c03}')).toEqual(['#cc0033']);
    expect(colors('header{background:#05a} header{background:none}')).toEqual([]);
  });
  it('counts no state, no part and no dark theme by attribute', () => {
    const css =
      'a:hover,a:focus,a:visited,a::before,a:after,[data-theme=dark] a,a:is(:hover,:focus){color:#c03}';
    expect(colors(css)).toEqual([]);
    expect(colors('a:hover,a:not(:hover){color:#c03}')).toEqual(['#cc0033']);
  });
  it('counts no other medium', () => {
    const css = 'header{background:#c03}';
    for (const medium of [
      'print',
      '(prefers-color-scheme: dark)',
      'print, (prefers-color-scheme:dark)',
    ]) {
      expect(colors(`@media ${medium}{${css}}`), medium).toEqual([]);
      expect(colors('', `<style media="${medium}">${css}</style>`), medium).toEqual([]);
    }
    for (const medium of ['screen, print', 'not print', '(prefers-color-scheme: light)']) {
      expect(colors(`@media ${medium}{${css}}`), medium).toEqual(['#cc0033']);
    }
    expect(colors('@media (prefers-color-scheme:dark){:root{--brand:#c03}}')).toEqual([]);
  });
  it('takes the theme colour that is not for the dark', () => {
    const dark = '<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#05a">';
    expect(colors('', dark)).toEqual([]);
    expect(
      colors(
        '',
        `${dark}<meta name="Theme-Color" content="bad"><meta name="theme-color" content=" #c03 ">`,
      ),
    ).toEqual(['#cc0033']);
  });
  it("leaves a framework's unused palette out", () => {
    expect(colors(fixture('framework.css'))).toEqual([]);
    expect(colors(':root{--primary:#007bff}')).toEqual([]);
  });
  it("counts a framework's colour the page uses, and one the site has set", () => {
    const html = '<button class="btn bg-primary">';
    expect(
      colors(`${fixture('framework.css')} .btn.bg-primary{background:var(--bs-primary)}`, html),
    ).toEqual(['#0d6efd']);
    expect(colors(`${fixture('framework.css')} :root{--bs-primary:#c03}`)).toEqual(['#cc0033']);
  });
  it("counts a shop's and a cookie banner's variables only when the page uses them", () => {
    const css = ':root{--wc-primary:#7f54b3;--cc-btn-primary-bg:#2d4156}';
    expect(colors(css)).toEqual([]);
    expect(colors(`${css} header{background:var(--wc-primary)}`)).toEqual(['#7f54b3']);
  });
  it('counts no class that nobody carries', () => {
    expect(colors('.btn{background:#c03} .x a{color:#c03} :is(.y,.z) a{color:#c03}')).toEqual([]);
    expect(colors('a:not(.x){color:#c03}')).toEqual(['#cc0033']);
  });
  it('counts nothing a widget brings', () => {
    const html =
      '<div class="cookie-bar my-consent wp-block-button elementor-1 swiper"><a class="fa-x btn sofa-a">';
    const css = [
      '.cookie-bar',
      '.my-consent',
      '.wp-block-button',
      '.elementor-1',
      '.swiper',
      '.fa-x',
    ]
      .map((name) => `${name} .btn, ${name}.btn{background:#c03}`)
      .join('');
    expect(colors(`${css} .fa-x{color:#c03} :root{--cookie-primary:#c03}`, html)).toEqual([]);
    expect(colors('.sofa-a{color:#c03}', '<a class="sofa-a">')).toEqual(['#cc0033']);
  });
  it('counts no button in a cookie banner, by its style or its own class', () => {
    const html =
      '<div id="CookieBanner"><button class="yes" style="background:#0a4">Yes</button></div>';
    expect(colors('.yes{background:#0a4}', html)).toEqual([]);
  });
  it('counts no colour of danger or of another firm', () => {
    const html = '<a class="btn btn-danger share-facebook button">';
    expect(
      colors('.btn-danger{background:#c03} .button.share-facebook{background:#05a}', html),
    ).toEqual([]);
  });
  it('gives nothing for a site in white, black and grey', () => {
    const css =
      ':root{--primary:#fff;--brand:#111;--accent:#888} header{background:#fafafe} a{color:#030303} h1{color:#7a7f80}';
    expect(read('<meta name="theme-color" content="white">', css).colors).toEqual([]);
  });
  it('makes two near colours one, the heavier', () => {
    expect(colors('a{color:#cc0b33} header{background:#c03}')).toEqual(['#cc0033']);
    expect(colors('a{color:#cc0c33} header{background:#c03}')).toEqual(['#cc0033', '#cc0c33']);
  });
  it('gives at most 8', () => {
    const css = Array.from(
      { length: 12 },
      (_, i) => `li:nth-child(${i}) a{color:hsl(${i * 30} 90% 40%)}`,
    );
    expect(colors(css.join(''))).toHaveLength(8);
  });
});

describe('reading style sheets', () => {
  it('reads @media and @layer one level deep and nothing of the other at-rules', () => {
    expect(colors('@media screen{header{background:#c03}}')).toEqual(['#cc0033']);
    expect(colors('@layer a, b; @layer a{header{background:#c03}} a{color:#05a}')).toEqual([
      '#cc0033',
      '#0055aa',
    ]);
    expect(colors('@layer a{@media screen{header{background:#c03}} a{color:#05a}}')).toEqual([
      '#0055aa',
    ]);
    expect(
      colors('@import "x.css"; @font-face{color:#c03} @keyframes a{a{color:#c03}} a{color:#05a}'),
    ).toEqual(['#0055aa']);
  });
  it('gets over errors, comments and nested rules', () => {
    expect(colors('<!-- } a{color:#05a;/*x*/;;b;c:d;color /**/ : /*y*/ #c03}')).toEqual([
      '#cc0033',
    ]);
    expect(colors('header{a{color:#05a} background:#c03; &:hover{background:#05a}}')).toEqual([
      '#cc0033',
    ]);
    expect(colors('header{background:#c03')).toEqual(['#cc0033']);
    expect(colors('header{background:"\n;background:#c03}')).toEqual(['#cc0033']);
  });
  it('reads sheets, then <style>, then style attributes', () => {
    const html = '<style>header{background:#05a}</style><header style="background:#0a5"></header>';
    expect(colors('header{background:#c03}', html)).toEqual(['#0055aa', '#00aa55']);
    expect(colors('', '<html style="--brand:#c03">')).toEqual(['#cc0033']);
  });
  it('reads 524,288 characters in all and no rule the limit cuts', () => {
    const fill = (length: number) => `/*${'x'.repeat(length - 4)}*/`;
    const rule = 'a{color:#c03}';
    expect(colors(`${fill(MAX_BRAND_CSS - rule.length)}${rule}`)).toEqual(['#cc0033']);
    expect(colors(`${fill(MAX_BRAND_CSS - rule.length + 1)}${rule}`)).toEqual([]);
    expect(
      read('<style>a{color:#c03}</style>', fill(300_000), fill(MAX_BRAND_CSS - 300_000)).colors,
    ).toEqual([]);
  });
  it('steps over a selector, a value and an at-rule that are too long', () => {
    const long = 'x'.repeat(11_000);
    expect(colors(`${'a,'.repeat(5_100)}a{color:#c03} a{color:#05a}`)).toEqual(['#0055aa']);
    expect(colors(`a{color:${'a '.repeat(501)}#c03} a{color:#05a}`)).toEqual(['#0055aa']);
    expect(colors(`@import url(${long}); a{color:#05a}`)).toEqual(['#0055aa']);
    expect(colors(`@media ${long}{a{color:#c03}} a{color:#05a}`)).toEqual(['#0055aa']);
  });
  it('reads 3 sheets', () => {
    expect(read('', '', '', '', 'a{color:#c03}').colors).toEqual([]);
  });
  it('does not read a sheet of broken strings, and reads the next', () => {
    const broken = `a{color:#05a}${'"\n'.repeat(20_001)}`;
    expect(read('', broken, 'a{color:#c03}').colors.map(({ value }) => value)).toEqual(['#cc0033']);
  });
  it('does not read a sheet of broken addresses, and reads one of whole ones', () => {
    const sheet = (unit: string, times: number) => `a{color:#c03}${unit.repeat(times)}`;
    for (const unit of ['url(a")', 'URL( a()', 'url(\u0001)', 'url(a\\\n)']) {
      expect(colors(sheet(unit, 20_001)), unit).toEqual([]);
      expect(colors(sheet(unit, 100)), unit).toEqual(['#cc0033']);
    }
    for (const unit of ['url("a(\'")', 'url( \n"a")', 'url(a\\")', 'url( a )']) {
      expect(colors(sheet(unit, 20_001)), unit).toEqual(['#cc0033']);
    }
  });
});

describe('logos', () => {
  it('come from the business in JSON-LD', () => {
    const at = 'https://www.bjorkdala.example/l.png';
    for (const value of [
      { '@type': 'Organization', logo: '/l.png' },
      { '@type': 'https://schema.org/LocalBusiness', logo: { url: 'l.png' } },
      [
        {
          '@type': ['Thing', 'HardwareStore'],
          logo: { contentUrl: 'http://www.bjorkdala.example/l.png' },
        },
      ],
      { '@graph': [{ '@type': 'Restaurant', logo: ['/l.png'], url: 'https://bjorkdala.example' }] },
    ]) {
      expect(logos(json(value))).toEqual([
        { value: at, url: URL_, sure: 3, alt: null, kind: 'structured' },
      ]);
    }
  });
  it('do not come from other JSON-LD', () => {
    const html = [
      { '@type': 'WebPage', logo: '/a.png' },
      { '@type': 'Organization', url: 'https://partner.example/', logo: '/b.png' },
      { '@type': 'WebPage', publisher: { '@type': 'Organization', logo: '/c.png' } },
      { '@type': 'Organization', logo: 'data:image/png;base64,AA' },
      { '@type': 'Organization', logo: { url: 7 } },
      { '@type': 'Organization', logo: '/d.svg' },
      null,
      7,
    ].map(json);
    expect(logos(`${html.join('')}<script type="application/ld+json">{"@type":</script>`)).toEqual(
      [],
    );
    expect(
      logos(
        '<script type="application/ld+json">{"__proto__":{"@type":"Organization","logo":"/a.png"}}</script>',
      ),
    ).toEqual([]);
  });
  it.each([
    ['src', '<img src="/i/acme-logo.png">'],
    ['class', '<img src="/i/a.png" class="x HeaderLogo">'],
    ['id', '<img src="/i/a.png" id="logotype">'],
    ['alt', '<img src="/i/a.png" alt="Acme logo">'],
  ])('are named in the header by %s', (_, picture) => {
    const [first, second] = logos(`<header><img src="/i/b.png">${picture}</header>`);
    expect(first).toMatchObject({ kind: 'header', sure: 3 });
    expect(second).toBeUndefined();
  });
  it('are not named by a word that only holds the letters', () => {
    const html = ['catalogo', 'dialogo', 'logout', 'logoped', 'blogotheque']
      .map((name) => `<img src="/${name}.png">`)
      .join('');
    expect(logos(`<header>${html}</header>`)).toEqual([]);
    for (const name of ['weblogo', 'medialogo', 'MontanaLogo']) {
      expect(logos(`<header><img src="/${name}.png"><img src="/b.png"></header>`), name).toEqual([
        expect.objectContaining({ kind: 'header', sure: 3 }),
      ]);
    }
  });
  it('may be the only picture in the header, the first navigation or the link home', () => {
    const picture = '<img src="/a.png" alt="Acme">';
    for (const html of [
      `<header>${picture}</header>`,
      `<nav>${picture}</nav><nav><img src="/b.png"></nav>`,
      `<a href="/">${picture}</a>`,
      `<header><a href="https://bjorkdala.example/index.html">${picture}</a><img src="/b.png"></header>`,
      `<a href="/sv/">${picture}</a>`,
      `<a href="/?lang=sv#top">${picture}</a>`,
    ]) {
      expect(logos(html), html).toEqual([
        {
          value: 'https://www.bjorkdala.example/a.png',
          url: URL_,
          sure: 2,
          alt: 'Acme',
          kind: 'header',
        },
      ]);
    }
  });
  it('are no other picture', () => {
    for (const html of [
      '<img src="/logo.png">',
      '<a href="/about"><img src="/logo.png"></a>',
      '<a href="#top"><img src="/logo.png"></a>',
      '<a href="/#services"><img src="/van.jpg"></a>',
      '<a href="/?p=12"><img src="/van.jpg"></a>',
      '<a href="/om"><img src="/team.jpg"></a><a href="/om/"><img src="/team.jpg"></a>',
      '<a href="https://other.example/"><img src="/logo.png"></a>',
      '<article><header><img src="/logo.png"></header></article>',
      '<header><img src="/a.png"><img src="/b.png"></header>',
      '<header><a href="/"><svg><image href="/logo.png"/></svg></a><img src="/phone.png"></header>',
      '<header><img src="/logo.svg"><img src="/logo.svg?v=1"><img src="/_next?url=%2Flogo.svg&amp;w=1"></header>',
      '<header><img src="data:image/png;base64,AAAA" alt="logo"></header>',
      '<header><img src="/logo.png" width="1" height="1"></header>',
      '<header><img src="ftp://a.example/logo.png"><img src="https://u:p@a.example/logo.png"></header>',
      `<header><img src="/logo.png?${'x'.repeat(2_100)}"></header>`,
    ]) {
      expect(logos(html), html).toEqual([]);
    }
  });
  it('are not those of partners, customers, certificates or ways to pay', () => {
    const own = '<header><img src="/logo.png">';
    for (const html of [
      '<h2>Partners</h2><p><img src="/x-logo.png"></p>',
      '<h3>Våra kunder</h3><ul><li><img src="/x-logo.png"></ul>',
      '<p>Certifications:</p><img src="/x-logo.png">',
      '<div class="partner-list"><img src="/x-logo.png"></div>',
      '<img src="/x.png" class="client-logo">',
      '<img src="/partners/x-logo.png">',
      '<img src="/logo-visa.png"><img src="/x.png" alt="Klarna logo"><img src="/facebook-logo.png">',
    ]) {
      expect(addresses(`${own}${html}</header>`), html).toEqual([
        'https://www.bjorkdala.example/logo.png',
      ]);
    }
  });
  it('are still found after such a list, after a menu that names one, and with such a name', () => {
    const at = ['https://www.bjorkdala.example/logo.png'];
    const picture = '<img src="/logo.png" alt="Smith & Partners logo">';
    expect(addresses(`<section><h2>Partners</h2></section><header>${picture}</header>`)).toEqual(
      at,
    );
    expect(addresses(`<header><h2>Partners</h2><h2>Us</h2>${picture}</header>`)).toEqual(at);
    expect(addresses(`<header><a href="/p">Partners</a>${picture}</header>`)).toEqual(at);
    expect(
      brandFrom({
        url: 'https://klarna.example/',
        html: '<header><img src="/klarna-logo.png"></header>',
        css: [],
      }).logos,
    ).toHaveLength(1);
  });
  it('come from an icon of at least 96 points, the largest first', () => {
    const html =
      '<link rel="icon" sizes="16x16 96x96" href="/96.png"><link rel="icon" href="/none.png">' +
      '<link rel="icon" sizes="95x95" href="/95.png"><link rel="icon" sizes="any" href="/any.svg">' +
      '<link rel="apple-touch-icon-precomposed" sizes="57x57" href="/57.png">' +
      '<link rel="apple-touch-icon" href="/touch.png"><link rel="shortcut icon" sizes="256x256" href="/256.png">';
    expect(logos(html).map(({ value, kind, sure }) => [value.slice(29), kind, sure])).toEqual([
      ['/256.png', 'icon', 1],
      ['/touch.png', 'icon', 1],
      ['/96.png', 'icon', 1],
    ]);
  });
  it('are at most 6, each once', () => {
    const picture = (i: number) => `<img src="/logo-${i % 9}.png">`;
    const html = Array.from({ length: 30 }, (_, i) => picture(i)).join('');
    expect(addresses(`<header>${picture(0)}${html}</header>`)).toHaveLength(6);
    expect(addresses(`<header>${picture(0)}${picture(0)}</header>`)).toHaveLength(1);
  });
  // TWS11-S07b-8: the text of a picture is a text about people too.
  it.each([
    ['a name and a role stay', 'Anna Berg, owner', 'Anna Berg, owner'],
    ['the work stays', 'Dr Berg treats dogs with cancer', 'Dr Berg treats dogs with cancer'],
    ['a telephone number', 'Anna Berg, 070-174 06 05', null],
    ['a mail address', 'Anna Berg anna.berg@summit.example', null],
    ['an illness', 'Anna Berg, on sick leave', null],
    ['a personal number', 'Anna Berg 987-65-4321 (SSN)', null],
    ['a number the end of the text cuts in two', `${'x '.repeat(146)}070-174 06 05`, null],
  ])('keep no private detail of a person in the text alternative: %s', (_, alt, expected) => {
    const [logo] = logos(`<header><img src="/a.png" alt="${alt}"></header>`);
    expect(logo?.value).toMatch(/a\.png$/);
    expect(logo?.alt).toBe(expected);
    const picture = `<main><img src="/b.jpg" alt="${alt}"></main>`;
    expect(picturesOf(picture, URL_)).toEqual([
      { src: 'https://www.bjorkdala.example/b.jpg', alt: expected },
    ]);
  });

  it('have a text alternative of 300 characters on one line', () => {
    const alt = (text: string) =>
      logos(`<header><img src="/a.png" alt="${text}"></header>`)[0]?.alt;
    expect(alt(' Acme \n AB ')).toBe('Acme AB');
    expect(alt('  ')).toBeNull();
    expect(alt('x'.repeat(400))).toHaveLength(300);
    expect(alt(`${'x'.repeat(299)}😀`)).toBe('x'.repeat(299));
  });
});

describe('the address of a picture', () => {
  const at = (attributes: string, head = '') =>
    picturesOf(`${head}<img ${attributes}>`, URL_).map(({ src }) => src);

  it('is the widest of a srcset', () => {
    expect(at('src="/a.png" srcset="/a-1.png 320w, /a-3.png 1280w,/a-2.png 640w"')).toEqual([
      'https://www.bjorkdala.example/a-3.png',
    ]);
    expect(at('src="/a.png" srcset="/a.png, /a2.png 2x"')).toEqual([
      'https://www.bjorkdala.example/a2.png',
    ]);
    expect(at('srcset="/w_1,h_1/a.png 1x, data:image/png;base64,A 3x, /b.svg 2x"')).toEqual([
      'https://www.bjorkdala.example/w_1,h_1/a.png',
    ]);
  });
  it('is the one that is loaded later when src holds its place', () => {
    const real = ['https://www.bjorkdala.example/real.png'];
    expect(at('src="data:image/gif;base64,R0" data-src="/real.png"')).toEqual(real);
    expect(at('data-lazy-src="/real.png"')).toEqual(real);
    expect(at('src="/img/lazy_placeholder.gif" data-src="/real.png"')).toEqual(real);
    expect(at('src="/blank.gif" data-srcset="/s.png 1x, /real.png 2x"')).toEqual(real);
    expect(at('src="/real.png" data-src="/other.png"')).toEqual(real);
    expect(at('src="/spacer.gif"')).toEqual([]);
  });
  it('starts from the <base>, and is https on any host', () => {
    expect(at('src="a.png"', '<base href="http://cdn.example.net/v1/"><base href="/no/">')).toEqual(
      ['https://cdn.example.net/v1/a.png'],
    );
    expect(at('src="//cdn.example.net/a.png#x"')).toEqual(['https://cdn.example.net/a.png']);
    expect(at('src="a.png"', '<base href="javascript:1">')).toEqual([
      'https://www.bjorkdala.example/a.png',
    ]);
    expect(
      brandFrom({ url: 'http://x.example/a/', html: '<header><img src="b.png"></header>', css: [] })
        .logos[0]?.value,
    ).toBe('https://x.example/a/b.png');
  });
  it('is none for a hidden picture', () => {
    for (const around of ['hidden', 'aria-hidden="true"', 'style="color:red; DISPLAY : none"']) {
      const html = `<header><div ${around}><p><img src="/logo.png"></p></div></header>`;
      expect(picturesOf(html, URL_), around).toEqual([]);
      expect(logos(html), around).toEqual([]);
    }
    expect(
      picturesOf('<template><img src="/a.png"></template><p hidden></p><img src="/b.png">', URL_),
    ).toHaveLength(1);
  });
  it('is given for 40 pictures, each once', () => {
    const html = Array.from(
      { length: 90 },
      (_, i) => `<img src="/${i >> 1}.png" alt="${i % 2 === 1 ? i : ''}">`,
    );
    const found = picturesOf(html.join(''), URL_);
    expect(found).toHaveLength(40);
    expect(new Set(found.map(({ src }) => src)).size).toBe(40);
    expect(found[0]?.alt).toBe('1');
  });
});

describe('styleSheetsOf', () => {
  const link = (href: string, more = '') => `<link rel="stylesheet" href="${href}" ${more}>`;

  it('gives at most 3 in page order, each once, from the <base>', () => {
    const html = `<base href="/s/">${['a.css', 'a.css', '/b.css', 'http://bjorkdala.example/c.css', 'd.css'].map((href) => link(href)).join('')}`;
    expect(styleSheetsOf(html, URL_)).toEqual([
      'https://www.bjorkdala.example/s/a.css',
      'https://www.bjorkdala.example/b.css',
      'https://bjorkdala.example/c.css',
    ]);
  });
  it('refuses other hosts, ports and kinds of addresses', () => {
    for (const href of [
      'https://cdn.example.net/a.css',
      '//evil.example/a.css',
      'https://www.bjorkdala.example.evil.example/a.css',
      'https://www.bjorkdala.example@evil.example/a.css',
      'https://sub.bjorkdala.example/a.css',
      'https://www.bjorkdala.example:8443/a.css',
      'data:text/css,a{}',
      'file:///a.css',
      '',
    ]) {
      expect(styleSheetsOf(link(href), URL_), href).toEqual([]);
    }
    expect(styleSheetsOf(`<base href="https://evil.example/">${link('a.css')}`, URL_)).toEqual([]);
    expect(styleSheetsOf(link('/a.css'), 'no address')).toEqual([]);
  });
  it('leaves out sheets for print, for the dark and those that are off', () => {
    const html =
      link('/a.css', 'media="print"') +
      link('/b.css', 'media="(prefers-color-scheme: dark)"') +
      link('/c.css', 'disabled') +
      '<link rel="alternate stylesheet" href="/d.css"><link rel="preload" href="/e.css">' +
      link('/f.css', `media="print" onload="this.media='all'"`);
    expect(styleSheetsOf(html, URL_)).toEqual(['https://www.bjorkdala.example/f.css']);
  });
});

describe('depth', () => {
  it('keeps what stands before the 512th open element', () => {
    const html = `<header style="background:#c03"><img src="/logo.png"></header>${'<b>'.repeat(600)}<link rel="icon" sizes="96x96" href="/late.png">`;
    expect(addresses(html)).toEqual(['https://www.bjorkdala.example/logo.png']);
    expect(colors('', html)).toEqual(['#cc0033']);
  });
});

describe('hostile input', () => {
  const to = (length: number, unit: string) =>
    unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
  /** Around the text of an attribute, so that the page stays within its limit. */
  const inside = (before: string, unit: string, after: string) => (length: number) =>
    `${before}${to(length - before.length - after.length, unit)}${after}`;
  const entries = (length: number) =>
    Array.from({ length: length / 20 }, (_, i) => `/a-${i}.png ${i}w`).join(', ');

  const sheets: [string, (length: number) => string][] = [
    ['escaped line ends', (n) => to(n, '"\\\n')],
    ['open strings', (n) => to(n, '"\n')],
    ['broken addresses', (n) => to(n, 'url(\u0001)')],
    ['addresses with a quote', (n) => to(n, "url(a')\"x'\n")],
    ['open blocks', (n) => to(n, '{')],
    ['open comments', (n) => to(n, '/*')],
    ['variables', (n) => to(n, 'var(--a)')],
    ['variables in a value', inside(':root{--a:var(--a)}a{color:', 'var(--a)', '}')],
    [
      'variables that double',
      inside(
        ':root{--a:var(--b) var(--b);--b:var(--c) var(--c);--c:',
        'var(--a) ',
        '}a{color:var(--a)}',
      ),
    ],
    ['open fallbacks', inside('a{color:', 'var(--a,', '')],
    ['numbers in variables', inside(':root{--a:var(--b) var(--b)}a{color:', 'rgb(var(--a))', '}')],
    ['one selector', inside('', 'a', '{color:#c03}')],
    ['a list of selectors', inside('', 'a,', 'b{color:#c03}')],
    ['rules', (n) => to(n, 'a b{color:#c03}')],
    ['open rules', (n) => to(n, 'a{')],
    ['open media', (n) => to(n, '@media a{')],
  ];
  const pages: [string, (length: number) => string][] = [
    ['open elements', (n) => to(n, '<b>')],
    ['open elements with a class', (n) => to(n, '<div class="a b c">')],
    ['closed elements with a class', (n) => to(n, '<div class="a b c"></div>')],
    ['one attribute', inside('<header class="', 'a ', '"><img src="/logo.png"></header>')],
    [
      'names of others with a line break',
      (n) => to(n, `<b id="certifi${'_'.repeat(4_000)}\n"></b>`),
    ],
    ['many classes', (n) => to(n, `<b class="${'a '.repeat(2_040)}"></b>`)],
    ['one style', inside('<header style="', 'a:b;', '"></header>')],
    ['a blank text alternative', inside('<header><img src="/logo.png" alt="', ' ', '"></header>')],
    ['a srcset', (n) => `<header><img alt="logo" srcset="${entries(n)}"></header>`],
    ['a srcset of commas', inside('<header><img srcset="', ',', '"></header>')],
    ['end tags without a start, deep down', inside('<b>'.repeat(500), '</x>', '')],
    ['end tags of paragraphs, deep down', inside('<b>'.repeat(500), '</p>', '')],
    ['links home', (n) => to(n, '<a href=/><img src=a></a>')],
    ['style elements', (n) => to(n, '<style>a{color:#c03}</style>')],
  ];

  /** Processor time in ms of each run, the best of five rounds: the runs of a round share its load. */
  function costs(...runs: (() => void)[]): number[] {
    const best = runs.map(() => Number.POSITIVE_INFINITY);
    for (let round = 0; round < 5; round += 1) {
      for (const [index, run] of runs.entries()) {
        const from = process.cpuUsage();
        run();
        const { user, system } = process.cpuUsage(from);
        best[index] = Math.min(best[index] ?? 0, (user + system) / 1000);
      }
    }
    return best;
  }
  function check(run: (size: number) => () => void, size: number): void {
    const [half, whole] = [run(size / 2), run(size)];
    whole();
    const [small = 0, large = 0] = costs(half, whole);
    expect(large).toBeLessThan(600);
    if (small > 20) expect(large / small).toBeLessThanOrEqual(3);
  }

  it.each(sheets)('a sheet of %s takes linear time', { timeout: 30_000 }, (_, make) => {
    check((size) => {
      const css = make(size);
      return () => colors(css);
    }, MAX_BRAND_CSS);
  });
  it.each(pages)('a page of %s takes linear time', { timeout: 30_000 }, (_, make) => {
    check((size) => {
      const html = make(size);
      return () => {
        read(html);
      };
    }, MAX_BRAND_HTML);
    const html = make(MAX_BRAND_HTML);
    const [links = 0, pictures = 0] = costs(
      () => styleSheetsOf(html, URL_),
      () => picturesOf(html, URL_),
    );
    expect(links).toBeLessThan(600);
    expect(pictures).toBeLessThan(600);
  });
  it('a srcset of 100,000 entries gives its widest', () => {
    const html = `<header><img alt="logo" srcset="${entries(2_000_000)}"></header>`;
    expect(html.length).toBeLessThanOrEqual(MAX_BRAND_HTML);
    expect(html.split(', ')).toHaveLength(100_000);
    expect(addresses(html)).toEqual(['https://www.bjorkdala.example/a-99999.png']);
  });
});
