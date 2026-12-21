// The builder by grant (design part 4, 4.6), on acme. A member with none of the five `config.*`
// grants (`sales2@acme.test` as sales) has no "Customize" entry and gets "Page not found" at
// `/builder`. A member whose only role gives `config.edit.pages` has the entry, sees the pages
// and navigation sections and no data or roles section, and no publish or discard button.
//
// Only `sales2@acme.test` changes role (e2e/README.md); its roles, the draft and the published
// version are restored in a `finally`, which waits until the server answers with the restored
// roles (it reads roles with a delay of up to 30 s), so a later test finds sales2 as sales.
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { apiSignIn, call, signIn, tenantHost, unique } from './helpers';

const ACME = tenantHost('acme');
const SALES2 = 'sales2@acme.test';
const BUILDER_GRANTS = [
  'config.edit.pages',
  'config.edit.data',
  'config.edit.workflows',
  'config.edit.roles',
  'config.publish',
];

type Draft = { draft: { open: boolean; rev: number; baseVersion: number } };

/** Opens the user menu and says whether it has the "Customize" entry; closes the menu again. */
async function hasCustomize(page: Page): Promise<boolean> {
  await page.goto(`http://${ACME}/`);
  await page.locator('[data-slot="user-menu"]').click();
  await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
  const count = await page.getByRole('menuitem', { name: 'Customize', exact: true }).count();
  await page.keyboard.press('Escape');
  // The menu closes with a short animation; a click on its button before it is gone is ignored.
  await expect(page.getByRole('menu')).toHaveCount(0);
  return count > 0;
}

/** The builder grants `me.get` reports for the signed-in user of the page. */
const builderGrants = (page: Page) => async () => {
  const grants = ((await call(page, ACME, 'me.get')).data?.grants ?? {}) as Record<string, boolean>;
  return BUILDER_GRANTS.filter((k) => grants[k] === true);
};

const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name, exact: true });

test('a member with none of the five builder grants has no Customize entry and no builder', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, SALES2, ACME);
  expect((await call(page, ACME, 'me.get')).data.features).toContain('builder');
  await expect.poll(builderGrants(page), { timeout: 45_000, intervals: [1000] }).toEqual([]);
  expect(await hasCustomize(page)).toBe(false);
  await page.goto(`http://${ACME}/builder`);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  expect((await call(page, ACME, 'builder.draftGet')).status).toBe(403);
});

test('a member with only config.edit.pages sees pages and navigation, no data, roles or publish', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const admin = await apiSignIn('admin@acme.test', ACME);
  const start = (await admin.call('builder.draftGet')).data as Draft;
  if (start.draft.open) {
    await admin.call('builder.draftDiscard', { expectedRev: start.draft.rev });
  }
  const publishedBefore = (
    (await admin.call('builder.versions')).data.versions as { version: number }[]
  )[0]?.version as number;
  expect(publishedBefore).toBeGreaterThan(0);
  const members = (await admin.call('members.list')).data.members as {
    userId: string;
    email: string;
    roleIds: string[];
  }[];
  const person = members.find((m) => m.email === SALES2);
  expect(person).toBeTruthy();
  const original = { userId: person?.userId as string, roleIds: person?.roleIds as string[] };

  let changed = false;
  const context = await browser.newContext();
  try {
    // A role that gives only `config.edit.pages`, published by the admin.
    const roleId = randomUUID();
    const key = `x_${unique('pages').replaceAll('-', '_')}`;
    const open = (await admin.call('builder.draftGet')).data as Draft;
    const applied = await admin.call('builder.draftApply', {
      expectedRev: open.draft.rev,
      ops: [
        {
          op: 'add',
          object: {
            id: roleId,
            kind: 'role',
            key,
            body: { name: { en: 'Page editor' }, grants: { 'config.edit.pages': true }, rules: {} },
          },
        },
      ],
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const published = await admin.call('builder.publish', {
      baseVersion: applied.data.baseVersion,
      expectedRev: applied.data.rev,
    });
    expect(published.status, JSON.stringify(published.data)).toBe(200);
    const set = await admin.call('members.setRoles', {
      userId: original.userId,
      roleIds: [roleId],
    });
    expect(set.status).toBe(200);
    changed = true;

    const page = await context.newPage();
    await signIn(page, SALES2, ACME);
    await expect
      .poll(builderGrants(page), { timeout: 45_000, intervals: [1000] })
      .toEqual(['config.edit.pages']);
    expect(await hasCustomize(page)).toBe(true);
    await page.locator('[data-slot="user-menu"]').click();
    await page.getByRole('menuitem', { name: 'Customize', exact: true }).click();
    await expect(page).toHaveURL(`http://${ACME}/builder`);
    await expect(page.getByRole('heading', { name: 'Builder' })).toBeVisible();

    await expect(tab(page, 'Pages')).toBeVisible();
    await expect(tab(page, 'Navigation')).toBeVisible();
    await expect(tab(page, 'Versions')).toBeVisible();
    await expect(tab(page, 'Data')).toHaveCount(0);
    await expect(tab(page, 'Roles')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Discard draft', exact: true })).toHaveCount(0);
    // The history is there to read, without a rollback.
    await tab(page, 'Versions').click();
    await expect(page.locator('[data-slot="version-row"]').first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^Roll back to version/ })).toHaveCount(0);

    // The server agrees: no publish, no role.
    const own = (await call(page, ACME, 'builder.draftGet')).data as Draft;
    expect(
      (
        await call(page, ACME, 'builder.publish', {
          baseVersion: own.draft.baseVersion,
          expectedRev: own.draft.rev,
        })
      ).status,
    ).toBe(403);
    const asRole = await call(page, ACME, 'builder.draftApply', {
      expectedRev: own.draft.rev,
      ops: [{ op: 'update', id: roleId, body: { name: { en: 'Mine' }, grants: {}, rules: {} } }],
    });
    expect(asRole.status).toBe(403);
  } finally {
    await context.close();
    if (changed) await admin.call('members.setRoles', original);
    const draft = (await admin.call('builder.draftGet')).data as Draft;
    if (draft.draft.open) {
      await admin.call('builder.draftDiscard', { expectedRev: draft.draft.rev });
    }
    const versions = (await admin.call('builder.versions')).data.versions as { version: number }[];
    if ((versions[0]?.version ?? 0) > publishedBefore) {
      await admin.call('builder.rollback', { toVersion: publishedBefore });
    }
    // The next test may start with sales2 as sales: wait out the server's role cache (30 s).
    if (changed) {
      const sales2 = await apiSignIn(SALES2, ACME);
      const held = async () =>
        ((await sales2.call('me.get')).data?.roles as { id: string }[] | undefined)
          ?.map((r) => r.id)
          .sort();
      await expect
        .poll(held, { timeout: 45_000, intervals: [1000] })
        .toEqual([...original.roleIds].sort());
    }
  }
});
