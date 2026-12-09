// The builder for many roles (T04S19), on acme as `admin@acme.test`: 60 roles are added through the
// API with `unique()` keys and published. In the builder the role picker finds one of the 60 by
// part of its name; a block is limited to that role; the role gets a home page; "Copy this role's
// app" makes a second role. Users are `sales2@acme.test` (its roles are changed and put back) and
// `sales@acme.test` (not changed): after publishing, a user with the role sees the limited block,
// lands on the home page from `/` and sees the role's navigation item; a user without does not;
// a user with the copy sees the same. In a `finally` the configuration goes back to the version
// before, the draft is gone and sales2 has its roles again.
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { type ApiSession, apiSignIn, call, signIn, tenantHost, unique } from './helpers';

const ACME = tenantHost('acme');
const ROLES = 60;
const CHOSEN = 37;
/** The record type of companies on acme. */
const COMPANY = '0190f200-0000-7000-8000-000000000101';

type Draft = { draft: { open: boolean; rev: number; baseVersion: number } };
type Resolved = {
  pages: { id: string; key: string; title: { en: string } }[];
  roles: { id: string; key: string; name: { en: string } }[];
  navigation: { label: { en: string } }[];
  homePageId?: string;
};

const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name, exact: true });

/** The state of the draft; a draft that is open is thrown away. */
async function cleanDraft(session: ApiSession): Promise<void> {
  const draft = (await session.call('builder.draftGet')).data as Draft;
  if (draft.draft.open) {
    await session.call('builder.draftDiscard', { expectedRev: draft.draft.rev });
  }
}

/** The configuration as `page`'s user sees it (published). */
async function resolved(page: Page): Promise<Resolved> {
  const res = await call(page, ACME, 'config.resolved');
  expect(res.status).toBe(200);
  return res.data.config as Resolved;
}

/** Waits until the signed-in user holds the role: the server reads roles with a delay of up to 30 s. */
async function holds(page: Page, roleId: string): Promise<void> {
  await expect
    .poll(
      async () =>
        ((await call(page, ACME, 'me.get')).data?.roles as { id: string }[] | undefined)?.some(
          (r) => r.id === roleId,
        ) ?? false,
      { timeout: 70_000, intervals: [1000] },
    )
    .toBe(true);
}

test('60 roles: find one, limit a block, give it a home page, copy its app', async ({
  browser,
}) => {
  test.setTimeout(420_000);
  const session = await apiSignIn('admin@acme.test', ACME);
  let publishedBefore: number | undefined;
  let sales2: { userId: string; roleIds: string[] } | undefined;
  const contexts: { close(): Promise<void> }[] = [];
  try {
    await cleanDraft(session);
    publishedBefore = (
      (await session.call('builder.versions')).data.versions as { version: number }[]
    )[0]?.version;
    expect(publishedBefore).toBeGreaterThan(0);

    // --- 60 roles and one navigation item for the chosen one, through the API; published, so
    // that users can be given the roles.
    const suffix = unique('mr').replace(/[^a-z0-9]/g, '');
    const roles = Array.from({ length: ROLES }, (_, i) => {
      const n = String(i).padStart(2, '0');
      return { id: randomUUID(), key: `x_team_${suffix}_${n}`, name: `Team ${suffix} ${n}` };
    });
    const chosen = roles[CHOSEN];
    expect(chosen).toBeDefined();
    const chosenRole = chosen as (typeof roles)[number];
    const config = (await session.call('config.resolved')).data.config as Resolved;
    const dashboard = config.pages.find((p) => p.key === 'dashboard');
    const companies = config.pages.find((p) => p.key === 'company_list');
    expect(dashboard && companies).toBeTruthy();
    const navLabel = `Team ${suffix}`;
    const start = (await session.call('builder.draftGet')).data as Draft;
    const added = await session.call('builder.draftApply', {
      expectedRev: start.draft.rev,
      ops: [
        ...roles.map((r) => ({
          op: 'add',
          object: {
            id: r.id,
            kind: 'role',
            key: r.key,
            // The chosen role may read companies, so that its home page (the company list) stays
            // among the pages its user keeps.
            body: {
              name: { en: r.name },
              grants: {},
              rules: r === chosenRole ? { [COMPANY]: { read: { allow: true } } } : {},
            },
          },
        })),
        {
          op: 'add',
          object: {
            id: randomUUID(),
            kind: 'nav_item',
            key: `x_team_nav_${suffix}`,
            body: {
              label: { en: navLabel },
              order: 900,
              pageId: dashboard?.id,
              roles: [chosenRole.id],
            },
          },
        },
      ],
    });
    expect(added.status, JSON.stringify(added.data)).toBe(200);
    const published = await session.call('builder.publish', {
      baseVersion: start.draft.baseVersion,
      expectedRev: added.data.rev,
    });
    expect(published.status, JSON.stringify(published.data)).toBe(200);

    // sales2 will hold the roles; its own are put back at the end.
    const members = (await session.call('members.list')).data.members as {
      userId: string;
      email: string;
      roleIds: string[];
    }[];
    const person = members.find((m) => m.email === 'sales2@acme.test');
    expect(person).toBeTruthy();
    sales2 = { userId: person?.userId as string, roleIds: person?.roleIds as string[] };

    // --- The builder: the role picker finds one role among 60; the block is limited to it.
    const adminContext = await browser.newContext();
    contexts.push(adminContext);
    const page = await adminContext.newPage();
    await signIn(page, 'admin@acme.test', ACME);
    await page.goto(`http://${ACME}/builder`);
    await tab(page, 'Pages').click();
    await page
      .locator('[data-slot="page-list"]')
      .getByRole('button', { name: 'Dashboard' })
      .click();
    const rows = page.locator('[data-slot="block-row"]');
    await expect(rows.first()).toBeVisible();
    const before = await rows.count();
    await page.locator('[data-slot="add-block"] select').first().selectOption('text');
    await page.getByRole('button', { name: 'Add block' }).click();
    // The new block is selected, not the top block that is a text block too.
    await expect(rows).toHaveCount(before + 1);
    const selected = rows.and(page.locator('[data-selected="true"]'));
    await expect(selected).toHaveAttribute('data-block-type', 'text');
    await expect(selected).not.toHaveAttribute(
      'data-block-id',
      (await rows.first().getAttribute('data-block-id')) ?? '',
    );
    const marker = unique('limited-block');
    await page.locator('[data-slot="block-panel"] textarea').first().fill(marker);

    const blockRoles = page.locator('[data-slot="block-roles"]');
    const picker = blockRoles.getByRole('group', { name: 'Visible to roles' });
    await expect(picker.getByText(/^0 of \d+ roles chosen$/)).toBeVisible();
    await picker.getByRole('combobox').fill(`${suffix} ${CHOSEN}`);
    const options = picker.getByRole('option');
    await expect(options).toHaveCount(1);
    await expect(options.first()).toContainText(chosenRole.name);
    // The list is used from the keyboard: Enter chooses the highlighted role.
    await picker.getByRole('combobox').press('Enter');
    await expect(picker.getByRole('listitem').filter({ hasText: chosenRole.name })).toBeVisible();
    await picker.getByRole('combobox').press('Escape');
    await expect(picker.getByRole('listbox')).toHaveCount(0);
    await expect(picker.getByText(/^1 of \d+ roles chosen$/)).toBeVisible();

    // --- The role: a home page, from the roles editor.
    await tab(page, 'Roles').click();
    await page.locator(`[data-slot="role-list"] [data-role-key="${chosenRole.key}"]`).click();
    await expect(page.locator('[data-slot="role-app"]')).toContainText('in the list of roles');
    await page.getByLabel('Home page', { exact: true }).selectOption({ label: 'Companies' });
    await expect(page.locator('[data-slot="draft-state"]')).toHaveText('Unpublished changes');
    await page.getByRole('button', { name: 'Publish' }).click();
    await expect(page.locator('[data-slot="draft-state"]')).toHaveText('No unpublished changes');

    // --- A user with the role (beside its own: the template's pages are limited to the
    // template's roles) sees the block, lands on its home page and has its navigation;
    // a user without the role sees none of it.
    const given = await session.call('members.setRoles', {
      userId: sales2.userId,
      roleIds: [...sales2.roleIds, chosenRole.id],
    });
    expect(given.status, JSON.stringify(given.data)).toBe(200);
    const holderContext = await browser.newContext();
    contexts.push(holderContext);
    const holder = await holderContext.newPage();
    await signIn(holder, 'sales2@acme.test', ACME);
    await holds(holder, chosenRole.id);
    await holder.goto(`http://${ACME}/`);
    await expect(holder).toHaveURL(`http://${ACME}/p/${companies?.id}`);
    await holder.goto(`http://${ACME}/p/${dashboard?.id}`);
    await expect(holder.getByText(marker)).toBeVisible();
    const holderNav = (await resolved(holder)).navigation.map((n) => n.label.en);
    expect(holderNav).toContain(navLabel);

    const otherContext = await browser.newContext();
    contexts.push(otherContext);
    const other = await otherContext.newPage();
    await signIn(other, 'sales@acme.test', ACME);
    await other.goto(`http://${ACME}/p/${dashboard?.id}`);
    await expect(other.locator('[data-slot="figure-block"]').first()).toBeVisible();
    await expect(other.getByText(marker)).toHaveCount(0);
    expect((await resolved(other)).navigation.map((n) => n.label.en)).not.toContain(navLabel);
    expect((await resolved(other)).homePageId).toBeUndefined();

    // --- Copy this role's app: a second role whose user sees the same.
    await page.reload();
    await tab(page, 'Roles').click();
    await page.locator(`[data-slot="role-list"] [data-role-key="${chosenRole.key}"]`).click();
    await page.getByRole('button', { name: "Copy this role's app" }).click();
    const dialog = page.getByRole('dialog', { name: "Copy this role's app" });
    // The page with the block and the navigation item name the role: both are opened to the copy.
    await expect(dialog).toContainText('2 pages and navigation items are opened to the new role.');
    const copyName = `Copy ${suffix}`;
    await dialog.getByLabel('Text in en').fill(copyName);
    await dialog.getByRole('button', { name: 'Copy the app' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('[data-slot="role-work"]')).toHaveAttribute(
      'data-role-key',
      `x_copy_${suffix}`,
    );
    await page.getByRole('button', { name: 'Publish' }).click();
    await expect(page.locator('[data-slot="draft-state"]')).toHaveText('No unpublished changes');
    const copy = (await resolved(page)).roles.find((r) => r.name.en === copyName);
    expect(copy).toBeDefined();

    const changed = await session.call('members.setRoles', {
      userId: sales2.userId,
      roleIds: [...sales2.roleIds, copy?.id],
    });
    expect(changed.status, JSON.stringify(changed.data)).toBe(200);
    const copyContext = await browser.newContext();
    contexts.push(copyContext);
    const copier = await copyContext.newPage();
    await signIn(copier, 'sales2@acme.test', ACME);
    await holds(copier, copy?.id as string);
    await copier.goto(`http://${ACME}/`);
    await expect(copier).toHaveURL(`http://${ACME}/p/${companies?.id}`);
    await copier.goto(`http://${ACME}/p/${dashboard?.id}`);
    await expect(copier.getByText(marker)).toBeVisible();
    expect((await resolved(copier)).navigation.map((n) => n.label.en)).toEqual(holderNav);
  } finally {
    // Back to what acme had: sales2 with its roles, no draft, the version before.
    if (sales2) await session.call('members.setRoles', sales2);
    await cleanDraft(session);
    const versions = (await session.call('builder.versions')).data.versions as {
      version: number;
    }[];
    if (publishedBefore !== undefined && (versions[0]?.version ?? 0) > publishedBefore) {
      await session.call('builder.rollback', { toVersion: publishedBefore });
    }
    for (const context of contexts) await context.close();
  }
});
