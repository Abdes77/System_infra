// The Operations page of the admin app (track T02A): the workers of the stack, the queues and two
// seeded failures. As the owner, Retry turns the first failure to `retried` and Discard turns the
// second to `discarded`; as support (who holds `jobs.read` but not `jobs.manage`) the page and the
// failure show, the buttons do not, and a direct call of `jobs.retry` is refused with 403.
import { expect, type Page, test } from '@playwright/test';
import { seedFailedJob } from '../db';
import { call } from '../helpers';
import { ADMIN, signInStaff } from './helpers';

const row = (page: Page, id: string) => page.locator(`[data-failure="${id}"]`);
const filter = (page: Page) => page.getByLabel('State', { exact: true });

test('owner: workers, queues and failures; Retry and Discard', async ({ page }) => {
  test.setTimeout(90_000);
  const retried = await seedFailedJob();
  const discarded = await seedFailedJob();
  await signInStaff(page, 'owner');
  await page.goto(`http://${ADMIN}/operations`);

  await expect(page.getByRole('heading', { name: 'Background jobs' })).toBeVisible();
  // Both workers of the stack, seen seconds ago: no warning about a missing worker.
  await expect(page.locator('[data-worker-kind="worker"]').first()).toBeVisible();
  await expect(page.locator('[data-worker-kind="staff"]').first()).toBeVisible();
  await expect(page.locator('[data-slot="no-worker"]')).toHaveCount(0);
  await expect(page.locator('[data-slot="operations-queues"] tbody tr')).toHaveCount(7);
  await expect(
    page.locator('[data-slot="operations-queues"] [data-queue="webhooks"]'),
  ).toContainText('webhooks');
  await expect(page.locator('[data-slot="operations-due"]')).toContainText('waiting');

  // The two seeded failures are open, with both buttons.
  for (const id of [retried, discarded]) {
    await expect(row(page, id)).toBeVisible();
    await expect(row(page, id)).toHaveAttribute('data-state', 'open');
    await expect(row(page, id)).toContainText('auth.invitation.email');
    await expect(row(page, id).getByRole('button', { name: 'Retry' })).toBeVisible();
    await expect(row(page, id).getByRole('button', { name: 'Discard' })).toBeVisible();
  }

  // Retry: the first one leaves the open list and shows as retried.
  await row(page, retried).getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('[data-slot="toast"]')).toContainText('The job will run again.');
  await expect(row(page, retried)).toHaveCount(0);
  await expect(row(page, discarded)).toBeVisible();
  await filter(page).selectOption('retried');
  await expect(row(page, retried)).toHaveAttribute('data-state', 'retried');
  await expect(row(page, retried).getByRole('button')).toHaveCount(0);

  // Discard: the second one shows under that filter.
  await filter(page).selectOption('open');
  await row(page, discarded).getByRole('button', { name: 'Discard' }).click();
  await expect(page.locator('[data-slot="toast"]')).toContainText('The job was discarded.');
  await expect(row(page, discarded)).toHaveCount(0);
  await filter(page).selectOption('discarded');
  await expect(row(page, discarded)).toHaveAttribute('data-state', 'discarded');
  await expect(row(page, retried)).toHaveCount(0);
});

test('support: sees the page and the failure, has no buttons, and is refused with 403', async ({
  page,
}) => {
  const failure = await seedFailedJob();
  await signInStaff(page, 'support');
  await page.goto(`http://${ADMIN}/operations`);
  await expect(page.getByRole('heading', { name: 'Background jobs' })).toBeVisible();
  await expect(row(page, failure)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Discard' })).toHaveCount(0);

  const refused = await call(page, ADMIN, 'jobs.retry', { id: failure });
  expect(refused.status).toBe(403);
  const still = await call(page, ADMIN, 'jobs.failures', { state: 'open' });
  expect(
    (still.data.rows as { id: string; state: string }[]).find((r) => r.id === failure)?.state,
  ).toBe('open');
});

test('the sidebar leads to the page and a reload stays there', async ({ page }) => {
  await signInStaff(page, 'owner');
  await page.goto(`http://${ADMIN}/tenants`);
  await page.getByRole('link', { name: 'Operations' }).click();
  await expect(page).toHaveURL(/\/operations$/);
  await expect(page.getByRole('heading', { name: 'Background jobs' })).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/operations$/);
  await expect(page.getByRole('heading', { name: 'Background jobs' })).toBeVisible();
});
