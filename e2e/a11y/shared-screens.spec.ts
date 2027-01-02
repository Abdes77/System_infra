// Sharing a screen (TAS5S20) from one end to the other, on globex, which has `assistant.screens`
// and `assistant.share` from tools/e2e/reset.mjs: a sales person shares a screen by mail, a viewer
// opens the link from the mail, signs in and sees it without what a viewer may not see, and the
// sender takes it back. The four screens of the journey are scanned where it stands on them, in
// both directions of writing; the form and the list of shares are measured at phone width too.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { call, runCron, signIn, tenantHost, unique } from '../helpers';
import { chooseLanguage } from '../pictures';
import { emailedCode, messagesTo } from '../ui';
import { placesOf, scan, scanBoth } from './scan';

const GLOBEX = tenantHost('globex');
const SENDER = 'sales@globex.test';
const VIEWER = 'viewer@globex.test';
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };

test.use({ viewport: DESKTOP });

type Type = { key: string; id: string; fields: { key: string; id: string }[] };

/** The first share, through the API: no page of the app makes a screen yet (TAS7). */
async function firstShare(page: Page, hiddenLabel: string) {
  const { data } = await call(page, GLOBEX, 'config.resolved');
  const typeOf = (key: string) => {
    const type = (data.config.recordTypes as Type[]).find((t) => t.key === key);
    if (!type) throw new Error(`globex has no record type ${key}`);
    const field = (of: string) => type.fields.find((f) => f.key === of)?.id as string;
    return { id: type.id, field };
  };
  const company = typeOf('company');
  const deal = typeOf('deal');
  const amount = deal.field('amount');
  // The block that holds both has no text of its own: a viewer would miss that one too.
  const screen = {
    format: 1,
    title: 'Companies and deals',
    root: {
      id: crypto.randomUUID(),
      type: 'text',
      v: 1,
      settings: { text: {} },
      children: [
        {
          id: crypto.randomUUID(),
          type: 'list',
          v: 1,
          settings: { typeId: company.id, columns: [{ field: company.field('name') }] },
        },
        {
          id: crypto.randomUUID(),
          type: 'figure',
          v: 1,
          settings: {
            typeId: deal.id,
            measure: { fn: 'sum', field: amount },
            label: { en: hiddenLabel },
          },
        },
      ],
    },
  };
  const shared = await call(page, GLOBEX, 'screens.share', {
    screen,
    kind: 'link',
    to: 'link',
    commandId: crypto.randomUUID(),
  });
  expect(shared.status, JSON.stringify(shared.data)).toBe(200);
  return { path: shared.data.path as string, dealType: deal.id, amount };
}

/**
 * The page is not wider than the window. An open dialog is `position: fixed` and never widens the
 * page, so its own place inside the width is read as well.
 */
async function fitsWidth(page: Page, label: string): Promise<void> {
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(over, `${label}: wider than the window`).toBeLessThanOrEqual(0);
  expect((await placesOf(page)).misses, `${label}: a dialog off its place`).toEqual([]);
}

/**
 * Scans the screen on a desktop in both directions of writing and, in the same change of language,
 * sets it to a phone's width, where `narrow` looks at it.
 */
async function scanAndNarrow(page: Page, label: string, narrow: () => Promise<void>) {
  for (const language of [
    { lang: 'en', dir: 'ltr' },
    { lang: 'ar-XB', dir: 'rtl' },
  ]) {
    await chooseLanguage(page, language);
    // A button under the mouse can fall below the contrast axe asks for (TAS5-S19-1).
    await page.mouse.move(0, 0);
    await scan(page, `${label} (${language.lang})`);
    await page.setViewportSize(PHONE);
    await narrow();
    await fitsWidth(page, `${label}, phone (${language.lang})`);
    await page.setViewportSize(DESKTOP);
  }
  await chooseLanguage(page, { lang: 'en', dir: 'ltr' });
}

/**
 * From the top of the dialog, turning the wheel over it brings its button to share onto the screen,
 * all of it. A script could scroll a dialog that a person cannot, so the wheel does it.
 */
async function shareIsReached(dialog: Locator): Promise<void> {
  await dialog.evaluate((el) => el.scrollTo(0, 0));
  await dialog.hover();
  await dialog.page().mouse.wheel(0, 5_000);
  await expect(dialog.locator('button[type="submit"]')).toBeInViewport({ ratio: 1 });
}

const sharedRows = (page: Page) =>
  page.getByRole('main').locator('[data-slot="list-block"] tbody tr');
const figures = (page: Page) => page.getByRole('main').locator('[data-slot="figure-block"]');
const notShown = (page: Page) => page.getByText(/not shown to you/);

test('a shared screen: sent, opened by a colleague after sign-in, taken back', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await signIn(page, SENDER, GLOBEX);
  const me = await call(page, GLOBEX, 'me.get');
  expect(me.data.features).toEqual(
    expect.arrayContaining(['assistant.screens', 'assistant.share']),
  );
  const hiddenLabel = unique('Pipeline');
  const first = await firstShare(page, hiddenLabel);

  // The sender sees both blocks.
  await page.goto(`http://${GLOBEX}${first.path}`);
  await expect(sharedRows(page).first()).toContainText('Company');
  await expect(figures(page)).toContainText(hiddenLabel);
  await expect(figures(page).locator('[data-slot="figure-value"]')).toContainText(/\d/);
  await expect(notShown(page)).toHaveCount(0);

  // Share it on by mail, the form opened by keyboard.
  const title = unique('For the viewer');
  await page.getByRole('button', { name: 'Share', exact: true }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Share this screen' })).toBeVisible();
  await dialog.getByRole('radio', { name: 'Live link' }).check();
  await dialog.getByRole('radio', { name: 'Send by email' }).check();
  await dialog.getByLabel('Email addresses').fill(VIEWER);
  await dialog.getByLabel('Title').fill(title);
  await dialog.getByLabel('Note').fill('The companies, for our meeting.');
  await scanAndNarrow(page, 'the share form', () => shareIsReached(dialog));
  const mailsBefore = messagesTo(VIEWER).length;
  await dialog.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(dialog.getByText('The mails are being sent.')).toBeVisible();

  // The mail, sent by the job now and not at its next turn.
  let link = '';
  await expect
    .poll(
      async () => {
        await runCron(GLOBEX);
        const mail = messagesTo(VIEWER)
          .slice(mailsBefore)
          .find((m) => m.text.includes(title));
        link = mail?.text.match(/https?:\/\/\S+\/shared\/\S+/)?.[0] ?? '';
        return link;
      },
      { message: 'no mail with the link arrived', timeout: 30_000 },
    )
    .not.toBe('');
  const path = new URL(link).pathname;
  expect(path).not.toBe(first.path);

  await dialog.getByRole('link', { name: 'What you have shared' }).click();
  // By no text of the catalog: the row is looked at in both languages. By no role either: it is
  // also looked at behind the open confirmation, where the page is hidden from the roles.
  const row = page.locator('li[data-share]').filter({ hasText: title });
  await expect(row.getByText(VIEWER)).toBeVisible();
  await expect(row.getByRole('link', { name: `Open “${title}”` })).toHaveAttribute('href', path);
  // The mail is in the inbox before the share is settled, and the page asks again after 5 s.
  await expect(row.locator('[data-slot="share-state"]')).toHaveText('Sent', { timeout: 15_000 });
  await scanAndNarrow(page, "one's own shares", () => expect(row).toBeVisible());

  // The colleague, on a phone and not signed in, follows the link as it stands in the mail.
  const context = await browser.newContext({ viewport: PHONE });
  try {
    const viewer = await context.newPage();
    await viewer.goto(link);
    await expect(viewer.getByLabel('Email')).toBeVisible();
    const codesBefore = messagesTo(VIEWER).length;
    await viewer.getByLabel('Email').fill(VIEWER);
    await viewer.getByRole('button', { name: 'Send code', exact: true }).click();
    await viewer.getByLabel('Code').fill(await emailedCode(VIEWER, codesBefore));
    const answered = viewer.waitForResponse((r) => r.url().endsWith('/api/rpc/screens/sharedGet'));
    await viewer.getByRole('button', { name: 'Sign in', exact: true }).click();

    await expect(viewer).toHaveURL(`http://${GLOBEX}${path}`);
    await expect(viewer.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(viewer.getByText('Shared by a colleague')).toBeVisible();
    await expect(sharedRows(viewer).first()).toContainText('Company');
    await expect(viewer.getByText('1 part of this screen is not shown to you.')).toBeVisible();
    await fitsWidth(viewer, "the viewer's page");
    const answer = await (await answered).text();
    expect(answer).toContain(title);
    const shown = (await viewer.locator('body').textContent()) ?? '';
    for (const secret of [hiddenLabel, first.amount, first.dealType]) {
      expect(answer).not.toContain(secret);
      expect(shown).not.toContain(secret);
    }
    expect(answer).not.toMatch(/amount/i);
    expect(shown).not.toMatch(/amount/i);
    await viewer.mouse.move(0, 0);
    await scanBoth(viewer, "the viewer's page, phone");
    // After the scan, when the page has long come to rest: no part that came late.
    await expect(figures(viewer)).toHaveCount(0);
    await expect(viewer.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0);

    // Taken back: a request that does not arrive is not taken for done.
    await row.getByRole('button', { name: `Take back “${title}”` }).click();
    const confirm = page.getByRole('dialog', { name: 'Take back this share?' });
    const takeBack = confirm.getByRole('button', { name: 'Take back', exact: true });
    const revoke = `http://${GLOBEX}/api/rpc/screens/sharedRevoke`;
    await page.route(revoke, (route) => route.abort());
    await takeBack.click();
    await expect(
      confirm.getByText('It is not certain that this share was taken back. It may still work.'),
    ).toBeVisible();
    // The row says no more than the server answered.
    await expect(row.locator('[data-slot="share-state"]')).toHaveText('Sent');
    await page.unroute(revoke);
    await takeBack.click();
    await expect(confirm).toHaveCount(0);
    await expect(row.locator('[data-slot="share-state"]')).toHaveText('Taken back');

    await viewer.reload();
    await expect(
      viewer.getByRole('heading', { name: 'This shared screen cannot be opened.' }),
    ).toBeVisible();
    await expect(viewer.locator('body')).not.toContainText(title);
    await viewer.mouse.move(0, 0);
    await scanBoth(viewer, 'the page that cannot be opened');
  } finally {
    await context.close();
  }
});
