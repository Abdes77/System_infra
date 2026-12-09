// The theme editor in one session, on acme: the admin sets the app's name, short name and primary
// colour and uploads a square image as the app icon; the preview draws the colour on its own
// element only; after the publish the sign-in page of acme (a fresh browser context) shows the new
// name and the manifest of acme's host carries the new name and the icon files, while globex's
// does not; a rollback in the version history brings the old name back. The `finally` rolls the
// configuration back to the version before when the test fails half-way.
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { type ApiSession, api, apiSignIn, call, signIn, tenantHost, unique } from './helpers';

const ACME = tenantHost('acme');
const GLOBEX = tenantHost('globex');
const ICON = join(import.meta.dirname, '..', 'apps', 'client', 'public', 'icon-512.png');
const COLOR = '#7c3aed';

type DraftObject = { id: string; kind: string; key: string; body?: Record<string, unknown> };
type Draft = { draft: { open: boolean; rev: number; doc: { objects: DraftObject[] } } };
type Manifest = {
  name: string;
  short_name: string;
  theme_color: string;
  icons: { src: string; sizes: string; purpose?: string }[];
};

const manifestOf = async (host: string): Promise<Manifest> => {
  const res = await api(host, '/api/manifest.webmanifest');
  expect(res.status).toBe(200);
  return (await res.json()) as Manifest;
};

const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name, exact: true });

test('the admin edits the theme: preview, publish, the sign-in page and the manifest, rollback', async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const session: ApiSession = await apiSignIn('admin@acme.test', ACME);
  const start = (await session.call('builder.draftGet')).data as Draft;
  if (start.draft.open) {
    await session.call('builder.draftDiscard', { expectedRev: start.draft.rev });
  }
  const versionsOf = async () =>
    (await session.call('builder.versions')).data.versions as { version: number }[];
  const publishedBefore = (await versionsOf())[0]?.version as number;
  expect(publishedBefore).toBeGreaterThan(0);
  let rolledBack = false;

  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await signIn(page, 'admin@acme.test', ACME);
    const nameBefore = (await call(page, ACME, 'branding.get')).data.name as string;
    const globexBefore = await manifestOf(GLOBEX);
    const suffix = unique('t')
      .replace(/[^a-z0-9]/gi, '')
      .toLowerCase()
      .slice(0, 8);
    const appName = `Acme ${suffix}`;
    const shortName = `Ac ${suffix}`.slice(0, 12);

    await page.goto(`http://${ACME}/builder`);
    await tab(page, 'Theme').click();
    const editor = page.locator('[data-slot="theme-editor"]');
    await expect(editor).toBeVisible();

    // --- Name, short name and the primary colour.
    await editor.getByLabel('App name', { exact: true }).fill(appName);
    await editor.getByLabel('Short name', { exact: true }).fill(shortName);
    await editor.getByLabel('Primary colour', { exact: true }).fill(COLOR);
    await expect(
      editor.locator('[data-slot="theme-primary"] [data-slot="theme-ratio"]'),
    ).toContainText('to 1');

    // --- The icon: a square image of 512 by 512 pixels becomes the three icon files.
    await editor.locator('[data-slot="theme-icon"] input[type="file"]').setInputFiles(ICON);
    await expect(editor.getByRole('img', { name: 'The current app icon' })).toBeVisible();

    const themeInDraft = async () =>
      ((await session.call('builder.draftGet')).data as Draft).draft.doc.objects.filter(
        (o) => o.kind === 'theme',
      );
    await expect
      .poll(async () => {
        const themes = await themeInDraft();
        const body = themes[0]?.body as
          | { appName?: string; colors?: { primary?: string }; icons?: object }
          | undefined;
        return `${themes.length}:${body?.appName}:${body?.colors?.primary}:${body?.icons ? 'icons' : ''}`;
      })
      .toBe(`1:${appName}:${COLOR}:icons`);
    await expect(page.locator('[data-slot="draft-state"]')).toHaveText('Unpublished changes');
    // The app still answers from the published version.
    expect((await call(page, ACME, 'branding.get')).data.name).toBe(nameBefore);

    // --- The preview draws the colour on its own element only.
    const rootColor = () =>
      page.evaluate(() => document.documentElement.style.getPropertyValue('--primary').trim());
    const published = await rootColor();
    expect(published).not.toBe(COLOR);
    await page.getByRole('button', { name: 'Preview' }).click();
    const preview = page.locator('[data-slot="preview-page"]');
    await expect(preview).toBeVisible();
    await expect
      .poll(() => preview.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--primary')))
      .toBe(COLOR);
    expect(await rootColor()).toBe(published);
    await page.getByRole('button', { name: 'Back to the editor' }).click();

    // --- Publish; a fresh browser context sees the new name on the sign-in page.
    await page.getByRole('button', { name: 'Publish' }).click();
    await expect(page.locator('[data-slot="draft-state"]')).toHaveText('No unpublished changes');
    const fresh = await browser.newContext();
    try {
      const visitor = await fresh.newPage();
      await visitor.goto(`http://${ACME}/login`);
      await expect(visitor.getByText(appName, { exact: true })).toBeVisible();
    } finally {
      await fresh.close();
    }

    // --- The manifest of acme's host carries the name and the icons; globex's does not.
    const manifest = await manifestOf(ACME);
    expect(manifest.name).toBe(appName);
    expect(manifest.short_name).toBe(shortName);
    expect(manifest.theme_color).toBe(COLOR);
    const files = manifest.icons.filter((i) => i.src.startsWith('/api/files/'));
    expect(files.length).toBeGreaterThanOrEqual(2);
    expect(new Set(files.map((i) => i.sizes))).toEqual(new Set(['192x192', '512x512']));
    const other = await manifestOf(GLOBEX);
    expect(other).toEqual(globexBefore);
    expect(other.name).not.toBe(appName);
    expect(other.icons.some((i) => i.src.startsWith('/api/files/'))).toBe(false);
    // The icon files are served.
    const served = await api(ACME, files[0]?.src as string);
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/png');

    // --- Roll back to the version before: the old name is back.
    await page.goto(`http://${ACME}/builder`);
    await tab(page, 'Versions').click();
    await page
      .getByRole('button', { name: `Roll back to version ${publishedBefore}`, exact: true })
      .click();
    await page
      .locator('[data-slot="rollback-confirm"]')
      .getByRole('button', { name: `Confirm rollback to version ${publishedBefore}` })
      .click();
    await expect(page.locator('[data-slot="versions-done"]')).toBeVisible();
    rolledBack = true;
    expect((await call(page, ACME, 'branding.get')).data.name).toBe(nameBefore);
    expect((await manifestOf(ACME)).name).not.toBe(appName);
    const again = await browser.newContext();
    try {
      const visitor = await again.newPage();
      await visitor.goto(`http://${ACME}/login`);
      await expect(visitor.getByText(nameBefore, { exact: true })).toBeVisible();
      await expect(visitor.getByText(appName, { exact: true })).toHaveCount(0);
    } finally {
      await again.close();
    }
  } finally {
    await context.close();
    const draft = (await session.call('builder.draftGet')).data as Draft;
    if (draft.draft.open) {
      await session.call('builder.draftDiscard', { expectedRev: draft.draft.rev });
    }
    if (!rolledBack && ((await versionsOf())[0]?.version ?? 0) > publishedBefore) {
      await session.call('builder.rollback', { toVersion: publishedBefore });
    }
  }
});
