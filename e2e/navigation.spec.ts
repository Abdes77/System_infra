// The navigation of a workspace (owner, 17 and 18 December 2026; autobuild/designs/vanyre/BRIEF.md
// section 6), on globex with the feature `settings.module`: the page Settings, Navigation sets the
// side menu, the bottom bar or both for the desktop and for the phone apart, the shell follows at
// once, the bottom bar opens pages, and the phone keeps its own choice. The page and the shell
// with the bottom bar are scanned for accessibility. Everything is put back at the end.
import { expect, type Page, test } from '@playwright/test';
import { scanBoth } from './a11y/scan';
import { setFeatureOverride } from './db';
import { type ApiSession, apiSignIn, signIn, tenantHost } from './helpers';

const GLOBEX = tenantHost('globex');
const ADMIN = 'admin@globex.test';
const FEATURE = 'settings.module';

test.use({ viewport: { width: 1400, height: 900 } });

async function waitForFeature(admin: ApiSession, on: boolean): Promise<void> {
  await expect
    .poll(async () => ((await admin.call('me.get')).data?.features ?? []).includes(FEATURE), {
      timeout: 45_000,
      intervals: [1000],
      message: `${FEATURE} ${on ? 'on' : 'off'}`,
    })
    .toBe(on);
}

/** Removes the workspace's own navigation values, whatever the test left. */
async function resetNavigation(admin: ApiSession): Promise<void> {
  const view = await admin.call('settings.module.get', { module: 'shell' });
  for (const setting of (view.data?.settings ?? []) as {
    key: string;
    tenantVersion: number | null;
  }[]) {
    if (setting.tenantVersion !== null) {
      await admin.call('settings.module.reset', {
        module: 'shell',
        key: setting.key,
        expectedVersion: setting.tenantVersion,
      });
    }
  }
}

const card = (page: Page, device: 'desktop' | 'mobile') =>
  page.locator(`[data-navigation-device="${device}"]`);
const bottomBar = (page: Page) => page.locator('[data-slot="bottom-nav"]');
const menuButton = (page: Page) => page.locator('[data-slot="sidebar-trigger"]');

test('Settings, Navigation: the side menu, the bottom bar or both, per device', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const admin = await apiSignIn(ADMIN, GLOBEX);
  await setFeatureOverride('globex', FEATURE, true);
  try {
    await waitForFeature(admin, true);
    await signIn(page, ADMIN, GLOBEX);
    await page.goto(`http://${GLOBEX}/settings/navigation`);
    await expect(page.getByRole('heading', { name: 'Navigation', level: 1 })).toBeVisible();

    // As seeded: the side menu on both device classes, no bottom bar.
    await expect(card(page, 'desktop')).toHaveAttribute('data-navigation-mode', 'side');
    await expect(card(page, 'mobile')).toHaveAttribute('data-navigation-mode', 'side');
    await expect(menuButton(page)).toBeVisible();
    await expect(bottomBar(page)).toHaveCount(0);
    // The only navigation that is on cannot be switched off.
    await expect(card(page, 'desktop').getByRole('switch', { name: 'Side menu' })).toBeDisabled();
    await scanBoth(page, 'navigation settings');

    // Desktop: both. The bar appears beside the side menu without a reload.
    await card(page, 'desktop').getByRole('switch', { name: 'Bottom bar' }).click();
    await expect(card(page, 'desktop')).toHaveAttribute('data-navigation-mode', 'both');
    await expect(bottomBar(page)).toBeVisible();
    await expect(menuButton(page)).toBeVisible();

    // Desktop: the bottom bar alone. The side menu and its button go.
    await card(page, 'desktop').getByRole('switch', { name: 'Side menu' }).click();
    await expect(card(page, 'desktop')).toHaveAttribute('data-navigation-mode', 'bottom');
    await expect(menuButton(page)).toHaveCount(0);
    await expect(bottomBar(page)).toBeVisible();
    await expect(bottomBar(page)).toHaveAttribute('data-floating', 'true');
    await scanBoth(page, 'navigation settings with the bottom bar');

    // The bar opens a page in the app, and marks it as the open one.
    const first = bottomBar(page).getByRole('link').first();
    const href = await first.getAttribute('href');
    expect(href).toMatch(/^\/p\//);
    await first.click();
    await expect(page).toHaveURL(`http://${GLOBEX}${href}`);
    await expect(bottomBar(page).getByRole('link').first()).toHaveAttribute('aria-current', 'page');

    // The phone keeps its own choice: still the side menu behind its button, no bar.
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(bottomBar(page)).toHaveCount(0);
    await expect(menuButton(page)).toBeVisible();

    // The stored values, as the server answers them to the member.
    expect((await admin.call('me.get')).data.navigation).toEqual({
      desktop: 'bottom',
      mobile: 'side',
    });
  } finally {
    await resetNavigation(admin);
    await setFeatureOverride('globex', FEATURE, false);
    await waitForFeature(admin, false);
  }
});
