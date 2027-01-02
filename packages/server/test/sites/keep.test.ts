// What the site app keeps in memory and for how long (TWS1S08a1, packages/server/src/sites/pages.ts;
// autobuild/SPEC.md Q45.107), on a clock only the test moves: a page without a loader as long as its
// version, one with a loader 60 s, one with a live loader or of a picker that says so never; one
// case for each member of the key; the limit in bytes; a page asked for ten times at once. How
// often a page was made is counted at `renderPage`, which is watched and never replaced. Loaders and
// the picker stay registered, so this file runs in a module context of its own.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { PARTS, renderPage, type SiteDoc } from '@erp/site';
import { Hono } from 'hono';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSiteApp } from '../../src/sites/app.ts';
import { SITE_HOST_TTL_MS, siteHostResolver } from '../../src/sites/host.ts';
import { registerSiteLoader } from '../../src/sites/loaders.ts';
import {
  byteMemory,
  SITE_KEPT_BYTES,
  SITE_LOADED_TTL_MS,
  type SitePart,
  sitePages,
} from '../../src/sites/pages.ts';
import { setVersionPicker } from '../../src/sites/pick.ts';
import {
  aroundPage,
  createSiteGate,
  SITE_POINTER_TTL_MS,
  SITE_RUNTIME_TTL_MS,
} from '../../src/sites/serve.ts';
import {
  ask,
  example,
  type Online,
  onlineSite,
  ownName,
  putVersion,
  stillClock,
} from './serve-support.ts';
import {
  chooseUnpaid,
  nameSite,
  platformSql,
  removeSiteNames,
  removeUnpaidChoices,
  setFeatures,
  setOverdue,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

vi.mock('@erp/site', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/site')>();
  return { ...original, renderPage: vi.fn(original.renderPage) };
});
const rendered = vi.mocked(renderPage);
/** How many pages were made since the last question. */
const made = (): number => rendered.mock.calls.splice(0).length;

const PART = `sites.made${newId().slice(-6)}`;
const doc = example('consultancy');
const named = (name: string): SiteDoc => ({ ...doc, name });
const online: Online[] = [];
async function site(...args: Parameters<typeof onlineSite>): Promise<Online> {
  const one = await onlineSite(...args);
  online.push(one);
  return one;
}
const partsWith = (over: Record<string, Partial<SitePart>>): SitePart[] =>
  PARTS.map(({ key, feature, entitlement, data }) => ({
    key,
    feature,
    entitlement,
    data,
    ...over[key],
  }));

function appOn(parts?: readonly SitePart[]) {
  const { clock, now } = stillClock();
  return { app: createSiteApp({ routes: [], now, ...(parts ? { parts } : {}) }), clock };
}
type App = ReturnType<typeof appOn>['app'];
async function html(app: App, host: string, path = '/legal'): Promise<string> {
  const answer = await ask(app, `https://${host}${path}`);
  expect(answer.status, path).toBe(200);
  return answer.text();
}

/** What the stand-in for the profile of TWS4 says now, and how often it was asked. */
const profile = { phone: '+44 20 7946 0999', asked: 0, live: 0, waitMs: 0 };
beforeAll(() => {
  registerSiteLoader('profile.current', {
    live: false,
    async load() {
      profile.asked += 1;
      if (profile.waitMs > 0) await new Promise((done) => setTimeout(done, profile.waitMs));
      return { phone: profile.phone };
    },
  });
  registerSiteLoader('test.live', {
    live: true,
    async load() {
      profile.live += 1;
      return profile.live;
    },
  });
});
beforeEach(() => {
  rendered.mockClear();
  profile.asked = 0;
  profile.live = 0;
  profile.waitMs = 0;
});
afterAll(async () => {
  await removeSiteNames();
  await removeUnpaidChoices();
  for (const { t } of online) await purgeTenant(t.tenantId);
  await platformSql('delete from platform.features where key = $1', [PART]);
});

describe('how long', () => {
  it('a page without a loader: as long as its version', async () => {
    const { host } = await site(doc);
    const { app, clock } = appOn();
    const first = await html(app, host);
    clock.now += 30 * 86_400_000;
    expect(await html(app, host)).toBe(first);
    expect(made()).toBe(1);
  });

  it('a page with a loader: 60 s, and it may be kept by the network', async () => {
    const { host } = await site(doc);
    const { app, clock } = appOn();
    const url = `https://${host}/contact`;
    const answer = await ask(app, url);
    expect(answer.headers.get('vercel-cdn-cache-control')).toBe('max-age=60, stale-if-error=600');
    expect(await answer.text()).toContain('+44 20 7946 0999');
    const asked = profile.asked;
    expect(asked).toBeGreaterThan(0);
    profile.phone = '+44 20 7946 0998';
    clock.now += SITE_LOADED_TTL_MS - 1;
    expect(await html(app, host, '/contact')).toContain('+44 20 7946 0999');
    expect([profile.asked, made()]).toEqual([asked, 1]);
    clock.now += 1;
    expect(await html(app, host, '/contact')).toContain('+44 20 7946 0998');
    expect([profile.asked, made()]).toEqual([asked * 2, 1]);
  });

  it('the 60 s run from the question to the loader, not from its answer', async () => {
    const { host } = await site(doc);
    const { clock, now } = stillClock();
    const key = `test.slow${newId().slice(-6)}`;
    registerSiteLoader(key, {
      live: false,
      async load() {
        clock.now += 1_000;
        return 1;
      },
    });
    const app = createSiteApp({ routes: [], now, parts: partsWith({ legal: { data: [key] } }) });
    const sections = doc.pages.find((p) => p.path === '/legal')?.sections ?? [];
    const slow = sections.filter(({ part }) => part === 'legal').length * 1_000;
    await html(app, host);
    clock.now += SITE_LOADED_TTL_MS - slow - 1;
    await html(app, host);
    expect(made()).toBe(1);
    clock.now += 1;
    await html(app, host);
    expect(made()).toBe(1);
  });

  it('a page with a live loader: never', async () => {
    const { host } = await site(doc);
    const { app } = appOn(partsWith({ legal: { data: ['test.live'] } }));
    for (const n of [1, 2]) {
      const answer = await ask(app, `https://${host}/legal`);
      expect(answer.headers.get('cache-control')).toBe('no-store');
      expect(answer.headers.has('vercel-cdn-cache-control')).toBe(false);
      expect(answer.headers.has('etag')).toBe(false);
      expect(made(), String(n)).toBe(1);
    }
    expect(profile.live).toBeGreaterThan(1);
  });

  it('a page the picker marks: never, and one kept before is not handed out for it', async () => {
    const { host } = await site(doc);
    const { app } = appOn();
    await html(app, host);
    expect(made()).toBe(1);
    let keep = false;
    setVersionPicker(async (live) => ({ versionId: live.versionId, keep }));
    for (const _ of [1, 2]) {
      const answer = await ask(app, `https://${host}/legal`);
      expect(answer.headers.get('cache-control')).toBe('no-store');
      expect(made()).toBe(1);
    }
    keep = true;
    await html(app, host);
    expect(made()).toBe(0);
  });
});

describe('a name that goes while its page waits for a loader', () => {
  /** A site at its own domain, asked in the last moment its name is kept; the loader takes 2.9 s. */
  async function late(then: (own: string, a: Online) => Promise<unknown>) {
    const a = await site(named('Example Alpha'));
    const own = ownName();
    await nameSite(a.t.tenantId, a.siteId, own, 'custom');
    const { clock, now } = stillClock();
    const key = `test.late${newId().slice(-6)}`;
    let waits = false;
    registerSiteLoader(key, {
      live: false,
      async load() {
        if (waits) clock.now += 2_900;
        waits = false;
      },
    });
    const app = createSiteApp({ routes: [], now, parts: partsWith({ legal: { data: [key] } }) });
    await html(app, own, '/team');
    await platformApi().site_domain_deactivate(a.t.tenantId, own);
    await then(own, a);
    clock.now += SITE_HOST_TTL_MS - 1;
    waits = true;
    const answer = await ask(app, `https://${own}/legal`);
    expect(waits).toBe(false);
    return answer;
  }

  it('taken away: a 404, not a page the network keeps for 60 s more', async () => {
    const answer = await late(async () => {});
    expect([answer.status, await answer.text()]).toEqual([404, '404']);
  });

  it('moved to another tenant: the page of its site now', async () => {
    const b = await site(named('Example Beta'));
    const answer = await late((own) => nameSite(b.t.tenantId, b.siteId, own, 'custom'));
    expect(answer.status).toBe(200);
    const text = await answer.text();
    expect(text).toContain('Example Beta');
    expect(text).not.toContain('Example Alpha');
  });
});

describe('ten at once', () => {
  it('one page is made, with one question to its loaders', async () => {
    const { host } = await site(doc);
    const { app } = appOn();
    await html(app, host, '/contact');
    const once = profile.asked;
    profile.asked = 0;
    made();
    const { app: fresh } = appOn();
    // Long enough that all ten ask while the page is being made.
    profile.waitMs = 100;
    const all = await Promise.all(Array.from({ length: 10 }, () => html(fresh, host, '/contact')));
    expect(new Set(all).size).toBe(1);
    expect([made(), profile.asked]).toEqual([1, once]);
  });
});

/** Asks A, B, then A again: two pages are made, each its own, and both stay. */
async function apart(
  a: () => Promise<string>,
  b: () => Promise<string>,
): Promise<[string, string]> {
  made();
  const [first, second] = [await a(), await b()];
  expect(made()).toBe(2);
  expect(await a()).toBe(first);
  expect(await b()).toBe(second);
  expect(made()).toBe(0);
  return [first, second];
}

describe('what a kept page depends on is in its key', () => {
  it('the tenant: two with a site and a version of the same ids', async () => {
    const a = await site(named('Example Alpha'));
    const { siteId, versionId } = a;
    const b = await site(named('Example Beta'), { siteId, versionId });
    expect(b.t.tenantId).not.toBe(a.t.tenantId);
    const { app } = appOn();
    const [first, second] = await apart(
      () => html(app, a.host),
      () => html(app, b.host),
    );
    expect(first).toContain('Example Alpha');
    expect(first).not.toContain('Example Beta');
    expect(second).toContain('Example Beta');
    expect(second).not.toContain('Example Alpha');
  });

  it('the tenant: a name that goes to another one, with the same ids', async () => {
    const a = await site(named('Example Alpha'));
    const { siteId, versionId } = a;
    const b = await site(named('Example Beta'), { siteId, versionId });
    const { app, clock } = appOn();
    expect(await html(app, a.host)).toContain('Example Alpha');
    await platformApi().site_domain_deactivate(b.t.tenantId, b.host);
    await platformApi().site_domain_deactivate(a.t.tenantId, a.host);
    await nameSite(b.t.tenantId, siteId, a.host);
    clock.now += SITE_HOST_TTL_MS;
    const after = await html(app, a.host);
    expect(after).toContain('Example Beta');
    expect(after).not.toContain('Example Alpha');
  });

  it('the site: two of one tenant', async () => {
    const a = await site(named('Example Alpha'));
    const b = await site(named('Example Beta'), { t: a.t });
    const { app } = appOn();
    const [, second] = await apart(
      () => html(app, a.host),
      () => html(app, b.host),
    );
    expect(second).toContain('Example Beta');
  });

  it('the version: a new one is there after the 10 s of the pointer', async () => {
    const { t, siteId, host } = await site(named('Example Old'));
    const { app, clock } = appOn();
    await html(app, host);
    await putVersion(t, siteId, named('Example New'), { number: 2 });
    clock.now += SITE_POINTER_TTL_MS - 1;
    expect(await html(app, host)).toContain('Example Old');
    clock.now += 1;
    const after = await html(app, host);
    expect(after).toContain('Example New');
    expect(after).not.toContain('Example Old');
    expect(made()).toBe(2);
  });

  it('the page and the language', async () => {
    const { host } = await site(doc);
    const { app } = appOn();
    await apart(
      () => html(app, host, '/legal'),
      () => html(app, host, '/team'),
    );
    const [, swedish] = await apart(
      () => html(app, host, '/services'),
      () => html(app, host, '/sv/services'),
    );
    expect(swedish).toContain('<html lang="sv"');
  });

  it('the mode: made again when the tenant becomes `restricted`, and back', async () => {
    const { t, host } = await site(doc);
    const { app, clock } = appOn();
    const modeOf = () =>
      Object.values(rendered.mock.calls.at(-1)?.[0].data ?? {}).map((d) => d['site.mode']);
    await html(app, host);
    expect(new Set(modeOf())).toEqual(new Set(['open']));
    await setOverdue(t.tenantId, 15);
    clock.now += SITE_RUNTIME_TTL_MS;
    await html(app, host);
    expect(new Set(modeOf())).toEqual(new Set(['presentation']));
    expect(made()).toBe(2);
    await setOverdue(t.tenantId, null);
    clock.now += SITE_RUNTIME_TTL_MS;
    await html(app, host);
    expect(made()).toBe(0);
  });

  it('the mode: one kept as `presentation` is not given out as `pages`, nor the other way', async () => {
    const { t, host } = await site(doc);
    await chooseUnpaid(t.tenantId, 'keep');
    const { app, clock } = appOn();
    const modes: unknown[] = [];
    for (const days of [15, 31, 15, 31]) {
      await setOverdue(t.tenantId, days);
      clock.now += SITE_RUNTIME_TTL_MS;
      rendered.mockClear();
      await html(app, host);
      for (const [{ data }] of rendered.mock.calls) {
        modes.push(...new Set(Object.values(data ?? {}).map((d) => d['site.mode'])));
      }
    }
    // Made once in each mode, and both stay.
    expect(modes).toEqual(['presentation', 'pages']);
  });

  it('the main address: a site gets a domain, and loses it to its second one', async () => {
    const { t, siteId, host } = await site(doc);
    const { app, clock } = appOn();
    expect(await html(app, host)).toContain(`rel="canonical" href="https://${host}/legal"`);
    const [first, second] = [ownName(), ownName()];
    await nameSite(t.tenantId, siteId, first, 'custom');
    clock.now += SITE_HOST_TTL_MS;
    expect(await html(app, first)).toContain(`rel="canonical" href="https://${first}/legal"`);
    // The second domain shows the page of the first, whose addresses it carries.
    await nameSite(t.tenantId, siteId, second, 'custom');
    expect(await html(app, second)).toContain(`rel="canonical" href="https://${first}/legal"`);
    expect(made()).toBe(2);
    await platformApi().site_domain_deactivate(t.tenantId, first);
    clock.now += SITE_HOST_TTL_MS;
    const after = await html(app, second);
    expect(after).toContain(`rel="canonical" href="https://${second}/legal"`);
    expect(after).not.toContain(first);
  });

  it('the parts switched on: off and on again, within the 20 s of the features', async () => {
    const { t, host } = await site(doc);
    await setFeatures(t.tenantId, { [PART]: true });
    const { app, clock } = appOn(partsWith({ faq: { feature: PART } }));
    const whole = await html(app, host, '/services');
    expect(whole).toContain('part-faq');
    await setFeatures(t.tenantId, { [PART]: false });
    clock.now += SITE_RUNTIME_TTL_MS;
    expect(await html(app, host, '/services')).not.toContain('part-faq');
    await setFeatures(t.tenantId, { [PART]: true });
    clock.now += SITE_RUNTIME_TTL_MS;
    expect(await html(app, host, '/services')).toBe(whole);
    expect(made()).toBe(2);
  });

  it('the parts that ask for an entitlement: without it, and with it again', async () => {
    const { t, host } = await site(doc);
    // A part that is switched on everywhere, so that the entitlement alone tells the two pages apart.
    const { app, clock } = appOn(partsWith({ faq: { feature: null, entitlement: 'staff' } }));
    const pages: string[] = [];
    for (const staff of [false, true, false, true]) {
      await setFeatures(t.tenantId, { staff });
      clock.now += SITE_RUNTIME_TTL_MS;
      const text = await html(app, host, '/services');
      expect(text.includes('part-faq')).toBe(staff);
      pages.push(text);
    }
    // Each was made once, and stays beside the other.
    expect(pages.slice(2)).toEqual(pages.slice(0, 2));
    expect(made()).toBe(2);
  });

  it('the question on visits: before the switch, after it, and with the company shut out', async () => {
    const { t, host } = await site(doc);
    await chooseUnpaid(t.tenantId, 'keep');
    const { app, clock } = appOn();
    const seen: string[] = [];
    const now = async (tracking: boolean, days: number | null): Promise<string> => {
      await setFeatures(t.tenantId, { 'sites.tracking': tracking });
      await setOverdue(t.tenantId, days);
      clock.now += SITE_RUNTIME_TTL_MS;
      const text = await html(app, host);
      const asks = text.includes('data-module="visits"');
      seen.push(`${asks ? 'asks' : ''}${text.includes('id="visits-link"') ? ' links' : ''}`);
      return text;
    };
    const before = await now(false, null);
    const on = await now(true, null);
    await now(true, 15);
    await now(true, 31);
    await now(false, 31);
    expect(seen).toEqual(['', 'asks links', 'asks links', ' links', '']);
    expect(made()).toBe(5);
    // Each is kept beside the others, and is the page of its own state alone.
    expect(await now(false, null)).toBe(before);
    expect(await now(true, null)).toBe(on);
    expect(made()).toBe(0);
  });

  it('the question on visits: of two sites of one version id, only one has it', async () => {
    const a = await site(doc);
    const { siteId, versionId } = a;
    const b = await site(doc, { siteId, versionId });
    await setFeatures(a.t.tenantId, { 'sites.tracking': true });
    const { app } = appOn();
    const [first, second] = await apart(
      () => html(app, a.host),
      () => html(app, b.host),
    );
    expect(first).toContain('data-module="visits"');
    expect(second).not.toContain('visits');
  });

  it('with a loader also every feature, which the loader sees; without one not', async () => {
    const { t, host } = await site(doc);
    await setFeatures(t.tenantId, { [PART]: true });
    const { app, clock } = appOn();
    await html(app, host, '/contact');
    await html(app, host, '/legal');
    expect(made()).toBe(2);
    await setFeatures(t.tenantId, { [PART]: false });
    clock.now += SITE_RUNTIME_TTL_MS;
    await html(app, host, '/legal');
    expect(made()).toBe(0);
    await html(app, host, '/contact');
    expect(made()).toBe(1);
  });
});

describe('the limit in bytes', () => {
  it('what was not asked for the longest goes first; larger than all room is not kept', () => {
    const { clock, now } = stillClock();
    const memory = byteMemory<string>(3_000, now);
    memory.set('a', 'a', 700);
    memory.set('b', 'b', 700);
    memory.set('c', 'c', 700);
    expect(memory.bytes()).toBe(3 * (700 + 2 + 200));
    expect(memory.get('a')).toBe('a');
    memory.set('d', 'd', 700);
    expect(['a', 'b', 'c', 'd'].map((key) => memory.get(key))).toEqual(['a', undefined, 'c', 'd']);
    memory.set('huge', 'huge', 3_000);
    expect(memory.get('huge')).toBeUndefined();
    expect(memory.bytes()).toBe(3 * 902);
    // The same key again takes the place of the old one, and one that ran out gives its room back.
    memory.set('a', 'again', 100, 1_000);
    expect(memory.bytes()).toBe(2 * 902 + 302);
    clock.now += 1_000;
    expect(memory.get('a')).toBeUndefined();
    expect(memory.bytes()).toBe(2 * 902);
    for (let i = 0; i < 1_000; i++) memory.set(`k${i}`, 'k', i);
    expect(memory.bytes()).toBeLessThanOrEqual(3_000);
  });

  it('is 64 MB for a process, and the pages of the app stay under it', async () => {
    expect(SITE_KEPT_BYTES).toBe(64 * 1024 * 1024);
    const { host } = await site(doc);
    const { now } = stillClock();
    const gate = createSiteGate({ now, resolver: siteHostResolver({ now }) });
    const roomFor = (maxBytes: number) => {
      const pages = sitePages({ parts: PARTS, script: 'none', report: () => {}, now, maxBytes });
      return new Hono().get('*', aroundPage(gate, pages));
    };
    const rounds = async (app: Hono) => {
      made();
      for (const path of ['/legal', '/team', '/legal', '/team']) {
        expect((await ask(app, `https://${host}${path}`)).status).toBe(200);
      }
      return made();
    };
    expect(await rounds(roomFor(SITE_KEPT_BYTES))).toBe(2);
    expect(await rounds(roomFor(1_000))).toBe(4);
  });
});
