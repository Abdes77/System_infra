// Live data without a reload (ARCHITECTURE §9): the runtime refetches the queries on screen every
// 30 s. With the company list open as viewer, the admin creates a company and then renames it
// through the API from Node; each change shows in the open list within 35 s, and the page is
// never loaded again. The company is removed afterwards (other tests count ten per type on acme).
import { expect, type Page, test } from '@playwright/test';
import { type ApiSession, apiSignIn, call, signIn, tenantHost, unique } from './helpers';

const ACME = tenantHost('acme');
const LIVE_MS = 35_000;

type Config = {
  pages: { id: string; key: string }[];
  recordTypes: { id: string; key: string; fields: { id: string; key: string }[] }[];
};

async function companyIds(page: Page) {
  const { data } = await call(page, ACME, 'config.resolved');
  const config = data.config as Config;
  const company = config.recordTypes.find((t) => t.key === 'company');
  const listPage = config.pages.find((p) => p.key === 'company_list');
  const name = company?.fields.find((f) => f.key === 'name');
  if (!company || !listPage || !name) throw new Error('the CRM company list is missing on acme');
  return { typeId: company.id, pageId: listPage.id, nameId: name.id };
}

let admin: ApiSession | undefined;
let made: { typeId: string; id: string } | undefined;

test.afterEach(async () => {
  if (!admin || !made) return;
  const current = await admin.call('records.get', made);
  if (current.status === 200 && current.data) {
    await admin.call('records.remove', { ...made, expectedVersion: current.data.version });
  }
  made = undefined;
});

test('a change made through the API by another user shows in the open list without a reload', async ({
  page,
}) => {
  test.setTimeout(3 * LIVE_MS);
  await signIn(page, 'viewer@acme.test', ACME);
  const ids = await companyIds(page);
  admin = await apiSignIn('admin@acme.test', ACME);

  await page.goto(`http://${ACME}/p/${ids.pageId}`);
  const list = page.getByRole('main').locator('[data-slot="list-block"]');
  await expect(list.locator('tbody tr').first()).toBeVisible();
  // A marker in the document: a reload or a new navigation would drop it.
  await page.evaluate(() => {
    (window as unknown as { liveMarker: string }).liveMarker = 'kept';
  });
  let loads = 0;
  page.on('load', () => {
    loads += 1;
  });

  const name = unique('live');
  const created = await admin.call('records.create', {
    typeId: ids.typeId,
    values: { [ids.nameId]: name },
  });
  expect(created.status).toBe(200);
  made = { typeId: ids.typeId, id: created.data.id as string };
  const row = list.locator(`tbody tr[data-row-id="${made.id}"]`);
  await expect(row).toContainText(name, { timeout: LIVE_MS });

  const renamed = unique('renamed');
  const updated = await admin.call('records.update', {
    ...made,
    expectedVersion: created.data.version,
    values: { [ids.nameId]: renamed },
  });
  expect(updated.status).toBe(200);
  await expect(row).toContainText(renamed, { timeout: LIVE_MS });
  await expect(list).not.toContainText(name);

  expect(loads).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { liveMarker?: string }).liveMarker)).toBe(
    'kept',
  );
});
