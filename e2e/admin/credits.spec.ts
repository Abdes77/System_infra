// Service credits in the admin app (T11CS05, Q11.36): the owner makes two tenants, each with a
// customer of the Stripe stand-in and a paid invoice in October 2026, types 99.5 % for that month,
// computes (both tenants get 10 %), waives the second credit with a reason, and applies after
// confirming. The first credit is then applied and the stand-in lists one balance transaction of
// minus that credit for the first customer and none for the second. Support, signed in in a
// browser context of its own, sees the month and its rows and no button that writes. The test makes
// its own tenants and uses a month no other test touches.
import { expect, type Page, test } from '@playwright/test';
import { setStripeCustomer } from '../db';
import { call, unique } from '../helpers';
import { ADMIN, signInStaff } from './helpers';

const MOCK = 'http://127.0.0.1:12111';
const KEY = 'Bearer sk_test_erp_local_stripe_mock';
const MONTH = '2026-10';

type Made = { id: string; name: string; customer: string };

async function mock(
  path: string,
  body: Record<string, unknown>,
  form = false,
): Promise<{ id: string }> {
  const res = await fetch(`${MOCK}${path}`, {
    method: 'POST',
    headers: {
      authorization: KEY,
      'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json',
    },
    body: form
      ? new URLSearchParams(body as Record<string, string>).toString()
      : JSON.stringify(body),
  });
  expect(res.status, path).toBe(200);
  return (await res.json()) as { id: string };
}

/** A tenant of the staff API with a stand-in customer and a paid invoice of October 2026. */
async function makeTenant(page: Page, label: string, feeMinor: number): Promise<Made> {
  const subdomain = unique(label);
  const name = `Credits ${subdomain}`;
  const made = await call(page, ADMIN, 'tenants.create', {
    name,
    subdomain,
    ownerEmail: `${unique('owner')}@example.test`,
    planKey: 'standard',
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  const customer = (await mock('/v1/customers', { email: `${subdomain}@example.test` }, true)).id;
  await setStripeCustomer(made.data.id, customer);
  await mock('/mock/invoices', {
    customer,
    currency: 'eur',
    amount_excluding_tax: feeMinor,
    status: 'paid',
    created: Math.floor(Date.UTC(2026, 9, 15, 12) / 1000),
  });
  return { id: made.data.id, name, customer };
}

/** The row of a tenant on the month page, asking for more rows until it is on screen. */
async function rowOf(page: Page, name: string) {
  const row = page.getByRole('row').filter({ hasText: name });
  await expect(async () => {
    const more = page.getByRole('button', { name: 'Load more' });
    if (!(await row.isVisible()) && (await more.isVisible()) && (await more.isEnabled())) {
      await more.click();
    }
    await expect(row).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  return row;
}

async function balanceOf(customer: string): Promise<{ amount: number }[]> {
  const res = await fetch(`${MOCK}/v1/customers/${customer}/balance_transactions?limit=100`, {
    headers: { authorization: KEY },
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: { amount: number }[] }).data;
}

test('the owner computes, waives and applies a month; support only reads', async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  await signInStaff(page, 'owner');
  const first = await makeTenant(page, 'cr1', 10_000);
  const second = await makeTenant(page, 'cr2', 25_000);

  // --- Type the figure of the month.
  await page.goto(`http://${ADMIN}/credits`);
  await expect(page.getByRole('heading', { name: 'Service credits', level: 1 })).toBeVisible();
  await page.getByLabel('Month (YYYY-MM)').fill(MONTH);
  await page.getByLabel('Availability (%)').fill('99.5');
  await page.getByLabel('Note').fill('Typed by the browser test');
  await page.getByRole('button', { name: 'Save figure' }).click();
  await expect(page.getByText(`The figure of ${MONTH} is saved.`)).toBeVisible();
  const monthRow = page.locator(`tr[data-month="${MONTH}"]`);
  await expect(monthRow).toContainText('99.5 %');
  await expect(monthRow).toContainText('Typed');
  await monthRow.getByRole('link', { name: MONTH }).click();
  await expect(page).toHaveURL(new RegExp(`/credits/${MONTH}$`));

  // --- Compute: both tenants at 10 % of their fee.
  await page.getByRole('button', { name: 'Compute credits' }).click();
  await expect(page.getByText('Computing finished.')).toBeVisible();
  const firstRow = await rowOf(page, first.name);
  const secondRow = await rowOf(page, second.name);
  await expect(firstRow).toContainText('€100.00');
  await expect(firstRow).toContainText('10 %');
  await expect(firstRow).toContainText('€10.00');
  await expect(firstRow).toContainText('Computed');
  await expect(secondRow).toContainText('€250.00');
  await expect(secondRow).toContainText('10 %');
  await expect(secondRow).toContainText('€25.00');
  await expect(secondRow).toContainText('Computed');

  // --- Waive the second with a reason.
  await secondRow.getByRole('button', { name: `Waive ${second.name}` }).click();
  const waiveDialog = page.getByRole('dialog');
  await waiveDialog.getByLabel('Reason').fill('Goodwill, handled by hand');
  await waiveDialog.getByRole('button', { name: 'Waive credit' }).click();
  await expect(waiveDialog).toBeHidden();
  await expect(secondRow).toContainText('Waived');
  await expect(secondRow).toContainText('Goodwill, handled by hand');

  // --- Apply after confirming.
  await page.getByRole('button', { name: 'Apply credits' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.getByText('Applying finished: 1 credited.')).toBeVisible();
  await expect(firstRow).toContainText('Applied');
  await expect(secondRow).toContainText('Waived');

  // --- The stand-in holds one balance transaction of minus the first credit, none for the second.
  expect((await balanceOf(first.customer)).map((b) => b.amount)).toEqual([-1_000]);
  expect(await balanceOf(second.customer)).toEqual([]);

  // --- Support sees the month and its rows, and no button that writes.
  const supportContext = await browser.newContext();
  try {
    const support = await supportContext.newPage();
    await signInStaff(support, 'support');
    await support.goto(`http://${ADMIN}/credits/${MONTH}`);
    await expect(support.getByRole('link', { name: 'Service credits' })).toBeVisible();
    await expect(
      support.getByRole('heading', { name: `Service credits of ${MONTH}` }),
    ).toBeVisible();
    await expect(await rowOf(support, first.name)).toContainText('Applied');
    await expect(await rowOf(support, second.name)).toContainText('Waived');
    for (const name of [/Compute/, /Apply/, /Hold/, /Release/, /Waive/]) {
      await expect(support.getByRole('button', { name })).toHaveCount(0);
    }
    await support.goto(`http://${ADMIN}/credits`);
    await expect(support.locator(`tr[data-month="${MONTH}"]`)).toBeVisible();
    await expect(support.getByRole('button', { name: 'Save figure' })).toHaveCount(0);
    await expect(support.getByRole('button', { name: 'Save schedule' })).toHaveCount(0);
    await expect(support.getByRole('heading', { name: 'Schedule' })).toBeVisible();
  } finally {
    await supportContext.close();
  }
});
