// The websites and the regions (docs/design/part-31.md 2.18): a deployment shows the sites of the
// tenants its region serves. A site of another region's tenant is an unknown host, for a visitor and
// for a private preview, and nothing is read in that tenant's database; its own region shows it.
// The tenants, the names and the switch live in databases of this file alone (`twoRegions`).
import { newId } from '@erp/db/id';
import { closeConnections, type TestTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type DeployedRegion,
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../db/test/regions/two-regions.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** The tenants whose database was read while a gate was asked. */
const reads = vi.hoisted(() => [] as string[]);
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    getTenantDb: (...args: Parameters<typeof real.getTenantDb>) => {
      reads.push(args[0]);
      return real.getTenantDb(...args);
    },
  };
});

const { createSiteGate } = await import('../../src/sites/serve.ts');
const { siteHostResolver } = await import('../../src/sites/host.ts');
const { isActiveSiteAddress } = await import('../../src/tenant-payments/seams.ts');
const {
  decisionStatement,
  liveStatement,
  nameSite,
  platformSql,
  setFeatures,
  siteStatement,
  tenantSql,
  versionStatement,
} = await import('./support.ts');

let regions: TwoRegions;
const sites = {} as Record<DeployedRegion, { t: TestTenant; host: string }>;

/** This process is the deployment of `region` from here on. */
function deploy(region: DeployedRegion): void {
  for (const [name, value] of Object.entries(regions.stubWithHelpers(region))) {
    vi.stubEnv(name, value);
  }
}

beforeAll(async () => {
  regions = await twoRegions();
  for (const region of ['eu', 'na'] as const) {
    deploy(region);
    const t = await regions.createTenant(region);
    await setFeatures(t.tenantId, { 'sites.core': true });
    const [siteId, versionId, approvalId] = [newId(), newId(), newId()];
    // As the migrator: the client's address of `na1` is known to the product alone, sealed.
    await tenantSql(t, 'migrator', [
      siteStatement(t.tenantId, siteId),
      versionStatement(t.tenantId, siteId, versionId),
      decisionStatement(t.tenantId, siteId, versionId, approvalId),
      liveStatement(t.tenantId, siteId, approvalId),
    ]);
    const host = await nameSite(t.tenantId, siteId, `bakery-${region}.sites.example.test`);
    sites[region] = { t, host };
  }
  // The platform database is this file's own, so its switch may be turned.
  await platformSql('update platform.site_switch set "on" = true');
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);
beforeEach(() => {
  reads.length = 0;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each([
  ['eu', 'na'],
  ['na', 'eu'],
] as const)('a deployment of %s', (here, elsewhere) => {
  it('shows a site of its own region', async () => {
    deploy(here);
    const { t, host } = sites[here];
    const gate = createSiteGate({ resolver: siteHostResolver() });
    const shown = await gate.live(host);
    expect(shown).toMatchObject({ answer: 'open', site: { tenantId: t.tenantId, status: 'live' } });
    expect(reads).toEqual([t.tenantId]);
  });

  it(`answers a site of ${elsewhere} as an unknown host and reads nothing of its tenant`, async () => {
    deploy(here);
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { host } = sites[elsewhere];
    const gate = createSiteGate({ resolver: siteHostResolver() });
    expect(await gate.live(host)).toEqual({ answer: 'unknown' });
    expect(await gate.open(host)).toEqual({ answer: 'unknown' });
    expect(reads).toEqual([]);
    const lines = warned.mock.calls.map((args) => args.join(' '));
    expect(lines.filter((line) => line.startsWith('region.misrouted'))).toHaveLength(1);
    expect(lines.join('\n')).not.toContain(host);
  });

  it('sends the payer of a tenant back to a site of its own region only (TWS1S08d)', async () => {
    deploy(here);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const online = ({ t, host }: (typeof sites)[DeployedRegion]) =>
      isActiveSiteAddress(t.tenantId, host);
    expect([await online(sites[here]), await online(sites[elsewhere])]).toEqual([true, false]);
  });
});
