// `staff.sites.look` and `staff.sites.clear`, the look at the end of a stop, and the three alarms about
// websites that wait (TWS12S06a, autobuild/SPEC.md Q45.1204), with the real store and the real jobs: who
// may clear what and when, that nothing goes online by it, that staff read text and nothing else, and
// the whole way of a version that is flagged, cleared and found bad once more.
import type { StaffSiteDetail, StaffSiteLook } from '@erp/api-contract-admin';
import { getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { enqueueJob } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { registerServerJobs } from '@erp/server';
import {
  approveVersion,
  flagVersion,
  pauseSite,
  type RiskFinding,
  readSite,
  resumeSite,
  saveVersion,
  setRiskCheck,
} from '@erp/server/sites';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { inChange } from '../../../server/test/sites/seams-support.ts';
import {
  docOf,
  emptySite,
  online,
  person,
  rowsOf,
  tracesOf,
} from '../../../server/test/sites/store-support.ts';
import { platformSql } from '../../../server/test/sites/support.ts';
import { evaluateRules } from '../../src/fleet/alerts.ts';
import { alertText } from '../../src/fleet/text.ts';
import {
  SITES_FLAGGED_LIVE_RULE,
  SITES_FLAGGED_RULE,
  SITES_LOOK_FAILED_RULE,
} from '../../src/sites/alert-rules.ts';
import {
  accessOf,
  answer,
  CLEAR,
  company,
  conflict,
  END_STOP,
  FORBIDDEN,
  GET,
  goLive,
  invalid,
  LOOK,
  liveSite,
  member,
  NOT_FOUND,
  removeCompanies,
  STOP,
} from './support.ts';

/** What today's lists find beside the real ones, by the name of the website, and what breaks. */
const today = vi.hoisted(() => ({
  finds: {} as Record<string, string[]>,
  throws: new Set<string>(),
}));
vi.mock('../../../server/src/sites/risk.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../server/src/sites/risk.ts')>();
  const found = (name: string): string[] => {
    if (today.throws.has(name) || today.throws.has('*')) throw new Error(`broken by ${name}`);
    return today.finds[name] ?? today.finds['*'] ?? [];
  };
  const siteRisk: typeof original.siteRisk = (doc, site) => [
    ...original.siteRisk(doc, site),
    ...found(doc.name),
  ];
  const riskFindings: typeof original.riskFindings = (doc, site) => [
    ...original.riskFindings(doc, site),
    ...found(doc.name).map((code): RiskFinding => ({ code, page: null, section: null, text: 'x' })),
  ];
  return { ...original, siteRisk, riskFindings };
});

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const manager = member('manager', ['sites.read', 'sites.manage']);
const REASON = 'It is an honest shop';
let t: TestTenant;
let other: TestTenant;
/** Of the alarms alone: whoever runs the jobs of `t` first runs those of all cases before, over 100. */
let quiet: TestTenant;
beforeAll(async () => {
  [t, other, quiet] = await Promise.all([company(), company(), company()]);
}, 60_000);
beforeEach(() => {
  resetJobs();
  registerServerJobs();
  setRiskCheck(() => []);
  Object.assign(today, { finds: {}, throws: new Set() });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  setRiskCheck(null);
  resetJobs();
  await closeJobsHarness();
  await platformSql('delete from platform.alerts where subject_id = any($1::text[])', [
    [t.tenantId, other.tenantId, quiet.tenantId],
  ]);
  await removeCompanies();
});

const db = (one = t) => getTenantDb(one.tenantId);
const flag = (versionId: string, codes = ['brand_0000000a'], one = t) =>
  inChange(one, (tx) => flagVersion(tx, versionId, codes));
const newestFlag = async (versionId: string, one = t): Promise<string> => {
  const [row] = await rowsOf<{ id: string }>(
    one,
    `select id::text as id from tenant.site_flags
      where tenant_id = $1::uuid and version_id = $2::uuid order by at desc limit 1`,
    [one.tenantId, versionId],
  );
  return (row as { id: string }).id;
};
const clearings = (versionId: string, one = t) =>
  rowsOf(
    one,
    `select user_id from tenant.site_approvals
      where tenant_id = $1::uuid and version_id = $2::uuid and decision = 'staff_cleared'`,
    [one.tenantId, versionId],
  );
const look = (siteId: string, versionId: string, who = manager, one = t) =>
  who.call(LOOK, { tenantId: one.tenantId, siteId, versionId });
const clear = (siteId: string, versionId: string, flagId: string, who = manager, one = t) =>
  who.call(CLEAR, { tenantId: one.tenantId, siteId, versionId, flagId, reason: REASON });
/** A website that was never online, with one version that waits. */
async function waiting(one = t) {
  const siteId = await emptySite(one);
  const doc = docOf(newId());
  const input = { siteId, doc, origin: 'person' as const, basedOn: null };
  const version = await saveVersion(db(one), person(), input, []);
  await flag(version.versionId, undefined, one);
  return { siteId, doc, ...version, flagId: await newestFlag(version.versionId, one) };
}
const settle = (one = t) => runJobsUntilIdle({ tenantIds: [one.tenantId] });
const copyOf = async (siteId: string, one = t) =>
  (
    await platformSql(
      `select status, flagged, look_failed from platform.site_states
        where tenant_id = $1::uuid and site_id = $2::uuid`,
      [one.tenantId, siteId],
    )
  )[0];
/** The codes of the open alarms about a website, after the three rules ran. */
async function alarms(siteId: string, one = t): Promise<string[]> {
  await evaluateRules({
    rules: [SITES_FLAGGED_LIVE_RULE, SITES_FLAGGED_RULE, SITES_LOOK_FAILED_RULE],
    now: new Date(),
    tenantIds: [one.tenantId],
    deps: { env: {} },
  });
  const rows = (await platformSql(
    `select code, params from platform.alerts
      where subject_id = $1 and resolved_at is null and key like '%' || $2 order by code`,
    [one.tenantId, siteId],
  )) as { code: string; params: Record<string, number | string> }[];
  for (const { code, params } of rows) {
    const { title, body } = alertText(code, params);
    expect(`${title} ${body}`).not.toMatch(/\{\{|Example|brand_|link_/);
    expect(
      Object.keys(params)
        .filter((key) => key !== 'count')
        .sort(),
    ).toEqual(['siteId', 'tenantId']);
  }
  return rows.map((row) => row.code);
}

describe('clearing', () => {
  it('lets the company say yes, puts nothing online, and keeps the reason out of the company', async () => {
    const v = await waiting();
    const yes = async () =>
      approveVersion(db(), person(), {
        ...{ siteId: v.siteId, versionId: v.versionId, sha256: v.sha256, purpose: 'go_live' },
        expectedRev: (await readSite(db(), v.siteId)).rev,
      });
    await expect(yes()).rejects.toMatchObject({ code: 'site_waits_for_staff' });
    const before = await readSite(db(), v.siteId);
    const res = await clear(v.siteId, v.versionId, v.flagId);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data as StaffSiteDetail).toMatchObject({ flagged: false, waiting: [] });
    // Nothing of the site moved.
    expect(await readSite(db(), v.siteId)).toEqual({ ...before, waitsForStaff: false });
    expect(await online(t, v.siteId)).toBeNull();
    const { audit, events } = await tracesOf(t, v.siteId);
    expect(audit.at(-1)).toEqual({
      action: 'site.version.clear',
      detail: { versionId: v.versionId, flagId: v.flagId },
    });
    expect(events.slice(-2)).toEqual([
      { topic: 'site.state.changed', payload: { siteId: v.siteId } },
      { topic: 'site.version.cleared', payload: { siteId: v.siteId, versionId: v.versionId } },
    ]);
    expect(JSON.stringify([audit, events])).not.toContain(REASON);
    expect((await manager.audit()).at(-1)).toMatchObject({
      action: CLEAR,
      target: `tenant:${t.tenantId}`,
      detail: { reason: REASON, versionId: v.versionId, flagId: v.flagId },
    });
    await yes();
    expect(await online(t, v.siteId)).toEqual({ versionId: v.versionId, wrong: [] });
  });

  it('not with an older flag, not twice, and not what never waited', async () => {
    const v = await waiting();
    await flag(v.versionId, ['bad_link_0000000b']);
    expect(await clear(v.siteId, v.versionId, v.flagId)).toMatchObject(conflict('stale'));
    expect(await clear(v.siteId, v.versionId, newId())).toMatchObject(conflict('stale'));
    expect(await clearings(v.versionId)).toEqual([]);
    const newest = await newestFlag(v.versionId);
    expect((await clear(v.siteId, v.versionId, newest)).status).toBe(200);
    expect(await clear(v.siteId, v.versionId, newest)).toMatchObject(conflict('not_flagged'));
    expect(await clearings(v.versionId)).toEqual([{ user_id: null }]);
    const siteId = await liveSite(t);
    const { live } = await readSite(db(), siteId);
    expect(await clear(siteId, live?.versionId as string, newId())).toMatchObject(
      conflict('not_flagged'),
    );
  });

  it('at the same moment as a new flag: either it is stale, or the version waits again (20 rounds)', async () => {
    for (let round = 0; round < 20; round += 1) {
      const v = await waiting();
      const both = [
        () => clear(v.siteId, v.versionId, v.flagId),
        () => flag(v.versionId, ['lookalike_0000000c']),
      ];
      if (round % 2 === 1) both.reverse();
      await Promise.all(both.map((run) => run()));
      // Whoever was first, nobody cleared what they had not seen.
      expect((await readSite(db(), v.siteId)).waitsForStaff, `round ${round}`).toBe(true);
    }
  }, 60_000);

  it('two staff members at once: one clears', async () => {
    const v = await waiting();
    const second = member('second', ['sites.manage']);
    const both = await Promise.all([
      clear(v.siteId, v.versionId, v.flagId),
      clear(v.siteId, v.versionId, v.flagId, second),
    ]);
    expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await clearings(v.versionId)).toHaveLength(1);
  });

  it('not for a version of another website or of another company, and not without the right', async () => {
    const [mine, sibling, theirs] = [await waiting(), await waiting(), await waiting(other)];
    for (const call of [clear, (s: string, v: string) => look(s, v)]) {
      expect(await call(mine.siteId, sibling.versionId, sibling.flagId)).toMatchObject(NOT_FOUND);
      expect(await call(mine.siteId, theirs.versionId, theirs.flagId)).toMatchObject(NOT_FOUND);
      expect(await call(theirs.siteId, theirs.versionId, theirs.flagId)).toMatchObject(NOT_FOUND);
      expect(await call(mine.siteId, newId(), mine.flagId)).toMatchObject(NOT_FOUND);
    }
    const opened = await accessOf(t);
    for (const who of [member('support'), member('other', ['sites.read', 'sites.switch'])]) {
      expect(await clear(mine.siteId, mine.versionId, mine.flagId, who)).toMatchObject(FORBIDDEN);
      expect(await look(mine.siteId, mine.versionId, who)).toMatchObject(FORBIDDEN);
    }
    expect(await accessOf(t)).toEqual(opened);
    for (const v of [mine, sibling]) expect(await clearings(v.versionId)).toEqual([]);
    expect(await clearings(theirs.versionId, other)).toEqual([]);
  });

  it('refuses a reason that is missing or short, and an id that is none', async () => {
    const v = await waiting();
    const named = { tenantId: t.tenantId, siteId: v.siteId, versionId: v.versionId };
    const all = { ...named, flagId: v.flagId };
    for (const [reason, code] of [
      ['  ', 'required'],
      ['ab', 'too_short'],
      ['x'.repeat(501), 'too_long'],
    ] as const) {
      expect(await manager.call(CLEAR, { ...all, reason })).toMatchObject(invalid('reason', code));
    }
    expect(await manager.call(CLEAR, { ...all, flagId: 'x', reason: REASON })).toMatchObject(
      invalid('flagId', 'invalid_id'),
    );
    expect(await manager.call(LOOK, { ...named, versionId: 'x' })).toMatchObject(
      invalid('versionId', 'invalid_id'),
    );
  });
});

describe('reading what was found', () => {
  const text = (body: string) => {
    const doc = structuredClone(docOf(newId())) as ReturnType<typeof docOf> & { pages: object[] };
    const [first] = doc.pages as { sections: object[] }[];
    first?.sections.push({
      ...{ id: 'hostile', part: 'text', variant: 'plain', facts: [] },
      content: { title: null, body: { en: body }, picture: null },
    });
    return doc;
  };
  async function flagged(doc: ReturnType<typeof docOf>) {
    const siteId = await emptySite(t);
    const input = { siteId, doc, origin: 'person' as const, basedOn: null };
    const { versionId } = await saveVersion(db(), person(), input, []);
    await flag(versionId);
    return { siteId, versionId };
  }

  it('the codes, the findings with their place, and every text and link; the company’s log has the row', async () => {
    const mark = '\u200f<img src=x onerror=alert(1)>';
    const body = `${mark} Enter your password. [Go](https://203.0.113.7/login)`;
    const v = await flagged(text(body));
    const before = (await accessOf(t)).length;
    const seen = await answer<StaffSiteLook>(manager, LOOK, { tenantId: t.tenantId, ...v });
    expect(seen).toMatchObject({
      versionId: v.versionId,
      number: 1,
      waits: true,
      flagId: await newestFlag(v.versionId),
      codes: ['brand_0000000a'],
      cut: false,
    });
    expect(
      seen.findings?.map(({ code, section }) => [code.replace(/_\w{8}$/, ''), section]),
    ).toEqual(
      expect.arrayContaining([
        ['asks_for_secrets', 'hostile'],
        ['bad_link', 'hostile'],
      ]),
    );
    const home = seen.pages.find(({ texts }) => texts.some(({ section }) => section === 'hostile'));
    const said = home?.texts.filter(({ section }) => section === 'hostile').map((one) => one.text);
    expect(said?.join('')).toContain('onerror=alert(1)');
    expect(home?.links).toContain('https://203.0.113.7/login');
    expect(seen.pages[0]).toMatchObject({ key: null });
    const rows = await accessOf(t);
    expect(rows).toHaveLength(before + 1);
    expect(rows.at(-1)).toMatchObject({
      action: 'staff_access.sites_read',
      staff: manager.staffId,
    });
  });

  it('a document of 400,000 bytes stays in its bounds, and the answer says that it was cut', async () => {
    const doc = text('x');
    const [page] = doc.pages as { sections: object[] }[];
    for (let i = 0; i < 25; i += 1) {
      page?.sections.push({
        ...{ id: `long-${i}`, part: 'text', variant: 'plain', facts: [] },
        content: { title: null, body: { en: '😀 ab'.repeat(990) }, picture: null },
      });
    }
    const v = await flagged(doc);
    const seen = await answer<StaffSiteLook>(manager, LOOK, { tenantId: t.tenantId, ...v });
    const all = seen.pages.flatMap(({ texts, links }) => [
      ...texts.map((one) => one.text),
      ...links,
    ]);
    expect(seen.cut).toBe(true);
    expect(Math.max(...all.map((one) => one.length))).toBeLessThanOrEqual(200);
    expect(all.join('').length).toBeLessThanOrEqual(100_000);
    expect(all.join('').length).toBeGreaterThan(99_000);
    for (const one of all) expect(one).not.toMatch(/^[\udc00-\udfff]|[\ud800-\udbff]$/);
  });

  it('a version nothing was found in is not read; a look that fails still shows the document', async () => {
    const siteId = await liveSite(t);
    const { live } = await readSite(db(), siteId);
    expect(await look(siteId, live?.versionId as string)).toMatchObject(conflict('not_flagged'));
    const v = await waiting();
    today.throws.add('*');
    const seen = (await look(v.siteId, v.versionId)).data as StaffSiteLook;
    expect(seen).toMatchObject({ findings: null, codes: ['brand_0000000a'] });
    expect(seen.pages.length).toBeGreaterThan(1);
  });
});

describe('the end of a stop looks first', () => {
  const stopAndEnd = async (siteId: string) => {
    const named = { tenantId: t.tenantId, siteId, reason: REASON };
    const { rev } = await answer<StaffSiteDetail>(manager, STOP, { ...named, code: 'fraud' });
    return () => manager.call(END_STOP, { ...named, expectedRev: rev });
  };

  it('a version today’s lists know is flagged: the site is paused and does not come back', async () => {
    const siteId = await liveSite(t);
    const end = await stopAndEnd(siteId);
    today.finds['*'] = ['brand_0000000d'];
    expect(await end()).toMatchObject({
      status: 200,
      data: { status: 'paused', flagged: true, waiting: [{ codes: ['brand_0000000d'] }] },
    });
    await expect(resumeSite(db(), person(), { siteId })).rejects.toMatchObject({
      code: 'site_waits_for_staff',
    });
  });

  it('a look that throws: the stop stands, and the next try ends it', async () => {
    const siteId = await liveSite(t);
    const end = await stopAndEnd(siteId);
    today.throws.add('*');
    expect(await end()).toMatchObject(conflict('look_failed'));
    expect(await readSite(db(), siteId)).toMatchObject({ status: 'stopped', waitsForStaff: false });
    today.throws.clear();
    expect(await end()).toMatchObject({ status: 200, data: { status: 'paused', flagged: false } });
    await resumeSite(db(), person(), { siteId });
  });
});

describe('the alarms', () => {
  it('online: critical; paused: a warning; stopped: none; nothing waits: none, by the event job alone', async () => {
    const siteId = await liveSite(quiet);
    const { live } = await readSite(db(quiet), siteId);
    await flag(live?.versionId as string, undefined, quiet);
    await settle(quiet);
    expect(await copyOf(siteId, quiet)).toMatchObject({ status: 'live', flagged: true });
    expect(await alarms(siteId, quiet)).toEqual(['sites_flagged_live']);
    await pauseSite(db(quiet), person(), { siteId });
    await settle(quiet);
    expect(await alarms(siteId, quiet)).toEqual(['sites_flagged']);
    await answer(manager, STOP, {
      tenantId: quiet.tenantId,
      siteId,
      code: 'fraud',
      reason: REASON,
    });
    await settle(quiet);
    expect(await alarms(siteId, quiet)).toEqual([]);
  });

  // The review of TWS12S06a: what the critical alarm says is true for each version it can be about.
  it('the version before the live one waits: critical too, and its words name that case', async () => {
    const siteId = await liveSite(quiet, 2);
    const { previous } = await readSite(db(quiet), siteId);
    await flag(previous?.versionId as string, undefined, quiet);
    await settle(quiet);
    expect(await alarms(siteId, quiet)).toEqual(['sites_flagged_live']);
    const { body } = alertText('sites_flagged_live', { tenantId: quiet.tenantId, siteId });
    expect(body).toMatch(/the version visitors see, or another one/);
    expect(body).toMatch(/the one before it/);
  });

  it('a clean version over a flagged one ends it without the nightly job', async () => {
    const v = await waiting(quiet);
    await settle(quiet);
    expect(await alarms(v.siteId, quiet)).toEqual(['sites_flagged']);
    const input = {
      siteId: v.siteId,
      doc: docOf(newId()),
      origin: 'person' as const,
      basedOn: null,
    };
    await saveVersion(db(quiet), person(), input, []);
    const ran = (await settle(quiet)).map((run) => run.job);
    expect(ran).not.toContain('sites.look');
    expect(ran).not.toContain('sites.states');
    expect(await copyOf(v.siteId, quiet)).toMatchObject({ flagged: false });
    expect(await alarms(v.siteId, quiet)).toEqual([]);
  });

  const night = async (one: TestTenant) => {
    await platformSql(
      'update platform.site_states set looked_on = looked_on - 1 where tenant_id = $1::uuid',
      [one.tenantId],
    );
    await inChange(one, (tx) => enqueueJob(tx, 'sites.look', {}));
    await settle(one);
  };

  it('a look that fails at night opens the third, and the next good night ends it', async () => {
    const one = await company();
    const siteId = await liveSite(one);
    today.throws.add('*');
    await night(one);
    expect(await alarms(siteId, one)).toEqual(['sites_look_failed']);
    today.throws.clear();
    await night(one);
    expect(await alarms(siteId, one)).toEqual([]);
    await platformSql('delete from platform.alerts where subject_id = $1', [one.tenantId]);
  });

  it('the whole way: flagged at night, cleared, and found bad again by a new host and a new look-alike', async () => {
    const one = await company();
    const siteId = await emptySite(one);
    const { versionId } = await goLive(one, siteId);
    const wait = async () => {
      const { waiting: all } = await answer<StaffSiteDetail>(manager, GET, {
        ...{ tenantId: one.tenantId, siteId },
      });
      return all.map(({ codes, flagId }) => ({ codes, flagId }));
    };
    const codes = ['brand_0000000e'];
    today.finds['*'] = codes;
    for (const fresh of ['brand_0000000e', 'bad_link_0000000f', 'lookalike_00000010']) {
      if (!codes.includes(fresh)) codes.push(fresh);
      await night(one);
      const [found, ...more] = await wait();
      expect(more).toEqual([]);
      expect(found?.codes).toEqual([fresh]);
      expect(await alarms(siteId, one)).toEqual(['sites_flagged_live']);
      const res = await clear(siteId, versionId, found?.flagId as string, manager, one);
      expect(res.status).toBe(200);
      const ran = (await settle(one)).map((run) => run.job);
      expect(ran).toEqual(expect.arrayContaining(['sites.state', 'sites.tell']));
      expect(ran).not.toContain('sites.states');
      expect(await copyOf(siteId, one)).toMatchObject({ status: 'live', flagged: false });
      expect(await alarms(siteId, one)).toEqual([]);
    }
    // What was cleared alone is found again and writes nothing.
    await night(one);
    expect(await wait()).toEqual([]);
    expect(await online(one, siteId)).toEqual({ versionId, wrong: [] });
    await platformSql('delete from platform.alerts where subject_id = $1', [one.tenantId]);
  }, 60_000);
});
