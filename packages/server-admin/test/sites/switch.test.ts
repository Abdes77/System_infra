// `staff.sites.getSwitch` and `staff.sites.switch` (TWS12S02, autobuild/SPEC.md Q45.1203): who may, the
// row with its audit row in one transaction, `stale`, a missing row, and that the gate of the sites says
// `switch` for every website and shows them again. The switch is one row for the whole database, which
// every other test of a website reads: so this file has databases of its own (`twoRegions`). With them it
// also looks at a website of a company another region serves.
import type { SiteSwitch } from '@erp/api-contract-admin';
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { createSiteGate, siteHostResolver } from '@erp/server/sites';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../db/test/regions/two-regions.ts';
import {
  decisionStatement,
  liveStatement,
  nameSite,
  setFeatures,
  siteStatement,
  tenantSql,
  versionStatement,
} from '../../../server/test/sites/support.ts';
import {
  answer,
  conflict,
  FORBIDDEN,
  GET,
  GET_SWITCH,
  invalid,
  member,
  SWITCH,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const REASON = 'Somebody sends spam through the forms';
let regions: TwoRegions;
const hosts: string[] = [];
const sites = {} as Record<'eu' | 'na', { t: TestTenant; siteId: string }>;

beforeAll(async () => {
  regions = await twoRegions();
  for (const region of ['eu', 'eu', 'na'] as const) {
    for (const [name, value] of Object.entries(regions.stubWithHelpers(region))) {
      vi.stubEnv(name, value);
    }
    const t = await regions.createTenant(region);
    await setFeatures(t.tenantId, { 'sites.core': true });
    const [siteId, versionId, approvalId] = [newId(), newId(), newId()];
    await tenantSql(t, 'migrator', [
      siteStatement(t.tenantId, siteId),
      versionStatement(t.tenantId, siteId, versionId),
      decisionStatement(t.tenantId, siteId, versionId, approvalId),
      liveStatement(t.tenantId, siteId, approvalId),
    ]);
    const host = `bakery-${siteId.slice(-12)}.sites.example.test`;
    await nameSite(t.tenantId, siteId, host);
    sites[region] = { t, siteId };
    if (region === 'eu') hosts.push(host);
  }
  // This process is the staff API beside the deployment of `eu` from here on.
  for (const [name, value] of Object.entries(regions.stubWithHelpers('eu'))) {
    vi.stubEnv(name, value);
  }
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);
beforeEach(async () => {
  await regions.sql(
    'platform',
    `insert into platform.site_switch (id, "on") values (1, true)
     on conflict (id) do update set "on" = true, changed_by = null`,
  );
});

const stored = async () =>
  (
    await regions.sql<{ on: boolean; changed_by: string | null }>(
      'platform',
      'select "on", changed_by::text as changed_by from platform.site_switch',
    )
  )[0];
/** What a visitor of each site gets, asked by a gate that keeps nothing from before. */
const asked = () =>
  Promise.all(
    hosts.map(async (host) => {
      const got = await createSiteGate({ resolver: siteHostResolver() }).live(host);
      return got.answer === 'off' ? got.why : got.answer;
    }),
  );

describe('the switch of every website', () => {
  it('takes every website off and shows them again; each change has its audit row with the reason', async () => {
    const who = member('switcher', ['sites.read', 'sites.switch']);
    expect(await answer<SiteSwitch>(who, GET_SWITCH)).toEqual({
      on: true,
      changedAt: expect.stringMatching(/Z$/),
      changedBy: null,
    });
    expect(await asked()).toEqual(['open', 'open']);

    const reason = `${REASON} ${'x'.repeat(300)}`;
    const off = await answer<SiteSwitch>(who, SWITCH, { on: false, expected: true, reason });
    expect(off).toEqual({ on: false, changedAt: expect.any(String), changedBy: who.staffId });
    expect(Math.abs(Date.now() - Date.parse(off.changedAt as string))).toBeLessThan(60_000);
    expect(await answer(who, GET_SWITCH)).toEqual(off);
    expect(await asked()).toEqual(['switch', 'switch']);

    await answer(who, SWITCH, { on: true, expected: false, reason: REASON });
    expect(await asked()).toEqual(['open', 'open']);
    expect(await who.audit()).toEqual([
      {
        action: SWITCH,
        target: 'sites:switch',
        detail: expect.objectContaining({ on: false, previous: true, reason }),
      },
      {
        action: SWITCH,
        target: 'sites:switch',
        detail: expect.objectContaining({ on: true, previous: false, reason: REASON }),
      },
    ]);
  });

  it('needs sites.switch: sites.manage is not enough, and support only reads it', async () => {
    for (const who of [member('manager', ['sites.read', 'sites.manage']), member('support')]) {
      expect(await who.call(SWITCH, { on: false, expected: true, reason: REASON })).toMatchObject(
        FORBIDDEN,
      );
      expect((await answer<SiteSwitch>(who, GET_SWITCH)).on).toBe(true);
      expect(await who.audit()).toEqual([]);
    }
    const switcher = member('switcher', ['sites.switch']);
    expect(await switcher.call(GET_SWITCH)).toMatchObject(FORBIDDEN);
    expect(await stored()).toEqual({ on: true, changed_by: null });
  });

  it('another state than the one seen is stale: nothing is written; of two at once one wins', async () => {
    const who = member('owner');
    const call = (on: boolean, expected: boolean) =>
      who.call(SWITCH, { on, expected, reason: REASON });
    expect(await call(false, false)).toMatchObject(conflict('stale'));
    expect(await call(true, false)).toMatchObject(conflict('stale'));
    expect(await stored()).toEqual({ on: true, changed_by: null });
    expect(await who.audit()).toEqual([]);
    const both = await Promise.all([call(false, true), call(false, true)]);
    expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await stored()).toEqual({ on: false, changed_by: who.staffId });
    expect(await who.audit()).toHaveLength(1);
  });

  it('a missing row is off, and is written again', async () => {
    const who = member('owner');
    await regions.sql('platform', 'delete from platform.site_switch');
    expect(await answer(who, GET_SWITCH)).toEqual({ on: false, changedAt: null, changedBy: null });
    expect(await asked()).toEqual(['switch', 'switch']);
    expect(await who.call(SWITCH, { on: true, expected: true, reason: REASON })).toMatchObject(
      conflict('stale'),
    );
    expect(await stored()).toBeUndefined();
    await answer(who, SWITCH, { on: true, expected: false, reason: REASON });
    expect(await stored()).toEqual({ on: true, changed_by: who.staffId });
    expect(await asked()).toEqual(['open', 'open']);
  });

  it('refuses a reason that is missing, short or long', async () => {
    const who = member('owner');
    for (const [reason, code] of [
      ['', 'required'],
      [' a ', 'too_short'],
      ['x'.repeat(501), 'too_long'],
    ] as const) {
      expect(await who.call(SWITCH, { on: false, expected: true, reason })).toMatchObject(
        invalid('reason', code),
      );
    }
    expect(await stored()).toEqual({ on: true, changed_by: null });
  });
});

describe('a company another region serves', () => {
  it('is answered as the other staff calls that open its database are', async () => {
    const who = member('owner');
    const { t, siteId } = sites.na;
    const { tenantId } = t;
    const usual = await who.call('audit.list', { tenantId });
    const res = await who.call(GET, { tenantId, siteId });
    // Staff reach every region's database, so both are answered.
    expect([usual.status, res.status]).toEqual([200, 200]);
    expect(res.data).toMatchObject({ tenantId, siteId, status: 'live' });
  });
});
