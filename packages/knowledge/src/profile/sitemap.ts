// Reads a sitemap and the `Sitemap:` lines of a robots.txt, so that the crawler can choose its
// pages better (Q45.1103). Pure functions: nothing here fetches. The crawl asks for the files
// with its own limits, and a sitemap only orders and adds addresses: it never overrides
// robots.txt or those limits.
//
// The limits:
// - `MAX_SITEMAP_URLS` (500): pages taken from one file, the first 500 crawlable ones in the
//   file's order, then sorted. Reading stops at the next entry.
// - `MAX_SITEMAP_CHARS` (2,097,152): characters of a body that are read.
// - `MAX_SITEMAP_FILES` (3): files one reading may ask for, the index included. So `sitemaps`
//   and `sitemapsToAsk` give at most 2.
// - At most 16 open elements and 50,000 elements; in the plain text form at most 50,000 lines.
// - An address (`loc`, line, `Sitemap:` value) longer than 300 characters, as it is written or
//   as it is given out (escaped), is left out.
// - Of the text of one element 1,000 characters are kept, white space around the value included.
// - Of a robots.txt 524,288 characters (512 KiB) are read.
// - No compressed file: a body that starts with the gzip mark or holds a NUL is `none`, and an
//   address ending in `.gz`, `.zip`, `.br` or `.zst` is never given, as a sitemap or as a page.
// - A line or an element that a limit cut in half is not read.
// - No DTD: entities a document declares itself stay plain text.
// - An index inside an index is not followed: of a file that an index named, the caller does not
//   ask for the `sitemaps`.
import { Parser } from 'htmlparser2';

import { isCrawlable, pageKey, pagePriority, sameSite, toHttps } from '../frontier.ts';

export const MAX_SITEMAP_URLS = 500;
export const MAX_SITEMAP_CHARS = 2_097_152;
export const MAX_SITEMAP_FILES = 3; // files one reading may ask for, the index included

export interface SitemapRead {
  readonly kind: 'pages' | 'index' | 'none';
  /** Pages of the same site, https, as `isCrawlable` allows them, best first, at most 500. */
  readonly pages: readonly string[];
  /** Further sitemaps of the same site named by an index, at most 2, those for pages before those for posts, pictures or tags. */
  readonly sitemaps: readonly string[];
  /** True when a limit left something out. */
  readonly truncated: boolean;
}

const MAX_SITEMAPS = MAX_SITEMAP_FILES - 1;
const MAX_ADDRESS_CHARS = 300;
const MAX_DEPTH = 16;
const MAX_ELEMENTS = 50_000;
const MAX_ROBOTS_CHARS = 512 * 1024;
/** Room for the white space around a value inside its element. */
const MAX_VALUE_CHARS = 1_000;

const COMPRESSED = /\.(?:gz|zip|br|zst)\/*$/i;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const PAGE_SITEMAP = /page/i;
/** `?page=2` and `&paged=1` number the parts of any sitemap; they say nothing about pages. */
const PART_NUMBER = /[?&]paged?=\d*(?=&|$)/gi;
const OTHER_SITEMAP =
  /post|blog|news|article|image|img|picture|photo|media|video|attachment|tag|categor|author/i;
const PRIORITY_VALUE = /^(?:0(?:\.\d{0,10})?|1(?:\.0{0,10})?|\.\d{1,10})$/;
/** The W3C date and time forms a `lastmod` may have. */
const LASTMOD_VALUE =
  /^(\d{4})(?:-(\d\d)(?:-(\d\d)(?:T\d\d:\d\d(?::\d\d(?:\.\d{1,9})?)?(?:Z|[+-]\d\d:\d\d))?)?)?$/;
const SCHEME_LINE = /^[a-z][a-z0-9+.-]{0,30}:/i;

interface Entry {
  readonly loc: string;
  readonly priority: string;
  readonly lastmod: string;
}

interface Page {
  readonly url: string;
  readonly score: number;
  readonly priority: number;
  readonly lastmod: number;
}

/** An address that parses, is `http:` or `https:`, and names no user and no IP address. */
function webAddress(raw: string, base?: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username !== '' || url.password !== '') return null;
  if (url.hostname.startsWith('[') || IPV4.test(url.hostname)) return null;
  return url;
}

/**
 * Whether the path or the query ends like a compressed file, written out or escaped. Not the
 * host: `.br` and `.zip` are also top-level domains.
 */
function isCompressed(href: string): boolean {
  const unescaped = (text: string) =>
    text.replace(/%([0-9a-f]{2})/gi, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
  const { pathname, search } = new URL(href);
  return COMPRESSED.test(unescaped(pathname)) || COMPRESSED.test(unescaped(search));
}

/** Text cut at a limit, without the line that the cut left unfinished. */
const wholeLines = (text: string) =>
  text.slice(0, Math.max(text.lastIndexOf('\n'), text.lastIndexOf('\r')) + 1);

/** An address as it is given out: https, without a fragment. The caller looks at its length. */
function given(url: URL): string | null {
  url.hash = '';
  const out = new URL(toHttps(url.href)).href;
  return isCompressed(out) ? null : out;
}

function pageAddress(raw: string, siteUrl: string): string | null {
  const url = webAddress(raw);
  if (url === null || !sameSite(url.href, siteUrl) || !isCrawlable(raw, siteUrl)) return null;
  return given(url);
}

/** The address of a sitemap: `isCrawlable` refuses every one of those, so the rules stand here. */
function sitemapAddress(raw: string, siteUrl: string, base?: string): string | null {
  if (raw.length > MAX_ADDRESS_CHARS) return null;
  const url = webAddress(raw, base);
  if (url === null || url.port !== '' || !sameSite(url.href, siteUrl)) return null;
  return given(url);
}

function priorityOf(text: string): number {
  return PRIORITY_VALUE.test(text) ? Number(text) : 0.5;
}

/** Milliseconds of a `lastmod`; a date that is none counts as older than every date. */
function lastmodOf(text: string): number {
  const match = LASTMOD_VALUE.exec(text);
  if (match === null) return Number.NEGATIVE_INFINITY;
  const [, year, month = '01', day = '01'] = match;
  const date = new Date(`${year}-${month}-${day}T00:00:00Z`);
  // `Date` moves 30 February into March; such a date is wrong.
  if (Number.isNaN(date.getTime()) || date.getUTCDate() !== Number(day))
    return Number.NEGATIVE_INFINITY;
  const time = Date.parse(text);
  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
}

/** Collects the entries of one file and applies the limits to them. */
class Reading {
  truncated = false;
  private readonly pages = new Map<string, Page>();
  private readonly sitemaps = new Map<string, string>();
  private readonly siteUrl: string;
  private readonly ownKey: string | null;

  constructor(sitemapUrl: string, siteUrl: string) {
    this.siteUrl = siteUrl;
    this.ownKey = pageKey(sitemapUrl);
  }

  /** True when no further page is taken; the caller stops at the next entry. */
  get full(): boolean {
    return this.pages.size >= MAX_SITEMAP_URLS;
  }

  addPage(entry: Entry): void {
    if (entry.loc.length > MAX_ADDRESS_CHARS) {
      this.truncated = true;
      return;
    }
    const url = pageAddress(entry.loc, this.siteUrl);
    if (url === null) return;
    if (url.length > MAX_ADDRESS_CHARS) {
      this.truncated = true;
      return;
    }
    const key = pageKey(url);
    if (key === null || this.pages.has(key)) return;
    this.pages.set(key, {
      url,
      score: pagePriority(url),
      priority: priorityOf(entry.priority),
      lastmod: lastmodOf(entry.lastmod),
    });
  }

  addSitemap(loc: string): void {
    if (loc.length > MAX_ADDRESS_CHARS) {
      this.truncated = true;
      return;
    }
    const url = sitemapAddress(loc, this.siteUrl);
    if (url === null) return;
    if (url.length > MAX_ADDRESS_CHARS) {
      this.truncated = true;
      return;
    }
    const key = pageKey(url);
    if (key === null || key === this.ownKey || this.sitemaps.has(key)) return;
    this.sitemaps.set(key, url);
  }

  result(kind: 'pages' | 'index'): SitemapRead {
    const pages = [...this.pages.values()].sort(
      (a, b) =>
        b.score - a.score ||
        b.priority - a.priority ||
        // Two missing dates are equal (`-Infinity - -Infinity` is no number).
        (a.lastmod === b.lastmod ? 0 : b.lastmod > a.lastmod ? 1 : -1) ||
        (a.url < b.url ? -1 : a.url > b.url ? 1 : 0),
    );
    const rank = (url: string): number => {
      const { pathname, search } = new URL(url);
      const name = `${pathname}${search.replace(PART_NUMBER, '')}`;
      if (PAGE_SITEMAP.test(name)) return 0;
      return OTHER_SITEMAP.test(name) ? 2 : 1;
    };
    // The sort is stable: within a rank the order of the index stays.
    const sitemaps = [...this.sitemaps.values()].sort((a, b) => rank(a) - rank(b));
    return {
      kind,
      pages: pages.map((page) => page.url),
      sitemaps: sitemaps.slice(0, MAX_SITEMAPS),
      truncated: this.truncated || sitemaps.length > MAX_SITEMAPS,
    };
  }
}

const NONE: SitemapRead = { kind: 'none', pages: [], sitemaps: [], truncated: false };

/** Thrown inside a parser callback to end the parsing. */
const STOP = Symbol('stop');

const localName = (name: string) => name.slice(name.indexOf(':') + 1);
const prefix = (name: string) => name.slice(0, name.indexOf(':') + 1);

function readXml(text: string, reading: Reading): SitemapRead {
  let kind: 'pages' | 'index' | null = null;
  const open: string[] = [];
  let elements = 0;
  let entry: { loc: string; priority: string; lastmod: string } | null = null;
  let field: 'loc' | 'priority' | 'lastmod' | null = null;
  let value = '';

  const stop = (truncated: boolean): never => {
    reading.truncated ||= truncated;
    throw STOP;
  };

  const parser = new Parser(
    {
      onopentagname(name) {
        elements += 1;
        if (elements > MAX_ELEMENTS || open.length >= MAX_DEPTH) stop(true);
        const local = localName(name);
        const parent = open[open.length - 1];
        if (parent === undefined) {
          if (local === 'urlset') kind = 'pages';
          else if (local === 'sitemapindex') kind = 'index';
          else stop(false);
        } else if (open.length === 1) {
          if (local === (kind === 'pages' ? 'url' : 'sitemap')) {
            if (kind === 'pages' && reading.full) stop(true);
            entry = { loc: '', priority: '', lastmod: '' };
          }
        } else if (open.length === 2 && entry !== null && prefix(name) === prefix(parent)) {
          // The same prefix as the entry: `image:loc` is not the page's address.
          if (local === 'loc' || local === 'priority' || local === 'lastmod') {
            field = local;
            value = '';
          }
        }
        open.push(name);
      },
      ontext(chunk) {
        if (field === null || open.length !== 3 || value.length > MAX_VALUE_CHARS) return;
        value += value === '' ? chunk.trimStart() : chunk;
        if (value.length > MAX_VALUE_CHARS) value = value.slice(0, MAX_VALUE_CHARS + 1);
      },
      onclosetag(_name, implied) {
        open.pop();
        if (field !== null && open.length === 2) {
          // An element the file never closed gives nothing.
          if (!implied && entry !== null) entry[field] = value.trim();
          field = null;
        } else if (entry !== null && open.length === 1) {
          if (!implied && entry.loc !== '') {
            if (kind === 'pages') reading.addPage(entry);
            else reading.addSitemap(entry.loc);
          }
          entry = null;
        } else if (open.length === 0) {
          stop(false);
        }
      },
    },
    { xmlMode: true, decodeEntities: true },
  );

  try {
    // No `end()`: it would close what a cut file left open.
    parser.write(text);
  } catch (error) {
    if (error !== STOP) throw error;
  }
  return kind === null ? NONE : reading.result(kind);
}

/** The plain text form: one address a line, and nothing else. */
function readLines(text: string, reading: Reading): SitemapRead {
  let lines = 0;
  let addresses = 0;
  for (let start = 0; start < text.length; ) {
    const newline = text.indexOf('\n', start);
    const end = newline === -1 ? text.length : newline;
    const line = text.slice(start, end).trim();
    start = end + 1;
    lines += 1;
    if (lines > MAX_ELEMENTS || (line !== '' && reading.full)) {
      reading.truncated = true;
      break;
    }
    if (line === '') continue;
    if (!SCHEME_LINE.test(line) || /\s/.test(line)) return NONE;
    if (/^https?:\/\//i.test(line)) addresses += 1;
    reading.addPage({ loc: line, priority: '', lastmod: '' });
  }
  return addresses === 0 ? NONE : reading.result('pages');
}

export function readSitemap(body: string, sitemapUrl: string, siteUrl: string): SitemapRead {
  const unmarked = body.startsWith('\uFEFF') ? body.slice(1) : body;
  // A gzip file starts with U+001F, whatever a decoding made of its second byte.
  if (unmarked.startsWith('\u001f') || unmarked.includes('\0')) return NONE;
  const cut = unmarked.length > MAX_SITEMAP_CHARS;
  const text = (cut ? unmarked.slice(0, MAX_SITEMAP_CHARS) : unmarked).trimStart();
  const reading = new Reading(sitemapUrl, siteUrl);
  reading.truncated = cut;
  if (text.startsWith('<')) return readXml(text, reading);
  return readLines(cut ? wholeLines(text) : text, reading);
}

/** The sitemaps a robots.txt names (`Sitemap:` lines), of the same site only, else `/sitemap.xml`; at most 2. */
export function sitemapsToAsk(robotsText: string, siteUrl: string): string[] {
  const found = new Map<string, string>();
  const add = (url: string | null) => {
    if (url === null || url.length > MAX_ADDRESS_CHARS) return;
    const key = pageKey(url);
    if (key !== null && !found.has(key)) found.set(key, url);
  };
  const robots =
    robotsText.length > MAX_ROBOTS_CHARS
      ? wholeLines(robotsText.slice(0, MAX_ROBOTS_CHARS))
      : robotsText;
  for (const line of robots.split(/[\r\n]/)) {
    if (found.size >= MAX_SITEMAPS) break;
    const colon = line.indexOf(':');
    if (colon === -1 || line.slice(0, colon).trim().toLowerCase() !== 'sitemap') continue;
    const [value = ''] = line.slice(colon + 1).split('#', 1);
    // A relative value is read against the site.
    if (value.trim() !== '') add(sitemapAddress(value.trim(), siteUrl, siteUrl));
  }
  if (found.size === 0) add(sitemapAddress('/sitemap.xml', siteUrl, siteUrl));
  return [...found.values()];
}
