// What a private link shows (TWS1S08a2, packages/server/src/sites/preview-pages.ts;
// autobuild/SPEC.md Q45.109): one version, with its style and pictures, of a new, a paused and a live
// site; at the site's own hosts only, for seven days, and not while it waits for staff. Kept by
// nobody: public page and preview of the same version never show in each other, whichever was
// asked first. The version is the craftsman, whose pictures are all the same one. A loader stays
// registered, so this file runs in a module context of its own. Tenants of this file only.
import { createHash } from 'node:crypto';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { canonicalSite, type SiteDoc } from '@erp/site';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSiteApp } from '../../src/sites/app.ts';
import { flagVersion, passEveryLook, setRiskCheck } from '../../src/sites/index.ts';
import { registerSiteLoader } from '../../src/sites/loaders.ts';
import { PREVIEW_PATH } from '../../src/sites/preview.ts';
import { siteRoutes } from '../../src/sites/routes.ts';
import { useLocalStore } from '../files/support.ts';
import { inChange } from './seams-support.ts';
import {
  addPicture,
  ask,
  example,
  freeName,
  headersOf,
  linkTo,
  madeAssets,
  ownName,
  putVersion,
  SITES,
  stillClock,
  withPicture,
} from './serve-support.ts';
import { clear } from './store-support.ts';
import {
  decisionStatement,
  nameSite,
  removeSiteNames,
  setFeatures,
  setStatus,
  siteStatement,
  tenantSql,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const profile = { fails: false };
let t: TestTenant;
let other: TestTenant;
// A private link is made after the look.
beforeAll(passEveryLook);
afterAll(() => setRiskCheck(null));
beforeAll(async () => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  useLocalStore();
  [t, other] = await Promise.all([createTestTenant(), createTestTenant()]);
  for (const one of [t, other]) {
    await setFeatures(one.tenantId, { 'sites.core': true, 'sites.domains': true });
  }
  registerSiteLoader('profile.current', {
    live: false,
    async load() {
      if (profile.fails) throw new Error('no profile');
      return { phone: '+46 8 111 11 11' };
    },
  });
});
afterEach(() => {
  profile.fails = false;
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await removeSiteNames();
  for (const one of [t, other]) if (one) await purgeTenant(one.tenantId);
});

const reported: unknown[] = [];
const newApp = () =>
  createSiteApp({
    routes: siteRoutes({
      assets: () => madeAssets(),
      reportError: (error) => void reported.push(error),
    }),
    assets: madeAssets(),
    now: stillClock().now,
    reportError: (error) => {
      throw error;
    },
  });
type App = ReturnType<typeof newApp>;

interface Shown {
  siteId: string;
  versionId: string;
  host: string;
  picture: string;
  doc: SiteDoc;
  token: string;
  /** The address of the link, without a slash at the end. */
  link: string;
}

/** A site in this state with one version, and a private link to it. */
async function shown(status: 'new' | 'paused' | 'live', tenant: TestTenant = t): Promise<Shown> {
  const siteId = newId();
  await tenantSql(tenant, 'client', [siteStatement(tenant.tenantId, siteId)]);
  const picture = await addPicture(tenant, siteId, status);
  const doc = withPicture(picture);
  const yes = status !== 'new';
  const { versionId } = await putVersion(tenant, siteId, doc, { yes });
  if (status === 'paused') await setStatus(tenant, siteId, 'paused');
  const host = await nameSite(tenant.tenantId, siteId, freeName());
  const token = await linkTo(tenant, versionId);
  const link = `https://${host}${PREVIEW_PATH}${token}`;
  return { siteId, versionId, host, picture, doc, token, link };
}

const PRIVATE = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' };
async function open(app: App, url: string): Promise<string> {
  const answer = await ask(app, url);
  expect(answer.status, url).toBe(200);
  const headers = headersOf(answer);
  expect(headers, url).toMatchObject({ ...PRIVATE, 'referrer-policy': 'no-referrer' });
  for (const kept of ['vercel-cdn-cache-control', 'etag', 'location', 'set-cookie']) {
    expect(Object.keys(headers), url).not.toContain(kept);
  }
  return answer.text();
}
async function isPlain404(app: App, url: string): Promise<void> {
  const answer = await ask(app, url);
  expect([answer.status, await answer.text()], url).toEqual([404, '404']);
}
/** Every address the page names, but the ones for a telephone, a letter and its own sections. */
const named = (html: string): string[] =>
  [...html.matchAll(/(?:href|src|srcSet|imageSrcSet|action)="([^"]+)"/g)]
    .flatMap(([, value = '']) => value.split(', ').map((part) => part.split(' ')[0] ?? ''))
    .filter((address) => !/^(?:tel:|mailto:|#)/.test(address));
const within = (html: string, one: Shown): string[] => {
  const all = named(html).map((address) => new URL(address, one.link).href);
  return all.filter((address) => new URL(address).host === one.host);
};

describe('a private link', () => {
  it.each(['new', 'paused', 'live'] as const)(
    'of a %s site: each page in each language, its style and its picture',
    async (status) => {
      const app = newApp();
      const one = await shown(status);
      const { doc, link } = one;
      const files = new Set<string>();
      for (const [n, language] of doc.languages.entries()) {
        for (const page of doc.pages) {
          const path = `${n === 0 ? '' : `/${language.toLowerCase()}`}${page.path === '/' ? '' : page.path}`;
          const html = await open(app, `${link}${path}`);
          expect(html).toContain(`<html lang="${language}"`);
          expect(html).toContain('<meta name="robots" content="noindex"/>');
          // Its links stay inside: every address at this host lies below the link, but the one to
          // report it, which names the version and never the token.
          const report = `https://${one.host}/_s/report?lang=${language}&amp;version=${one.versionId}`;
          const all = within(html, one);
          expect(all.filter((address) => address === report)).toHaveLength(1);
          for (const address of all.filter((each) => each !== report)) {
            expect(address === link || address.startsWith(`${link}/`), address).toBe(true);
            files.add(address);
          }
        }
      }
      // And each of them answers; none has a query, which at a public address is a 404 (below the
      // link, where nothing is kept, it changes nothing).
      for (const address of files) expect(address).not.toMatch(/[?#%]/);
      const asked = `${link}/_s/i/${one.picture}/480.webp?x=1`;
      expect(await open(app, asked)).toBe(`${status} 480`);
      const kinds = { style: 0, script: 0, picture: 0, page: 0 };
      for (const address of files) {
        const answer = await ask(app, address);
        expect(answer.status, address).toBe(200);
        expect(headersOf(answer), address).toMatchObject(PRIVATE);
        const type = answer.headers.get('content-type') ?? '';
        if (type.startsWith('text/css')) kinds.style += 1;
        else if (type.startsWith('text/javascript')) kinds.script += 1;
        else if (type.startsWith('text/html')) kinds.page += 1;
        else if (type === 'image/webp') {
          kinds.picture += 1;
          expect(await answer.text()).toMatch(new RegExp(`^${status} \\d+$`));
        }
      }
      expect(kinds).toMatchObject({ style: 1, script: 1 });
      expect(kinds.picture).toBeGreaterThan(1);
      expect(kinds.page).toBe(doc.pages.length * doc.languages.length);
      expect(await open(app, `${link}/_s/style/fonts/manrope-wght.woff2`)).toBe('manrope');
      // The public addresses of the same files follow the status of the site.
      const publicPicture = await ask(app, `https://${one.host}/_s/i/${one.picture}/480.webp`);
      expect(publicPicture.status).toBe(status === 'live' ? 200 : 404);
      expect((await ask(app, `https://${one.host}/`)).status).toBe(status === 'live' ? 200 : 404);
    },
  );

  it('and the public page name no width that is not answered, whatever the document claims', async () => {
    const app = newApp();
    const claimed = [300, 700, 1600, 5000];
    const siteId = newId();
    await tenantSql(t, 'client', [siteStatement(t.tenantId, siteId)]);
    const picture = await addPicture(t, siteId, 'small', [300]);
    let n = 0;
    const doc = JSON.parse(JSON.stringify(withPicture(picture)), (_, value) => {
      if (value?.image !== picture) return value;
      n += 1;
      return { ...value, width: claimed[n % claimed.length] };
    }) as SiteDoc;
    expect(n).toBeGreaterThanOrEqual(claimed.length);
    const { versionId } = await putVersion(t, siteId, doc);
    const site = `https://${await nameSite(t.tenantId, siteId, freeName())}`;
    const link = `${site}${PREVIEW_PATH}${await linkTo(t, versionId)}`;
    for (const start of [site, link]) {
      const sets = new Set<string>();
      const addresses = new Set<string>();
      for (const page of doc.pages) {
        const url = `${start}${page.path === '/' ? '' : page.path}`;
        const html = await (await ask(app, url)).text();
        for (const [, src = '', set = ''] of html.matchAll(
          /<img[^>]* src="([^"]+)" srcSet="([^"]+)"/g,
        )) {
          const candidates = set.split(', ').map((one) => one.split(' ')[0] ?? '');
          expect(new Set(candidates).size, set).toBe(candidates.length);
          expect(candidates).toContain(src);
          sets.add(set.replaceAll(/\S+\/(\d+\.webp)/g, '$1'));
          for (const address of [src, ...candidates]) addresses.add(new URL(address, url).href);
        }
      }
      expect([...sets].sort(), start).toEqual([
        '480.webp 300w',
        '480.webp 480w, 960.webp 700w',
        '480.webp 480w, 960.webp 960w, 1440.webp 1440w, 1920.webp 1600w',
        '480.webp 480w, 960.webp 960w, 1440.webp 1440w, 1920.webp 1920w',
      ]);
      expect(addresses.size).toBe(4);
      for (const address of addresses) {
        expect(address.startsWith(`${start}/`), address).toBe(true);
        const answer = await ask(app, address);
        expect([answer.status, await answer.text()], address).toEqual([200, 'small 300']);
      }
    }
  });

  it('shows the data of its loaders, and is shown when one fails, which is reported', async () => {
    const app = newApp();
    const { link, doc } = await shown('new');
    const contact = doc.pages.find(({ sections }) => sections.some((s) => s.part === 'contact'));
    const url = `${link}${contact?.path === '/' ? '' : contact?.path}`;
    expect(await open(app, url)).toContain('+46 8 111 11 11');
    profile.fails = true;
    reported.length = 0;
    expect(await open(app, url)).not.toContain('+46 8 111 11 11');
    expect(new Set(reported.map(String))).toEqual(new Set(['Error: no profile']));
  });

  it('with a slash at the end it is shown there: nothing sends on, for the address holds the token', async () => {
    const app = newApp();
    const { link } = await shown('new');
    const front = await open(app, link);
    expect(await open(app, `${link}/`)).toBe(front);
    expect(await open(app, `${link}/kontakt/`)).toBe(await open(app, `${link}/kontakt`));
    expect(await open(app, `${link}?a=b`)).toBe(front);
    for (const path of [
      '//kontakt',
      '/nothing',
      '/_s',
      '/_s/',
      '/_s/ticket',
      '/_s/form',
      '/%2Fkontakt',
    ]) {
      await isPlain404(app, `${link}${path}`);
    }
    const head = await ask(app, link, { method: 'HEAD' });
    expect([head.status, await head.text()]).toEqual([200, '']);
    expect((await ask(app, link, { method: 'POST' })).status).toBe(404);
  });

  it("on the site's own domain too, whose addresses it then names", async () => {
    const app = newApp();
    const one = await shown('live');
    const own = await nameSite(t.tenantId, one.siteId, ownName(), 'custom');
    const there = `https://${own}${PREVIEW_PATH}${one.token}`;
    const html = await open(app, there);
    expect([html.includes(`${there}/kontakt`), html.includes(one.host)]).toEqual([true, false]);
    // The free address shows it as well, and does not send on.
    expect(await open(app, one.link)).toContain(`${one.link}/kontakt`);
  });
});

describe('what a private link does not open', () => {
  /** What lies below a link: a page, the style, a font, the script, the picture. */
  async function below(app: App, one: Shown): Promise<string[]> {
    const html = await open(app, one.link);
    const files = within(html, one).filter((address) => address.includes('/_s/preview/'));
    const all = [
      ...files.filter((address) => /\.(?:css|js|webp)$/.test(address)),
      `${one.link}/kontakt`,
      one.link,
      `${one.link}/_s/i/${one.picture}/480.webp`,
      `${one.link}/_s/style/fonts/manrope-wght.woff2`,
    ];
    for (const address of all) await open(app, address);
    return all;
  }

  it('anything at another host: of the same tenant, of another, of nobody', async () => {
    const app = newApp();
    const one = await shown('live');
    const sister = await shown('live');
    const stranger = await shown('live', other);
    const all = await below(app, one);
    expect(all.length).toBeGreaterThan(6);
    for (const host of [sister.host, stranger.host, `nobody.${SITES}`]) {
      for (const address of all) await isPlain404(app, address.replace(one.host, host));
    }
  });

  it('after 7 days, and with another token', async () => {
    const app = newApp();
    const one = await shown('paused');
    const all = await below(app, one);
    const move = (by: string) =>
      tenantSql(t, 'migrator', [
        [
          `update tenant.site_previews set expires_at = expires_at + $3::interval
            where tenant_id = $1::uuid and version_id = $2::uuid`,
          [t.tenantId, one.versionId, by],
        ],
      ]);
    await move('-7 days');
    for (const address of all) await isPlain404(app, address);
    await move('1 minute');
    for (const address of all) await open(app, address);
    const wrong = `${one.token.slice(0, -1)}${one.token.endsWith('A') ? 'E' : 'A'}`;
    for (const address of all) await isPlain404(app, address.replace(one.token, wrong));
  });

  it('a picture only a draft names: not at its public address either, until the yes', async () => {
    const app = newApp();
    const { siteId, host } = await shown('live');
    const picture = await addPicture(t, siteId, 'draft');
    const loose = await addPicture(t, siteId, 'loose');
    const doc = withPicture(picture);
    const draft = await putVersion(t, siteId, doc, { number: 2, yes: false });
    const link = `https://${host}${PREVIEW_PATH}${await linkTo(t, draft.versionId)}`;
    const at = (start: string, id = picture) => `${start}/_s/i/${id}/480.webp`;
    const site = `https://${host}`;
    // `open` asks for `no-store` and `noindex, nofollow`.
    expect(await open(app, at(link))).toBe('draft 480');
    await isPlain404(app, at(site));
    const move = (by: string) =>
      tenantSql(t, 'migrator', [
        [
          `update tenant.site_previews set expires_at = expires_at + $3::interval
            where tenant_id = $1::uuid and version_id = $2::uuid`,
          [t.tenantId, draft.versionId, by],
        ],
      ]);
    await move('-7 days');
    for (const start of [link, site]) await isPlain404(app, at(start));
    await move('1 day');
    const sha256 = createHash('sha256').update(canonicalSite(doc), 'utf8').digest('hex');
    await tenantSql(t, 'client', [
      decisionStatement(t.tenantId, siteId, draft.versionId, newId(), 'yes', { sha256 }),
    ]);
    expect(await open(app, at(link))).toBe('draft 480');
    const shownNow = await ask(app, at(site));
    expect([shownNow.status, await shownNow.text()]).toEqual([200, 'draft 480']);
    expect(shownNow.headers.has('x-robots-tag')).toBe(false);
    // One that no version names is nowhere.
    for (const start of [link, site]) await isPlain404(app, at(start, loose));
  });

  it('while its version waits for staff', async () => {
    const app = newApp();
    const one = await shown('new');
    const all = await below(app, one);
    await inChange(t, (tx) => flagVersion(tx, one.versionId, ['fake_bank']));
    for (const address of all) await isPlain404(app, address);
    await clear(t, one.siteId, one.versionId);
    for (const address of all) await open(app, address);
  });

  it('on a stopped site', async () => {
    const one = await shown('live');
    const app = newApp();
    const all = await below(app, one);
    await setStatus(t, one.siteId, 'stopped');
    // The gate still has the status from before; the link asks by itself.
    for (const address of all) await isPlain404(app, address);
  });

  it('of another version, or a picture this one does not name', async () => {
    const app = newApp();
    const one = await shown('live');
    const second = await putVersion(t, one.siteId, example('restaurant'), {
      number: 2,
      live: false,
    });
    const link = `https://${one.host}${PREVIEW_PATH}${await linkTo(t, second.versionId)}`;
    const html = await open(app, link);
    expect(html).toContain(example('restaurant').name);
    expect(html).not.toContain(one.versionId);
    const style = (text: string) => text.match(/\/_s\/style\/[^"]+\.css/)?.[0] ?? '';
    const styles = [style(html), style(await open(app, one.link))];
    expect(new Set(styles).size).toBe(2);
    await open(app, `${link}${styles[0]}`);
    await open(app, `${one.link}${styles[1]}`);
    await isPlain404(app, `${link}${styles[1]}`);
    await isPlain404(app, `${one.link}${styles[0]}`);
    // One with the very same style sheet: its address is still that of the other version.
    const third = await putVersion(t, one.siteId, one.doc, { number: 3, live: false });
    const alike = `https://${one.host}${PREVIEW_PATH}${await linkTo(t, third.versionId)}`;
    await isPlain404(app, `${alike}${styles[1]}`);
    await open(app, `${alike}${styles[1]?.replace(one.versionId, third.versionId)}`);
    // The site's own picture, which only the first version shows; and one of the site in neither.
    await open(app, `${one.link}/_s/i/${one.picture}/480.webp`);
    await isPlain404(app, `${link}/_s/i/${one.picture}/480.webp`);
    const loose = await addPicture(t, one.siteId, 'loose');
    await isPlain404(app, `${one.link}/_s/i/${loose}/480.webp`);
  });
});

describe('public page and preview of the same version', () => {
  const paths = ['', '/kontakt'];

  it.each(['the public page', 'the preview'])(
    '%s first: neither shows in the other',
    async (who) => {
      const app = newApp();
      const one = await shown('live');
      const site = `https://${one.host}`;
      const both = async (path: string) => {
        const asked = {
          page: async () => {
            const answer = await ask(app, `${site}${path || '/'}`);
            expect(answer.headers.get('vercel-cdn-cache-control')).toBe(
              'max-age=60, stale-if-error=600',
            );
            expect(answer.headers.has('x-robots-tag')).toBe(false);
            return answer.text();
          },
          preview: () => open(app, `${one.link}${path}`),
        };
        if (who === 'the preview') {
          const preview = await asked.preview();
          return { preview, page: await asked.page() };
        }
        const page = await asked.page();
        return { page, preview: await asked.preview() };
      };
      for (const path of paths) {
        const first = await both(path);
        expect(first.page).not.toContain(one.token);
        expect(first.page).not.toContain('/_s/preview/');
        expect(first.page).not.toContain('content="noindex"');
        expect(first.preview).toContain(one.link);
        expect(first.preview).toContain('content="noindex"');
        // Again, both ways round, out of whatever was kept.
        expect(await both(path)).toEqual(first);
        // A second link to the version has addresses of its own.
        const token = await linkTo(t, one.versionId);
        const second = await open(app, `${site}${PREVIEW_PATH}${token}${path}`);
        expect(second).not.toContain(one.token);
        expect(second.replaceAll(token, one.token)).toBe(first.preview);
      }
    },
  );
});
