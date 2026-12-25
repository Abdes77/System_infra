// The visual page editor (R57) end to end on acme, which has `editor.visual` by override: the
// admin drags a text block above the first block of the dashboard, publishes, and sales sees the
// new order. The draft read back through `builder.draftGet` is the platform's own page format
// (the strict page schema of `@erp/config`, no key of Puck's). basic, whose seeded plan has no
// `editor.visual`, sees no visual mode and downloads no Puck chunk. acme is put back to the version
// it had.
import { expect, type Page, test } from '@playwright/test';
import { editorKeys, storedProblems } from '../../packages/builder/test/puck/pages';
import { type ApiSession, apiSignIn, call, signIn, tenantHost, unique } from '../helpers';

const ACME = tenantHost('acme');
const BASIC = tenantHost('basic');

type Node = {
  id: string;
  type: string;
  settings: { text?: { en?: string } };
  children?: Node[];
};
type Draft = {
  draft: {
    open: boolean;
    rev: number;
    doc: { objects: { key: string; kind: string; body?: { root: Node } }[] };
  };
};

let admin: ApiSession | undefined;
let publishedBefore: number | undefined;

test.afterEach(async () => {
  if (!admin) return;
  const draft = (await admin.call('builder.draftGet')).data as Draft;
  if (draft.draft.open) await admin.call('builder.draftDiscard', { expectedRev: draft.draft.rev });
  const versions = (await admin.call('builder.versions')).data.versions as { version: number }[];
  if (publishedBefore !== undefined && (versions[0]?.version ?? 0) > publishedBefore) {
    await admin.call('builder.rollback', { toVersion: publishedBefore });
  }
  admin = undefined;
});

const isPuck = (url: string) => /puck/i.test(url);

/** The workspace `basic` has exactly the features of its plan, as `me.get` lists them. */
async function expectBasicPlan(page: Page): Promise<void> {
  const me = (await call(page, BASIC, 'me.get')).data as { features: string[] };
  expect([...me.features].sort()).toEqual(['builder', 'core', 'org.units']);
}

test('drag a text block above the first block of the dashboard, publish: sales sees the new order', async ({
  page,
  browser,
}) => {
  // The first visit makes the dev server prepare the editor's dependencies.
  test.setTimeout(150_000);
  const marker = unique('visual-block');
  const session = await apiSignIn('admin@acme.test', ACME);
  admin = session;
  const start = (await session.call('builder.draftGet')).data as Draft;
  if (start.draft.open)
    await session.call('builder.draftDiscard', { expectedRev: start.draft.rev });
  publishedBefore = (
    (await session.call('builder.versions')).data.versions as { version: number }[]
  )[0]?.version;

  const puckRequests: string[] = [];
  page.on('request', (r) => {
    if (isPuck(r.url())) puckRequests.push(r.url());
  });

  await signIn(page, 'admin@acme.test', ACME);
  const config = (await call(page, ACME, 'config.resolved')).data.config as {
    pages: { id: string; key: string }[];
  };
  const dashboardId = config.pages.find((p) => p.key === 'dashboard')?.id as string;

  await page.goto(`http://${ACME}/builder`);
  await page.locator('[data-slot="page-list"]').getByRole('button', { name: 'Dashboard' }).click();
  await expect(
    page.locator('[data-slot="block-tree"] [data-slot="block-row"]').first(),
  ).toBeVisible();
  // The tree mode is the start; the visual editor is not downloaded until it is chosen.
  expect(puckRequests).toEqual([]);

  await page.locator('[data-slot="editor-mode"] [data-mode="visual"]').click();
  const canvasBlocks = page.locator('[data-slot="visual-editor"] [data-slot="visual-block"]');
  await expect(canvasBlocks.nth(1)).toBeVisible({ timeout: 30_000 });
  expect(puckRequests.length).toBeGreaterThan(0);

  const rootBefore = ((await session.call('builder.draftGet')).data as Draft).draft.doc.objects;
  expect(rootBefore.find((o) => o.key === 'dashboard')).toBeUndefined();

  // Drag a text block from the list of blocks to the top edge of the first block of the dashboard.
  const first = canvasBlocks.nth(1);
  // The list of blocks and the top of the page are on screen together.
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page
    .locator('[data-slot="visual-editor"]')
    .evaluate((el) => el.scrollIntoView({ block: 'start' }));
  // The list scrolls by itself: "Text", its last entry, begins below the edge of the editor.
  const item = page.getByTestId('drawer-item:text');
  await item.scrollIntoViewIfNeeded();
  await expect(item).toBeInViewport({ ratio: 1 });
  await expect(first).toBeInViewport();
  await page.waitForTimeout(300);
  const from = (await item.boundingBox()) as {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  const to = (await first.boundingBox()) as { x: number; y: number; width: number; height: number };
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2 + 10, { steps: 5 });
  await page.mouse.move(to.x + to.width / 2, to.y + 4, { steps: 25 });
  await page.mouse.move(to.x + to.width / 2, to.y + 6, { steps: 5 });
  await page.waitForTimeout(500);
  await page.mouse.up();

  const dashboard = async () => {
    const { draft } = (await session.call('builder.draftGet')).data as Draft;
    return draft.doc.objects.find((o) => o.key === 'dashboard' && o.kind === 'page');
  };
  await expect
    .poll(async () => (await dashboard())?.body?.root.children?.[0]?.type, { timeout: 20_000 })
    .toBe('text');
  const dropped = (await dashboard())?.body?.root.children?.[0] as Node;

  // Give the new block a text: the settings form of the block, in the editor's field panel.
  // (Puck draws the panel twice, once hidden for narrow screens.)
  await page.locator('[data-slot="block-panel"] textarea:visible').first().fill(marker);
  await expect
    .poll(async () => (await dashboard())?.body?.root.children?.[0]?.settings.text?.en, {
      timeout: 20_000,
    })
    .toBe(marker);

  // The draft, read back, is the platform's own format.
  const body = (await dashboard())?.body as never;
  expect(storedProblems(body)).toEqual([]);
  expect(editorKeys(body, '', true)).toEqual([]);
  expect((await dashboard())?.body?.root.children?.[0]?.id).toBe(dropped.id);
  expect(dropped.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

  // Sales, in another context, still sees the published dashboard.
  const context = await browser.newContext();
  try {
    const sales = await context.newPage();
    await signIn(sales, 'sales@acme.test', ACME);
    await sales.goto(`http://${ACME}/p/${dashboardId}`);
    await expect(sales.locator('[data-slot="figure-block"]').first()).toBeVisible();
    await expect(sales.getByText(marker)).toHaveCount(0);

    // Publish; the draft closes, and after a reload sales sees the text above the first figure.
    await page.getByRole('button', { name: 'Publish' }).click();
    await expect(page.locator('[data-slot="draft-state"]')).toHaveText('No unpublished changes');
    await sales.reload();
    const text = sales.getByText(marker);
    await expect(text).toBeVisible();
    const figure = sales.locator('[data-slot="figure-block"]').first();
    await expect(figure).toBeVisible();
    const [t, f] = [await text.boundingBox(), await figure.boundingBox()];
    expect((t?.y ?? 0) < (f?.y ?? 0)).toBe(true);
  } finally {
    await context.close();
  }
});

test('a tenant without the feature sees no visual mode and downloads no Puck chunk', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const requests: string[] = [];
  page.on('request', (r) => {
    if (isPuck(r.url())) requests.push(r.url());
  });
  await signIn(page, 'admin@basic.test', BASIC);
  await expectBasicPlan(page);
  const me = (await call(page, BASIC, 'me.get')).data as { features: string[] };
  expect(me.features).not.toContain('editor.visual');
  await page.goto(`http://${BASIC}/builder`);
  await page.locator('[data-slot="page-list"]').getByRole('button', { name: 'Dashboard' }).click();
  await expect(
    page.locator('[data-slot="block-tree"] [data-slot="block-row"]').first(),
  ).toBeVisible();
  await expect(page.locator('[data-slot="editor-mode"]')).toHaveCount(0);
  await expect(page.locator('[data-slot="visual-editor"]')).toHaveCount(0);
  expect(requests).toEqual([]);
  // Nothing moved the workspace while the test ran.
  await expectBasicPlan(page);
});
