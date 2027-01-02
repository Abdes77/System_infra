// The store of the websites (TWS1S07, packages/server/src/sites/store.ts; autobuild/SPEC.md
// Q45.104): every function with what it writes, its event and its refusals; a site is made with its
// address or not at all; a version reads the same after the database; numbers without a gap or a
// double. Who may say yes, and what is online when two act at once, is in yes.test.ts. Tenants of
// this file only.

import { FEATURE_KEYS, SITE_LIMIT_DEFAULTS, siteLimitsOf } from '@erp/config';
import { AUDIT_LOG_SOURCE, getTenantDb, platformApi, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { canonicalSite, checkSite, type SiteDoc } from '@erp/site';
import { EXAMPLE_SITES } from '@erp/site/examples';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addSiteImage,
  approveVersion,
  createSite,
  flagVersion,
  giveFeedback,
  goBack,
  listSites,
  listVersions,
  passEveryLook,
  pauseSite,
  putSitePicture,
  readSite,
  releaseSiteSubdomain,
  renameSite,
  resumeSite,
  saveVersion,
  setRiskCheck,
  stopSite,
  withdrawApproval,
} from '../../src/sites/index.ts';
import { changeSite, SAVE_LIMIT } from '../../src/sites/store.ts';
import { bytesOf, sha256Hex, useLocalStore } from '../files/support.ts';
import { inChange } from './seams-support.ts';
import {
  clear,
  docOf,
  emptySite,
  person,
  rowsOf,
  save,
  staff,
  system,
  tracesOf,
} from './store-support.ts';
import { platformSql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** What becomes of the next commits: `before`, they fail; `after`, their answer is lost. */
const commits = vi.hoisted(() => ({ fail: null as null | 'before' | 'after' }));
/** Whether the note that a company holds a name fails. */
const notes = vi.hoisted(() => ({ fail: false }));
vi.mock('@erp/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/db')>();
  return {
    ...original,
    platformApi: (...args: Parameters<typeof original.platformApi>) => {
      const api = original.platformApi(...args);
      if (!notes.fail) return api;
      return { ...api, hostname_hold: () => Promise.reject(new Error('away')) };
    },
    commitChange: async (...args: Parameters<typeof original.commitChange>) => {
      if (commits.fail === 'before') throw new Error('the change fails');
      const result = await original.commitChange(...args);
      if (commits.fail === 'after') throw new Error('the connection is lost');
      return result;
    },
  };
});

const run = newId().replaceAll('-', '').slice(-10);
const DOMAIN = `st${run}.example.test`;
let t: TestTenant;
let other: TestTenant;
const db = () => getTenantDb(t.tenantId);
const admin = () => getTenantDb(t.tenantId, 'admin');

beforeAll(async () => {
  [t, other] = await Promise.all([createTestTenant(), createTestTenant()]);
});
afterAll(async () => {
  for (const one of [t, other]) {
    if (!one) continue;
    await platformSql('delete from platform.site_domains where tenant_id = $1::uuid', [
      one.tenantId,
    ]);
    await purgeTenant(one.tenantId);
  }
});
beforeEach(() => {
  vi.stubEnv('SITES_DOMAIN', DOMAIN);
  passEveryLook();
  commits.fail = null;
});
afterEach(() => {
  setRiskCheck(null);
  vi.unstubAllEnvs();
});

const code = (value: string) => expect.objectContaining({ name: 'SiteStoreError', code: value });
const notFound = expect.objectContaining({ code: 'NOT_FOUND' });
const issues = (...found: { path: string; code: string }[]) =>
  expect.objectContaining({ code: 'VALIDATION', issues: found });
const sitesOf = (one: TestTenant) =>
  rowsOf<{ id: string }>(
    one,
    'select id::text as id from tenant.sites where tenant_id = $1::uuid order by id',
    [one.tenantId],
  );
const addressesOf = async (one: TestTenant) =>
  (await platformApi().site_domain_list(one.tenantId)).map((d) => ({
    siteId: d.siteId,
    hostname: d.hostname,
  }));

describe('createSite', () => {
  it('makes a site with its free address, one audit row and one event', async () => {
    const actor = person();
    const made = await createSite(
      db(),
      actor,
      { name: '  Example Joinery ', wanted: 'Müller' },
      {},
    );
    expect(made).toEqual({
      siteId: expect.any(String),
      address: `muller.${DOMAIN}`,
      status: 'new',
      rev: 1,
      liveApprovalId: null,
      previousApprovalId: null,
    });
    const [row] = await rowsOf(
      t,
      `select name, status, rev, created_by::text as created_by from tenant.sites
        where tenant_id = $1::uuid and id = $2::uuid`,
      [t.tenantId, made.siteId],
    );
    expect(row).toEqual({
      name: 'Example Joinery',
      status: 'new',
      rev: 1,
      created_by: actor.userId,
    });
    expect(await addressesOf(t)).toEqual([{ siteId: made.siteId, hostname: made.address }]);
    expect(await tracesOf(t, made.siteId)).toEqual({
      audit: [{ action: 'site.create', detail: {} }],
      events: [{ topic: 'site.state.changed', payload: { siteId: made.siteId } }],
    });
  });

  it('refuses a name that is none, and nothing is made', async () => {
    const before = [await sitesOf(t), await addressesOf(t)];
    for (const [name, what] of [
      ['   ', 'required'],
      ['x'.repeat(121), 'too_long'],
      ['Example\u0000', 'invalid_format'],
      ['Example \u202egnp.exe', 'invalid_format'],
    ] as const) {
      await expect(createSite(db(), person(), { name, wanted: 'x' }, {}), what).rejects.toEqual(
        issues({ path: 'name', code: what }),
      );
    }
    expect([await sitesOf(t), await addressesOf(t)]).toEqual(before);
  });

  it('without a fit SITES_DOMAIN throws SiteDomainMissingError and leaves no row', async () => {
    const before = [await sitesOf(t), await addressesOf(t)];
    for (const domain of ['', 'no hostname']) {
      vi.stubEnv('SITES_DOMAIN', domain);
      await expect(
        createSite(db(), person(), { name: 'Example', wanted: 'example' }, {}),
      ).rejects.toMatchObject({ name: 'SiteDomainMissingError' });
    }
    expect([await sitesOf(t), await addressesOf(t)]).toEqual(before);
  });

  it('gives the address back when the change fails, and keeps it when only the answer was lost', async () => {
    const before = [await sitesOf(t), await addressesOf(t)];
    commits.fail = 'before';
    await expect(
      createSite(db(), person(), { name: 'Example', wanted: 'lost' }, {}),
    ).rejects.toThrow('the change fails');
    expect([await sitesOf(t), await addressesOf(t)]).toEqual(before);

    commits.fail = 'after';
    await expect(
      createSite(db(), person(), { name: 'Example', wanted: 'lost' }, {}),
    ).rejects.toThrow('the connection is lost');
    const sites = (await sitesOf(t)).map((s) => s.id);
    expect(sites).toHaveLength(2);
    expect((await addressesOf(t)).map((a) => a.siteId).sort()).toEqual(sites);
  });

  it('a free address stays with the company that had it, also after its deletion', async () => {
    const [had, next] = await Promise.all([createTestTenant(), createTestTenant()]);
    const make = (one: TestTenant) =>
      createSite(getTenantDb(one.tenantId), person(), { name: 'Example', wanted: 'Gone Co' }, {});
    try {
      const first = await make(had);
      expect(first.address).toBe(`gone-co.${DOMAIN}`);
      await releaseSiteSubdomain(had.tenantId, first.siteId);
      expect((await make(next)).address).toBe(`gone-co-2.${DOMAIN}`);
      // The company itself has it back.
      expect((await make(had)).address).toBe(first.address);
      await platformSql('delete from platform.site_domains where tenant_id = $1::uuid', [
        had.tenantId,
      ]);
      await purgeTenant(had.tenantId);
      expect((await make(next)).address).toBe(`gone-co-3.${DOMAIN}`);
    } finally {
      for (const one of [had, next]) {
        await platformSql('delete from platform.site_domains where tenant_id = $1::uuid', [
          one.tenantId,
        ]);
        await purgeTenant(one.tenantId);
      }
    }
  });

  it('the address of a site that was not made is free at once', async () => {
    const wanted = { name: 'Example', wanted: 'Never Shown' };
    commits.fail = 'before';
    await expect(createSite(db(), person(), wanted, { 'sites.max': 50 })).rejects.toThrow();
    commits.fail = null;
    const { tenantId } = await createTestTenant();
    try {
      const made = await createSite(getTenantDb(tenantId), person(), wanted, {});
      expect(made.address).toBe(`never-shown.${DOMAIN}`);
    } finally {
      await platformSql('delete from platform.site_domains where tenant_id = $1::uuid', [tenantId]);
      await purgeTenant(tenantId);
    }
  });

  it('a site is made also when its address cannot be noted: the job does it', async () => {
    notes.fail = true;
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const made = await createSite(
        db(),
        person(),
        { name: 'Example', wanted: 'Unnoted' },
        { 'sites.max': 50 },
      );
      expect(made.address).toBe(`unnoted.${DOMAIN}`);
      expect(said).toHaveBeenCalledWith('sites: a free address was not noted', 'Error');
    } finally {
      notes.fail = false;
      said.mockRestore();
    }
  });

  it('ten at once make three, and the fourth is refused; a raised limit makes more', async () => {
    expect(siteLimitsOf({}).max).toBe(3);
    const input = { name: 'Example Bakery', wanted: 'bakery' };
    const theirs = getTenantDb(other.tenantId);
    const tried = await Promise.allSettled(
      Array.from({ length: 10 }, () => createSite(theirs, person(), input, {})),
    );
    expect(tried.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    for (const one of tried)
      if (one.status === 'rejected') expect(one.reason).toEqual(code('site_limit'));
    const sites = (await sitesOf(other)).map((s) => s.id);
    expect(sites).toHaveLength(3);
    // No address is left of the seven.
    expect((await addressesOf(other)).map((a) => a.siteId).sort()).toEqual(sites);

    await expect(createSite(theirs, person(), input, {})).rejects.toEqual(code('site_limit'));
    // The first tenant is below the default; a stored 0 allows none.
    await expect(createSite(db(), person(), input, { 'sites.max': 0 })).rejects.toEqual(
      code('site_limit'),
    );
    await createSite(theirs, person(), input, { 'sites.max': 4 });
    await expect(createSite(theirs, person(), input, { 'sites.max': 4 })).rejects.toEqual(
      code('site_limit'),
    );
    expect(await sitesOf(other)).toHaveLength(4);
  }, 30_000);
});

describe('siteLimitsOf', () => {
  it('takes a whole number of 0 or more, else the default; 0 allows none', () => {
    expect(SITE_LIMIT_DEFAULTS).toEqual({ 'sites.max': 3, 'sites.entries_day': 1_000 });
    expect(siteLimitsOf({ 'sites.max': 0 }).max).toBe(0);
    for (const value of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(siteLimitsOf({ 'sites.max': value }).max, String(value)).toBe(3);
    }
    expect(siteLimitsOf({ 'sites.max': 50, 'other.max': 7 }).max).toBe(50);
    expect(siteLimitsOf({ 'sites.max': 0 }).entriesDay).toBe(1_000);
    expect(siteLimitsOf({ 'sites.entries_day': 0 })).toEqual({ max: 3, entriesDay: 0 });
  });
});

describe('saveVersion', () => {
  /** The example with pictures of this site in place of its made-up ids. */
  async function withPictures(siteId: string, doc: SiteDoc, imageIds: readonly string[]) {
    let text = JSON.stringify(doc);
    for (const word of imageIds) {
      const stored = await putSitePicture(db(), siteId, {
        sha256: sha256Hex(bytesOf(word)),
        width: 480,
        height: 320,
        files: [{ width: 480, bytes: bytesOf(word) }],
      });
      const { id } = await inChange(t, (tx) =>
        addSiteImage(tx, siteId, stored, { source: 'upload', url: null }),
      );
      text = text.replaceAll(`"${word}"`, `"${id}"`);
    }
    return JSON.parse(text) as SiteDoc;
  }

  it.each(EXAMPLE_SITES.map((site) => [site.key, site] as const))(
    'saves the example %s, and the stored one has the same hash',
    async (_key, { doc, imageIds }) => {
      useLocalStore();
      const siteId = await emptySite(t);
      const mine = await withPictures(siteId, doc, imageIds);
      const saved = await saveVersion(
        db(),
        person(),
        { siteId, doc: mine, origin: 'automation', basedOn: null },
        FEATURE_KEYS,
      );
      const [row] = await rowsOf<{ doc: SiteDoc; sha256: string; origin: string }>(
        t,
        'select doc, sha256, origin from tenant.site_versions where tenant_id = $1::uuid and id = $2::uuid',
        [t.tenantId, saved.versionId],
      );
      expect(row?.origin).toBe('automation');
      expect(row?.doc).toEqual(mine);
      expect(row?.sha256).toBe(saved.sha256);
      expect(sha256Hex(bytesOf(canonicalSite(row?.doc as SiteDoc)))).toBe(saved.sha256);
    },
    30_000,
  );

  it('stores what checkSite answered, not what was handed in, with its notes, audit row and event', async () => {
    const siteId = await emptySite(t);
    let reads = 0;
    const doc = {
      ...docOf('one'),
      // Another name each time it is read.
      get name() {
        reads += 1;
        return `Example ${reads}`;
      },
    };
    const saved = await saveVersion(
      db(),
      person(),
      { siteId, doc, origin: 'person', basedOn: null },
      [],
    );
    expect(saved).toMatchObject({ number: 1, flagged: false });
    expect(saved.notes).toEqual(
      (
        checkSite(docOf('one'), { features: [], entitlements: [], imageIds: new Set() }) as {
          notes: unknown;
        }
      ).notes,
    );
    const [row] = await rowsOf<{ doc: SiteDoc }>(
      t,
      'select doc from tenant.site_versions where tenant_id = $1::uuid and id = $2::uuid',
      [t.tenantId, saved.versionId],
    );
    expect(sha256Hex(bytesOf(canonicalSite(row?.doc as SiteDoc)))).toBe(saved.sha256);
    const { versionId } = saved;
    expect(await tracesOf(t, siteId)).toEqual({
      audit: [{ action: 'site.version.save', detail: { versionId, origin: 'person', codes: [] } }],
      events: [{ topic: 'site.version.saved', payload: { siteId, versionId } }],
    });
  });

  it('reads the same after the database: signs, numbers and writings that look alike', async () => {
    const siteId = await emptySite(t);
    // Composed and decomposed, a zero width joiner, a character of two halves.
    for (const name of [
      'Caf\u00e9',
      'Cafe\u0301',
      'a\u200db',
      'Example \u{1f3e0}',
      '\\u0041 "x"',
    ]) {
      const saved = await saveVersion(
        db(),
        person(),
        { siteId, doc: { ...docOf(1), name }, origin: 'person', basedOn: null },
        [],
      );
      const [row] = await rowsOf<{ doc: SiteDoc }>(
        t,
        'select doc from tenant.site_versions where tenant_id = $1::uuid and id = $2::uuid',
        [t.tenantId, saved.versionId],
      );
      expect(row?.doc.name).toBe(name);
      expect(sha256Hex(bytesOf(canonicalSite(row?.doc as SiteDoc)))).toBe(saved.sha256);
    }
    const doubles = await rowsOf(
      t,
      'select sha256 from tenant.site_versions where tenant_id = $1::uuid and site_id = $2::uuid group by sha256',
      [t.tenantId, siteId],
    );
    expect(doubles).toHaveLength(5);
  });

  it('gives the problems of checkSite back as they are and saves nothing', async () => {
    const siteId = await emptySite(t);
    const [craftsman] = EXAMPLE_SITES;
    const poisoned = JSON.parse(
      JSON.stringify(docOf(1)).replace('{', '{"__proto__":{"name":"another"},'),
    );
    for (const doc of [craftsman?.doc, null, { format: 2 }, { ...docOf(1), extra: 1 }, poisoned]) {
      const answer = checkSite(doc, { features: [], entitlements: [], imageIds: new Set() });
      if (answer.ok) throw new Error('the document has no problem');
      await expect(
        saveVersion(db(), person(), { siteId, doc, origin: 'person', basedOn: null }, []),
      ).rejects.toEqual(issues(...answer.problems));
    }
    expect((await tracesOf(t, siteId)).audit).toEqual([]);
  });

  it('checks a document of one site 30 times a minute, refused ones too, and no more', async () => {
    const [siteId, second] = [await emptySite(t), await emptySite(t)];
    const bad = (site: string) =>
      saveVersion(
        getTenantDb(t.tenantId),
        person(),
        { siteId: site, doc: {}, origin: 'person', basedOn: null },
        [],
      ).then(
        () => 'saved',
        (error) => {
          expect(error).toBeInstanceOf(ValidationError);
          return (error as ValidationError).issues.some((i) => i.code === 'rate_limited');
        },
      );
    vi.useFakeTimers({ toFake: ['Date'], now: Math.floor(Date.now() / 60_000) * 60_000 });
    try {
      // Another company that names the site finds none, before and after, and takes none of its places.
      const stranger = () => save(other, siteId, 1);
      for (let n = 0; n <= SAVE_LIMIT.max; n += 1)
        await expect(stranger()).rejects.toEqual(notFound);
      const all: unknown[] = [];
      for (let n = 0; n < SAVE_LIMIT.max; n += 1) all.push(await bad(siteId));
      expect(new Set(all)).toEqual(new Set([false]));
      // The same site written otherwise too; a good document is not looked at either.
      expect(await bad(siteId.toUpperCase())).toBe(true);
      await expect(save(t, siteId, 1)).rejects.toMatchObject({
        issues: [{ path: '', code: 'rate_limited' }],
      });
      await expect(stranger()).rejects.toEqual(notFound);
      expect(await bad(second)).toBe(false);
      vi.setSystemTime(Date.now() + SAVE_LIMIT.windowSeconds * 1_000);
      expect((await save(t, siteId, 1)).number).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('numbers eight saved at once from 1 to 8', async () => {
    const siteId = await emptySite(t);
    const saved = await Promise.all(Array.from({ length: 8 }, (_, i) => save(t, siteId, i)));
    expect(saved.map((s) => s.number).sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect((await save(t, siteId, 'ninth')).number).toBe(9);
  });

  it('keeps what a version is based on when it is this site’s, else nothing', async () => {
    const siteId = await emptySite(t);
    const elsewhere = await save(t, await emptySite(t), 1);
    const first = await save(t, siteId, 1);
    const basedOn = async (id: string) => {
      const { versionId } = await saveVersion(
        db(),
        person(),
        { siteId, doc: docOf(2), origin: 'person', basedOn: id },
        [],
      );
      const [row] = await rowsOf<{ based_on: string | null }>(
        t,
        'select based_on::text as based_on from tenant.site_versions where tenant_id = $1::uuid and id = $2::uuid',
        [t.tenantId, versionId],
      );
      return row?.based_on;
    };
    expect(await basedOn(first.versionId)).toBe(first.versionId);
    expect(await basedOn(elsewhere.versionId)).toBeNull();
    expect(await basedOn(newId())).toBeNull();
  });

  it('writes a flag for what the look finds; a look that fails saves nothing', async () => {
    const siteId = await emptySite(t);
    const seen: unknown[] = [];
    setRiskCheck(async (doc, site) => {
      seen.push([doc.name, site]);
      return ['fake_bank', 'asks_for_code', 'fake_bank'];
    });
    const saved = await save(t, siteId, 'bank');
    expect(seen).toEqual([['Example Consulting bank', { tenantId: t.tenantId, siteId }]]);
    expect(saved.flagged).toBe(true);
    expect(
      await rowsOf(
        t,
        'select codes, source, version_id::text as version_id from tenant.site_flags where tenant_id = $1::uuid and site_id = $2::uuid',
        [t.tenantId, siteId],
      ),
    ).toEqual([
      { codes: ['fake_bank', 'asks_for_code'], source: 'saved', version_id: saved.versionId },
    ]);
    const { events } = await tracesOf(t, siteId);
    expect(events.map((e) => e.topic).sort()).toEqual(['site.state.changed', 'site.version.saved']);

    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const check of [
      () => {
        throw new Error('it read "Example Consulting"');
      },
      () => 'fake_bank' as unknown as string[],
      () => ['Not a code: Example Consulting'],
    ]) {
      setRiskCheck(check);
      await expect(save(t, siteId, 'next')).rejects.toEqual(code('site_check_missing'));
    }
    expect(JSON.stringify(said.mock.calls)).not.toContain('Example Consulting');
    expect(said).toHaveBeenCalledTimes(3);
    said.mockRestore();
    setRiskCheck(() => []);
    expect((await save(t, siteId, 'next')).number).toBe(2);
  });
});

describe('without a look at suspicious websites', () => {
  it('nothing is saved: site_check_missing', async () => {
    const siteId = await emptySite(t);
    setRiskCheck(null);
    await expect(save(t, siteId, 1)).rejects.toEqual(code('site_check_missing'));
    expect((await listVersions(db(), siteId)).versions).toEqual([]);
    expect(await tracesOf(t, siteId)).toEqual({ audit: [], events: [] });
    passEveryLook();
    expect((await save(t, siteId, 1)).number).toBe(1);
  });
});

describe('staff in a support session', () => {
  it('are no author of a member: the rows name nobody, the audit row names the staff member', async () => {
    const siteId = await emptySite(t);
    const member = person();
    const support = { ...member, staffId: newId(), requestId: `s-${newId()}` };
    const { versionId, sha256 } = await saveVersion(
      db(),
      support,
      { siteId, doc: docOf(1), origin: 'person', basedOn: null },
      [],
    );
    const yes = { siteId, versionId, sha256, purpose: 'test', expectedRev: 1 } as const;
    await approveVersion(db(), member, yes);
    await expect(
      giveFeedback(db(), support, { siteId, versionId, text: 'Shorter' }),
    ).rejects.toEqual(code('site_not_a_person'));
    await withdrawApproval(db(), support, { siteId, versionId });
    await renameSite(db(), support, { siteId, name: 'Example Two' });

    const authors = await rowsOf(
      t,
      `select 'version' as what, created_by::text as who from tenant.site_versions
        where tenant_id = $1::uuid and site_id = $2::uuid
       union all
       select decision, user_id::text from tenant.site_approvals
        where tenant_id = $1::uuid and site_id = $2::uuid
       union all
       select 'site', updated_by::text from tenant.sites where tenant_id = $1::uuid and id = $2::uuid
       order by 1`,
      [t.tenantId, siteId],
    );
    expect(authors).toEqual([
      { what: 'site', who: null },
      { what: 'version', who: null },
      { what: 'withdrawn', who: null },
      { what: 'yes', who: member.userId },
    ]);
    const audit = await rowsOf(
      t,
      `select action, actor_user_id::text as member, actor_staff_id::text as staff
         from ${AUDIT_LOG_SOURCE} a
        where tenant_id = $1::uuid and object_id = $2 order by id`,
      [t.tenantId, siteId],
    );
    const both = { member: member.userId, staff: support.staffId };
    expect(audit).toEqual([
      { action: 'site.version.save', ...both },
      { action: 'site.approve', member: member.userId, staff: null },
      { action: 'site.withdraw', ...both },
      { action: 'site.rename', ...both },
    ]);
  });
});

describe('a site’s life', () => {
  it('goes through every function, with its audit rows and events, which hold ids and codes only', async () => {
    const siteId = await emptySite(t);
    const actor = person();
    const one = await save(t, siteId, 'first');
    const two = await save(t, siteId, 'second');
    const yes = (v: typeof one, expectedRev: number, purpose: 'go_live' | 'test' = 'go_live') =>
      approveVersion(db(), actor, {
        siteId,
        versionId: v.versionId,
        sha256: v.sha256,
        purpose,
        expectedRev,
      });

    const tested = await yes(one, 1, 'test');
    expect(tested).toMatchObject({ status: 'new', rev: 1, liveApprovalId: null });
    const live = await yes(one, 1);
    expect(live).toEqual({
      siteId,
      status: 'live',
      rev: 2,
      liveApprovalId: live.approvalId,
      previousApprovalId: null,
      approvalId: live.approvalId,
    });
    const next = await yes(two, 2);
    expect(next).toMatchObject({
      status: 'live',
      rev: 3,
      liveApprovalId: next.approvalId,
      previousApprovalId: live.approvalId,
    });
    // The same version once more, online already: nothing is written.
    expect(await yes(two, 3)).toEqual(next);
    expect(await goBack(db(), actor, { siteId, expectedRev: 3 })).toMatchObject({
      status: 'live',
      rev: 4,
      liveApprovalId: live.approvalId,
      previousApprovalId: next.approvalId,
    });
    expect(await pauseSite(db(), actor, { siteId })).toMatchObject({ status: 'paused', rev: 5 });
    expect(await pauseSite(db(), actor, { siteId })).toMatchObject({ status: 'paused', rev: 5 });
    await expect(
      withdrawApproval(db(), actor, { siteId, versionId: one.versionId }),
    ).rejects.toEqual(code('site_version_live'));
    expect(await resumeSite(db(), actor, { siteId })).toMatchObject({ status: 'live', rev: 6 });
    expect(await resumeSite(db(), actor, { siteId })).toMatchObject({ status: 'live', rev: 6 });
    const said = await giveFeedback(db(), actor, {
      siteId,
      versionId: two.versionId,
      text: ' The phone number is wrong ',
    });
    expect(await withdrawApproval(db(), actor, { siteId, versionId: two.versionId })).toMatchObject(
      { status: 'live', rev: 7, previousApprovalId: null },
    );
    // Taken back already: nothing is written.
    expect(await withdrawApproval(db(), actor, { siteId, versionId: two.versionId })).toMatchObject(
      { rev: 7 },
    );
    await expect(goBack(db(), actor, { siteId, expectedRev: 7 })).rejects.toEqual(
      code('site_no_previous'),
    );
    expect(await renameSite(db(), actor, { siteId, name: ' Example Two ' })).toMatchObject({
      rev: 8,
    });
    const stopper = staff();
    expect(await stopSite(admin(), stopper, { siteId, code: 'fake_bank' })).toEqual({
      siteId,
      status: 'stopped',
      rev: 9,
      liveApprovalId: live.approvalId,
      previousApprovalId: null,
    });

    const decisions = await rowsOf(
      t,
      `select decision, purpose, feedback, user_id::text as user_id from tenant.site_approvals
        where tenant_id = $1::uuid and site_id = $2::uuid order by at`,
      [t.tenantId, siteId],
    );
    const by = { user_id: actor.userId, feedback: null, purpose: null };
    expect(decisions).toEqual([
      { ...by, decision: 'yes', purpose: 'test' },
      ...Array(2).fill({ ...by, decision: 'yes', purpose: 'go_live' }),
      { ...by, decision: 'feedback', feedback: 'The phone number is wrong' },
      { ...by, decision: 'withdrawn' },
    ]);
    const [row] = await rowsOf(
      t,
      'select name, stopped_code from tenant.sites where tenant_id = $1::uuid and id = $2::uuid',
      [t.tenantId, siteId],
    );
    expect(row).toEqual({ name: 'Example Two', stopped_code: 'fake_bank' });

    const { audit, events } = await tracesOf(t, siteId);
    expect(audit.map((a) => a.action)).toEqual([
      'site.version.save',
      'site.version.save',
      ...Array(3).fill('site.approve'),
      'site.back',
      // A second pause and a second resume write nothing.
      'site.pause',
      'site.resume',
      'site.feedback',
      'site.withdraw',
      'site.rename',
      'site.stop',
    ]);
    expect(audit.at(-1)?.detail).toEqual({ code: 'fake_bank' });
    expect(events.map((e) => e.topic)).toEqual([
      'site.version.saved',
      'site.version.saved',
      ...Array(6).fill('site.state.changed'),
      'site.feedback.given',
      'site.state.changed',
      'site.renamed',
      'site.state.changed',
      // What the company's admins are told of (sites/tell-job.ts).
      'site.stopped',
    ]);
    expect(events.at(-1)?.payload).toEqual({ siteId, code: 'fake_bank' });
    expect(events.find((e) => e.topic === 'site.feedback.given')?.payload).toEqual({
      siteId,
      approvalId: said.approvalId,
    });
    for (const event of events.filter((e) => e.topic === 'site.state.changed')) {
      expect(event.payload).toEqual({ siteId });
    }
    const text = JSON.stringify([audit, events]);
    for (const word of ['phone number', 'Example Two', 'Example Consulting']) {
      expect(text).not.toContain(word);
    }
  });

  it('refuses in a stopped site everything that puts something online', async () => {
    const siteId = await emptySite(t);
    const one = await save(t, siteId, 1);
    const two = await save(t, siteId, 2);
    const yes = (v: typeof one, expectedRev: number) =>
      approveVersion(db(), person(), {
        siteId,
        versionId: v.versionId,
        sha256: v.sha256,
        purpose: 'go_live',
        expectedRev,
      });
    await yes(one, 1);
    await yes(two, 2);
    const { rev } = await stopSite(admin(), staff(), { siteId, code: 'fake_bank' });
    for (const [what, act] of [
      ['yes', () => yes(one, rev)],
      ['pause', () => pauseSite(db(), person(), { siteId })],
      ['resume', () => resumeSite(db(), person(), { siteId })],
      ['back', () => goBack(db(), person(), { siteId, expectedRev: rev })],
      // Another reason, by the tenant's own role: the trigger refuses.
      ['stop', () => stopSite(db(), staff(), { siteId, code: 'mistake' })],
    ] as const) {
      await expect(act(), what).rejects.toEqual(code('site_stopped'));
    }
    // Taking back is always possible; staff may write another reason.
    await withdrawApproval(db(), person(), { siteId, versionId: one.versionId });
    expect(await stopSite(admin(), staff(), { siteId, code: 'phishing' })).toMatchObject({
      status: 'stopped',
      previousApprovalId: null,
    });
  });

  it('stopSite is for staff, with a code', async () => {
    const siteId = await emptySite(t);
    for (const actor of [person(), system()]) {
      await expect(stopSite(admin(), actor, { siteId, code: 'fake_bank' })).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
    }
    await expect(
      stopSite(admin(), staff(), { siteId, code: 'It looks like a bank' }),
    ).rejects.toEqual(issues({ path: 'code', code: 'invalid_format' }));
  });

  it('a site without a live version is neither paused, resumed nor taken back', async () => {
    const siteId = await emptySite(t);
    await expect(pauseSite(db(), person(), { siteId })).rejects.toEqual(code('site_no_version'));
    await expect(resumeSite(db(), person(), { siteId })).rejects.toEqual(code('site_no_version'));
    await expect(goBack(db(), person(), { siteId, expectedRev: 1 })).rejects.toEqual(
      code('site_no_previous'),
    );
    await expect(goBack(db(), person(), { siteId, expectedRev: 2 })).rejects.toEqual(
      code('site_changed'),
    );
  });

  it('refuses a feedback that is empty, too long or broken', async () => {
    const siteId = await emptySite(t);
    const { versionId } = await save(t, siteId, 1);
    for (const [text, what] of [
      [' \n ', 'required'],
      ['x'.repeat(4001), 'too_long'],
      ['a\u0000b', 'invalid_format'],
      ['half \ud83c', 'invalid_format'],
    ] as const) {
      await expect(giveFeedback(db(), person(), { siteId, versionId, text }), what).rejects.toEqual(
        issues({ path: 'text', code: what }),
      );
    }
    await giveFeedback(db(), person(), { siteId, versionId, text: 'x'.repeat(4000) });
  });

  it('answers NotFoundError for a site or version that is not there, or is another site’s', async () => {
    const siteId = await emptySite(t);
    const mine = await save(t, siteId, 1);
    const { versionId, sha256 } = await save(t, await emptySite(t), 1);
    for (const [site, version] of [
      [siteId, versionId],
      [siteId, newId()],
      [newId(), mine.versionId],
    ] as const) {
      for (const purpose of ['go_live', 'test'] as const) {
        await expect(
          approveVersion(db(), person(), {
            siteId: site,
            versionId: version,
            sha256,
            purpose,
            expectedRev: 1,
          }),
        ).rejects.toEqual(notFound);
      }
      const both = { siteId: site, versionId: version };
      await expect(withdrawApproval(db(), person(), both)).rejects.toEqual(notFound);
      await expect(giveFeedback(db(), person(), { ...both, text: 'x' })).rejects.toEqual(notFound);
    }
    const gone = newId();
    for (const act of [
      () => save(t, gone, 1),
      () => pauseSite(db(), person(), { siteId: gone }),
      () => resumeSite(db(), person(), { siteId: gone }),
      () => goBack(db(), person(), { siteId: gone, expectedRev: 1 }),
      () => renameSite(db(), person(), { siteId: gone, name: 'x' }),
      () => stopSite(admin(), staff(), { siteId: gone, code: 'x' }),
      () => inChange(t, (tx) => flagVersion(tx, newId(), ['fake_bank'])),
    ]) {
      await expect(act()).rejects.toEqual(notFound);
    }
  });
});

describe('flagVersion', () => {
  it('writes the flag and its event in the caller’s change, and leaves the site as it is', async () => {
    const siteId = await emptySite(t);
    const { versionId, sha256 } = await save(t, siteId, 1);
    await approveVersion(db(), person(), {
      siteId,
      versionId,
      sha256,
      purpose: 'go_live',
      expectedRev: 1,
    });
    const before = (await tracesOf(t, siteId)).events.length;
    await inChange(t, (tx) => flagVersion(tx, versionId, []));
    expect((await tracesOf(t, siteId)).events).toHaveLength(before);
    await inChange(t, (tx) => flagVersion(tx, versionId, ['bad_link'], 'nightly'));
    expect((await tracesOf(t, siteId)).events.at(-1)).toEqual({
      topic: 'site.state.changed',
      payload: { siteId },
    });
    const [row] = await rowsOf(
      t,
      `select s.status, s.rev, f.codes, f.source from tenant.sites s
         join tenant.site_flags f on f.tenant_id = s.tenant_id and f.site_id = s.id
        where s.tenant_id = $1::uuid and s.id = $2::uuid`,
      [t.tenantId, siteId],
    );
    expect(row).toEqual({ status: 'live', rev: 2, codes: ['bad_link'], source: 'nightly' });
    for (const codes of [['Bad link'], [''], 'bad_link' as unknown as string[]]) {
      await expect(inChange(t, (tx) => flagVersion(tx, versionId, codes))).rejects.toThrow(
        TypeError,
      );
    }
    // More than a flag may hold: cut, never refused, else nothing would be flagged at all.
    const many = Array.from({ length: 900 }, (_, i) => `c${i}_${'x'.repeat(55)}`);
    await inChange(t, (tx) => flagVersion(tx, versionId, many));
  });
});

describe('what a person is shown', () => {
  it('a site: its versions by number, and whether one of them waits for staff', async () => {
    const siteId = await emptySite(t);
    const empty = {
      id: siteId,
      name: 'Example Plumbing',
      status: 'new',
      rev: 1,
      live: null,
      previous: null,
      waitsForStaff: false,
      stoppedCode: null,
    };
    expect(await readSite(db(), siteId)).toEqual(empty);
    const [one, two, three] = [
      await save(t, siteId, 1),
      await save(t, siteId, 2),
      await save(t, siteId, 3),
    ];
    const yes = (v: typeof one, expectedRev: number) =>
      approveVersion(db(), person(), {
        siteId,
        versionId: v.versionId,
        sha256: v.sha256,
        purpose: 'go_live',
        expectedRev,
      });
    await yes(one, 1);
    await yes(two, 2);
    const shown = {
      ...empty,
      status: 'live',
      rev: 3,
      live: { versionId: two.versionId, number: 2 },
      previous: { versionId: one.versionId, number: 1 },
    };
    expect(await readSite(db(), siteId)).toEqual(shown);
    const flag = (v: typeof one) => inChange(t, (tx) => flagVersion(tx, v.versionId, ['bad_link']));
    // The previous, the live and the newest one count; each is cleared before the next.
    for (const v of [one, two, three]) {
      await flag(v);
      expect((await readSite(db(), siteId)).waitsForStaff).toBe(true);
      await clear(t, siteId, v.versionId);
      expect((await readSite(db(), siteId)).waitsForStaff).toBe(false);
    }
    // An older draft that nobody is shown does not.
    await save(t, siteId, 4);
    await flag(three);
    expect(await readSite(db(), siteId)).toEqual(shown);
    await stopSite(admin(), staff(), { siteId, code: 'fake_bank' });
    expect(await readSite(db(), siteId)).toMatchObject({
      status: 'stopped',
      stoppedCode: 'fake_bank',
    });

    const listed = await listSites(db());
    expect(listed.find((site) => site.id === siteId)).toEqual({
      id: siteId,
      name: 'Example Plumbing',
      status: 'stopped',
      rev: 4,
    });
    expect(listed.map((site) => site.id).sort()).toEqual((await sitesOf(t)).map(({ id }) => id));
    expect(await listSites(getTenantDb(other.tenantId))).not.toContainEqual(
      expect.objectContaining({ id: siteId }),
    );
  });

  it('the versions, 20 at a time, with the yeses that still hold and never the document', async () => {
    const siteId = await emptySite(t);
    const saved: Awaited<ReturnType<typeof save>>[] = [];
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      for (let n = 1; n <= 41; n += 1) {
        // More than `SAVE_LIMIT` takes in a minute.
        if (n === SAVE_LIMIT.max) vi.setSystemTime(Date.now() + SAVE_LIMIT.windowSeconds * 1_000);
        saved.push(await save(t, siteId, n));
      }
    } finally {
      vi.useRealTimers();
    }
    const pages: Awaited<ReturnType<typeof listVersions>>[] = [];
    let before: number | null = null;
    do {
      const page = await listVersions(db(), siteId, before);
      pages.push(page);
      before = page.next;
    } while (before !== null);
    expect(pages.map((page) => page.versions.length)).toEqual([20, 20, 1]);
    const all = pages.flatMap((page) => page.versions);
    expect(all.map((v) => [v.number, v.id, v.sha256])).toEqual(
      saved.map((v) => [v.number, v.versionId, v.sha256]).reverse(),
    );
    expect(Object.keys(all[0] ?? {}).sort()).toEqual([
      'approvals',
      'createdAt',
      'flagged',
      'id',
      'number',
      'origin',
      'sha256',
    ]);
    expect(JSON.stringify(all)).not.toContain('Example Consulting');
    // Exactly 20: there is no other page.
    expect((await listVersions(db(), siteId, 21)).next).toBeNull();

    const last = saved[40] as (typeof saved)[number];
    const actor = person();
    const newest = async () => (await listVersions(db(), siteId)).versions[0];
    const say = (purpose: 'go_live' | 'test', expectedRev: number) =>
      approveVersion(db(), actor, {
        siteId,
        versionId: last.versionId,
        sha256: last.sha256,
        purpose,
        expectedRev,
      });
    await say('test', 1);
    await say('go_live', 1);
    expect(await newest()).toMatchObject({
      flagged: false,
      approvals: [
        { purpose: 'go_live', userId: actor.userId, at: expect.any(Date) },
        { purpose: 'test', userId: actor.userId, at: expect.any(Date) },
      ],
    });
    // Another one goes online, and the yes to this one is taken back: none of them holds.
    const fortieth = saved[39] as (typeof saved)[number];
    await approveVersion(db(), actor, {
      siteId,
      versionId: fortieth.versionId,
      sha256: fortieth.sha256,
      purpose: 'go_live',
      expectedRev: 2,
    });
    await withdrawApproval(db(), actor, { siteId, versionId: last.versionId });
    await inChange(t, (tx) => flagVersion(tx, last.versionId, ['bad_link']));
    expect(await newest()).toMatchObject({ approvals: [], flagged: true });
    await clear(t, siteId, last.versionId);
    expect(await newest()).toMatchObject({ flagged: false });
  }, 60_000);

  it('of a site that is not there, or another tenant’s: NotFoundError', async () => {
    const theirs = await emptySite(other);
    for (const siteId of [newId(), theirs]) {
      await expect(readSite(db(), siteId)).rejects.toEqual(notFound);
      await expect(listVersions(db(), siteId)).rejects.toEqual(notFound);
    }
  });
});

describe('a refusal of the triggers', () => {
  it('comes out as its code; a missing right stays the error it is', async () => {
    const siteId = await emptySite(t);
    const { versionId, sha256 } = await save(t, siteId, 1);
    const { approvalId } = await approveVersion(db(), person(), {
      siteId,
      versionId,
      sha256,
      purpose: 'go_live',
      expectedRev: 1,
    });
    const says = (text: string, params: unknown[]) =>
      changeSite(db(), person(), siteId, {
        action: 'test.site',
        apply: async (tx) => {
          await tx.query(text, params);
        },
      });
    const ids = [t.tenantId, siteId];
    await expect(
      says(
        'update tenant.sites set live_approval_id = $3::uuid where tenant_id = $1::uuid and id = $2::uuid',
        [...ids, newId()],
      ),
    ).rejects.toEqual(code('site_changed'));
    await expect(
      says('delete from tenant.sites where tenant_id = $1::uuid and id = $2::uuid', ids),
    ).rejects.toEqual(code('site_changed'));
    await expect(
      says(
        `insert into tenant.site_approvals (tenant_id, id, site_id, version_id, decision)
         values ($1::uuid, $3::uuid, $2::uuid, $4::uuid, 'withdrawn')`,
        [...ids, newId(), versionId],
      ),
    ).rejects.toEqual(code('site_version_live'));
    await expect(
      says(
        `insert into tenant.site_approvals (tenant_id, id, site_id, version_id, decision)
         values ($1::uuid, $3::uuid, $2::uuid, $4::uuid, 'staff_cleared')`,
        [...ids, newId(), versionId],
      ),
    ).rejects.toEqual(code('site_stopped'));
    await inChange(t, (tx) => flagVersion(tx, versionId, ['bad_link']));
    await expect(
      says(
        'update tenant.sites set previous_approval_id = $3::uuid where tenant_id = $1::uuid and id = $2::uuid',
        [...ids, approvalId],
      ),
    ).rejects.toEqual(code('site_waits_for_staff'));
    await stopSite(admin(), staff(), { siteId, code: 'fake_bank' });
    await expect(
      says(
        'update tenant.sites set previous_approval_id = $3::uuid where tenant_id = $1::uuid and id = $2::uuid',
        [...ids, approvalId],
      ),
    ).rejects.toEqual(code('site_stopped'));

    // Another tenant's row: SQLSTATE 42501 too, and no word of ours.
    await expect(
      says(`insert into tenant.sites (tenant_id, id, name) values ($1::uuid, $2::uuid, 'x')`, [
        other.tenantId,
        newId(),
      ]),
    ).rejects.toSatisfy(
      (e: { name: string; code: string }) => e.code === '42501' && e.name !== 'SiteStoreError',
    );
  });
});
