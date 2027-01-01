// A document with a form and the feature `sites.forms` in the store of the websites
// (packages/server/src/sites/store.ts): without the feature the check refuses it and nothing is
// saved; with it the document is saved, shown by a private link and put online. What a form sends is
// in entries/form.test.ts. A tenant of this file only.
import { getTenantDb } from '@erp/db';
import { createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import type { SiteDoc } from '@erp/site';
import { EXAMPLE_SITES } from '@erp/site/examples';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import {
  approveVersion,
  makePreview,
  openPreview,
  passEveryLook,
  saveVersion,
  setRiskCheck,
} from '../../src/sites/index.ts';
import { emptySite, online, person, rowsOf, tracesOf } from './store-support.ts';

let t: TestTenant;
beforeAll(async () => {
  t = await createTestTenant();
});
afterAll(async () => {
  if (t) await purgeTenant(t.tenantId);
});
beforeEach(() => {
  passEveryLook();
});
afterEach(() => {
  setRiskCheck(null);
});

const db = () => getTenantDb(t.tenantId);

/** The places of the forms, read from the document itself. */
const formsOf = (doc: SiteDoc): string[] =>
  doc.pages.flatMap((page, i) =>
    page.sections.flatMap(({ part }, j) => (part === 'form' ? [`pages.${i}.sections.${j}`] : [])),
  );

/** The example with a form and without pictures, whole. */
function docWithForm(): SiteDoc {
  const example = EXAMPLE_SITES.find(
    ({ doc, imageIds }) => imageIds.length === 0 && formsOf(doc).length > 0,
  );
  if (!example) throw new Error('no example with a form and without pictures');
  return structuredClone(example.doc);
}

const saveWith = (siteId: string, doc: SiteDoc, features: readonly string[]) =>
  saveVersion(db(), person(), { siteId, doc, origin: 'person', basedOn: null }, features);

const versionsOf = (siteId: string) =>
  rowsOf<{ id: string; doc: SiteDoc }>(
    t,
    `select id::text as id, doc from tenant.site_versions
      where tenant_id = $1::uuid and site_id = $2::uuid`,
    [t.tenantId, siteId],
  );

it('a document with a form is refused at its section without `sites.forms`, and nothing is saved', async () => {
  const siteId = await emptySite(t);
  const doc = docWithForm();
  const issues = formsOf(doc).map((at) => ({ path: `${at}.part`, code: 'feature_missing' }));
  // None at all, and the other features of the websites: neither stands in for it.
  for (const features of [[], ['sites.core', 'sites.edit', 'sites.domains']]) {
    await expect(saveWith(siteId, doc, features), features.join()).rejects.toEqual(
      expect.objectContaining({ code: 'VALIDATION', issues }),
    );
  }
  expect(await versionsOf(siteId)).toEqual([]);
  expect(await tracesOf(t, siteId)).toEqual({ audit: [], events: [] });
});

it('the same document is saved, previewed and published with `sites.forms`', async () => {
  const siteId = await emptySite(t);
  const doc = docWithForm();
  const { versionId, sha256, flagged } = await saveWith(siteId, doc, ['sites.forms']);
  expect(flagged).toBe(false);
  expect(await versionsOf(siteId)).toEqual([{ id: versionId, doc }]);

  const { token } = await makePreview(db(), person(), { siteId, versionId });
  const site = { tenantId: t.tenantId, siteId, host: 'example.sites.example.test' };
  expect(await openPreview(site, token)).toEqual({ versionId, doc });

  expect(await online(t, siteId)).toBeNull();
  await approveVersion(db(), person(), {
    siteId,
    versionId,
    sha256,
    purpose: 'go_live',
    expectedRev: 1,
  });
  expect(await online(t, siteId)).toEqual({ versionId, wrong: [] });
});
