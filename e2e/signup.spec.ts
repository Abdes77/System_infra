// Signup end to end against the Stripe stand-in: a visitor at the shared address signs in with
// an emailed code, names the company and the subdomain, pays on the fake Checkout page and lands
// in the new CRM on its own hostname. A failed payment returns to the signup with a message.
// The first test prints one `K5_RESULT {...}` line that `pnpm kpi:k5` reads: the seconds from the
// start of the signup to the dashboard, and from the click on "Pay" to the first answer of
// `signup.status` that offers the hand-off (the provisioning).
import { expect, type Page, test } from '@playwright/test';
import { expectToday, tenantHost, unique } from './helpers';
import { emailedCode } from './ui';

const APP = 'app.localhost:3000';

/** Signs in on the signup page: email, then the emailed code; ends on the company step. */
async function signInOnSignup(page: Page, email: string): Promise<void> {
  await page.goto(`http://${APP}/signup`);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code', exact: true }).click();
  await page.getByLabel('Code').fill(await emailedCode(email, 0));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
}

async function fillCompany(page: Page, company: string, subdomain: string): Promise<void> {
  await page.getByLabel('Workspace name').fill(company);
  await page.getByLabel('Subdomain').fill(subdomain);
}

test('a visitor signs up, pays and arrives in a working CRM', async ({ page }) => {
  test.setTimeout(90_000);
  const email = `${unique('signup')}@signup.test`;
  const company = unique('Company');
  const subdomain = unique('co');
  const host = tenantHost(subdomain);

  let provisionedAt: number | null = null;
  page.on('response', async (response) => {
    if (provisionedAt !== null || !response.url().includes('/api/rpc/signup/status')) return;
    const body = await response.json().catch(() => null);
    if (body?.json?.handoffUrl) provisionedAt = Date.now();
  });

  const startedAt = Date.now();
  await signInOnSignup(page, email);

  // The subdomain is checked while typing.
  await fillCompany(page, company, 'App');
  await expect(page.getByText('That subdomain is reserved')).toBeVisible();
  await page.getByLabel('Subdomain').fill('x');
  await expect(page.getByText('Use 3 to 40 letters')).toBeVisible();
  await page.getByLabel('Subdomain').fill(subdomain);
  await expect(page.getByText(`Your workspace will open at ${subdomain}.`)).toBeVisible();
  await page.getByLabel('Seats').fill('3');
  await page.getByRole('button', { name: 'Continue to payment' }).click();

  // The fake Checkout page of tools/stripe-mock.
  await expect(page.getByRole('button', { name: 'Pay', exact: true })).toBeVisible();
  await expect(page.locator('[data-slot="tax"]')).toBeVisible();
  const paidAt = Date.now();
  await page.getByRole('button', { name: 'Pay', exact: true }).click();

  // Back on the shared address, then into the new workspace.
  await expect(page).toHaveURL(new RegExp(`^http://${subdomain}\\.ws\\.localhost:3000/`), {
    timeout: 45_000,
  });
  await expectToday(page, host, company);
  const dashboard = page.getByRole('link', { name: 'Dashboard' });
  await expect(dashboard).toBeVisible();
  await dashboard.click();
  await expect(page.locator('[data-slot="figure-block"]').first()).toBeVisible();
  const finishedAt = Date.now();

  const me = await page.evaluate(async () => {
    const res = await fetch('/api/rpc/me/get', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ json: {} }),
    });
    return (await res.json()).json;
  });
  expect(me.tenant.subdomain).toBe(subdomain);
  expect(me.user.email).toBe(email);
  expect(page.url()).toContain(host);

  const signupMs = finishedAt - startedAt;
  const provisionMs = (provisionedAt ?? finishedAt) - paidAt;
  console.log(`K5_RESULT ${JSON.stringify({ signupMs, provisionMs })}`);
});

test('a failed payment returns to the signup with a message', async ({ page }) => {
  test.setTimeout(60_000);
  const email = `${unique('signup')}@signup.test`;
  const subdomain = unique('co');
  await signInOnSignup(page, email);
  await fillCompany(page, unique('Company'), subdomain);
  await page.getByRole('button', { name: 'Continue to payment' }).click();

  await page.getByRole('button', { name: 'Fail' }).click();
  await expect(page).toHaveURL(`http://${APP}/signup?cancelled=1`);
  await expect(page.getByRole('alert')).toContainText('The payment did not go through');
  // Still signed in: the company step is shown again, and no workspace exists yet.
  await expect(page.getByLabel('Workspace name')).toBeVisible();
});

test('a subdomain that is already taken is refused', async ({ page }) => {
  test.setTimeout(60_000);
  await signInOnSignup(page, `${unique('signup')}@signup.test`);
  await fillCompany(page, unique('Company'), 'acme');
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await expect(page.getByRole('alert')).toContainText('already taken');
});

test('the signup pages do not exist on a workspace address', async ({ page }) => {
  await page.goto(`http://${tenantHost('acme')}/signup`);
  await expect(page.getByText('Page not found')).toBeVisible();
});
