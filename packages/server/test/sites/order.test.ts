// The one order (TWS1S08a1, packages/server/src/sites/app.ts and serve.ts; autobuild/SPEC.md
// Q45.106, Q45.116): the routes of the app are listed, and each one and a page are asked with every
// "off" there is. Whoever adds a route to the app adds it to `ROUTES` here: a route of the app that
// is not in the list is a red test. The routes every site has (TWS1S08a2, routes.ts) are in it with
// files and a door of the test, and are the ones of `BASE_SITE_ROUTES`. The switch belongs to every tenant and other files run at the
// same time, so it is never changed: `platformApi` is wrapped, and its answer replaced.
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { siteCss } from '@erp/site';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  contentHash,
  pictureAddress,
  scriptAddress,
  styleAddress,
} from '../../src/sites/addresses.ts';
import { createSiteApp, type SiteAppDeps } from '../../src/sites/app.ts';
import { PREVIEW_PATH } from '../../src/sites/preview.ts';
import { reportRoutes } from '../../src/sites/report.ts';
import { BASE_SITE_ROUTES, siteRoutes } from '../../src/sites/routes.ts';
import type { LiveSite, OpenSite, SiteRoute } from '../../src/sites/serve.ts';
import { passEveryLook } from '../../src/sites/stand-in.ts';
import { setRiskCheck } from '../../src/sites/store.ts';
import { useLocalStore } from '../files/support.ts';
import { countStatements } from '../support/statements.ts';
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
  stillClock,
  ticketFor,
  withPicture,
} from './serve-support.ts';
import {
  chooseUnpaid,
  decisionStatement,
  platformSql,
  removeSiteNames,
  removeUnpaidChoices,
  setFeatures,
  setOverdue,
  setStatus,
  setTenantStatus,
  tenantSql,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const db = vi.hoisted(() => ({ switchedOff: false, down: false }));
vi.mock('@erp/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/db')>();
  return {
    ...original,
    platformApi: (...args: Parameters<typeof original.platformApi>) => {
      const api = original.platformApi(...args);
      return {
        ...api,
        site_switch: async () => {
          if (db.down) throw new Error('no answer');
          const got = await api.site_switch();
          return db.switchedOff ? { ...got, on: false } : got;
        },
      };
    },
  };
});

const PART = `sites.made${newId().slice(-6)}`;
const seen: { path: string; site: LiveSite | OpenSite; params: Record<string, string> }[] = [];
const madeUp = (route: Omit<SiteRoute, 'handle'>): SiteRoute => ({
  ...route,
  async handle(_request, site, params) {
    seen.push({ path: route.path, site, params });
    return new Response('made up');
  },
});

/** What the addresses of the real routes name; set once the site is there. */
const names = { picture: '', token: '', style: '' };
const REAL: Readonly<Record<string, () => string>> = {
  '/_s/style/:file': () => styleAddress(site.versionId, names.style),
  '/_s/style/fonts/:file': () => '/_s/style/fonts/manrope-wght.woff2',
  '/_s/script/:file': () => scriptAddress(contentHash('script()')),
  '/_s/i/:id/:file': () => pictureAddress(names.picture, 480),
  '/_s/ticket': () => ticketFor(site.versionId),
  '/_s/preview/:token/*': () => `${PREVIEW_PATH}${names.token}/kontakt`,
};

/** What is sent to report a site: the question is answered, for no ticket is sent yet. */
const reportForm = (): RequestInit => ({
  headers: { origin: `https://${site.host}` },
  body: new URLSearchParams({
    ...{ reason: 'fraud', text: 'A made-up report' },
    ...{ _version: site.versionId, _page: 'home', _section: 'report' },
  }),
});

/** Every route of the app, with an address it answers. */
const ROUTES: readonly {
  route: SiteRoute;
  address: string;
  real?: true;
  /** One of ours that is no route of `BASE_SITE_ROUTES`. */
  added?: true;
  init?: () => RequestInit;
}[] = [
  {
    route: madeUp({ method: 'GET', path: '/_s/made/:id', needs: 'live', feature: null }),
    address: '/_s/made/seven',
  },
  {
    route: madeUp({ method: 'POST', path: '/_s/send', needs: 'live', feature: PART }),
    address: '/_s/send',
  },
  {
    route: madeUp({ method: 'GET', path: '/_s/look/*', needs: 'open', feature: null }),
    address: '/_s/look/at/this',
  },
  ...siteRoutes({ assets: () => madeAssets(), door: openDoorDeps() }).map((route) => ({
    route,
    real: true as const,
    get address() {
      return REAL[route.path]?.() ?? '';
    },
  })),
  // Asked for the version with a private link, as a site that is not online can be reported.
  ...reportRoutes({ env: { SITES_SIGNING_KEY: 'k'.repeat(43) } as never }).map((route) => ({
    route,
    added: true as const,
    get address() {
      return `/_s/report?lang=sv&version=${site.versionId}`;
    },
    ...(route.method === 'POST' && { init: reportForm }),
  })),
];
const PAGE = { route: null, address: '/kontakt' };
/** What passes the order as a page does. */
const PAGES = [
  PAGE,
  { route: null, address: '/robots.txt' },
  { route: null, address: '/sitemap.xml' },
];
const newApp = (over: Partial<SiteAppDeps> = {}) =>
  createSiteApp({ routes: ROUTES.map(({ route }) => route), now: stillClock().now, ...over });

let site: Online;
// A private link is made after the look.
beforeAll(passEveryLook);
afterAll(() => setRiskCheck(null));
beforeAll(async () => {
  useLocalStore();
  const t = await createTestTenant();
  await setFeatures(t.tenantId, { 'sites.core': true, 'sites.domains': true });
  const siteId = newId();
  // The picture first: a version cannot be changed, and its preview shows only what it names.
  names.picture = newId();
  const doc = withPicture(names.picture);
  site = await onlineSite(doc, { t, siteId });
  await addPicture(t, siteId, 'order', [480], names.picture);
  names.style = contentHash(siteCss(doc.design));
  names.token = await linkTo(t, site.versionId);
  await setFeatures(site.t.tenantId, { [PART]: true });
});
beforeEach(() => {
  seen.length = 0;
});
afterAll(async () => {
  await removeSiteNames();
  await removeUnpaidChoices();
  await purgeTenant(site.t.tenantId);
  await platformSql('delete from platform.features where key = $1', [PART]);
});

const asks = (
  app: ReturnType<typeof newApp>,
  host: string,
  one: (typeof ROUTES)[number] | typeof PAGE,
) =>
  ask(app, `https://${host}${one.address}`, {
    method: one.route?.method ?? 'GET',
    ...('init' in one ? one.init?.() : {}),
  });

/**
 * The plain 404, the same whatever the reason: its bytes, its status and every header. `name` holds
 * the address: a private link's holds its token, so what is answered there is kept by nobody.
 */
async function isPlain404(answer: Response, name: string): Promise<void> {
  const secret = name.includes(PREVIEW_PATH);
  expect(answer.status, name).toBe(404);
  expect(await answer.text(), name).toBe('404');
  const headers = headersOf(answer);
  expect(headers['vercel-cdn-cache-control'], name).toBe(secret ? undefined : 'max-age=60');
  expect(headers['cache-control'], name).toBe(
    secret ? 'no-store' : 'public, max-age=0, must-revalidate',
  );
  expect(headers['x-robots-tag'], name).toBe(secret ? 'noindex, nofollow' : undefined);
  expect(Object.keys(headers).sort(), name).toEqual([
    'cache-control',
    'content-security-policy',
    'content-type',
    'permissions-policy',
    'referrer-policy',
    'strict-transport-security',
    ...(secret ? [] : ['vercel-cdn-cache-control']),
    'x-content-type-options',
    ...(secret ? ['x-robots-tag'] : []),
  ]);
}

describe('the routes of the app', () => {
  it('are the ones of the list, and beside them only the stages and the pages', () => {
    const own = ROUTES.map(({ route }) => `${route.method} ${route.path}`);
    const all = newApp().routes.map((r) => `${r.method} ${r.path}`);
    // The headers and the end, what is left of `/_s/`, the search engines', the pages.
    const rest = ['ALL /*', 'ALL /_s/*', 'GET /robots.txt', 'GET /sitemap.xml', 'GET /*', 'ALL /*'];
    expect(all.sort()).toEqual([...own, ...rest].sort());
  });

  it('that every site has are in the list, each with what it needs of the order', () => {
    const listed = ROUTES.filter(({ real }) => real).map(({ route }) => route);
    const said = ({ method, path, needs, feature, limit }: SiteRoute) => ({
      method,
      path,
      needs,
      feature,
      limit,
    });
    expect(BASE_SITE_ROUTES.map(said)).toEqual(listed.map(said));
    expect(BASE_SITE_ROUTES.map(({ path }) => path).sort()).toEqual(Object.keys(REAL).sort());
    // Only a private preview is shown of a site visitors do not see.
    const open = BASE_SITE_ROUTES.filter(({ needs }) => needs === 'open');
    expect(open.map(({ path }) => path)).toEqual(['/_s/preview/:token/*']);
  });

  it('answer when nothing is off, with the site of the host and what the path holds', async () => {
    const app = newApp();
    for (const one of ROUTES) {
      const answer = await asks(app, site.host, one);
      const text = await answer.text();
      expect(answer.status, one.address).toBe(200);
      if (one.real || one.added) continue;
      expect(text, one.address).toBe('made up');
      expect(seen.at(-1), one.address).toMatchObject({
        path: one.route.path,
        site: { tenantId: site.t.tenantId, siteId: site.siteId, host: site.host },
      });
    }
    expect(seen[0]?.params).toEqual({ id: 'seven' });
    expect(seen[0]?.site).toMatchObject({ status: 'live', versionId: site.versionId });
    for (const page of PAGES) {
      expect((await asks(app, site.host, page)).status, page.address).toBe(200);
    }
  });

  it('given twice, or beside `/_s/`, are a TypeError when the app starts', () => {
    const route = ROUTES[0]?.route as SiteRoute;
    expect(() => createSiteApp({ routes: [route, route] })).toThrow(TypeError);
    const beside = { ...route, path: '/made' as '/_s/made' };
    expect(() => createSiteApp({ routes: [beside] })).toThrow(TypeError);
  });

  it('added to the finished app past its type are never reached', async () => {
    const app = newApp();
    const open = app as unknown as { get(path: string, handler: () => Response): void };
    open.get('/_s/late', () => new Response('late'));
    open.get('/late', () => new Response('late'));
    for (const path of ['/_s/late', '/late']) {
      await isPlain404(await ask(app, `https://${site.host}${path}`), path);
    }
  });
});

describe('every "off" is the same plain 404', () => {
  const t = () => site.t;
  /** `previews`: a private preview is still shown then. */
  const OFFS: readonly {
    why: string;
    previews: boolean;
    off(): Promise<unknown>;
    on(): Promise<unknown>;
  }[] = [
    {
      why: 'the switch for every site',
      previews: false,
      off: async () => {
        db.switchedOff = true;
      },
      on: async () => {
        db.switchedOff = false;
      },
    },
    {
      why: 'the feature',
      previews: false,
      off: () => setFeatures(t().tenantId, { 'sites.core': false }),
      on: () => setFeatures(t().tenantId, { 'sites.core': true }),
    },
    {
      why: 'shut',
      previews: false,
      off: () => setOverdue(t().tenantId, 31),
      on: () => setOverdue(t().tenantId, null),
    },
    {
      why: 'restricted, when staff chose so',
      previews: false,
      off: async () => {
        await chooseUnpaid(t().tenantId, 'until_restricted');
        await setOverdue(t().tenantId, 15);
      },
      on: async () => {
        await setOverdue(t().tenantId, null);
        await chooseUnpaid(t().tenantId, undefined);
      },
    },
    {
      why: 'closed, though staff keep the sites of who does not pay',
      previews: false,
      off: async () => {
        await chooseUnpaid(t().tenantId, 'keep');
        await setOverdue(t().tenantId, 31);
        await setTenantStatus(t().tenantId, 'closed');
      },
      on: async () => {
        await setTenantStatus(t().tenantId, 'active');
        await setOverdue(t().tenantId, null);
        await chooseUnpaid(t().tenantId, undefined);
      },
    },
    {
      why: 'closed',
      previews: false,
      off: () => setTenantStatus(t().tenantId, 'closed'),
      on: () => setTenantStatus(t().tenantId, 'active'),
    },
    {
      why: 'stopped',
      previews: false,
      off: () => setStatus(t(), site.siteId, 'stopped'),
      on: () => setStatus(t(), site.siteId, 'live'),
    },
    {
      why: 'paused',
      previews: true,
      off: () => setStatus(t(), site.siteId, 'paused'),
      on: () => setStatus(t(), site.siteId, 'live'),
    },
    {
      why: 'new',
      previews: true,
      off: () => setStatus(t(), site.siteId, 'new'),
      on: () => setStatus(t(), site.siteId, 'live'),
    },
    {
      why: 'no version with a yes',
      previews: true,
      off: () =>
        tenantSql(t(), 'migrator', [
          decisionStatement(t().tenantId, site.siteId, site.versionId, newId(), 'withdrawn'),
        ]),
      on: () =>
        tenantSql(t(), 'migrator', [
          [
            `delete from tenant.site_approvals where tenant_id = $1::uuid and decision = 'withdrawn'`,
            [t().tenantId],
          ],
        ]),
    },
  ];

  it.each(OFFS)('$why: each route, `HEAD` and a page', async ({ off, on, previews }) => {
    try {
      await off();
      const app = newApp();
      for (const one of [...ROUTES, ...PAGES]) {
        const answer = await asks(app, site.host, one);
        if (previews && one.route?.needs === 'open') {
          expect(answer.status, one.address).toBe(200);
          continue;
        }
        await isPlain404(answer, one.address);
      }
      for (const { address } of [...ROUTES.filter((one) => one.route.needs === 'live'), ...PAGES]) {
        const head = await ask(app, `https://${site.host}${address}`, { method: 'HEAD' });
        expect([head.status, await head.text()], address).toEqual([404, '']);
      }
      // No route saw a request that was refused.
      expect(seen.map(({ path }) => path)).toEqual(previews ? ['/_s/look/*'] : []);
    } finally {
      await on();
    }
    expect((await asks(newApp(), site.host, PAGE)).status).toBe(200);
  });

  it("a part's own key: its route, and no other", async () => {
    await setFeatures(site.t.tenantId, { [PART]: false });
    try {
      const app = newApp();
      for (const one of ROUTES) {
        const answer = await asks(app, site.host, one);
        if (one.route.feature === PART) await isPlain404(answer, one.address);
        else expect(answer.status, one.address).toBe(200);
      }
      expect(seen.map(({ path }) => path)).toEqual(['/_s/made/:id', '/_s/look/*']);
    } finally {
      await setFeatures(site.t.tenantId, { [PART]: true });
    }
  });

  it('a host nobody has, an unknown path and another method', async () => {
    const app = newApp();
    for (const one of [...ROUTES, ...PAGES]) {
      await isPlain404(await asks(app, `nobody.${site.host}`, one), one.address);
      const other = one.route?.method === 'POST' ? 'GET' : 'POST';
      for (const method of [other, 'PUT', 'DELETE', 'OPTIONS', 'PATCH']) {
        // The form of a report lies at the address it is sent to.
        if (ROUTES.some((o) => o.address === one.address && o.route.method === method)) continue;
        const answer = await ask(app, `https://${site.host}${one.address}`, { method });
        await isPlain404(answer, `${method} ${one.address}`);
      }
    }
    for (const path of ['/_s', '/_s/', '/_s/nothing', '/_s/made', '/_S/made/seven', '/nothing']) {
      await isPlain404(await ask(app, `https://${site.host}${path}`), path);
    }
    expect(seen).toEqual([]);
  });

  it('only the hostname decides: a port, a dot and capitals change nothing, sent names either', async () => {
    const app = newApp();
    for (const host of [`${site.host}:8443`, `${site.host}.`, site.host.toUpperCase()]) {
      expect((await asks(app, host, PAGE)).status, host).toBe(200);
    }
    const sent = {
      host: site.host,
      forwarded: `host=${site.host}`,
      'x-forwarded-host': site.host,
      'x-tenant': site.t.tenantId,
      'x-original-url': PAGE.address,
    };
    const other = `https://nobody.${site.host}${PAGE.address}?__tenant=${site.t.tenantId}`;
    await isPlain404(await ask(app, other, { headers: sent }), 'sent names');
  });
});

/** The languages of the document, and the sentence of the catalog in each. */
const LANGUAGES = example('craftsman').languages;
const CLOSED = {
  sv: 'Formuläret tar inte emot några meddelanden just nu.',
  en: 'This form takes no messages at the moment.',
};

describe('after access is shut, when staff keep the site online', () => {
  const t = () => site.t.tenantId;
  const post = (over: Partial<SiteRoute>): SiteRoute =>
    madeUp({ method: 'POST', path: '/_s/send', needs: 'live', feature: null, ...over });
  /** Sends the same to an app in the stage that so many days without a payment lead to. */
  async function inStage<T>(days: number, then: () => Promise<T>): Promise<T> {
    await setOverdue(t(), days);
    return then();
  }
  beforeAll(() => chooseUnpaid(t(), 'keep'));
  afterAll(async () => {
    await setOverdue(t(), null);
    await chooseUnpaid(t(), undefined);
  });

  it('every `GET`, and its `HEAD`, answers as in `restricted`', async () => {
    const gets = [...ROUTES.filter(({ route }) => route.method === 'GET'), ...PAGES];
    const all = async () => {
      const app = newApp();
      const answers: unknown[] = [];
      for (const { address } of gets) {
        for (const method of ['GET', 'HEAD']) {
          const answer = await ask(app, `https://${site.host}${address}`, { method });
          expect(answer.status, `${method} ${address}`).toBe(200);
          const text = await answer.text();
          // A ticket is another one each time.
          const said = address.startsWith('/_s/ticket') ? text.length : text;
          answers.push([method, address, headersOf(answer), said]);
        }
      }
      return answers;
    };
    const restricted = await inStage(15, all);
    expect(restricted).toHaveLength(gets.length * 2);
    expect(await inStage(31, all)).toEqual(restricted);
    expect(seen.at(-1)?.site.mode).toBe('pages');
  });

  it('a `POST` is refused, whatever it needs, and its route sees nothing; one that goes on is called', async () => {
    const routes = [
      post({ path: '/_s/send', feature: PART }),
      post({ path: '/_s/look-send', needs: 'open' }),
      post({ path: '/_s/limited', limit: { windowSeconds: 60, max: 1 } }),
      post({ path: '/_s/end', goesOn: true }),
      post({ path: '/_s/end-limited', goesOn: true, limit: { windowSeconds: 60, max: 1 } }),
    ];
    const send = (app: ReturnType<typeof newApp>, path: string) =>
      ask(app, `https://${site.host}${path}`, { method: 'POST', body: 'name=Alva' });

    await inStage(31, async () => {
      const app = newApp({ routes });
      // Asked twice: what is refused is not counted, and no answer is kept.
      for (const path of ['/_s/send', '/_s/look-send', '/_s/limited', '/_s/limited']) {
        const answer = await send(app, path);
        expect([answer.status, await answer.json()], path).toEqual([
          403,
          { code: 'site_presentation_only' },
        ]);
        const headers = headersOf(answer);
        expect(headers['cache-control'], path).toBe('no-store');
        expect(headers['vercel-cdn-cache-control'], path).toBeUndefined();
        expect(headers['content-type'], path).toBe('application/json');
        expect(headers['x-content-type-options'], path).toBe('nosniff');
      }
      expect(seen).toEqual([]);
      const statuses: number[] = [];
      for (const path of ['/_s/end', '/_s/end-limited', '/_s/end-limited']) {
        statuses.push((await send(app, path)).status);
      }
      expect(statuses).toEqual([200, 200, 429]);
      expect(seen.map(({ path, site: { mode } }) => [path, mode])).toEqual([
        ['/_s/end', 'pages'],
        ['/_s/end-limited', 'pages'],
      ]);
      // The part's own key is asked first, for both kinds.
      await setFeatures(t(), { [PART]: false });
      try {
        const off = newApp({
          routes: [...routes, post({ path: '/_s/gone', feature: PART, goesOn: true })],
        });
        for (const path of ['/_s/send', '/_s/gone']) await isPlain404(await send(off, path), path);
      } finally {
        await setFeatures(t(), { [PART]: true });
      }
    });

    seen.length = 0;
    await inStage(15, async () => {
      const app = newApp({ routes });
      for (const { path } of routes) expect((await send(app, path)).status, path).toBe(200);
      expect(seen.map(({ path, site: { mode } }) => [path, mode])).toEqual(
        routes.map(({ path }) => [path, 'presentation']),
      );
    });
  });

  describe('who is refused', () => {
    const SENT = 'name=zqname&message=zqmessage';
    const BROWSER = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
    const LIMIT = { windowSeconds: 60, max: 1 };
    const refuse = (
      app: ReturnType<typeof newApp>,
      accept: string | null,
      { path = '/_s/send', from = '/zqpage' }: { path?: string; from?: string } = {},
    ) =>
      ask(app, `https://${site.host}${path}?zqquery=1`, {
        method: 'POST',
        headers: {
          ...(accept === null ? {} : { accept }),
          referer: `https://${site.host}${from}?utm_source=zqcampaign`,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: SENT,
      });
    const routes = [
      post({ limit: LIMIT }),
      post({ path: '/_s/look-send', needs: 'open' }),
      post({ path: '/_s/off', feature: 'sites.nobody_has_this' }),
    ];

    it('the script, and whoever does not ask for a page, reads the JSON, byte for byte', async () => {
      await inStage(31, async () => {
        const app = newApp({ routes });
        const asked = [
          'application/json',
          'Application/JSON; q=1',
          `application/json, ${BROWSER}`,
          '*/*',
          'text/html-not',
          '',
          null,
        ];
        for (const accept of asked) {
          const answer = await refuse(app, accept);
          expect([answer.status, await answer.text()], String(accept)).toEqual([
            403,
            '{"code":"site_presentation_only"}',
          ]);
          expect(headersOf(answer), String(accept)).toEqual({
            'cache-control': 'no-store',
            'content-security-policy': expect.stringContaining("default-src 'none'"),
            'content-type': 'application/json',
            'permissions-policy': 'camera=(), microphone=(), geolocation=()',
            'referrer-policy': 'strict-origin-when-cross-origin',
            'strict-transport-security': expect.stringContaining('max-age='),
            'x-content-type-options': 'nosniff',
          });
        }
      });
      expect(seen).toEqual([]);
    });

    it('a browser without script reads a page of the site, which says neither why nor what was sent', async () => {
      await inStage(31, async () => {
        const app = newApp({ routes });
        const pages: string[] = [];
        // Twice: it stands before the limit of the route, which allows one.
        for (const from of ['/zqpage', '/zqpage']) {
          const answer = await refuse(app, BROWSER, { from });
          expect(answer.status).toBe(403);
          const headers = headersOf(answer);
          expect(headers).toEqual({
            'cache-control': 'no-store',
            'content-security-policy': expect.stringContaining("form-action 'self'"),
            'content-type': 'text/html; charset=utf-8',
            'permissions-policy': 'camera=(), microphone=(), geolocation=()',
            'referrer-policy': 'strict-origin-when-cross-origin',
            'strict-transport-security': expect.stringContaining('max-age='),
            'x-content-type-options': 'nosniff',
            'x-robots-tag': 'noindex, nofollow',
          });
          expect(JSON.stringify(headers)).not.toContain('zq');
          pages.push(await answer.text());
        }
        const [page = ''] = pages;
        expect(pages[1]).toBe(page);
        expect(page).toContain(`<html lang="${LANGUAGES[0]}"`);
        expect(page).toContain(CLOSED[LANGUAGES[0] as keyof typeof CLOSED]);
        // The frame, one `h1`, and the way back to the site.
        expect(page).toContain('class="site-footer"');
        expect(page.match(/<h1>/g)).toHaveLength(1);
        expect(page).toContain(`<a class="back" href="https://${site.host}/"`);
        expect(page).not.toMatch(/<form|<input|<textarea|<button/);
        expect(page).not.toMatch(/zq|presentation|pay|betal|zahl/i);
      });
      expect(seen).toEqual([]);
    });

    it('the page is in the language it was sent from, and made once: later ones ask nothing of a database', async () => {
      await inStage(31, async () => {
        const app = newApp({ routes });
        const other = LANGUAGES[1] as keyof typeof CLOSED;
        const from = `/${other}/kontakt`;
        const first = await (await refuse(app, BROWSER, { from })).text();
        expect(first).toContain(`<html lang="${other}"`);
        expect(first).toContain(CLOSED[other]);
        const statements = await countStatements(async () => {
          for (let i = 0; i < 20; i += 1) {
            expect(await (await refuse(app, BROWSER, { from })).text()).toBe(first);
          }
        });
        expect(statements).toBe(0);
      });
    });

    it('a route without a version to draw answers the status alone; one that is off stays the 404', async () => {
      await inStage(31, async () => {
        const app = newApp({ routes });
        const open = await refuse(app, BROWSER, { path: '/_s/look-send' });
        expect([open.status, await open.text()]).toEqual([403, '403']);
        expect(open.headers.get('cache-control')).toBe('no-store');
        await isPlain404(await refuse(app, BROWSER, { path: '/_s/off' }), '/_s/off');
      });
    });
  });

  it('no route every site has takes a `POST`, and none is let through', () => {
    for (const { method, path, goesOn } of BASE_SITE_ROUTES) {
      expect([method, goesOn], path).toEqual(['GET', undefined]);
    }
  });
});

describe('an error is never an "off"', () => {
  it('a database that does not answer: a 5xx nobody keeps, for a page and each route', async () => {
    const reported: string[] = [];
    const app = newApp({ reportError: (error) => void reported.push(String(error)) });
    db.down = true;
    try {
      for (const one of [...ROUTES, ...PAGES]) {
        const answer = await asks(app, site.host, one);
        expect([answer.status, await answer.text()], one.address).toEqual([500, '500']);
        expect(answer.headers.get('cache-control')).toBe('no-store');
        expect(answer.headers.has('vercel-cdn-cache-control')).toBe(false);
      }
    } finally {
      db.down = false;
    }
    expect(reported).toEqual(Array(ROUTES.length + PAGES.length).fill('Error: no answer'));
    expect(seen).toEqual([]);
    // Not kept: the next one is answered.
    expect((await asks(app, site.host, PAGE)).status).toBe(200);
  });

  it('a route that throws, whatever it throws', async () => {
    const reported: unknown[] = [];
    for (const thrown of [new Error('broken'), 'a word', undefined]) {
      const app = createSiteApp({
        routes: [
          {
            method: 'GET',
            path: '/_s/broken',
            needs: 'live',
            feature: null,
            handle: () => Promise.reject(thrown),
          },
        ],
        reportError: (error) => void reported.push(error),
      });
      const answer = await ask(app, `https://${site.host}/_s/broken`);
      expect([answer.status, await answer.text()]).toEqual([500, '500']);
      expect(answer.headers.get('cache-control')).toBe('no-store');
    }
    expect(reported.map(String)).toEqual(['Error: broken', 'Error: a word', 'Error: undefined']);
  });
});

describe('the limit of a route', () => {
  it('counts one address at one host, after the order, and answers 429', async () => {
    const other = await onlineSite(example('consultancy'), { t: site.t });
    const limited = { ...ROUTES[0]?.route, limit: { windowSeconds: 60, max: 2 } } as SiteRoute;
    const { clock, now } = stillClock(6_000_000);
    const app = createSiteApp({ routes: [limited], now });
    const from = async (address: string | null, host = site.host) => {
      const headers: Record<string, string> = address ? { 'x-forwarded-for': address } : {};
      return (await ask(app, `https://${host}/_s/made/one`, { headers })).status;
    };
    expect([await from('192.0.2.1'), await from('192.0.2.1'), await from('192.0.2.1')]).toEqual([
      200, 200, 429,
    ]);
    // A forged entry in front does not make another address; one that is none counts as one.
    expect(await from('198.51.100.7, 192.0.2.1')).toBe(429);
    expect([await from('192.0.2.2'), await from('192.0.2.1', other.host)]).toEqual([200, 200]);
    expect([await from(null), await from(null), await from(null)]).toEqual([200, 200, 429]);
    expect(await from('192.0.2.1', `nobody.${site.host}`)).toBe(404);
    clock.now += 60_000;
    const refused = await ask(app, `https://${site.host}/_s/made/one`);
    expect(refused.status).toBe(200);
    expect(seen).toHaveLength(7);
  });
});
