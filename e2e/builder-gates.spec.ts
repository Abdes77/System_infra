// Who reaches the builder. A workspace whose plan lacks the feature `builder` gets `404` from
// every builder procedure and has no "Customize" entry, even for its admin; on a workspace with the
// builder, `sales` (no `customize` grant) has no "Customize" entry while the admin has one. That
// `sales` never loads the builder chunk is checked by `pnpm test:pwa` (S077).
//
// The plan: globex is moved to a `unique()` plan with only `core`, then back to its own plan in a
// `finally`. The server reads a tenant's plan with a delay of up to 30 s.
import { expect, type Page, test } from '@playwright/test';
import { literal, psql } from '../tools/db/lib.mjs';
import { call, openSettings, signIn, tenantHost, unique } from './helpers';

const ACME = tenantHost('acme');
const GLOBEX = tenantHost('globex');
const globexTenant = `(select tenant_id from platform.tenant_domains where hostname = 'globex.ws.localhost')`;
const db = { db: 'erp_e2e' };

/** Opens the user menu and says whether it has the "Customize" entry; closes the menu again. */
async function hasCustomize(page: Page, host: string): Promise<boolean> {
  await page.goto(`http://${host}/`);
  await page.locator('[data-slot="user-menu"]').click();
  await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
  const count = await page.getByRole('menuitem', { name: 'Customize', exact: true }).count();
  await page.keyboard.press('Escape');
  // The menu closes with a short animation; a click on its button before it is gone is ignored.
  await expect(page.getByRole('menu')).toHaveCount(0);
  return count > 0;
}

const hasBuilder = (page: Page, host: string) => async () =>
  ((await call(page, host, 'me.get')).data?.features as string[] | undefined)?.includes('builder');

test('a workspace whose plan lacks the builder gets 404 from the builder and no Customize entry', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signIn(page, 'admin@globex.test', GLOBEX);
  // On the standard plan the admin has the entry: what follows is the plan's doing.
  expect(await hasCustomize(page, GLOBEX)).toBe(true);
  expect((await call(page, GLOBEX, 'builder.draftGet')).status).toBe(200);

  const plan = unique('basic');
  const previous = psql(`select plan_key from platform.tenants where id = ${globexTenant}`, db);
  expect(previous).not.toBe('');
  try {
    psql(
      `insert into platform.plans (key, name) values (${literal(plan)}, 'Basic');
       insert into platform.plan_features (plan_key, feature_key) values (${literal(plan)}, 'core');
       update platform.tenants set plan_key = ${literal(plan)} where id = ${globexTenant};`,
      db,
    );
    await expect.poll(hasBuilder(page, GLOBEX), { timeout: 45_000, intervals: [1000] }).toBe(false);

    const me = (await call(page, GLOBEX, 'me.get')).data;
    expect(me.grants.customize).toBe(true);
    const procedures: [string, unknown][] = [
      ['builder.draftGet', {}],
      [
        'builder.draftApply',
        { expectedRev: 0, ops: [{ op: 'remove', id: '0190f200-0000-7000-8000-000000000001' }] },
      ],
      ['builder.draftDiscard', { expectedRev: 0 }],
      ['builder.publish', { baseVersion: 1, expectedRev: 0 }],
      ['builder.versions', {}],
      ['builder.rollback', { toVersion: 1 }],
    ];
    for (const [procedure, input] of procedures) {
      const answer = await call(page, GLOBEX, procedure, input);
      expect(answer.status, procedure).toBe(404);
    }
    expect(await hasCustomize(page, GLOBEX)).toBe(false);
    // The admin is the billing user: Settings shows the module the plan lacks with its lock, and its
    // page names the plan that has it, its price and the way to the plan page.
    await openSettings(page, GLOBEX, 'Domain Not in your plan');
    await expect(page.getByRole('heading', { name: 'Domain', level: 1 })).toBeVisible();
    const offered = page.locator('[data-plan="standard"]');
    await expect(offered).toContainText('Standard');
    await expect(offered).toContainText('per person and month');
    await page.getByRole('button', { name: 'See plans' }).click();
    await expect(page).toHaveURL(`http://${GLOBEX}/billing`);
    await page.goto(`http://${GLOBEX}/builder`);
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  } finally {
    psql(
      `update platform.tenants set plan_key = ${literal(previous)} where id = ${globexTenant};
       delete from platform.plan_features where plan_key = ${literal(plan)};
       delete from platform.plans where key = ${literal(plan)};`,
      db,
    );
  }
  // Back on its plan, globex has the builder again (later tests start from the seeded state).
  await expect.poll(hasBuilder(page, GLOBEX), { timeout: 45_000, intervals: [1000] }).toBe(true);
  expect(await hasCustomize(page, GLOBEX)).toBe(true);
});

test('sales has no Customize entry; the admin of the same workspace has one', async ({
  browser,
}) => {
  const salesContext = await browser.newContext();
  const adminContext = await browser.newContext();
  try {
    const sales = await salesContext.newPage();
    await signIn(sales, 'sales@acme.test', ACME);
    expect((await call(sales, ACME, 'me.get')).data.features).toContain('builder');
    expect(await hasCustomize(sales, ACME)).toBe(false);
    expect((await call(sales, ACME, 'builder.draftGet')).status).toBe(403);

    const admin = await adminContext.newPage();
    await signIn(admin, 'admin@acme.test', ACME);
    expect(await hasCustomize(admin, ACME)).toBe(true);
    await admin.locator('[data-slot="user-menu"]').click();
    await admin.getByRole('menuitem', { name: 'Customize', exact: true }).click();
    await expect(admin).toHaveURL(`http://${ACME}/builder`);
    await expect(admin.getByRole('heading', { name: 'Builder' })).toBeVisible();
  } finally {
    await salesContext.close();
    await adminContext.close();
  }
});
