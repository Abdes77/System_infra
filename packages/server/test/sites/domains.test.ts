// A website's names (track TWS1, autobuild/SPEC.md Q45.105): a domain of the tenant's own, requested,
// verified and removed as the workspace's and the portal's are, on the hosting project `site`; the
// free address under SITES_DOMAIN; that no surface hands out a name of another or of ours; and the
// clock rules of the job `domain-recheck`, as portal-rules.test.ts proves them for the portal's.
// The clock: `advance` moves every clock of the tenant's website names back by the span. Tenants,
// names and domains of this file only.
import { isReservedSubdomain, platformApi, processOutbox } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import {
  addDomain,
  HostingConflictError,
  HostingUnavailableError,
  mockHostedDomains,
  removeDomain,
} from '../../src/adapters/hosting.ts';
import { jobs, outboxHandlers } from '../../src/cron.ts';
import {
  DOMAINS_PER_CALL,
  type DomainJobHosting,
  type DomainSurface,
  domainRecheckJob,
  listDomainsOn,
  PORTAL_DOMAINS,
  removeDomainOn,
  requestDomainOn,
  verifyDomainOn,
  WORKSPACE_DOMAINS,
} from '../../src/custom-domains.ts';
import { proofRecord, setMockTxtRecords } from '../../src/domain-proof.ts';
import { SITE_DOMAINS_PER_SITE } from '../../src/sites/domains.ts';
import {
  claimSiteSubdomain,
  releaseSiteSubdomain,
  resolveSiteHost,
  SiteDomainMissingError,
  siteDomainRules,
  siteDomainsAvailable,
  siteDomainsOn,
} from '../../src/sites/index.ts';
import { seedTenant } from '../../src/testing.ts';
import { crmWorkspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const run = unique('wsd');
/** A name of this file: under a parent no tenant's subdomain address has. */
const name = (label: string): string => `${label}.${run}.example.test`;
const SITES = `sites-${run}.example.test`;

interface Side {
  tenantId: string;
  owner: string;
}
/** A is a CRM workspace (its admin gets the mail), B a plain tenant; neither has a site's feature yet. */
let a: Side;
let b: Side;
let plain: Side;

async function plainSide(label: string): Promise<Side> {
  const owner = `${label}-owner-${run}@example.test`;
  const seeded = await seedTenant({
    subdomain: unique(`wsd${label}`),
    plan: 'standard',
    users: [owner],
  });
  return { tenantId: seeded.tenantId, owner };
}

beforeAll(async () => {
  const workspace = await crmWorkspace();
  a = { tenantId: workspace.tenantId, owner: workspace.members.admin.email };
  b = await plainSide('b');
  plain = await plainSide('p');
  await grantTenantFeature(a.tenantId, 'sites.domains');
  await grantTenantFeature(b.tenantId, 'sites.domains');
}, 60_000);

const asMigrator = <T>(text: string, params: unknown[]): Promise<T[]> =>
  withConn('migrator', 'platform', (c) => c.query(text, params) as Promise<T[]>);

/** Takes off every name of this file's tenants. */
async function clear(): Promise<void> {
  const ids = [a.tenantId, b.tenantId, plain.tenantId];
  await asMigrator('delete from platform.site_domains where tenant_id = any($1::uuid[])', [ids]);
  await asMigrator('delete from platform.portal_domains where tenant_id = any($1::uuid[])', [ids]);
  await asMigrator(
    `delete from platform.tenant_domains where tenant_id = any($1::uuid[]) and kind = 'custom'`,
    [ids],
  );
}

beforeEach(async () => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  await clear();
});
afterEach(() => {
  setMockTxtRecords({});
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(clear);

const actor = { userId: newId(), staffId: null, requestId: `wsd-${run}` };

interface Row {
  hostname: string;
  site_id: string;
  kind: string;
  status: string;
  checked_at: Date | null;
  failing_since: Date | null;
}
const rowsOf = (t: Side) =>
  asMigrator<Row>(
    `select hostname, site_id, kind, status, checked_at, failing_since
       from platform.site_domains where tenant_id = $1::uuid order by hostname`,
    [t.tenantId],
  );
const rowOf = async (t: Side, hostname: string) =>
  (await rowsOf(t)).find((r) => r.hostname === hostname);

/** A query in the tenant's database as the migrator. */
async function inTenant<T>(t: Side, text: string, params: unknown[]): Promise<T[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const rows = (await c.query(text, params)) as T[];
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}
const auditOf = (t: Side, hostname: string) =>
  inTenant<{ action: string; kind: string; detail: Record<string, unknown> }>(
    t,
    `select action, object_kind as kind, detail from tenant.audit_log
      where tenant_id = $1::uuid and object_id = $2 order by at, id`,
    [t.tenantId, hostname],
  );
const actionsOf = async (t: Side, hostname: string) =>
  (await auditOf(t, hostname)).map((r) => r.action);
const eventsOf = async (t: Side, hostname: string) =>
  inTenant<{ topic: string; payload: Record<string, unknown> }>(
    t,
    `select topic, payload from tenant.outbox
      where tenant_id = $1::uuid and payload->>'hostname' = $2 order by created_at, id`,
    [t.tenantId, hostname],
  );

const request = (t: Side, siteId: string, hostname: string) =>
  requestDomainOn(siteDomainsOn(siteId), t.tenantId, actor, hostname);
const verify = (t: Side, siteId: string, hostname: string) =>
  verifyDomainOn(siteDomainsOn(siteId), t.tenantId, actor, hostname);
const remove = (t: Side, siteId: string, hostname: string) =>
  removeDomainOn(siteDomainsOn(siteId), t.tenantId, actor, hostname);
const list = (t: Side, siteId: string) => listDomainsOn(siteDomainsOn(siteId), t.tenantId);

/** Takes `hostnames` off the mock hosting again. */
async function unhost(...hostnames: string[]): Promise<void> {
  for (const project of ['client', 'portal', 'site'] as const) {
    for (const hostname of hostnames) await removeDomain(hostname, project);
  }
}

describe("a website's own domain", () => {
  it('is requested, gets its record, verifies to active and is removed', async () => {
    const site = newId();
    const n = name('www');
    const requested = await request(a, site, ` ${n.toUpperCase()}. `);
    expect(requested).toMatchObject({
      hostname: n,
      status: 'pending',
      verifiedAt: null,
      expiresAt: expect.any(String),
      record: { type: 'CNAME', name: n },
    });
    expect(await list(a, site)).toEqual([requested]);
    // The site id in upper case is the same site.
    expect(await list(a, site.toUpperCase())).toEqual([requested]);
    expect(mockHostedDomains('site')).toContain(n);
    expect(mockHostedDomains('client')).not.toContain(n);
    expect(mockHostedDomains('portal')).not.toContain(n);

    expect(await verify(a, site, n)).toMatchObject({ status: 'pending', record: { name: n } });
    expect(await resolveSiteHost(n)).toBeNull();

    vi.stubEnv('HOSTING_MOCK_VERIFIED', n);
    expect(await verify(a, site, n)).toMatchObject({ status: 'active', record: null });
    expect((await resolveSiteHost(n))?.site).toMatchObject({ tenantId: a.tenantId, siteId: site });

    expect(await remove(a, site, n)).toBe(true);
    // Gone in this process at once, although its host was kept.
    expect(await resolveSiteHost(n)).toBeNull();
    expect(await list(a, site)).toEqual([]);
    expect(mockHostedDomains('site')).not.toContain(n);
    expect(await auditOf(a, n)).toEqual([
      { action: 'site.domain.request', kind: 'site_domain', detail: { hostname: n } },
      { action: 'site.domain.activate', kind: 'site_domain', detail: { hostname: n } },
      { action: 'site.domain.remove', kind: 'site_domain', detail: { hostname: n } },
    ]);
    expect((await eventsOf(a, n)).map((e) => e.topic)).toEqual([
      'site.domain.request',
      'site.domain.activate',
      'site.domain.remove',
    ]);
    expect(await remove(a, site, n)).toBe(false);
    expect(await verify(a, site, n)).toBeNull();
  });

  it('a free address is there at once in this process, also when it was asked for before', async () => {
    const host = `at-once-${run}.${SITES}`;
    expect(await resolveSiteHost(host)).toBeNull();
    const site = newId();
    expect(await claimSiteSubdomain(a.tenantId, site, `At once ${run}`)).toBe(host);
    expect((await resolveSiteHost(host))?.site).toMatchObject({ siteId: site });
  });

  it('takes three names for one site, and not a fourth', async () => {
    const site = newId();
    const names = [1, 2, 3].map((i) => name(`three${i}`));
    expect(names).toHaveLength(SITE_DOMAINS_PER_SITE);
    for (const n of names) await request(a, site, n);
    await expect(request(a, site, name('four'))).rejects.toMatchObject({
      code: 'TOO_MANY_DOMAINS',
    });
    expect((await list(a, site)).map((d) => d.hostname).sort()).toEqual(names);
    // The free address is none of the three, and another site has its own count.
    await claimSiteSubdomain(a.tenantId, site, 'Three Names');
    await request(a, newId(), name('four'));
    await unhost(...names, name('four'));
  });

  it("is not found by another site of the tenant, and neither is the site's free address", async () => {
    const site = newId();
    const other = newId();
    const n = name('mine');
    await request(a, site, n);
    const free = await claimSiteSubdomain(a.tenantId, site, 'Mine Only');
    vi.stubEnv('HOSTING_MOCK_VERIFIED', n);
    expect(await list(a, other)).toEqual([]);
    expect(await verify(a, other, n)).toBeNull();
    expect(await remove(a, other, n)).toBe(false);
    await expect(request(a, other, n)).rejects.toMatchObject({ code: 'HOSTNAME_TAKEN' });
    expect(await rowOf(a, n)).toMatchObject({ status: 'pending', site_id: site });
    expect(mockHostedDomains('site')).toContain(n);
    for (const owner of [site, other]) {
      expect((await list(a, owner)).map((d) => d.hostname)).not.toContain(free);
      expect(await verify(a, owner, free)).toBeNull();
      expect(await remove(a, owner, free)).toBe(false);
    }
    expect(await rowOf(a, free)).toMatchObject({ kind: 'subdomain', status: 'active' });
    await unhost(n);
  });

  it('is unavailable without the id of its hosting project', async () => {
    const site = newId();
    const n = name('noproject');
    await request(a, site, n);
    vi.stubEnv('HOSTING_API_TOKEN', 'test-token');
    vi.stubEnv('HOSTING_PROJECT_ID', 'prj_client');
    vi.stubEnv('HOSTING_PORTAL_PROJECT_ID', 'prj_portal');
    vi.stubEnv('HOSTING_SITE_PROJECT_ID', '');
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (input: URL | string | Request) => {
      calls.push(String(input instanceof Request ? input.url : input));
      return new Response('{}', { status: 200 });
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(siteDomainsAvailable()).toBe(false);
    await expect(request(a, site, name('noproject2'))).rejects.toBeInstanceOf(
      HostingUnavailableError,
    );
    expect(await verify(a, site, n)).toBeNull();
    expect((await list(a, site)).map((d) => d.record)).toEqual([null]);
    expect(await remove(a, site, n)).toBe(true);
    expect(calls).toEqual([]);
    vi.stubEnv('HOSTING_SITE_PROJECT_ID', 'prj_site');
    expect(siteDomainsAvailable()).toBe(true);
    await unhost(n);
  });
});

/** The three surfaces; the websites' for a site of their own. */
const surfaces = (): DomainSurface[] => [WORKSPACE_DOMAINS, PORTAL_DOMAINS, siteDomainsOn(newId())];

describe('a name has one owner, and none of ours is given away', () => {
  it('refuses a name another tenant, a workspace or a portal holds', async () => {
    const [workspace, portal, website] = surfaces() as [
      DomainSurface,
      DomainSurface,
      DomainSurface,
    ];
    const held: [DomainSurface, string][] = [
      [website, name('by-site')],
      [workspace, name('by-workspace')],
      [portal, name('by-portal')],
    ];
    for (const [surface, n] of held) await requestDomainOn(surface, b.tenantId, actor, n);
    for (const [, n] of held) {
      // The other tenant, and the holder's own tenant on another surface or site.
      for (const t of [a, b]) {
        for (const surface of surfaces()) {
          await expect(
            requestDomainOn(surface, t.tenantId, actor, n.toUpperCase()),
            `${surface.label} ${n}`,
          ).rejects.toMatchObject({ code: 'HOSTNAME_TAKEN' });
        }
      }
    }
    await unhost(...held.map(([, n]) => n));
  });

  it('refuses a name at or under each of our four domains, on each surface', async () => {
    vi.stubEnv('APP_DOMAIN', `app-${run}.example`);
    vi.stubEnv('TENANT_DOMAIN', `tenants-${run}.example`);
    vi.stubEnv('PORTAL_DOMAIN', `portals-${run}.example`);
    vi.stubEnv('SITES_DOMAIN', `websites-${run}.example`);
    for (const domain of ['app', 'tenants', 'portals', 'websites'].map(
      (d) => `${d}-${run}.example`,
    )) {
      for (const n of [domain, `x.${domain}`, `X.Y.${domain.toUpperCase()}.`]) {
        for (const surface of surfaces()) {
          await expect(
            requestDomainOn(surface, a.tenantId, actor, n),
            `${surface.label} ${n}`,
          ).rejects.toMatchObject({ code: 'RESERVED_HOSTNAME' });
        }
      }
    }
    for (const project of ['client', 'portal', 'site'] as const) {
      expect(mockHostedDomains(project).filter((h) => h.endsWith(`-${run}.example`))).toEqual([]);
    }
  });

  it('takes no other spelling of a held name, and a name let go leaves its old owner', async () => {
    const [mine, theirs] = [newId(), newId()];
    const n = name('kept');
    await request(b, theirs, n);
    // U+212A is the Kelvin sign: in lower case it is the letter k.
    for (const spelling of [`${n}.`, ` ${n.toUpperCase()} `, n.replace('k', '\u212a')]) {
      await expect(request(a, mine, spelling), spelling).rejects.toMatchObject({
        code: 'HOSTNAME_TAKEN',
      });
      expect(await verify(a, mine, spelling)).toBeNull();
      expect(await remove(a, mine, spelling)).toBe(false);
    }
    for (const spelling of [`${n}..`, n.replace('e', '\u0435'), n.replace('.', '\u3002')]) {
      await expect(request(a, mine, spelling), spelling).rejects.toMatchObject({
        code: 'INVALID_HOSTNAME',
      });
    }
    expect(await rowOf(b, n)).toMatchObject({ status: 'pending', site_id: theirs });

    // Its DNS still leads to us when B lets it go: B's site is gone from it at once, and once A has
    // the name B reaches it no more.
    vi.stubEnv('HOSTING_MOCK_VERIFIED', n);
    expect(await verify(b, theirs, n)).toMatchObject({ status: 'active' });
    expect((await resolveSiteHost(n))?.site).toMatchObject({ tenantId: b.tenantId });
    expect(await remove(b, theirs, n)).toBe(true);
    expect(await resolveSiteHost(n)).toBeNull();
    // For A only with the proof that it is A's now (./names-change-hands.test.ts).
    const proof = proofRecord(a.tenantId, n);
    await expect(request(a, mine, n)).rejects.toMatchObject({ record: proof });
    expect(await rowOf(a, n)).toBeUndefined();
    setMockTxtRecords({ [proof.name]: [proof.value] });
    expect(await request(a, mine, n)).toMatchObject({ status: 'pending' });
    expect(await verify(b, theirs, n)).toBeNull();
    expect(await remove(b, theirs, n)).toBe(false);
    expect(await verify(a, mine, n)).toMatchObject({ status: 'active' });
    expect((await resolveSiteHost(n))?.site).toMatchObject({ tenantId: a.tenantId, siteId: mine });
    await unhost(n);
  });

  it('reserves nothing while SITES_DOMAIN is empty', async () => {
    vi.stubEnv('SITES_DOMAIN', '');
    for (const [i, surface] of surfaces().entries()) {
      const n = `empty${i}.${SITES}`;
      expect((await requestDomainOn(surface, a.tenantId, actor, n)).status).toBe('pending');
      await unhost(n);
    }
  });

  it('refuses a name the hosting holds in another project, for all pairs', async () => {
    const projects = ['client', 'portal', 'site'] as const;
    for (const holder of projects) {
      for (const surface of surfaces().filter((s) => s.project !== holder)) {
        const n = name(`pair-${holder}-${surface.project}`);
        await addDomain(n, holder);
        await expect(
          requestDomainOn(surface, a.tenantId, actor, n),
          `${holder} ${surface.project}`,
        ).rejects.toBeInstanceOf(HostingConflictError);
        expect(await surface.platform().list(a.tenantId)).toEqual([]);
        expect(mockHostedDomains(surface.project)).not.toContain(n);
        expect(mockHostedDomains(holder)).toContain(n);
        await unhost(n);
      }
    }
  });
});

describe('the free address', () => {
  const claim = (t: Side, wanted: string, siteId: string = newId()) =>
    claimSiteSubdomain(t.tenantId, siteId, wanted);
  const labelIn = (hostname: string): string => {
    expect(hostname.endsWith(`.${SITES}`), hostname).toBe(true);
    const label = hostname.slice(0, -SITES.length - 1);
    expect(label).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(label.length).toBeGreaterThanOrEqual(3);
    expect(label.length).toBeLessThanOrEqual(40);
    expect(isReservedSubdomain(label), label).toBe(false);
    return label;
  };

  it('is a label of the name, active at once, the same when asked twice', async () => {
    const site = newId();
    const first = await claim(a, 'Müller & Søn GmbH', site);
    expect(labelIn(first)).toBe('muller-s-n-gmbh');
    expect(await claim(a, 'Another Name', site)).toBe(first);
    expect(await rowOf(a, first)).toMatchObject({ kind: 'subdomain', status: 'active' });
    expect((await resolveSiteHost(first))?.site).toMatchObject({ siteId: site });
    // The hosting is not asked: the wildcard of SITES_DOMAIN serves it.
    expect(mockHostedDomains('site')).not.toContain(first);
    await releaseSiteSubdomain(a.tenantId, site);
    expect(await resolveSiteHost(first)).toBeNull();
    await releaseSiteSubdomain(a.tenantId, site);
    expect(await claim(a, 'Müller & Søn GmbH')).toBe(first);
  });

  it('takes the next ending when the label is taken, and cuts a long one', async () => {
    const got: string[] = [];
    for (const t of [a, b, a, b, a]) got.push(labelIn(await claim(t, 'Taken Co')));
    expect(got).toEqual(['taken-co', 'taken-co-2', 'taken-co-3', 'taken-co-4', 'taken-co-5']);
    expect(labelIn(await claim(b, 'Taken Co'))).toMatch(/^taken-co-[0-9a-f]{6}$/);
    const long = 'abcdefghi '.repeat(8);
    expect(labelIn(await claim(a, long))).toHaveLength(39);
    expect(labelIn(await claim(a, long))).toBe('abcdefghi-abcdefghi-abcdefghi-abcdefgh-2');
  });

  it('never gives a reserved or look-alike label', async () => {
    for (const wanted of [
      'Admin',
      'PayPal',
      'Vanyre',
      'l0gin',
      'Acme Support',
      'www',
      'm1crosoft',
    ]) {
      labelIn(await claim(a, wanted));
    }
    // A reserved part reserves every ending too.
    expect(labelIn(await claim(a, 'Secure Login'))).toMatch(/^site-[0-9a-f]{6}$/);
  });

  it('is a `site` label for an empty name and for one in another script', async () => {
    expect(labelIn(await claim(a, ''))).toBe('site-2');
    expect(labelIn(await claim(b, 'شركة النور للتجارة'))).toBe('site-3');
    expect(labelIn(await claim(b, 'A!'))).toBe('site-4');
  });

  it('is given to ten sites asking for one label at once, each its own', async () => {
    const got = await Promise.all(
      Array.from({ length: 10 }, (_, i) => claim(i % 2 === 0 ? a : b, 'Rush Hour')),
    );
    expect(new Set(got).size).toBe(10);
    const labels = got.map(labelIn);
    expect(labels).toEqual(
      expect.arrayContaining(['rush-hour', 'rush-hour-2', 'rush-hour-3', 'rush-hour-5']),
    );
  });

  it('is one for a site asked for ten times at once', async () => {
    const site = newId();
    const got = await Promise.all(Array.from({ length: 10 }, () => claim(a, 'Same Site', site)));
    expect(new Set(got)).toEqual(new Set([`same-site.${SITES}`]));
    expect(await rowsOf(a)).toHaveLength(1);
  });

  it('needs SITES_DOMAIN', async () => {
    vi.stubEnv('SITES_DOMAIN', '');
    await expect(claim(a, 'Nowhere')).rejects.toBeInstanceOf(SiteDomainMissingError);
    expect(await rowsOf(a)).toEqual([]);
  });

  it('is never given in production under a domain of the app, the workspaces or the portals', async () => {
    vi.stubEnv('APP_ENV', 'production');
    // Names are held by a hash, whose key has no default in production.
    vi.stubEnv('HOSTNAME_HASH_KEY', 'made-up-key-of-this-test-0123456789');
    vi.stubEnv('APP_DOMAIN', `app-${run}.example`);
    vi.stubEnv('TENANT_DOMAIN', `tenants-${run}.example`);
    vi.stubEnv('PORTAL_DOMAIN', `portals.${run}.example`);
    for (const domain of [
      `app-${run}.example`,
      `tenants-${run}.example`,
      `portals.${run}.example`,
      `sites.tenants-${run}.example`,
      `${run}.example`,
    ]) {
      vi.stubEnv('SITES_DOMAIN', domain);
      await expect(claim(a, 'Acme'), domain).rejects.toBeInstanceOf(SiteDomainMissingError);
    }
    expect(await rowsOf(a)).toEqual([]);
    vi.stubEnv('SITES_DOMAIN', SITES);
    expect(labelIn(await claim(a, 'Acme'))).toBe('acme');
  });
});

// ---------- the job ----------

/** Time passes for `t`: every clock of its website names lies `ms` further in the past. */
const advance = (t: Side, ms: number) =>
  asMigrator(
    `update platform.site_domains
        set requested_at = requested_at - $2 * interval '1 millisecond',
            checked_at = checked_at - $2 * interval '1 millisecond',
            failing_since = failing_since - $2 * interval '1 millisecond'
      where tenant_id = $1::uuid`,
    [t.tenantId, ms],
  );

async function pendingName(t: Side, hostname: string, siteId = newId()): Promise<string> {
  await platformApi().site_domain_request(t.tenantId, siteId, hostname, 'custom');
  return hostname;
}
async function activeName(t: Side, hostname: string, siteId = newId()): Promise<string> {
  await pendingName(t, hostname, siteId);
  await platformApi().site_domain_activate(t.tenantId, hostname);
  return hostname;
}

/** A site hosting whose answers the test scripts; it records every call. */
function fakeHosting() {
  const answers = new Map<string, boolean | 'error'>();
  const checks: string[] = [];
  const removed: string[] = [];
  const options: DomainJobHosting = {
    check: async (hostname) => {
      checks.push(hostname);
      const answer = answers.get(hostname) ?? true;
      if (answer === 'error') throw new Error('hosting: the provider answered 500');
      return { verified: answer };
    },
    remove: async (hostname) => {
      removed.push(hostname);
    },
  };
  return { answers, checks, removed, options };
}

const budget = { remainingMs: () => 1000, expired: () => false };

describe("the job on websites' names", () => {
  let hosting: ReturnType<typeof fakeHosting>;
  beforeEach(() => {
    hosting = fakeHosting();
  });
  const runJob = (t: Side) =>
    domainRecheckJob({ more: siteDomainRules({ hosting: hosting.options }) }).run(
      t.tenantId,
      budget,
    );
  const mailAbout = async (since: number, hostname: string) =>
    (await readFakeInboxSince(a.owner, since)).filter((m) => m.subject.includes(hostname));
  const deliver = async (t: Side) =>
    expect((await processOutbox({ handlers: outboxHandlers, tenantId: t.tenantId })).failed).toBe(
      0,
    );

  it('expires a pending name after 7 days, with the mail', async () => {
    const since = Date.now();
    const n = await pendingName(a, name('exp'));
    await advance(a, 7 * DAY - 2 * MIN);
    await runJob(a);
    expect(await rowOf(a, n)).toMatchObject({ status: 'pending' });
    expect(await auditOf(a, n)).toEqual([]);
    expect(hosting.removed).toEqual([]);

    await advance(a, 3 * MIN);
    await runJob(a);
    expect(await rowOf(a, n)).toBeUndefined();
    expect(hosting.removed).toEqual([n]);
    expect(await auditOf(a, n)).toEqual([
      { action: 'site.domain.expire', kind: 'site_domain', detail: { hostname: n, scope: 'site' } },
    ]);
    expect(await eventsOf(a, n)).toEqual([
      { topic: 'domains.expired', payload: { hostname: n, scope: 'site' } },
    ]);
    await deliver(a);
    const mail = await mailAbout(since, n);
    expect(mail).toHaveLength(1);
    expect(mail[0]?.subject).toContain('website address');
    expect(mail[0]?.text).toContain('website address');
  });

  it('checks an active name hourly, warns once, and ends it after 48 hours of failure', async () => {
    const since = Date.now();
    const n = await activeName(a, name('act'));
    expect(await resolveSiteHost(n)).not.toBeNull();

    hosting.answers.set(n, false);
    await runJob(a);
    expect(hosting.checks).toEqual([n]);
    expect((await rowOf(a, n))?.failing_since).toBeInstanceOf(Date);
    // Within the hour it is not asked again.
    await advance(a, 30 * MIN);
    await runJob(a);
    expect(hosting.checks).toEqual([n]);
    await advance(a, 31 * MIN);
    await runJob(a);
    expect(hosting.checks).toEqual([n, n]);
    expect(await actionsOf(a, n)).toEqual(['site.domain.warn']);
    await deliver(a);
    const warned = await mailAbout(since, n);
    expect(warned).toHaveLength(1);
    expect(warned[0]?.subject).toContain('website');
    expect(warned[0]?.text).toContain('website address');
    expect(warned[0]?.text).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/);

    await advance(a, 48 * HOUR);
    await runJob(a);
    expect(hosting.removed).toEqual([n]);
    expect(await rowOf(a, n)).toBeUndefined();
    expect(await resolveSiteHost(n)).toBeNull();
    expect(await actionsOf(a, n)).toEqual(['site.domain.warn', 'site.domain.deactivate']);
    expect((await eventsOf(a, n)).map((e) => [e.topic, e.payload.scope])).toEqual([
      ['domains.failing', 'site'],
      ['domains.deactivated', 'site'],
    ]);
    await deliver(a);
    const gone = (await mailAbout(since, n)).find((m) => m.subject.includes('disconnected'));
    expect(gone?.subject).toContain('website address');
  });

  it('records nothing when the hosting cannot be asked', async () => {
    const n = await activeName(a, name('err'));
    hosting.answers.set(n, 'error');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await runJob(a);
    expect(await rowOf(a, n)).toMatchObject({ checked_at: null, failing_since: null });
    expect(await auditOf(a, n)).toEqual([]);
  });

  it('activates the pending names that verify, each with its own site, and no free address', async () => {
    const [one, two] = [newId(), newId()];
    const first = await pendingName(a, name('one'), one);
    const second = await pendingName(a, name('two'), two);
    const waiting = await pendingName(a, name('waiting'), two);
    const free = await claimSiteSubdomain(a.tenantId, one, 'Job Site');
    vi.stubEnv('HOSTING_MOCK_VERIFIED', [first, second].join(','));
    await runJob(a);
    expect(await rowOf(a, first)).toMatchObject({ status: 'active', site_id: one });
    expect(await rowOf(a, second)).toMatchObject({ status: 'active', site_id: two });
    expect(await rowOf(a, waiting)).toMatchObject({ status: 'pending' });
    expect(await actionsOf(a, first)).toEqual(['site.domain.activate']);
    expect(await actionsOf(a, second)).toEqual(['site.domain.activate']);
    await advance(a, 30 * DAY);
    hosting.checks.length = 0;
    await runJob(a);
    expect(hosting.checks).not.toContain(free);
    expect(hosting.removed).not.toContain(free);
    expect(await rowOf(a, free)).toMatchObject({ status: 'active' });
  });

  it('runs its clocks without sites.domains: nothing is activated, a dead name is let go', async () => {
    const dead = await pendingName(plain, name('dead'));
    const failing = await activeName(plain, name('failing'));
    await advance(plain, 7 * DAY + MIN);
    const young = await pendingName(plain, name('young'));
    vi.stubEnv('HOSTING_MOCK_VERIFIED', [young, dead].join(','));
    hosting.answers.set(failing, false);
    await runJob(plain);
    expect(await rowOf(plain, dead)).toBeUndefined();
    expect(await rowOf(plain, young)).toMatchObject({ status: 'pending' });
    expect(await actionsOf(plain, young)).toEqual([]);
    expect(await actionsOf(plain, failing)).toEqual(['site.domain.warn']);
    await advance(plain, 48 * HOUR);
    await runJob(plain);
    expect(await rowOf(plain, failing)).toBeUndefined();
    expect(await rowOf(plain, young)).toMatchObject({ status: 'pending' });
  });

  it('never activates an expired name that waits for its turn, even when it verifies', async () => {
    const [one, two] = [newId(), newId()];
    const names: string[] = [];
    for (let i = 0; i <= DOMAINS_PER_CALL; i += 1) {
      names.push(await pendingName(a, name(`late${i}`), i < 3 ? one : two));
    }
    await advance(a, 8 * DAY);
    vi.stubEnv('HOSTING_MOCK_VERIFIED', names.join(','));
    await runJob(a);
    const left = await rowsOf(a);
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ status: 'pending' });
    await runJob(a);
    expect(await rowsOf(a)).toEqual([]);
    expect([...hosting.removed].sort()).toEqual(names);
  });

  it('counts the failures of every further path, and one of them keeps no other from its turn', async () => {
    const n = await pendingName(a, name('turn'));
    await advance(a, 8 * DAY);
    const job = domainRecheckJob({
      more: [
        async () => [new Error('first'), new Error('second')],
        ...siteDomainRules({ hosting: hosting.options }),
        async () => [new Error('third')],
      ],
    });
    await expect(job.run(a.tenantId, budget)).rejects.toThrow('3 domain(s)');
    expect(await rowOf(a, n)).toBeUndefined();
  });

  it('is part of the scheduled domain-recheck job', async () => {
    const n = await pendingName(a, name('cron'));
    await advance(a, 8 * DAY);
    const job = jobs.find((j) => j.name === 'domain-recheck');
    await job?.run(a.tenantId, budget);
    expect(await rowOf(a, n)).toBeUndefined();
    expect(await actionsOf(a, n)).toEqual(['site.domain.expire']);
  });
});
