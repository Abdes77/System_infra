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
  flagVersion,
  makePreview,
  openPreview,
  PREVIEW_TTL_MS,
  passEveryLook,
  pauseSite,
  previewUrl,
  setRiskCheck,
  stopSite,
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
    await tenantSql(t, 'client', [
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
