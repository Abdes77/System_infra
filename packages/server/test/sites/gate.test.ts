// May a website be shown (TWS1S03, packages/server/src/sites/serve.ts; autobuild/SPEC.md Q45.106,
// Q45.107, Q45.115, Q45.116): the order host, switch, feature, billing stage, status, version; what is
// kept and for how long, on a false clock; `restricted` is a presentation; a pointer without a valid
// yes shows nothing; an own domain needs `sites.domains`; a tenant at its cap of database work waits;
// a database error throws and is not kept. The switch belongs to every tenant and other files run at
// the same time, so it is never changed here: `platformApi` is wrapped, and its answer replaced. The
// same wrapper counts what is asked and lets a part of the database "not answer". Everything else is
// real. Tenants of this file only.
import { getTenantDb, TenantBusyError, tenantWorkInUse } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  setTenantWorkWaitMs,
  type TestTenant,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SITE_HOST_TTL_MS, siteHostResolver } from '../../src/sites/host.ts';
import {
  createSiteGate,
  SITE_POINTER_TTL_MS,
  SITE_RUNTIME_TTL_MS,
  SITE_SWITCH_TTL_MS,
  siteMode,
} from '../../src/sites/serve.ts';
import {
  chooseUnpaid,
  decisionStatement,
  liveStatement,
  type MadeSite,
  makeSite,
  nameSite,
  OTHER_SHA,
  platformSql,
  removeSiteNames,
  removeUnpaidChoices,
  setFeatures,
  setOverdue,
  setStatus,
  setTenantStatus,
  siteStatement,
  tenantSql,
  versionStatement,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

type Part = 'host' | 'switch' | 'runtime' | 'site';
const db = vi.hoisted(() => ({
  switchedOff: false,
  /** The parts of the database that do not answer. */
  down: new Set<string>(),
  asked: [] as string[],
  /** What happens while a part is asked, and what a reading of the site waits for. */
  slow: null as null | ((part: string) => void),
  wait: null as null | Promise<void>,
}));
vi.mock('@erp/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/db')>();
  const ask = (part: Part): void => {
    db.asked.push(part);
    db.slow?.(part);
    if (db.down.has(part)) throw new Error(`no answer: ${part}`);
  };
  return {
    ...original,
    platformApi: (...args: Parameters<typeof original.platformApi>) => {
      const api = original.platformApi(...args);
      return {
        ...api,
        site_host: async (hostname: string) => {
          ask('host');
          return api.site_host(hostname);
        },
        site_switch: async () => {
          ask('switch');
          const got = await api.site_switch();
          return db.switchedOff ? { ...got, on: false } : got;
        },
        tenant_runtime: async (tenantId: string) => {
          ask('runtime');
          return api.tenant_runtime(tenantId);
        },
      };
    },
    getTenantDb: (...args: Parameters<typeof original.getTenantDb>) => {
      const tenant = original.getTenantDb(...args);
      return {
        ...tenant,
        read: async (...read: Parameters<typeof tenant.read>) => {
          ask('site');
          await db.wait;
          return tenant.read(...read);
        },
      };
    },
  };
});

const run = newId().replaceAll('-', '').slice(-10);
const label = (): string => `s${newId().replaceAll('-', '').slice(-12)}`;
const free = (): string => `${label()}.sites${run}.example.test`;
const own = (): string => `${label()}.sg${run}.example.test`;
const ON = { 'sites.core': true, 'sites.domains': true };

const tenants: string[] = [];
const policy = `sites-${run}`;
const offers: string[] = [];

beforeAll(async () => {
  await platformSql(
    'insert into platform.billing_policy (key, name, readonly_features) values ($1, $1, $2)',
    [policy, ['core']],
  );
});
afterAll(async () => {
  await removeSiteNames();
  await removeUnpaidChoices();
  await platformSql(
    'update platform.tenant_overrides set billing_policy = null where billing_policy = $1',
    [policy],
  );
  await platformSql('delete from platform.billing_policy where key = $1', [policy]);
  await platformSql(
    'update platform.tenant_billing set trial_offer_id = null, trial_ends_at = null where trial_offer_id = any($1::uuid[])',
    [offers],
  );
  await platformSql('delete from platform.trial_offers where id = any($1::uuid[])', [offers]);
  for (const id of tenants) await purgeTenant(id);
});
afterEach(() => {
  db.switchedOff = false;
  db.down.clear();
  db.slow = null;
  db.wait = null;
  db.asked.length = 0;
  setTenantWorkWaitMs(null);
});

interface Made extends MadeSite {
  t: TestTenant;
  free: string;
  own: string;
}
/** A tenant with a live site, its free address and its own domain, every feature on. */
async function live(features: Record<string, boolean> = ON): Promise<Made> {
  const t = await createTestTenant();
  tenants.push(t.tenantId);
  await setFeatures(t.tenantId, features);
  const site = await makeSite(t);
  const names = { free: free(), own: own() };
  await nameSite(t.tenantId, site.siteId, names.free);
  await nameSite(t.tenantId, site.siteId, names.own, 'custom');
  return { t, ...site, ...names };
}

/** A gate and its hosts on one false clock. */
function gateOn(start = 5_000_000) {
  const clock = { now: start };
  const now = () => clock.now;
  return { gate: createSiteGate({ now, resolver: siteHostResolver({ now }) }), clock };
}
/** `open`, `unknown`, or why it is off; nothing kept from before. */
async function verdict(host: string, how: 'open' | 'live' = 'live'): Promise<string> {
  const got = await gateOn().gate[how](host);
  return got.answer === 'off' ? got.why : got.answer;
}
const off = (why: string) => ({ answer: 'off', why });

describe('the order', () => {
  it('names the first thing that is off: host, switch, feature, stage, status, version', async () => {
    const t = await createTestTenant();
    tenants.push(t.tenantId);
    const siteId = newId();
    const versionId = newId();
    const approvalId = newId();
    const host = own();
    await setTenantStatus(t.tenantId, 'closed');
    await setOverdue(t.tenantId, 31);
    db.switchedOff = true;

    const step = async (why: string, asked: Part[], how: 'open' | 'live' = 'live') => {
      db.asked.length = 0;
      expect(await verdict(host, how)).toBe(why);
      expect(db.asked, why).toEqual(asked);
    };
    await step('unknown', ['host']);
    // A closed tenant gets no name, so it is opened for a moment.
    await setTenantStatus(t.tenantId, 'active');
    await nameSite(t.tenantId, siteId, host, 'custom');
    await setTenantStatus(t.tenantId, 'closed');
    await step('switch', ['host', 'switch']);
    db.switchedOff = false;
    const upToRuntime: Part[] = ['host', 'switch', 'runtime'];
    await step('feature', upToRuntime);
    await setFeatures(t.tenantId, { 'sites.core': true });
    await step('feature', upToRuntime);
    await setFeatures(t.tenantId, { 'sites.core': false, 'sites.domains': true });
    await step('feature', upToRuntime);
    await setFeatures(t.tenantId, ON);
    await step('closed', upToRuntime);
    await setTenantStatus(t.tenantId, 'active');
    await step('shut', upToRuntime);
    await setOverdue(t.tenantId, null);
    const all: Part[] = [...upToRuntime, 'site'];
    // A name whose site the tenant does not have.
    await step('unknown', all);
    await tenantSql(t, 'client', [siteStatement(t.tenantId, siteId)]);
    await step('new', all);
    await step('open', all, 'open');
    await setStatus(t, siteId, 'paused');
    await step('paused', all);
    await step('open', all, 'open');
    await setStatus(t, siteId, 'stopped');
    await step('stopped', all);
    await step('stopped', all, 'open');
    await tenantSql(t, 'migrator', [
      versionStatement(t.tenantId, siteId, versionId),
      [
        `update tenant.sites set status = 'live', stopped_code = null, live_approval_id = $2::uuid
          where id = $1::uuid`,
        [siteId, approvalId],
      ],
    ]);
    await step('no_version', all);
    await step('open', all, 'open');
    await tenantSql(t, 'migrator', [decisionStatement(t.tenantId, siteId, versionId, approvalId)]);
    await step('open', all);
  });

  it('answers the site, its version, its features and its main address', async () => {
    const m = await live();
    const { gate } = gateOn();
    const got = await gate.live(` ${m.free.toUpperCase()}.:443`);
    if (got.answer !== 'open') throw new Error(JSON.stringify(got));
    const { features, ...rest } = got.site;
    expect(rest).toEqual({
      tenantId: m.t.tenantId,
      siteId: m.siteId,
      host: m.free,
      kind: 'subdomain',
      mainHost: m.own,
      mode: 'open',
      status: 'live',
      versionId: m.versionId,
      approvalId: m.approvalId,
      sha256: 'a'.repeat(64),
    });
    expect([...features]).toEqual(expect.arrayContaining(['sites.core', 'sites.domains']));
    expect(siteMode(got.site)).toBe('open');
    const opened = await gate.open(m.free);
    expect(opened).toMatchObject({ answer: 'open', site: { status: 'live', host: m.free } });
    expect(opened.answer === 'open' && 'versionId' in opened.site).toBe(false);
  });

  it('a tenant that is gone from the platform is closed', async () => {
    const siteId = newId();
    const nobody = newId();
    const gate = createSiteGate({
      resolver: {
        get: async (host) => ({
          site: { tenantId: nobody, siteId, host },
          kind: 'subdomain',
          mainHost: host,
          freeHost: host,
          tenantStatus: 'active',
        }),
      },
    });
    expect(await gate.open('x.example.test')).toEqual(off('closed'));
  });
});

describe('requests that come together', () => {
  const MANY = 40;
  const askedFor = (part: Part) => db.asked.filter((each) => each === part).length;
  const together = (ask: () => Promise<unknown>) =>
    Promise.allSettled(Array.from({ length: MANY }, ask));

  it('read the name, the switch and the row of the site once, and again once when these ran out', async () => {
    const m = await live();
    const { gate, clock } = gateOn();
    await gate.live(m.free);
    for (const [after, hosts] of [
      [SITE_POINTER_TTL_MS, 0],
      [SITE_HOST_TTL_MS, 1],
    ] as const) {
      clock.now += after;
      db.asked.length = 0;
      const all = await together(() => gate.live(m.free));
      for (const one of all) {
        expect(one).toMatchObject({ status: 'fulfilled', value: { answer: 'open' } });
      }
      expect([askedFor('host'), askedFor('switch'), askedFor('site')]).toEqual([hosts, 1, 1]);
    }
  });

  it('each site its own row', async () => {
    const [one, two] = [await live(), await live()];
    const { gate } = gateOn();
    const got = await Promise.all([one, two, one, two].map((m) => gate.live(m.free)));
    expect(got.map((g) => g.answer === 'open' && g.site.siteId)).toEqual([
      one.siteId,
      two.siteId,
      one.siteId,
      two.siteId,
    ]);
    expect(askedFor('site')).toBe(2);
  });

  it('a reading that fails fails those who waited, and is not kept', async () => {
    const m = await live();
    for (const part of ['switch', 'site'] as const) {
      const { gate, clock } = gateOn();
      await gate.live(m.free);
      clock.now += SITE_POINTER_TTL_MS;
      db.asked.length = 0;
      db.down.add(part);
      const all = await together(() => gate.live(m.free));
      expect(all.every((one) => one.status === 'rejected')).toBe(true);
      expect(askedFor(part)).toBe(1);
      db.down.clear();
      expect((await gate.live(m.free)).answer).toBe('open');
      expect(askedFor(part)).toBe(2);
    }
  });

  it('what a slow reading found is kept from its question on', async () => {
    const m = await live();
    for (const part of ['switch', 'site'] as const) {
      const { gate, clock } = gateOn();
      db.slow = (each) => {
        if (each === part) clock.now += 4_000;
      };
      await gate.live(m.free);
      db.slow = null;
      db.asked.length = 0;
      clock.now += SITE_POINTER_TTL_MS - 4_000;
      await gate.live(m.free);
      expect(askedFor(part), part).toBe(1);
    }
  });

  it('a question inside an open transaction reads the row for itself', async () => {
    const m = await live();
    const { gate } = gateOn();
    await getTenantDb(m.t.tenantId).read(async (tx) => {
      db.asked.length = 0;
      let goOn: () => void = () => {};
      db.wait = new Promise((resolve) => {
        goOn = resolve;
      });
      const outside = gate.live(m.free);
      await vi.waitFor(() => expect(askedFor('site')).toBe(1));
      // While the other one waits, perhaps for the connection this transaction holds.
      expect((await gate.live(m.free, tx)).answer).toBe('open');
      goOn();
      expect((await outside).answer).toBe('open');
    });
  });
});

describe('what is kept, on a false clock', () => {
  /** How each "off" is made and undone, how long the "on" before it is kept, and its word. */
  const cases: [string, number, string, (m: Made, on: boolean) => Promise<unknown>][] = [
    [
      'the switch',
      SITE_SWITCH_TTL_MS,
      'switch',
      async (_m, on) => {
        db.switchedOff = !on;
      },
    ],
    [
      'the feature sites.core',
      SITE_RUNTIME_TTL_MS,
      'feature',
      (m, on) => setFeatures(m.t.tenantId, { 'sites.core': on }),
    ],
    [
      'the feature sites.domains',
      SITE_RUNTIME_TTL_MS,
      'feature',
      (m, on) => setFeatures(m.t.tenantId, { 'sites.domains': on }),
    ],
    [
      'the stage shut',
      SITE_RUNTIME_TTL_MS,
      'shut',
      (m, on) => setOverdue(m.t.tenantId, on ? null : 31),
    ],
    [
      'the stage restricted, when staff chose so',
      SITE_RUNTIME_TTL_MS,
      'restricted',
      async (m, on) => {
        await chooseUnpaid(m.t.tenantId, 'until_restricted');
        await setOverdue(m.t.tenantId, on ? null : 15);
      },
    ],
    [
      'a closed tenant',
      SITE_RUNTIME_TTL_MS,
      'closed',
      (m, on) => setTenantStatus(m.t.tenantId, on ? 'active' : 'closed'),
    ],
    [
      'a pause',
      SITE_POINTER_TTL_MS,
      'paused',
      (m, on) => setStatus(m.t, m.siteId, on ? 'live' : 'paused'),
    ],
    [
      'a stop',
      SITE_POINTER_TTL_MS,
      'stopped',
      (m, on) => setStatus(m.t, m.siteId, on ? 'live' : 'stopped'),
    ],
  ];

  it('the times leave the network its 60 s: every "off" within 90 s', () => {
    for (const ttl of [SITE_SWITCH_TTL_MS, SITE_RUNTIME_TTL_MS, SITE_POINTER_TTL_MS]) {
      expect(ttl + 60_000).toBeLessThan(90_000);
    }
    expect(SITE_HOST_TTL_MS + 60_000).toBeLessThanOrEqual(90_000);
  });

  it.each(cases)('%s takes effect after its time and not before', async (_name, ttl, why, set) => {
    const m = await live();
    const { gate, clock } = gateOn();
    expect((await gate.live(m.own)).answer).toBe('open');
    await set(m, false);
    clock.now += ttl - 1;
    // Asked just before the end does not make it last longer.
    expect((await gate.live(m.own)).answer).toBe('open');
    clock.now += 1;
    expect(await gate.live(m.own)).toEqual(off(why));
    // And back on, after the same time.
    await set(m, true);
    clock.now += ttl - 1;
    expect(await gate.live(m.own)).toEqual(off(why));
    clock.now += 1;
    expect((await gate.live(m.own)).answer).toBe('open');
  });

  it('asks each part again after its own time only: 10, 10, 20 and 30 s', async () => {
    const m = await live();
    const { gate, clock } = gateOn();
    const askedAt = async (ms: number): Promise<string[]> => {
      clock.now = 5_000_000 + ms;
      db.asked.length = 0;
      expect((await gate.live(m.free)).answer).toBe('open');
      return [...db.asked];
    };
    expect(await askedAt(0)).toEqual(['host', 'switch', 'runtime', 'site']);
    expect(await askedAt(0)).toEqual([]);
    expect(await askedAt(9_999)).toEqual([]);
    expect(await askedAt(10_000)).toEqual(['switch', 'site']);
    expect(await askedAt(19_999)).toEqual([]);
    expect(await askedAt(20_000)).toEqual(['switch', 'runtime', 'site']);
    expect(await askedAt(29_999)).toEqual([]);
    expect(await askedAt(30_000)).toEqual(['host', 'switch', 'site']);
  });

  it('a removed name is off after 30 s, a removed own domain is then no main address either', async () => {
    const m = await live();
    const { gate, clock } = gateOn();
    expect((await gate.live(m.own)).answer).toBe('open');
    expect(await gate.live(m.free)).toMatchObject({ site: { mainHost: m.own } });
    await platformSql('delete from platform.site_domains where hostname = $1', [m.own]);
    clock.now += SITE_HOST_TTL_MS - 1;
    expect((await gate.live(m.own)).answer).toBe('open');
    clock.now += 1;
    expect(await gate.live(m.own)).toEqual({ answer: 'unknown' });
    expect(await gate.live(m.free)).toMatchObject({ site: { mainHost: m.free } });
  });
});

describe('the billing state', () => {
  const setPolicy = (t: TestTenant, key: string | null) =>
    platformSql(
      'update platform.tenant_overrides set billing_policy = $2 where tenant_id = $1::uuid',
      [t.tenantId, key],
    );

  it('restricted is served as a presentation, with and without a read-only policy', async () => {
    const m = await live({ ...ON, 'sites.forms': true, 'records.csv': true });
    await setOverdue(m.t.tenantId, 15);
    for (const key of [null, policy]) {
      await setPolicy(m.t, key);
      for (const how of ['live', 'open'] as const) {
        const got = await gateOn().gate[how](m.own);
        if (got.answer !== 'open') throw new Error(JSON.stringify(got));
        expect(siteMode(got.site)).toBe('presentation');
        // The policy keeps what it names; nothing that begins with `sites.` is taken away.
        expect(
          ['sites.core', 'sites.domains', 'sites.forms'].every((k) => got.site.features.has(k)),
        ).toBe(true);
        expect(got.site.features.has('records.csv')).toBe(key === null);
        expect(got.site.features.has('sites.shop')).toBe(false);
      }
    }
    await setFeatures(m.t.tenantId, { 'sites.core': false });
    expect(await verdict(m.free)).toBe('feature');
  });

  it.each([
    ['a trial', 10],
    ['an offer without an end', null],
  ])("%s that leaves sites.core out switches the tenant's sites off", async (_, days) => {
    const m = await live();
    const offerId = newId();
    offers.push(offerId);
    await platformSql(
      `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required,
         features_off, limits, created_by)
       select $1::uuid, 'campaign', $2, t.plan_key, $6::int, false, $3, '{}'::jsonb, $4::uuid
         from platform.tenants t where t.id = $5::uuid`,
      [offerId, `tws1-${offerId.slice(-12)}`, ['sites.core'], newId(), m.t.tenantId, days],
    );
    expect(await verdict(m.free)).toBe('open');
    await platformSql(
      `insert into platform.tenant_billing (tenant_id, trial_ends_at, trial_offer_id, updated_at)
       values ($1::uuid, now() + $3::int * interval '1 day', $2::uuid, now())`,
      [m.t.tenantId, offerId, days],
    );
    expect(await verdict(m.free)).toBe('feature');
  });
});

describe('the live version', () => {
  it('a pointer to an approval that is no valid yes for this content shows nothing', async () => {
    const m = await live();
    const { t, siteId, versionId } = m;
    const id = t.tenantId;
    const other = { siteId: newId(), versionId: newId(), approvalId: newId() };
    await tenantSql(t, 'client', [
      siteStatement(id, other.siteId),
      versionStatement(id, other.siteId, other.versionId),
      decisionStatement(id, other.siteId, other.versionId, other.approvalId),
    ]);
    const point = (approvalId: string) =>
      tenantSql(t, 'migrator', [liveStatement(id, siteId, approvalId)]);
    /** Points the site at a planted approval of a version of its own. */
    const plant = async (
      make: (version: string, approval: string) => (readonly [string, readonly unknown[]])[],
      number: number,
    ): Promise<string> => {
      const version = newId();
      const approval = newId();
      await tenantSql(t, 'migrator', [
        versionStatement(id, siteId, version, number),
        ...make(version, approval),
        liveStatement(id, siteId, approval),
      ]);
      return verdict(m.free);
    };
    const yes = (v: string, a: string, ago: string) =>
      decisionStatement(id, siteId, v, a, 'yes', { ago });
    const withdrawn = (v: string, ago: string) =>
      decisionStatement(id, siteId, v, newId(), 'withdrawn', { ago });

    expect(await verdict(m.free)).toBe('open');
    await point(newId());
    expect(await verdict(m.free)).toBe('no_version');
    await point(other.approvalId);
    expect(await verdict(m.free)).toBe('no_version');
    const bad: [string, Parameters<typeof plant>[0]][] = [
      ['a feedback', (v, a) => [decisionStatement(id, siteId, v, a, 'feedback')]],
      ['a withdrawal', (v, a) => [decisionStatement(id, siteId, v, a, 'withdrawn')]],
      [
        'another hash',
        (v, a) => [decisionStatement(id, siteId, v, a, 'yes', { sha256: OTHER_SHA })],
      ],
      [
        "a yes of this site for the other site's version",
        (_v, a) => [decisionStatement(id, siteId, other.versionId, a)],
      ],
      ['withdrawn later', (v, a) => [yes(v, a, '2 hours'), withdrawn(v, '1 hour')]],
      ['withdrawn at the same time', (v, a) => [yes(v, a, '1 hour'), withdrawn(v, '1 hour')]],
    ];
    let number = 1;
    for (const [name, make] of bad) {
      number += 1;
      expect(await plant(make, number), name).toBe('no_version');
    }
    // These two are good: withdrawn before the yes, and a withdrawal of another version.
    expect(await plant((v, a) => [withdrawn(v, '2 hours'), yes(v, a, '1 hour')], number + 1)).toBe(
      'open',
    );
    await tenantSql(t, 'migrator', [
      decisionStatement(id, siteId, versionId, newId(), 'withdrawn'),
    ]);
    expect(await verdict(m.free)).toBe('open');
    // Back at the first, which now is withdrawn.
    await point(m.approvalId);
    expect(await verdict(m.free)).toBe('no_version');
    expect(await verdict(m.free, 'open')).toBe('open');
  });

  it('a new pointer is seen after 10 s', async () => {
    const m = await live();
    const { gate, clock } = gateOn();
    const next = { versionId: newId(), approvalId: newId() };
    expect(await gate.live(m.free)).toMatchObject({ site: { versionId: m.versionId } });
    await tenantSql(m.t, 'client', [
      versionStatement(m.t.tenantId, m.siteId, next.versionId, 2),
      decisionStatement(m.t.tenantId, m.siteId, next.versionId, next.approvalId),
      liveStatement(m.t.tenantId, m.siteId, next.approvalId),
    ]);
    clock.now += SITE_POINTER_TTL_MS - 1;
    expect(await gate.live(m.free)).toMatchObject({ site: { versionId: m.versionId } });
    clock.now += 1;
    expect(await gate.live(m.free)).toMatchObject({ site: next });
  });
});

describe('own domains', () => {
  it('without sites.domains the own domain is off, the free address goes on and is the main one', async () => {
    const m = await live();
    const main = async (host: string) => {
      const got = await gateOn().gate.live(host);
      return got.answer === 'open' ? got.site.mainHost : got;
    };
    expect(await main(m.own)).toBe(m.own);
    expect(await main(m.free)).toBe(m.own);
    await setFeatures(m.t.tenantId, { 'sites.domains': false });
    expect(await main(m.own)).toEqual(off('feature'));
    expect(await gateOn().gate.open(m.own)).toEqual(off('feature'));
    expect(await main(m.free)).toBe(m.free);
  });
});

describe("the tenant's cap on database work", () => {
  it('a tenant at its cap waits for a place, and is refused as on the portal when none comes', async () => {
    const m = await live();
    await platformSql(
      'update platform.tenant_overrides set limits = $2::jsonb where tenant_id = $1::uuid',
      [m.t.tenantId, JSON.stringify({ 'db.concurrent': 1, 'limits.enforce': 1 })],
    );
    const original = await vi.importActual<typeof import('@erp/db')>('@erp/db');
    let release: () => void = () => {};
    const until = new Promise<void>((resolve) => {
      release = resolve;
    });
    let begun: () => void = () => {};
    const started = new Promise<void>((resolve) => {
      begun = resolve;
    });
    const held = original.getTenantDb(m.t.tenantId).read(async () => {
      begun();
      await until;
    });
    await started;
    const { gate } = gateOn();
    setTenantWorkWaitMs(100);
    // The cap is set by the gate itself, before its first transaction.
    await expect(gate.live(m.free)).rejects.toBeInstanceOf(TenantBusyError);
    setTenantWorkWaitMs(null);
    let answered = false;
    const waiting = gate.live(m.free).then((got) => {
      answered = true;
      return got.answer;
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(answered).toBe(false);
    release();
    await held;
    expect(await waiting).toBe('open');
    expect(tenantWorkInUse(m.t.tenantId)).toBe(0);
  });
});

describe('asked inside an open transaction (S08d)', () => {
  it("reads the site in it, keeps nothing of that, and does not know another tenant's site", async () => {
    const [m, other] = [await live(), await live()];
    const original = await vi.importActual<typeof import('@erp/db')>('@erp/db');
    const { gate } = gateOn();
    await original.getTenantDb(m.t.tenantId).read(async (tx) => {
      expect((await gate.live(m.free, tx)).answer).toBe('open');
      // No connection of its own was asked for.
      expect(db.asked).toEqual(['host', 'switch', 'runtime']);
      // As it sees a change of its own that is taken back afterwards.
      const changed = { ...tx, query: async () => [{ status: 'paused' }] as never };
      expect(await gate.live(m.free, changed)).toEqual(off('paused'));
      expect((await gate.live(m.free, tx)).answer).toBe('open');
      db.asked.length = 0;
      expect(await gate.live(other.free, tx)).toEqual({ answer: 'unknown' });
      expect(db.asked).toEqual(['host']);
    });
    db.asked.length = 0;
    expect((await gate.live(m.free)).answer).toBe('open');
    expect((await gate.live(other.free)).answer).toBe('open');
    // The first read of each by the gate itself: nothing was kept before.
    expect(db.asked.filter((part) => part === 'site')).toHaveLength(2);
  });
});

describe('a database that does not answer', () => {
  it('throws at every step, is no "off", and is not kept', async () => {
    const m = await live();
    const { gate, clock } = gateOn();
    for (const part of ['host', 'switch', 'runtime', 'site'] satisfies Part[]) {
      db.down.add(part);
      for (const how of ['live', 'open'] as const) {
        await expect(gate[how](m.free), part).rejects.toThrow(`no answer: ${part}`);
      }
      db.down.clear();
    }
    expect((await gate.live(m.free)).answer).toBe('open');
    // What is still kept goes on being answered; after its time the error shows.
    for (const part of ['host', 'switch', 'runtime', 'site'] satisfies Part[]) db.down.add(part);
    clock.now += SITE_POINTER_TTL_MS - 1;
    expect((await gate.live(m.free)).answer).toBe('open');
    clock.now += 1;
    await expect(gate.live(m.free)).rejects.toThrow('no answer: switch');
    db.down.clear();
    expect((await gate.live(m.free)).answer).toBe('open');
  });
});
