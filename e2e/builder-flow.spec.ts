// The builder in one session, on acme: one draft adds a number field to the template's companies,
// list and form pages that use it, a navigation item for the list and a role limit (the viewer
// role does not see the field). The preview draws the draft while the app still answers from the
// published version; publish brings all four into the app at once; a rollback in the version
// history puts the app back exactly as it was. The afterEach also leaves acme as it was when the
// test fails half-way.
import { expect, type Page, test } from '@playwright/test';
import { type ApiSession, apiSignIn, call, signIn, tenantHost, unique } from './helpers';

const ACME = tenantHost('acme');

type DraftObject = { id: string; kind: string; key: string; base?: unknown; body?: unknown };
type Draft = { draft: { open: boolean; rev: number; doc: { objects: DraftObject[] } } };
type Config = {
  pages: { id: string; key: string }[];
  navigation: { key: string; label: Record<string, string>; pageId?: string }[];
  recordTypes: { id: string; key: string; fields: { id: string; key: string }[] }[];
  roles: { id: string; key: string }[];
};

let admin: ApiSession | undefined;
let publishedBefore: number | undefined;
let rolledBack = false;

test.afterEach(async () => {
  if (!admin) return;
  const draft = (await admin.call('builder.draftGet')).data as Draft;
  if (draft.draft.open) await admin.call('builder.draftDiscard', { expectedRev: draft.draft.rev });
  const versions = (await admin.call('builder.versions')).data.versions as { version: number }[];
  if (
    !rolledBack &&
    publishedBefore !== undefined &&
    (versions[0]?.version ?? 0) > publishedBefore
  ) {
    await admin.call('builder.rollback', { toVersion: publishedBefore });
  }
  admin = undefined;
});

const resolved = async (page: Page): Promise<Config> =>
  (await call(page, ACME, 'config.resolved')).data.config as Config;

const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name, exact: true });

test('one draft adds a field, a page, a navigation item and a role limit; preview, publish, roll back', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const session = await apiSignIn('admin@acme.test', ACME);
  admin = session;
  const start = (await session.call('builder.draftGet')).data as Draft;
  if (start.draft.open)
    await session.call('builder.draftDiscard', { expectedRev: start.draft.rev });
  publishedBefore = (
    (await session.call('builder.versions')).data.versions as { version: number }[]
  )[0]?.version;
  expect(publishedBefore).toBeGreaterThan(0);
  const viewer = await apiSignIn('viewer@acme.test', ACME);
  const viewerConfig = async () => (await viewer.call('config.resolved')).data.config as Config;

  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, 'admin@acme.test', ACME);
  const before = await resolved(page);
  const viewerBefore = await viewerConfig();
  const suffix = unique('s')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
  const fieldLabel = `Score ${suffix}`;
  const navLabel = `Scores ${suffix}`;
  const draftObjects = async () =>
    ((await session.call('builder.draftGet')).data as Draft).draft.doc.objects;

  await page.goto(`http://${ACME}/builder`);
  await expect(page.locator('[data-slot="draft-state"]')).toHaveText('No unpublished changes');

  // --- 1. A number field on the template's record type "company".
  await tab(page, 'Data').click();
  await page.locator('[data-slot="type-list"] [data-type-key="company"]').click();
  const work = page.locator('[data-slot="type-work"]');
  await work.getByRole('button', { name: 'Add a field' }).click();
  const fieldForm = page.locator('[data-slot="field-form"]');
  await fieldForm.getByLabel('Text in en').fill(fieldLabel);
  await fieldForm.getByLabel('Type', { exact: true }).selectOption('number');
  await fieldForm.getByRole('button', { name: 'Add field' }).click();
  await expect(
    work.locator('[data-slot="field-row"]').filter({ hasText: fieldLabel }),
  ).toBeVisible();
  let fieldId = '';
  await expect
    .poll(async () => {
      fieldId = (await draftObjects()).find((o) => o.kind === 'field' && o.key.includes(suffix))
        ?.id as string;
      return fieldId;
    })
    .toBeTruthy();

  // --- 2. List and form pages for companies; the list shows every field, the new one included.
  const pagesBefore = new Set(before.pages.map((p) => p.id));
  await work.getByRole('button', { name: 'Create list and form pages' }).click();
  let newPages: DraftObject[] = [];
  await expect
    .poll(async () => {
      newPages = (await draftObjects()).filter((o) => o.kind === 'page' && !pagesBefore.has(o.id));
      return newPages.length;
    })
    .toBe(2);
  const listPage = newPages.find((p) => JSON.stringify(p.body).includes('"type":"list"'));
  expect(listPage).toBeTruthy();
  const listPageId = listPage?.id as string;
  expect(JSON.stringify(listPage?.body)).toContain(fieldId);

  // --- 3. A navigation item for the new list page.
  await tab(page, 'Navigation').click();
  const add = page.locator('[data-slot="nav-add"]');
  await add.getByLabel('Page', { exact: true }).selectOption(listPageId);
  await add.getByLabel('Text in en').fill(navLabel);
  await add.getByRole('button', { name: 'Add item' }).click();
  await expect(page.locator('[data-slot="nav-row"]').filter({ hasText: navLabel })).toBeVisible();

  // --- 4. A role limit: the viewer role does not see the new field.
  await tab(page, 'Roles').click();
  await page.locator('[data-slot="role-list"] [data-role-key="viewer"]').click();
  const type = page.locator(
    '[data-slot="role-work"] [data-slot="role-type"][data-type-key="company"]',
  );
  await type.getByRole('button', { name: /^Fields/ }).click();
  await type.getByLabel(`${fieldLabel} in Companies`, { exact: true }).selectOption('hidden');
  await expect
    .poll(async () => {
      const role = (await draftObjects()).find((o) => o.kind === 'role' && o.key === 'viewer');
      return JSON.stringify(role?.body ?? {}).includes(`"${fieldId}":"hidden"`);
    })
    .toBe(true);
  await expect(page.locator('[data-slot="draft-state"]')).toHaveText('Unpublished changes');

  // Everything sits in the one draft; the app still answers from the published version.
  const draft = (await session.call('builder.draftGet')).data as Draft;
  expect(draft.draft.open).toBe(true);
  expect(await resolved(page)).toEqual(before);
  expect(await viewerConfig()).toEqual(viewerBefore);

  // --- Preview: the new list page drawn from the draft, with the column of the new field.
  await tab(page, 'Pages').click();
  await page.locator(`[data-slot="page-list"] [data-page-key="${listPage?.key}"]`).click();
  await page.getByRole('button', { name: 'Preview' }).click();
  await expect(page.locator('[data-slot="preview-banner"]')).toBeVisible();
  await expect(
    page.locator(`[data-slot="preview-page"] th[data-column="${fieldId}"]`),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Back to the editor' }).click();

  // --- Publish: field, page, navigation item and role limit reach the app together.
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.locator('[data-slot="draft-state"]')).toHaveText('No unpublished changes');
  const published = await resolved(page);
  expect(
    published.recordTypes.find((t) => t.key === 'company')?.fields.some((f) => f.id === fieldId),
  ).toBe(true);
  expect(published.pages.some((p) => p.id === listPageId)).toBe(true);
  expect(published.navigation.some((n) => n.label.en === navLabel)).toBe(true);
  const seenByViewer = await viewerConfig();
  const viewerCompany = seenByViewer.recordTypes.find((t) => t.key === 'company');
  expect(viewerCompany?.fields.some((f) => f.id === fieldId)).toBe(false);
  expect(viewerCompany?.fields.length).toBeGreaterThan(0);

  await page.goto(`http://${ACME}/`);
  await page.getByRole('link', { name: navLabel }).click();
  await expect(page).toHaveURL(new RegExp(`/p/${listPageId}`));
  const list = page.getByRole('main').locator('[data-slot="list-block"]');
  await expect(list.locator(`th[data-column="${fieldId}"]`)).toBeVisible();

  // --- Roll back to the version before, from the version history.
  await page.goto(`http://${ACME}/builder`);
  await tab(page, 'Versions').click();
  const target = publishedBefore ?? 0;
  await page.getByRole('button', { name: `Roll back to version ${target}`, exact: true }).click();
  const confirm = page.locator('[data-slot="rollback-confirm"]');
  await confirm.getByRole('button', { name: `Confirm rollback to version ${target}` }).click();
  await expect(page.locator('[data-slot="versions-done"]')).toBeVisible();
  rolledBack = true;
  await expect(page.locator('[data-slot="version-row"]').first()).toContainText('Rollback');

  // The app is as before: the same configuration for the admin and the viewer, no item, no page.
  expect(await resolved(page)).toEqual(before);
  expect(await viewerConfig()).toEqual(viewerBefore);
  await page.goto(`http://${ACME}/`);
  await expect(page.getByRole('link', { name: 'Dashboard' })).toBeVisible();
  await expect(page.getByRole('link', { name: navLabel })).toHaveCount(0);
  await page.goto(`http://${ACME}/p/${listPageId}`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await context.close();
});
