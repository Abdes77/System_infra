// Which website a hostname means (TWS1S03, packages/server/src/sites/host.ts; autobuild/SPEC.md
// Q45.106, Q45.107, Q45.114): an active name of either kind is found with its site, its main and its
// free address; pending, unknown and removed names, and names of workspaces and portals, are not; a
// found name is kept 30 s, that there is none 5 s; `isOwnSite`; every answer of `sitesDomainProblem`.
// Time and reader are injected, never a module mock. Tenants and names of this file only.
import { platformApi, type SiteHostRow } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { portalHostFor } from '../../src/portal/domain.ts';
import {
  dropSiteHost,
  isOwnSite,
  NO_SITE_MAX,
  NO_SITE_TTL_MS,
  resolveSiteHost,
  SITE_HOST_TTL_MS,
  type SiteHostRead,
  siteHostResolver,
  sitesDomain,
  sitesDomainProblem,
} from '../../src/sites/host.ts';
import { nameSite, platformSql, removeSiteNames, setTenantStatus } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const run = newId().replaceAll('-', '').slice(-10);
/** A domain for free addresses and one for the tenants' own, of this file only. */
const SITES = `sites${run}.example.test`;
const free = (label: string): string => `${label}.${SITES}`;
const own = (label: string): string => `${label}.sh${run}.example.test`;
const api = platformApi();

let a: TestTenant;
let b: TestTenant;
let closed: TestTenant;
const site = { a: newId(), a2: newId(), b: newId(), closed: newId() };
const names = {
  free: free('plumbing'),
  own: own('www'),
  second: own('shop'),
  pending: own('pending'),
  only: own('only'),
  b: free('bakery'),
  closed: free('gone'),
  portal: own('help'),
  workspace: own('crm'),
};

beforeAll(async () => {
  [a, b, closed] = await Promise.all([createTestTenant(), createTestTenant(), createTestTenant()]);
  await nameSite(a.tenantId, site.a, names.free);
  await nameSite(a.tenantId, site.a, names.own, 'custom');
  await nameSite(a.tenantId, site.a, names.second, 'custom');
  await nameSite(a.tenantId, site.a, names.pending, 'custom', 'pending');
  await nameSite(a.tenantId, site.a2, names.only, 'custom');
  await nameSite(b.tenantId, site.b, names.b);
  await nameSite(closed.tenantId, site.closed, names.closed);
  await setTenantStatus(closed.tenantId, 'closed');
  await api.portal_domain_request(a.tenantId, names.portal);
  await api.portal_domain_activate(a.tenantId, names.portal);
  await api.domain_request(a.tenantId, names.workspace);
  await api.domain_activate(a.tenantId, names.workspace);
});

afterAll(async () => {
  await removeSiteNames();
  await api.portal_domain_deactivate(a.tenantId, names.portal).catch(() => {});
  await platformSql('delete from platform.tenant_domains where hostname = $1', [names.workspace]);
  for (const t of [a, b, closed]) if (t) await purgeTenant(t.tenantId);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** A resolver on a clock of its own that counts what it asks the database. */
function counted(read: SiteHostRead = (hostname) => api.site_host(hostname)) {
  const asked: string[] = [];
  const clock = { now: 1_000_000 };
  const resolver = siteHostResolver({
    now: () => clock.now,
    read: (hostname) => {
      asked.push(hostname);
      return read(hostname);
    },
  });
  return { resolver, asked, clock };
}

describe('resolveSiteHost', () => {
  it('finds the site of a free address and of an own domain, with its main and free address', async () => {
    const found = { mainHost: names.own, freeHost: names.free, tenantStatus: 'active' };
    for (const [host, kind] of [
      [names.free, 'subdomain'],
      [names.own, 'custom'],
      [names.second, 'custom'],
    ] as const) {
      expect(await resolveSiteHost(host), host).toEqual({
        site: { tenantId: a.tenantId, siteId: site.a, host },
        kind,
        ...found,
      });
    }
    expect(await resolveSiteHost(names.only)).toMatchObject({
      site: { siteId: site.a2 },
      mainHost: names.only,
      freeHost: null,
    });
    expect(await resolveSiteHost(names.b)).toMatchObject({
      site: { tenantId: b.tenantId, siteId: site.b },
      mainHost: names.b,
      freeHost: names.b,
    });
  });

  it('takes a port, a trailing dot and upper case as the same name', async () => {
    const { resolver, asked } = counted();
    for (const host of [
      names.free,
      names.free.toUpperCase(),
      `${names.free}:3103`,
      `${names.free}.`,
      ` ${names.free.toUpperCase()}.:8443 `,
    ]) {
      expect((await resolver.get(host))?.site, host).toEqual({
        tenantId: a.tenantId,
        siteId: site.a,
        host: names.free,
      });
    }
    expect(asked).toEqual([names.free]);
  });

  it('does not find a pending or unknown name; the name of a closed tenant is found as closed', async () => {
    expect(await resolveSiteHost(names.pending)).toBeNull();
    expect(await resolveSiteHost(own('nobody'))).toBeNull();
    expect(await resolveSiteHost(SITES)).toBeNull();
    expect(await resolveSiteHost(`x.${names.free}`)).toBeNull();
    expect((await resolveSiteHost(names.closed))?.tenantStatus).toBe('closed');
  });

  it("does not find a workspace's name or a portal's, default or own", async () => {
    expect((await api.resolve_host(names.workspace))?.tenantId).toBe(a.tenantId);
    expect((await api.portal_domain_resolve(names.portal))?.tenantId).toBe(a.tenantId);
    for (const host of [a.host, names.workspace, portalHostFor(a.subdomain), names.portal]) {
      expect(await resolveSiteHost(host), host).toBeNull();
    }
  });

  it('asks the database nothing for what is no hostname', async () => {
    const { resolver, asked } = counted();
    for (const host of [
      '',
      ' ',
      '.',
      `${names.free}..`,
      `.${names.free}`,
      `${names.free}/path`,
      `${names.free}?__tenant=${b.subdomain}`,
      `https://${names.free}`,
      `user@${names.free}`,
      'not a host',
      'münchen.example.test',
      `${'a'.repeat(64)}.example.test`,
      `${'a.'.repeat(130)}test`,
    ]) {
      expect(await resolver.get(host), host).toBeNull();
    }
    expect(asked).toEqual([]);
  });

  it('works on a local stack, where the sites lie under the domain of the app', async () => {
    vi.stubEnv('APP_DOMAIN', 'localhost:3000');
    vi.stubEnv('TENANT_DOMAIN', '');
    vi.stubEnv('SITES_DOMAIN', 'sites.localhost:3103');
    expect(sitesDomain()).toBe('sites.localhost');
    expect(sitesDomainProblem()).toBeNull();
    const host = await nameSite(b.tenantId, newId(), `local-${run}.sites.localhost`);
    expect((await resolveSiteHost(`${host}:3103`))?.site).toMatchObject({
      tenantId: b.tenantId,
      host,
    });
    expect(await isOwnSite(`${host}:3103`)).toBe(true);
  });
});

describe('what is kept', () => {
  it('a found name for 30 s, counted from the question', async () => {
    const { resolver, asked, clock } = counted();
    await resolver.get(names.free);
    clock.now += SITE_HOST_TTL_MS - 1;
    await resolver.get(names.free);
    expect(asked).toHaveLength(1);
    clock.now += 1;
    await resolver.get(names.free);
    expect(asked).toHaveLength(2);

    // A slow answer is not kept longer than a fast one.
    const slow = counted(async (hostname) => {
      slow.clock.now += 5_000;
      return api.site_host(hostname);
    });
    await slow.resolver.get(names.free);
    slow.clock.now += SITE_HOST_TTL_MS - 5_000;
    await slow.resolver.get(names.free);
    expect(slow.asked).toHaveLength(2);
  });

  it('that there is no such name for 5 s, counted from the question', async () => {
    const { resolver, asked, clock } = counted();
    const random = Array.from({ length: 5 }, () => own(newId().slice(-12)));
    for (const host of [...random, ...random, names.pending, names.pending.toUpperCase()]) {
      expect(await resolver.get(host)).toBeNull();
    }
    expect(asked).toEqual([...random, names.pending]);
    clock.now += NO_SITE_TTL_MS - 1;
    await resolver.get(names.pending);
    expect(asked).toHaveLength(6);
    clock.now += 1;
    await resolver.get(names.pending);
    expect(asked).toHaveLength(7);

    const slow = counted(async () => {
      slow.clock.now += NO_SITE_TTL_MS;
      return null;
    });
    await slow.resolver.get(names.pending);
    await slow.resolver.get(names.pending);
    expect(slow.asked).toHaveLength(2);
  });

  it('a name that becomes one is there after 5 s at the latest, or at once after dropSiteHost', async () => {
    for (const dropped of [true, false]) {
      const { resolver, clock } = counted();
      const host = own(`later-${dropped}`);
      expect(await resolver.get(host)).toBeNull();
      await nameSite(b.tenantId, newId(), host, 'custom');
      expect(await resolver.get(host)).toBeNull();
      if (dropped) dropSiteHost(host);
      else clock.now += NO_SITE_TTL_MS;
      expect((await resolver.get(host))?.site).toMatchObject({ tenantId: b.tenantId, host });
    }
  });

  it('of the names that are none the newest only', async () => {
    const { resolver, asked } = counted(async () => null);
    const many = Array.from({ length: NO_SITE_MAX + 1 }, (_, i) => `n${i}.example.test`);
    for (const host of many) await resolver.get(host);
    asked.length = 0;
    for (const host of [many.at(-1), many[1], many[0]]) await resolver.get(host ?? '');
    expect(asked).toEqual([many[0]]);
  });

  it('a removed name is gone after dropSiteHost, and no other name leads to it', async () => {
    const siteId = newId();
    const address = await nameSite(b.tenantId, siteId, free('florist'));
    const removed = await nameSite(b.tenantId, siteId, own('florist'), 'custom');
    const { resolver } = counted();
    expect((await resolver.get(removed))?.site.siteId).toBe(siteId);
    expect((await resolver.get(address))?.mainHost).toBe(removed);
    expect((await resolveSiteHost(removed))?.site.siteId).toBe(siteId);
    await api.site_domain_deactivate(b.tenantId, removed);
    // Until it is dropped, or for 30 s, it is still known here, as in every other process.
    expect(await resolver.get(removed)).not.toBeNull();
    dropSiteHost(`${removed.toUpperCase()}.:8443`);
    expect(await resolver.get(removed)).toBeNull();
    expect(await resolveSiteHost(removed)).toBeNull();
    expect((await resolver.get(address))?.mainHost).toBe(address);
  });

  it('a read the drop overtook is not kept', async () => {
    const row: SiteHostRow = {
      tenantId: a.tenantId,
      siteId: site.a,
      tenantStatus: 'active',
      kind: 'custom',
      mainHostname: names.own,
      freeHostname: names.free,
    };
    let answer: (row: SiteHostRow | null) => void = () => {};
    const { resolver, asked, clock } = counted(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const underWay = resolver.get(names.own);
    dropSiteHost(names.own);
    // A second question, asked after the drop, makes the new cache before the old answer comes.
    const answerOld = answer;
    const after = resolver.get(names.own);
    answer(null);
    expect(await after).toBeNull();
    answerOld(row);
    expect(await underWay).not.toBeNull();
    // Once the second answer is no longer kept either.
    clock.now += NO_SITE_TTL_MS;
    const again = resolver.get(names.own);
    answer(null);
    expect(await again).toBeNull();
    expect(asked).toHaveLength(3);
  });

  it('many who ask for one name at once wait for one answer; another name has its own', async () => {
    const { resolver, asked } = counted();
    const nobody = free('nobody-at-once');
    const many = (name: string) =>
      Promise.all(Array.from({ length: 30 }, () => resolver.get(name)));
    const [found, none, other] = await Promise.all([many(names.free), many(nobody), many(names.b)]);
    expect(new Set(found.map((h) => h?.site.siteId))).toEqual(new Set([site.a]));
    expect(new Set(none)).toEqual(new Set([null]));
    expect(new Set(other.map((h) => h?.site.siteId))).toEqual(new Set([site.b]));
    expect(asked.sort()).toEqual([names.free, nobody, names.b].sort());
  });

  it('who asks after a drop, or long after the question, waits for no answer from before', async () => {
    const answers: ((row: SiteHostRow | null) => void)[] = [];
    const { resolver, asked, clock } = counted(
      () =>
        new Promise((resolve) => {
          answers.push(resolve);
        }),
    );
    const first = resolver.get(names.own);
    dropSiteHost(names.own);
    const second = resolver.get(names.own);
    const third = resolver.get(names.own);
    expect(asked).toHaveLength(2);
    // The end of the first leaves the second the one to wait for.
    answers[0]?.(null);
    await first;
    const fourth = resolver.get(names.own);
    expect(asked).toHaveLength(2);
    clock.now += NO_SITE_TTL_MS;
    const late = resolver.get(names.own);
    expect(asked).toHaveLength(3);
    for (const answer of answers) answer(null);
    expect(await Promise.all([second, third, fourth, late])).toEqual([null, null, null, null]);
  });

  it('an error fails all who waited for it', async () => {
    const { resolver, asked } = counted(() => Promise.reject(new Error('no database')));
    const all = await Promise.allSettled([1, 2, 3].map(() => resolver.get(names.free)));
    expect(all.map((one) => one.status)).toEqual(Array(3).fill('rejected'));
    expect(asked).toHaveLength(1);
    await expect(resolver.get(names.free)).rejects.toThrow('no database');
    expect(asked).toHaveLength(2);
  });

  it('an error throws and is not kept', async () => {
    let down = true;
    const { resolver } = counted((hostname) =>
      down ? Promise.reject(new Error('no database')) : api.site_host(hostname),
    );
    await expect(resolver.get(names.free)).rejects.toThrow('no database');
    down = false;
    expect((await resolver.get(names.free))?.site.siteId).toBe(site.a);
  });
});

describe('isOwnSite', () => {
  it('isOwnSite: at or under SITES_DOMAIN, else an active name of any tenant', async () => {
    vi.stubEnv('SITES_DOMAIN', `${SITES.toUpperCase()}:3103`);
    for (const host of [
      SITES,
      `${SITES}.`,
      free('nobody-has-this'),
      `x.y.${SITES}`,
      `with_underscore.${SITES}`,
      names.own,
      names.own.toUpperCase(),
      names.only,
      names.b,
      names.closed,
    ]) {
      expect(await isOwnSite(host), host).toBe(true);
    }
    for (const host of [
      `not${SITES}`,
      `${SITES}.example.org`,
      'example.test',
      names.pending,
      own('nobody'),
      `x.${names.own}`,
      a.host,
      names.portal,
      names.workspace,
      '',
    ]) {
      expect(await isOwnSite(host), host).toBe(false);
    }
  });

  it('isOwnSite without SITES_DOMAIN knows the active names and nothing else', async () => {
    vi.stubEnv('SITES_DOMAIN', '');
    expect(await isOwnSite(names.free)).toBe(true);
    expect(await isOwnSite(free('nobody-has-this'))).toBe(false);
    expect(await isOwnSite('')).toBe(false);
  });
});

describe('sitesDomainProblem', () => {
  const env = (values: Record<string, string>): void => {
    for (const [key, value] of Object.entries({
      APP_ENV: 'development',
      VERCEL_ENV: '',
      APP_DOMAIN: 'app.example',
      TENANT_DOMAIN: 'work.example',
      PORTAL_DOMAIN: 'clients.example',
      SITES_DOMAIN: 'pages.example',
      ...values,
    })) {
      vi.stubEnv(key, value);
    }
  };
  const nested: [Record<string, string>, string][] = [
    [{ SITES_DOMAIN: 'app.example' }, 'SITES_DOMAIN equals APP_DOMAIN'],
    [{ SITES_DOMAIN: 'Work.Example.' }, 'SITES_DOMAIN equals TENANT_DOMAIN'],
    [{ SITES_DOMAIN: 'clients.example:3103' }, 'SITES_DOMAIN equals PORTAL_DOMAIN'],
    [{ SITES_DOMAIN: 'sites.app.example' }, 'SITES_DOMAIN lies under APP_DOMAIN'],
    [{ SITES_DOMAIN: 'sites.work.example' }, 'SITES_DOMAIN lies under TENANT_DOMAIN'],
    [{ SITES_DOMAIN: 'a.b.clients.example' }, 'SITES_DOMAIN lies under PORTAL_DOMAIN'],
    [{ APP_DOMAIN: 'app.pages.example' }, 'APP_DOMAIN lies under SITES_DOMAIN'],
    [{ TENANT_DOMAIN: 'work.pages.example' }, 'TENANT_DOMAIN lies under SITES_DOMAIN'],
    [{ PORTAL_DOMAIN: 'clients.pages.example' }, 'PORTAL_DOMAIN lies under SITES_DOMAIN'],
    // The portal's domain when it is not set: `portal.<tenant domain>`.
    [
      { PORTAL_DOMAIN: '', TENANT_DOMAIN: '', SITES_DOMAIN: 'portal.app.example' },
      'SITES_DOMAIN lies under APP_DOMAIN',
    ],
  ];

  it('missing or no hostname: in every environment', () => {
    for (const place of [{}, { APP_ENV: 'production' }, { VERCEL_ENV: 'production' }]) {
      for (const value of ['', '  ', ':3103']) {
        env({ ...place, SITES_DOMAIN: value });
        expect(sitesDomainProblem(), value).toBe('SITES_DOMAIN is not set');
        expect(sitesDomain()).toBe('');
      }
      for (const value of [
        'https://pages.example',
        '.pages.example',
        'pages example',
        'a_b.example',
      ]) {
        env({ ...place, SITES_DOMAIN: value });
        expect(sitesDomainProblem(), value).toBe('SITES_DOMAIN is not a hostname');
      }
      env(place);
      expect(sitesDomainProblem()).toBeNull();
    }
  });

  it('beside, under or above our other domains: only where the production rules apply', () => {
    for (const [values, problem] of nested) {
      for (const place of [{ APP_ENV: 'production' }, { APP_ENV: '', VERCEL_ENV: 'production' }]) {
        env({ ...values, ...place });
        expect(sitesDomainProblem(), JSON.stringify(values)).toBe(problem);
      }
      env(values);
      expect(sitesDomainProblem(), JSON.stringify(values)).toBeNull();
    }
    // A name that only ends alike is a domain apart.
    env({ APP_ENV: 'production', SITES_DOMAIN: 'myapp.example' });
    expect(sitesDomainProblem()).toBeNull();
  });
});
