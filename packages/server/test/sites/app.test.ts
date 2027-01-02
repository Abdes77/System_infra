// The pages of the site app (TWS1S08a1, packages/server/src/sites/app.ts, pages.ts, addresses.ts;
// autobuild/SPEC.md Q45.106, Q45.115, Q45.116): the three example sites in every language, page by
// page; where an address is sent on to; a part switched off and on again; what loaders add, and what
// happens without them; `restricted`; `HEAD`; another version for one visitor. `renderPage` is
// watched, never replaced. Loaders and the picker stay registered, so this file runs in a module
// context of its own. Tenants of this file only.
import { readFileSync } from 'node:fs';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { PARTS, renderConsentPage, renderPage, type SiteDoc, type SiteSection } from '@erp/site';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { findPage, pagePath, siteBase, siteOrigin } from '../../src/sites/addresses.ts';
import { createSiteApp } from '../../src/sites/app.ts';
import { DOOR_FIELDS } from '../../src/sites/door/index.ts';
import { registerSiteLoader } from '../../src/sites/loaders.ts';
import { SITE_LOADER_WAIT_MS, type SitePart } from '../../src/sites/pages.ts';
import { setVersionPicker } from '../../src/sites/pick.ts';
import { siteRoutes } from '../../src/sites/routes.ts';
import type { LiveSite } from '../../src/sites/serve.ts';
import { passEveryLook } from '../../src/sites/stand-in.ts';
import {
  ask,
  example,
  headersOf,
  linkTo,
  type Online,
  onlineSite,
  ownName,
  putVersion,
  SITES,
  stillClock,
} from './serve-support.ts';
import {
  decisionStatement,
  nameSite,
  platformSql,
  removeSiteNames,
  setFeatures,
  setOverdue,
  tenantSql,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

vi.mock('@erp/site', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/site')>();
  return { ...original, renderPage: vi.fn(original.renderPage) };
});
const rendered = vi.mocked(renderPage);

const EXAMPLES = ['craftsman', 'restaurant', 'consultancy'] as const;
const PART = `sites.made${newId().slice(-6)}`;
const online: Online[] = [];
const sites = {} as Record<(typeof EXAMPLES)[number], Online & { doc: SiteDoc }>;
async function made(doc: SiteDoc): Promise<Online> {
  const site = await onlineSite(doc);
  online.push(site);
  return site;
}

beforeAll(async () => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  // Without a look nobody gets a private link.
  passEveryLook();
  for (const key of EXAMPLES) {
    const doc = example(key);
    sites[key] = { ...(await made(doc)), doc };
  }
});
afterEach(() => {
  rendered.mockClear();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await removeSiteNames();
  for (const { t } of online) await purgeTenant(t.tenantId);
  await platformSql('delete from platform.features where key = $1', [PART]);
});

const newApp = (parts?: readonly SitePart[], reported: unknown[] = []) =>
  createSiteApp({
    routes: [],
    now: stillClock().now,
    reportError: (error) => void reported.push(error),
    ...(parts ? { parts } : {}),
  });
/** The parts, some with another feature or other loaders. */
const partsWith = (over: Record<string, Partial<SitePart>>): SitePart[] =>
  PARTS.map(({ key, feature, entitlement, data }) => ({
    key,
    feature,
    entitlement,
    data,
    ...over[key],
  }));

describe('the three example sites', () => {
  it.each(EXAMPLES)('%s: every page in every language', async (key) => {
    const { doc, host, versionId } = sites[key];
    const app = newApp();
    const known = new Set<string>();
    const linked = new Set<string>();
    for (const language of doc.languages) {
      for (const page of doc.pages) {
        const prefix = language === doc.languages[0] ? '' : `/${language.toLowerCase()}`;
        const path = prefix === '' ? page.path : `${prefix}${page.path === '/' ? '' : page.path}`;
        const address = `https://${host}${path}`;
        known.add(address);
        const answer = await ask(app, address);
        expect(answer.status, address).toBe(200);
        expect(answer.headers.get('content-type')).toBe('text/html; charset=utf-8');
        const html = await answer.text();
        expect(html, address).toMatch(new RegExp(`^<!DOCTYPE html><html lang="${language}"`));
        expect(html).toContain(`data-page="${page.key}" data-version="${versionId}"`);
        expect(html).toContain(`<link rel="canonical" href="${address}"/>`);
        expect(html).toMatch(new RegExp(`href="/_s/style/${versionId}-[0-9a-f]{16}\\.css"`));
        for (const [, src] of html.matchAll(/<img[^>]* src="([^"]*)"/g)) {
          expect(src).toMatch(/^\/_s\/i\/[\w-]+\/\d+\.webp$/);
        }
        for (const [, to = ''] of html.matchAll(/href="(https:\/\/[^"]*)"/g)) {
          if (to.startsWith(`https://${host}`)) linked.add(to);
        }
        // Two parts name `profile.current`, which nobody registers before TWS4.
        const waits = page.sections.some(({ part }) => part === 'contact' || part === 'hours');
        const { 'cache-control': browsers, etag } = headersOf(answer);
        expect(browsers, address).toBe(waits ? 'no-store' : 'public, max-age=0, must-revalidate');
        expect(etag !== undefined, address).toBe(!waits);
        expect(answer.headers.has('vercel-cdn-cache-control'), address).toBe(!waits);
      }
    }
    // Whatever a page links to on its own site is there.
    expect([...linked].filter((to) => !known.has(to))).toEqual([]);
    expect(linked.size).toBe(known.size);
  });

  it('HEAD gives the headers of GET and no body', async () => {
    const { host } = sites.consultancy;
    const app = newApp();
    for (const path of ['/', '/legal', '/nothing']) {
      const get = await ask(app, `https://${host}${path}`);
      const head = await ask(app, `https://${host}${path}`, { method: 'HEAD' });
      expect([head.status, headersOf(head)], path).toEqual([get.status, headersOf(get)]);
      expect(await head.text()).toBe('');
    }
  });

  it('unknown query values change nothing', async () => {
    const { host } = sites.consultancy;
    const app = newApp();
    const plain = await (await ask(app, `https://${host}/legal`)).text();
    const more = await ask(app, `https://${host}/legal?utm_source=x&page=y&lang=sv&_s=1`);
    expect(await more.text()).toBe(plain);
    expect(rendered).toHaveBeenCalledTimes(1);
  });
});

describe('an address that leads nowhere', () => {
  it('is a 404: the first language with its prefix, a prefix in capitals, two slashes', async () => {
    const { host } = sites.consultancy;
    const app = newApp();
    const paths = [
      '/en',
      '/en/legal',
      '/SV/legal',
      '/ar/legal',
      '/svlegal',
      '/Legal',
      '/legal//',
      '//legal',
      '/sv//legal',
      '/legal/more',
      '/%zz',
      '/__proto__',
      '/legal%00',
    ];
    for (const path of paths) {
      expect((await ask(app, `https://${host}${path}`)).status, path).toBe(404);
    }
    expect(rendered).not.toHaveBeenCalled();
  });
});

describe('an address that is sent on', () => {
  const goes = async (app: ReturnType<typeof newApp>, url: string) => {
    const answer = await ask(app, url);
    return [answer.status, answer.headers.get('location')];
  };

  it('a slash at the end: 308 to the same page, with what was asked', async () => {
    const { host } = sites.consultancy;
    const app = newApp();
    expect(await goes(app, `https://${host}/legal/?utm_source=a%20b`)).toEqual([
      308,
      '/legal?utm_source=a%20b',
    ]);
    expect(await goes(app, `https://${host}/sv/`)).toEqual([308, '/sv']);
    expect(await goes(app, `https://${host}/sv/legal/`)).toEqual([308, '/sv/legal']);
    // Only to a page of the site: `//evil…` would be read as another site's address.
    expect(await goes(app, `https://${host}//evil.example.test/`)).toEqual([404, null]);
    expect(await goes(app, `https://${host}/nothing/`)).toEqual([404, null]);
  });

  it('the free address: 302 to the own domain once it is active, and only then', async () => {
    const site = await made(example('consultancy'));
    const own = ownName();
    const free = `https://${site.host}/sv/legal?utm_source=x`;
    await nameSite(site.t.tenantId, site.siteId, own, 'custom', 'pending');
    expect(await goes(newApp(), free)).toEqual([200, null]);
    await platformApi().site_domain_activate(site.t.tenantId, own);
    const route = {
      method: 'GET',
      path: '/_s/made',
      needs: 'live',
      feature: null,
      handle: async () => new Response('made up'),
    } as const;
    const app = createSiteApp({ routes: [route], now: stillClock().now });
    expect(await goes(app, free)).toEqual([302, `https://${own}/sv/legal?utm_source=x`]);
    // In one step, and never for what is not there or lies under `/_s/`.
    expect(await goes(app, `https://${site.host}/legal/`)).toEqual([302, `https://${own}/legal`]);
    expect(await goes(app, `https://${site.host}/nothing`)).toEqual([404, null]);
    expect(await goes(app, `https://${site.host}/_s/made`)).toEqual([200, null]);
    const answer = await ask(app, `https://${own}/sv/legal`);
    expect(await answer.text()).toContain(`rel="canonical" href="https://${own}/sv/legal"`);
    // Without `sites.domains` the own domain is off and the free address answers again.
    await setFeatures(site.t.tenantId, { 'sites.domains': false });
    expect(await goes(newApp(), free)).toEqual([200, null]);
    expect(await goes(newApp(), `https://${own}/legal`)).toEqual([404, null]);
  });

  it('addresses on a local stack are http with the port of SITES_DOMAIN, elsewhere https', () => {
    vi.stubEnv('SITES_DOMAIN', 'sites.localhost:3103');
    expect(siteOrigin('one.sites.localhost')).toBe('http://one.sites.localhost:3103');
    expect(siteOrigin('www.localhost.example.test')).toBe('https://www.localhost.example.test');
    vi.stubEnv('SITES_DOMAIN', SITES);
    expect(siteOrigin(`one.${SITES}`)).toBe(`https://one.${SITES}`);
  });

  it('the way to a page and back is one, for a language of several parts too', () => {
    const doc = { ...example('consultancy'), languages: ['en', 'zh-Hans', 'pt-BR'] };
    for (const language of doc.languages) {
      for (const page of doc.pages) {
        const path = pagePath(doc.languages, page, language);
        expect(path).toBe(path.toLowerCase());
        expect(findPage(doc, path)).toEqual({ page, language, moved: false });
      }
    }
    expect(findPage(doc, '/zh-hans/')).toMatchObject({ language: 'zh-Hans', moved: true });
  });
});

describe('a part switched off', () => {
  it('is left out, the rest stays, and it comes back', async () => {
    const { host, t } = sites.consultancy;
    const parts = partsWith({ faq: { feature: PART }, legal: { feature: PART } });
    const url = `https://${host}/services`;
    const whole = await (await ask(newApp(), url)).text();
    expect(whole).toContain('part-faq');

    await setFeatures(t.tenantId, { [PART]: false });
    const less = await (await ask(newApp(parts), url)).text();
    expect(less).not.toContain('part-faq');
    const others = (html: string) => [...html.matchAll(/class="part part-(?!faq)\w+/g)].length;
    expect(others(whole)).toBeGreaterThan(0);
    expect(others(less)).toBe(others(whole));
    // The page that is left with no section is still there: its address does not become an "off".
    expect((await ask(newApp(parts), `https://${host}/legal`)).status).toBe(200);

    await setFeatures(t.tenantId, { [PART]: true });
    expect(await (await ask(newApp(parts), url)).text()).toBe(whole);
  });
});

describe('the question on visits', () => {
  it('is in every page with the feature, the same for everybody, and never in a preview', async () => {
    const { doc, host, t, versionId } = sites.consultancy;
    const routes = siteRoutes();
    const appNow = () => createSiteApp({ routes, now: stillClock().now });
    const text = async (path: string, init: RequestInit = {}) => {
      const answer = await ask(appNow(), `https://${host}${path}`, init);
      expect(answer.status, path).toBe(200);
      return { html: await answer.text(), headers: headersOf(answer) };
    };
    const { html: before } = await text('/legal');
    expect(before).not.toMatch(/visits|_s\/c\b/);
    await setFeatures(t.tenantId, { 'sites.tracking': true });
    try {
      for (const { path } of doc.pages) {
        const { html } = await text(path);
        expect(html.match(/<section class="visits on-surface" hidden=""/g), path).toHaveLength(1);
        expect(html).toMatch(/id="visits-link" href="\/_s\/c"/);
        expect(html).toMatch(/<script src="\/_s\/script\/[^"]+" defer="">/);
      }
      const plain = await text('/legal');
      const cookie = '__Host-vs_c=1.20270101.all.yes; __Host-vs_v=x';
      const known = await text('/legal', { headers: { cookie, 'sec-gpc': '1' } });
      expect(known).toEqual(plain);
      expect(plain.headers).not.toHaveProperty('set-cookie');
      const token = await linkTo(t, versionId);
      const preview = await text(`/_s/preview/${token}/legal`);
      expect(preview.html).toContain('part-legal');
      expect(preview.html).not.toMatch(/visits|_s\/c\b/);
    } finally {
      await setFeatures(t.tenantId, { 'sites.tracking': false });
    }
    expect((await text('/legal')).html).toBe(before);
  });

  it('sends the fields the door reads', () => {
    const { doc, host: mainHost, versionId } = sites.consultancy;
    const base = siteBase({ mainHost, versionId }, doc, { style: 's', script: 's' }, 'on');
    const named = (ticket?: string) => {
      const place = { versionId, pageKey: 'home', sectionId: 'consent' };
      const body = { what: ['none'] };
      const html = renderConsentPage({
        ...{ doc, base, language: 'en', answer: null, today: '20270101', signal: false },
        ...(ticket ? { asks: { why: 'confirm', ticket, place, body } } : {}),
      });
      const [form = ''] = html.match(/<form.*?<\/form>/s) ?? [];
      return [...form.matchAll(/<input[^>]* name="(_[^"]*)"/g)].map(([, name]) => name).sort();
    };
    const { ticket, proof, ...page } = DOOR_FIELDS;
    expect(named()).toEqual(Object.values(page).sort());
    expect(named('t')).toEqual([...Object.values(page), ticket].sort());
    expect(proof).toBe('_proof');
  });
});

describe('what the loaders give', () => {
  const calls: { site: LiveSite; section: SiteSection; language: string }[] = [];
  beforeAll(() => {
    registerSiteLoader('test.gives', {
      live: false,
      async load(site, section, language) {
        calls.push({ site, section, language });
        // What it does to its section must not reach the document that is kept.
        (section.content as Record<string, unknown>).title = { en: 'Taken over' };
        return { from: section.id };
      },
    });
    registerSiteLoader('test.fails', {
      live: false,
      load: () => {
        throw new Error('no profile');
      },
    });
    registerSiteLoader('test.hangs', { live: false, load: () => new Promise(() => {}) });
    registerSiteLoader('site.mode', { live: false, load: async () => 'forged' });
  });
  const dataOf = () => rendered.mock.calls.at(-1)?.[0].data ?? {};
  const url = (path = '/services') => `https://${sites.consultancy.host}${path}`;
  const services = () =>
    sites.consultancy.doc.pages.find((p) => p.path === '/services')?.sections as SiteSection[];

  it('is under its key in the data of its section, with the site, the section, the language', async () => {
    const parts = partsWith({ faq: { data: ['test.gives'] } });
    const answer = await ask(newApp(parts), url('/sv/services'));
    const own = services().filter(({ part }) => part === 'faq');
    expect(own.length).toBeGreaterThan(0);
    for (const { id } of own) expect(dataOf()[id]?.['test.gives']).toEqual({ from: id });
    expect(calls.map(({ section }) => section.id)).toEqual(own.map(({ id }) => id));
    expect(calls[0]).toMatchObject({
      language: 'sv',
      site: { mode: 'open', siteId: sites.consultancy.siteId },
    });
    expect(await answer.text()).not.toContain('Taken over');
    expect(answer.headers.get('vercel-cdn-cache-control')).toContain('max-age=60');
  });

  it('one that is missing leaves its value out: the page is there, and nobody keeps it', async () => {
    const reported: unknown[] = [];
    const parts = partsWith({ faq: { data: ['test.missing', 'test.gives'] } });
    const answer = await ask(newApp(parts, reported), url());
    expect(answer.status).toBe(200);
    expect(answer.headers.get('cache-control')).toBe('no-store');
    expect(answer.headers.has('vercel-cdn-cache-control')).toBe(false);
    const own = services().find(({ part }) => part === 'faq')?.id as string;
    expect(Object.keys(dataOf()[own] ?? {})).toEqual(['test.gives', 'site.mode']);
    // Every page with opening hours is in this state until TWS4: no error of anybody.
    expect(reported).toEqual([]);
  });

  it('one that fails: the same, and it is reported', async () => {
    const reported: unknown[] = [];
    const parts = partsWith({ faq: { data: ['test.fails', 'test.gives'] } });
    const answer = await ask(newApp(parts, reported), url());
    expect([answer.status, answer.headers.get('cache-control')]).toEqual([200, 'no-store']);
    expect(await answer.text()).toContain('part-faq');
    const own = services().find(({ part }) => part === 'faq')?.id as string;
    expect(Object.keys(dataOf()[own] ?? {})).toEqual(['test.gives', 'site.mode']);
    expect(reported.length).toBeGreaterThan(0);
    expect(String(reported[0])).toBe('Error: no profile');
  });

  // It waits the 3 s for real, so a loaded run gets more than the 5 s of a case.
  it('one that never answers is given up', async () => {
    const reported: unknown[] = [];
    const parts = partsWith({ faq: { data: ['test.hangs'] } });
    const before = performance.now();
    const answer = await ask(newApp(parts, reported), url());
    expect(performance.now() - before).toBeGreaterThan(SITE_LOADER_WAIT_MS - 100);
    expect([answer.status, answer.headers.get('cache-control')]).toEqual([200, 'no-store']);
    expect(String(reported[0])).toContain('test.hangs took too long');
  }, 20_000);

  it('the mode of the site is in the data of every section, whatever a loader says', async () => {
    const { t } = sites.consultancy;
    const parts = partsWith({ faq: { data: ['site.mode', 'test.gives'] } });
    const modes = () => services().map(({ id }) => dataOf()[id]?.['site.mode']);
    await ask(newApp(parts), url());
    expect(modes()).toEqual(services().map(() => 'open'));
    await setOverdue(t.tenantId, 15);
    try {
      const answer = await ask(newApp(parts), url());
      expect(answer.status).toBe(200);
      expect(modes()).toEqual(services().map(() => 'presentation'));
      expect(calls.at(-1)?.site.mode).toBe('presentation');
    } finally {
      await setOverdue(t.tenantId, null);
    }
  });
});

describe('the version of a page', () => {
  it('is the one the picker chose, when a person said yes to it and it does not wait', async () => {
    const live = example('consultancy');
    const site = await made(live);
    const { t, siteId, host } = site;
    const named = (name: string, path = '/legal'): SiteDoc => ({
      ...live,
      name,
      pages: live.pages.map((page) => (page.key === 'legal' ? { ...page, path } : page)),
    });
    const put = (doc: SiteDoc, number: number, yes: boolean) =>
      putVersion(t, siteId, doc, { number, yes, live: false });
    const other = await put(named('Second Example', '/imprint'), 2, true);
    const refused = await put(named('Third Example'), 3, false);
    const elsewhere = await made({ ...live, name: 'Fourth Example' });

    let pick = { versionId: site.versionId, keep: false };
    const asked: string[] = [];
    setVersionPicker(async (_site, page) => {
      asked.push(page);
      return pick;
    });
    const app = newApp();
    const shows = async (path: string) => {
      const answer = await ask(app, `https://${host}${path}`);
      const html = await answer.text();
      return [answer.status, html.match(/data-version="([^"]*)"/)?.[1] ?? null];
    };
    expect(await shows('/legal')).toEqual([200, site.versionId]);
    pick = { versionId: other.versionId, keep: false };
    // A path is looked up in the version that was chosen.
    expect(await shows('/imprint')).toEqual([200, other.versionId]);
    expect(await shows('/legal')).toEqual([404, null]);
    expect(asked).toEqual(['legal', '', 'legal']);
    // Another visitor may find a page there: the 404 is this one's alone.
    const gone = await ask(app, `https://${host}/legal`);
    expect(headersOf(gone)).toMatchObject({ 'cache-control': 'no-store' });
    expect(gone.headers.has('vercel-cdn-cache-control')).toBe(false);

    // Without a yes, of another site, of nobody: the live one.
    for (const versionId of [refused.versionId, elsewhere.versionId, newId()]) {
      pick = { versionId, keep: false };
      expect(await shows('/legal'), versionId).toEqual([200, site.versionId]);
    }
    pick = { versionId: other.versionId, keep: false };
    const flag = `insert into tenant.site_flags (tenant_id, id, site_id, version_id, codes, source)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, array['fake_bank'], 'nightly')`;
    await tenantSql(t, 'migrator', [[flag, [t.tenantId, newId(), siteId, other.versionId]]]);
    expect(await shows('/legal')).toEqual([200, site.versionId]);
    await tenantSql(t, 'migrator', [
      ['delete from tenant.site_flags where tenant_id = $1::uuid', [t.tenantId]],
    ]);
    expect(await shows('/imprint')).toEqual([200, other.versionId]);
    await tenantSql(t, 'migrator', [
      decisionStatement(t.tenantId, siteId, other.versionId, newId(), 'withdrawn'),
    ]);
    expect(await shows('/imprint')).toEqual([404, null]);
    expect(await shows('/legal')).toEqual([200, site.versionId]);
  });
});

describe('the pieces around it', () => {
  it('types: the cases stay in src', () => {
    // Vitest does not typecheck: `pnpm typecheck` reads the cases in src.
    const cases = readFileSync(
      new URL('../../src/sites/app.type-cases.ts', import.meta.url),
      'utf8',
    );
    expect(cases.match(/^ +\/\/ @ts-expect-error/gm)).toHaveLength(10);
  });
});
