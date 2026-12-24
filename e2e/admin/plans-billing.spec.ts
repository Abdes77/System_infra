// The staff pages for plans, trials and billing, as a journey of the owner in two parts of at most
// 30 s each (autobuild/specs/TUI08, section 8): the policies and the plans, then the offers, the
// limits, a customer and the presets, on a plan made by calls. Each part has one sign-in and one
// load, then goes from page to page by the menu, with one real action per page. Every page is scanned at both widths and in both languages with its drawer closed (the
// plan page at phone width only: `plans.spec.ts` has its desktop width); one open drawer is scanned
// for all of them, and the place of a dialog in the window right to left is read at one question.
// States, refusals and what a value does are proven in the component tests (apps/admin/test). Each
// part prints its seconds, because the whole journey has a budget. What it makes has a `unique()`
// name; a billing policy and a plan cannot be deleted: the policy stays, used by no plan, and the
// plan, never public, is retired at the end. Its key begins with `zz`, because the tenants page
// offers the first plan by key to the tenants that later tests make.
import { expect, type Page, test } from '@playwright/test';
import postgres from 'postgres';
import { api, call, unique } from '../helpers';
import {
  expectInWindowRtl,
  part,
  scanEverywhere,
  scanOpen,
  scanPhone,
  sizePhone,
} from '../plan-pages';
import { ADMIN, signInStaff } from './helpers';

test.use({ viewport: { width: 1600, height: 1000 } });

/** The setting whose value the journey puts into the preset of its own plan. */
const SETTING = { module: 'shell', key: 'navigation.desktop' };

/** Opens a page by its entry in the side menu; the shell stays, nothing is loaded again. */
async function openByMenu(page: Page, name: string): Promise<void> {
  await page
    .locator('[data-slot="sidebar"]')
    .first()
    .getByRole('link', { name, exact: true })
    .click();
  await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
}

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
  const made = await api(ADMIN, '/api/rpc/tenants/create', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; '),
    },
    body: JSON.stringify({
      json: {
        name,
        subdomain,
        ownerEmail: `${unique('owner')}@example.test`,
        planKey: 'standard',
      },
    }),
  });
  const answer = await made.text();
  if (made.status !== 200) throw new Error(`tenants.create answered ${made.status}: ${answer}`);
  const { id } = (JSON.parse(answer) as { json: { id: string } }).json;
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

/** A plan like the one the first part makes on the page: active and not public. */
async function makePlan(page: Page, key: string, name: string): Promise<void> {
  const made = await call(page, ADMIN, 'plans.save', {
    key,
    name,
    description: {},
    public: false,
    sort: 0,
    seatMin: 1,
    seatMax: null,
    billingPolicy: null,
    status: 'active',
    expectedVersion: 'new',
  });
  expect(made.status).toBe(200);
}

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

test('the owner makes a billing policy and a plan', async ({ page }) => {
  test.setTimeout(120_000);
  const planKey = unique('zz');
  const planName = `Plan ${planKey}`;

  await part(page, 'sign-in', () => signInStaff(page, 'owner'));
  try {
    await part(page, 'billing policies', async () => {
      const key = unique('policy');
      const name = `Patient ${key}`;
      await page.goto(`http://${ADMIN}/billing-policies`);
      await expect(page.locator('[data-policy="default"]')).toBeVisible();
      await scanEverywhere(page, 'billing policies');
      await page.getByRole('button', { name: 'New policy' }).click();
      const drawer = page.getByRole('dialog', { name: 'New policy' });
      await drawer.getByLabel('Name').fill(name);
      await drawer.getByLabel('Key').fill(key);
      await drawer.getByLabel('Reminders after a failed payment').fill('10, 2, 5');
      await scanOpen(page, 'billing policy drawer');
      await drawer.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByText(`The billing policy ${name} is saved.`)).toBeVisible();
      await expect(page.locator(`[data-policy="${key}"]`)).toContainText('2, 5, 10');
    });

    await part(page, 'plans', async () => {
      await openByMenu(page, 'Plans');
      await page.getByRole('button', { name: 'New plan' }).click();
      const drawer = page.getByRole('dialog', { name: 'New plan' });
      await drawer.getByRole('textbox', { name: 'Name', exact: true }).fill(planName);
      await drawer.getByRole('textbox', { name: 'Key', exact: true }).fill(planKey);
      await sizePhone(page, 'plan drawer');
      await drawer.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByText(`The plan ${planName} is saved.`)).toBeVisible();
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
      await expect(page.getByRole('heading', { name: planName, level: 1 })).toBeVisible();
      await expect(page.getByRole('switch', { name: 'builder', exact: true })).toBeChecked();
      await expect(page.locator('[data-limit="webhooks.endpoints"]')).toContainText(
        'Endpoints of outgoing webhooks',
      );
      await scanPhone(page, 'plan page');
    });
  } finally {
    await part(page, 'clean-up', () => cleanUp(page, planKey));
  }
});

test('the owner works on trials, limits, a customer and the presets', async ({ page }) => {
  test.setTimeout(120_000);
  const planKey = unique('zz');
  const planName = `Plan ${planKey}`;

  await part(page, 'sign-in and the plan', async () => {
    await signInStaff(page, 'owner');
    await makePlan(page, planKey, planName);
  });
  const making = makeWorkspace(page);
  // A failure is thrown where the workspace is needed; until then nothing else listens to it.
  making.catch(() => undefined);

  try {
    await part(page, 'trial offers', async () => {
      const code = unique('spring');
      await page.goto(`http://${ADMIN}/trials`);
      await expect(page.getByRole('heading', { name: 'Trials', level: 1 })).toBeVisible();
      await page.getByRole('button', { name: 'New offer' }).click();
      const drawer = page.getByRole('dialog', { name: 'New offer' });
      await drawer.getByRole('textbox', { name: 'Code', exact: true }).fill(code);
      await drawer.getByRole('combobox', { name: 'Plan', exact: true }).selectOption(planKey);
      await drawer.getByRole('textbox', { name: 'Days of the trial', exact: true }).fill('21');
      await sizePhone(page, 'offer drawer');
      await drawer.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByText(`The offer ${code} is saved.`)).toBeVisible();
      await expect(drawer).toBeHidden();
      const offer = page.locator('[data-offer]').filter({ hasText: code });
      await expect(offer).toContainText(planName);
      await expect(offer.getByRole('cell', { name: '21', exact: true })).toBeVisible();
      // The form begins with the safe values of the platform: untouched, they are saved.
      const saved = await call(page, ADMIN, 'trials.offers.list', { planKey });
      expect(saved.data.offers).toHaveLength(1);
      expect(Object.keys(saved.data.offers[0].limits)).not.toEqual([]);
      expect(saved.data.offers[0].featuresOff).not.toEqual([]);
      await scanEverywhere(page, 'trial offers');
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
      await expect(page.locator('[data-slot="plan-tab"]')).toBeVisible();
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
      const reason = `Asked for by ${workspace.name}`;
      await question.getByRole('textbox', { name: 'Reason', exact: true }).fill(reason);
      await sizePhone(page, 'extend dialog');
      await expectInWindowRtl(page, 'extend dialog');
      await question.getByRole('button', { name: 'Extend the trial', exact: true }).click();
      await expect(question).toBeHidden();
      await expect(page.locator('[data-slot="billing-said"]')).toHaveText('Saved.');
      await expect(page.locator('[data-slot="billing-last-change"]')).toContainText(reason);
      await expect(end).not.toHaveText(before);
      await scanEverywhere(page, 'billing tab of a customer');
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
      await expect(drawer).toBeHidden();
      await expect(card.locator('[data-slot="preset-said"]')).toHaveText('Saved.');
      await expect(card.locator('[data-slot="preset-value"]')).toContainText('Bottom bar');
      await scanEverywhere(page, 'setting presets');
    });
  } finally {
    await part(page, 'clean-up', () => cleanUp(page, planKey));
  }
});
