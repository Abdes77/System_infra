// The addresses every website has under `/_s/` (TWS1S08a2, packages/server/src/sites/routes.ts and
// assets.ts; autobuild/SPEC.md Q45.106, Q45.107, Q45.110): each line of the table of the brief,
// asked right, wrong and for another site; a path that climbs; the script and the fonts missing; the
// door's ticket. The files are made-up ones in a folder of the test; that the two places of the real
// ones are read is a case of its own. Tenants of this file only.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { canonicalSite, SITE_FONTS, type SiteDoc, siteCss } from '@erp/site';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ObjectStore } from '../../src/adapters/object-store.ts';
import {
  contentHash,
  ownFileAt,
  pictureAddress,
  scriptAddress,
  styleAddress,
} from '../../src/sites/addresses.ts';
import { createSiteApp } from '../../src/sites/app.ts';
import { SITE_ASSET_FILES, type SiteAssets, siteAssets } from '../../src/sites/assets.ts';
import type { DoorDeps } from '../../src/sites/door/index.ts';
import { BASE_SITE_ROUTES, siteRoutes, TICKET_LIMIT } from '../../src/sites/routes.ts';
import type { SiteRoute } from '../../src/sites/serve.ts';
import { useLocalStore } from '../files/support.ts';
import {
  addPicture,
  ask,
  example,
  headersOf,
  madeAssets,
  type Online,
  onlineSite,
  openDoorDeps,
  ownName,
  putVersion,
  SITES,
  stillClock,
  ticketFor,
  withPicture,
} from './serve-support.ts';
import {
  decisionStatement,
  nameSite,
  platformSql,
  removeSiteNames,
  setStatus,
  tenantSql,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** How often a tenant's database was asked for, and an object read from the store. */
const counted = vi.hoisted(() => ({ db: 0, reads: 0 }));
vi.mock('@erp/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/db')>();
  return {
    ...original,
    getTenantDb: (...args: Parameters<typeof original.getTenantDb>) => {
      counted.db += 1;
      return original.getTenantDb(...args);
    },
  };
});
vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/adapters/object-store.ts')>();
  return {
    ...original,
    objectStore: (): ObjectStore | null => {
      const store = original.objectStore();
      const read: ObjectStore['read'] = (ref) => {
        counted.reads += 1;
        return (store as ObjectStore).read(ref);
      };
      return store && { ...store, read };
    },
  };
});

const YEAR = 'public, max-age=31536000, immutable';
const TENANTS = 'max-age=60, stale-if-error=600';
/** A name whose content may change: no browser keeps it, the network for a minute. */
const MINUTE = {
  'cache-control': 'public, max-age=0, must-revalidate',
  'vercel-cdn-cache-control': 'max-age=60',
};

let site: Online;
/** Another site of the same tenant, and one of another tenant. */
let sister: Online;
let other: Online;
const pictures = {} as Record<'site' | 'sister' | 'other', string>;
beforeAll(async () => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  useLocalStore();
  // Each site names its own picture: only then it is shown.
  Object.assign(pictures, { site: newId(), sister: newId(), other: newId() });
  const showing = { ...example('consultancy'), shown: [pictures.other] } as unknown as SiteDoc;
  site = await onlineSite(withPicture(pictures.site));
  sister = await onlineSite(withPicture(pictures.sister, 'restaurant'), { t: site.t });
  other = await onlineSite(showing);
  await addPicture(site.t, site.siteId, 'site', [480, 960], pictures.site);
  await addPicture(site.t, sister.siteId, 'sister', [480, 960], pictures.sister);
  await addPicture(other.t, other.siteId, 'other', [480, 960], pictures.other);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await removeSiteNames();
  for (const one of [site, other]) await purgeTenant(one.t.tenantId);
});

const appWith = (assets: SiteAssets = madeAssets(), door: DoorDeps = openDoorDeps()) =>
  createSiteApp({
    routes: siteRoutes({ assets: () => assets, door }),
    assets,
    now: stillClock().now,
    reportError: (error) => {
      throw error;
    },
  });
type App = ReturnType<typeof appWith>;
const get = (app: App, path: string, host = site.host, init: RequestInit = {}) =>
  ask(app, `https://${host}${path}`, init);

async function isPlain404(app: App, path: string, host = site.host): Promise<void> {
  const answer = await get(app, path, host);
  expect([answer.status, await answer.text()], path).toEqual([404, '404']);
  expect(answer.headers.get('vercel-cdn-cache-control'), path).toBe('max-age=60');
}

const contentSha = (doc: SiteDoc): string =>
  createHash('sha256').update(canonicalSite(doc), 'utf8').digest('hex');
const styleOf = (doc: ReturnType<typeof example>, versionId: string): string =>
  styleAddress(versionId, contentHash(siteCss(doc.design)));

describe('the style', () => {
  const doc = example('craftsman');

  it('of the live version, as the page names it: a year in browsers, a minute in the network', async () => {
    const app = appWith();
    const html = await (await get(app, '/')).text();
    const named = html.match(/<link rel="stylesheet" href="([^"]+)"/)?.[1] ?? '';
    expect(named).toBe(styleOf(doc, site.versionId));
    const answer = await get(app, named);
    expect([answer.status, await answer.text()]).toEqual([200, siteCss(doc.design)]);
    const { etag = '', ...headers } = headersOf(answer);
    expect(headers).toMatchObject({
      'cache-control': YEAR,
      'vercel-cdn-cache-control': TENANTS,
      'content-type': 'text/css; charset=utf-8',
      'x-content-type-options': 'nosniff',
    });
    const head = await get(app, named, site.host, { method: 'HEAD' });
    expect([head.status, await head.text(), headersOf(head)]).toEqual([200, '', headersOf(answer)]);
    const held = await get(app, named, site.host, { headers: { 'if-none-match': etag } });
    expect([held.status, await held.text(), held.headers.get('cache-control')]).toEqual([
      304,
      '',
      YEAR,
    ]);
  });

  it('of another version only while it has a yes and does not wait for staff', async () => {
    const app = appWith();
    const { t, siteId } = site;
    const agreed = await putVersion(t, siteId, example('restaurant'), { number: 2, live: false });
    const open = await putVersion(t, siteId, example('restaurant'), { number: 3, yes: false });
    const agreedStyle = styleOf(example('restaurant'), agreed.versionId);
    const agreedOld = styleAddress(agreed.versionId, contentHash('old'));
    const shown = async () => {
      for (const path of [agreedStyle, agreedOld]) {
        const answer = await get(app, path);
        expect([answer.status, await answer.text()], path).toEqual([
          200,
          siteCss(example('restaurant').design),
        ]);
      }
    };
    const hidden = async () => {
      for (const path of [agreedStyle, agreedOld]) await isPlain404(app, path);
    };
    await shown();
    await isPlain404(app, styleOf(example('restaurant'), open.versionId));
    await isPlain404(app, styleAddress(open.versionId, contentHash('old')));
    const flags = [t.tenantId, newId(), siteId, agreed.versionId];
    await tenantSql(t, 'migrator', [
      [
        `insert into tenant.site_flags (tenant_id, id, site_id, version_id, codes, source)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, array['fake_bank'], 'nightly')`,
        flags,
      ],
    ]);
    await hidden();
    await tenantSql(t, 'migrator', [
      ['delete from tenant.site_flags where tenant_id = $1::uuid', [t.tenantId]],
    ]);
    await shown();
    await tenantSql(t, 'migrator', [
      decisionStatement(t.tenantId, siteId, agreed.versionId, newId(), 'withdrawn'),
    ]);
    await hidden();
  });

  it("with the hash of a release before, or a made-up one: today's, for a minute only", async () => {
    const app = appWith();
    const { t, siteId, versionId, host } = await onlineSite(doc, { t: site.t });
    const css = siteCss(doc.design);
    const today = await get(app, styleOf(doc, versionId), host);
    const etag = today.headers.get('etag') ?? '';
    expect(etag).toBe(`"${contentHash(css)}"`);
    const second = await putVersion(t, siteId, example('restaurant'), { number: 2, live: false });
    for (const [id, bytes] of [
      [versionId, css],
      [second.versionId, siteCss(example('restaurant').design)],
    ] as const) {
      for (const hash of ['0'.repeat(16), contentHash('the release before')]) {
        const path = styleAddress(id, hash);
        const answer = await get(app, path, host);
        expect([answer.status, await answer.text()], path).toEqual([200, bytes]);
        const headers = headersOf(answer);
        const own = `"${contentHash(bytes)}"`;
        expect(headers, path).toEqual({ ...headersOf(today), ...MINUTE, etag: own });
        expect(headers['cache-control'], path).not.toMatch(/immutable|31536000/);
        const head = await get(app, path, host, { method: 'HEAD' });
        expect([head.status, await head.text(), headersOf(head)], path).toEqual([200, '', headers]);
        for (const method of ['GET', 'HEAD']) {
          const init = { method, headers: { 'if-none-match': own } };
          const held = await get(app, path, host, init);
          const { 'content-type': _type, ...rest } = headers;
          expect([held.status, await held.text(), headersOf(held)], path).toEqual([304, '', rest]);
        }
        // Who holds what the name once meant has not got today's.
        const old = await get(app, path, host, { headers: { 'if-none-match': `"${hash}"` } });
        expect(old.status, path).toBe(200);
      }
    }
    // Today's own name is still kept long, whatever was asked in between.
    const again = await get(app, styleOf(doc, versionId), host);
    expect(headersOf(again)).toEqual(headersOf(today));
    expect(headersOf(again)['cache-control']).toBe(YEAR);
  });

  it('many who ask for one at once read its design once, be it there or not', async () => {
    const app = appWith();
    const made = await onlineSite(doc, { t: site.t });
    await get(app, '/nothing', made.host);
    const statuses = async (versionId: string) => {
      const before = counted.db;
      const all = await Promise.all(
        Array.from({ length: 20 }, () => get(app, styleOf(doc, versionId), made.host)),
      );
      return [new Set(all.map((a) => a.status)), counted.db - before];
    };
    expect(await statuses(made.versionId)).toEqual([new Set([200]), 1]);
    expect(await statuses(newId())).toEqual([new Set([404]), 1]);
  });

  it('of a version that is not there asks the database once in 5 s; a draft is there with its yes', async () => {
    const { clock, now } = stillClock();
    const app = createSiteApp({
      routes: siteRoutes({ assets: () => madeAssets(), now }),
      assets: madeAssets(),
      now,
    });
    const made = await onlineSite(doc, { t: site.t });
    await get(app, styleOf(doc, made.versionId), made.host);
    const versionId = newId();
    const asks = async () => {
      const before = counted.db;
      await isPlain404(app, styleOf(doc, versionId), made.host);
      // Under another hash it is the same version.
      await isPlain404(app, styleAddress(versionId, '0'.repeat(16)), made.host);
      return counted.db - before;
    };
    expect(await asks()).toBe(1);
    expect(await asks()).toBe(0);
    clock.now += 5_000;
    await get(app, styleOf(doc, made.versionId), made.host);
    expect(await asks()).toBe(1);
    // That a draft may not be shown is asked each time: its page may go out right after the yes.
    const { t, siteId, host } = made;
    const draft = await putVersion(t, siteId, example('restaurant'), { number: 2, yes: false });
    const style = styleOf(example('restaurant'), draft.versionId);
    await isPlain404(app, style, host);
    await tenantSql(t, 'migrator', [
      decisionStatement(t.tenantId, siteId, draft.versionId, newId(), 'yes', {
        sha256: contentSha(example('restaurant')),
      }),
    ]);
    expect((await get(app, style, host)).status).toBe(200);
  });

  it('of another site or tenant, with a malformed hash or under another name: the plain 404', async () => {
    const app = appWith();
    const right = styleOf(doc, site.versionId);
    await isPlain404(app, styleOf(example('restaurant'), sister.versionId));
    await isPlain404(app, styleOf(example('consultancy'), other.versionId));
    await isPlain404(app, right, other.host);
    for (const { versionId } of [sister, other]) {
      await isPlain404(app, styleAddress(versionId, '0'.repeat(16)));
    }
    for (const wrong of [
      ...['', '0', '0'.repeat(15), '0'.repeat(17), 'g'.repeat(16), 'A'.repeat(16), 'none'].map(
        (hash) => styleAddress(site.versionId, hash),
      ),
      styleAddress(newId(), contentHash(siteCss(doc.design))),
      right.toUpperCase().replace('/_S/STYLE', '/_s/style'),
      `${right}x`,
      `${right}/`,
      right.replace('.css', ''),
      `/_s/style/${site.versionId}.css`,
      '/_s/style/',
      '/_s/style/%00.css',
    ]) {
      await isPlain404(app, wrong);
    }
  });
});

describe('the pictures', () => {
  it('in the four widths of a page: a year in browsers, a minute in the network', async () => {
    const app = appWith();
    for (const [asked, given] of [
      [480, 480],
      [960, 960],
      [1440, 960],
      [1920, 960],
    ] as const) {
      const path = `/_s/i/${pictures.site}/${asked}.webp`;
      expect(pictureAddress(pictures.site, asked)).toBe(path);
      const answer = await get(app, path);
      expect([answer.status, await answer.text()], `${asked}`).toEqual([200, `site ${given}`]);
      expect(headersOf(answer)).toMatchObject({
        'cache-control': YEAR,
        'vercel-cdn-cache-control': TENANTS,
        'content-type': 'image/webp',
      });
      const etag = answer.headers.get('etag') ?? '';
      expect(etag).toMatch(/^"[0-9a-f]{64}-\d+"$/);
      const held = await get(app, pictureAddress(pictures.site, asked), site.host, {
        headers: { 'if-none-match': `W/${etag}` },
      });
      expect(held.status).toBe(304);
    }
  });

  it('in any other width: the plain 404, and no page names one', async () => {
    const app = appWith();
    for (const width of [1, 300, 479, 481, 700, 959, 961, 1441, 1919]) {
      await isPlain404(app, `/_s/i/${pictures.site}/${width}.webp`);
    }
    // What a document claims is turned into the next width of the list.
    for (const [claimed, named] of [
      [1, 480],
      [480, 480],
      [481, 960],
      [700, 960],
      [1441, 1920],
      [1920, 1920],
      [5000, 1920],
    ] as const) {
      const path = `/_s/i/${pictures.site}/${named}.webp`;
      expect(pictureAddress(pictures.site, claimed), `${claimed}`).toBe(path);
    }
  });

  it('a picture only a draft names, or none: the plain 404, until the draft has a yes', async () => {
    const app = appWith();
    const made = await onlineSite(example('craftsman'), { t: site.t });
    const { t, siteId, host } = made;
    const named = await addPicture(t, siteId, 'draft');
    const loose = await addPicture(t, siteId, 'loose');
    const draft = withPicture(named);
    const { versionId } = await putVersion(t, siteId, draft, { number: 2, yes: false });
    for (const id of [named, loose]) {
      for (const width of [480, 960, 1920]) await isPlain404(app, pictureAddress(id, width), host);
    }
    // Nothing a visitor is shown holds the id, and the draft itself shows nothing.
    for (const path of ['/', '/sitemap.xml', '/robots.txt']) {
      const answer = await get(app, path, host);
      expect(answer.status, path).toBe(200);
      const text = await answer.text();
      for (const id of [named, loose, versionId]) expect(text, path).not.toContain(id);
    }
    await isPlain404(app, styleOf(draft, versionId), host);
    // The yes counts at once; a second app never knew the time before it.
    const sha256 = contentSha(draft);
    await tenantSql(t, 'client', [
      decisionStatement(t.tenantId, siteId, versionId, newId(), 'yes', { sha256 }),
    ]);
    for (const one of [app, appWith()]) {
      const answer = await get(one, pictureAddress(named, 480), host);
      expect([answer.status, await answer.text()]).toEqual([200, 'draft 480']);
      await isPlain404(one, pictureAddress(loose, 480), host);
    }
  });

  it('of another site, of another tenant, of nobody, under another name: the plain 404', async () => {
    const app = appWith();
    for (const id of [pictures.sister, pictures.other, newId()]) {
      await isPlain404(app, pictureAddress(id, 480));
    }
    await isPlain404(app, pictureAddress(pictures.site, 480), sister.host);
    await isPlain404(app, pictureAddress(pictures.site, 480), other.host);
    expect((await get(app, pictureAddress(pictures.sister, 480), sister.host)).status).toBe(200);
    for (const file of ['0', '1921', '9999', '480.5', '0480', '-1', '1e2', '', ' 480', '%2B480']) {
      await isPlain404(app, `/_s/i/${pictures.site}/${file}.webp`);
    }
    for (const path of ['480', '480.png', '480.webp/', '480.webp%0A', '480.webp/x']) {
      await isPlain404(app, `/_s/i/${pictures.site}/${path}`);
    }
    await isPlain404(app, `/_s/i/${pictures.site.toUpperCase()}/480.webp`);
  });

  it('without an object store: an error nobody keeps, never a 404', async () => {
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('NODE_ENV', 'production');
    try {
      const reported: unknown[] = [];
      const app = createSiteApp({
        routes: BASE_SITE_ROUTES,
        reportError: (error) => void reported.push(error),
      });
      const answer = await get(app, pictureAddress(pictures.site, 480));
      expect([answer.status, answer.headers.get('cache-control')]).toEqual([500, 'no-store']);
      expect(answer.headers.has('vercel-cdn-cache-control')).toBe(false);
      expect(reported.map(String)).toEqual(['SitePictureError: site pictures: store_missing']);
    } finally {
      vi.stubEnv('APP_ENV', 'test');
      vi.stubEnv('NODE_ENV', 'test');
    }
  });
});

describe('an address of a file', () => {
  /** One of each kind, as the pages of the site write it. */
  const files = () => [
    pictureAddress(pictures.site, 480),
    styleOf(example('craftsman'), site.versionId),
    '/_s/style/fonts/manrope-wght.woff2',
    scriptAddress(contentHash('script()')),
  ];

  it('with a query or written otherwise: the plain 404, and nothing is read for it', async () => {
    const app = appWith();
    const texts = async () =>
      Promise.all(files().map(async (path) => (await get(app, path)).text()));
    const before = await texts();
    counted.db = 0;
    counted.reads = 0;
    for (const path of files()) {
      const name = path.slice('/_s/'.length);
      const others = [
        ...Array.from({ length: 25 }, (_, n) => `${path}?x=${n}`),
        `${path}?`,
        `${path}??`,
        `${path}#`,
        `${path}#x`,
        // Its first letter, its last, and the start of the path as `%41`.
        `/_s/%${name.charCodeAt(0).toString(16)}${name.slice(1)}`,
        `${path.slice(0, -1)}%${path.charCodeAt(path.length - 1).toString(16)}`,
        `/%5Fs/${name}`,
      ];
      for (const other of others) {
        await isPlain404(app, other);
        const head = await get(app, other, site.host, { method: 'HEAD' });
        expect([head.status, await head.text()], other).toEqual([404, '']);
      }
    }
    expect(counted).toEqual({ db: 0, reads: 0 });
    expect(await texts()).toEqual(before);
  });

  it('answers as every page of the site names it, and has no query', async () => {
    const app = appWith();
    const named = new Set<string>();
    for (const page of example('craftsman').pages) {
      const html = await (await get(app, page.path)).text();
      for (const [address] of html.matchAll(/\/_s\/(?:style|script|i)\/[^\s"'<>,)]*/g))
        named.add(address);
    }
    const kinds = [...named].map((address) => ownFileAt(address)?.kind);
    expect(new Set(kinds)).toEqual(new Set(['style', 'script', 'picture']));
    for (const font of ['manrope', 'alexandria'] as const) {
      const css = siteCss({ ...example('craftsman').design, font });
      const fonts = [...css.matchAll(/url\(["']?([^"')]+)/g)].map(([, address = '']) => address);
      expect(fonts.length, font).toBeGreaterThan(0);
      for (const address of fonts) named.add(`/_s/style/${address}`);
    }
    for (const address of named) {
      expect(address).not.toMatch(/[?#%]/);
      expect((await get(app, address)).status, address).toBe(200);
    }
  });
});

it('below what robots.txt allows besides private links lie these four routes', () => {
  // A new one here is found by search engines: judge first whether what it answers is public.
  const allowed = ['/_s/style/', '/_s/script/', '/_s/i/'];
  const paths = BASE_SITE_ROUTES.map(({ path }) => path);
  expect(paths.filter((path) => allowed.some((start) => path.startsWith(start)))).toEqual([
    '/_s/style/:file',
    '/_s/style/fonts/:file',
    '/_s/script/:file',
    '/_s/i/:id/:file',
  ]);
});

describe('the script and the fonts, the same for every site', () => {
  it('under the names a page and a style sheet give them: an hour in the network', async () => {
    const assets = madeAssets('one()');
    const app = appWith(assets);
    const html = await (await get(app, '/')).text();
    expect(html).toContain(`<script src="${scriptAddress(contentHash('one()'))}"`);
    const files = [
      [scriptAddress(contentHash('one()')), 'one()', 'text/javascript; charset=utf-8'],
      ['/_s/style/fonts/manrope-wght.woff2', 'manrope', 'font/woff2'],
      ['/_s/style/fonts/alexandria-arabic-wght.woff2', 'alexandria', 'font/woff2'],
    ] as const;
    for (const host of [site.host, sister.host, other.host]) {
      for (const [path, text, type] of files) {
        const answer = await get(app, path, host);
        expect([answer.status, await answer.text()], path).toEqual([200, text]);
        expect(headersOf(answer), path).toMatchObject({
          'cache-control': YEAR,
          'vercel-cdn-cache-control': 'max-age=3600',
          'content-type': type,
        });
      }
    }
    // The style sheet names its fonts beside itself.
    const css = siteCss({ ...example('craftsman').design, font: 'manrope' });
    const named = css.match(/url\("([^"]+)"\)/)?.[1] ?? '';
    const beside = new URL(named, `https://${site.host}${styleOf(example('craftsman'), newId())}`);
    expect((await get(app, beside.pathname)).status).toBe(200);
  });

  it("the script's old name gives today's, for a minute only", async () => {
    const app = appWith(madeAssets('new()'));
    for (const hash of [contentHash('old()'), 'none']) {
      const answer = await get(app, scriptAddress(hash));
      expect([answer.status, await answer.text()], hash).toEqual([200, 'new()']);
      expect(answer.headers.get('cache-control'), hash).toBe('public, max-age=0, must-revalidate');
      expect(answer.headers.get('vercel-cdn-cache-control'), hash).toBe('max-age=60');
    }
    for (const wrong of ['0', 'x'.repeat(16), `${'0'.repeat(16)}0`, 'site', '..', '']) {
      await isPlain404(app, scriptAddress(wrong));
    }
  });

  it('only the files of the list, by no path', async () => {
    const app = appWith();
    for (const path of [
      '/_s/style/fonts/secret.txt',
      '/_s/style/fonts/OFL-Manrope.txt',
      '/_s/style/fonts/../secret.txt',
      '/_s/style/fonts/..%2Fsecret.txt',
      '/_s/style/fonts/..%2F..%2Fpackage.json',
      '/_s/style/fonts/%2e%2e%2fsecret.txt',
      '/_s/style/fonts/%252e%252e%252fsecret.txt',
      '/_s/style/fonts/..%5Csecret.txt',
      '/_s/style/fonts//etc/passwd',
      '/_s/style/fonts/%2Fetc%2Fpasswd',
      '/_s/style/fonts/__proto__',
      '/_s/style/fonts/constructor',
      '/_s/style/fonts/',
      '/_s/style/fonts',
      '/_s/script/..%2Fsite.js',
      '/_s/script/site.js',
      '/_s/i/..%2F..%2Fsite/480.webp',
      '/_s/i/../../site.js',
      `/_s/i/${pictures.site}%2F480.webp`,
      '/_s/style/%2e%2e/%2e%2e/etc/passwd',
    ]) {
      await isPlain404(app, path);
    }
  });

  it('missing: the site is served without them, and `siteAssets` says which', async () => {
    const without = madeAssets('', ['site.js', 'fonts/manrope-wght.woff2']);
    expect(without.missing).toEqual(['site.js', 'fonts/manrope-wght.woff2']);
    const app = appWith(without);
    const page = await get(app, '/');
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('<script src="/_s/script/none.js"');
    expect((await get(app, styleOf(example('craftsman'), site.versionId))).status).toBe(200);
    await isPlain404(app, '/_s/script/none.js');
    await isPlain404(app, scriptAddress(contentHash('')));
    await isPlain404(app, '/_s/style/fonts/manrope-wght.woff2');
    const there = await get(app, '/_s/style/fonts/alexandria-arabic-wght.woff2');
    expect(there.status).toBe(200);
  });

  it('of this build: the fonts and, once built, the script of the repository', async () => {
    const root = new URL('../../../../', import.meta.url);
    const found = siteAssets();
    // The script is not in git: it is there when `pnpm build:site-script` ran.
    const [script, ...fonts] = SITE_ASSET_FILES;
    expect(fonts).toEqual(SITE_FONTS);
    expect(found.missing.filter((file) => file !== script?.file)).toEqual([]);
    expect(found.script === null).toBe(found.missing.includes('site.js'));
    const app = createSiteApp({ routes: BASE_SITE_ROUTES, now: stillClock().now });
    for (const { file, source } of fonts) {
      const answer = await get(app, `/_s/style/${file}`);
      const bytes = Buffer.from(await answer.arrayBuffer());
      expect(bytes.equals(readFileSync(new URL(source, root))), file).toBe(true);
    }
  });
});

describe('the ticket', () => {
  it('for an endpoint that has a line: 200, a ticket of this site, kept by nobody', async () => {
    const app = appWith();
    const answer = await get(app, ticketFor(site.versionId));
    expect(answer.status).toBe(200);
    expect(headersOf(answer)).toMatchObject({
      'cache-control': 'no-store',
      'content-type': 'application/json',
    });
    expect(answer.headers.has('vercel-cdn-cache-control')).toBe(false);
    const { ticket } = (await answer.json()) as { ticket: string };
    const said = JSON.parse(
      Buffer.from(ticket.split('.')[1] ?? '', 'base64url').toString('utf8'),
    ) as unknown[];
    expect(said).toEqual(expect.arrayContaining(['made', site.versionId, 'home', 'form']));
  });

  it('without a line for it, with the real list, malformed: 400; without the key: 403', async () => {
    const code = async (app: App, path: string) => {
      const answer = await get(app, path);
      expect(answer.headers.get('cache-control')).toBe('no-store');
      return [answer.status, await answer.json()];
    };
    const bad = [400, { code: 'bad_request' }];
    const { env } = openDoorDeps();
    expect(await code(appWith(), ticketFor(site.versionId, 'contact'))).toEqual(bad);
    expect(await code(appWith(), '/_s/ticket')).toEqual(bad);
    expect(await code(appWith(), ticketFor('x'))).toEqual(bad);
    expect(await code(appWith(undefined, { env }), ticketFor(site.versionId))).toEqual(bad);
    const closed = appWith(undefined, openDoorDeps({ env: {} as NodeJS.ProcessEnv }));
    expect(await code(closed, ticketFor(site.versionId))).toEqual([403, { code: 'door_closed' }]);
    // The route of the product, with the environment of the process.
    vi.stubEnv('SITES_SIGNING_KEY', '');
    const real = createSiteApp({ routes: BASE_SITE_ROUTES, now: stillClock().now });
    expect(await code(real, ticketFor(site.versionId))).toEqual([403, { code: 'door_closed' }]);
    vi.stubEnv('SITES_SIGNING_KEY', env?.SITES_SIGNING_KEY);
    expect(await code(real, ticketFor(site.versionId))).toEqual(bad);
  });

  it('100 from one address, each another; above the limit 429, for that address alone', async () => {
    const app = appWith();
    const from = (address: string | null) =>
      get(app, ticketFor(site.versionId), site.host, {
        headers: address === null ? {} : { 'x-forwarded-for': address },
      });
    const answers = await Promise.all(Array.from({ length: 100 }, () => from('192.0.2.7')));
    expect(answers.map(({ status }) => status)).toEqual(Array(100).fill(200));
    const tickets = await Promise.all(answers.map(async (a) => JSON.stringify(await a.json())));
    expect(new Set(tickets).size).toBe(100);
    for (let n = 100; n < TICKET_LIMIT.max; n += 1) await from('192.0.2.7');
    const refused = await from('192.0.2.7');
    expect([refused.status, await refused.text()]).toEqual([429, '429']);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await from('192.0.2.8')).status).toBe(200);
    // One subscriber holds a whole /64; who sends no address counts as one.
    for (let n = 0; n < TICKET_LIMIT.max; n += 1) await from(`2001:db8::${n.toString(16)}`);
    expect((await from('2001:db8::ffff')).status).toBe(429);
    for (let n = 0; n < TICKET_LIMIT.max; n += 1) await from(null);
    expect((await from(null)).status).toBe(429);
  });
});

describe('an "off"', () => {
  it('that comes while a file is fetched: the gate is asked once more before it may be kept', async () => {
    const { t } = site;
    const made = await onlineSite(example('craftsman'), { t });
    const { clock, now } = stillClock();
    const assets = madeAssets();
    let takes = 0;
    const slow: SiteAssets = {
      ...assets,
      fonts: {
        get: (file: string) => {
          clock.now += takes;
          return assets.fonts.get(file);
        },
      } as unknown as SiteAssets['fonts'],
    };
    const app = createSiteApp({ routes: siteRoutes({ assets: () => slow }), now });
    const path = '/_s/style/fonts/manrope-wght.woff2';
    expect((await get(app, path, made.host)).status).toBe(200);
    await setStatus(t, made.siteId, 'paused');
    // The gate still has the status from before; the file takes long, and by then it has the new one.
    expect((await get(app, path, made.host)).status).toBe(200);
    takes = 60_000;
    await isPlain404(app, path, made.host);
  });

  it('a site that gets another main address meanwhile: a `GET` is made again, a `POST` never', async () => {
    for (const [method, times] of [
      ['GET', 2],
      ['POST', 1],
    ] as const) {
      const made = await onlineSite(example('craftsman'), { t: site.t });
      const { clock, now } = stillClock();
      let asked = 0;
      const route: SiteRoute = {
        method,
        path: '/_s/made',
        needs: 'live',
        feature: null,
        async handle() {
          asked += 1;
          if (asked === 1) {
            await nameSite(made.t.tenantId, made.siteId, ownName(), 'custom');
            clock.now += 60_000;
          }
          return new Response(`${asked}`, {
            headers: { 'vercel-cdn-cache-control': 'max-age=60' },
          });
        },
      };
      const app = createSiteApp({ routes: [route], now });
      const answer = await get(app, '/_s/made', made.host, { method });
      expect([await answer.text(), asked], method).toEqual([`${times}`, times]);
    }
  });

  it('a name the site no longer has shows none of it', async () => {
    const id = newId();
    const made = await onlineSite(withPicture(id), { t: site.t });
    await addPicture(made.t, made.siteId, 'made', [480, 960], id);
    const { clock, now } = stillClock();
    const app = createSiteApp({ routes: siteRoutes({ assets: () => madeAssets() }), now });
    const paths = [
      pictureAddress(id, 480),
      styleOf(example('craftsman'), made.versionId),
      ticketFor(made.versionId),
    ];
    expect((await get(app, paths[0] ?? '', made.host)).status).toBe(200);
    await platformSql('delete from platform.site_domains where hostname = $1', [made.host]);
    clock.now += 30_000;
    for (const path of paths) await isPlain404(app, path, made.host);
  });
});

describe('ownFileAt', () => {
  it('reads the addresses that are made, and nothing else', () => {
    const id = newId();
    const hash = contentHash('x');
    expect(ownFileAt(styleAddress(id, hash))).toEqual({ kind: 'style', versionId: id, hash });
    expect(ownFileAt(scriptAddress(hash))).toEqual({ kind: 'script', hash });
    expect(ownFileAt(pictureAddress(id, 480))).toEqual({ kind: 'picture', id, width: 480 });
    expect(ownFileAt('/_s/ticket')).toBeNull();
    expect(ownFileAt(`x${scriptAddress(hash)}`)).toBeNull();
  });
});
