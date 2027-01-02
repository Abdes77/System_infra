// Isolation inputs of `sites.*`, `siteImages.*` and `siteDomains.*` (TWS1S09). The world gives each
// tenant a live website with a version before the live one, a third version approved for a test, and a
// clean picture (`seedSite`). Every id is swapped alone, so a version or a file of B is also asked for
// beside A's own site. The valid calls run in this order: `withdraw` last, for a yes to be there.
//
// `sites.approve` says yes for a test: a yes to going online would move the site's `rev`, which later
// calls name (its tests: procedures/sites.test.ts).
// `saveVersion` answers 200 with B's version in `basedOn`: it is kept as none, and nothing of B comes
// back. `siteDomains.request` has no swap of the subdomain: it would succeed and echo the name.
import type { SiteDoc } from '@erp/site';
import { EXAMPLE_SITES } from '@erp/site/examples';
import { claimSiteSubdomain } from '../../src/sites/index.ts';
import type { ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

/** The example website without pictures, under another name. */
export function siteDocOf(name: string): SiteDoc {
  const example = EXAMPLE_SITES.find((site) => site.imageIds.length === 0);
  if (!example) throw new Error('no example website without pictures');
  return { ...structuredClone(example.doc), name };
}

const site: ProcedureEntry = { input: (t) => ({ siteId: t.siteId }), swap: { siteId: 'siteId' } };
const entry: ProcedureEntry = {
  input: (t) => ({ entryId: t.siteEntryId }),
  swap: { siteEntryId: 'siteEntryId' },
};
const version = (t: TenantIds) => ({ siteId: t.siteId, versionId: t.siteVersionId });
const swapVersion = { siteId: 'siteId', siteVersionId: 'siteVersionId' } as const;

const hostname = (t: TenantIds): string => `www.${t.subdomain}.example.test`;
const name: ProcedureEntry = {
  input: (t) => ({ siteId: t.siteId, hostname: hostname(t) }),
  swap: { siteId: 'siteId', subdomain: 'subdomain' },
  // A pending name of the site for the calls that need one; a second request answers 409.
  prepare: async (call, t) => {
    await call('siteDomains.request', { siteId: t.siteId, hostname: hostname(t) });
  },
};

export const procedures: ProcedureInputs = {
  'sites.list': { input: () => undefined, swap: {} },
  'sites.get': site,
  'sites.versions': site,
  'sites.create': { input: (t) => ({ name: `${t.subdomain} second website` }), swap: {} },
  'sites.rename': {
    input: (t) => ({ siteId: t.siteId, name: `${t.subdomain} renamed` }),
    swap: site.swap,
  },
  'sites.saveVersion': {
    input: (t) => ({
      siteId: t.siteId,
      doc: siteDocOf(`${t.subdomain} next`),
      basedOn: t.siteVersionId,
    }),
    swap: swapVersion,
  },
  'sites.previewLink': {
    input: version,
    swap: swapVersion,
    // The world's site has a name of its own only; a link stands on the free address.
    prepare: async (_call, t) => {
      await claimSiteSubdomain(t.tenantId, t.siteId, t.subdomain);
    },
  },
  'sites.endPreviewLinks': { input: version, swap: swapVersion },
  'sites.approve': {
    input: (t) => ({
      ...version(t),
      sha256: t.siteVersionSha,
      purpose: 'test',
      expectedRev: t.siteRev,
    }),
    swap: swapVersion,
  },
  'sites.feedback': {
    input: (t) => ({ ...version(t), text: 'A warmer title' }),
    swap: swapVersion,
  },
  'sites.pause': site,
  'sites.resume': site,
  'sites.back': {
    input: (t) => ({ siteId: t.siteId, expectedRev: t.siteRev }),
    swap: site.swap,
  },
  'sites.withdraw': { input: version, swap: swapVersion },
  'sites.entries.list': {
    input: (t) => ({ siteId: t.siteId, limit: 50 }),
    swap: site.swap,
  },
  'sites.entries.get': entry,
  'sites.entries.forRecord': {
    input: (t) => ({ typeId: t.sharedTypeId, recordId: t.recordId }),
    swap: { recordId: 'recordId', sharedTypeId: 'typeId' },
  },
  'sites.entries.accept': entry,
  'sites.entries.discard': entry,
  'siteImages.add': {
    input: (t) => ({ siteId: t.siteId, fileId: t.siteFileId }),
    swap: { siteId: 'siteId', siteFileId: 'siteFileId' },
  },
  'siteDomains.list': site,
  'siteDomains.request': { input: name.input, swap: site.swap },
  'siteDomains.verify': name,
  'siteDomains.remove': name,
};
