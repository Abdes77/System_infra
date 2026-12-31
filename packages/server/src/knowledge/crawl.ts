// Reading one website page by page through the gate for outgoing calls (docs/design/part-37.md
// M2; autobuild/SPEC.md Q37.5), in short slices a job can resume. Reusable apart from the
// knowledge source and its job: it names no table and keeps its state in a `CrawlPageStore` the
// caller provides (the job `knowledge.crawl` keeps it in `tenant.knowledge_crawl_pages`).
//
// Every call goes through the gate the caller gives, with the site policy (`sitePolicy`): the
// site's host and its `www.` twin, no redirect followed by the gate. `readPage` follows
// `Location` itself, at most `MAX_REDIRECT_HOPS` hops, and each hop is first checked by the gate
// (refused: `off_site`, nothing asked) and by the robots.txt of its own host (`disallowed`,
// nothing asked). robots.txt is read lazily per host, at most once a slice; a failure on the
// start host blocks the run, one on its twin fails only the twin's pages.
//
// A slice ends after `slicePages` pages, before a call that could pass `sliceMs` (the gate takes
// no abort signal, so a call starts only while elapsed + its timeout + 1 s fits), before a call
// whose answer could pass `maxBytes`, or once the signal is aborted. A page cut off by the end of
// a slice stays queued and is read again by the next slice, unless it was the slice's first page:
// that one is recorded `failed` (`timeout`), so every slice moves the run on.
//
// With `styles` the start page's style sheets are asked for before the page is recorded: through
// the same gate wrapper and robots.txt rules, no redirect followed, all in `START_EXTRAS_MS`. What
// goes wrong with a sheet gives fewer sheets and nothing else. With `sitemap` the site's sitemap
// is asked for after them, in the same way and in what is left of that time: the pages it names
// join the start page's links, under the same rules as a link. Such a run reads the start page first.
// Adapted from `readRobots` and `readPage` of packages/knowledge/src/crawl/job.ts of the owner's
// repository (THIRD_PARTY.md): the fetch is the gate, the frontier lives in the store.
import { createHash } from 'node:crypto';
import {
  type Egress,
  EgressError,
  type EgressPolicy,
  type EgressRequest,
  type EgressResponse,
} from '@erp/egress';
import {
  ALLOW_ALL,
  extractPage,
  isCrawlable,
  MAX_BRAND_CSS,
  MAX_DEPTH,
  MAX_LINKS_PER_PAGE,
  MAX_PAGES,
  MAX_SITEMAP_FILES,
  MAX_STYLE_SHEETS,
  orderFrontier,
  type PageContent,
  pageKey,
  type RobotsRules,
  readSitemap,
  robotsRules,
  sitemapsToAsk,
  toHttps,
} from '@erp/knowledge';
import type { Site } from './site.ts';

/** `Location` is followed at most this many times for one page. */
export const MAX_REDIRECT_HOPS = 3;
/** A source remembers at most this many pages (rows of the store). */
export const MAX_SOURCE_PAGES = 300;
/** The longest page address the store keeps. */
export const MAX_PAGE_URL = 300;
/** A page with less text than this states nothing worth extracting. */
export const MIN_PAGE_CHARS = 200;
/** The code of a robots.txt that answered with a server error. */
export const ROBOTS_UNAVAILABLE = 'robots_unavailable';
/**
 * All that is asked for beside the start page itself takes at most this long together, within the
 * slice. A call for it waits for what is left of it, `EXTRA_CALL_MS` at most.
 */
export const START_EXTRAS_MS = 6000;
const EXTRA_CALL_MS = 5000;
/** The pages a sitemap adds to a run at most: a run reads `MAX_PAGES`. */
export const MAX_SITEMAP_PAGES = 100;
/** A call starts only while elapsed + its timeout + this margin fits the slice. */
const CALL_MARGIN_MS = 1000;
/** The gate's own default when a policy names no timeout or size. */
const GATE_DEFAULT_TIMEOUT_MS = 10_000;
const GATE_DEFAULT_MAX_BYTES = 1_048_576;

/** The statuses that send a caller to their `Location`. */
export const REDIRECTS: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);
/** The statuses of a page that is not there (any more). */
const GONE: ReadonlySet<number> = new Set([404, 410]);
/** The gate's codes of a call that may end after part of the answer was read. */
const BYTES_READ_ON_ERROR: ReadonlySet<string> = new Set([
  'response_too_large',
  'timeout',
  'connect_failed',
]);

export interface CrawlLimits {
  /** Pages one run reads at most. */
  maxPages: number;
  /** Links are followed this many steps from the start page. */
  maxDepth: number;
  /** Pages one slice reads at most. */
  slicePages: number;
  /** One slice ends within this time. */
  sliceMs: number;
  /** The answers of one slice hold at most this many bytes. */
  maxBytes: number;
}

export const DEFAULT_CRAWL_LIMITS: Readonly<CrawlLimits> = {
  maxPages: MAX_PAGES,
  maxDepth: MAX_DEPTH,
  slicePages: 8,
  sliceMs: 14_000,
  maxBytes: 16_777_216,
};

/** A page of the frontier: its address, the hash of its key, its depth and its last content. */
export interface CrawlPage {
  url: string;
  /** sha256 (lower-case hex) of `pageKey(url)`. */
  urlHash: string;
  depth: number;
  /** The content hash of the text last read; null when it was never read. */
  contentHash: string | null;
}

/** A link a read page adds to the frontier. */
export interface CrawlLink {
  url: string;
  urlHash: string;
  depth: number;
}

/** What became of one page. */
export type PageOutcome =
  | {
      state: 'read' | 'unchanged';
      /** The address the page was read at, after its redirects. */
      finalUrl: string;
      content: PageContent;
      /** sha256 (lower-case hex) of the title, the description and the text. */
      contentHash: string;
      /** The page as it was read. */
      html: string;
      /** The texts of its style sheets, in page order: of the start page only, with `styles`. */
      styles: readonly string[];
    }
  | { state: 'disallowed' }
  | { state: 'off_site' }
  /**
   * `http_error`, `not_html`, `too_many_redirects`, `robots_unavailable` or the gate's code. `gone`:
   * the site says that there is no such page (404 or 410), which a page with a bad day does not.
   */
  | { state: 'failed'; code: string; gone?: true };

/** The robots.txt rules of a host, or why they could not be read. */
export type RobotsVerdict = RobotsRules | { failed: string };

/**
 * Where a crawl keeps its frontier and each page's state. `record` is one write: the page's
 * outcome and its new links (a link already known is kept as it is); it resolves to the number
 * of links that were new.
 */
export interface CrawlPageStore {
  /** The pages of this run still waiting. */
  queued(): Promise<CrawlPage[]>;
  /** The pages this run has recorded so far. */
  fetched(): Promise<number>;
  /** Every page the source remembers (at most `MAX_SOURCE_PAGES`). */
  known(): Promise<number>;
  /**
   * Those of these `urlHash`es the source remembers. Asked with `sitemap` only; without it a
   * sitemap's pages all count as new, and `record` keeps those it knows as they are.
   */
  knownOf?(urlHashes: readonly string[]): Promise<ReadonlySet<string>>;
  record(page: CrawlPage, outcome: PageOutcome, links: CrawlLink[]): Promise<number>;
}

export interface ReadPageOptions {
  gate: Egress;
  policy: EgressPolicy;
  userAgent: string;
  /** The robots.txt rules of a host the policy allows; may throw to end the slice. */
  robotsFor(host: string): Promise<RobotsVerdict>;
  /** The content hash last read for this page: the same hash again is `unchanged`. */
  knownHash?: string | null;
}

export interface CrawlSliceOptions {
  gate: Egress;
  policy: EgressPolicy;
  userAgent: string;
  signal?: AbortSignal;
  limits?: Partial<CrawlLimits>;
  /**
   * The addresses of the style sheets of a page read at `url`. When set, those of the start page
   * are asked for before it is recorded: at most `MAX_STYLE_SHEETS`, of `MAX_BRAND_CSS` together.
   */
  styles?: (html: string, url: string) => string[];
  /**
   * Whether the sitemap is asked for when the start page was read (`MAX_SITEMAP_FILES` files at
   * most): up to `MAX_SITEMAP_PAGES` pages of it not known yet join the start page's links.
   */
  sitemap?: boolean;
}

export interface CrawlSliceResult {
  /** True when nothing is left to read in this run (or the run is blocked). */
  finished: boolean;
  /** The pages this slice recorded. */
  fetched: number;
  /** Set when the start host's robots.txt could not be read: the gate's code or `robots_unavailable`. */
  blocked?: string;
}

/** sha256 of a text, lower-case hex. */
function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** The `url_hash` of a page key. */
export function pageHash(key: string): string {
  return sha256(key);
}

/** The content hash of a page: its title, description and text. */
export function contentHashOf(content: PageContent): string {
  return sha256(JSON.stringify([content.title, content.description, content.text]));
}

function textOf(res: EgressResponse): string {
  const charset = /charset\s*=\s*"?([^";\s]+)/i.exec(res.headers['content-type'] ?? '')?.[1];
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(charset ?? 'utf-8');
  } catch {
    decoder = new TextDecoder('utf-8');
  }
  return decoder.decode(res.body);
}

/** No type at all is read as a page; otherwise only HTML and XHTML. */
function isHtml(type: string | undefined): boolean {
  if (type === undefined || type.trim() === '') return true;
  return saysHtml(type);
}

function saysHtml(type: string | undefined): boolean {
  return /^\s*(?:text\/html|application\/xhtml\+xml)\b/i.test(type ?? '');
}

function isCss(type: string | undefined): boolean {
  return /^\s*text\/css\s*(?:;|$)/i.test(type ?? '');
}

/** The next hop of a redirect, as `https:`, without a fragment; null when it does not parse. */
export function nextHop(location: string, from: string): string | null {
  try {
    const url = new URL(location, from);
    url.hash = '';
    return toHttps(url.toString());
  } catch {
    return null;
  }
}

function pageHeaders(userAgent: string): Record<string, string> {
  return { 'user-agent': userAgent, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1' };
}

/**
 * Reads one page through the gate. Each hop is checked by the gate against the policy and by the
 * robots.txt of its own host before it is asked; `Location` is followed at most
 * `MAX_REDIRECT_HOPS` times. An `EgressError` is the page's `failed` outcome with the gate's
 * code; any other error (one thrown by `robotsFor` or the gate's caller) is thrown on.
 */
export async function readPage(url: string, options: ReadPageOptions): Promise<PageOutcome> {
  const { gate, policy } = options;
  let current = url;
  for (let hop = 0; ; hop++) {
    const checked = gate.check(current, policy);
    if (!checked.ok) return { state: 'off_site' };
    const robots = await options.robotsFor(checked.host);
    if ('failed' in robots) return { state: 'failed', code: robots.failed };
    const target = new URL(current);
    if (!robots.allows(`${target.pathname}${target.search}`)) return { state: 'disallowed' };
    let res: EgressResponse;
    try {
      res = await gate.request(
        { method: 'GET', url: current, headers: pageHeaders(options.userAgent) },
        policy,
      );
    } catch (error) {
      if (error instanceof EgressError) return { state: 'failed', code: error.code };
      throw error;
    }
    if (REDIRECTS.has(res.status)) {
      const location = res.headers.location;
      if (location === undefined || location.trim() === '') {
        return { state: 'failed', code: 'http_error' };
      }
      if (hop >= MAX_REDIRECT_HOPS) return { state: 'failed', code: 'too_many_redirects' };
      const next = nextHop(location, current);
      if (next === null) return { state: 'off_site' };
      current = next;
      continue;
    }
    if (GONE.has(res.status)) return { state: 'failed', code: 'http_error', gone: true };
    if (res.status < 200 || res.status >= 300) return { state: 'failed', code: 'http_error' };
    if (!isHtml(res.headers['content-type'])) return { state: 'failed', code: 'not_html' };
    const html = textOf(res);
    const content = extractPage(html, current);
    const contentHash = contentHashOf(content);
    return {
      state: options.knownHash === contentHash ? 'unchanged' : 'read',
      finalUrl: current,
      content,
      contentHash,
      html,
      styles: [],
    };
  }
}

/** The slice is over (time, bytes or signal): the page under way stays queued. */
class SliceOver extends Error {
  constructor() {
    super('crawl slice over');
    this.name = 'SliceOver';
  }
}

/** The start host's robots.txt could not be read: the run stops with this code. */
class CrawlBlocked extends Error {
  readonly code: string;
  constructor(code: string) {
    super(`crawl blocked: ${code}`);
    this.name = 'CrawlBlocked';
    this.code = code;
  }
}

/** The other host of a site's pair: `www.<host>` or the host without `www.`. */
function twinOf(host: string): string {
  return host.startsWith('www.') ? host.slice(4) : `www.${host}`;
}

/**
 * What a host answers when it is asked for its robots.txt: its rules and their text (null: it has
 * none), the other host of the pair that keeps them, or why they could not be read.
 */
export type RobotsAnswer =
  | { rules: RobotsRules; text: string | null }
  | { twin: string }
  | { failed: string };

/** Asks a host for its robots.txt, once. An `EgressError` is `failed`; any other error is thrown on. */
export async function askRobots(
  gate: Egress,
  host: string,
  policy: EgressPolicy,
  userAgent: string,
): Promise<RobotsAnswer> {
  let res: EgressResponse;
  try {
    res = await gate.request(
      {
        method: 'GET',
        url: `https://${host}/robots.txt`,
        headers: { 'user-agent': userAgent, accept: 'text/plain' },
      },
      policy,
    );
  } catch (error) {
    if (error instanceof EgressError) return { failed: error.code };
    throw error;
  }
  if (res.status >= 200 && res.status < 300) {
    const text = textOf(res);
    return { rules: robotsRules(text), text };
  }
  if (REDIRECTS.has(res.status)) {
    // The common case: one host of the pair sends robots.txt to the other. Any other redirect
    // reaches no robots.txt of this host, which RFC 9309 lets a crawler read as none.
    const twin = twinOf(host);
    const next = nextHop(res.headers.location ?? '', `https://${host}/robots.txt`);
    if (next !== null && next === `https://${twin}/robots.txt`) return { twin };
    return { rules: ALLOW_ALL, text: null };
  }
  if (res.status >= 400 && res.status < 500) return { rules: ALLOW_ALL, text: null };
  return { failed: ROBOTS_UNAVAILABLE };
}

/** Those of these addresses that may join the frontier at `depth`, each once, `max` at most. */
function crawlLinks(
  site: Site,
  addresses: readonly string[],
  depth: number,
  max: number,
  skip: Iterable<string>,
): CrawlLink[] {
  const out: CrawlLink[] = [];
  const seen = new Set<string>(skip);
  for (const raw of addresses) {
    if (out.length >= max) break;
    if (!isCrawlable(raw, site.url)) continue;
    const url = toHttps(raw);
    if (url.length > MAX_PAGE_URL) continue;
    const key = pageKey(url);
    if (key === null) continue;
    const urlHash = pageHash(key);
    if (seen.has(urlHash)) continue;
    seen.add(urlHash);
    out.push({ url, urlHash, depth });
  }
  return out;
}

/** The links of a read page that join the frontier, at depth + 1, each once. */
function linksOf(site: Site, page: CrawlPage, content: PageContent, maxDepth: number) {
  const depth = page.depth + 1;
  if (depth > maxDepth) return [];
  return crawlLinks(site, content.links, depth, MAX_LINKS_PER_PAGE, [page.urlHash]);
}

/**
 * Reads the next pages of a site's run, in `orderFrontier` order (with `sitemap` the start page
 * before all others), recording each in `store`.
 * The first slice of a run that has no page yet starts with the site's start page. Ends with
 * `finished: true` when no page is left or the run read `maxPages`, or with `blocked` when the
 * start host's robots.txt failed (an `EgressError`: its code; a 5xx: `robots_unavailable`).
 */
export async function crawlSlice(
  site: Site,
  store: CrawlPageStore,
  options: CrawlSliceOptions,
): Promise<CrawlSliceResult> {
  const limits: CrawlLimits = { ...DEFAULT_CRAWL_LIMITS, ...options.limits };
  const { policy, userAgent, signal } = options;
  const started = performance.now();
  let bytes = 0;

  // The caller's gate, with the slice's limits checked before every call, by that call's policy.
  const gate: Egress = {
    check: (url, p) => options.gate.check(url, p),
    async request(req: EgressRequest, p: EgressPolicy) {
      const callMs = (p.timeoutMs ?? GATE_DEFAULT_TIMEOUT_MS) + CALL_MARGIN_MS;
      const answerBytes = p.maxResponseBytes ?? GATE_DEFAULT_MAX_BYTES;
      if (signal?.aborted) throw new SliceOver();
      if (performance.now() - started + callMs > limits.sliceMs) throw new SliceOver();
      if (bytes + answerBytes > limits.maxBytes) throw new SliceOver();
      try {
        const res = await options.gate.request(req, p);
        bytes += res.body.byteLength;
        return res;
      } catch (error) {
        // The gate may have read up to the limit before it gave up on the answer: too large, cut
        // off by the call's timeout or by the connection mid-body. The slice counts the whole
        // limit, so its bytes stay within `maxBytes` whatever the calls ended with (F-35).
        if (error instanceof EgressError && BYTES_READ_ON_ERROR.has(error.code)) {
          bytes += answerBytes;
        }
        throw error;
      }
    },
  };

  const startHost = site.host.toLowerCase();
  const robots = new Map<string, Promise<RobotsVerdict>>();
  /** The robots.txt behind the rules of a host (its own or its twin's), where one was read. */
  const robotsTexts = new Map<string, string>();

  async function fetchRobots(
    host: string,
    follow: boolean,
    p: EgressPolicy,
  ): Promise<RobotsVerdict> {
    const said = await askRobots(gate, host, p, userAgent);
    if ('failed' in said) return said;
    if ('twin' in said) {
      if (!follow) return ALLOW_ALL;
      const rules = await rulesOf(said.twin, false, p);
      robotsTexts.set(host, robotsTexts.get(said.twin) ?? '');
      return rules;
    }
    if (said.text !== null) robotsTexts.set(host, said.text);
    return said.rules;
  }

  function rulesOf(host: string, follow: boolean, p = policy): Promise<RobotsVerdict> {
    let verdict = robots.get(host);
    if (verdict === undefined) {
      verdict = fetchRobots(host, follow, p);
      robots.set(host, verdict);
      // A slice cut short before the answer asks again in the next slice, never in this one.
      verdict.catch(() => {});
    }
    return verdict;
  }

  async function robotsFor(host: string): Promise<RobotsVerdict> {
    const verdict = await rulesOf(host, true);
    if ('failed' in verdict && host === startHost) throw new CrawlBlocked(verdict.failed);
    return verdict;
  }

  /** The policy of an extra call that ends by `until`; null when no time or byte is left. */
  function extraPolicy(until: number, maxResponseBytes: number): EgressPolicy | null {
    const most = Math.min(EXTRA_CALL_MS, policy.timeoutMs ?? GATE_DEFAULT_TIMEOUT_MS);
    const timeoutMs = Math.min(most, Math.floor(until - performance.now()));
    if (timeoutMs < 1 || maxResponseBytes < 1) return null;
    return { ...policy, maxRedirects: 0, timeoutMs, maxResponseBytes };
  }

  /** The rules of a host for an extra call; the robots.txt it may take counts as one. */
  async function extraRulesFor(host: string, until: number): Promise<RobotsVerdict | null> {
    const known = robots.get(host);
    if (known !== undefined) return known;
    const p = extraPolicy(until, policy.maxResponseBytes ?? GATE_DEFAULT_MAX_BYTES);
    if (p === null) return null;
    try {
      const verdict = await rulesOf(host, true, p);
      // Its time was shorter than a page's: a page of this host asks once more.
      if ('failed' in verdict && verdict.failed === 'timeout') robots.delete(host);
      return verdict;
    } catch (error) {
      robots.delete(host);
      throw error;
    }
  }

  /** One extra file; null when it is not allowed, not of its type or no time is left for it. */
  async function readExtra(
    url: string,
    until: number,
    maxBytes: number,
    accept: string,
    isType: (type: string | undefined) => boolean,
  ) {
    const checked = gate.check(url, policy);
    if (!checked.ok) return null;
    const rules = await extraRulesFor(checked.host, until);
    const { pathname, search } = new URL(url);
    if (rules === null || 'failed' in rules || !rules.allows(`${pathname}${search}`)) return null;
    const p = extraPolicy(until, maxBytes);
    if (p === null) return null;
    const headers = { 'user-agent': userAgent, accept };
    const res = await gate.request({ method: 'GET', url, headers }, p);
    // A redirect is no 2xx: nobody follows it.
    if (res.status < 200 || res.status >= 300 || !isType(res.headers['content-type'])) return null;
    return { text: textOf(res), bytes: res.body.byteLength };
  }

  /** The style sheets of the start page. Whatever goes wrong gives fewer of them. */
  async function sheetsOf(html: string, url: string, until: number): Promise<string[]> {
    const sheets: string[] = [];
    try {
      let left = MAX_BRAND_CSS;
      for (const address of options.styles?.(html, url).slice(0, MAX_STYLE_SHEETS) ?? []) {
        try {
          const sheet = await readExtra(address, until, left, 'text/css,*/*;q=0.1', isCss);
          if (sheet === null) continue;
          sheets.push(sheet.text);
          left -= sheet.bytes;
        } catch (error) {
          // Refused, too large or too slow: the next one may do.
          if (!(error instanceof EgressError)) throw error;
        }
      }
    } catch {
      // The slice has no room for more, or was cut off: the page is recorded with what came.
    }
    return sheets;
  }

  /** The addresses the site's sitemaps name, best first. Whatever goes wrong gives fewer of them. */
  async function sitemapPages(until: number): Promise<string[]> {
    const pages: string[] = [];
    const files = sitemapsToAsk(robotsTexts.get(startHost) ?? '', site.url);
    const named = files.length;
    const maxBytes = policy.maxResponseBytes ?? GATE_DEFAULT_MAX_BYTES;
    const accept = 'application/xml,text/xml;q=0.9,text/plain;q=0.8,*/*;q=0.1';
    try {
      // `files` grows while it is read, by what an index names.
      for (let i = 0; i < Math.min(files.length, MAX_SITEMAP_FILES); i++) {
        const address = files[i] as string;
        try {
          const file = await readExtra(address, until, maxBytes, accept, (type) => !saysHtml(type));
          if (file === null) continue;
          const read = readSitemap(file.text, address, site.url);
          pages.push(...read.pages);
          // Only of a file robots.txt named (or the default): no index inside an index.
          if (i < named) files.push(...read.sitemaps.filter((next) => !files.includes(next)));
        } catch (error) {
          // Refused, too large or too slow: the next one may do.
          if (!(error instanceof EgressError)) throw error;
        }
      }
    } catch {
      // The slice has no room for more, or was cut off: what came is enough.
    }
    return pages;
  }

  /** The pages of the sitemap that join the start page's `links`: `room` at most. */
  async function sitemapLinks(
    page: CrawlPage,
    links: readonly CrawlLink[],
    room: number,
    until: number,
  ): Promise<CrawlLink[]> {
    const depth = page.depth + 1;
    const max = Math.min(room, MAX_SITEMAP_PAGES);
    if (depth > limits.maxDepth || max < 1) return [];
    try {
      const pages = await sitemapPages(until);
      const skip = [page.urlHash, ...links.map((link) => link.urlHash)];
      const found = crawlLinks(site, pages, depth, pages.length, skip);
      if (found.length === 0) return [];
      const known = await store.knownOf?.(found.map((link) => link.urlHash));
      return found.filter((link) => known?.has(link.urlHash) !== true).slice(0, max);
    } catch {
      return [];
    }
  }

  let recorded = 0;
  // The page under way, so a slice that cannot finish even its first page still moves on.
  let current: CrawlPage | undefined;
  try {
    let fetched = await store.fetched();
    for (;;) {
      if (fetched >= limits.maxPages) return { finished: true, fetched: recorded };
      const queued = await store.queued();
      let page: CrawlPage | undefined;
      // The start page of a run's first slice is no row yet: its own row counts against the cap.
      let seeded = 0;
      if (queued.length > 0) {
        // A page read again waits in the order of all: on a site with more promising pages than one
        // run reads, the start page would never come, nor its sitemap.
        if (options.sitemap === true) page = queued.find(({ depth }) => depth === 0);
        page ??= orderFrontier(queued)[0];
      } else if (fetched === 0) {
        seeded = 1;
        const key = pageKey(site.url);
        if (key !== null)
          page = { url: site.url, urlHash: pageHash(key), depth: 0, contentHash: null };
      }
      if (page === undefined) return { finished: true, fetched: recorded };
      if (recorded >= limits.slicePages || signal?.aborted) {
        return { finished: false, fetched: recorded };
      }
      current = page;
      let outcome = await readPage(page.url, {
        gate,
        policy,
        userAgent,
        robotsFor,
        knownHash: page.contentHash,
      });
      let links: CrawlLink[] = [];
      if (outcome.state === 'read' || outcome.state === 'unchanged') {
        const room = Math.max(0, MAX_SOURCE_PAGES - seeded - (await store.known()));
        links = linksOf(site, page, outcome.content, limits.maxDepth).slice(0, room);
        if (page.depth === 0) {
          // One time for both, the sheets first.
          const until = performance.now() + START_EXTRAS_MS;
          if (options.styles !== undefined) {
            const styles = await sheetsOf(outcome.html, outcome.finalUrl, until);
            outcome = { ...outcome, styles };
          }
          if (options.sitemap === true) {
            links.push(...(await sitemapLinks(page, links, room - links.length, until)));
          }
        }
      }
      current = undefined;
      await store.record(page, outcome, links);
      recorded++;
      fetched++;
    }
  } catch (error) {
    if (error instanceof SliceOver) {
      // A first page that does not fit a whole slice (slow robots.txt and redirect hops) would
      // be first again in every next slice, and the run would never end: it fails as `timeout`.
      if (recorded === 0 && current !== undefined && !signal?.aborted) {
        await store.record(current, { state: 'failed', code: 'timeout' }, []);
        return { finished: false, fetched: 1 };
      }
      return { finished: false, fetched: recorded };
    }
    if (error instanceof CrawlBlocked) {
      return { finished: true, fetched: recorded, blocked: error.code };
    }
    throw error;
  }
}
