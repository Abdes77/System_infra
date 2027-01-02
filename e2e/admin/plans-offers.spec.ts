// The staff pages for plans, trial offers and setting presets, as one journey of the owner
// (autobuild/archive/TUI08, section 8): one sign-in and one load, then from page to page by the menu,
// with one real action per page, each on the plan the journey makes first. Billing policies, the
// limits report and a customer's trial are `plans-billing.spec.ts`: two files, because the time
// limit counts a whole file; neither needs what the other made. Every page is scanned at both widths
// and in both languages with its drawer closed (the plan page at phone width only: `plans.spec.ts`
// has its desktop width); an open drawer is scanned in the other file. States, refusals and what a
// value does are proven in the component tests (apps/admin/test). Each part prints its seconds,
// because the file has a budget. What it makes has a `unique()` name; a plan cannot be deleted: it is
// never public and is retired at the end. Its key begins with `zz`, because the tenants page offers
// the first plan by key to the tenants that later tests make.
import { expect, type Page, test } from '@playwright/test';
import { call, unique } from '../helpers';
import {
  expectGone,
  expectSeen,
  openByMenu,
  part,
  scanEverywhere,
  scanPhone,
  sizePhone,
} from '../plan-pages';
import { ADMIN, signInStaff } from './helpers';

test.use({ viewport: { width: 1600, height: 1000 } });

/** The setting whose value the journey puts into the preset of its own plan. */
const SETTING = { module: 'shell', key: 'navigation.desktop' };

/** Ends the offers on the plan, removes its preset's value and retires it, whatever was made. */
async function cleanUp(page: Page, planKey: string): Promise<void> {
  const active = await call(page, ADMIN, 'trials.offers.list', { planKey, status: 'active' });
  const statuses = [active.status];
  for (const { id } of (active.data?.offers ?? []) as { id: string }[]) {
    statuses.push((await call(page, ADMIN, 'trials.offers.end', { id })).status);
  }
  const removed = await call(page, ADMIN, 'staff.settingPresets.remove', {
    preset: `plan:${planKey}`,
    ...SETTING,
  });
  statuses.push(removed.status);
  const { status, data: plan } = await call(page, ADMIN, 'plans.get', { key: planKey });
  if (status === 200) {
    const retired = await call(page, ADMIN, 'plans.save', {
      ...plan,
      status: 'retired',
      expectedVersion: plan.version,
    });
    statuses.push(retired.status);
  }
  expect
    .soft(
      statuses.filter((s) => s !== 200),
      'the clean-up was refused',
    )
    .toEqual([]);
}

test('the owner works the staff pages for plans, trial offers and presets', async ({ page }) => {
  test.setTimeout(120_000);
  const planKey = unique('zz');
  const planName = `Plan ${planKey}`;

  await part(page, 'sign-in', () => signInStaff(page, 'owner'));

  try {
    await part(page, 'plans', async () => {
      // The one load: a page beside the journey, so that the plans are opened by the menu too.
      await page.goto(`http://${ADMIN}/limits`);
      await openByMenu(page, 'Plans');
      await page.getByRole('button', { name: 'New plan' }).click();
      const drawer = page.getByRole('dialog', { name: 'New plan' });
      await drawer.getByRole('textbox', { name: 'Name', exact: true }).fill(planName);
      await drawer.getByRole('textbox', { name: 'Key', exact: true }).fill(planKey);
      await sizePhone(page, 'plan drawer');
      await drawer.getByRole('button', { name: 'Save' }).click();
      await expectSeen(page.getByText(`The plan ${planName} is saved.`));
      // What the plan holds is set-up here: the switches and the limits have their own tests.
      const [feature, limit] = await Promise.all([
        call(page, ADMIN, 'plans.setFeature', { key: planKey, feature: 'builder', on: true }),
        call(page, ADMIN, 'plans.setLimit', {
          key: planKey,
          limitKey: 'webhooks.endpoints',
          value: 5,
        }),
      ]);
      expect([feature.status, limit.status]).toEqual([200, 200]);
      await page.locator(`[data-plan="${planKey}"]`).getByRole('link', { name: planName }).click();
      await expectSeen(page.getByRole('heading', { name: planName, level: 1 }));
      await expect(page.getByRole('switch', { name: 'builder', exact: true })).toBeChecked();
      await expect(page.locator('[data-limit="webhooks.endpoints"]')).toContainText(
        'Endpoints of outgoing webhooks',
      );
      await scanPhone(page, 'plan page');
    });

    await part(page, 'trial offers', async () => {
      const code = unique('spring');
      await openByMenu(page, 'Trials');
      await page.getByRole('button', { name: 'New offer' }).click();
      const drawer = page.getByRole('dialog', { name: 'New offer' });
      await drawer.getByRole('textbox', { name: 'Code', exact: true }).fill(code);
      await drawer.getByRole('combobox', { name: 'Plan', exact: true }).selectOption(planKey);
      await drawer.getByRole('textbox', { name: 'Number of days', exact: true }).fill('21');
      // With the list of kinds open the drawer is at its longest.
      await drawer.getByRole('radio', { name: 'Only these kinds' }).check();
      await sizePhone(page, 'offer drawer');
      await drawer.getByRole('radio', { name: 'All kinds' }).check();
      await drawer.getByRole('button', { name: 'Publish', exact: true }).click();
      const question = page.getByRole('dialog', { name: 'Publish this offer?' });
      await question.getByRole('button', { name: 'Publish', exact: true }).click();
      await expectSeen(page.getByText(`The offer ${code} is published.`));
      await expectGone(drawer);
      const offer = page.locator('[data-offer]').filter({ hasText: code });
      await expect(offer).toContainText(planName);
      await expectSeen(offer.getByRole('cell', { name: '21', exact: true }));
      // The form begins with the safe values of the platform: untouched, they are saved.
      const saved = await call(page, ADMIN, 'trials.offers.list', { planKey });
      expect(saved.data.offers).toHaveLength(1);
      expect(Object.keys(saved.data.offers[0].limits)).not.toEqual([]);
      expect(saved.data.offers[0].featuresOff).not.toEqual([]);
      // Other content is a new version: one row, and the version before it in the drawer.
      await offer.getByRole('button', { name: `Change the offer ${code}` }).click();
      const change = page.getByRole('dialog', { name: 'Change the offer' });
      await change.getByRole('textbox', { name: 'Number of days', exact: true }).fill('28');
      await expect(change.getByText('New visitors get this version.')).toBeVisible();
      await change.getByRole('button', { name: 'Save', exact: true }).click();
      await expectSeen(page.getByText(`The offer ${code} is saved.`));
      await expectGone(change);
      await expect(offer).toHaveCount(1);
      await expectSeen(offer.getByRole('cell', { name: '28', exact: true }));
      // Nobody has signed up with it: the numbers are there, and they are zero.
      await expect(offer.locator('[data-figure]')).toHaveText(['0', '0', '0']);
      await offer.getByRole('button', { name: `Change the offer ${code}` }).click();
      await expect(change.locator('[data-version]')).toHaveCount(1);
      await expect(change.locator('[data-version]')).toContainText('Days: 21');
      await change.getByRole('button', { name: 'Cancel' }).click();
      await expectGone(change);
      await scanEverywhere(page, 'trial offers');
    });

    await part(page, 'setting presets', async () => {
      const preset = `plan:${planKey}`;
      await openByMenu(page, 'Setting presets');
      const choice = page.getByRole('combobox', { name: 'Preset', exact: true });
      await choice.selectOption(preset);
      // The page sets the choice from its address, so it holds only once this preset is drawn.
      await expect(choice).toHaveValue(preset);
      const card = page.locator(`[data-setting="${SETTING.module}/${SETTING.key}"]`);
      await card.getByRole('button', { name: 'Set Desktop', exact: true }).click();
      const drawer = page.getByRole('dialog', { name: 'Set Desktop' });
      // Never the value of a plan that workspaces are on.
      await expect(drawer.locator('[data-slot="preset-reach"]')).toContainText(planName);
      await drawer.getByRole('combobox', { name: 'Desktop', exact: true }).click();
      await page.getByRole('option', { name: 'Bottom bar', exact: true }).click();
      await drawer.getByRole('button', { name: 'Save' }).click();
      await expectGone(drawer);
      await expect(card.locator('[data-slot="preset-said"]')).toHaveText('Saved.');
      await expect(card.locator('[data-slot="preset-value"]')).toContainText('Bottom bar');
      await scanEverywhere(page, 'setting presets');
    });
  } finally {
    await part(page, 'clean-up', () => cleanUp(page, planKey));
  }
});
