// Pictures of a screen inside a browser flow, and the proof that it fits a phone: see
// e2e/README.md. Nothing is written unless `PICTURES_DIR` is set.
import { join } from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

/** Two frames, so the page has laid itself out for the new viewport. */
const settle = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );

async function shoot(page: Page, path: string): Promise<void> {
  await page.screenshot({ path, type: 'jpeg', quality: 75, animations: 'disabled' });
}

/**
 * Fails when the open page scrolls sideways at 390 by 844. With `PICTURES_DIR` set it also writes
 * the visible page as `<name>-desktop.jpg` (1440 by 900) and `<name>-phone.jpg` (390 by 844). The
 * viewport is put back afterwards, also after a failure. `only` one of the two is for a state that
 * does not live through the change of width, as a menu of a table's row that is a card on a phone.
 * `show` is what the pictures are of: it is scrolled to when the window does not hold it.
 */
export async function picture(
  page: Page,
  name: string,
  { only, show }: { only?: 'desktop' | 'phone'; show?: Locator } = {},
): Promise<void> {
  const dir = process.env.PICTURES_DIR;
  const before = page.viewportSize();
  if (!before) throw new Error('picture: the page has no fixed viewport to put back');
  try {
    if (dir && only !== 'phone') {
      await page.setViewportSize(DESKTOP);
      await settle(page);
      await show?.scrollIntoViewIfNeeded();
      await shoot(page, join(dir, `${name}-desktop.jpg`));
    }
    if (only === 'desktop') return;
    await page.setViewportSize(PHONE);
    await settle(page);
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    if (dir) {
      await show?.scrollIntoViewIfNeeded();
      await shoot(page, join(dir, `${name}-phone.jpg`));
    }
    expect(
      scrollWidth,
      `picture ${name}: the page scrolls sideways at ${PHONE.width} px (${scrollWidth} px wide, ${clientWidth} px visible)`,
    ).toBeLessThanOrEqual(clientWidth);
  } finally {
    await page.setViewportSize(before);
  }
}
