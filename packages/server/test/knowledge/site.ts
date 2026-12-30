// The fixture website of the crawl tests (track TKNW, KK1; autobuild/SPEC.md Q37.5): 40 pages of a
// roofing business at `summitroofing.example.com` and its `www.` twin, served by one local HTTPS
// server (`startTestServer`) and reached through the real gate (`createTestEgress` with
// `connect`), as packages/server/test/connectors/support.ts does. The pages of the source's
// fixture (start page, services, about, a private page, a short page, a 404, an off-site
// redirect, a file link) plus generated ones: service areas, blog posts, a chain of pages down
// to depth 5, query noise, a page disallowed only for `VanyreBot`, one disallowed only by the
// twin's robots.txt, an in-site redirect to a disallowed path and a page that never answers.
// The off-site host has a server of its own, so 0 connections there proves nothing reached it.
// Adapted from the website of packages/knowledge/src/crawl/crawl.db.test.ts of the owner's
// repository (THIRD_PARTY.md).
import type { Egress, EgressPolicy } from '@erp/egress';
import {
  createTestEgress,
  type RecordedRequest,
  startTestServer,
  type TestReply,
  type TestServer,
} from '@erp/egress/testing';

export const SITE_HOST = 'summitroofing.example.com';
export const TWIN_HOST = `www.${SITE_HOST}`;
export const OFF_SITE_HOST = 'partner.example.net';
export const SITE_URL = `https://${SITE_HOST}/`;

const filler =
  'Summit Roofing has served the west side of the Denver metro area for decades, with crews ' +
  'that repair, replace and inspect roofs of every kind, from asphalt shingles to metal and ' +
  'flat roofs, and with a written estimate before any work starts. ';

const html = (title: string, body: string, description?: string) =>
  `<!doctype html><html><head><title>${title}</title>${
    description === undefined ? '' : `<meta name="description" content="${description}">`
  }</head><body>${body}</body></html>`;

const links = (paths: readonly string[]) =>
  paths.map((p, i) => `<a href="${p}">Link ${i + 1}</a>`).join(' ');

const page = (title: string, text: string, linked: readonly string[] = []) =>
  html(title, `<h1>${title}</h1><p>${filler}</p><p>${text}</p><nav>${links(linked)}</nav>`);

export const AREAS = Array.from({ length: 12 }, (_, i) => `/services/area-${i + 1}`);
export const POSTS = Array.from({ length: 6 }, (_, i) => `/blog/post-${i + 1}`);

/** The links of the start page, query noise, files and other hosts included. */
const HOME_LINKS = [
  '/services',
  '/about',
  '/private/prices',
  '/tiny',
  '/gone',
  '/elsewhere',
  '/brochure.pdf',
  '/images/logo.png',
  '/login',
  '/no-vanyre/plan',
  `https://${TWIN_HOST}/financing`,
  `https://${TWIN_HOST}/twin-only/notes`,
  '/old-prices',
  '/slow',
  '/deep/1',
  '/faq',
  '/reviews',
  '/warranty',
  '/hours',
  '/blog',
  // Query noise: the same pages again, and a page reached through three parameters.
  '/services?utm_source=newsletter',
  '/about/?fbclid=abc123',
  `http://${SITE_HOST}/hours`,
  '/?a=1&b=2&c=3',
  '#top',
  'mailto:office@summitroofing.example.com',
  'https://social.example.org/summit',
];

/** The pages both hosts serve, by path (40). A path missing here answers 404. */
function pages(): Map<string, string> {
  const out = new Map<string, string>();
  out.set('/', page('Summit Roofing', 'We repair and replace roofs in Lakewood.', HOME_LINKS));
  out.set(
    '/services',
    page('Services', 'All replacements carry a 10-year workmanship warranty.', [
      ...AREAS,
      '/services?utm_medium=menu',
      '/',
    ]),
  );
  for (const [i, path] of AREAS.entries()) {
    out.set(path, page(`Service area ${i + 1}`, `We serve town number ${i + 1}.`, ['/services']));
  }
  out.set('/about', page('About us', 'Family-owned since 1998.', ['/', '/services']));
  out.set('/private/prices', page('Internal prices', 'Not for crawlers.'));
  out.set('/tiny', html('Tiny', '<p>Hi.</p>'));
  out.set('/no-vanyre/plan', page('Plan', 'Not for VanyreBot.'));
  out.set('/twin-only/notes', page('Notes', 'Disallowed by the twin only.'));
  out.set('/financing', page('Financing', 'Financing through a lending partner.', ['/faq']));
  for (let n = 1; n <= 5; n++) {
    out.set(`/deep/${n}`, page(`Deep ${n}`, `Level ${n}.`, n < 5 ? [`/deep/${n + 1}`] : []));
  }
  out.set('/faq', page('Questions', 'We answer the frequent questions here.'));
  out.set('/reviews', page('Reviews', 'Our customers rate us 4.9 of 5.'));
  out.set('/warranty', page('Warranty', 'Ten years on workmanship.'));
  out.set('/hours', page('Hours', 'Monday to Friday, 7 to 5.'));
  out.set('/blog', page('Blog', 'News from the crews.', POSTS));
  for (const [i, path] of POSTS.entries()) {
    out.set(path, page(`Post ${i + 1}`, `The story of roof number ${i + 1}.`));
  }
  return out;
}

/** The answers that are no plain page (5 of the 40). */
const SPECIAL = ['/gone', '/elsewhere', '/old-prices', '/slow'] as const;

export const SITE_ROBOTS = [
  'User-agent: OtherBot',
  'Disallow: /',
  '',
  'User-agent: *',
  'Disallow: /private/',
  '',
  'User-agent: VanyreBot',
  'Disallow: /private/',
  'Disallow: /no-vanyre/',
  '',
].join('\n');

export const TWIN_ROBOTS = ['User-agent: *', 'Disallow: /twin-only/', ''].join('\n');

/** Every page the crawl must request exactly once: host and path. */
export const ALLOWED_PAGES: readonly string[] = [
  ...[
    '/',
    '/services',
    ...AREAS,
    '/about',
    '/tiny',
    '/gone',
    '/elsewhere',
    '/old-prices',
    '/slow',
    '/deep/1',
    '/deep/2',
    '/deep/3',
    '/faq',
    '/reviews',
    '/warranty',
    '/hours',
    '/blog',
    ...POSTS,
  ].map((p) => `${SITE_HOST}${p}`),
  `${TWIN_HOST}/financing`,
];

/** Paths the crawl must never request on either host. */
export const NEVER_REQUESTED: readonly string[] = [
  '/private/prices',
  '/no-vanyre/plan',
  '/twin-only/notes',
  '/deep/4',
  '/deep/5',
  '/brochure.pdf',
  '/images/logo.png',
  '/login',
];

export interface SiteOptions {
  /** `/slow` never answers (default); false: it answers 503 at once. */
  hang?: boolean;
  /** The start host's robots.txt answers with this status and no rules. */
  robotsStatus?: number;
  /** The start host does not resolve: its robots.txt is an `EgressError` (`dns_failed`). */
  unresolved?: boolean;
  /** Serves these answers instead (the wide site of the page limit). */
  handler?: (host: string, path: string) => TestReply | Promise<TestReply>;
}

/** One call the gate was asked for. */
export interface GateCall {
  url: string;
  host: string;
  policy: EgressPolicy;
}

export interface FixtureSite {
  server: TestServer;
  offSite: TestServer;
  /** The real gate (test resolver and certificate), recording every call into `calls`. */
  gate: Egress;
  calls: GateCall[];
  /** The page requests the site's server received (robots.txt left out), as `host + path`. */
  pageRequests(): string[];
  /** The robots.txt requests of one host. */
  robotsRequests(host: string): number;
  /** Replaces the text of one page (a changed page for the next crawl). */
  setText(path: string, text: string): void;
  close(): Promise<void>;
}

const hostOf = (req: RecordedRequest) =>
  (req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();

/** Starts the fixture website and its gate. */
export async function startSite(options: SiteOptions = {}): Promise<FixtureSite> {
  const served = pages();
  const answer = (host: string, path: string): TestReply | Promise<TestReply> => {
    if (options.handler) return options.handler(host, path);
    if (path === '/robots.txt') {
      if (host === SITE_HOST && options.robotsStatus !== undefined) {
        return { status: options.robotsStatus, body: '' };
      }
      return {
        status: 200,
        headers: { 'content-type': 'text/plain' },
        body: host === TWIN_HOST ? TWIN_ROBOTS : SITE_ROBOTS,
      };
    }
    if (path === '/gone') return { status: 404, body: 'gone' };
    if (path === '/elsewhere') {
      return { status: 302, headers: { location: `https://${OFF_SITE_HOST}/welcome` } };
    }
    if (path === '/old-prices') return { status: 301, headers: { location: '/private/prices' } };
    if (path === '/slow') return options.hang === false ? { status: 503 } : { hang: true };
    if (path === '/brochure.pdf') {
      return { status: 200, headers: { 'content-type': 'application/pdf' }, body: '%PDF-1.4' };
    }
    const body = served.get(path);
    if (body === undefined) return { status: 404, body: 'not found' };
    return { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body };
  };
  const server = await startTestServer((req) => answer(hostOf(req), req.path));
  const offSite = await startTestServer(() => ({ status: 200, body: html('Partner', 'x') }));
  const local = (port: number) => ({ address: '127.0.0.1', port });
  const real = createTestEgress({
    resolve: {
      ...(options.unresolved ? {} : { [SITE_HOST]: ['127.0.0.1'] }),
      [TWIN_HOST]: ['127.0.0.1'],
      [OFF_SITE_HOST]: ['127.0.0.1'],
    },
    allowAddresses: ['127.0.0.1'],
    connect: {
      [SITE_HOST]: local(server.port),
      [TWIN_HOST]: local(server.port),
      [OFF_SITE_HOST]: local(offSite.port),
    },
  });
  const calls: GateCall[] = [];
  const gate: Egress = {
    check: (url, policy) => real.check(url, policy),
    request(req, policy) {
      calls.push({ url: req.url, host: new URL(req.url).hostname, policy });
      return real.request(req, policy);
    },
  };
  return {
    server,
    offSite,
    gate,
    calls,
    pageRequests: () =>
      server.requests.filter((r) => r.path !== '/robots.txt').map((r) => `${hostOf(r)}${r.path}`),
    robotsRequests: (host) =>
      server.requests.filter((r) => r.path === '/robots.txt' && hostOf(r) === host).length,
    setText(path, text) {
      served.set(path, page(`Changed ${path}`, text));
    },
    async close() {
      await server.close();
      await offSite.close();
    },
  };
}

/** The number of pages the fixture serves (the plain pages and the special answers). */
export const FIXTURE_PAGES = pages().size + SPECIAL.length;
