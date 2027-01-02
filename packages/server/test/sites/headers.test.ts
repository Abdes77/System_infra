// What the answers of the site app say (TWS1S08a1, packages/server/src/sites/headers.ts;
// autobuild/SPEC.md Q45.106 to Q45.108): every header of every kind of answer, word for word, and no
// other; `ETag` and 304; the one source a part may add; no cookie. A private link carries its
// token in the address: no log line, no report of an error, no header holds it, and a browser is
// told never to name such an address to the next page.
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { siteCss } from '@erp/site';
import { EXAMPLE_SITES } from '@erp/site/examples';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { newPortalToken } from '../../src/portal/session.ts';
import {
  contentHash,
  pictureAddress,
  scriptAddress,
  styleAddress,
} from '../../src/sites/addresses.ts';
import { createSiteApp } from '../../src/sites/app.ts';
import {
  contentPolicy,
  holdsAlready,
  notFound,
  PART_SOURCES,
  plainAnswer,
  sealAnswer,
} from '../../src/sites/headers.ts';
import { flagVersion, passEveryLook, setRiskCheck } from '../../src/sites/index.ts';
import { PREVIEW_PATH } from '../../src/sites/preview.ts';
import { siteRoutes } from '../../src/sites/routes.ts';
import type { SiteRoute } from '../../src/sites/serve.ts';
import { useLocalStore } from '../files/support.ts';
import { inChange } from './seams-support.ts';
import {
  addPicture,
  ask,
  example,
  headersOf,
  linkTo,
  madeAssets,
  type Online,
  onlineSite,
  openDoorDeps,
  ownName,
  SITES,
  stillClock,
  ticketFor,
  withPicture,
} from './serve-support.ts';
import { nameSite, removeSiteNames, setStatus, tenantSql } from './support.ts';

const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
/** On every answer of a site under `SITES_DOMAIN`. */
const ALWAYS = {
  'content-security-policy': CSP,
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
};
const MINUTE = {
  'cache-control': 'public, max-age=0, must-revalidate',
  'vercel-cdn-cache-control': 'max-age=60',
};
const PLAIN = { 'content-type': 'text/plain; charset=utf-8' };
const HTML = { 'content-type': 'text/html; charset=utf-8' };

const route = (
  path: `/_s/${string}`,
  handle: SiteRoute['handle'],
  over: Partial<SiteRoute> = {},
): SiteRoute => ({ method: 'GET', path, needs: 'live', feature: null, handle, ...over });

let site: Online;
/** A site with a domain of its own. */
let moved: Online & { own: string };
// A private link is made after the look.
beforeAll(passEveryLook);
afterAll(() => setRiskCheck(null));
beforeAll(async () => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  site = await onlineSite(example('consultancy'));
  const other = await onlineSite(example('consultancy'));
  moved = { ...other, own: ownName() };
  await nameSite(moved.t.tenantId, moved.siteId, moved.own, 'custom');
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await removeSiteNames();
  for (const one of [site, moved]) await purgeTenant(one.t.tenantId);
});

const newApp = (routes: readonly SiteRoute[] = [], reported: unknown[] = []) =>
  createSiteApp({
    routes,
    now: stillClock().now,
    reportError: (error, info) => void reported.push({ error, info }),
  });

describe('every kind of answer, word for word', () => {
  it('a page that is kept, and 304 when the browser holds it', async () => {
    const app = newApp();
    const url = `https://${site.host}/legal`;
    const page = await ask(app, url);
    const { etag = '', ...headers } = headersOf(page);
    expect(headers).toEqual({
      ...ALWAYS,
      ...HTML,
      'cache-control': 'public, max-age=0, must-revalidate',
      'vercel-cdn-cache-control': 'max-age=60, stale-if-error=600',
    });
    expect(etag).toMatch(/^"[0-9a-f]{32}"$/);
    for (const held of [etag, `W/${etag}`, `"other", ${etag}`, '*']) {
      const same = await ask(app, url, { headers: { 'if-none-match': held } });
      expect([same.status, await same.text()], held).toEqual([304, '']);
      const { 'content-type': _type, ...rest } = { ...headers, etag };
      expect(headersOf(same), held).toEqual(rest);
    }
    for (const held of ['"other"', etag.slice(1, -1), '', 'W/']) {
      expect((await ask(app, url, { headers: { 'if-none-match': held } })).status, held).toBe(200);
    }
    // Another page, another language: another tag.
    const tags = await Promise.all(
      ['/legal', '/sv/legal', '/team'].map(async (path) =>
        (await ask(app, `https://${site.host}${path}`)).headers.get('etag'),
      ),
    );
    expect(new Set(tags).size).toBe(3);
  });

  it('a page nobody keeps: the front pages of all three examples, until TWS4', async () => {
    for (const { key, doc } of EXAMPLE_SITES) {
      const front = doc.pages.find(({ path }) => path === '/');
      expect(
        front?.sections.some(({ part }) => ['contact', 'hours'].includes(part)),
        key,
      ).toBe(true);
    }
    const page = await ask(newApp(), `https://${site.host}/`, {
      headers: { 'if-none-match': '*' },
    });
    expect(page.status).toBe(200);
    expect(headersOf(page)).toEqual({ ...ALWAYS, ...HTML, 'cache-control': 'no-store' });
  });

  it('the plain 404, of a site and of nobody', async () => {
    const app = newApp();
    for (const url of [
      `https://${site.host}/nothing`,
      `https://nobody.${SITES}/`,
      `https://${SITES}/`,
    ]) {
      expect(headersOf(await ask(app, url)), url).toEqual({ ...ALWAYS, ...PLAIN, ...MINUTE });
    }
    const without = { ...ALWAYS, 'strict-transport-security': 'max-age=2592000' };
    for (const host of ['stranger.example.test', `x${SITES}`]) {
      const answer = await ask(app, `https://${host}/`);
      expect(headersOf(answer), host).toEqual({ ...without, ...PLAIN, ...MINUTE });
    }
  });

  it('an address sent on, and a page of an own domain', async () => {
    const app = newApp();
    const slash = await ask(app, `https://${site.host}/legal/`);
    expect([slash.status, headersOf(slash)]).toEqual([
      308,
      { ...ALWAYS, ...MINUTE, location: '/legal' },
    ]);
    const free = await ask(app, `https://${moved.host}/legal`);
    expect([free.status, headersOf(free)]).toEqual([
      302,
      { ...ALWAYS, ...MINUTE, location: `https://${moved.own}/legal` },
    ]);
    // What else lies under the tenant's domain is not ours to decide, nor for how long: 30 days.
    const own = await ask(app, `https://${moved.own}/legal`);
    expect(own.headers.get('strict-transport-security')).toBe('max-age=2592000');
  });

  it('a route: no-store when it says nothing, else its own words; a kept one sets no cookie', async () => {
    const app = newApp([
      route('/_s/quiet', async () => Response.json({ ok: true })),
      route('/_s/kept', async () => {
        const headers = { 'cache-control': 'public, max-age=9', 'set-cookie': 'a=b' };
        return new Response('x', {
          headers: { ...headers, 'vercel-cdn-cache-control': 'max-age=9' },
        });
      }),
      route('/_s/frozen', async () => Response.redirect('https://pay.example.test/', 303)),
      route('/_s/loose', async () => {
        const headers = { 'referrer-policy': 'unsafe-url', 'x-content-type-options': 'none' };
        return new Response(null, { status: 204, headers });
      }),
    ]);
    const of = async (path: string) => headersOf(await ask(app, `https://${site.host}${path}`));
    expect(await of('/_s/quiet')).toEqual({
      ...ALWAYS,
      'cache-control': 'no-store',
      'content-type': 'application/json',
    });
    expect(await of('/_s/kept')).toEqual({
      ...ALWAYS,
      'cache-control': 'public, max-age=9',
      'content-type': 'text/plain;charset=UTF-8',
      'vercel-cdn-cache-control': 'max-age=9',
    });
    expect(await of('/_s/frozen')).toEqual({
      ...ALWAYS,
      'cache-control': 'no-store',
      location: 'https://pay.example.test/',
    });
    expect(await of('/_s/loose')).toEqual({ ...ALWAYS, 'cache-control': 'no-store' });
  });

  it('too many, and an error of ours', async () => {
    const broken = route('/_s/broken', () => Promise.reject(new Error('broken')));
    const once = route('/_s/once', async () => new Response('x'), {
      limit: { windowSeconds: 60, max: 1 },
    });
    const reported: { info: { requestId: string } }[] = [];
    const app = newApp([broken, once], reported);
    await ask(app, `https://${site.host}/_s/once`);
    const refused = await ask(app, `https://${site.host}/_s/once`);
    const { 'retry-after': wait, ...rest } = headersOf(refused);
    expect([refused.status, await refused.text()]).toEqual([429, '429']);
    expect(Number(wait)).toBeGreaterThan(0);
    expect(rest).toEqual({ ...ALWAYS, ...PLAIN, 'cache-control': 'no-store' });
    const answer = await ask(app, `https://${site.host}/_s/broken`);
    expect(headersOf(answer)).toEqual({
      ...ALWAYS,
      ...PLAIN,
      'cache-control': 'no-store',
      'x-request-id': reported[0]?.info.requestId,
    });
  });
});

describe('the addresses every site has (S08a2), word for word', () => {
  const YEAR = { 'cache-control': 'public, max-age=31536000, immutable' };
  const TENANTS = { ...YEAR, 'vercel-cdn-cache-control': 'max-age=60, stale-if-error=600' };
  const OURS = { ...YEAR, 'vercel-cdn-cache-control': 'max-age=3600' };
  const PAGE = {
    'cache-control': 'public, max-age=0, must-revalidate',
    'vercel-cdn-cache-control': 'max-age=60, stale-if-error=600',
  };
  const PRIVATE = {
    ...ALWAYS,
    'referrer-policy': 'no-referrer',
    'cache-control': 'no-store',
    'x-robots-tag': 'noindex, nofollow',
  };
  const type = (value: string) => ({ 'content-type': value });
  let one: Online;
  let picture: string;
  let link: string;
  let token: string;
  let files: Record<'style' | 'font' | 'script' | 'picture', string>;
  const everySite = (reported: unknown[] = []) =>
    newApp(siteRoutes({ assets: () => madeAssets(), door: openDoorDeps() }), reported);

  beforeAll(async () => {
    useLocalStore();
    const siteId = newId();
    picture = newId();
    const doc = withPicture(picture);
    one = await onlineSite(doc, { t: site.t, siteId });
    await addPicture(site.t, siteId, 'one', [480], picture);
    token = await linkTo(site.t, one.versionId);
    link = `${PREVIEW_PATH}${token}`;
    files = {
      style: styleAddress(one.versionId, contentHash(siteCss(doc.design))),
      font: '/_s/style/fonts/manrope-wght.woff2',
      script: scriptAddress(contentHash('script()')),
      picture: pictureAddress(picture, 480),
    };
  });

  it('style and pictures, script and fonts, the ticket, robots.txt and sitemap.xml', async () => {
    const app = everySite();
    const kept: [string, Record<string, string>][] = [
      [files.style, { ...TENANTS, ...type('text/css; charset=utf-8') }],
      [files.picture, { ...TENANTS, ...type('image/webp') }],
      [files.font, { ...OURS, ...type('font/woff2') }],
      [files.script, { ...OURS, ...type('text/javascript; charset=utf-8') }],
      [
        styleAddress(one.versionId, '0'.repeat(16)),
        { ...MINUTE, ...type('text/css; charset=utf-8') },
      ],
      [scriptAddress('0'.repeat(16)), { ...MINUTE, ...type('text/javascript; charset=utf-8') }],
      ['/robots.txt', { ...PAGE, ...PLAIN }],
      ['/sitemap.xml', { ...PAGE, ...type('application/xml; charset=utf-8') }],
    ];
    for (const [path, own] of kept) {
      const answer = await ask(app, `https://${one.host}${path}`);
      const { etag = '', ...headers } = headersOf(answer);
      expect([answer.status, headers], path).toEqual([200, { ...ALWAYS, ...own }]);
      expect(etag, path).toMatch(/^"[0-9a-f-]+"$/);
      const init = { headers: { 'if-none-match': etag } };
      const held = await ask(app, `https://${one.host}${path}`, init);
      const { 'content-type': _type, ...rest } = { ...ALWAYS, ...own, etag };
      expect([held.status, headersOf(held)], path).toEqual([304, rest]);
    }
    const ticket = await ask(app, `https://${one.host}${ticketFor(one.versionId)}`);
    expect([ticket.status, headersOf(ticket)]).toEqual([
      200,
      { ...ALWAYS, 'cache-control': 'no-store', ...type('application/json') },
    ]);
  });

  it('a private link and all that lies below it', async () => {
    const app = everySite();
    for (const [path, own] of [
      ['', HTML],
      ['/kontakt/', HTML],
      [files.style, type('text/css; charset=utf-8')],
      [files.picture, type('image/webp')],
      [files.font, type('font/woff2')],
      [files.script, type('text/javascript; charset=utf-8')],
    ] as const) {
      // A tag that is sent changes nothing: the answer has none.
      const init = { headers: { 'if-none-match': '*' } };
      const answer = await ask(app, `https://${one.host}${link}${path}`, init);
      expect([answer.status, headersOf(answer)], path).toEqual([200, { ...PRIVATE, ...own }]);
    }
  });

  it('below a private link every answer there is says `no-store` and `noindex`', async () => {
    const { t } = site;
    /** A site of its own whose private link no longer opens, and why. */
    const closed = async (close: (made: Online) => Promise<void>): Promise<string> => {
      const made = await onlineSite(example('craftsman'), { t });
      const address = `https://${made.host}${PREVIEW_PATH}${await linkTo(t, made.versionId)}`;
      expect((await ask(everySite(), address)).status).toBe(200);
      await close(made);
      return address;
    };
    const expired = await closed(({ versionId }) =>
      tenantSql(t, 'migrator', [
        [
          `update tenant.site_previews set expires_at = now() - interval '1 second'
            where tenant_id = $1::uuid and version_id = $2::uuid`,
          [t.tenantId, versionId],
        ],
      ]),
    );
    const waiting = await closed(({ versionId }) =>
      inChange(t, (tx) => flagVersion(tx, versionId, ['fake_bank'])),
    );
    const off = await closed(({ siteId }) => setStatus(t, siteId, 'stopped'));
    const here = `https://${one.host}${link}`;
    const real = everySite();
    const cases: [name: string, url: string, status: number, method?: string][] = [
      ['the page', here, 200],
      ['a picture', `${here}${files.picture}`, 200],
      ['no page', `${here}/nothing`, 404],
      ['an expired token', expired, 404],
      ['a waiting version', waiting, 404],
      ['an off site', off, 404],
      ['no token', `https://${one.host}${PREVIEW_PATH}`, 404],
      ['a made-up token', `https://${one.host}${PREVIEW_PATH}${newPortalToken()}`, 404],
      ['an unknown host', `https://nobody.${SITES}${link}`, 404],
      ['the ticket', `${here}${ticketFor(one.versionId)}`, 404],
      ['an unknown file', `${here}/_s/nothing.js`, 404],
      ['a width no page names', `${here}/_s/i/${picture}/481.webp`, 404],
      [
        'the style of a release before',
        `${here}${styleAddress(one.versionId, '0'.repeat(16))}`,
        404,
      ],
      ['HEAD', here, 200, 'HEAD'],
      ['HEAD of no page', `${here}/nothing`, 404, 'HEAD'],
      ['POST', here, 404, 'POST'],
      ['PUT', here, 404, 'PUT'],
      ['DELETE of a file', `${here}${files.style}`, 404, 'DELETE'],
      ['written otherwise', here.replace('/_s/preview/', '/%5Fs/%70review/'), 200],
    ];
    for (const [name, url, status, method = 'GET'] of cases) {
      const answer = await ask(real, url, { method });
      expect(answer.status, name).toBe(status);
      const { 'content-type': _type, ...headers } = headersOf(answer);
      expect(headers, name).toEqual(PRIVATE);
    }

    // What the real route cannot be made to answer: an error of any kind, too many, a kept answer.
    const below = `${PREVIEW_PATH}:token/*` as `/_s/${string}`;
    const thrown = [new Error('broken'), 'broken', { broken: true }, null, undefined];
    for (const what of thrown) {
      const throwing = route(below, () => Promise.reject(what), { needs: 'open' });
      const answer = await ask(newApp([throwing]), `${here}/x`);
      expect(answer.status, String(what)).toBe(500);
      const { 'x-request-id': id, ...headers } = headersOf(answer);
      expect(id, String(what)).toBeTruthy();
      expect(headers, String(what)).toEqual({ ...PRIVATE, ...PLAIN });
    }
    const limited = newApp([
      route(below, async () => new Response('x', { headers: TENANTS }), {
        needs: 'open',
        limit: { windowSeconds: 60, max: 1 },
      }),
    ]);
    for (const status of [200, 429]) {
      const answer = await ask(limited, `${here}/x`);
      expect(answer.status).toBe(status);
      const { 'retry-after': wait, 'content-type': _type, ...headers } = headersOf(answer);
      expect([headers, wait !== undefined]).toEqual([PRIVATE, status === 429]);
    }
  });

  it('its token is in no log line, no report and no header, whatever the real route answers', async () => {
    const lines: unknown[] = [];
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, level).mockImplementation((...line) => void lines.push(line));
    }
    for (const out of [process.stdout, process.stderr]) {
      vi.spyOn(out, 'write').mockImplementation((chunk) => lines.push(chunk) > 0);
    }
    const reported: { error: Error }[] = [];
    const app = everySite(reported);
    const letter = token.search(/[A-Za-z]/);
    const rest = token.slice(letter + 1);
    const code = token.charCodeAt(letter).toString(16);
    const encoded = `${PREVIEW_PATH}${token.slice(0, letter)}%${code}${rest}`;
    const answers: [string, Response][] = [];
    const all = async (paths: readonly string[]) => {
      for (const host of [one.host, moved.host, moved.own, `nobody.${SITES}`]) {
        for (const path of paths) {
          for (const method of ['GET', 'HEAD', 'POST']) {
            answers.push([
              `${method} ${path}`,
              await ask(app, `https://${host}${path}`, { method }),
            ]);
          }
        }
      }
    };
    const below = ['', '/', '/kontakt', '/kontakt/', '/nothing', '//x', ...Object.values(files)];
    await all([link, encoded, `${link}.`, `${link}%20`].flatMap((l) => below.map((b) => l + b)));
    // Without an object store the picture is an error of ours, which is reported.
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('NODE_ENV', 'production');
    try {
      await all([`${link}${files.picture}`, `${encoded}${files.picture}`]);
    } finally {
      useLocalStore();
      vi.restoreAllMocks();
    }
    expect(new Set(answers.map(([, { status }]) => status))).toEqual(new Set([200, 404, 500]));
    for (const [name, answer] of answers) {
      expect(JSON.stringify(headersOf(answer)), name).not.toContain(rest);
      expect(answer.headers.get('referrer-policy'), name).toBe('no-referrer');
      expect(answer.headers.has('location'), name).toBe(false);
      // Found, not found or an error of ours: kept by nobody, for its address would be kept with it.
      expect(answer.headers.get('cache-control'), name).toBe('no-store');
      expect(answer.headers.has('vercel-cdn-cache-control'), name).toBe(false);
      expect(answer.headers.get('x-robots-tag'), name).toBe('noindex, nofollow');
      if (answer.status !== 200) expect(await answer.text(), name).not.toContain(rest);
    }
    expect(reported.map(({ error }) => error.message)).toEqual(
      Array(4).fill('site pictures: store_missing'),
    );
    const told = reported.flatMap(({ error }) =>
      Object.getOwnPropertyNames(error).map((key) => Reflect.get(error, key)),
    );
    expect(JSON.stringify([lines, told])).not.toContain(rest);
  });
});

describe('the pieces', () => {
  it('a part adds one source to one directive, on the pages that hold it only', () => {
    expect(PART_SOURCES).toEqual({});
    expect(contentPolicy()).toBe(CSP);
    expect(contentPolicy(['hero', '__proto__', 'constructor'])).toBe(CSP);
    const sources = {
      shop: { directive: 'form-action', source: 'https://pay.example.test' },
      chat: { directive: 'connect-src', source: 'https://api.example.test' },
    } as const;
    expect(contentPolicy(['hero'], sources)).toBe(CSP);
    expect(contentPolicy(['shop', 'hero', 'shop'], sources)).toBe(
      CSP.replace("form-action 'self'", "form-action 'self' https://pay.example.test"),
    );
    expect(contentPolicy(['shop', 'chat'], sources)).toBe(
      CSP.replace("form-action 'self'", "form-action 'self' https://pay.example.test").replace(
        "connect-src 'self'",
        "connect-src 'self' https://api.example.test",
      ),
    );
  });

  it('`notFound(false)` is kept by nobody; a kept answer without a word for browsers asks again', () => {
    expect(notFound(false).headers.get('cache-control')).toBe('no-store');
    expect(notFound(false).headers.has('vercel-cdn-cache-control')).toBe(false);
    expect(plainAnswer(503).headers.get('cache-control')).toBe('no-store');
    const kept = new Response('x', { headers: { 'vercel-cdn-cache-control': 'max-age=60' } });
    const sealed = sealAnswer(kept, { hostname: site.host, secretAddress: false });
    expect(sealed.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
    expect(holdsAlready(new Request('https://a.example.test/'), '"a"')).toBe(false);
  });

  it('without SITES_DOMAIN no host is ours', () => {
    vi.stubEnv('SITES_DOMAIN', '');
    try {
      const sealed = sealAnswer(new Response('x'), { hostname: site.host, secretAddress: false });
      expect(sealed.headers.get('strict-transport-security')).toBe('max-age=2592000');
    } finally {
      vi.stubEnv('SITES_DOMAIN', SITES);
    }
  });
});

describe('the token of a private link', () => {
  const token = newPortalToken();
  /** A made-up route where S08a2 puts the real one: it fails with the address in its error. */
  const failing = route(
    `${PREVIEW_PATH}:token/*` as `/_s/${string}`,
    async (request, _site, params) => {
      const cause = new Error(`cause ${request.url}`);
      const error = new TypeError(`cannot show ${request.url} (${params.token})`, { cause });
      throw Object.assign(error, { url: request.url });
    },
    { needs: 'open' },
  );
  const opening = route(
    `${PREVIEW_PATH}:token` as `/_s/${string}`,
    async () => new Response('<p>private</p>', { headers: HTML }),
    { needs: 'open' },
  );
  const address = `${PREVIEW_PATH}${token}`;

  it('is in no log line, no report and no header, whatever is answered', async () => {
    const lines: unknown[] = [];
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, level).mockImplementation((...line) => void lines.push(line));
    }
    const written: unknown[] = [];
    for (const out of [process.stdout, process.stderr]) {
      vi.spyOn(out, 'write').mockImplementation((chunk) => {
        written.push(chunk);
        return true;
      });
    }
    const reported: { error: Error }[] = [];
    const app = newApp([opening, failing], reported);
    const answers: [string, Response][] = [];
    for (const host of [site.host, moved.host, moved.own, `nobody.${SITES}`]) {
      for (const path of [address, `${address}/`, `${address}/legal?a=b`, `/_S/preview/${token}`]) {
        for (const method of ['GET', 'HEAD', 'POST']) {
          answers.push([`${method} ${path}`, await ask(app, `https://${host}${path}`, { method })]);
        }
      }
      // The same address, written otherwise.
      const other = `https://${host}/%5Fs/preview/${token}/legal`;
      answers.push(['encoded', await ask(app, other)]);
    }
    vi.restoreAllMocks();
    expect(new Set(answers.map(([, { status }]) => status))).toEqual(new Set([200, 404, 500]));
    for (const [name, answer] of answers) {
      expect(JSON.stringify(headersOf(answer)), name).not.toContain(token);
      if (answer.status !== 200) expect(await answer.text(), name).not.toContain(token);
    }
    expect(JSON.stringify([lines, written])).not.toContain(token);
    expect(reported.length).toBeGreaterThan(0);
    for (const { error } of reported) {
      expect(error.name).toBe('TypeError');
      expect(error.message).toMatch(/^cannot show https:\/\/\S+\/preview\/\.\.\.\S* \(\.\.\.\)$/);
      expect(error.stack).toContain('headers.test.ts');
      expect(error.cause).toBeUndefined();
      const all = Object.getOwnPropertyNames(error).map((key) => Reflect.get(error, key));
      expect(JSON.stringify(all)).not.toContain(token);
    }
  });

  it('is cut from an error of another address too, however it is written there', async () => {
    const words = [`GET ${address}/legal`, `next=${encodeURIComponent(`${address}/legal`)}`];
    const reported: { error: Error }[] = [];
    const app = newApp(
      [route('/_s/broken', () => Promise.reject(new Error(words.join(' and '))))],
      reported,
    );
    await ask(app, `https://${site.host}/_s/broken`);
    expect(reported[0]?.error.message).toBe(
      'GET /_s/preview/.../legal and next=%2F_s%2Fpreview%2F...',
    );
    expect(reported[0]?.error.stack).not.toContain(token);
  });

  it('is cut when it was sent in other letters, or with what a mail program left on it', async () => {
    // Its first letter written as `%41`; what follows it is still nearly all of the token.
    const letter = token.search(/[A-Za-z]/);
    const rest = token.slice(letter + 1);
    const inOther = `${token.slice(0, letter)}%${token.charCodeAt(letter).toString(16)}${rest}`;
    const reported: { error: Error }[] = [];
    const app = newApp([failing], reported);
    const paths = [
      ...['/%5Fs/preview', '/_s/%70review', '/_s/preview'].map((start) => `${start}/${inOther}`),
      ...['.', ')', '%20', '%2F', token].map((end) => `${address}${end}`),
      `${PREVIEW_PATH}%3C${token}%3E`,
    ];
    for (const path of paths) {
      reported.length = 0;
      expect((await ask(app, `https://${site.host}${path}/legal`)).status, path).toBe(500);
      const told = `${reported[0]?.error.message} ${reported[0]?.error.stack}`;
      expect(told).toContain('cannot show');
      expect(told, path).not.toContain(rest);
    }
  });

  it('is not in what the default reporter sends', async () => {
    vi.stubEnv('SENTRY_DSN', 'https://key@reports.example.test/1');
    const sent: string[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      sent.push(init.body);
      return new Response();
    });
    try {
      const app = createSiteApp({ routes: [failing], now: stillClock().now });
      expect((await ask(app, `https://${site.host}${address}/legal`)).status).toBe(500);
      await vi.waitFor(() => expect(sent).toHaveLength(1));
    } finally {
      vi.unstubAllGlobals();
      vi.stubEnv('SENTRY_DSN', '');
    }
    expect(sent[0]).toContain('cannot show');
    expect(sent[0]).toContain('headers.test.ts');
    expect(sent[0]).not.toContain(token);
  });

  it('its address is never named to another page, one of the same site included', async () => {
    const app = newApp([opening, failing]);
    for (const [path, status] of [
      [address, 200],
      [`${address}/legal`, 500],
      [`${PREVIEW_PATH}x/`, 500],
    ] as const) {
      const answer = await ask(app, `https://${site.host}${path}`);
      expect([answer.status, answer.headers.get('referrer-policy')], path).toEqual([
        status,
        'no-referrer',
      ]);
    }
    const gone = await ask(app, `https://nobody.${SITES}${address}`);
    expect([gone.status, gone.headers.get('referrer-policy')]).toEqual([404, 'no-referrer']);
  });
});

describe('cookies', () => {
  it('no answer of the app sets one, and one that is sent changes nothing', async () => {
    const app = newApp();
    for (const path of ['/', '/legal', '/legal/', '/nothing', '/_s/nothing']) {
      const url = `https://${site.host}${path}`;
      const plain = await ask(app, url);
      const sent = await ask(app, url, {
        headers: {
          cookie: '__Host-vs_v=1; erp_portal=2',
          'accept-language': 'sv',
          'user-agent': 'x',
        },
      });
      expect(plain.headers.getSetCookie()).toEqual([]);
      expect([sent.status, headersOf(sent), await sent.text()], path).toEqual([
        plain.status,
        headersOf(plain),
        await plain.text(),
      ]);
    }
  });
});
