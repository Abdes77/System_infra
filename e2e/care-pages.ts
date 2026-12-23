// How the browser tests of the pages that look after customers read a state (autobuild/SPEC.md of
// track TUI19, section 8): `scanned` runs the accessibility scans of a named state inside a
// `test.step`, whose name the gates look for in Playwright's record, and `picture` keeps what the
// owner is shown.
//   CARE_FULL=1      every state in all four combinations of width and language too
//   CARE_PICTURES=1  writes the pictures into docs/pictures/TUI19
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { scanEverywhere, scanOpen, scanTwice } from './plan-pages';

const FULL = process.env.CARE_FULL === '1';
const PICTURES = process.env.CARE_PICTURES === '1';

/** A run that reads more than the suites do. It only adds steps, it leaves none out. */
export const fullRun = FULL || PICTURES;

/**
 * The states that the suites too read in all four combinations, as many as the seconds of section 8
 * allow; each costs about 1.7 s more than two readings.
 */
export const fourTimes: ReadonlySet<string> = new Set<string>([]);

/** Reads the state `name` as it stands, twice or four times; an open dialog stays open. */
export async function scanned(page: Page, name: string): Promise<void> {
  await test.step(`scan: ${name}`, async () => {
    if (fourTimes.has(name)) await scanEverywhere(page, name);
    else if ((await page.getByRole('dialog').count()) > 0) await scanOpen(page, name);
    else await scanTwice(page, name);
  });
  if (FULL) await test.step(`scan: ${name}-full`, () => scanEverywhere(page, `${name}-full`));
}

const DIR = join(import.meta.dirname, '..', 'docs', 'pictures', 'TUI19');
const DESKTOP = { width: 1600, height: 1000 };
const PHONE = { width: 390, height: 844 };

/** Keeps the page as it stands, at desktop and phone width; only with `CARE_PICTURES=1`. */
export async function picture(page: Page, name: string): Promise<void> {
  if (!PICTURES) return;
  await test.step(`picture: ${name}`, async () => {
    mkdirSync(DIR, { recursive: true });
    for (const [form, size] of [
      ['desktop', DESKTOP],
      ['phone', PHONE],
    ] as const) {
      await page.setViewportSize(size);
      // The frame of the console changes its form with the width; the title stands in both.
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.screenshot({
        path: join(DIR, `${name}-${form}.jpg`),
        type: 'jpeg',
        quality: 70,
        fullPage: true,
        animations: 'disabled',
      });
    }
    await page.setViewportSize(DESKTOP);
  });
}
