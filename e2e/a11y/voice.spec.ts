// The page Voice (TAS3S06b, autobuild/SPEC.md Q46.77) on the gallery, which has its two features
// from tools/e2e/reset.mjs: an administrator switches the keeping of recordings on, speaks twice
// (the speech stand-in hears the fixtures), sees both and removes one, all by keyboard; a member
// sees neither the switch nor anyone's recording. The page is scanned empty and full, in both
// languages, at phone width and with its dialog open. Everything is put back at the end.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { type ApiSession, apiSignIn, call, signIn, tenantHost } from '../helpers';
import { scan, scanBoth } from './scan';

const GALLERY = tenantHost('gallery');
const ADMIN = 'admin@gallery.test';
const KEEP = 'voice.keep_recordings';
const FIXTURES = join(import.meta.dirname, '../../packages/server/test/voice/fixtures');

test.use({ viewport: { width: 1400, height: 900 } });

/** Removes the administrator's recordings and the workspace's own value of the setting. */
async function putBack(admin: ApiSession): Promise<void> {
  const kept = await admin.call('voice.recordingList', { limit: 100 });
  for (const { id } of (kept.data?.recordings ?? []) as { id: string }[]) {
    await admin.call('voice.recordingRemove', { id });
  }
  const view = await admin.call('settings.module.get', { module: 'assistant' });
  const setting = (
    (view.data?.settings ?? []) as { key: string; tenantVersion: number | null }[]
  ).find((s) => s.key === KEEP);
  if (setting && setting.tenantVersion !== null) {
    await admin.call('settings.module.reset', {
      module: 'assistant',
      key: KEEP,
      expectedVersion: setting.tenantVersion,
    });
  }
}

/** Has the administrator say one of the fixtures; the page's own session sends it. */
async function speak(page: Page, file: string, contentType: string): Promise<void> {
  const audio = readFileSync(join(FIXTURES, file)).toString('base64');
  const heard = await call(page, GALLERY, 'voice.transcribe', { audio, contentType });
  expect(heard.status, file).toBe(200);
  expect(heard.data.kept, file).toBe(true);
}

test('Voice: the switch, and removing one of my own recordings', async ({ page, browser }) => {
  test.setTimeout(60_000);
  const admin = await apiSignIn(ADMIN, GALLERY);
  try {
    await putBack(admin);
    await signIn(page, ADMIN, GALLERY);

    // Through the menu to the page: off, and nothing kept.
    await page.goto(`http://${GALLERY}/`);
    await page.locator('[data-slot="user-menu"]').click();
    await page.getByRole('menuitem', { name: 'Voice', exact: true }).click();
    await expect(page).toHaveURL(`http://${GALLERY}/settings/voice`);
    await expect(page.getByRole('heading', { name: 'Voice', level: 1 })).toBeVisible();
    const keep = page.getByRole('switch', { name: 'Keep voice recordings' });
    await expect(keep).not.toBeChecked();
    await expect(page.getByText('You have no kept recordings.')).toBeVisible();
    await scanBoth(page, 'voice, off and empty');

    // On, by keyboard: saved, and the focus stays on the switch.
    await keep.focus();
    await page.keyboard.press('Space');
    await expect(page.getByText('Saved.', { exact: true })).toBeVisible();
    await expect(keep).toBeChecked();
    await expect(keep).toBeFocused();
    await expect(
      page.getByText('This workspace keeps voice recordings for 30 days.'),
    ).toBeVisible();

    await speak(page, 'beep.webm', 'audio/webm');
    await speak(page, 'beep.ogg', 'audio/ogg');
    await page.reload();
    const rows = page.locator('[data-slot="voice-recording"]');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('Swedish');
    await expect(rows.last()).toContainText('English');
    await scanBoth(page, 'voice, two recordings');

    // A phone: nothing goes sideways, neither the page nor the table in its own box.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(rows).toHaveCount(2);
    const wider = await page.evaluate(() =>
      [document.documentElement, ...document.querySelectorAll('[data-slot="table-container"]')].map(
        (box) => box.scrollWidth - box.clientWidth,
      ),
    );
    expect(wider).toEqual([0, 0]);
    await scan(page, 'voice, phone');

    // Remove one by keyboard alone: the dialog opens on "Cancel", "Remove" is the next stop.
    await rows
      .first()
      .getByRole('button', { name: /^Remove: / })
      .focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Remove this recording?' });
    await expect(dialog).toBeVisible();
    await scan(page, 'voice, remove dialog');
    // Right to left it is in the middle of the phone too, not half outside.
    const turn = (dir: string) =>
      page.evaluate((to) => document.documentElement.setAttribute('dir', to), dir);
    await turn('rtl');
    await expect
      .poll(async () => {
        const box = await dialog.boundingBox();
        return box && Math.round(box.x + box.width / 2);
      })
      .toBe(195);
    await turn('ltr');
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Remove', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('English');
    await expect(
      page.getByRole('status').filter({ hasText: 'The recording was removed.' }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Your recordings' })).toBeFocused();

    // A member of the same workspace: no switch, and no trace of the administrator's recording.
    const context = await browser.newContext();
    try {
      await signIn(context, 'member@gallery.test', GALLERY);
      const other = await context.newPage();
      await other.goto(`http://${GALLERY}/settings/voice`);
      await expect(other.getByText('You have no kept recordings.')).toBeVisible();
      await expect(
        other.getByText('This workspace keeps voice recordings for 30 days.'),
      ).toBeVisible();
      await expect(other.getByRole('switch')).toHaveCount(0);
      await expect(other.locator('[data-slot="voice-recording"]')).toHaveCount(0);
    } finally {
      await context.close();
    }
  } finally {
    await putBack(admin);
  }
});
