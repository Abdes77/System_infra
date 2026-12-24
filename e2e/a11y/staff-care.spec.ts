// The staff pages that look after customers (track TUI19), as ONE journey with one sign-in: the
// browser test and the accessibility scan of these pages at once, because every second counts in
// `pnpm test:e2e` and in `pnpm test:a11y`. Each page is a `test.step`; its states, refusals and
// roles are proven in `apps/admin/test`. The file stands alone: it seeds what it needs with
// `unique()` names or rows of its own, compares with those only, and takes them away again.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { ADMIN, signInStaff } from '../admin/helpers';
import {
  closeCustomer,
  fullRun,
  ownTemplate,
  picture,
  planned,
  scanned,
  tabTo,
  tickRollout,
  versionOf,
} from '../care-pages';
import {
  removeAlert,
  removeChangeSets,
  removeIsolationCheck,
  removeRollouts,
  seedAlert,
  tenantIdOf,
} from '../db';

test.use({ viewport: { width: 1600, height: 1000 } });

test('staff look after customers', async ({ page }) => {
  test.setTimeout(120_000);
  /** What the journey wrote, taken away in the end whether it passed or not. */
  const undo: (() => Promise<void>)[] = [];
  try {
    const alert = await seedAlert(await tenantIdOf('acme'));
    undo.push(() => removeAlert(alert));
    await test.step('sign in', () => signInStaff(page, 'owner'));

    const alerts = async () => {
      // The link of the alert's mail opens the alert.
      await page.goto(`http://${ADMIN}/alerts?id=${alert}`);
      const row = page.locator(`[data-alert="${alert}"]`);
      await expect(row.getByRole('button', { name: 'A tenant is in bad health' })).toBeFocused();
      await expect(row.getByRole('link')).toHaveAttribute('href', /^\/tenants\/.+\?tab=health$/);
      await row.getByRole('button', { name: 'Acknowledge' }).click();
      await expect(row.getByText('Acknowledged by you')).toBeVisible();

      await page.getByRole('button', { name: 'Run the isolation check now' }).click();
      const [ran] = await Promise.all([
        page.waitForResponse((r) => r.url().endsWith('/api/rpc/isolation/run')),
        page.getByRole('dialog').getByRole('button', { name: 'Run the check' }).click(),
      ]);
      expect(ran.status()).toBe(200);
      const check = (await ran.json()).json as { id: string };
      undo.push(() => removeIsolationCheck(check.id));
      await expect(page.getByRole('dialog')).toBeHidden();
      await expect(page.locator(`[data-check="${check.id}"]`)).toContainText('No defect');

      await scanned(page, 'alerts');
      await picture(page, 'alerts');
    };

    // The template and the customer of the upgrade are made beside the first page.
    const making = test.step('a template and a customer', () => ownTemplate(page));
    undo.push(async () => {
      const made = await making.catch(() => null);
      if (made) await closeCustomer(page, made.tenantId);
    });
    const [own] = await Promise.all([making, test.step('alerts', alerts)]);

    const change = `Priority of a repair ${own.subdomain.slice(-6)}`;
    await test.step('change set: made in its form', async () => {
      undo.push(() => removeChangeSets(change));
      await page.goto(`http://${ADMIN}/upgrades/change-sets`);
      await page.getByRole('button', { name: 'New change set' }).first().click();
      const form = page.getByRole('dialog', { name: 'New change set' });
      await form.getByLabel('Name').fill(change);
      const field = {
        typeId: own.typeId,
        name: { en: 'Priority' },
        type: 'text',
        order: 10,
      };
      await form.getByLabel('Paste operations as JSON').fill(
        JSON.stringify([
          {
            op: 'add',
            object: { id: randomUUID(), kind: 'field', key: 'priority', body: field },
          },
        ]),
      );
      await form.getByRole('button', { name: 'Add pasted operations' }).click();
      await expect(form.getByText('Add the field “priority”')).toBeVisible();
      await form.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByText(`Change set “${change}” was made.`)).toBeVisible();
    });

    await test.step('change set: in the list, previewed and applied', async () => {
      await page.getByRole('link', { name: 'All change sets' }).click();
      const row = page.locator('[data-change-set]').filter({ hasText: change });
      await expect(row).toContainText('1 operation');
      await scanned(page, 'change-sets');
      await picture(page, 'change-sets');

      await row.getByRole('link', { name: change }).click();
      await page.getByRole('checkbox', { name: `${own.template} (` }).click();
      await page.getByRole('button', { name: 'Preview', exact: true }).click();
      const preview = page.locator(`[data-preview="${own.templateId}"]`);
      await expect(preview).toContainText('Applied to version 1');
      await expect(preview).toContainText('Added: 1. Changed: 0. Removed: 0.');
      await scanned(page, 'change-set');
      await picture(page, 'change-set');

      await page.getByRole('button', { name: 'Apply to 1 template' }).click();
      const ask = page.getByRole('dialog', { name: `Apply “${change}”?` });
      await expect(ask.getByText(own.template)).toBeVisible();
      await ask.getByRole('button', { name: 'Publish new versions' }).click();
      await expect(page.locator(`[data-result="${own.templateId}"]`)).toContainText(
        'New version 2',
      );
      await expect(ask).toBeHidden();
    });

    const rolloutId = await test.step('waves: made with the keyboard alone', async () => {
      undo.push(() => removeRollouts(own.templateId));
      await tabTo(page, page.getByRole('link', { name: 'Start waves with version 2' }));
      await page.keyboard.press('Enter');
      const form = page.getByRole('dialog', { name: 'New upgrade in waves' });
      await expect(form.getByLabel('Template')).toHaveValue(own.templateId);
      await expect(form.getByLabel('Upgrade to')).toHaveValue('2');
      // From "Everybody on an older version", which is chosen, to the last choice of the group.
      await tabTo(page, form.getByRole('radio', { name: 'Everybody on an older version' }));
      await page.keyboard.press('ArrowUp');
      await expect(form.getByRole('radio', { name: 'Chosen customers' })).toBeChecked();
      await tabTo(page, form.getByLabel('Find a customer to take'));
      await page.keyboard.type(own.subdomain);
      await page.keyboard.press('Enter');
      const add = form.getByRole('button', { name: `Add ${own.customer}` });
      await expect(add).toBeVisible();
      await tabTo(page, add);
      await page.keyboard.press('Enter');
      await expect(form.getByRole('button', { name: `Remove ${own.customer}` })).toBeVisible();
      const minutes = form.getByLabel('Minutes to watch after each wave');
      await tabTo(page, minutes);
      await page.keyboard.type('0');
      await expect(minutes).toHaveValue('0');
      await scanned(page, 'waves-new');
      await form
        .getByText('Nothing changes at a customer before you start.')
        .scrollIntoViewIfNeeded();
      await picture(page, 'waves-new');

      await tabTo(page, form.getByRole('button', { name: 'Save' }));
      await page.keyboard.press('Enter');
      await page.waitForURL(/\/upgrades\/waves\/[0-9a-f-]{36}$/);
      await expect(page.locator('[data-slot="page-title"]')).toBeFocused();
      return new URL(page.url()).pathname.split('/').at(-1) as string;
    });

    // From here on the server's work runs from outside, first the planning.
    const ticked = tickRollout(rolloutId);
    // It ends before its upgrade is taken away, also after a failure on the way. Handled from the
    // start: a rejection that nobody waits for closes the browser before anything is taken away.
    const over = ticked.catch(() => undefined);
    undo.push(() => over);
    await test.step('waves: in the list while the server plans', async () => {
      const name = `${own.template}, version 2`;
      await page.getByRole('link', { name: 'All upgrades in waves' }).click();
      const row = page.locator(`[data-rollout="${rolloutId}"]`);
      await expect(row).toContainText('1 chosen customer');
      await scanned(page, 'waves');
      await picture(page, 'waves');
      // Work that fails is said at once and by its own words.
      await Promise.race([planned(page, rolloutId), ticked]);
      await row.getByRole('link', { name }).click();
      await expect(page.getByText('State: Ready to start')).toBeVisible();
    });

    await test.step('waves: started with the keyboard alone, one wave done', async () => {
      await tabTo(page, page.getByRole('button', { name: 'Start', exact: true }));
      await page.keyboard.press('Enter');
      const ask = page.getByRole('dialog', { name: 'Start this upgrade?' });
      await expect(ask).toContainText('1 customer gets this version.');
      await expect(ask.getByText(own.customer)).toBeVisible();
      await tabTo(page, ask.getByRole('button', { name: 'Start the waves' }));
      await page.keyboard.press('Enter');
      await expect(ask).toBeHidden();
      await expect(page.locator('[data-slot="wave-said"]')).toHaveText(
        `${own.template}, version 2 is started.`,
      );
      // The button that asked is gone, so the title has the focus, not nothing.
      await expect(page.locator('[data-slot="page-title"]')).toBeFocused();

      await ticked;
      expect(await versionOf(page, own)).toBe(2);
      // The page reads its state every 5 seconds; loaded again it shows the end at once.
      await page.reload();
      await expect(page.getByText('State: Done')).toBeVisible();
      await expect(page.locator('[data-count="applied"]')).toContainText('1');
      await expect(page.locator('[data-wave="1"]')).toContainText('Upgraded: 1, failed: 0');
      await expect(page.locator(`[data-target="${own.tenantId}"]`)).toContainText(own.customer);
      await scanned(page, 'wave');
      await picture(page, 'wave');
    });

    await test.step('waves: taken back', async () => {
      const part = page.locator('[data-slot="take-back"]');
      await part.getByRole('radio', { name: 'Everybody who has it' }).click();
      await part.getByRole('button', { name: 'Take back...' }).click();
      const ask = page.getByRole('dialog', { name: 'Take this upgrade back?' });
      await expect(ask.getByText(own.customer)).toBeVisible();
      if (fullRun) await scanned(page, 'wave-take-back');
      await picture(page, 'wave-take-back');
      await ask.getByRole('button', { name: 'Take back', exact: true }).click();
      await expect(page.locator('[data-slot="taking"]')).toContainText('Taken back: 1, refused: 0');
      await expect(page.locator('[data-count="rolled_back"]')).toContainText('1');
      await expect(ask).toBeHidden();
      await expect(page.locator('[data-slot="page-title"]')).toBeFocused();
      expect(await versionOf(page, own)).toBe(1);
    });
  } finally {
    // Each by itself: one that fails is said, keeps none of the others and hides no earlier error.
    for (const step of undo.reverse()) {
      await step().catch((error) => expect.soft(error, 'taken away again').toBeUndefined());
    }
  }
});
