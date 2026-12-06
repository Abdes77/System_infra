// Non-payment end to end: a workspace signs up, a renewal fails in the Stripe stand-in, the
// billing contact is warned, fifteen days later (the stored start moved back by a helper that
// connects as erp_migrator) the workspace is locked down to the payment page, and a paid invoice
// opens it again without a reload.
import { expect, test } from '@playwright/test';
import { movePastDueBack, subscriptionIdOf } from './db';
import { call, unique } from './helpers';
import { emailedCode } from './ui';

const APP = 'app.localhost:3000';
const MOCK = 'http://127.0.0.1:12111';

async function invoice(subscriptionId: string, outcome: 'failed' | 'paid'): Promise<void> {
  const res = await fetch(`${MOCK}/mock/subscriptions/${subscriptionId}/invoice`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ outcome }),
  });
  expect(res.status).toBe(200);
}

test('a failed payment warns the contact, locks after the grace period and pays back', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const email = `${unique('billing')}@nonpayment.test`;
  const company = unique('Company');
  const subdomain = unique('np');
  const host = `${subdomain}.localhost:3000`;

  // A new workspace, paid in the stand-in; its owner is the billing contact.
  await page.goto(`http://${APP}/signup`);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code').fill(await emailedCode(email, 0));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Workspace name').fill(company);
  await page.getByLabel('Subdomain').fill(subdomain);
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await page.getByRole('button', { name: 'Pay' }).click();
  await expect(page.getByRole('heading', { name: `Welcome to ${company}` })).toBeVisible({
    timeout: 45_000,
  });
  await expect(page.locator('[data-slot="billing-alert"]')).toHaveCount(0);

  // A renewal fails: the contact sees the alert with the days left, and dismisses it.
  const subscription = await subscriptionIdOf(subdomain);
  await invoice(subscription, 'failed');
  await page.reload();
  const alert = page.locator('[data-slot="billing-alert"]');
  await expect(alert).toContainText('Your last payment failed');
  await expect(alert).toContainText('within 14 days');
  await alert.getByRole('button', { name: 'Dismiss' }).click();
  await expect(alert).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: `Welcome to ${company}` })).toBeVisible();
  await expect(alert).toHaveCount(0);
  expect((await call(page, host, 'me.get')).data.locked).toBe(false);

  // The alert's link leads to the billing page, which shows the state and the portal button.
  await page.goto(`http://${host}/billing`);
  await expect(page.getByRole('heading', { name: 'Billing' })).toBeVisible();
  await expect(page.locator('[data-slot="billing-state"]')).toContainText('overdue since');
  await expect(page.getByRole('button', { name: 'Open the payment page' })).toBeVisible();

  // Fifteen days later: the server notices within its cache time (30 s).
  await movePastDueBack(subdomain, 15);
  await expect
    .poll(async () => (await call(page, host, 'me.get')).data.locked, {
      timeout: 40_000,
      intervals: [1_000, 2_000],
    })
    .toBe(true);
  expect((await call(page, host, 'config.resolved')).status).toBe(402);
  expect((await call(page, host, 'billing.status')).status).toBe(200);

  // Every route leads to the payment page; the contact has the button to the portal.
  await page.goto(`http://${host}/`);
  await expect(page).toHaveURL(`http://${host}/billing`);
  await expect(page.locator('[data-slot="billing-state"]')).toContainText(
    'This workspace is locked',
  );
  await page.goto(`http://${host}/settings/members`);
  await expect(page).toHaveURL(`http://${host}/billing`);
  await expect(page.getByRole('link', { name: 'Dashboard' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Open the payment page' }).click();
  await expect(page).toHaveURL(/\/portal\//);
  await page.goto(`http://${host}/billing`);
  await expect(page.locator('[data-slot="billing-state"]')).toContainText(
    'This workspace is locked',
  );

  // Paying opens the workspace again, on the page the contact is looking at.
  await invoice(subscription, 'paid');
  await expect(page.getByRole('heading', { name: `Welcome to ${company}` })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByRole('link', { name: 'Dashboard' })).toBeVisible();
  const me = await call(page, host, 'me.get');
  expect(me.data.locked).toBe(false);
  expect(me.data.billingAlert).toBeNull();
});
