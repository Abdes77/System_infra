// What the journeys through the money and data settings share: the signed-in admin of `gallery`,
// the scan of a state a journey passes, and a company for a test that needs one. Every spec file
// works on its own: nothing here depends on another file having run (e2e/README.md).
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { type Browser, expect, type Page } from '@playwright/test';
import { findings } from './a11y/scan';
import { call, signIn, tenantHost } from './helpers';

const GALLERY = tenantHost('gallery');
/** The session of the admin as Playwright keeps it; `.tmp/` is not in git. */
const STATE = join(import.meta.dirname, '..', '.tmp', 'e2e-gallery-admin.json');

/**
 * A page signed in as `admin@gallery.test`, on `gallery`, with reduced motion. The first call signs
 * in and keeps the session; a later file opens it and asks once whether it still counts: every run
 * starts from a new database, and a test may have ended the session. Close it with
 * `page.context().close()`.
 */
export async function adminOfGallery(browser: Browser): Promise<Page> {
  const kept = existsSync(STATE);
  const context = await browser.newContext({
    reducedMotion: 'reduce',
    ...(kept ? { storageState: STATE } : {}),
  });
  const page = await context.newPage();
  if (kept && (await call(page, GALLERY, 'me.get')).status === 200) return page;
  await context.clearCookies();
  await signIn(page, 'admin@gallery.test', GALLERY);
  mkdirSync(dirname(STATE), { recursive: true });
  await context.storageState({ path: STATE });
  return page;
}

/** Goes to an address inside the app, as a link does: the page is not loaded anew. */
export async function goTo(page: Page, path: string): Promise<void> {
  await page.evaluate((to) => window.history.pushState(null, '', to), path);
}

/**
 * Scans the page as it is, once its animations are over (one that repeats for ever, as a waiting
 * sign does, has no end and is not waited for). A finding fails the test at its end, as `scan` of
 * `e2e/a11y/scan.ts` does.
 */
export async function scanState(page: Page, label: string): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (a) => a.playState !== 'running' || a.effect?.getComputedTiming().endTime === Infinity,
      ),
  );
  const found = await findings(page);
  expect.soft(found, `${label}: accessibility findings\n${found.join('\n')}`).toEqual([]);
}

export interface Company {
  id: string;
  code: string;
  name: string;
  country: string | null;
  baseCurrency: string;
  isDefault: boolean;
  archivedAt: string | null;
}

/**
 * A company with a country, made through the API when `gallery` has none (the default company the
 * workspace starts with has no country). A company cannot be removed: it stays.
 */
export async function ensureCompany(page: Page): Promise<Company> {
  const listed = await call(page, GALLERY, 'money.entities.list');
  expect(listed.status).toBe(200);
  const usable = (listed.data.entities as Company[]).filter(
    (e) => e.country !== null && e.archivedAt === null,
  );
  const found = usable.find((e) => e.isDefault) ?? usable[0];
  if (found) return found;
  const made = await call(page, GALLERY, 'money.entities.create', {
    code: 'GALLERY',
    name: 'Gallery AB',
    country: 'SE',
    baseCurrency: 'SEK',
  });
  expect(made.status).toBe(200);
  return made.data as Company;
}
