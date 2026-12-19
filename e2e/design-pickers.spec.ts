// The two design pickers (owner's mockups 27 and 28, approved on 19 December 2026). Staff: the
// Design page of the admin app shows every pack with the platform default marked, and the owner
// makes another pack the default; the admin app follows at once, without a reload. Workspace: on
// globex with the feature `design.packs`, Settings, Design chooses a pack and a mode, and the
// workspace follows at once. Both pages are scanned for accessibility; everything is put back.
import { expect, test } from '@playwright/test';
import { scanBoth } from './a11y/scan';
import { ADMIN as STAFF_HOST, signInStaff } from './admin/helpers';
import { setFeatureOverride } from './db';
import { type ApiSession, apiSignIn, call, signIn, tenantHost } from './helpers';

const GLOBEX = tenantHost('globex');
const ADMIN = 'admin@globex.test';
const FEATURE = 'design.packs';

test.use({ viewport: { width: 1440, height: 900 } });

const root = (page: import('@playwright/test').Page) => page.locator('html');

test('staff Design page: sets the platform default, and the console follows at once', async ({
  page,
}) => {
  await signInStaff(page, 'owner');
  const before = (await call(page, STAFF_HOST, 'design.platformGet')).data.pack as string;
  try {
    await page.goto(`http://${STAFF_HOST}/tenants`);
    await page
      .locator('[data-slot="sidebar"]')
      .first()
      .getByRole('link', { name: 'Design' })
      .click();
    await expect(page).toHaveURL(`http://${STAFF_HOST}/design`);
    await expect(page.getByRole('heading', { name: 'Design', level: 1 })).toBeVisible();
    const current = page.locator(`[data-pack="${before}"]`);
    await expect(current).toHaveAttribute('data-default', 'true');
    await expect(current.getByRole('button', { name: 'Platform default' })).toBeDisabled();
    await expect(root(page)).toHaveAttribute('data-design', before);
    await scanBoth(page, 'design-admin');

    const other = before === 'compact-dark-topbar' ? 'default' : 'compact-dark-topbar';
    const url = page.url();
    await page
      .locator(`[data-pack="${other}"]`)
      .getByRole('button', { name: 'Set as platform default' })
      .click();
    await expect(page.locator(`[data-pack="${other}"]`)).toHaveAttribute('data-default', 'true');
    await expect(current).toHaveAttribute('data-default', 'false');
    // Applied in place: the root changed pack, the address did not change, nothing reloaded.
    await expect(root(page)).toHaveAttribute('data-design', other);
    expect(page.url()).toBe(url);
    expect((await call(page, STAFF_HOST, 'design.platformGet')).data.pack).toBe(other);
  } finally {
    expect((await call(page, STAFF_HOST, 'design.platformSet', { pack: before })).status).toBe(200);
  }
});

test('staff Design page: support sees the packs but cannot change the default', async ({
  page,
}) => {
  await signInStaff(page, 'support');
  await page.goto(`http://${STAFF_HOST}/design`);
  await expect(page.getByRole('heading', { name: 'Design', level: 1 })).toBeVisible();
  await expect(page.getByText('needs the permission to manage the design')).toBeVisible();
  for (const button of await page.locator('[data-pack] button').all()) {
    await expect(button).toBeDisabled();
  }
});

async function waitForFeature(admin: ApiSession, on: boolean): Promise<void> {
  await expect
    .poll(async () => ((await admin.call('me.get')).data?.features ?? []).includes(FEATURE), {
      timeout: 45_000,
      intervals: [1000],
      message: `${FEATURE} ${on ? 'on' : 'off'}`,
    })
    .toBe(on);
}

test('Settings, Design: a pack and a mode for the workspace, applied at once', async ({ page }) => {
  test.setTimeout(180_000);
  const admin = await apiSignIn(ADMIN, GLOBEX);
  await setFeatureOverride('globex', FEATURE, true);
  try {
    await waitForFeature(admin, true);
    await signIn(page, ADMIN, GLOBEX);
    await page.goto(`http://${GLOBEX}/`);
    await page.locator('[data-slot="user-menu"]').click();
    await page.getByRole('menuitem', { name: 'Design' }).click();
    await expect(page).toHaveURL(`http://${GLOBEX}/settings/design`);
    await expect(page.getByRole('heading', { name: 'Design', level: 1 })).toBeVisible();
    await expect(page.locator('[data-choice="platform"]')).toHaveAttribute('data-checked', 'true');
    await scanBoth(page, 'design-settings');

    // A pack of its own: dark with a top bar, at once.
    await page.getByRole('radio', { name: /Compact dark, top bar/ }).click();
    await expect(page.locator('[data-choice="compact-dark-topbar"]')).toHaveAttribute(
      'data-checked',
      'true',
    );
    await expect(root(page)).toHaveAttribute('data-design', 'compact-dark-topbar');
    await expect(root(page)).toHaveClass(/\bdark\b/);
    await expect(page.locator('[data-slot="app-shell"]')).toHaveAttribute('data-layout', 'topbar');

    // The mode: the same pack fixed light.
    const mode = page.locator('[data-slot="design-mode"]');
    await mode.getByRole('button', { name: 'Light' }).click();
    await expect(mode.getByRole('button', { name: 'Light' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(root(page)).not.toHaveClass(/\bdark\b/);
    await expect(root(page)).toHaveAttribute('data-design', 'compact-dark-topbar');

    // A reload keeps both.
    await page.reload();
    await expect(root(page)).toHaveAttribute('data-design', 'compact-dark-topbar');
    await expect(root(page)).not.toHaveClass(/\bdark\b/);
    const stored = await admin.call('design.settingsGet');
    expect(stored.data).toMatchObject({ pack: 'compact-dark-topbar', mode: 'light' });

    // Back to the platform default and the design's own mode.
    await mode.getByRole('button', { name: "The design's own" }).click();
    await expect(mode.getByRole('button', { name: "The design's own" })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('radio', { name: /Platform default/ }).click();
    await expect(page.locator('[data-choice="platform"]')).toHaveAttribute('data-checked', 'true');
    const platform = (stored.data as { platform: string }).platform;
    await expect(root(page)).toHaveAttribute('data-design', platform);
  } finally {
    await admin.call('design.settingsSet', { pack: null, mode: null });
    await setFeatureOverride('globex', FEATURE, false);
  }
});
