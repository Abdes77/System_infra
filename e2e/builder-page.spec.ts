// The page editor end to end on acme: the admin adds a text block to the dashboard in the
// builder, moves it to the top (first among the `children` of the dashboard's `text` root) and
// sees it in the preview; sales, in another browser context, does not see it until the admin
// publishes, then sees it after a reload. The tenant is put back to the version it had.
import { expect, test } from '@playwright/test';
import { type ApiSession, apiSignIn, call, signIn, tenantHost, unique } from './helpers';

const ACME = tenantHost('acme');

type Node = { id: string; type: string; settings: { text?: { en?: string } }; children?: Node[] };
type Draft = {
  draft: { open: boolean; rev: number; doc: { objects: { key: string; body?: { root: Node } }[] } };
};

let admin: ApiSession | undefined;
let publishedBefore: number | undefined;

test.afterEach(async () => {
  if (!admin) return;
  // Back to what acme had: no open draft, and the version before the test's publish.
  const draft = (await admin.call('builder.draftGet')).data as Draft;
  if (draft.draft.open) await admin.call('builder.draftDiscard', { expectedRev: draft.draft.rev });
  const versions = (await admin.call('builder.versions')).data.versions as { version: number }[];
  if (publishedBefore !== undefined && (versions[0]?.version ?? 0) > publishedBefore) {
    await admin.call('builder.rollback', { toVersion: publishedBefore });
  }
  admin = undefined;
});

test('admin adds a block, moves it to the top, previews the draft; sales sees it after publish', async ({
  page,
  browser,
}) => {
  const marker = unique('builder-block');
  const session = await apiSignIn('admin@acme.test', ACME);
  admin = session;
  const start = (await session.call('builder.draftGet')).data as Draft;
  if (start.draft.open)
    await session.call('builder.draftDiscard', { expectedRev: start.draft.rev });
  publishedBefore = (
    (await session.call('builder.versions')).data.versions as { version: number }[]
  )[0]?.version;

  await signIn(page, 'admin@acme.test', ACME);
  const config = (await call(page, ACME, 'config.resolved')).data.config as {
    pages: { id: string; key: string }[];
  };
  const dashboardId = config.pages.find((p) => p.key === 'dashboard')?.id as string;

  await page.goto(`http://${ACME}/builder`);
  await page.locator('[data-slot="page-list"]').getByRole('button', { name: 'Dashboard' }).click();
  const tree = page.locator('[data-slot="block-tree"]');
  await expect(tree.locator('[data-slot="block-row"]').first()).toBeVisible();

  // Add a text block (into the page's top block) and give it a text.
  await page.locator('[data-slot="add-block"] select').first().selectOption('text');
  await page.getByRole('button', { name: 'Add block' }).click();
  const selected = tree.locator('[data-slot="block-row"][data-selected="true"]');
  await expect(selected).toHaveAttribute('data-block-type', 'text');
  await page.locator('[data-slot="block-panel"] textarea').fill(marker);

  // Move it up until it is first.
  const up = selected.locator('> div > [data-slot="block-actions"]').getByRole('button', {
    name: 'Move up',
  });
  while (await up.isEnabled()) await up.click();

  const dashboardRoot = async () => {
    const { draft } = (await session.call('builder.draftGet')).data as Draft;
    return draft.doc.objects.find((o) => o.key === 'dashboard')?.body?.root;
  };
  await expect
    .poll(async () => {
      const root = await dashboardRoot();
      return root?.type === 'text' ? root.children?.[0]?.settings.text?.en : undefined;
    })
    .toBe(marker);
  expect((await dashboardRoot())?.children?.length).toBeGreaterThan(1);

  // The preview draws the draft.
  await page.getByRole('button', { name: 'Preview' }).click();
  await expect(page.locator('[data-slot="preview-banner"]')).toBeVisible();
  await expect(page.locator('[data-slot="preview-page"]').getByText(marker)).toBeVisible();

  // Sales, in another context, still sees the published dashboard.
  const context = await browser.newContext();
  try {
    const sales = await context.newPage();
    await signIn(sales, 'sales@acme.test', ACME);
    await sales.goto(`http://${ACME}/p/${dashboardId}`);
    await expect(sales.locator('[data-slot="figure-block"]').first()).toBeVisible();
    await expect(sales.getByText(marker)).toHaveCount(0);

    // Publish; the draft closes and sales sees the block after a reload.
    await page.getByRole('button', { name: 'Back to the editor' }).click();
    await page.getByRole('button', { name: 'Publish' }).click();
    await expect(page.locator('[data-slot="draft-state"]')).toHaveText('No unpublished changes');
    await sales.reload();
    await expect(sales.getByText(marker)).toBeVisible();
  } finally {
    await context.close();
  }
});

test('a user without the customize grant gets no builder', async ({ page }) => {
  await signIn(page, 'sales@acme.test', ACME);
  await page.goto(`http://${ACME}/builder`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  const denied = await call(page, ACME, 'builder.draftGet');
  expect(denied.status).toBe(403);
});
