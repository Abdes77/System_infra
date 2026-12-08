// The review of an upgrade, item by item (step T04S18): a tenant changes two blocks of the CRM
// dashboard through its builder API (stored as a patch on the template's page); staff publish a
// template version that changes the first block's text again and removes the second block. The
// review shows a `both` unit and a `gone` unit with their three values; staff take the template's
// value for the first and keep the second; "Apply" sends exactly that, and afterwards the tenant's
// page has the template's text and still has the tenant's block.
import { expect, type Page, test } from '@playwright/test';
import { apiSignIn, call, unique } from '../helpers';
import { ADMIN, signInStaff } from './helpers';

type Node = { id: string; type: string; settings?: { text?: { en?: string } }; children?: Node[] };
type PageObject = { id: string; kind: string; key: string; body: { root: Node } };

/** The text nodes of a tree, depth first. */
const texts = (n: Node): Node[] => [
  ...(n.type === 'text' ? [n] : []),
  ...(n.children ?? []).flatMap(texts),
];
const dashboardOf = (objects: PageObject[]): PageObject =>
  objects.find((o) => o.kind === 'page' && o.key === 'dashboard') as PageObject;
/** The tree with `change` applied to a copy of the node `id`. */
function mapNode(n: Node, id: string, change: (n: Node) => Node): Node {
  if (n.id === id) return change(n);
  return n.children ? { ...n, children: n.children.map((c) => mapNode(c, id, change)) } : n;
}
const withText = (n: Node, en: string): Node => ({
  ...n,
  settings: { ...n.settings, text: { en } },
});
const without = (n: Node, id: string): Node => ({
  ...n,
  children: (n.children ?? []).filter((c) => c.id !== id).map((c) => without(c, id)),
});

test('staff review one tenant unit by unit: take the template for one, keep the tenant for the other', async ({
  page,
}: {
  page: Page;
}) => {
  test.setTimeout(150_000);
  await signInStaff(page, 'owner');
  const suffix = unique('r')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();

  // --- A tenant on the newest CRM version (storage 2: its changes are patches).
  const subdomain = unique('rev');
  const name = `Company ${subdomain}`;
  const email = `${unique('owner')}@example.test`;
  const made = await call(page, ADMIN, 'tenants.create', {
    name,
    subdomain,
    ownerEmail: email,
    planKey: 'standard',
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  const tenantId: string = made.data.id;
  const crm = (await call(page, ADMIN, 'templates.list')).data.templates.find(
    (t: { key: string }) => t.key === 'crm',
  );
  const templateId: string = crm.id;

  // --- The tenant changes the first text of the dashboard (the top block) and the last one.
  const owner = await apiSignIn(email, `${subdomain}.localhost:3000`);
  const start = (await owner.call('builder.draftGet')).data;
  const layerObjects: PageObject[] = start.layers.flatMap(
    (l: { doc: { objects: PageObject[] } }) => l.doc.objects,
  );
  const dashboard = dashboardOf(layerObjects);
  const [top, ...others] = texts(dashboard.body.root);
  const last = others[others.length - 1] as Node;
  expect(top?.id).toBe(dashboard.body.root.id);
  const topId = (top as Node).id;
  const ownTop = `Our sales ${suffix}`;
  const ownLast = `Our open tasks ${suffix}`;
  let tree = mapNode(dashboard.body.root, topId, (n) => withText(n, ownTop));
  tree = mapNode(tree, last.id, (n) => withText(n, ownLast));
  const applied = await owner.call('builder.draftApply', {
    expectedRev: start.draft.rev,
    ops: [{ op: 'update', id: dashboard.id, body: { ...dashboard.body, root: tree } }],
  });
  expect(applied.status, JSON.stringify(applied.data)).toBe(200);
  const published = await owner.call('builder.publish', {
    baseVersion: start.draft.baseVersion,
    expectedRev: applied.data.rev,
  });
  expect(published.status, JSON.stringify(published.data)).toBe(200);

  // --- The template: the same top text changes, and the last text block goes.
  const draft = (await call(page, ADMIN, 'templates.draftGet', { templateId })).data;
  const tplDashboard = dashboardOf(draft.doc.objects);
  // What the template says now: the base of the unit, whatever earlier specs published.
  const tplBefore = (tplDashboard.body.root.settings?.text?.en ?? '').slice(0, 40);
  const tplTop = `Sales this quarter ${suffix}`;
  const tplTree = without(
    mapNode(tplDashboard.body.root, tplDashboard.body.root.id, (n) => withText(n, tplTop)),
    last.id,
  );
  const edited = await call(page, ADMIN, 'templates.draftApply', {
    templateId,
    draftRev: 0,
    ops: [{ op: 'update', id: tplDashboard.id, body: { ...tplDashboard.body, root: tplTree } }],
  });
  expect(edited.status, JSON.stringify(edited.data)).toBe(200);
  const next = await call(page, ADMIN, 'templates.publish', { templateId });
  expect(next.status, JSON.stringify(next.data)).toBe(200);
  const target: number = next.data.version;

  // --- The upgrade page links to the review of the tenant.
  await page.goto(`http://${ADMIN}/upgrades`);
  await page.getByLabel('Template', { exact: true }).selectOption(templateId);
  await expect(page.getByLabel('Upgrade to')).toHaveValue(String(target));
  await page.getByRole('checkbox', { name: `Select ${name}` }).click();
  await page.getByRole('button', { name: 'Show changes' }).click();
  const plan = page.locator(`[data-slot="upgrade-plan"][data-tenant-name="${name}"]`);
  await expect(plan.locator('[data-group="merged"] [data-key="dashboard"]')).toHaveCount(1);
  await plan.getByRole('link', { name: 'Review item by item' }).click();
  await expect(page).toHaveURL(/\/upgrades\/review\?/);

  // --- The review: a `both` unit and a `gone` unit, each with its three values.
  const item = page.locator('[data-slot="review-item"][data-key="dashboard"]');
  await expect(item).toBeVisible();
  const both = item.locator('[data-slot="review-unit"][data-status="both"]');
  const gone = item.locator('[data-slot="review-unit"][data-status="gone"]');
  await expect(both).toHaveCount(1);
  await expect(gone).toHaveCount(1);
  const value = (unit: ReturnType<Page['locator']>, which: string) =>
    unit.locator(`[data-slot="review-value"][data-which="${which}"]`);
  await expect(value(both, 'base')).toContainText(tplBefore);
  await expect(value(both, 'template')).toContainText(tplTop);
  await expect(value(both, 'tenant')).toContainText(ownTop);
  await expect(value(gone, 'template')).toContainText('none');
  await expect(value(gone, 'tenant')).toContainText(ownLast);
  // Each status offers only what the server accepts; the tenant's change is the start.
  await expect(both.getByRole('radio')).toHaveCount(2);
  await expect(both.getByRole('radio', { name: "Keep the tenant's" })).toBeChecked();
  await expect(both.getByRole('radio', { name: "Take the template's" })).not.toBeChecked();
  await expect(gone.getByRole('radio')).toHaveCount(2);
  await expect(gone.getByRole('radio', { name: "Keep the tenant's" })).toBeChecked();
  await expect(gone.getByRole('radio', { name: 'Drop' })).not.toBeChecked();
  await expect(gone.getByRole('radio', { name: "Take the template's" })).toHaveCount(0);

  // Take the template's value for the first; keep the second as it is.
  await both.getByRole('radio', { name: "Take the template's" }).check();
  const sent = page.waitForRequest(
    (r) => r.method() === 'POST' && r.url().includes('/api/rpc/upgrades/apply'),
  );
  await page.getByRole('button', { name: 'Apply the upgrade' }).click();
  const request = JSON.parse((await sent).postData() ?? '{}') as {
    json: { tenantIds: string[]; choices?: Record<string, Record<string, Record<string, string>>> };
  };
  expect(request.json.tenantIds).toEqual([tenantId]);
  const unitName = (await both.getAttribute('data-unit')) as string;
  expect(request.json.choices).toEqual({
    [tenantId]: { [dashboard.id]: { [unitName]: 'template' } },
  });
  await expect(page.locator('[data-slot="review-result"][data-status="ok"]')).toContainText(
    `Upgraded to template version ${target}`,
  );

  // --- The tenant's page has the template's text and still has the tenant's block.
  const pins = (await call(page, ADMIN, 'tenants.get', { tenantId })).data.config.pins as {
    key: string;
    version: number;
  }[];
  expect(pins.find((p) => p.key === 'crm')?.version).toBe(target);
  const resolved = JSON.stringify((await owner.call('config.resolved')).data.config);
  expect(resolved).toContain(tplTop);
  expect(resolved).not.toContain(ownTop);
  expect(resolved).toContain(ownLast);
});

test('an untouched review applies with no choices', async ({ page }: { page: Page }) => {
  test.setTimeout(150_000);
  await signInStaff(page, 'owner');
  const suffix = unique('u')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
  const subdomain = unique('rv2');
  const email = `${unique('owner')}@example.test`;
  const made = await call(page, ADMIN, 'tenants.create', {
    name: `Company ${subdomain}`,
    subdomain,
    ownerEmail: email,
    planKey: 'standard',
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  const tenantId: string = made.data.id;
  const templateId: string = (await call(page, ADMIN, 'templates.list')).data.templates.find(
    (t: { key: string }) => t.key === 'crm',
  ).id;
  const owner = await apiSignIn(email, `${subdomain}.localhost:3000`);
  const start = (await owner.call('builder.draftGet')).data;
  const objects: PageObject[] = start.layers.flatMap(
    (l: { doc: { objects: PageObject[] } }) => l.doc.objects,
  );
  const dashboard = dashboardOf(objects);
  const ownTop = `Mine ${suffix}`;
  const applied = await owner.call('builder.draftApply', {
    expectedRev: start.draft.rev,
    ops: [
      {
        op: 'update',
        id: dashboard.id,
        body: {
          ...dashboard.body,
          root: mapNode(dashboard.body.root, dashboard.body.root.id, (n) => withText(n, ownTop)),
        },
      },
    ],
  });
  expect(applied.status, JSON.stringify(applied.data)).toBe(200);
  const published = await owner.call('builder.publish', {
    baseVersion: start.draft.baseVersion,
    expectedRev: applied.data.rev,
  });
  expect(published.status, JSON.stringify(published.data)).toBe(200);
  const draft = (await call(page, ADMIN, 'templates.draftGet', { templateId })).data;
  const tpl = dashboardOf(draft.doc.objects);
  const edited = await call(page, ADMIN, 'templates.draftApply', {
    templateId,
    draftRev: 0,
    ops: [
      {
        op: 'update',
        id: tpl.id,
        body: {
          ...tpl.body,
          root: mapNode(tpl.body.root, tpl.body.root.id, (n) => withText(n, `Theirs ${suffix}`)),
        },
      },
    ],
  });
  expect(edited.status, JSON.stringify(edited.data)).toBe(200);
  const next = await call(page, ADMIN, 'templates.publish', { templateId });
  expect(next.status, JSON.stringify(next.data)).toBe(200);

  await page.goto(
    `http://${ADMIN}/upgrades/review?tenantId=${tenantId}&templateId=${templateId}&version=${next.data.version}`,
  );
  await expect(page.locator('[data-slot="review-unit"][data-status="both"]')).toHaveCount(1);
  const sent = page.waitForRequest(
    (r) => r.method() === 'POST' && r.url().includes('/api/rpc/upgrades/apply'),
  );
  await page.getByRole('button', { name: 'Apply the upgrade' }).click();
  const request = JSON.parse((await sent).postData() ?? '{}') as { json: Record<string, unknown> };
  expect(request.json).not.toHaveProperty('choices');
  await expect(page.locator('[data-slot="review-result"][data-status="ok"]')).toBeVisible();
  // The tenant's change is kept.
  const resolved = JSON.stringify((await owner.call('config.resolved')).data.config);
  expect(resolved).toContain(ownTop);
  expect(resolved).not.toContain(`Theirs ${suffix}`);
});

test('support has no review screen to use', async ({ page }: { page: Page }) => {
  await signInStaff(page, 'support');
  await page.goto(
    `http://${ADMIN}/upgrades/review?tenantId=${'0'.repeat(8)}-0000-4000-8000-000000000000&templateId=${'0'.repeat(8)}-0000-4000-8000-000000000000&version=2`,
  );
  await expect(page.getByRole('alert')).toContainText('may not run upgrades');
  await expect(page.locator('[data-slot="review-unit"]')).toHaveCount(0);
});
