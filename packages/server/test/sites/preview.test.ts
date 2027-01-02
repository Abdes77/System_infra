// Private links to a version (TWS1S07, packages/server/src/sites/preview.ts; autobuild/SPEC.md
// Q45.109): what a link opens, and that an expired, altered or foreign one, and one whose version was
// flagged later, opens nothing. Tenants of this file only.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { portalTokenHash } from '../../src/portal/session.ts';
import {
  approveVersion,
  endPreviews,
  flagVersion,
  makePreview,
  openPreview,
  PREVIEW_TTL_MS,
  PREVIEWS_PER_SITE,
  passEveryLook,
  pauseSite,
  previewUrl,
  setRiskCheck,
  stopSite,
  withdrawApproval,
} from '../../src/sites/index.ts';
import { inChange } from './seams-support.ts';
import { clear, docOf, emptySite, person, rowsOf, save, staff, tracesOf } from './store-support.ts';
import { tenantSql } from './support.ts';

let t: TestTenant;
let other: TestTenant;
beforeAll(async () => {
  [t, other] = await Promise.all([createTestTenant(), createTestTenant()]);
});
afterAll(async () => {
  for (const one of [t, other]) if (one) await purgeTenant(one.tenantId);
});
beforeEach(() => {
  passEveryLook();
});
afterEach(() => {
  setRiskCheck(null);
  vi.unstubAllEnvs();
});

const db = () => getTenantDb(t.tenantId);
const siteRef = (one: TestTenant, siteId: string) => ({
  tenantId: one.tenantId,
  siteId,
  host: 'example.sites.example.test',
});
const code = (value: string) => expect.objectContaining({ name: 'SiteStoreError', code: value });

async function shown() {
  const siteId = await emptySite(t);
  const version = await save(t, siteId, 'preview');
  const { versionId, sha256 } = version;
  const actor = person();
  const link = await makePreview(db(), actor, { siteId, versionId });
  return {
    siteId,
    versionId,
    sha256,
    actor,
    ...link,
    open: () => openPreview(siteRef(t, siteId), link.token),
  };
}

describe('a private link', () => {
  it('opens its version for seven days; only the hash of its token is kept', async () => {
    const { siteId, versionId, actor, token, expiresAt, open } = await shown();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Math.abs(expiresAt.getTime() - Date.now() - PREVIEW_TTL_MS)).toBeLessThan(60_000);
    expect(PREVIEW_TTL_MS).toBe(7 * 24 * 3_600_000);
    expect(await open()).toEqual({ versionId, doc: docOf('preview') });
    const rows = await rowsOf(
      t,
      `select token_hash, created_by::text as created_by from tenant.site_previews
        where tenant_id = $1::uuid and version_id = $2::uuid`,
      [t.tenantId, versionId],
    );
    expect(rows).toEqual([{ token_hash: portalTokenHash(token), created_by: actor.userId }]);
    const traces = await tracesOf(t, siteId);
    expect(traces.audit.at(-1)).toEqual({ action: 'site.preview.make', detail: { versionId } });
    expect(traces.events.at(-1)).toEqual({
      topic: 'site.preview.made',
      payload: { siteId, versionId },
    });
    expect(JSON.stringify(traces)).not.toContain(token);
    expect(JSON.stringify(traces)).not.toContain(portalTokenHash(token));
  });

  it('expired, altered, or for a deleted version: nothing', async () => {
    const { siteId, versionId, token, open } = await shown();
    const site = siteRef(t, siteId);
    const last = token.at(-1) === 'A' ? 'E' : 'A';
    for (const wrong of [
      `${token.slice(0, -1)}${last}`,
      token.toLowerCase(),
      `${token} `,
      token.slice(1),
      portalTokenHash(token),
      '',
      "' or 1=1 --",
    ]) {
      expect(await openPreview(site, wrong), wrong).toBeNull();
    }
    expect(await openPreview(site, undefined as unknown as string)).toBeNull();
    const expires = (interval: string) =>
      tenantSql(t, 'migrator', [
        [
          `update tenant.site_previews set expires_at = now() + $3::interval
            where tenant_id = $1::uuid and version_id = $2::uuid`,
          [t.tenantId, versionId, interval],
        ],
      ]);
    await expires('-1 second');
    expect(await open()).toBeNull();
    await expires('1 hour');
    expect((await open())?.versionId).toBe(versionId);
    // The app's role cannot delete it while the link runs (4509); a restore can.
    await tenantSql(t, 'migrator', [
      [
        'delete from tenant.site_versions where tenant_id = $1::uuid and id = $2::uuid',
        [t.tenantId, versionId],
      ],
    ]);
    expect(await open()).toBeNull();
  });

  it('of another site or another tenant: nothing', async () => {
    const mine = await shown();
    const elsewhere = await emptySite(t);
    expect(await openPreview(siteRef(t, elsewhere), mine.token)).toBeNull();
    expect(await openPreview(siteRef(other, mine.siteId), mine.token)).toBeNull();
    // Another tenant with a site of the very same id.
    await tenantSql(other, 'client', [
      [
        `insert into tenant.sites (tenant_id, id, name) values ($1::uuid, $2::uuid, 'Example')`,
        [other.tenantId, mine.siteId],
      ],
    ]);
    expect(await openPreview(siteRef(other, mine.siteId), mine.token)).toBeNull();
    expect((await mine.open())?.versionId).toBe(mine.versionId);
  });

  it('of a version flagged later: nothing until staff have cleared it, and no new link', async () => {
    const { siteId, versionId, open } = await shown();
    const flag = () => inChange(t, (tx) => flagVersion(tx, versionId, ['fake_bank']));
    await flag();
    expect(await open()).toBeNull();
    await expect(makePreview(db(), person(), { siteId, versionId })).rejects.toEqual(
      code('site_waits_for_staff'),
    );
    await clear(t, siteId, versionId);
    expect((await open())?.versionId).toBe(versionId);
    await makePreview(db(), person(), { siteId, versionId });
    await flag();
    expect(await open()).toBeNull();
  });

  it('of a paused site opens; of one that staff stopped: nothing', async () => {
    const { siteId, versionId, sha256, open } = await shown();
    await approveVersion(db(), person(), {
      siteId,
      versionId,
      sha256,
      purpose: 'go_live',
      expectedRev: 1,
    });
    await pauseSite(db(), person(), { siteId });
    expect((await open())?.versionId).toBe(versionId);
    await stopSite(getTenantDb(t.tenantId, 'admin'), staff(), { siteId, code: 'fake_bank' });
    expect(await open()).toBeNull();
  });

  it('is not made for a version that is not there, nor on a stopped site', async () => {
    const { siteId, versionId } = await shown();
    const notThere = { code: 'NOT_FOUND' };
    await expect(makePreview(db(), person(), { siteId, versionId: newId() })).rejects.toMatchObject(
      notThere,
    );
    await expect(
      makePreview(getTenantDb(other.tenantId), person(), { siteId, versionId }),
    ).rejects.toMatchObject(notThere);
    // A version of another site of the same tenant: no link, no audit row, no event.
    const elsewhere = await emptySite(t);
    const before = await tracesOf(t, siteId);
    await expect(
      makePreview(db(), person(), { siteId: elsewhere, versionId }),
    ).rejects.toMatchObject(notThere);
    expect(await tracesOf(t, siteId)).toEqual(before);
    expect(await tracesOf(t, elsewhere)).toEqual({ audit: [], events: [] });
    await stopSite(getTenantDb(t.tenantId, 'admin'), staff(), { siteId, code: 'fake_bank' });
    await expect(makePreview(db(), person(), { siteId, versionId })).rejects.toEqual(
      code('site_stopped'),
    );
  });
});

const linksOf = async (versionId: string): Promise<number> =>
  (
    await rowsOf(
      t,
      'select 1 from tenant.site_previews where tenant_id = $1::uuid and version_id = $2::uuid',
      [t.tenantId, versionId],
    )
  ).length;

describe('the look before a private link', () => {
  const make = (siteId: string, versionId: string) =>
    makePreview(db(), person(), { siteId, versionId });
  const flagsOf = (versionId: string) =>
    rowsOf(
      t,
      `select codes, source from tenant.site_flags
        where tenant_id = $1::uuid and version_id = $2::uuid`,
      [t.tenantId, versionId],
    );

  it('is taken for each link and never when one is opened', async () => {
    const { siteId, versionId, open } = await shown();
    const seen: unknown[] = [];
    setRiskCheck((doc, site) => {
      seen.push([doc.name, site]);
      return [];
    });
    await make(siteId, versionId);
    expect(seen).toEqual([['Example Consulting preview', { tenantId: t.tenantId, siteId }]]);
    await open();
    await open();
    expect(seen).toHaveLength(1);
  });

  it('what it finds is flagged, no link is made, and those made before open nothing', async () => {
    const { siteId, versionId, open } = await shown();
    let asked = 0;
    setRiskCheck(() => {
      asked += 1;
      return ['fake_bank'];
    });
    await expect(make(siteId, versionId)).rejects.toEqual(code('site_waits_for_staff'));
    expect(await flagsOf(versionId)).toEqual([{ codes: ['fake_bank'], source: 'saved' }]);
    expect((await tracesOf(t, siteId)).audit.at(-1)).toEqual({
      action: 'site.version.flag',
      detail: { versionId, codes: ['fake_bank'] },
    });
    expect(await linksOf(versionId)).toBe(1);
    expect(await open()).toBeNull();
    // It waits now, and is not looked at again; nor is one that staff have cleared.
    await expect(make(siteId, versionId)).rejects.toEqual(code('site_waits_for_staff'));
    await clear(t, siteId, versionId);
    await make(siteId, versionId);
    expect(asked).toBe(1);
    expect(await flagsOf(versionId)).toHaveLength(1);
  });

  it('without one, or when it fails: no link, and nothing is noted of the version', async () => {
    const { siteId, versionId } = await shown();
    const before = await tracesOf(t, siteId);
    setRiskCheck(null);
    await expect(make(siteId, versionId)).rejects.toEqual(code('site_check_missing'));
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    setRiskCheck(() => Promise.reject(new Error('the list did not load')));
    await expect(make(siteId, versionId)).rejects.toEqual(code('site_check_missing'));
    said.mockRestore();
    expect(await linksOf(versionId)).toBe(1);
    expect(await flagsOf(versionId)).toEqual([]);
    expect(await tracesOf(t, siteId)).toEqual(before);
  });

  it('holds no lock of the site, and what happens meanwhile counts', async () => {
    const { siteId, versionId } = await shown();
    setRiskCheck(async () => {
      await stopSite(getTenantDb(t.tenantId, 'admin'), staff(), { siteId, code: 'fake_bank' });
      return [];
    });
    await expect(make(siteId, versionId)).rejects.toEqual(code('site_stopped'));
    expect(await linksOf(versionId)).toBe(1);
  });
});

describe('the end of private links', () => {
  it('the withdrawal of a yes ends those of its version, in the same change', async () => {
    const { siteId, versionId, sha256, open } = await shown();
    const other = await save(t, siteId, 'other');
    const kept = await makePreview(db(), person(), { siteId, versionId: other.versionId });
    await approveVersion(db(), person(), {
      siteId,
      versionId,
      sha256,
      purpose: 'test',
      expectedRev: 1,
    });
    await withdrawApproval(db(), person(), { siteId, versionId });
    expect(await open()).toBeNull();
    expect(await linksOf(versionId)).toBe(0);
    expect((await openPreview(siteRef(t, siteId), kept.token))?.versionId).toBe(other.versionId);
  });

  it('all of a version at once, for the company and for support too; nothing to end writes nothing', async () => {
    const { siteId, versionId, open } = await shown();
    await makePreview(db(), person(), { siteId, versionId });
    const other = await save(t, siteId, 'other');
    const kept = await makePreview(db(), person(), { siteId, versionId: other.versionId });
    const support = { ...person(), staffId: newId() };
    expect(await endPreviews(db(), support, { siteId, versionId })).toBe(2);
    expect(await open()).toBeNull();
    expect((await openPreview(siteRef(t, siteId), kept.token))?.versionId).toBe(other.versionId);
    const after = await tracesOf(t, siteId);
    expect(after.audit.at(-1)).toEqual({
      action: 'site.preview.end',
      detail: { versionId, links: 2 },
    });
    expect(after.events.at(-1)).toEqual({
      topic: 'site.preview.ended',
      payload: { siteId, versionId },
    });
    expect(await endPreviews(db(), person(), { siteId, versionId })).toBe(0);
    expect(await tracesOf(t, siteId)).toEqual(after);
  });

  it('one that is over goes without a word, and is not counted beside one that runs', async () => {
    const { siteId, versionId } = await shown();
    const over = () =>
      tenantSql(t, 'migrator', [
        [
          `update tenant.site_previews set expires_at = now() - interval '1 second'
            where tenant_id = $1::uuid and version_id = $2::uuid`,
          [t.tenantId, versionId],
        ],
      ]);
    await over();
    const before = await tracesOf(t, siteId);
    expect(await endPreviews(db(), person(), { siteId, versionId })).toBe(0);
    expect(await tracesOf(t, siteId)).toEqual(before);
    await makePreview(db(), person(), { siteId, versionId });
    await over();
    await makePreview(db(), person(), { siteId, versionId });
    expect(await endPreviews(db(), person(), { siteId, versionId })).toBe(1);
    expect(await linksOf(versionId)).toBe(0);
    expect((await tracesOf(t, siteId)).audit.at(-1)).toEqual({
      action: 'site.preview.end',
      detail: { versionId, links: 1 },
    });
  });

  it('a version of another site or tenant is not there, and its links stay', async () => {
    const mine = await shown();
    const elsewhere = await emptySite(t);
    const notThere = { code: 'NOT_FOUND' };
    const ofMine = { siteId: mine.siteId, versionId: mine.versionId };
    await expect(
      endPreviews(db(), person(), { ...ofMine, siteId: elsewhere }),
    ).rejects.toMatchObject(notThere);
    await expect(endPreviews(getTenantDb(other.tenantId), person(), ofMine)).rejects.toMatchObject(
      notThere,
    );
    expect((await mine.open())?.versionId).toBe(mine.versionId);
  });

  it('a site has 20 that run at most, over all its versions and for many at once', async () => {
    expect(PREVIEWS_PER_SITE).toBe(20);
    const siteId = await emptySite(t);
    const [one, two] = [await save(t, siteId, 1), await save(t, siteId, 2)];
    const make = (versionId: string) => makePreview(db(), person(), { siteId, versionId });
    const made = await Promise.allSettled(
      Array.from({ length: PREVIEWS_PER_SITE + 3 }, (_, n) =>
        make(n % 2 === 0 ? one.versionId : two.versionId),
      ),
    );
    const refused = made.filter((m) => m.status === 'rejected');
    expect(refused.map((m) => (m as PromiseRejectedResult).reason)).toEqual(
      Array(3).fill(
        expect.objectContaining({
          code: 'VALIDATION',
          issues: [{ path: 'versionId', code: 'too_many' }],
        }),
      ),
    );
    // Another site of the company has places of its own.
    const sister = await emptySite(t);
    const theirs = await save(t, sister, 1);
    await makePreview(db(), person(), { siteId: sister, versionId: theirs.versionId });
    // One that is over counts no more.
    await tenantSql(t, 'migrator', [
      [
        `update tenant.site_previews set expires_at = now() - interval '1 second'
          where tenant_id = $1::uuid and token_hash in (
            select token_hash from tenant.site_previews
             where tenant_id = $1::uuid and version_id = $2::uuid limit 1)`,
        [t.tenantId, one.versionId],
      ],
    ]);
    await make(two.versionId);
    await expect(make(two.versionId)).rejects.toMatchObject({ code: 'VALIDATION' });
  });
});

describe('previewUrl', () => {
  it('is on the free address; on a local stack plain, with its port', () => {
    vi.stubEnv('SITES_DOMAIN', 'sites.example.test');
    expect(previewUrl({ freeHost: 'joinery.sites.example.test' }, 'abc')).toBe(
      'https://joinery.sites.example.test/_s/preview/abc',
    );
    vi.stubEnv('SITES_DOMAIN', 'sites.localhost:3103');
    expect(previewUrl({ freeHost: 'joinery.sites.localhost' }, 'abc')).toBe(
      'http://joinery.sites.localhost:3103/_s/preview/abc',
    );
  });
});
