// The staff pages of the automations (TSI1S10c): the owner opens them from the menu, writes a
// version of `knowledge.extract` (a text with a link is refused at its field first), sees what
// differs, puts an earlier version back with a reason and switches all automations to the version
// of the code and back. Support has no entry in the menu and no access by the address. The test
// leaves the switches off and the version in use as it found it: other spec files share the database.
import { expect, type Page, test } from '@playwright/test';
import { registerKnowledgeExtract } from '../db';
import { call, unique } from '../helpers';
import { ADMIN, signInStaff } from './helpers';

const KEY = 'knowledge.extract';
const NAME = 'Facts from websites';

test.use({ viewport: { width: 1600, height: 1000 } });

/** Switches for all off and the version `number` in use again, through the staff API. */
async function restore(page: Page, number: number): Promise<void> {
  const { data: list } = await call(page, ADMIN, 'automations.list');
  if (list.all.base || list.all.freeze) {
    const off = { scope: 'all', base: false, freeze: false, rev: list.all.rev };
    expect((await call(page, ADMIN, 'automations.switch', off)).status).toBe(200);
  }
  const { data } = await call(page, ADMIN, 'automations.get', { key: KEY });
  if (data.inUse.number === number) return;
  const back = { key: KEY, number, rev: data.rev, reason: 'End of the browser test' };
  expect((await call(page, ADMIN, 'automations.putBack', back)).status).toBe(200);
}

test('the owner writes, compares, puts back and switches; support has no access', async ({
  page,
  browser,
}) => {
  await registerKnowledgeExtract();
  await signInStaff(page, 'owner');
  const { data: found } = await call(page, ADMIN, 'automations.get', { key: KEY });
  const before: number = found.inUse.number;
  const reason = `The shorter wording reads better (${unique('journey')})`;
  try {
    await page.goto(`http://${ADMIN}/tenants`);
    await page.getByRole('link', { name: 'Automations', exact: true }).click();
    const row = page.locator(`[data-automation="${KEY}"]`);
    await expect(row).toContainText('Version 1');
    await expect(row).toContainText('from the code');
    await row.getByRole('link', { name: NAME }).click();

    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toHaveText(`${NAME} · Version 1`);
    await page.getByRole('button', { name: 'Write a version' }).click();
    const drawer = page.getByRole('dialog');
    const wording = drawer.getByRole('textbox', { name: 'How to word a fact' });
    await wording.fill('give the title and link to https://example.test/facts');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(wording).toHaveAttribute('aria-invalid', 'true');
    await expect(wording).toHaveAccessibleDescription(/A link is not allowed here\./);
    await expect(wording).toBeFocused();
    const changed = `give a title and one plain sentence, ${unique('wording').replace(/\W|\d/g, '')}`;
    await wording.fill(changed);
    await drawer.getByRole('button', { name: 'Save' }).click();
    const said = page.locator('[data-slot="page-said"]');
    await expect(said).toHaveText(/^Version \d+ is written\. It is not in use\.$/);
    const written = Number(/\d+/.exec((await said.textContent()) ?? '')?.[0]);

    await page.locator('[data-slot="written"]').getByRole('link').click();
    await expect(title).toHaveText(`${NAME} · Version ${written}`);
    const differs = page.locator('[data-change="wording"]');
    await expect(differs.locator('[data-side="before"]')).toContainText(
      'one to three plain sentences',
    );
    await expect(differs.locator('[data-side="after"]')).toContainText(changed);

    await page.locator('tr[data-version="2"]').getByRole('link').click();
    await expect(title).toHaveText(`${NAME} · Version 2`);
    await expect(page.locator('[data-slot="version-about"]')).toContainText('Used before');
    await page.getByRole('button', { name: 'Put this version back' }).click();
    const question = page.getByRole('dialog');
    await question.getByRole('textbox', { name: /Reason/ }).fill(reason);
    await question.getByRole('button', { name: 'Put it back' }).click();
    await expect(said).toHaveText('Version 2 is put back. It holds from the next run on.');

    await page
      .locator('[data-slot="staff-page"]')
      .getByRole('link', { name: 'All automations' })
      .click();
    await expect(row.getByRole('cell').nth(1)).toContainText('Version 2');
    await expect(row.getByRole('cell').nth(2)).toContainText('Version 1');
    await expect(row).toContainText('An earlier version was put back.');
    const events = page.locator('[data-slot="automation-events"]');
    await expect(events.locator('[data-event="put_back"]').first()).toContainText(reason);
    await expect(events.locator('[data-event="written"]').first()).toBeVisible();

    const base = page
      .locator('[data-slot="all-switches"]')
      .getByRole('switch', { name: 'Use the version of the code' });
    const above = page.getByText('Switched for all automations: every run uses the version');
    await base.click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Use the version of the code' })
      .click();
    await expect(above).toBeVisible();
    await expect(base).toBeChecked();
    await expect(row).toContainText("On the code's version");
    await base.click();
    await expect(above).toBeHidden();
    await expect(base).not.toBeChecked();
  } finally {
    await restore(page, before);
  }

  const other = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const support = await other.newPage();
  await signInStaff(support, 'support');
  await support.goto(`http://${ADMIN}/automations`);
  await expect(support.locator('[data-slot="not-allowed"]')).toBeVisible();
  await expect(support.getByRole('link', { name: 'Tenants', exact: true })).toBeVisible();
  await expect(support.getByRole('link', { name: 'Automations', exact: true })).toHaveCount(0);
  await expect(support.locator('[data-automation]')).toHaveCount(0);
  await support.goto(`http://${ADMIN}/automations/${KEY}/1`);
  await expect(support.locator('[data-slot="not-allowed"]')).toBeVisible();
  await expect(support.locator('[data-slot="version-parts"]')).toHaveCount(0);
  await other.close();
});
