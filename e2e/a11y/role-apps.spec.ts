// Accessibility scans of the screens of the role apps and the upgrade review (step T04S18; later
// steps add their screens to this file): the review of one tenant's upgrade, with units on it
// (T04S18); the builder for many roles on globex (T04S19): the page settings with the role picker
// open, the block panel with "Visible to roles", the roles editor with the order and home page
// controls and the "Copy this role's app" dialog, and the preview bar with "Live actions" and
// "View as" open. Each is scanned in the default language and in the test language.
import { expect, type Page, test } from '@playwright/test';
import { ADMIN, signInStaff } from '../admin/helpers';
import { apiSignIn, call, signIn, tenantHost, unique } from '../helpers';
import { scan, scanBoth } from './scan';

test.use({ viewport: { width: 1600, height: 1000 } });

type Node = { id: string; type: string; settings?: Record<string, unknown>; children?: Node[] };
type PageObject = { id: string; kind: string; key: string; body: { root: Node } };

const withText = (n: Node, en: string): Node => ({
  ...n,
  settings: { ...n.settings, text: { en } },
});

test('upgrade review with units', async ({ page }) => {
  test.setTimeout(150_000);
  await signInStaff(page, 'owner');
  const suffix = unique('ra')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
  const subdomain = unique('a11yrev');
  const email = `${unique('owner')}@example.test`;
  const made = await call(page, ADMIN, 'tenants.create', {
    name: `Company ${subdomain}`,
    subdomain,
    ownerEmail: email,
    planKey: 'standard',
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  const templateId: string = (await call(page, ADMIN, 'templates.list')).data.templates.find(
    (t: { key: string }) => t.key === 'crm',
  ).id;

  // The tenant changes the top text of the dashboard; the template changes it too, with a text
  // long enough to be folded, and the review has a unit with three values.
  const owner = await apiSignIn(email, tenantHost(subdomain));
  const start = (await owner.call('builder.draftGet')).data;
  const objects: PageObject[] = start.layers.flatMap(
    (l: { doc: { objects: PageObject[] } }) => l.doc.objects,
  );
  const dashboard = objects.find((o) => o.kind === 'page' && o.key === 'dashboard') as PageObject;
  const applied = await owner.call('builder.draftApply', {
    expectedRev: start.draft.rev,
    ops: [
      {
        op: 'update',
        id: dashboard.id,
        body: { ...dashboard.body, root: withText(dashboard.body.root, `Ours ${suffix}`) },
      },
    ],
  });
  expect(applied.status, JSON.stringify(applied.data)).toBe(200);
  const published = await owner.call('builder.publish', {
    baseVersion: start.draft.baseVersion,
    expectedRev: applied.data.rev,
  });
  expect(published.status, JSON.stringify(published.data)).toBe(200);
  const draft = (await call(page, ADMIN, 'templates.draftGet', { templateId })).data;
  const tpl = (draft.doc.objects as PageObject[]).find(
    (o) => o.kind === 'page' && o.key === 'dashboard',
  ) as PageObject;
  const edited = await call(page, ADMIN, 'templates.draftApply', {
    templateId,
    draftRev: 0,
    ops: [
      {
        op: 'update',
        id: tpl.id,
        body: {
          ...tpl.body,
          root: withText(tpl.body.root, `Theirs ${suffix} ${'and a long sentence '.repeat(8)}`),
        },
      },
    ],
  });
  expect(edited.status, JSON.stringify(edited.data)).toBe(200);
  const next = await call(page, ADMIN, 'templates.publish', { templateId });
  expect(next.status, JSON.stringify(next.data)).toBe(200);

  await page.goto(
    `http://${ADMIN}/upgrades/review?tenantId=${made.data.id}&templateId=${templateId}&version=${next.data.version}`,
  );
  await expect(page.locator('[data-slot="review-unit"]').first()).toBeVisible();
  await scanBoth(page, 'upgrade review');
});

// --- The builder for many roles (T04S19), on globex. globex has no search box in its header (a
// known finding that track T00 repairs), so the builder screens can be scanned whole. Nothing is
// written: every screen is only opened.
const GLOBEX = tenantHost('globex');

const section = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name, exact: true });

async function openBuilder(page: Page, name: string): Promise<void> {
  await signIn(page, 'admin@globex.test', GLOBEX);
  await page.goto(`http://${GLOBEX}/builder`);
  await section(page, name).click();
}

const setLanguage = (page: Page, lang: string) =>
  page.locator('select[aria-label]').filter({ hasText: 'ar-XB' }).selectOption(lang);

/**
 * Scans a screen whose open part (a list, a dialog) closes when the language is chosen: `show`
 * opens it, `hide` closes it again, and each language is scanned with it open.
 */
async function scanShown(
  page: Page,
  label: string,
  show: () => Promise<void>,
  hide: () => Promise<void>,
): Promise<void> {
  await show();
  await scan(page, `${label} (en)`);
  await hide();
  await setLanguage(page, 'ar-XB');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await show();
  await scan(page, `${label} (ar-XB)`);
  await hide();
  await setLanguage(page, 'en');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
}

test('page settings with the role picker open', async ({ page }) => {
  test.setTimeout(120_000);
  await openBuilder(page, 'Pages');
  await page.locator('[data-slot="page-list"]').getByRole('button', { name: 'Dashboard' }).click();
  await expect(page.locator('[data-slot="page-settings"]')).toBeVisible();
  const picker = () => page.locator('[data-slot="page-settings"] [data-slot="role-picker"]');
  await scanShown(
    page,
    'page settings with the role picker',
    async () => {
      const details = page.locator('[data-slot="page-settings"]');
      if (!(await details.evaluate((d) => (d as HTMLDetailsElement).open))) {
        await details.locator('summary').click();
      }
      await picker().getByRole('combobox').click();
      await expect(picker().getByRole('listbox')).toBeVisible();
    },
    async () => {
      await picker().getByRole('combobox').press('Escape');
      await expect(picker().getByRole('listbox')).toHaveCount(0);
    },
  );
});

test('block panel with "Visible to roles"', async ({ page }) => {
  test.setTimeout(120_000);
  await openBuilder(page, 'Pages');
  await page.locator('[data-slot="page-list"]').getByRole('button', { name: 'Dashboard' }).click();
  const roles = page.locator('[data-slot="block-roles"]');
  await expect(roles).toBeVisible();
  await expect(roles.locator('[data-slot="role-picker"]')).toBeVisible();
  await scanBoth(page, 'block panel');
  await scanShown(
    page,
    'block panel with the role list open',
    async () => {
      await roles.getByRole('combobox').click();
      await expect(roles.getByRole('listbox')).toBeVisible();
    },
    async () => {
      await roles.getByRole('combobox').press('Escape');
      await expect(roles.getByRole('listbox')).toHaveCount(0);
    },
  );
});

test('roles editor with order, home page, the seven grants and the copy dialog', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openBuilder(page, 'Roles');
  await page.locator('[data-slot="role-list"] [data-role-key="sales"]').click();
  const app = page.locator('[data-slot="role-app"]');
  await expect(app.getByRole('button', { name: 'Move earlier' })).toBeVisible();
  await expect(app.getByLabel('Home page', { exact: true })).toBeVisible();
  await expect(page.locator('[data-slot="role-grants"] input[type="checkbox"]')).toHaveCount(7);
  // The lines of a quote follow their quote in `sales` (a link rule), and globex has no
  // `access.rules`: the server refuses a copy of this role, so its button is off and says why.
  const copyOpen = page.locator('[data-slot="role-copy-open"]');
  await expect(copyOpen).toBeDisabled();
  await expect(copyOpen).toHaveAccessibleDescription(
    /^This role has rules by unit, colleague or link, and your plan does not include them\./,
  );
  await expect(page.locator('[data-slot="role-copy-missing"]')).toBeVisible();
  await scanBoth(page, 'roles editor');

  // `viewer` has no such rule and can be copied. The dialog is named by its title, which the test
  // language changes.
  await page.locator('[data-slot="role-list"] [data-role-key="viewer"]').click();
  await expect(copyOpen).toBeEnabled();
  await expect(page.locator('[data-slot="role-copy-missing"]')).toHaveCount(0);
  const dialog = page.getByRole('dialog');
  await scanShown(
    page,
    'copy dialog',
    async () => {
      await copyOpen.click();
      await expect(dialog).toBeVisible();
    },
    async () => {
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    },
  );
});

test('preview bar with "Live actions" and "View as" open', async ({ page }) => {
  test.setTimeout(120_000);
  await openBuilder(page, 'Pages');
  await page.locator('[data-slot="page-list"]').getByRole('button', { name: 'Dashboard' }).click();
  await page.getByRole('button', { name: 'Preview' }).click();
  const bar = page.locator('[data-slot="preview-bar"]');
  await expect(bar.getByRole('switch', { name: 'Live actions' })).toBeVisible();
  const viewAs = page.locator('[data-slot="preview-view-as"]');
  await expect(viewAs.locator('[data-slot="role-picker"]')).toBeVisible();
  await scanBoth(page, 'preview bar');
  await scanShown(
    page,
    'preview bar with "View as" open',
    async () => {
      await viewAs.getByRole('combobox').click();
      await expect(viewAs.getByRole('listbox')).toBeVisible();
    },
    async () => {
      await viewAs.getByRole('combobox').press('Escape');
      await expect(viewAs.getByRole('listbox')).toHaveCount(0);
    },
  );
});

// --- The modal window (T04S20), on the gallery tenant. The gallery has no search box in its
// header, so the page is scanned whole with the window open, in both languages.
test('the open modal window on the gallery tenant', async ({ page }) => {
  test.setTimeout(120_000);
  const GALLERY = tenantHost('gallery');
  await signIn(page, 'admin@gallery.test', GALLERY);
  const { data } = await call(page, GALLERY, 'config.resolved');
  const modalPage = (data.config.pages as { key: string; id: string }[]).find(
    (p) => p.key === 'x_modal',
  );
  await page.goto(`http://${GALLERY}/p/${modalPage?.id}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Modal' })).toBeVisible();
  const dialog = page.getByRole('dialog');
  await scanShown(
    page,
    'modal window',
    async () => {
      await page.getByRole('main').getByRole('button', { name: 'Open window' }).click();
      await expect(dialog).toBeVisible();
    },
    async () => {
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    },
  );
});

// --- The theme editor (T04S22), on globex (no search box in its header). Nothing is written: the
// section is only opened and scanned whole, in both languages.
test('the theme section on globex', async ({ page }) => {
  test.setTimeout(120_000);
  await openBuilder(page, 'Theme');
  const editor = page.locator('[data-slot="theme-editor"]');
  await expect(editor).toBeVisible();
  await expect(editor.getByLabel('App name', { exact: true })).toBeVisible();
  await expect(editor.locator('[data-slot="theme-icon"] input[type="file"]')).toBeVisible();
  await scanBoth(page, 'theme editor');
});
