// The page Today, where `/` leads (TUI01S06), and the frame (TUI01S04, S05): the open user menu and "More", the bar of the main button and the open
// Ask panel on a phone, `/settings` and the page of a locked module (scans in English and
// `ar-XB`), and the safe area of what is drawn outside the frame. The module page is reached by
// answering `me/get` and `shell/module` in the browser. The page of a record (TUI01S20), with pictures.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { call, expectToday, signIn, tenantHost } from '../helpers';
import { expectNoSideways } from '../second-factor/scans';
import { scan, scanBoth } from './scan';

const ACME = tenantHost('acme');
const WIDE = { width: 1400, height: 900 };
const PHONE = { width: 390, height: 844 };

/**
 * Answers `me/get` with the server's answer changed by `change`. The answer is read in the page
 * first: a request from Node would not resolve `*.localhost`.
 */
async function changeMe(page: Page, change: (me: Record<string, unknown>) => void) {
  const me = (await call(page, ACME, 'me.get')).data as Record<string, unknown>;
  change(me);
  await page.route('**/api/rpc/me/get', (route) => route.fulfill({ json: { json: me } }));
}

type Entry = Record<string, unknown>;
type Shell = { settings: Entry[]; menu: Entry[] };

const setLanguage = async (page: Page, lang: string) => {
  await page.locator('select[aria-label]').filter({ hasText: 'ar-XB' }).selectOption(lang);
  await expect(page.locator('html')).toHaveAttribute('dir', lang === 'en' ? 'ltr' : 'rtl');
};

/** Scans a screen with a part open that closes when the language is chosen. */
async function scanOpen(page: Page, label: string, button: Locator): Promise<void> {
  for (const lang of ['en', 'ar-XB']) {
    await setLanguage(page, lang);
    await button.click();
    await expect(page.getByRole('menu')).toBeVisible();
    await scan(page, `${label} (${lang})`);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(button).toBeFocused();
  }
  await setLanguage(page, 'en');
}

test('the open user menu, "More", Settings and the page of a locked module', async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize(WIDE);
  await signIn(page, 'admin@acme.test', ACME);
  await page.goto(`http://${ACME}/`);
  await expectToday(page, ACME, 'Acme');
  const waiting = page.locator('[data-slot="list-block"]').first().locator('tbody tr');
  await expect(waiting.first()).toBeVisible();
  await expect(page.locator('[data-slot="figure-value"]').getByText('…')).toHaveCount(0);
  await scanBoth(page, 'Today, wide');
  // A row opens in the drawer.
  await waiting.first().click();
  await expect(page.getByRole('dialog').locator('[data-slot="detail-block"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.setViewportSize(PHONE);
  await expect(page.locator('[data-slot="top-brand"]')).toBeVisible();
  await scanBoth(page, 'Today, phone');
  await page.setViewportSize(WIDE);
  const userMenu = page.locator('[data-slot="user-menu"]');
  await expect(userMenu).toBeVisible();
  await scanOpen(page, 'the open user menu', userMenu);
  // A press outside closes it and opens nothing underneath: the press is on a link of the side
  // menu that leads to another page than the open one.
  const address = page.url();
  const other = page
    .locator('[data-slot="sidebar"] a[href^="/p/"]:not([aria-current="page"]):visible')
    .first();
  const spot = await other.boundingBox();
  if (!spot) throw new Error('no link to another page in the side menu');
  await userMenu.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(userMenu).toBeFocused();
  // A page that the press had opened would be on its way by now.
  await page.waitForTimeout(500);
  expect(page.url()).toBe(address);
  // The same press, with no menu open, does open that page: the link was under the press.
  await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2);
  await expect(page).not.toHaveURL(address);

  await page.goto(`http://${ACME}/settings`);
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await scanBoth(page, 'settings, wide');
  await page.setViewportSize(PHONE);
  await scanBoth(page, 'settings, phone');

  // "More": a bottom bar with more entries than fit.
  await changeMe(page, (me) => {
    me.navigation = { desktop: 'side', mobile: 'bottom' };
    const shell = me.shell as Shell;
    for (const n of [1, 2, 3, 4, 5]) {
      shell.menu.push({ key: `extra${n}`, labelKey: 'shell:domain.menu', to: '/settings' });
    }
  });
  // The bar with the page's main button above it, and the open Ask panel over the page. Nothing of
  // the chat is loaded before the first press.
  const { pages } = (await call(page, ACME, 'config.resolved')).data.config as {
    pages: { id: string; key: string }[];
  };
  const chatCode: string[] = [];
  page.on('request', (request) => {
    if (/blocks\/chat\/Component/.test(request.url())) chatCode.push(request.url());
  });
  await page.goto(`http://${ACME}/p/${pages.find((p) => p.key === 'company_list')?.id}`);
  const bar = page.locator('[data-slot="page-actions-bar"]');
  await expect(bar.getByRole('button')).toBeVisible();
  await expect(page.locator('[data-slot="list-block"] tbody tr').first()).toBeVisible();
  await scanBoth(page, 'the bar of the main button, phone');
  expect(chatCode).toEqual([]);
  const ask = page.locator('[data-slot="ask-button"]');
  const askPanel = page.locator('[data-ask-panel]');
  let answer = 'There are 12 deals.';
  await page.route('**/api/rpc/ai/ask', (route) =>
    route.fulfill({ json: { json: { answer, stopped: 'done' } } }),
  );
  const messages = askPanel.locator('[data-role]');
  for (const lang of ['en', 'ar-XB']) {
    await setLanguage(page, lang);
    await ask.click();
    await expect(askPanel.locator('input')).toBeFocused();
    if (lang === 'en') {
      await scan(page, 'the open Ask panel, no question yet (en)');
      await page.keyboard.type('How many deals are there?');
      await page.keyboard.press('Enter');
    }
    // The second time round the conversation of the first is still there.
    await expect(messages).toHaveCount(2);
    await scan(page, `the open Ask panel with a conversation (${lang})`);
    // A press in the panel leaves it open; Escape closes it and the button has the focus again.
    await askPanel.locator('[role="log"]').click();
    await askPanel.locator('input').focus();
    await page.keyboard.press('Escape');
    await expect(askPanel).toHaveCount(0);
    await expect(ask).toBeFocused();
  }
  await setLanguage(page, 'en');
  expect(chatCode.length).toBeGreaterThan(0);
  // A long conversation: each new message comes into sight from its start, also when the panel is
  // opened again, and the title, the close button and the input stay on the screen.
  // (Paragraphs: the chat reads an answer as Markdown, where a single line end is a space.)
  answer = Array.from({ length: 80 }, (_, line) => `Deal ${line}`).join('\n\n');
  await ask.click();
  const newest = () => messages.last().evaluate((el) => Math.round(el.getBoundingClientRect().top));
  for (const count of [4, 6]) {
    await askPanel.locator('input').fill('Which ones?');
    await page.keyboard.press('Enter');
    await expect(messages).toHaveCount(count);
    const top = (await askPanel.locator('[data-slot="ask-chat"]').boundingBox())?.y ?? 0;
    await expect.poll(newest).toBe(Math.round(top));
  }
  await askPanel.getByRole('button', { name: 'Close' }).click();
  await expect(askPanel).toHaveCount(0);
  await ask.click();
  await expect(askPanel.locator('input')).toBeInViewport({ ratio: 1 });
  await expect(askPanel.getByRole('heading', { name: 'Ask', exact: true })).toBeInViewport({
    ratio: 1,
  });
  await expect(messages.first()).not.toBeInViewport();
  await askPanel.getByRole('button', { name: 'Close' }).click({ trial: true });
  await page.keyboard.press('Escape');
  await expect(askPanel).toHaveCount(0);

  await page.goto(`http://${ACME}/`);
  const more = page.locator('[data-slot="bottom-nav-more"]');
  await expect(more).toBeVisible();
  await scanOpen(page, '"More"', more);
  await page.unroute('**/api/rpc/me/get');

  await changeMe(page, (me) => {
    const shell = me.shell as Shell;
    shell.settings = shell.settings.filter((e) => e.key !== 'domain');
    shell.settings.push({
      key: 'domain',
      labelKey: 'shell:domain.menu',
      to: '/module/domain',
      locked: 'plan',
    });
  });
  const price = { unitAmount: 2500, currency: 'eur', interval: 'month' };
  await page.route('**/api/rpc/shell/module', (route) =>
    route.fulfill({
      json: {
        json: {
          key: 'domain',
          labelKey: 'shell:domain.menu',
          aboutKey: 'shell:domain.about',
          icon: 'globe',
          reason: 'plan',
          plans: [{ key: 'standard', name: 'Standard', price }],
          current: null,
          canBuy: true,
          payer: null,
        },
      },
    }),
  );
  await page.goto(`http://${ACME}/module/domain`);
  await expect(page.locator('[data-slot="module-page"]')).toBeVisible();
  await scanBoth(page, 'module page, phone');
  await page.setViewportSize(WIDE);
  await scanBoth(page, 'module page, wide');
});

/** Where an element is, and how much it keeps free at its top and bottom. */
async function boxOf(element: Locator) {
  await expect(element).toBeVisible();
  return element.evaluate((el) => {
    const { top, bottom, left, right } = el.getBoundingClientRect();
    const { paddingTop, paddingBottom } = getComputedStyle(el);
    return { top, bottom, left, right, paddingTop, paddingBottom };
  });
}

test('with a notch, what is drawn outside the frame keeps the edges free', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize(PHONE);
  const cdp = await page.context().newCDPSession(page);
  const notch = (top: number, bottom: number) =>
    cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom } });
  // Reads the element without a notch, with one, and without again (a drawer's slide is over).
  async function around(element: Locator) {
    // A drawer slides in: its box counts once it stands.
    await element.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const before = await boxOf(element);
    await notch(47, 34);
    const during = await boxOf(element);
    await notch(0, 0);
    expect(await boxOf(element)).toEqual(before);
    return { before, during };
  }

  await page.goto(`http://${ACME}/login`);
  const layout = await around(page.locator('[data-slot="auth-layout"]'));
  expect(layout.before).toMatchObject({ paddingTop: '24px', paddingBottom: '24px' });
  expect(layout.during).toMatchObject({ paddingTop: '47px', paddingBottom: '34px' });

  await signIn(page, 'admin@acme.test', ACME);
  const config = (await call(page, ACME, 'config.resolved')).data.config as {
    pages: { id: string; key: string }[];
  };
  const dashboard = config.pages.find((p) => p.key === 'dashboard')?.id;
  await page.goto(`http://${ACME}/p/${dashboard}?drawer=${dashboard}`);
  const drawer = page.locator('[data-slot="sheet-content"]');
  const sheet = await around(drawer);
  expect(sheet.before).toMatchObject({ paddingTop: '0px', paddingBottom: '0px' });
  expect(sheet.during).toMatchObject({ paddingTop: '47px', paddingBottom: '34px' });
  const close = await around(drawer.getByRole('button', { name: 'Close' }));
  expect(close.before.top).toBe(16);
  expect(close.during.top).toBe(47 + 16);

  await changeMe(page, (me) => {
    me.locked = true;
    delete me.shell;
  });
  await page.goto(`http://${ACME}/billing`);
  const header = page.locator('header');
  const locked = await around(header);
  expect(locked.before.top).toBe(24);
  expect(locked.during.top).toBe(47);
  const main = await around(page.getByRole('main'));
  expect(main.during.bottom).toBeLessThanOrEqual(PHONE.height - 34);
});

test('the header fits a narrow phone, with a long name and right to left', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await signIn(page, 'admin@acme.test', ACME);
  await page.goto(`http://${ACME}/`);
  const header = page.locator('header').filter({ has: page.locator('[data-slot="user-menu"]') });
  const name = header.locator('[data-slot="top-brand"] span').last();
  const first = header.locator('[data-slot="sidebar-trigger"]');
  await expect(first).toBeVisible();
  await expect(header.locator('[data-slot="search-open"]')).toBeVisible();
  await expect(header.locator('[data-slot="ask-button"]')).toBeVisible();
  /** The brand and the controls in the order they are read: where each starts and ends. */
  const measure = () =>
    header.evaluate((el) => {
      const rtl = getComputedStyle(el).direction === 'rtl';
      const parts = [...el.querySelectorAll('[data-slot="top-brand"], button, select')];
      const { scrollWidth, clientWidth } = document.documentElement;
      return {
        window: clientWidth,
        wider: scrollWidth - clientWidth,
        parts: parts.map((part) => {
          const { left, right, width, height } = part.getBoundingClientRect();
          return {
            slot: part.getAttribute('data-slot') ?? part.tagName,
            named: !!(part.getAttribute('aria-label') ?? part.textContent)?.trim(),
            start: rtl ? clientWidth - right : left,
            end: rtl ? clientWidth - left : right,
            width,
            height,
          };
        }),
      };
    });
  for (const lang of ['en', 'ar-XB']) {
    await setLanguage(page, lang);
    for (const long of [false, true]) {
      if (long) {
        await name.evaluate((el) => {
          el.textContent = 'Globex International Trading and Installation Company';
        });
      }
      for (const width of [320, 360, 390]) {
        await page.setViewportSize({ width, height: 800 });
        await expect.poll(async () => (await measure()).window).toBe(width);
        const { wider, parts } = await measure();
        const at = `${lang}, ${width} px, ${long ? 'long' : 'short'} name: ${JSON.stringify(parts)}`;
        expect(wider, at).toBe(0);
        expect(parts.length, at).toBe(6);
        let before = 0;
        for (const part of parts) {
          // Inside the window, after the one before it, and with its name.
          expect(part.start, at).toBeGreaterThanOrEqual(before - 0.5);
          expect(part.end, at).toBeLessThanOrEqual(width);
          expect(part.named, at).toBe(true);
          // The language switch is a help of test environments, without the app's look.
          if (part.slot !== 'top-brand' && part.slot !== 'SELECT') {
            expect([part.width, part.height], at).toEqual([44, 44]);
          }
          before = part.end;
        }
        // The logo of the workspace is never cut off.
        expect(parts.find((part) => part.slot === 'top-brand')?.width, at).toBeGreaterThan(32);
      }
    }
  }
});

test('the page of a record: its name, the way back and its status', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await signIn(page, 'admin@acme.test', ACME);
  type Keyed = { id: string; key: string };
  const { pages, recordTypes } = (await call(page, ACME, 'config.resolved')).data.config as {
    pages: Keyed[];
    recordTypes: (Keyed & { fields: Keyed[] })[];
  };
  const type = recordTypes.find((t) => t.key === 'deal');
  const nameId = type?.fields.find((f) => f.key === 'name')?.id as string;
  const { rows } = (await call(page, ACME, 'records.list', { typeId: type?.id, limit: 1 })).data;
  const detail = pages.find((p) => p.key === 'deal_detail')?.id;
  await page.goto(`http://${ACME}/p/${detail}?item=${rows[0].id}`);
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toHaveText(rows[0].values[nameId]);
  const badge = page.locator('[data-slot="page-badge"]');
  await expect(badge).toBeVisible();
  const back = page.locator('[data-slot="page-header"] nav a');
  const name = title.locator('bdi');
  for (const lang of ['en', 'ar-XB']) {
    await setLanguage(page, lang);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.mouse.move(0, 0);
      // Its content is there since the title was; only the size and the language change.
      await scan(page, `the page of a record, ${width} (${lang})`, { leastMs: 100 });
      // At rest since the scan waited for it.
      const file = `record-${lang === 'en' ? 'en' : 'rtl'}-${width}.png`;
      await page.screenshot({ path: `.tmp/pictures/tui01b/${file}`, fullPage: true });
      // A finger needs 44 px, a pointer 24.
      const { height = 0 } = (await back.boundingBox()) ?? {};
      expect(height).toBeGreaterThanOrEqual(width === 390 ? 44 : 24);
    }
    // A very long name breaks inside the window, and the status stands under it, at its start.
    const shown = await name.textContent();
    await name.evaluate((el) => {
      el.textContent = `${'Globexinternational'.repeat(8)} and Trading Company`;
    });
    await expectNoSideways(page);
    const [above, under] = [await title.boundingBox(), await badge.boundingBox()];
    if (!above || !under) throw new Error('no title or no status');
    expect(under.y).toBeGreaterThanOrEqual(above.y + above.height);
    const start = (box: { x: number; width: number }) =>
      lang === 'en' ? box.x : box.x + box.width;
    expect(Math.abs(start(above) - start(under))).toBeLessThanOrEqual(1);
    await name.evaluate((el, text) => {
      el.textContent = text;
    }, shown);
  }
});
