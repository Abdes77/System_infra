// K1, the websites (track TWS1, docs/design/part-45.md; autobuild/SPEC.md Q45.106, Q45.114). A's
// hostname leads to A's site and to nothing of B: also with B's ids written wherever A can write
// them (a name for B's site, a site with the id of B's site, pointers and decisions that name B's
// rows), with both asked through one gate, whose kept answers must not mix, and with a preview name
// sent (`x-tenant`, `__tenant`), which counts for nothing here. Tenants of this file only.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { hostnameOf, previewAllowed, previewTenantOf } from '../../src/middleware/host.ts';
import {
  createSiteGate,
  isActiveSiteAddress,
  type LiveSite,
  resolveSiteHost,
  type SiteGate,
  siteHostResolver,
} from '../../src/sites/index.ts';
import {
  decisionStatement,
  liveStatement,
  type MadeSite,
  makeSite,
  nameSite,
  removeSiteNames,
  setFeatures,
  siteStatement,
  tenantSql,
  versionStatement,
} from '../sites/support.ts';

const run = newId().replaceAll('-', '').slice(-10);
const free = (label: string): string => `${label}.sites${run}.example.test`;
const own = (label: string): string => `${label}.si${run}.example.test`;

interface Side extends MadeSite {
  t: TestTenant;
  free: string;
  own: string;
}
let a: Side;
let b: Side;

async function side(label: string): Promise<Side> {
  const t = await createTestTenant();
  await setFeatures(t.tenantId, { 'sites.core': true, 'sites.domains': true });
  const site = await makeSite(t);
  const names = { free: free(label), own: own(label) };
  await nameSite(t.tenantId, site.siteId, names.free);
  await nameSite(t.tenantId, site.siteId, names.own, 'custom');
  return { t, ...site, ...names };
}
beforeAll(async () => {
  [a, b] = await Promise.all([side('a'), side('b')]);
});
afterAll(async () => {
  await removeSiteNames();
  for (const s of [a, b]) if (s) await purgeTenant(s.t.tenantId);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const newGate = (): SiteGate => createSiteGate({ resolver: siteHostResolver() });
const idsOf = (site: LiveSite) => ({
  tenantId: site.tenantId,
  siteId: site.siteId,
  versionId: site.versionId,
  approvalId: site.approvalId,
});
const expected = (s: Side) => ({
  tenantId: s.t.tenantId,
  siteId: s.siteId,
  versionId: s.versionId,
  approvalId: s.approvalId,
});
async function liveIds(gate: SiteGate, host: string) {
  const got = await gate.live(host);
  return got.answer === 'open' ? idsOf(got.site) : got;
}
/** Nothing of B in an answer. */
const nothingOfB = (value: unknown): void => {
  const text = JSON.stringify(value, (_k, v) => (v instanceof Set ? [...v] : v));
  for (const id of [b.t.tenantId, b.siteId, b.versionId, b.approvalId, b.free, b.own]) {
    expect(text).not.toContain(id);
  }
};
/** The refusal of the triggers of the yes and of row security. */
const refused = (p: Promise<unknown>) => expect(p).rejects.toMatchObject({ code: '42501' });

describe("K1: a hostname leads to its own tenant's site only", () => {
  it('through one gate, both ways and again from what is kept', async () => {
    const gate = newGate();
    for (let round = 0; round < 2; round += 1) {
      for (const s of [a, b]) {
        for (const host of [s.free, s.own]) {
          expect(await liveIds(gate, host), host).toEqual(expected(s));
        }
      }
    }
    nothingOfB(await gate.open(a.free));
    nothingOfB(await resolveSiteHost(a.own));
    expect(await isActiveSiteAddress(a.t.tenantId, b.own)).toBe(false);
    expect(await isActiveSiteAddress(b.t.tenantId, b.own)).toBe(true);
  });

  it('a preview name sent with the request changes nothing', async () => {
    vi.stubEnv('APP_ENV', 'development');
    vi.stubEnv('VERCEL_ENV', '');
    for (const [host, answer] of [
      [a.free, expected(a)],
      [a.own, expected(a)],
      [free('nobody'), { answer: 'unknown' }],
    ] as const) {
      const request = new Request(`https://${host}/?__tenant=${b.t.subdomain}`, {
        headers: { 'x-tenant': b.t.subdomain, host: b.free, 'x-forwarded-host': b.free },
      });
      // The member API would take it: it is allowed here and names B.
      expect(previewAllowed()).toBe(true);
      expect(previewTenantOf(request)).toBe(b.t.subdomain);
      expect(await liveIds(newGate(), hostnameOf(request)), host).toEqual(answer);
    }
    expect(await liveIds(newGate(), `${a.free}?__tenant=${b.t.subdomain}`)).toEqual({
      answer: 'unknown',
    });
  });

  it("a name A asks for B's site leads to no site; B's names A cannot have", async () => {
    const host = await nameSite(a.t.tenantId, b.siteId, own('stolen'), 'custom');
    const gate = newGate();
    // B's own answer is kept first, under the same site id.
    expect(await liveIds(gate, b.free)).toEqual(expected(b));
    expect(await gate.live(host)).toEqual({ answer: 'unknown' });
    expect(await gate.open(host)).toEqual({ answer: 'unknown' });
    for (const name of [b.free, b.own]) {
      await expect(
        platformApi().site_domain_request(a.t.tenantId, a.siteId, name, 'custom'),
      ).rejects.toMatchObject({ code: 'HOSTNAME_TAKEN' });
      await expect(platformApi().site_domain_deactivate(a.t.tenantId, name)).rejects.toMatchObject({
        code: 'DOMAIN_NOT_FOUND',
      });
    }

    // A site of A with the very id of B's site: each keeps its own.
    const twin = { versionId: newId(), approvalId: newId() };
    await tenantSql(a.t, 'client', [
      siteStatement(a.t.tenantId, b.siteId),
      versionStatement(a.t.tenantId, b.siteId, twin.versionId),
      decisionStatement(a.t.tenantId, b.siteId, twin.versionId, twin.approvalId),
      liveStatement(a.t.tenantId, b.siteId, twin.approvalId),
    ]);
    const shared = newGate();
    for (let round = 0; round < 2; round += 1) {
      expect(await liveIds(shared, b.free)).toEqual(expected(b));
      expect(await liveIds(shared, host)).toEqual({
        tenantId: a.t.tenantId,
        siteId: b.siteId,
        ...twin,
      });
    }
  });

  it("B's ids in A's rows are refused, and planted past the triggers they show nothing", async () => {
    const id = a.t.tenantId;
    // A's role: the pointer, a decision about B's version, a row of B.
    await refused(tenantSql(a.t, 'client', [liveStatement(id, a.siteId, b.approvalId)]));
    await refused(
      tenantSql(a.t, 'client', [decisionStatement(id, a.siteId, b.versionId, newId())]),
    );
    await refused(
      tenantSql(a.t, 'client', [
        decisionStatement(b.t.tenantId, b.siteId, b.versionId, newId(), 'feedback'),
      ]),
    );
    expect(await liveIds(newGate(), a.free)).toEqual(expected(a));

    await tenantSql(a.t, 'migrator', [liveStatement(id, a.siteId, b.approvalId)]);
    const got = await newGate().live(a.free);
    expect(got).toEqual({ answer: 'off', why: 'no_version' });
    nothingOfB(await newGate().open(a.free));
    // A yes and a version of A under B's ids: A's own rows, never B's.
    const version = versionStatement(id, a.siteId, b.versionId, 2);
    const yes = decisionStatement(id, a.siteId, b.versionId, b.approvalId);
    await tenantSql(a.t, 'migrator', [version, yes]);
    expect(await liveIds(newGate(), a.free)).toEqual({
      tenantId: id,
      siteId: a.siteId,
      versionId: b.versionId,
      approvalId: b.approvalId,
    });
    // A withdrawal in A of what is B's id takes nothing off B, and the other way round.
    await tenantSql(a.t, 'migrator', [
      decisionStatement(id, a.siteId, b.versionId, newId(), 'withdrawn'),
    ]);
    expect(await newGate().live(a.free)).toEqual({ answer: 'off', why: 'no_version' });
    expect(await liveIds(newGate(), b.free)).toEqual(expected(b));
    await tenantSql(a.t, 'migrator', [liveStatement(id, a.siteId, a.approvalId)]);
    expect(await liveIds(newGate(), a.free)).toEqual(expected(a));
  });
});
