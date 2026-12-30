// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  MAX_SITEMAP_CHARS,
  MAX_SITEMAP_FILES,
  MAX_SITEMAP_URLS,
  readSitemap,
  sitemapsToAsk,
} from '../../src/profile/sitemap.ts';

const SITE = 'https://www.example.com/';
const MAP = 'https://www.example.com/sitemap.xml';
const own = (path: string) => `https://www.example.com${path}`;

const url = (loc: string, extra = '') => `<url><loc>${loc}</loc>${extra}</url>`;
const urlset = (inner: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${inner}</urlset>`;
const index = (locs: readonly string[]) =>
  `<sitemapindex>${locs.map((l) => `<sitemap><loc>${l}</loc></sitemap>`).join('')}</sitemapindex>`;
const read = (body: string, siteUrl = SITE) => readSitemap(body, MAP, siteUrl);
const pages = (body: string) => read(body).pages;
const NONE = { kind: 'none', pages: [], sitemaps: [], truncated: false };

const FOREIGN = [
  'https://other.example/a',
  'https://example.com.other.example/a',
  'https://shop.example.com/a',
  'https://192.168.0.1/a',
  'https://127.0.0.1/a',
  'https://2130706433/a',
  'https://0x7f.1/a',
  'https://[::1]/a',
  'https://www.example.com:8443/a',
  'http://www.example.com:8080/a',
  'https://user@www.example.com/a',
  'https://user:secret@www.example.com/a',
  'https://www.example.com@other.example/a',
  'javascript:alert(1)',
  'file:///etc/passwd',
  'ftp://www.example.com/a',
  'data:text/plain,a',
  '//other.example/a',
  '/relative',
];

describe('readSitemap: pages', () => {
  it('names its limits', () => {
    expect([MAX_SITEMAP_URLS, MAX_SITEMAP_CHARS, MAX_SITEMAP_FILES]).toEqual([500, 2_097_152, 3]);
  });

  it('reads urlset > url > loc', () => {
    expect(read(urlset(url(own('/a'))))).toEqual({
      kind: 'pages',
      pages: [own('/a')],
      sitemaps: [],
      truncated: false,
    });
  });

  it('reads an empty urlset as pages without any', () => {
    expect(read('<urlset></urlset>')).toEqual({ ...NONE, kind: 'pages' });
  });

  it('reads names with a name space prefix and leaves the address of a picture alone', () => {
    const body = `<sm:urlset><sm:url><image:image><image:loc>${own('/pic')}</image:loc></image:image>
      <image:loc>${own('/pic2')}</image:loc><sm:loc>\n   ${own('/a')}\n  </sm:loc></sm:url></sm:urlset>`;
    expect(pages(body)).toEqual([own('/a')]);
  });

  it('reads CDATA and the XML entities', () => {
    const body = urlset(url(`<![CDATA[${own('/a?x=1&y=2')}]]>`) + url(own('/b?x=1&amp;y=2')));
    expect(pages(body)).toEqual([own('/a?x=1&y=2'), own('/b?x=1&y=2')]);
  });

  it('gives https, without a fragment', () => {
    expect(pages(urlset(url('http://www.example.com/a#top')))).toEqual([own('/a')]);
  });

  it('takes the host with and without www', () => {
    expect(pages(urlset(url('https://example.com/a')))).toEqual(['https://example.com/a']);
  });

  it.each(FOREIGN)('drops %s', (address) => {
    expect(pages(urlset(url(address)))).toEqual([]);
    expect(read(index([address])).sitemaps).toEqual([]);
  });

  it('drops an IP address even when the site is one', () => {
    expect(read(urlset(url('https://192.0.2.1/a')), 'https://192.0.2.1/').pages).toEqual([]);
  });

  it('leaves out what isCrawlable refuses', () => {
    const body = urlset(['/a.pdf', '/cart', '/sitemap', '/x.xml'].map((p) => url(own(p))).join(''));
    expect(pages(body)).toEqual([]);
  });

  it('gives each page once', () => {
    const body = urlset(
      [own('/a'), own('/a/'), 'http://example.com/a?utm_source=x'].map((a) => url(a)).join(''),
    );
    expect(pages(body)).toEqual([own('/a')]);
  });

  it('orders by pagePriority, then priority, then lastmod, then address', () => {
    const body = urlset(
      url(own('/blog'), '<priority>1.0</priority>') +
        url(own('/z')) +
        url(own('/y')) +
        url(own('/a')) +
        url(own('/x-new'), '<lastmod>2026-05-01T10:00:00+02:00</lastmod>') +
        url(own('/old'), '<lastmod>2024</lastmod>') +
        url(own('/high'), '<priority>0.9</priority>') +
        url(own('/low'), '<priority>0.1</priority>') +
        url(own('/services'), '<priority>0.0</priority>'),
    );
    expect(pages(body)).toEqual(
      ['/services', '/high', '/x-new', '/old', '/a', '/y', '/z', '/low', '/blog'].map(own),
    );
  });

  it('counts a wrong priority or date as not given', () => {
    const body = urlset(
      url(own('/b'), '<priority>7</priority><lastmod>2026-02-30</lastmod>') +
        url(own('/c'), '<priority>high</priority><lastmod>yesterday</lastmod>') +
        url(own('/a'), '<priority>-1</priority><lastmod>2026-13-01</lastmod>') +
        url(own('/d'), '<priority>0.6</priority>'),
    );
    expect(pages(body)).toEqual(['/d', '/a', '/b', '/c'].map(own));
  });

  it('gives the same order for the same file', () => {
    const body = urlset([3, 1, 2].map((n) => url(own(`/p${n}`))).join(''));
    expect(pages(body)).toEqual(pages(body));
    expect(pages(body)).toEqual(['/p1', '/p2', '/p3'].map(own));
  });

  it('keeps the first 500 of 10,000 pages and says so', () => {
    const body = urlset(Array.from({ length: 10_000 }, (_, n) => url(own(`/p${n}`))).join(''));
    const out = read(body);
    expect(out.pages).toHaveLength(500);
    expect(out.truncated).toBe(true);
    expect(out.pages).toContain(own('/p499'));
    expect(out.pages).not.toContain(own('/p500'));
  });

  it('is not truncated with exactly 500 pages', () => {
    const body = urlset(Array.from({ length: 500 }, (_, n) => url(own(`/p${n}`))).join(''));
    expect(read(body)).toMatchObject({ truncated: false });
  });

  it('finds one own address behind 600 foreign ones', () => {
    const foreign = Array.from({ length: 600 }, (_, n) => url(`https://other.example/p${n}`));
    expect(pages(urlset(foreign.join('') + url(own('/mine'))))).toEqual([own('/mine')]);
  });

  it('leaves out a loc longer than 300 characters', () => {
    const long = own(`/${'a'.repeat(300)}`);
    expect(read(urlset(url(long) + url(own('/b'))))).toMatchObject({
      pages: [own('/b')],
      truncated: true,
    });
  });

  it('leaves out an address that is longer than 300 characters once it is escaped, and says so', () => {
    const long = own(`/${'\u062e'.repeat(100)}`);
    expect(read(urlset(url(long) + url(own('/b'))))).toMatchObject({
      pages: [own('/b')],
      truncated: true,
    });
    expect(read(index([long, own('/b.xml')]))).toMatchObject({
      sitemaps: [own('/b.xml')],
      truncated: true,
    });
    expect(sitemapsToAsk(`Sitemap: ${long}`, SITE)).toEqual([MAP]);
  });

  it.each(['https://www.example.com.br/', 'https://example.zip/'])(
    'gives the start page of %s, whose host ends like a compressed file',
    (site) => {
      const out = readSitemap(urlset(url(site) + url(`${site}a`)), `${site}sitemap.xml`, site);
      expect(out.pages).toEqual([site, `${site}a`]);
    },
  );

  it('takes nothing from a loc or a url the file never closed', () => {
    expect(pages(`<urlset><url><loc>${own('/half')}`)).toEqual([]);
    expect(pages(`<urlset><url><loc>${own('/a')}</url></urlset>`)).toEqual([]);
    expect(pages(`<urlset><url><loc>${own('/a')}</loc></urlset>`)).toEqual([]);
  });

  it('ignores what follows the root element', () => {
    expect(pages(`<urlset></urlset>${urlset(url(own('/a')))}`)).toEqual([]);
  });

  it('reads no more than 2,097,152 characters', () => {
    const body = `<urlset>${url(own('/a'))}${' '.repeat(MAX_SITEMAP_CHARS)}${url(own('/b'))}</urlset>`;
    expect(read(body)).toMatchObject({ pages: [own('/a')], truncated: true });
  });

  it('stops at more than 16 open elements', () => {
    const deep = (n: number) => '<x>'.repeat(n) + '</x>'.repeat(n);
    expect(read(urlset(deep(15) + url(own('/a'))))).toMatchObject({ truncated: false });
    expect(read(urlset(url(own('/a')) + deep(16) + url(own('/b'))))).toMatchObject({
      pages: [own('/a')],
      truncated: true,
    });
  });

  it('stops at 50,000 elements', () => {
    const body = urlset(url(own('/a')) + '<x/>'.repeat(50_000) + url(own('/b')));
    expect(read(body)).toMatchObject({ pages: [own('/a')], truncated: true });
  });

  it('keeps declared entities as plain text', () => {
    const body = `<?xml version="1.0"?><!DOCTYPE urlset [<!ENTITY a "${own('/boom')}">]>
      <urlset>${url('&a;')}${url(own('/x?v=&a;'))}</urlset>`;
    // The `]>` left of the DTD is text before the root and changes nothing.
    expect(pages(body)).toEqual([own('/x?v=&a;')]);
  });
});

describe('readSitemap: index', () => {
  it('reads sitemapindex > sitemap > loc, the file of pages first', () => {
    const out = read(
      index([own('/post-sitemap.xml'), own('/other.xml'), own('/page-sitemap.xml')]),
    );
    expect(out).toEqual({
      kind: 'index',
      pages: [],
      sitemaps: [own('/page-sitemap.xml'), own('/other.xml')],
      truncated: true,
    });
  });

  it('puts posts, pictures and tags last and reads a prefix', () => {
    const body = `<s:sitemapindex>${['/image-sitemap.xml', '/tag-sitemap.xml', '/a.xml']
      .map((p) => `<s:sitemap><s:loc><![CDATA[${own(p)}]]></s:loc></s:sitemap>`)
      .join('')}</s:sitemapindex>`;
    expect(read(body).sitemaps).toEqual([own('/a.xml'), own('/image-sitemap.xml')]);
  });

  it('does not take the number of a part for a file of pages', () => {
    const posts = own('/?sitemap=posts&sitemap-subtype=post&paged=1');
    const page = own('/?sitemap=posts&sitemap-subtype=page&paged=1');
    const locs = [posts, own('/post-sitemap.xml?page=2'), own('/main.xml'), page];
    const out = read(index(locs.map((l) => l.replaceAll('&', '&amp;'))));
    expect(out.sitemaps).toEqual([page, own('/main.xml')]);
  });

  it.each(['/sitemap.xml', '/sitemap-pages.xml', '/sitemap'])('gives %s as a sitemap', (path) => {
    const out = readSitemap(index([own(path)]), own('/sitemap_index.xml'), SITE);
    expect(out.sitemaps).toEqual([own(path)]);
  });

  it('does not name itself', () => {
    expect(read(index([MAP, own('/b.xml')])).sitemaps).toEqual([own('/b.xml')]);
  });

  it('gives 2 of 1,000 entries', () => {
    const out = read(index(Array.from({ length: 1_000 }, (_, n) => own(`/s${n}.xml`))));
    expect(out.sitemaps).toEqual([own('/s0.xml'), own('/s1.xml')]);
    expect(out.truncated).toBe(true);
  });

  it.each([
    '/a.xml.gz',
    '/a.GZ',
    '/a.zip',
    '/a.br',
    '/a.zst',
    '/a%2Egz',
    '/a.gz?x=1',
    '/a.%67z',
    '/a.gz/',
    '/a.gz#x',
    '/get?file=a.gz',
  ])('never gives the compressed %s', (path) => {
    expect(read(index([own(path)])).sitemaps).toEqual([]);
    expect(pages(urlset(url(own(path))))).toEqual([]);
    expect(sitemapsToAsk(`Sitemap: ${own(path)}`, SITE)).toEqual([MAP]);
  });
});

describe('readSitemap: other forms', () => {
  it('reads one address a line', () => {
    const body = `\uFEFF${own('/b')}\r\n\nhttp://www.example.com/a\nhttps://other.example/c\njavascript:x\n`;
    expect(read(body)).toMatchObject({ kind: 'pages', pages: [own('/a'), own('/b')] });
  });

  it('keeps 500 lines', () => {
    const body = Array.from({ length: 501 }, (_, n) => own(`/p${n}`)).join('\n');
    expect(read(body)).toMatchObject({ truncated: true });
    expect(pages(body)).toHaveLength(500);
  });

  it.each([
    ['HTML', `<!doctype html><html><body><a href="/a">${own('/a')}</a></body></html>`],
    ['JSON', `{"urls":["${own('/a')}"]}`],
    ['RSS', `<rss><channel><item><link>${own('/a')}</link></item></channel></rss>`],
    ['text', `Not found\n${own('/a')}`],
    ['nothing', ''],
    ['gzip', '\u001f\u008b\u0008'],
    ['gzip decoded', '\u001f\uFFFD\u0008'],
    ['a NUL', `${urlset(url(own('/a')))}\0`],
  ])('is none for %s', (_name, body) => {
    expect(read(body)).toEqual(NONE);
  });
});

describe('sitemapsToAsk', () => {
  it('reads Sitemap: lines in any case, with a space before the colon and a comment', () => {
    const robots = `User-agent: *\r\nDisallow: /x\r\nSitemap: ${own('/a.xml')} # main\r\nsitemap : http://example.com/b.xml\r\nSITEMAP:${own('/c.xml')}`;
    expect(sitemapsToAsk(robots, SITE)).toEqual([own('/a.xml'), 'https://example.com/b.xml']);
  });

  it('reads a relative line against the site and drops a foreign one', () => {
    const robots =
      'Sitemap: https://other.example/s.xml\nSitemap: //other.example/s\nSitemap: /sitemap';
    expect(sitemapsToAsk(robots, SITE)).toEqual([own('/sitemap')]);
  });

  it.each(['/sitemap.xml', '/sitemap-pages.xml', '/sitemap'])('gives %s', (path) => {
    expect(sitemapsToAsk(`Sitemap: ${own(path)}`, SITE)).toEqual([own(path)]);
  });

  it.each(FOREIGN.filter((a) => a !== '/relative'))('falls back instead of %s', (address) => {
    expect(sitemapsToAsk(`Sitemap: ${address}`, SITE)).toEqual([MAP]);
  });

  it('asks for /sitemap.xml of the host when none is named', () => {
    expect(sitemapsToAsk('', 'http://www.example.com/en/home')).toEqual([MAP]);
  });

  it('gives each once and leaves out a long one', () => {
    const robots = `Sitemap: ${own(`/${'a'.repeat(300)}`)}\nSitemap: /a.xml\nSitemap: ${own('/a.xml')}`;
    expect(sitemapsToAsk(robots, SITE)).toEqual([own('/a.xml')]);
  });

  it('gives nothing for a site address that is none', () => {
    expect(sitemapsToAsk('', 'not an address')).toEqual([]);
  });
});

describe('a line cut by a limit', () => {
  it('is not read in the plain text form', () => {
    const first = `${own('/a')}\n`;
    const body = `${first}${' '.repeat(MAX_SITEMAP_CHARS - first.length - 30)}\n${own('/abcdefghij')}`;
    expect(read(body)).toMatchObject({ pages: [own('/a')], truncated: true });
  });

  it('is not read in a robots.txt, nor is anything after 512 KiB', () => {
    const line = `Sitemap: ${own('/a-long-name.xml')}`;
    const robots = `${'#'.repeat(512 * 1024 - 41)}\n${line}\n`;
    expect(sitemapsToAsk(robots, SITE)).toEqual([MAP]);
  });
});

describe('hostile input', () => {
  const MIB = 1024 * 1024;
  const fill = (unit: string, size: number) => unit.repeat(Math.ceil(size / unit.length));
  const laughs = (size: number) => {
    const declarations = Array.from(
      { length: 9 },
      (_, n) => `<!ENTITY lol${n + 1} "${`&lol${n};`.repeat(10)}">`,
    ).join('');
    return `<!DOCTYPE urlset [<!ENTITY lol0 "lol">${declarations}]><urlset>${fill(url('&lol9;'), size)}</urlset>`;
  };
  type Build = (size: number) => string;
  const ask = (robots: string) => sitemapsToAsk(robots, SITE);
  const cases: readonly (readonly [string, number, Build, (input: string) => unknown])[] = [
    ['<a>', 2 * MIB, (n) => fill('<a>', n), read],
    ['<a> inside a urlset', 2 * MIB, (n) => `<urlset>${fill('<a>', n)}`, read],
    ['<url> never closed', 2 * MIB, (n) => `<urlset>${fill('<url>', n)}`, read],
    ['one loc', 2 * MIB, (n) => urlset(url(own(`/${'a'.repeat(n)}`))), read],
    ['one loc of entities', 2 * MIB, (n) => urlset(url(fill('&amp;', n))), read],
    [
      'attributes',
      2 * MIB,
      (n) => `<urlset ${Array.from({ length: n / 8 }, (_, i) => `a${i}`).join(' ')}>`,
      read,
    ],
    ['billion laughs', MIB, laughs, read],
    ['foreign addresses', MIB, (n) => urlset(fill(url('https://other.example/a'), n)), read],
    ['lines', MIB, (n) => fill('https://other.example/a\n', n), read],
    ['Sitemap: lines', MIB, (n) => fill('Sitemap: https://other.example/s\n', n), ask],
    ['Sitemap: colons', MIB, (n) => `Sitemap:${fill(' #:', n)}`, ask],
  ];

  /** The input as one flat string: a repeated or joined one is put together at its first reading. */
  const flat = (text: string): string => Buffer.from(text).toString();

  /** Best of three, in processor time. */
  const cost = (run: () => unknown): number => {
    let best = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 3; i += 1) {
      const start = process.cpuUsage();
      run();
      const used = process.cpuUsage(start);
      best = Math.min(best, (used.user + used.system) / 1000);
    }
    return best;
  };

  it.each(cases)('ends in time for %s', { timeout: 30_000 }, (_name, size, build, run) => {
    // Built before the clock starts: only the reader is timed.
    const [warm, once, twice] = [flat(build(1024)), flat(build(size)), flat(build(size * 2))];
    run(warm);
    const [small, large] = [cost(() => run(once)), cost(() => run(twice))];
    expect(small).toBeLessThan(500);
    expect(large).toBeLessThan(500);
    if (small > 20) expect(large).toBeLessThan(small * 3);
  });
});
