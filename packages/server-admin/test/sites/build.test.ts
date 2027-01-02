// `staff.sites.build` (TWS12S07b, autobuild/SPEC.md Q45.1207): nobody makes websites today and staff are
// told so; with a stand-in builder what is handed on, what is kept of it and who may ask; and that
// neither staff nor a builder can put a version online, for the store wants a person of the company.
import type { StaffSiteDetail } from '@erp/api-contract-admin';
import { getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import {
  approveVersion,
  readSite,
  type SiteBuildRequest,
  saveVersion,
  setRiskCheck,
  setSiteBuilder,
} from '@erp/server/sites';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { docOf, emptySite, staff, system } from '../../../server/test/sites/store-support.ts';
import { platformSql } from '../../../server/test/sites/support.ts';
import {
  accessOf,
  answer,
  BUILD,
  company,
  conflict,
  FORBIDDEN,
  GET,
  invalid,
  member,
  NOT_FOUND,
  removeCompanies,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const manager = member('manager', ['sites.read', 'sites.manage']);
let t: TestTenant;
beforeAll(async () => {
  setRiskCheck(() => []);
  t = await company();
}, 60_000);
afterEach(() => setSiteBuilder(null));
afterAll(async () => {
  setSiteBuilder(null);
  setRiskCheck(null);
  await removeCompanies();
});
const canBuild = async (siteId: string) =>
  (await answer<StaffSiteDetail>(manager, GET, { tenantId: t.tenantId, siteId })).canBuild;

describe('without an automation', () => {
  it('the answer is `automation_missing`, and the company’s log tells of nobody', async () => {
    const siteId = await emptySite(t);
    expect(await canBuild(siteId)).toBe(false);
    const before = await accessOf(t);
    for (const input of [{}, { siteId }, { wish: 'A page about roofs' }]) {
      const got = await manager.call(BUILD, { tenantId: t.tenantId, ...input });
      expect(got).toMatchObject(conflict('automation_missing'));
    }
    expect(await accessOf(t)).toEqual(before);
    expect((await manager.audit()).filter(({ action }) => action === BUILD)).toEqual([]);
    expect(await manager.call(BUILD, { tenantId: newId() })).toMatchObject(NOT_FOUND);
  });
});

describe('with a builder', () => {
  const asked: SiteBuildRequest[] = [];
  const standIn = async (request: SiteBuildRequest) => {
    asked.push(request);
    return { buildId: 'build-1' };
  };

  it('hands on who asked for what, and keeps no word of the wish', async () => {
    asked.length = 0;
    setSiteBuilder(standIn);
    const siteId = await emptySite(t);
    expect(await canBuild(siteId)).toBe(true);
    const who = member('asker', ['sites.manage']);
    const mark = `wish-${newId().slice(-12)}`;
    const input = { tenantId: t.tenantId.toUpperCase(), siteId, wish: `  ${mark} ` };
    expect(await answer(who, BUILD, input)).toEqual({ started: true, buildId: 'build-1' });
    expect(asked).toEqual([
      {
        tenantId: t.tenantId,
        siteId,
        wish: mark,
        staffId: who.staffId,
        requestId: expect.any(String),
      },
    ]);
    const audit = await who.audit();
    expect(audit).toMatchObject([
      {
        action: BUILD,
        target: `tenant:${t.tenantId}`,
        detail: { buildId: 'build-1', input: { wish: '[redacted]' } },
      },
    ]);
    const access = await accessOf(t);
    expect(access.at(-1)).toMatchObject({
      action: 'staff_access.sites_write',
      staff: who.staffId,
    });
    expect(JSON.stringify([audit, access])).not.toContain(mark);
    await answer(who, BUILD, { tenantId: t.tenantId, wish: '   ' });
    expect(asked.at(-1)).toMatchObject({ siteId: null, wish: null });
  });

  it('asks it nothing for a website the company does not have, a long wish, or without the right', async () => {
    asked.length = 0;
    setSiteBuilder(standIn);
    const call = (input: object, who = manager) =>
      who.call(BUILD, { tenantId: t.tenantId, ...input });
    expect(await call({ siteId: newId() })).toMatchObject(NOT_FOUND);
    expect(await call({ siteId: 'x' })).toMatchObject(invalid('siteId', 'invalid_id'));
    expect(await call({ siteId: '' })).toMatchObject(invalid('siteId', 'invalid_id'));
    expect(await call({ wish: 'x'.repeat(1_001) })).toMatchObject(invalid('wish', 'too_long'));
    expect(await call({}, member('reader', ['sites.read']))).toMatchObject(FORBIDDEN);
    expect(asked).toEqual([]);
    expect((await call({ wish: '😀'.repeat(1_000) })).status).toBe(200);
  });

  it('that fails: nothing is said to be started', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setSiteBuilder(() => Promise.reject(new Error('no room')));
    const who = member('asker', ['sites.manage']);
    const got = await who.call(BUILD, { tenantId: t.tenantId });
    expect(got.status).toBe(500);
    expect(JSON.stringify(got.data)).not.toContain('no room');
    expect(await who.audit()).toEqual([]);
    vi.restoreAllMocks();
  });

  it('puts nothing online: the store refuses a yes of staff and of the system', async () => {
    const siteId = await emptySite(t);
    const db = getTenantDb(t.tenantId);
    const refused: unknown[] = [];
    // A builder that tries all it can.
    setSiteBuilder(async ({ staffId }) => {
      const made = await saveVersion(
        db,
        system(),
        { siteId, doc: docOf('built'), origin: 'automation', basedOn: null },
        [],
      );
      const { rev } = await readSite(db, siteId);
      for (const actor of [system(), { ...staff(), staffId }]) {
        await approveVersion(db, actor, {
          siteId,
          versionId: made.versionId,
          sha256: made.sha256,
          purpose: 'go_live',
          expectedRev: rev,
        }).catch((error: unknown) => refused.push(error));
      }
      return { buildId: made.versionId };
    });
    await answer(manager, BUILD, { tenantId: t.tenantId, siteId });
    expect(refused).toHaveLength(2);
    expect((await readSite(db, siteId)).status).toBe('new');
    expect(
      (
        await platformSql(
          'select 1 as x from platform.site_states where site_id = $1::uuid and status = $2',
          [siteId, 'live'],
        )
      ).length,
    ).toBe(0);
  });
});
