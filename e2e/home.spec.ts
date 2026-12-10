// The home page per role, on acme: through the API the admin publishes a role of the tenant (a
// `unique()` key) whose home page is an existing page and gives it to `sales2@acme.test` beside
// its own role (the pages of the template are limited to the template's roles); opening
// `/` as sales2 lands on `/p/<that page>` (the history entry replaced), and as the admin, whose
// roles name no home page, shows the welcome text. sales2 gets its roles back and the
// configuration is rolled back to the version before.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { apiSignIn, call, signIn, tenantHost, unique } from './helpers';

const ACME = tenantHost('acme');
const SALES2 = 'sales2@acme.test';

type Draft = { draft: { open: boolean; rev: number; baseVersion: number } };

test('a role with a home page sends its members from / to that page; others see the welcome', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const admin = await apiSignIn('admin@acme.test', ACME);
  const start = (await admin.call('builder.draftGet')).data as Draft;
  if (start.draft.open) await admin.call('builder.draftDiscard', { expectedRev: start.draft.rev });
  const versionOf = async () =>
    ((await admin.call('builder.versions')).data.versions as { version: number }[])[0]?.version ??
    0;
  const publishedBefore = await versionOf();
  const members = (await admin.call('members.list')).data.members as {
    userId: string;
    email: string;
    roleIds: string[];
  }[];
  const person = members.find((m) => m.email === SALES2);
  expect(person).toBeTruthy();
  const original = { userId: person?.userId as string, roleIds: person?.roleIds as string[] };

  const adminContext = await browser.newContext();
  const salesContext = await browser.newContext();
  try {
    await signIn(adminContext, 'admin@acme.test', ACME);
    const adminPage = await adminContext.newPage();
    await adminPage.goto(`http://${ACME}/`);
    const config = (await call(adminPage, ACME, 'config.resolved')).data.config as {
      pages: { id: string; key: string }[];
      homePageId?: string;
    };
    expect(config.homePageId).toBeUndefined();
    const target = config.pages.find((p) => p.key === 'company_list')?.id as string;
    expect(target).toBeTruthy();

    // A role of the tenant with that page as its home page, published and given to sales2 beside its own role.
    const roleId = randomUUID();
    const key = `x_${unique('home').replaceAll('-', '_')}`;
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
            body: {
              name: { en: 'Home role' },
              grants: {},
              rules: {},
              homePageId: target,
              order: 1,
            },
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
      roleIds: [...original.roleIds, roleId],
    });
    expect(set.status).toBe(200);

    // sales2 reads its roles with a delay of up to 30 s: wait until the answer names the page.
    const salesPage = await salesContext.newPage();
    await signIn(salesPage, SALES2, ACME);
    await expect
      .poll(
        async () =>
          ((await call(salesPage, ACME, 'config.resolved')).data.config as { homePageId?: string })
            .homePageId,
        { timeout: 45_000, intervals: [1000] },
      )
      .toBe(target);
    await salesPage.goto(`http://${ACME}/`);
    await expect(salesPage).toHaveURL(`http://${ACME}/p/${target}`);
    // The page itself drew (its title).
    await expect(salesPage.getByRole('heading', { level: 1 })).toBeVisible();

    // The admin's roles name no home page: `/` stays and shows the welcome text.
    await adminPage.goto(`http://${ACME}/`);
    await expect(adminPage.getByRole('heading', { level: 1 })).toHaveText(/^Welcome to /);
    await expect(adminPage).toHaveURL(`http://${ACME}/`);
  } finally {
    await adminContext.close();
    await salesContext.close();
    await admin.call('members.setRoles', original);
    const draft = (await admin.call('builder.draftGet')).data as Draft;
    if (draft.draft.open)
      await admin.call('builder.draftDiscard', { expectedRev: draft.draft.rev });
    if ((await versionOf()) > publishedBefore) {
      await admin.call('builder.rollback', { toVersion: publishedBefore });
    }
  }
});
