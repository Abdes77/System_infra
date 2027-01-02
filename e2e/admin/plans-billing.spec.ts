// The staff pages for billing policies, the limits report, a customer's plan and billing and the running
// trials, as one journey of the owner (autobuild/archive/TUI08, section 8): one sign-in and one load, then from page
// to page by the menu and by links, with one real action per page. The plans, trial offers and
// setting presets are `plans-offers.spec.ts`: two files, because the time limit counts a whole file;
// neither needs what the other made. Every page is scanned at both widths and in both languages with
// its drawer closed; one open drawer is scanned for the pages of both files, and the place of a
// dialog in the window right to left is read at one question. States, refusals and what a value does
// are proven in the component tests (apps/admin/test). Each part prints its seconds, because the
// file has a budget. What it makes has a `unique()` name; a billing policy cannot be deleted and
// stays, used by no plan.
import { expect, type Page, test } from '@playwright/test';
import postgres from 'postgres';
import { api, bodyOf, unique, untilAnswered } from '../helpers';
import {
  expectGone,
  expectInWindowRtl,
  expectSeen,
  openByMenu,
  part,
  scanEverywhere,
  scanOpen,
  sizePhone,
} from '../plan-pages';
import { ADMIN, signInStaff } from './helpers';

test.use({ viewport: { width: 1600, height: 1000 } });

type Workspace = { id: string; name: string };

/**
 * A workspace on the standard plan whose trial without a card ends in five days and which ran 1,234
 * times into its limit of records today. It is made from Node with the cookies of the signed-in
 * owner, so that the browser can go on meanwhile. No route writes the two rows: they are written as
 * `erp_migrator`, as `overdueFor` of `overrides.spec.ts` does.
 */
async function makeWorkspace(page: Page): Promise<Workspace> {
  const cookies = await page.context().cookies();
  const subdomain = unique('trial');
  const name = `Company ${subdomain}`;
  const json = {
    name,
    subdomain,
    ownerEmail: `${unique('owner')}@example.test`,
    planKey: 'standard',
  };
  const made = await untilAnswered(async (headers) => {
    const res = await api(ADMIN, '/api/rpc/tenants/create', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; '),
        ...headers,
      },
      body: JSON.stringify({ json }),
    });
    return { status: res.status, body: await bodyOf(res) };
  });
  if (made.status !== 200) {
    throw new Error(`tenants.create answered ${made.status}: ${JSON.stringify(made.body)}`);
  }
  const { id } = (made.body as { json: { id: string } }).json;
  const url = process.env.MIGRATOR_PLATFORM_DATABASE_URL;
  if (!url) throw new Error('MIGRATOR_PLATFORM_DATABASE_URL is not set');
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql`
      insert into platform.tenant_billing (tenant_id, trial_ends_at)
      values (${id}::uuid, now() + interval '5 days')
      on conflict (tenant_id) do update set trial_ends_at = excluded.trial_ends_at`;
    await sql`
      insert into platform.usage_daily (tenant_id, day, metric, value)
      values (${id}::uuid, (now() at time zone 'utc')::date, 'over.records.count', 1234)`;
  } finally {
    await sql.end({ timeout: 5 });
  }
  return { id, name };
}

test('the owner works billing policies, the limits report and a trial', async ({ page }) => {
  test.setTimeout(120_000);

  await part(page, 'sign-in', () => signInStaff(page, 'owner'));
  const making = makeWorkspace(page);
  // A failure is thrown where the workspace is needed; until then nothing else listens to it.
  making.catch(() => undefined);

  await part(page, 'billing policies', async () => {
    const key = unique('policy');
    const name = `Patient ${key}`;
    await page.goto(`http://${ADMIN}/billing-policies`);
    await expectSeen(page.locator('[data-policy="default"]'));
    await scanEverywhere(page, 'billing policies');
    await page.getByRole('button', { name: 'New policy' }).click();
    const drawer = page.getByRole('dialog', { name: 'New policy' });
    await drawer.getByLabel('Name').fill(name);
    await drawer.getByLabel('Key').fill(key);
    await drawer.getByLabel('Reminders after a failed payment').fill('10, 2, 5');
    await scanOpen(page, 'billing policy drawer');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expectSeen(page.getByText(`The billing policy ${name} is saved.`));
    await expect(page.locator(`[data-policy="${key}"]`)).toContainText('2, 5, 10');
  });

  const workspace = await making;

  // Before the customer's page, which its link opens: the same pages with one load less.
  await part(page, 'limits report', async () => {
    await openByMenu(page, 'Limits');
    const row = page.locator('[data-limit="records.count"]').filter({ hasText: workspace.name });
    await expect(row).toContainText('1,234');
    await scanEverywhere(page, 'limits report');
    await row.getByRole('link', { name: workspace.name }).click();
    await expect(page).toHaveURL(`http://${ADMIN}/tenants/${workspace.id}?tab=plan`);
    await expectSeen(page.locator('[data-slot="plan-tab"]'));
  });

  await part(page, 'customer', async () => {
    await sizePhone(page, 'plan tab of a customer');
    await page.getByRole('tab', { name: 'Billing', exact: true }).click();
    await expect(page.locator('[data-slot="billing-state"]')).toHaveText('Trial');
    const end = page.locator('[data-slot="billing-trial-ends"]');
    const before = await end.innerText();
    await page.getByRole('button', { name: 'Extend the trial', exact: true }).click();
    const question = page.getByRole('dialog', {
      name: `Extend the trial of ${workspace.name}`,
    });
    // The dialog opens empty: how long is always typed.
    await question
      .getByRole('textbox', { name: 'Days to add to the trial', exact: true })
      .fill('7');
    const reason = `Asked for by ${workspace.name}`;
    await question.getByRole('textbox', { name: 'Reason', exact: true }).fill(reason);
    await sizePhone(page, 'extend dialog');
    await expectInWindowRtl(page, 'extend dialog');
    await question.getByRole('button', { name: 'Extend the trial', exact: true }).click();
    await expectGone(question);
    await expect(page.locator('[data-slot="billing-said"]')).toHaveText('Saved.');
    await expect(page.locator('[data-slot="billing-last-change"]')).toContainText(reason);
    await expect(end).not.toHaveText(before);
    await scanEverywhere(page, 'billing tab of a customer');
  });

  await part(page, 'running trials', async () => {
    await openByMenu(page, 'Trials');
    await page.getByRole('button', { name: 'Running trials', exact: true }).click();
    const row = page.locator('[data-trial]').filter({ hasText: workspace.name });
    // The five days it had and the seven that were added.
    await expect(row).toContainText('12 days left');
    await scanEverywhere(page, 'running trials');
    await row.getByRole('link', { name: workspace.name }).click();
    await expect(page).toHaveURL(new RegExp(`/tenants/${workspace.id}`));
  });
});
