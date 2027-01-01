// The CRM template end to end on acme: as sales, create a company, a contact for it and a deal,
// move the deal on the board and see the dashboard figures change; as viewer, the amount of a
// deal is nowhere on the page and the "Settings" group is absent (it is the admin's). The page of a
// deal: its name, its stage and the way back in the head, and what a person sees there who may not
// read the name.
import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { apiSignIn, browserFetch, call, signIn, tenantHost, unique } from './helpers';

const ACME = tenantHost('acme');
const sidebar = (page: Page) => page.locator('[data-slot="sidebar"]').first();
const drawer = (page: Page) => page.getByRole('dialog');
const field = (scope: Locator, fieldId: string) => scope.locator(`[data-field="${fieldId}"]`);

type Config = {
  pages: { id: string; key: string }[];
  recordTypes: { id: string; key: string; fields: { id: string; key: string }[] }[];
};

/** Page ids and field ids by key, from the resolved configuration of the signed-in user. */
async function setup(page: Page, email: string) {
  await signIn(page, email, ACME);
  const { data } = await call(page, ACME, 'config.resolved');
  const config = data.config as Config;
  const pageId = (key: string) => config.pages.find((p) => p.key === key)?.id as string;
  const fieldId = (type: string, key: string) =>
    config.recordTypes.find((t) => t.key === type)?.fields.find((f) => f.key === key)?.id as string;
  const typeId = (type: string) => config.recordTypes.find((t) => t.key === type)?.id as string;
  return { pageId, fieldId, typeId };
}

const url = (pageId: string) => `http://${ACME}/p/${pageId}`;

/** The shown values of the figure with this caption (one per currency for money), joined. */
async function figure(page: Page, caption: string): Promise<string> {
  const block = page.locator('[data-slot="figure-block"]').filter({ hasText: caption });
  const values = block.locator('[data-slot="figure-value"]');
  await expect(values.first()).not.toHaveText('…');
  return (await values.allTextContents()).join(' ');
}

/**
 * Removes the records of a type whose label is `name`, so that the seeded counts other tests
 * rely on (ten records per type on acme) hold again. Run as the user who created them.
 */
async function removeNamed(page: Page, typeId: string, labelFieldId: string, name: string) {
  const found = await call(page, ACME, 'records.list', {
    typeId,
    filter: { v: 1, root: { op: 'eq', left: { field: labelFieldId }, right: { value: name } } },
  });
  for (const row of (found.data?.rows ?? []) as { id: string; version: number }[]) {
    await call(page, ACME, 'records.remove', { typeId, id: row.id, expectedVersion: row.version });
  }
}

/** Picks the record whose label contains `label` in a reference field of the open form. */
async function pick(scope: Locator, label: string) {
  const input = scope.getByRole('combobox');
  await input.click();
  await input.fill(label);
  await scope.getByRole('option', { name: label }).click();
}

// Wide, so that all six columns of the board are on screen: the keyboard drag reaches a column
// only while it is in view.
test.use({ viewport: { width: 2400, height: 1000 } });

/** What a test creates, removed after it as sales (label field of the type and the name). */
const created: { type: string; labelKey: string; name: string }[] = [];

test.afterEach(async ({ browser }) => {
  if (created.length === 0) return;
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    const s = await setup(page, 'sales@acme.test');
    for (const { type, labelKey, name } of created.splice(0).reverse()) {
      await removeNamed(page, s.typeId(type), s.fieldId(type, labelKey), name);
    }
  } finally {
    await context.close();
  }
});

test('sales: a company, a contact and a deal; the deal moves on the board; the dashboard changes', async ({
  page,
}) => {
  const s = await setup(page, 'sales@acme.test');
  const company = unique('Company');
  const contact = unique('Contact');
  const deal = unique('Deal');
  created.push(
    { type: 'company', labelKey: 'name', name: company },
    { type: 'contact', labelKey: 'last_name', name: contact },
    { type: 'deal', labelKey: 'name', name: deal },
  );

  // The sidebar: Today first, then Dashboard; Inbox; Sales with Deals (Board, List), Companies and
  // Contacts; Tasks; Meetings; Notes; Notifications, whose text goes on with the count of what is
  // unread; no Settings. The seed switches the features of Inbox, Meetings and Notifications on for
  // acme.
  await page.goto(url(s.pageId('dashboard')));
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  for (const name of ['Today', 'Dashboard', 'Inbox', 'Tasks', 'Meetings', 'Notes']) {
    await expect(sidebar(page).getByRole('link', { name, exact: true })).toBeVisible();
  }
  await expect(sidebar(page).getByRole('link')).toHaveText([
    'Today',
    'Dashboard',
    'Inbox',
    'Tasks',
    'Meetings',
    'Notes',
    /^Notifications(\s*\d|$)/,
  ]);
  await sidebar(page).getByText('Sales', { exact: true }).click();
  for (const name of ['Companies', 'Contacts']) {
    await expect(sidebar(page).getByRole('link', { name, exact: true })).toBeVisible();
  }
  await expect(sidebar(page).getByText('Settings', { exact: true })).toHaveCount(0);

  // The dashboard before: open deals, their amount, tasks due today, the chart, my tasks.
  const before = {
    open: await figure(page, 'Open deals'),
    amount: await figure(page, 'Open deal amount'),
  };
  await figure(page, 'Tasks due today');
  await expect(page.locator('[data-slot="chart-block"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'My open tasks' })).toBeVisible();

  // A company, created in the drawer of its list; its detail shows when it is saved.
  await page.goto(url(s.pageId('company_list')));
  await page.getByRole('button', { name: 'New record' }).click();
  await expect(drawer(page).getByRole('heading', { name: 'New company' })).toBeVisible();
  await field(drawer(page), s.fieldId('company', 'name')).locator('input').fill(company);
  await drawer(page).getByRole('button', { name: 'Save' }).click();
  await expect(drawer(page).locator('[data-slot="detail-block"]')).toContainText(company);

  // A contact for it.
  await page.goto(url(s.pageId('contact_list')));
  await page.getByRole('button', { name: 'New record' }).click();
  await field(drawer(page), s.fieldId('contact', 'last_name')).locator('input').fill(contact);
  await pick(field(drawer(page), s.fieldId('contact', 'company')), company);
  await drawer(page).getByRole('button', { name: 'Save' }).click();
  await expect(drawer(page).locator('[data-slot="detail-block"]')).toContainText(company);

  // A deal for the company, in the stage "Lead".
  await page.goto(url(s.pageId('deal_list')));
  await page.getByRole('button', { name: 'New record' }).click();
  await field(drawer(page), s.fieldId('deal', 'name')).locator('input').fill(deal);
  await pick(field(drawer(page), s.fieldId('deal', 'company')), company);
  await field(drawer(page), s.fieldId('deal', 'stage')).locator('select').selectOption('lead');
  await field(drawer(page), s.fieldId('deal', 'amount')).locator('input').fill('7654.32');
  await drawer(page).getByRole('button', { name: 'Save' }).click();
  await expect(drawer(page).locator('[data-slot="detail-block"]')).toContainText(deal);
  await expect(drawer(page).locator('[data-slot="detail-block"]')).toContainText('7,654.32');

  // The company's detail lists the contact and the deal in its tabs.
  await page.goto(url(s.pageId('company_list')));
  await page.getByRole('row', { name: new RegExp(company) }).click();
  await drawer(page).getByRole('tab', { name: 'Contacts' }).click();
  await expect(drawer(page).locator('[data-slot="list-block"]')).toContainText(contact);
  await drawer(page).getByRole('tab', { name: 'Deals' }).click();
  await expect(drawer(page).locator('[data-slot="list-block"]')).toContainText(deal);

  // The dashboard now counts one more open deal.
  await page.goto(url(s.pageId('dashboard')));
  expect(await figure(page, 'Open deals')).toBe(String(Number(before.open) + 1));
  expect(await figure(page, 'Open deal amount')).not.toBe(before.amount);

  // The board: the deal is a card in "Lead"; the keyboard moves it to "Won" and the column
  // totals follow the card.
  await page.goto(url(s.pageId('deals_board')));
  const board = page.locator('[data-slot="board-block"]');
  const column = (id: string) =>
    board.locator(`[data-slot="board-column"][data-column-id="${id}"]`);
  const card = column('lead').locator('[data-slot="board-card"]').filter({ hasText: deal });
  await expect(card).toBeVisible();
  await expect(card).toContainText('7,654.32');
  // One column at a time: lift the card, one arrow key, drop it where it is.
  for (const [from, to, label, origin] of [
    ['lead', 'qualified', 'Qualified', 'Lead'],
    ['qualified', 'proposal', 'Proposal', 'Qualified'],
    ['proposal', 'negotiation', 'Negotiation', 'Proposal'],
    ['negotiation', 'won', 'Won', 'Negotiation'],
  ] as const) {
    const moving = column(from).locator('[data-slot="board-card"]').filter({ hasText: deal });
    await moving.focus();
    await page.keyboard.press('Space');
    await expect(page.getByRole('status')).toContainText(`is over ${origin}`);
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('status')).toContainText(`is over ${label}`);
    await page.keyboard.press('Space');
    await expect(
      column(to).locator('[data-slot="board-card"]').filter({ hasText: deal }),
    ).toBeVisible();
  }
  await expect(column('won').locator('[data-slot="board-column-total"]')).toContainText('7,654.32');
  await page.reload();
  await expect(
    column('won').locator('[data-slot="board-card"]').filter({ hasText: deal }),
  ).toBeVisible();

  // Back on the dashboard a won deal is no longer open.
  await page.goto(url(s.pageId('dashboard')));
  expect(await figure(page, 'Open deals')).toBe(before.open);
  expect(await figure(page, 'Open deal amount')).toBe(before.amount);
});

test('viewer: the amount of a deal is nowhere, and the Settings group is absent', async ({
  browser,
}) => {
  // A deal with a recognisable amount, made as sales.
  const salesContext = await browser.newContext();
  const sales = await salesContext.newPage();
  const s = await setup(sales, 'sales@acme.test');
  const name = unique('Hidden');
  created.push({ type: 'deal', labelKey: 'name', name });
  const made = await call(sales, ACME, 'records.create', {
    typeId: s.typeId('deal'),
    values: {
      [s.fieldId('deal', 'name')]: name,
      [s.fieldId('deal', 'stage')]: 'proposal',
      [s.fieldId('deal', 'amount')]: { amount: 98765432, currency: 'EUR' },
    },
  });
  expect(made.status).toBe(200);
  await salesContext.close();

  const viewerContext = await browser.newContext();
  const page = await viewerContext.newPage();
  const v = await setup(page, 'viewer@acme.test');
  const amount = /987,654\.32/;

  const pages = ['dashboard', 'deals_board', 'deal_list'];
  for (const key of pages) {
    await page.goto(url(v.pageId(key)));
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(
      page
        .locator('[data-slot="figure-block"], [data-slot="list-block"], [data-slot="board-block"]')
        .first(),
    ).toBeVisible();
    if (key === 'deals_board') {
      await expect(
        page.locator('[data-slot="board-card"]').filter({ hasText: name }),
      ).toBeVisible();
    }
    if (key === 'deal_list')
      await expect(page.getByRole('row', { name: new RegExp(name) })).toBeVisible();
    await expect(page.locator('article[data-slot="page"]')).not.toContainText(amount);
    await expect(
      page.locator('article[data-slot="page"]').locator('[data-slot="board-column-total"]'),
    ).toHaveCount(0);
  }

  // The detail of the deal in the drawer shows its name and no amount.
  await page.getByRole('row', { name: new RegExp(name) }).click();
  await expect(drawer(page).locator('[data-slot="detail-block"]')).toContainText(name);
  await expect(drawer(page)).not.toContainText(amount);
  await expect(page.locator('body')).not.toContainText(amount);

  // The navigation: the sales group is there, Settings is not.
  await expect(sidebar(page).getByText('Sales', { exact: true })).toBeVisible();
  await expect(sidebar(page).getByText('Settings', { exact: true })).toHaveCount(0);
  const resolved = (await call(page, ACME, 'config.resolved')).data.config as {
    navigation: { label: { en: string } }[];
  };
  expect(resolved.navigation.map((i) => i.label.en)).not.toContain('Settings');
  await viewerContext.close();

  // The admin has the Settings group.
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await setup(admin, 'admin@acme.test');
  await admin.goto(`http://${ACME}/`);
  await expect(sidebar(admin).getByText('Settings', { exact: true })).toBeVisible();
  await adminContext.close();
});

/** The head of the open page: its title, its status and the way back. */
const head = (page: Page) => page.locator('article [data-slot="page-header"]');
const badge = (page: Page) => head(page).locator('[data-slot="page-badge"] [data-type="choice"]');

test('the page of a deal: its name as the title, its stage, the way back; an edit shows at once', async ({
  page,
}) => {
  const s = await setup(page, 'sales@acme.test');
  const [name, renamed] = [unique('Page'), unique('Renamed')];
  const made = await call(page, ACME, 'records.create', {
    typeId: s.typeId('deal'),
    values: { [s.fieldId('deal', 'name')]: name, [s.fieldId('deal', 'stage')]: 'proposal' },
  });
  expect(made.status).toBe(200);

  try {
    const asked: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/api/rpc/records/get')) asked.push(request.postData() ?? '');
    });
    await page.goto(`${url(s.pageId('deal_detail'))}?item=${made.data.id}`);
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toHaveText(name);
    await expect(title).toHaveCount(1);
    await expect(badge(page)).toHaveText('Proposal');
    await expect(page.locator('article [data-slot="detail-block"]')).toContainText(name);
    // The head shows what the block reads and asks for nothing itself: the record is read by the
    // page's loader and once more by the block, as before the head had a name.
    expect(asked.length).toBeLessThanOrEqual(2);

    // Edited in the drawer over the page: the head has the new name and stage without a reload.
    await page.evaluate(() => Object.assign(window, { notReloaded: true }));
    await page.getByRole('main').getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(drawer(page).getByRole('heading', { name: 'Edit deal' })).toBeVisible();
    await field(drawer(page), s.fieldId('deal', 'name')).locator('input').fill(renamed);
    await field(drawer(page), s.fieldId('deal', 'stage')).locator('select').selectOption('won');
    await drawer(page).getByRole('button', { name: 'Save' }).click();
    await expect(drawer(page).locator('[data-slot="detail-block"]')).toContainText(renamed);
    // The drawer keeps the title of its page.
    await expect(drawer(page).getByRole('heading', { name: 'Deal', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer(page)).toHaveCount(0);
    await expect(title).toHaveText(renamed);
    await expect(badge(page)).toHaveText('Won');

    // The way back: the page's own title, which leads to the deals in the app.
    const back = page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link');
    await expect(back).toHaveText('Deal');
    await back.click();
    await expect(page).toHaveURL(url(s.pageId('deal_list')));
    await expect(title).toHaveText('Deals');
    expect(await page.evaluate(() => 'notReloaded' in window)).toBe(true);
  } finally {
    // Here and not after the test: this page is signed in already.
    for (const label of [name, renamed]) {
      await removeNamed(page, s.typeId('deal'), s.fieldId('deal', 'name'), label);
    }
  }
});

test('who may not read the name of a deal sees the title of the page', async ({ browser }) => {
  test.setTimeout(120_000);
  const admin = await apiSignIn('admin@acme.test', ACME);
  /** The data of an answer that must be 200. */
  const ask = async (procedure: string, input: unknown = {}) => {
    const { status, data } = await admin.call(procedure, input);
    expect(status, `${procedure}: ${JSON.stringify(data)}`).toBe(200);
    return data;
  };
  const { config } = (await ask('config.resolved')) as { config: Config };
  const deal = config.recordTypes.find((t) => t.key === 'deal');
  const idOf = (key: string) => deal?.fields.find((f) => f.key === key)?.id as string;
  const [nameId, stageId] = [idOf('name'), idOf('stage')];
  const typeId = deal?.id as string;
  const name = unique('Secret');
  const versionBefore = (await ask('builder.versions')).versions[0].version as number;
  const made = await ask('records.create', {
    typeId,
    values: { [nameId]: name, [stageId]: 'proposal' },
  });

  // A role from which the name is hidden, and a page of a deal that this role may open.
  const mark = unique('x_nameless').replaceAll('-', '_');
  const [roleId, pageId] = [randomUUID(), randomUUID()];
  const add = (kind: string, id: string, key: string, body: unknown) => ({
    op: 'add',
    object: { id, kind, key: `${mark}_${key}`, body },
  });
  const settings = {
    typeId,
    recordId: { var: 'page.item' },
    sections: [{ fields: [nameId, stageId] }],
  };
  const context = await browser.newContext();
  let userId: string | undefined;
  try {
    const { draft } = await ask('builder.draftGet');
    if (draft.open) await ask('builder.draftDiscard', { expectedRev: draft.rev });
    const applied = await ask('builder.draftApply', {
      expectedRev: (await ask('builder.draftGet')).draft.rev,
      ops: [
        add('role', roleId, 'role', {
          name: { en: mark },
          grants: {},
          rules: { [typeId]: { read: { allow: true }, fields: { [nameId]: 'hidden' } } },
        }),
        add('page', pageId, 'page', {
          title: { en: 'One deal' },
          params: [{ name: 'item', type: 'id', required: true }],
          vars: [],
          root: { id: randomUUID(), type: 'detail', v: 1, settings },
        }),
        add('nav_item', randomUUID(), 'nav', { label: { en: 'One deal' }, order: 1, pageId }),
      ],
    });
    await ask('builder.publish', { baseVersion: applied.baseVersion, expectedRev: applied.rev });

    const email = `${unique('nameless')}@example.test`;
    const invitation = await ask('members.invite', { email, roleIds: [roleId] });
    const page = await context.newPage();
    await signIn(page, email, ACME);
    const accepted = await browserFetch(page, ACME, '/api/auth/organization/accept-invitation', {
      invitationId: invitation.id,
    });
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
    // The server keeps the roles of a member for up to half a minute.
    await expect
      .poll(
        async () => {
          const { data } = await call(page, ACME, 'me.get');
          userId = data?.user?.id;
          return data?.roles?.map((r: { id: string }) => r.id);
        },
        { timeout: 45_000, intervals: [250] },
      )
      .toEqual([roleId]);

    await page.goto(`${url(pageId)}?item=${made.id}`);
    // The record is there, with its stage; its name is nowhere.
    await expect(badge(page)).toHaveText('Proposal');
    await expect(page.locator('article [data-slot="detail-block"]')).toContainText('Proposal');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('One deal');
    await expect(page.locator('body')).not.toContainText(name);
    await expect(head(page)).not.toContainText(made.id);
  } finally {
    await context.close();
    if (userId) await admin.call('members.remove', { userId });
    await admin.call('records.remove', { typeId, id: made.id, expectedVersion: made.version });
    const { draft } = await ask('builder.draftGet');
    if (draft.open) await ask('builder.draftDiscard', { expectedRev: draft.rev });
    if ((await ask('builder.versions')).versions[0].version > versionBefore) {
      await ask('builder.rollback', { toVersion: versionBefore });
    }
  }
});
