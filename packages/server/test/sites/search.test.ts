// What a website tells the search engines (TWS1S08a2, packages/server/src/sites/search.ts;
// autobuild/SPEC.md Q45.106): `robots.txt`, and in `sitemap.xml` every page that may be found, in
// every language with its others, at the main address; kept as a page is. Every "off" of both is in
// order.test.ts. Tenants of this file only.
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { robotsRules } from '@erp/knowledge';
import type { SiteDoc } from '@erp/site';
import { parseDocument } from 'htmlparser2';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { newPortalToken } from '../../src/portal/session.ts';
import {
  contentHash,
  pagePath,
  pictureAddress,
  scriptAddress,
  styleAddress,
} from '../../src/sites/addresses.ts';
import { createSiteApp } from '../../src/sites/app.ts';
import { PREVIEW_PATH } from '../../src/sites/preview.ts';
import { BASE_SITE_ROUTES } from '../../src/sites/routes.ts';
import { sitemapOf } from '../../src/sites/search.ts';
import {
  ask,
  example,
  headersOf,
  type Online,
  onlineSite,
  ownName,
  SITES,
  stillClock,
  ticketFor,
} from './serve-support.ts';
import { nameSite, removeSiteNames } from './support.ts';

/** The example with one page nobody is to find by a search. */
const doc: SiteDoc = (() => {
  const made = example('consultancy');
  const pages = made.pages.map((page) =>
    page.path === '/team' ? { ...page, noindex: true } : { ...page, noindex: false },
  );
  return { ...made, pages };
})();

let site: Online;
/** A site with a domain of its own. */
let moved: Online & { own: string };
beforeAll(async () => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  site = await onlineSite(doc);
  moved = { ...(await onlineSite(doc)), own: ownName() };
  await nameSite(moved.t.tenantId, moved.siteId, moved.own, 'custom');
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await removeSiteNames();
  for (const one of [site, moved]) await purgeTenant(one.t.tenantId);
});
const app = createSiteApp({ routes: [], now: stillClock().now });

interface Entry {
  loc: string;
  others: Record<string, string>;
}
/** The map read as XML. */
function entriesOf(text: string): Entry[] {
  const entries: Entry[] = [];
  const walk = (nodes: ReturnType<typeof parseDocument>['children']): void => {
    for (const node of nodes) {
      if (!('children' in node)) continue;
      const name = 'name' in node ? node.name : '';
      if (name === 'url') entries.push({ loc: '', others: {} });
      const entry = entries.at(-1);
      const [first] = node.children;
      if (name === 'loc' && entry && first && 'data' in first) entry.loc = String(first.data);
      if (name === 'xhtml:link' && entry && 'attribs' in node) {
        const { rel, hreflang = '', href = '' } = node.attribs;
        expect(rel).toBe('alternate');
        entry.others[hreflang] = href;
      }
      walk(node.children as never);
    }
  };
  walk(parseDocument(text, { xmlMode: true }).children);
  return entries;
}

describe('robots.txt', () => {
  it('shuts `/_s/` but for what a page needs and private links, names the map; kept as a page', async () => {
    const answer = await ask(app, `https://${site.host}/robots.txt`);
    expect([answer.status, await answer.text()]).toEqual([
      200,
      [
        'User-agent: *',
        'Allow: /_s/style/',
        'Allow: /_s/script/',
        'Allow: /_s/i/',
        'Allow: /_s/preview/',
        'Disallow: /_s/',
        '',
        `Sitemap: https://${site.host}/sitemap.xml`,
        '',
      ].join('\n'),
    ]);
    const { etag = '', ...headers } = headersOf(answer);
    expect(headers).toMatchObject({
      'cache-control': 'public, max-age=0, must-revalidate',
      'vercel-cdn-cache-control': 'max-age=60, stale-if-error=600',
      'content-type': 'text/plain; charset=utf-8',
    });
    const held = await ask(app, `https://${site.host}/robots.txt`, {
      headers: { 'if-none-match': etag },
    });
    expect(held.status).toBe(304);
  });

  it('read as a search engine does: style, script, pictures and private links, nothing else of ours', async () => {
    const rules = robotsRules(await (await ask(app, `https://${site.host}/robots.txt`)).text());
    const link = `${PREVIEW_PATH}${newPortalToken()}`;
    const style = styleAddress(site.versionId, contentHash('style'));
    const picture = pictureAddress(newId(), 480);
    /** An address of every route there is; a new route is a red test until it is judged here. */
    const addresses: Record<string, string> = {
      '/_s/style/:file': style,
      '/_s/style/fonts/:file': '/_s/style/fonts/manrope-wght.woff2',
      '/_s/script/:file': scriptAddress(contentHash('script')),
      '/_s/i/:id/:file': picture,
      '/_s/ticket': ticketFor(site.versionId),
      '/_s/preview/:token/*': `${link}/kontakt`,
    };
    expect(BASE_SITE_ROUTES.map(({ path }) => path).sort()).toEqual(Object.keys(addresses).sort());
    const { '/_s/ticket': ticket = '', ...open } = addresses;
    const pages = ['/', '/sv/legal', '/sitemap.xml'];
    for (const path of [...Object.values(open), link, `${link}${picture}`, `${link}${style}`]) {
      expect(rules.allows(path), path).toBe(true);
    }
    for (const path of pages) expect(rules.allows(path), path).toBe(true);
    for (const path of [
      ticket,
      '/_s/ticket',
      '/_s/',
      '/_s/form',
      '/_s/styles',
      '/_s/style',
      '/_s/images/1',
      '/_s/preview',
    ]) {
      expect(rules.allows(path), path).toBe(false);
    }
  });
});

describe('sitemap.xml', () => {
  it('has every page that may be found in every language, under the names its pages say', async () => {
    const answer = await ask(app, `https://${site.host}/sitemap.xml`);
    expect(answer.status).toBe(200);
    expect(headersOf(answer)).toMatchObject({
      'content-type': 'application/xml; charset=utf-8',
      'vercel-cdn-cache-control': 'max-age=60, stale-if-error=600',
    });
    const entries = entriesOf(await answer.text());
    const found = doc.pages.filter(({ noindex }) => !noindex);
    expect(found).toHaveLength(doc.pages.length - 1);
    expect(entries.map(({ loc }) => loc).sort()).toEqual(
      found
        .flatMap((page) =>
          doc.languages.map((l) => `https://${site.host}${pagePath(doc.languages, page, l)}`),
        )
        .sort(),
    );
    for (const { loc, others } of entries) {
      expect(loc).not.toContain('/team');
      expect(Object.keys(others)).toEqual([...doc.languages, 'x-default']);
      expect(Object.values(others)).toContain(loc);
      // The page there says the same of itself.
      const page = await ask(app, loc);
      expect(page.status, loc).toBe(200);
      const html = await page.text();
      expect(html).toContain(`<link rel="canonical" href="${loc}"/>`);
      for (const [name, address] of Object.entries(others)) {
        expect(html, loc).toContain(`hrefLang="${name}" href="${address}"`);
      }
    }
  });

  it('is well-formed whatever the document holds', () => {
    const page = { ...doc.pages[0], path: `/a&b<c>"'` } as SiteDoc['pages'][0];
    const text = sitemapOf({ ...doc, pages: [page] }, 'https://a.example.test');
    const main = `https://a.example.test/a&b<c>"'`;
    expect(text).not.toContain('<c>');
    expect(entriesOf(text)[0]?.loc.replaceAll('&apos;', "'")).toBe(main);
    expect(entriesOf(sitemapOf({ ...doc, pages: [] }, 'https://a.example.test'))).toEqual([]);
  });
});

describe('a site with a domain of its own', () => {
  it('has both there, and its free address sends on', async () => {
    for (const path of ['/robots.txt', '/sitemap.xml']) {
      const free = await ask(app, `https://${moved.host}${path}?a=b`);
      expect([free.status, free.headers.get('location')], path).toEqual([
        302,
        `https://${moved.own}${path}`,
      ]);
      expect(free.headers.get('vercel-cdn-cache-control')).toBe('max-age=60');
      const own = await ask(app, `https://${moved.own}${path}`);
      const text = await own.text();
      expect([own.status, own.headers.get('vercel-cdn-cache-control')], path).toEqual([
        200,
        'max-age=60, stale-if-error=600',
      ]);
      expect(text, path).toContain(`https://${moved.own}/`);
      expect(text, path).not.toContain(moved.host);
    }
  });
});
