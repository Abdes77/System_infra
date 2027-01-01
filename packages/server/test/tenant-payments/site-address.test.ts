// The way back of a payer (TWS1S08d; `isActiveSiteAddress` of packages/server/src/tenant-payments/
// seams.ts as it is shipped): yes for a website of the tenant that visitors see now, and no for
// everything else. It asks the one gate of the process, whose clock is `Date`: the test moves that,
// so each answer is a new one. The switch of every website belongs to all tenants, and other files
// run at the same time: `platformApi` is wrapped and its answer replaced; so is whether another
// region serves the tenant (sites/region.test.ts asks with two real regions).
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SITE_HOST_TTL_MS } from '../../src/sites/host.ts';
import { isActiveSiteAddress } from '../../src/tenant-payments/seams.ts';
import {
  chooseUnpaid,
  makeSite,
  nameSite,
  platformSql,
  removeSiteNames,
  removeUnpaidChoices,
  setFeatures,
  setOverdue,
  setStatus,
  setTenantStatus,
} from '../sites/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const db = vi.hoisted(() => ({ switchedOff: false, elsewhere: false, down: '' }));
vi.mock('@erp/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/db')>();
  const answers = (part: string): void => {
    if (db.down === part) throw new Error(`no answer: ${part}`);
  };
  return {
    ...original,
    servesDatabase: async (id: string) => !db.elsewhere && original.servesDatabase(id),
    platformApi: (...args: Parameters<typeof original.platformApi>) => {
      const api = original.platformApi(...args);
      return {
        ...api,
        site_host: async (hostname: string) => {
          answers('host');
          return api.site_host(hostname);
        },
        site_switch: async () => {
          const got = await api.site_switch();
          return db.switchedOff ? { ...got, on: false } : got;
        },
        module_setting_preset_name: async (tenantId: string) => {
          answers('choice');
          return api.module_setting_preset_name(tenantId);
        },
      };
    },
  };
});

const run = newId().replaceAll('-', '').slice(-10);
const name = (): string => `s${newId().replaceAll('-', '').slice(-12)}.pay${run}.example.test`;

let t: TestTenant;
let other: TestTenant;
let siteId = '';
let free = '';
let own = '';
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
  [t, other] = [await createTestTenant(), await createTestTenant()];
  for (const { tenantId } of [t, other]) {
    await setFeatures(tenantId, { 'sites.core': true, 'sites.domains': true });
  }
  ({ siteId } = await makeSite(t));
  free = await nameSite(t.tenantId, siteId, name());
  own = await nameSite(t.tenantId, siteId, name(), 'custom');
});
afterEach(() => {
  Object.assign(db, { switchedOff: false, elsewhere: false, down: '' });
  vi.restoreAllMocks();
});
afterAll(async () => {
  await removeSiteNames();
  await removeUnpaidChoices();
  for (const { tenantId } of [t, other]) await purgeTenant(tenantId);
});

/** The answer now, with nothing kept from before: the host is kept the longest. */
async function asked(hostname: string, tenantId = t.tenantId): Promise<boolean> {
  vi.setSystemTime(Date.now() + SITE_HOST_TTL_MS);
  return isActiveSiteAddress(tenantId, hostname);
}

describe('a way back to a website', () => {
  it('that is online: the own site, by its free name and by its own domain, and for no other tenant', async () => {
    expect([await asked(free), await asked(own)]).toEqual([true, true]);
    expect([await asked(free, other.tenantId), await asked(own, other.tenantId)]).toEqual([
      false,
      false,
    ]);
    // Both kept by the gate of the process, and still the answer is each tenant's own.
    expect(await isActiveSiteAddress(t.tenantId, own)).toBe(true);
    expect(await isActiveSiteAddress(other.tenantId, own)).toBe(false);
  });

  it('a pending, an unknown and a removed name, a site never published, and names of this machine', async () => {
    const pending = await nameSite(t.tenantId, siteId, name(), 'custom', 'pending');
    const draft = await makeSite(t, { status: 'new' });
    const never = await nameSite(t.tenantId, draft.siteId, name());
    const removed = await nameSite(t.tenantId, siteId, name(), 'custom');
    expect(await asked(removed)).toBe(true);
    await platformSql('delete from platform.site_domains where hostname = $1', [removed]);
    const machine = ['localhost', 'shop.localhost', '127.0.0.1', '[::1]', t.host, ''];
    for (const hostname of [pending, never, removed, name(), ...machine]) {
      expect(await asked(hostname), hostname).toBe(false);
    }
  });

  it('however the name is written, and by the name of each site of the company', async () => {
    const second = await makeSite(t);
    const only = await nameSite(t.tenantId, second.siteId, name(), 'custom');
    for (const hostname of [free, own, `${own.toUpperCase()}.:443`, only]) {
      expect(await asked(hostname), hostname).toBe(true);
      expect(await asked(hostname, other.tenantId), hostname).toBe(false);
    }
  });

  it("a site of another company, and the company's own names for its portal and its workspace", async () => {
    const { siteId: theirs } = await makeSite(other);
    const bakery = await nameSite(other.tenantId, theirs, name());
    expect(await asked(bakery, other.tenantId)).toBe(true);
    const api = platformApi();
    const [portal, workspace] = [name(), name()];
    await api.portal_domain_request(t.tenantId, portal);
    await api.portal_domain_activate(t.tenantId, portal);
    await api.domain_request(t.tenantId, workspace);
    await api.domain_activate(t.tenantId, workspace);
    try {
      // Both lead to this company, and neither is a website.
      expect((await api.portal_domain_resolve(portal))?.tenantId).toBe(t.tenantId);
      expect((await api.resolve_host(workspace))?.tenantId).toBe(t.tenantId);
      for (const hostname of [bakery, portal, workspace, t.host]) {
        expect(await asked(hostname), hostname).toBe(false);
      }
    } finally {
      await api.portal_domain_deactivate(t.tenantId, portal);
      await platformSql('delete from platform.tenant_domains where hostname = $1', [workspace]);
    }
  });

  it('a name no site has is none just because it lies under SITES_DOMAIN', async () => {
    vi.stubEnv('SITES_DOMAIN', `pay${run}.example.test`);
    try {
      expect(await asked(name())).toBe(false);
      expect(await asked(free)).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  const overdue = (days: number | null) => setOverdue(t.tenantId, days);
  const OFFS: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
    ['a paused site', () => setStatus(t, siteId, 'paused'), () => setStatus(t, siteId, 'live')],
    ['a stopped site', () => setStatus(t, siteId, 'stopped'), () => setStatus(t, siteId, 'live')],
    [
      'the switch of every website',
      async () => {
        db.switchedOff = true;
      },
      async () => {
        db.switchedOff = false;
      },
    ],
    [
      'the feature',
      () => setFeatures(t.tenantId, { 'sites.core': false }),
      () => setFeatures(t.tenantId, { 'sites.core': true }),
    ],
    [
      'a closed company',
      () => setTenantStatus(t.tenantId, 'closed'),
      () => setTenantStatus(t.tenantId, 'active'),
    ],
    [
      '`restricted`, when staff take the sites off then',
      async () => {
        await chooseUnpaid(t.tenantId, 'until_restricted');
        await overdue(15);
      },
      () => overdue(null),
    ],
    [
      '`shut`, when staff keep the sites: they are only looked at',
      async () => {
        await chooseUnpaid(t.tenantId, 'keep');
        await overdue(31);
      },
      () => overdue(null),
    ],
    [
      '`shut`, without a choice',
      async () => {
        await chooseUnpaid(t.tenantId, undefined);
        await overdue(31);
      },
      () => overdue(null),
    ],
    [
      'a tenant another region serves',
      async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        db.elsewhere = true;
      },
      async () => {
        db.elsewhere = false;
      },
    ],
  ];
  it.each(OFFS)('is refused: %s', async (_name, off, on) => {
    try {
      await off();
      expect([await asked(free), await asked(own)]).toEqual([false, false]);
    } finally {
      await on();
    }
    expect(await asked(free)).toBe(true);
  });

  it('without `sites.domains` the own domain is refused and the free name is not', async () => {
    await setFeatures(t.tenantId, { 'sites.domains': false });
    try {
      expect([await asked(free), await asked(own)]).toEqual([true, false]);
    } finally {
      await setFeatures(t.tenantId, { 'sites.domains': true });
    }
  });

  it('while the company is late, or `restricted` and its sites go on: what was begun goes on', async () => {
    try {
      for (const [days, choice] of [
        [1, undefined],
        [15, undefined],
        [15, 'keep'],
      ] as const) {
        await chooseUnpaid(t.tenantId, choice);
        await overdue(days);
        expect(await asked(free), `${days} ${choice}`).toBe(true);
      }
    } finally {
      await overdue(null);
      await chooseUnpaid(t.tenantId, undefined);
    }
  });

  it('a reading that fails throws, is neither yes nor no, and is not kept', async () => {
    try {
      await overdue(15);
      for (const part of ['host', 'choice']) {
        db.down = part;
        await expect(asked(free), part).rejects.toThrow(`no answer: ${part}`);
        db.down = '';
        expect(await isActiveSiteAddress(t.tenantId, free)).toBe(true);
      }
    } finally {
      await overdue(null);
    }
  });
});
