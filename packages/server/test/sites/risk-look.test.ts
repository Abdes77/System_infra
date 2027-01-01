// How often the look at suspicious websites may run (TWS12S05, packages/server/src/sites/
// risk-look.ts; autobuild/SPEC.md Q45.1204, "The look and its limit"), with a look that counts, the
// real store, the real procedures and the table of the door. A tenant of this file only.
import { getTenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import type { SiteDoc } from '@erp/site';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  approveVersion,
  DECISIONS_PER_HOUR,
  passEveryLook,
  type RiskCheck,
  saveVersion,
  setRiskCheck,
} from '../../src/sites/index.ts';
import { KEPT_LOOKS, LOOKS_PER_HOUR, lookWithin, lookWithinOf } from '../../src/sites/risk-look.ts';
import { SAVE_LIMIT } from '../../src/sites/store.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace } from '../procedures/support.ts';
import { docOf, emptySite, online, person, rowsOf } from './store-support.ts';
import { nameSite, removeSiteNames, setFeatures } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
  await closeConnections();
  vi.resetModules();
});

/** The function of the platform that does not answer. */
const platform = vi.hoisted(() => ({ silent: null as string | null }));
vi.mock('@erp/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/db')>();
  const silenced = (api: object) =>
    new Proxy(api, {
      get: (from, name) =>
        name === platform.silent
          ? () => Promise.reject(new Error('the platform does not answer'))
          : Reflect.get(from, name),
    });
  return {
    ...original,
    platformApi: (...args: Parameters<typeof original.platformApi>) =>
      silenced(original.platformApi(...args)) as ReturnType<typeof original.platformApi>,
  };
});

let t: TestTenant;
let other: TestTenant;
beforeAll(async () => {
  [t, other] = [await createTestTenant(), await createTestTenant()];
});
afterAll(removeSiteNames);
afterAll(async () => {
  for (const tenant of [t, other]) if (tenant) await purgeTenant(tenant.tenantId);
});
afterEach(() => {
  platform.silent = null;
  setRiskCheck(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** A look that finds nothing and says for which documents it ran. */
function counting(version?: () => string) {
  const ran: string[] = [];
  const check = lookWithinOf((doc) => {
    ran.push(doc.name);
    return [];
  }, version);
  return { ran, check };
}
type Saved = Awaited<ReturnType<typeof saveVersion>>;
const save = (siteId: string, n: number | string, tenant = t) =>
  saveVersion(
    getTenantDb(tenant.tenantId),
    person(),
    { siteId, doc: docOf(n), origin: 'person', basedOn: null },
    [],
  );
/** Saves with the stand-in, which keeps nothing and takes no place; nobody looks afterwards. */
async function savedBefore<T>(saving: () => Promise<T>): Promise<T> {
  passEveryLook();
  try {
    return await saving();
  } finally {
    setRiskCheck(null);
  }
}
/**
 * Saves `n` documents of one site, more than `SAVE_LIMIT` takes in a minute: this process's clock goes
 * on a minute before each further lot. The limit under test counts by the clock of the database.
 */
async function saveMany(siteId: string, n: number, name: (i: number) => number | string) {
  const all: Saved[] = [];
  // One less than the limit: a case may have saved one just before.
  const lot = SAVE_LIMIT.max - 1;
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    for (let i = 0; i < n; i++) {
      if (i > 0 && i % lot === 0) vi.setSystemTime(Date.now() + SAVE_LIMIT.windowSeconds * 1_000);
      all.push(await save(siteId, name(i)));
    }
  } finally {
    vi.useRealTimers();
  }
  return all;
}
const yes = (siteId: string, v: Saved, expectedRev: number) =>
  approveVersion(getTenantDb(t.tenantId), person(), {
    siteId,
    versionId: v.versionId,
    sha256: v.sha256,
    purpose: 'go_live',
    expectedRev,
  });
const limited = expect.objectContaining({
  name: 'ValidationError',
  issues: [{ path: '', code: 'rate_limited' }],
});
const missing = expect.objectContaining({ name: 'SiteStoreError', code: 'site_check_missing' });
const versionsOf = async (siteId: string): Promise<number> =>
  (
    await rowsOf(
      t,
      'select 1 from tenant.site_versions where tenant_id = $1::uuid and site_id = $2::uuid',
      [t.tenantId, siteId],
    )
  ).length;
/** Asks for the look at `n` new documents of a site; how many were refused. */
async function askNew(
  check: RiskCheck,
  siteId: string,
  from: number,
  n: number,
  tenantId = t.tenantId,
) {
  let refused = 0;
  for (let i = from; i < from + n; i++) {
    try {
      await check(docOf(`new ${i}`), { tenantId, siteId });
    } catch (error) {
      expect(error).toEqual(limited);
      refused++;
    }
  }
  return refused;
}

describe('a result is kept', () => {
  it('the same yes a thousand times runs the look once', async () => {
    const siteId = await emptySite(t);
    const v = await savedBefore(() => save(siteId, 1));
    const { ran, check } = counting();
    setRiskCheck(check);
    await yes(siteId, v, 1);
    // The version is live: each of these writes nothing, and looks at nothing.
    for (let i = 0; i < 999; i++) await yes(siteId, v, 2);
    expect(ran).toHaveLength(1);
    expect(await online(t, siteId)).toEqual({ versionId: v.versionId, wrong: [] });
  }, 60_000);

  it('what was looked at when it was saved is not looked at again at its yes', async () => {
    const { ran, check } = counting();
    setRiskCheck(check);
    const siteId = await emptySite(t);
    const all = await saveMany(siteId, DECISIONS_PER_HOUR + 1, (i) => i);
    expect(ran).toHaveLength(all.length);
    for (const [i, v] of all.slice(0, DECISIONS_PER_HOUR).entries()) await yes(siteId, v, i + 1);
    const last = all.at(-1) as Saved;
    await expect(yes(siteId, last, DECISIONS_PER_HOUR + 1)).rejects.toEqual(
      expect.objectContaining({ issues: [{ path: 'siteId', code: 'rate_limited' }] }),
    );
    expect(ran).toHaveLength(all.length);
  }, 60_000);

  it('a new version of the lists and a new name of the site look anew; another order of the members does not', async () => {
    let version = 'one';
    const { ran, check } = counting(() => version);
    const siteId = await emptySite(t);
    const site = { tenantId: t.tenantId, siteId };
    const doc = docOf('kept');
    await check(doc, site);
    await check(Object.fromEntries(Object.entries(doc).reverse()) as unknown as SiteDoc, site);
    expect(ran).toHaveLength(1);
    version = 'two';
    await check(doc, site);
    expect(ran).toHaveLength(2);
    await nameSite(t.tenantId, siteId, `risk-${newId().slice(-12)}.example.test`);
    await check(doc, site);
    expect(ran).toHaveLength(3);
    await check(doc, site);
    expect(ran).toHaveLength(3);
  });

  it('an answer that is changed by who got it stays as it was', async () => {
    const check = lookWithinOf(() => ['bad_link_00000000']);
    const site = { tenantId: t.tenantId, siteId: await emptySite(t) };
    const first = (await check(docOf(1), site)) as string[];
    first.length = 0;
    expect(await check(docOf(1), site)).toEqual(['bad_link_00000000']);
  });

  it('a look that fails is not kept', async () => {
    let fails = true;
    const check = lookWithinOf(() => {
      if (fails) throw new Error('broken');
      return [];
    });
    const site = { tenantId: t.tenantId, siteId: await emptySite(t) };
    await expect(check(docOf(1), site)).rejects.toThrow('broken');
    fails = false;
    expect(await check(docOf(1), site)).toEqual([]);
  });

  it('keeps no more than it may, the least used goes first', async () => {
    const { ran, check } = counting();
    // Places for all: each site has 60.
    const sites = Math.ceil((KEPT_LOOKS + 1) / 50);
    const ids = Array.from({ length: sites }, () => newId());
    const ask = (i: number) =>
      check(docOf(`kept ${i}`), { tenantId: t.tenantId, siteId: ids[i % sites] as string });
    // The first two alone, so that it is known which is the oldest.
    await ask(0);
    await ask(1);
    for (let i = 2; i < KEPT_LOOKS; i += 27) {
      await Promise.all(Array.from({ length: 27 }, async (_, k) => ask(i + k)));
    }
    expect(ran).toHaveLength(KEPT_LOOKS);
    // Asked for again, the first is no longer the least used.
    await ask(0);
    await ask(KEPT_LOOKS);
    expect(ran).toHaveLength(KEPT_LOOKS + 1);
    await ask(0);
    expect(ran).toHaveLength(KEPT_LOOKS + 1);
    await ask(1);
    expect(ran).toHaveLength(KEPT_LOOKS + 2);
  }, 60_000);
});

describe('the limit of an hour', () => {
  it('the 61st new document runs nothing and writes nothing; a saved version still goes online', async () => {
    const siteId = await emptySite(t);
    const before = await savedBefore(() => save(siteId, 'before'));
    const { ran, check } = counting();
    setRiskCheck(check);
    await saveMany(siteId, LOOKS_PER_HOUR, (i) => `n${i}`);
    expect(ran).toHaveLength(60);
    for (let i = 0; i < 3; i++) await expect(save(siteId, `more ${i}`)).rejects.toEqual(limited);
    expect(ran).toHaveLength(60);
    expect(await versionsOf(siteId)).toBe(61);
    await yes(siteId, before, 1);
    expect(ran).toHaveLength(61);
    expect(await online(t, siteId)).toEqual({ versionId: before.versionId, wrong: [] });
    // Another site of the company, and a site of another company, have places of their own.
    await save(await emptySite(t), 'elsewhere');
    await save(await emptySite(other), 'elsewhere', other);
    expect(ran).toHaveLength(63);
  }, 60_000);

  it('of 200 yeses to versions no process has kept, 60 run the look', async () => {
    const siteId = await emptySite(t);
    const all = await savedBefore(() => saveMany(siteId, 200, (i) => `old ${i}`));
    const { ran, check } = counting();
    setRiskCheck(check);
    let rev = 1;
    let refused = 0;
    for (const v of all) {
      try {
        ({ rev } = await yes(siteId, v, rev));
      } catch (error) {
        expect(error).toBeInstanceOf(ValidationError);
        if ((error as ValidationError).issues[0]?.path === '') refused++;
      }
    }
    expect(ran).toHaveLength(60);
    expect(refused).toBe(140);
  }, 60_000);

  it('20 calls at once for the last place give one; 20 at once for one document look once', async () => {
    const siteId = await emptySite(t);
    const { ran, check } = counting();
    expect(await askNew(check, siteId, 0, LOOKS_PER_HOUR - 1)).toBe(0);
    const site = { tenantId: t.tenantId, siteId };
    const got = await Promise.allSettled(
      Array.from({ length: 20 }, async (_, i) => check(docOf(`at once ${i}`), site)),
    );
    expect(got.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(ran).toHaveLength(60);

    const second = { ...site, siteId: await emptySite(t) };
    await Promise.all(Array.from({ length: 20 }, async () => check(docOf('same'), second)));
    expect(ran).toHaveLength(61);
  });

  it('two processes count together', async () => {
    const siteId = await emptySite(t);
    const one = counting();
    vi.resetModules();
    const fresh = await import('../../src/sites/risk-look.ts');
    expect(fresh.lookWithinOf).not.toBe(lookWithinOf);
    const ran: string[] = [];
    const two = fresh.lookWithinOf((doc) => {
      ran.push(doc.name);
      return [];
    });
    expect(await askNew(one.check, siteId, 0, 40)).toBe(0);
    for (let i = 100; i < 125; i++) {
      const asked = Promise.resolve(two(docOf(`new ${i}`), { tenantId: t.tenantId, siteId }));
      if (i < 120) await asked;
      else await expect(asked).rejects.toMatchObject({ issues: [{ code: 'rate_limited' }] });
    }
    expect(await askNew(one.check, siteId, 200, 5)).toBe(5);
    expect(one.ran.length + ran.length).toBe(60);
    const db = await import('@erp/db/testing');
    await db.closeConnections();
  });

  it('another spelling of the ids has no places of its own', async () => {
    const siteId = await emptySite(t);
    const { ran, check } = counting();
    expect(await askNew(check, siteId, 0, 60)).toBe(0);
    expect(await askNew(check, siteId.toUpperCase(), 100, 2)).toBe(2);
    expect(await askNew(check, siteId, 200, 2, t.tenantId.toUpperCase())).toBe(2);
    expect(await askNew(check, `{${siteId}}`, 300, 2)).toBe(2);
    expect(await askNew(check, siteId.replaceAll('-', ''), 400, 2)).toBe(2);
    expect(ran).toHaveLength(60);
    // And it has the names of the site.
    const named = await emptySite(t);
    await nameSite(t.tenantId, named, `risk-${newId().slice(-12)}.example.test`);
    const hosts: number[] = [];
    const names = lookWithinOf((_, site) => {
      hosts.push(site.hosts.length);
      return [];
    });
    for (const [i, id] of [named, named.replaceAll('-', '')].entries()) {
      await names(docOf(`names ${i}`), { tenantId: t.tenantId, siteId: id });
    }
    expect(hosts).toEqual([1, 1]);
  });
});

describe('when nobody can count', () => {
  it('nothing runs, nothing is saved and the yes is refused', async () => {
    const siteId = await emptySite(t);
    const v = await savedBefore(() => save(siteId, 'saved'));
    const { ran, check } = counting();
    setRiskCheck(check);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('APP_ENV', 'staging');
    vi.stubEnv('SITES_SIGNING_KEY', '');
    vi.stubEnv('AUTH_SECRET', '');
    await expect(save(siteId, 'next')).rejects.toEqual(missing);
    await expect(yes(siteId, v, 1)).rejects.toEqual(missing);
    expect(ran).toEqual([]);
    expect(await versionsOf(siteId)).toBe(1);
    expect(await online(t, siteId)).toBeNull();
    expect(logged).toHaveBeenCalledTimes(2);
  });

  it.each(['door_count', 'site_domain_list'] as const)(
    '%s of the platform does not answer: the same',
    async (name) => {
      const siteId = await emptySite(t);
      const v = await savedBefore(() => save(siteId, 'saved'));
      const { ran, check } = counting();
      setRiskCheck(check);
      vi.spyOn(console, 'error').mockImplementation(() => {});
      platform.silent = name;
      await expect(save(siteId, 'next')).rejects.toEqual(missing);
      await expect(yes(siteId, v, 1)).rejects.toEqual(missing);
      platform.silent = null;
      expect(ran).toEqual([]);
      expect(await versionsOf(siteId)).toBe(1);
      expect(await online(t, siteId)).toBeNull();
      // The next one goes through: nothing of the failure is kept.
      await yes(siteId, v, 1);
      expect(ran).toHaveLength(1);
    },
  );
});

describe('the look of the product', () => {
  it('flags a false page when it is saved, knows the names of the site, and passes an honest one', async () => {
    setRiskCheck(lookWithin);
    const siteId = await emptySite(t);
    expect((await save(siteId, 'honest')).flagged).toBe(false);
    const doc = { ...docOf(1), name: 'PayPal Support' };
    const db = getTenantDb(t.tenantId);
    const input = { siteId, doc, origin: 'person' as const, basedOn: null };
    expect((await saveVersion(db, person(), input, [])).flagged).toBe(true);
    const named = await emptySite(t);
    await nameSite(t.tenantId, named, `swedbank-kort-${newId().slice(-12)}.example.test`);
    expect((await save(named, 'honest')).flagged).toBe(true);
  });

  it('a document over the limit is an error before it is looked at', async () => {
    const { ran, check } = counting();
    const doc = { ...docOf(1), name: 'x'.repeat(400_001) };
    const site = { tenantId: t.tenantId, siteId: newId() };
    await expect(check(doc, site)).rejects.toThrow(RangeError);
    expect(ran).toEqual([]);
  });

  it('the caller of `sites.saveVersion` and `sites.approve` is told `rate_limited`', async () => {
    const ws = await crmWorkspace();
    await setFeatures(ws.tenantId, { 'sites.core': true, 'sites.edit': true });
    const app = testApp();
    const call = <T>(procedure: string, input: unknown) =>
      answer<T>(app.as(ws.members.admin.session, ws.host).call(procedure, input));
    const at = { tenantId: ws.tenantId, target: 'tenant' as const };
    const siteId = await emptySite(at);
    const kept: Saved[] = [];
    for (let i = 0; i < 2; i++) {
      kept.push(
        (await call<Saved>('sites.saveVersion', { siteId, doc: docOf(i), basedOn: null })).data,
      );
    }
    setRiskCheck(() => {
      throw new ValidationError([{ path: '', code: 'rate_limited' }]);
    });
    const refused = (path: string) => ({
      code: 'VALIDATION',
      data: { issues: [{ path, code: 'rate_limited' }] },
    });
    const saved = await call('sites.saveVersion', { siteId, doc: docOf(9), basedOn: null });
    expect(saved.data).toMatchObject(refused('doc'));
    const [v] = kept as [Saved];
    const approved = await call('sites.approve', {
      siteId,
      versionId: v.versionId,
      sha256: v.sha256,
      purpose: 'go_live',
      expectedRev: 1,
    });
    expect(approved.data).toMatchObject(refused(''));
  });
});
