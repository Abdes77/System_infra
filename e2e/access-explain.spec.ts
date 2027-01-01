// "Check access" and "Who can see this?" on `nordic` (steps TUI02S11 and S12a). One setup serves
// both tests: two branches, a unit field and a field tagged as financial data on deals, and a role
// that reads the deals of one's own units and hides the tag. branch@ (in North) holds it beside a
// role that may only create; sales@ (in South) holds it alone.
//
// The server keeps a member's roles and units for 30 s from their first request, and one call of
// `access.viewers` reads them for every member: the setup asks both until the new ones are there,
// and only then a page is opened.
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { picture } from './flow-picture';
import { call, signIn, unique } from './helpers';
import { adminSession, NORDIC, ok, putBack, roleSetup, signInAdmin } from './unit-field';

const DEAL = '0190f200-0000-7000-8000-000000000103';
const COMPANY = '0190f200-0000-7000-8000-000000000101';
const DEAL_NAME = '0190f200-0000-7000-8000-000000011301';
const DEAL_STAGE = '0190f200-0000-7000-8000-000000011305';
const DEAL_LIST = '0190f200-0000-7000-8000-00000000300c';

interface Setup {
  /** The role that may only create, and the one that reads by unit. */
  creator: { id: string; name: string };
  reader: { id: string; name: string };
  north: string;
  south: string;
  deal: { id: string; name: string };
}
let s: Setup;
/** What the file has to put back, last first. */
const undo: (() => Promise<unknown>)[] = [];

test.beforeAll(async () => {
  test.setTimeout(240_000);
  const admin = await adminSession();
  const reader = { id: randomUUID(), name: unique('Unit reader') };
  const unitField = randomUUID();
  const budgetField = randomUUID();
  const field = (id: string, name: string, type: string, more: object = {}) => ({
    op: 'add',
    object: {
      id,
      kind: 'field',
      key: `x_${unique(name).replaceAll('-', '_').toLowerCase()}`,
      body: { typeId: DEAL, name: { en: name }, type, order: 900, ...more },
    },
  });
  const set = await roleSetup(undo, 'branch@nordic.test', [DEAL], [], () => [
    field(unitField, 'Unit', 'orgUnit'),
    field(budgetField, 'Budget', 'text', { tags: ['financial'] }),
    {
      op: 'add',
      object: {
        id: reader.id,
        kind: 'role',
        key: `x_${reader.name.replaceAll(/[- ]/g, '_').toLowerCase()}`,
        body: {
          name: { en: reader.name },
          grants: {},
          rules: {
            [DEAL]: {
              read: {
                allow: true,
                when: {
                  v: 1,
                  root: { op: 'in', left: { field: unitField }, right: [{ var: 'user.orgUnits' }] },
                },
              },
            },
          },
          tagRules: { financial: 'hidden' },
        },
      },
    },
  ]);

  const unit = async (name: string) => {
    const made = await ok(admin, 'org.unitSave', {
      parentId: null,
      kind: 'team',
      name: { en: unique(name) },
    });
    const { id, version, name: named } = made;
    undo.push(() =>
      ok(admin, 'org.unitSave', {
        id,
        parentId: null,
        kind: 'team',
        name: named,
        version,
        archived: true,
      }),
    );
    return id as string;
  };
  const north = await unit('North');
  const south = await unit('South');
  const { members } = await ok(admin, 'members.list');
  const idOf = (email: string) => members.find((m: { email: string }) => m.email === email);
  const northId = set.userId;
  const southMember = idOf('sales@nordic.test');
  const give = async (userId: string, unitId: string) => {
    const membership = (units: object[]) =>
      ok(admin, 'org.membershipSet', { userId, units, groupIds: [] });
    await membership([{ orgUnitId: unitId, isPrimary: true, includeBelow: false }]);
    undo.push(() => membership([]));
  };
  await give(northId, north);
  await give(southMember.userId, south);
  await ok(admin, 'members.setRoles', { userId: northId, roleIds: [set.role.id, reader.id] });
  await ok(admin, 'members.setRoles', { userId: southMember.userId, roleIds: [reader.id] });
  undo.push(() =>
    ok(admin, 'members.setRoles', {
      userId: southMember.userId,
      roleIds: southMember.roleIds,
    }),
  );

  const name = unique('Deal');
  const dealId = await set.record(DEAL, {
    [DEAL_NAME]: name,
    [DEAL_STAGE]: 'lead',
    [unitField]: north,
  });
  s = {
    creator: set.role,
    reader,
    north: northId,
    south: southMember.userId,
    deal: { id: dealId, name },
  };

  // Until the server has read the new roles and units of both.
  await expect
    .poll(
      async () => {
        const answer = await ok(admin, 'access.explain', { userId: s.north, typeId: DEAL });
        return {
          roles: answer.roles.map((r: { roleId: string }) => r.roleId).sort(),
          units: answer.total.variables.map((v: { size: number }) => v.size),
        };
      },
      { timeout: 35_000 },
    )
    .toEqual({ roles: [s.creator.id, s.reader.id].sort(), units: [1] });
  await expect
    .poll(
      async () => {
        const { members: seen } = await ok(admin, 'access.viewers', {
          typeId: DEAL,
          recordId: dealId,
        });
        return [s.north, s.south].map((id) => {
          const m = seen.find((x: { userId: string }) => x.userId === id);
          return [m.visible, m.roleIds];
        });
      },
      { timeout: 35_000 },
    )
    .toEqual([
      [true, [s.reader.id]],
      [false, []],
    ]);
});

test.afterAll(async () => {
  test.setTimeout(120_000);
  await putBack(undo);
});

const main = (page: Page) => page.getByRole('main');
const card = (page: Page, role: string) => main(page).locator(`[data-role="${role}"]`);

test('from the members page to what a person with two roles may see and do', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await signInAdmin(page);
  await page.goto(`http://${NORDIC}/settings/members`);
  await page
    .locator('[data-member="branch@nordic.test"]')
    .getByRole('link', { name: /^Check access of/ })
    .click();
  await expect(page).toHaveURL(new RegExp(`access-explain\\?member=${s.north}$`));

  const type = main(page).getByLabel('Record type');
  await type.selectOption({ label: 'Deals' });
  await expect(page).toHaveURL(new RegExp(`type=${DEAL}`));
  await expect(card(page, s.creator.id).getByRole('heading', { level: 2 })).toHaveText(
    s.creator.name,
  );
  await expect(card(page, s.reader.id).getByRole('heading', { level: 2 })).toHaveText(
    s.reader.name,
  );
  await expect(card(page, s.reader.id).locator('[data-action="read"]')).toContainText(
    "Unit is one of the person's units",
  );
  await expect(card(page, s.reader.id).locator('[data-slot="access-hidden"]')).toHaveText(
    'Budget: hidden by the tag Financial data',
  );
  await expect(
    main(page).locator('[data-slot="access-result"] [data-action="read"]'),
  ).toContainText('Only under a condition');
  await picture(page, 'check-access');

  // Another type is another address, and a reload keeps it.
  await type.selectOption({ label: 'Companies' });
  await expect(page).toHaveURL(new RegExp(`type=${COMPANY}`));
  await page.reload();
  await expect(main(page).getByLabel('Record type')).toHaveValue(COMPANY);
  await expect(card(page, s.reader.id)).toBeVisible();

  // About one record, by its address.
  await page.goto(
    `http://${NORDIC}/settings/access-explain?member=${s.north}&type=${DEAL}&record=${s.deal.id}`,
  );
  await expect(main(page).locator('[data-slot="access-record"]')).toHaveText(
    `Record: ${s.deal.name}`,
  );
  await expect(
    main(page).locator('[data-slot="access-result"] [data-action="read"] td').first(),
  ).toHaveText('Yes');
  // To create is no question about this record: the role that may only create gives it alone.
  await expect(
    main(page).locator('[data-slot="access-result"] [data-action="create"] td'),
  ).toHaveText(['Yes', s.creator.name]);
  await picture(page, 'check-access-record');

  // A person without the right: not found, nothing asked, and the server refuses as well.
  const sales = await (await browser.newContext()).newPage();
  try {
    await signIn(sales, 'sales@nordic.test', NORDIC);
    const asked: string[] = [];
    sales.on('request', (request) => {
      if (/\/api\/rpc\/(access\/|members\/list)/.test(request.url())) asked.push(request.url());
    });
    await sales.goto(`http://${NORDIC}/settings/access-explain?member=${s.north}`);
    await expect(sales.getByText('Page not found')).toBeVisible();
    expect(asked).toEqual([]);
    const refused = await call(sales, NORDIC, 'access.explain', { userId: s.north, typeId: DEAL });
    expect([refused.status, refused.data.code]).toEqual([403, 'FORBIDDEN']);
  } finally {
    await sales.context().close();
  }
});

test('who can see a deal, and one of them', async ({ page }) => {
  test.setTimeout(120_000);
  await signInAdmin(page);
  const list = `/settings/access-explain?type=${DEAL}&record=${s.deal.id}`;
  await page.goto(`http://${NORDIC}${list}`);
  await expect(main(page).getByRole('heading', { level: 1 })).toHaveText(
    'Who can see this record?',
  );
  const row = (id: string) => main(page).locator(`tr[data-viewer="${id}"]`);
  await expect(row(s.north)).toContainText('Can see it');
  await expect(row(s.north)).toContainText(s.reader.name);
  await expect(row(s.south)).toContainText('Cannot see it');
  await expect(main(page).locator(`[data-rule="${s.reader.id}"]`)).toContainText(
    "Unit is one of the person's units",
  );
  await picture(page, 'who-can-see');

  const link = row(s.north).getByRole('link');
  await link.focus();
  await link.press('Enter');
  await expect(page).toHaveURL(new RegExp(`member=${s.north}&type=${DEAL}&record=${s.deal.id}$`));
  await expect(card(page, s.reader.id).locator('[data-action="read"]')).toContainText(
    "Unit is one of the person's units",
  );
  await expect(card(page, s.reader.id).locator('[data-action="read"]')).toContainText('Read: Yes');
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${list.replace('?', '\\?')}$`));
  await expect(row(s.north).getByRole('link')).toBeFocused();
});

test('the button on a record: for an admin, and for nobody else', async ({ page, browser }) => {
  test.setTimeout(120_000);
  /** The deal in the drawer, as a click in the list of deals opens it. */
  const openDeal = async (p: Page) => {
    await p.goto(`http://${NORDIC}/p/${DEAL_LIST}`);
    await main(p)
      .locator('tbody tr')
      .filter({ hasText: s.deal.name })
      .getByText(s.deal.name)
      .click();
    const detail = p.getByRole('dialog').locator('[data-slot="detail-block"]');
    await expect(detail).toContainText(s.deal.name);
    return detail;
  };
  await signInAdmin(page);
  const detail = await openDeal(page);
  const button = detail.getByRole('button', { name: 'Who can see this?' });
  await expect(button).toBeVisible();
  await picture(page, 'record-button', { show: button });
  await button.click();
  await expect(page).toHaveURL(
    new RegExp(`/settings/access-explain\\?type=${DEAL}&record=${s.deal.id}$`),
  );
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(main(page).getByRole('heading', { level: 1 })).toHaveText(
    'Who can see this record?',
  );
  await expect(main(page).locator(`tr[data-viewer="${s.north}"]`)).toContainText('Can see it');
  // Back: the record is open again, over its list.
  await page.goBack();
  await expect(button).toBeVisible();

  // The same record for a member who may read it: no button, and no word of it.
  const viewer = await (await browser.newContext()).newPage();
  try {
    await signIn(viewer, 'viewer@nordic.test', NORDIC);
    await openDeal(viewer);
    await expect(viewer.getByText('Who can see this?')).toHaveCount(0);
  } finally {
    await viewer.context().close();
  }
});
