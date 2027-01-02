// Non-payment end to end: a workspace signs up, a renewal fails in the Stripe stand-in, the
// billing contact is warned, fifteen days later (the stored start moved back by a helper that
// connects as erp_migrator) the workspace is read-only (everyone sees the banner, a refused change
// shows a toast), past day 30 it is locked down to the payment page, and a paid invoice opens it
// again without a reload. The same customer then ends the subscription, takes that back, ends it
// again and works on until the last day; the end comes in the stand-in, everybody is shut out, and
// who pays buys anew and finds what was there (track TUI26, walk 1).
import { type Browser, expect, type Page, test } from '@playwright/test';
import { movePastDueBack, subscriptionIdOf } from './db';
import { browserFetch, call, expectToday, signIn, tenantHost, unique } from './helpers';
import { emailedCode } from './ui';

const APP = 'app.localhost:3000';
const MOCK = 'http://127.0.0.1:12111';

/** A renewal of the subscription in the stand-in; answers the id of its invoice. */
async function invoice(subscriptionId: string, outcome: 'failed' | 'paid'): Promise<string> {
  const res = await fetch(`${MOCK}/mock/subscriptions/${subscriptionId}/invoice`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ outcome }),
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { id: string }).id;
}

/** The customer pays an invoice that failed (a later paid renewal would leave it open, as at Stripe). */
async function pay(invoiceId: string): Promise<void> {
  const res = await fetch(`${MOCK}/mock/invoices/${invoiceId}/pay`, { method: 'POST' });
  expect(res.status).toBe(200);
}

/** What only time does to a subscription in the stand-in; the server hears of it by the event. */
async function timePasses(
  subscriptionId: string,
  to: 'last-day' | 'period-end',
  body = {},
): Promise<void> {
  const res = await fetch(`${MOCK}/mock/subscriptions/${subscriptionId}/${to}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(200);
}

/** A second member of the workspace, invited by the person of `page`, on a page of their own. */
async function secondMember(browser: Browser, page: Page, host: string): Promise<Page> {
  const email = `${unique('member')}@nonpayment.test`;
  const { members } = (await call(page, host, 'members.list')).data;
  const invited = await call(page, host, 'members.invite', { email, roleIds: members[0].roleIds });
  expect(invited.status).toBe(200);
  const other = await (await browser.newContext()).newPage();
  await signIn(other, email, host);
  const accepted = await browserFetch(other, host, '/api/auth/organization/accept-invitation', {
    invitationId: invited.data.id,
  });
  expect(accepted.status).toBe(200);
  return other;
}

/** A new workspace, paid in the stand-in, whose owner (the billing contact) is signed in. */
async function newWorkspace(page: Page) {
  const email = `${unique('billing')}@nonpayment.test`;
  const company = unique('Company');
  const subdomain = unique('np');
  await page.goto(`http://${APP}/signup`);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code', exact: true }).click();
  await page.getByLabel('Code').fill(await emailedCode(email, 0));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Workspace name').fill(company);
  await page.getByLabel('Subdomain').fill(subdomain);
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await page.getByRole('button', { name: 'Pay' }).click();
  await expectToday(page, tenantHost(subdomain), company, 45_000);
  return { email, company, subdomain, host: tenantHost(subdomain) };
}

/** Waits until the server (its tenant state is cached for 30 s) reports `stage`. */
async function waitForStage(page: Page, host: string, stage: string): Promise<void> {
  await expect
    .poll(async () => (await call(page, host, 'me.get')).data.stage, {
      timeout: 40_000,
      intervals: [1_000, 2_000],
    })
    .toBe(stage);
}

type Config = {
  pages: { id: string; key: string }[];
  recordTypes: { id: string; key: string; fields: { id: string; key: string }[] }[];
};

/** A company made through the API while the workspace is still writable. */
async function makeCompany(page: Page, host: string, name: string) {
  const config = (await call(page, host, 'config.resolved')).data.config as Config;
  const company = config.recordTypes.find((t) => t.key === 'company');
  const nameField = company?.fields.find((f) => f.key === 'name');
  const made = await call(page, host, 'records.create', {
    typeId: company?.id,
    values: { [nameField?.id ?? '']: name },
  });
  expect(made.status).toBe(200);
  const pageUrl = (key: string, query = '') =>
    `http://${host}/p/${config.pages.find((p) => p.key === key)?.id}${query}`;
  return { config, typeId: company?.id, recordId: made.data.id as string, pageUrl };
}

/** Walk 1 of TUI26, by the billing contact who is signed in on `page`: nothing is owed any more. */
async function cancelsAndBuysAgain({
  browser,
  page,
  host,
  subscription,
}: {
  browser: Browser;
  page: Page;
  host: string;
  subscription: string;
}): Promise<void> {
  const other = await secondMember(browser, page, host);
  const day = (iso: string) =>
    new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(iso));
  const status = async () => (await call(page, host, 'billing.status')).data;
  const paidUntil = day((await status()).cancelEndsAt);
  const dialog = page.getByRole('dialog');
  /** Through the dialog, which names the day and the 90 days before anything is asked for. */
  const cancel = async () => {
    await page.goto(`http://${host}/billing`);
    await page.getByRole('button', { name: 'End subscription' }).click();
    await expect(dialog.locator('[data-point="day"]')).toContainText(paidUntil);
    await expect(dialog.locator('[data-point="access"]')).toContainText('nobody can use');
    await expect(dialog.locator('[data-point="data"]')).toContainText('is kept until');
    await dialog.getByRole('button', { name: `End the subscription on ${paidUntil}` }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('[data-slot="billing-state"]')).toContainText(
      `The subscription is cancelled. It ends on ${paidUntil}`,
    );
  };

  // Cancelled: the shell names the day, there the cancellation is taken back by one press, and the
  // subscription is what it was. Who does not pay is not told so long before.
  await cancel();
  await page.goto(`http://${host}/`);
  const banner = page.locator('[data-slot="ending-banner"]');
  await expect(banner).toContainText(`It ends on ${paidUntil}.`);
  expect((await call(other, host, 'me.get')).data.subscriptionEndsAt).toBeUndefined();
  await banner.getByRole('button', { name: 'Keep the subscription' }).click();
  await expect(banner).toContainText('The cancellation is taken back.');
  const kept = await status();
  expect(kept).toMatchObject({ subscribed: true, pastDueSince: null });
  expect([kept.endsAt, day(kept.cancelEndsAt)]).toEqual([undefined, paidUntil]);

  // Cancelled again. On the last day, an hour before the end, everybody is told and works on.
  await cancel();
  await timePasses(subscription, 'last-day', { seconds: 3_600 });
  const told = (await call(other, host, 'me.get')).data;
  expect(told).toMatchObject({ locked: false, stage: 'ok' });
  expect(new Date(told.subscriptionEndsAt).getTime() - Date.now()).toBeLessThan(3_600_000);
  const name = unique('Kept');
  const made = await makeCompany(page, host, name);
  await other.goto(`http://${host}/`);
  await expect(other.locator('[data-slot="ending-banner"]')).toContainText('It ends on');

  // The end comes: no read-only time, every member is shut out at once, and who pays can pay.
  await timePasses(subscription, 'period-end');
  for (const member of [page, other]) {
    expect((await call(member, host, 'me.get')).data).toMatchObject({ locked: true });
    expect((await call(member, host, 'config.resolved')).status).toBe(402);
    await member.goto(`http://${host}/`);
    await expect(member).toHaveURL(`http://${host}/billing`);
    const state = member.locator('[data-slot="billing-state"]');
    await expect(state).toContainText('The subscription ended on');
  }
  await expect(other.getByRole('button', { name: 'Add payment' })).toHaveCount(0);

  // Bought again: open at once, for everybody, with the company of the last day in it.
  await page.getByRole('button', { name: 'Add payment' }).click();
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await expect(page).toHaveURL(/\/checkout\//);
  await page.getByRole('button', { name: 'Pay' }).click();
  await expect(page.locator('[data-slot="billing-state"]')).toContainText('paid up');
  await expect(page.getByRole('link', { name: 'Dashboard' })).toBeVisible();
  await page.goto(made.pageUrl('company_detail', `?item=${made.recordId}`));
  await expect(page.locator('[data-slot="detail-block"]').first()).toContainText(name);
  await expect(page.locator('[data-slot="ending-banner"]')).toHaveCount(0);
  expect((await call(other, host, 'me.get')).data).toMatchObject({ locked: false });
  await other.context().close();
}

test('a failed payment warns the contact, locks after the grace period and pays back', async ({
  browser,
  page,
}) => {
  test.setTimeout(180_000);
  const email = `${unique('billing')}@nonpayment.test`;
  const company = unique('Company');
  const subdomain = unique('np');
  const host = tenantHost(subdomain);

  // A new workspace, paid in the stand-in; its owner is the billing contact.
  await page.goto(`http://${APP}/signup`);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code', exact: true }).click();
  await page.getByLabel('Code').fill(await emailedCode(email, 0));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Workspace name').fill(company);
  await page.getByLabel('Subdomain').fill(subdomain);
  await page.getByLabel('Seats').fill('2'); // the second one for the member of the last part
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await page.getByRole('button', { name: 'Pay' }).click();
  await expectToday(page, host, company, 45_000);
  await expect(page.locator('[data-slot="billing-alert"]')).toHaveCount(0);

  // A renewal fails: the contact sees the alert with the days left, and dismisses it.
  const subscription = await subscriptionIdOf(subdomain);
  const failed = await invoice(subscription, 'failed');
  await page.reload();
  const alert = page.locator('[data-slot="billing-alert"]');
  await expect(alert).toContainText('Your last payment failed');
  await expect(alert).toContainText('within 14 days');
  await alert.getByRole('button', { name: 'Dismiss' }).click();
  await expect(alert).toHaveCount(0);
  await page.reload();
  await expectToday(page, host, company);
  await expect(alert).toHaveCount(0);
  expect((await call(page, host, 'me.get')).data.locked).toBe(false);

  // The alert's link leads to the billing page, which shows the state and the portal button.
  await page.goto(`http://${host}/billing`);
  await expect(page.getByRole('heading', { name: 'Billing' })).toBeVisible();
  await expect(page.locator('[data-slot="billing-state"]')).toContainText('overdue since');
  await expect(page.getByRole('button', { name: 'Open the payment page' })).toBeVisible();

  // Fifteen days later: the server notices within its cache time (30 s). The workspace is
  // read-only: reads answer, a change is refused, and everyone sees the banner.
  await movePastDueBack(subdomain, 15);
  await waitForStage(page, host, 'restricted');
  expect((await call(page, host, 'me.get')).data.locked).toBe(false);
  expect((await call(page, host, 'config.resolved')).status).toBe(200);
  const refused = await call(page, host, 'members.invite', { email: 'x@nonpayment.test' });
  expect(refused.status).toBe(402);
  expect(refused.data.code).toBe('TENANT_READ_ONLY');
  await page.goto(`http://${host}/`);
  await expect(page.locator('[data-slot="read-only-banner"]')).toContainText('read-only');
  await expect(page.locator('[data-slot="billing-alert"]')).toHaveCount(0);

  // Past day 30 the workspace is locked down to the payment page.
  await movePastDueBack(subdomain, 16);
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
  await pay(failed);
  await expectToday(page, host, company, 20_000);
  await expect(page.getByRole('link', { name: 'Dashboard' })).toBeVisible();
  const me = await call(page, host, 'me.get');
  expect(me.data.locked).toBe(false);
  expect(me.data.billingAlert).toBeNull();
  await cancelsAndBuysAgain({ browser, page, host, subscription });
});

test('past day 14 reads but cannot save', async ({ page }) => {
  test.setTimeout(180_000);
  const { company, subdomain, host } = await newWorkspace(page);
  const name = unique('Readable');
  const made = await makeCompany(page, host, name);
  await invoice(await subscriptionIdOf(subdomain), 'failed');
  await movePastDueBack(subdomain, 15);
  await waitForStage(page, host, 'restricted');
  expect((await call(page, host, 'me.get')).data.locked).toBe(false);

  // The banner is there, names the person responsible and, for the billing contact, links to
  // the payment page.
  await page.goto(`http://${host}/`);
  await expectToday(page, host, company);
  const banner = page.locator('[data-slot="read-only-banner"]');
  await expect(banner).toContainText('This workspace is read-only');
  await expect(banner).toContainText('You are the person responsible for the payment.');
  await expect(banner.getByRole('link', { name: 'Go to billing' })).toHaveAttribute(
    'href',
    '/billing',
  );

  // A list opens and shows the record, without the button that makes a new one.
  await page.goto(made.pageUrl('company_list'));
  await expect(page.locator('[data-slot="list-block"] tbody tr').first()).toContainText(name);
  await expect(page.getByRole('button', { name: 'New record' })).toHaveCount(0);

  // A record opens, with nothing to save.
  await page.goto(made.pageUrl('company_detail', `?item=${made.recordId}`));
  await expect(page.locator('[data-slot="detail-block"]').first()).toContainText(name);
  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0);
  await expect(banner).toBeVisible();

  // A save forced from the app's own client (the buttons are gone) is refused by the server and
  // shows exactly one toast.
  const code = await page.evaluate(
    async ({ typeId, id }) => {
      const { api } = await import('/src/api.ts');
      const attempt = () =>
        api.records.update({ typeId, id, expectedVersion: 1, values: {} }).then(
          () => 'saved',
          (e: { code?: string }) => e.code,
        );
      return Promise.all([attempt(), attempt()]);
    },
    { typeId: made.typeId ?? '', id: made.recordId },
  );
  expect(code).toEqual(['TENANT_READ_ONLY', 'TENANT_READ_ONLY']);
  const toast = page.locator('[data-sonner-toast]');
  await expect(toast).toHaveCount(1);
  await expect(toast).toContainText('Nothing was saved: this workspace is read-only');
});

test('past day 30 sees only the payment page', async ({ page }) => {
  test.setTimeout(180_000);
  const { subdomain, host } = await newWorkspace(page);
  await invoice(await subscriptionIdOf(subdomain), 'failed');
  await movePastDueBack(subdomain, 31);
  await waitForStage(page, host, 'shut');

  await page.goto(`http://${host}/`);
  await expect(page).toHaveURL(`http://${host}/billing`);
  await expect(page.locator('[data-slot="billing-state"]')).toContainText(
    'This workspace is locked',
  );
  await expect(page.getByRole('link', { name: 'Dashboard' })).toHaveCount(0);
  await expect(page.locator('[data-slot="read-only-banner"]')).toHaveCount(0);
  await page.goto(`http://${host}/settings/members`);
  await expect(page).toHaveURL(`http://${host}/billing`);
  expect((await call(page, host, 'config.resolved')).status).toBe(402);
  expect((await call(page, host, 'billing.status')).status).toBe(200);
});
