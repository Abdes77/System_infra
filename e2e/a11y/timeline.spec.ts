// The timeline block on the gallery page `Timeline` (e2e/fixtures/gallery/timeline.json), against
// the real server (TUI09S11, QU09.8, QU09.20): two people comment, mention, answer, edit and delete
// on one item; its field change and a related item stand between the comments and its creation. One
// walk that also scans each surface it passes (axe, and where windows stand): the empty state with
// the mention list open over it and the delete question at desktop width in English and at 390 px
// in the right-to-left test language, the open menu of a comment once, the timeline itself in all
// four. The two work side by side where neither waits for the other, each in a context of their own. Refusals, paging, a failed feed and
// the focus have their component tests (packages/blocks/test/timeline). That a member without the
// right to read is told nothing is proven on the server ("T07C attack 4" of
// packages/server/test/isolation/comments.test.ts).
import { expect, type Page, test } from '@playwright/test';
import { api, signIn, tenantHost, unique } from '../helpers';
import { adminOfGallery, goTo } from '../journey';
import { findings, placesOf } from './scan';

const GALLERY = tenantHost('gallery');
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };
const LANG = 'ar-XB';

const slot = (page: Page, name: string) => page.locator(`[data-slot="timeline-${name}"]`);
const composer = (page: Page) => page.locator('[data-compose] textarea');
/** The entries of the list itself, without the replies under them. */
const entries = (page: Page) => page.locator('ol > [data-slot="timeline-entry"]');

async function useLanguage(page: Page, lang: 'en' | typeof LANG): Promise<void> {
  await page.locator('select[aria-label]').filter({ hasText: LANG }).selectOption(lang);
  await expect(page.locator('html')).toHaveAttribute('dir', lang === LANG ? 'rtl' : 'ltr');
}

/** The page as a whole never scrolls sideways. */
async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const off = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return scrollWidth - clientWidth;
  });
  expect(off, 'px the page can be scrolled sideways').toBe(0);
}

/**
 * Scans the surface as it is, right after an `expect` of its content: once no animation that ends is
 * running, without the least time and the quiet time of `scan`, which a journey of 15 s has no room
 * for. A finding fails the test at its end. `placed` also reads where the open window stands.
 */
async function scanNow(page: Page, label: string, placed = false): Promise<void> {
  await page.evaluate(async () => {
    const ending = document
      .getAnimations()
      .filter(
        (a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity,
      );
    await Promise.allSettled(ending.map((a) => a.finished));
  });
  if (placed) {
    const { windows, misses } = await placesOf(page);
    expect.soft(windows, `${label}: open windows`).toBe(1);
    expect.soft(misses, `${label}: off their place`).toEqual([]);
  }
  const found = await findings(page);
  expect.soft(found, `${label}: accessibility findings\n${found.join('\n')}`).toEqual([]);
}

/** Both at once; the first fault is thrown when both have ended, so nothing runs on behind it. */
async function sideBySide(...work: Promise<unknown>[]): Promise<void> {
  const ended = await Promise.allSettled(work);
  for (const one of ended) if (one.status === 'rejected') throw one.reason;
}

/**
 * Calls the API from Node with the session of `page` (one sign-in per person), also while the page
 * loads. A call must succeed; it answers its data.
 */
async function askerOf(page: Page) {
  const cookies = await page.context().cookies(`http://${GALLERY}`);
  const headers = {
    'content-type': 'application/json',
    cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; '),
  };
  return async (procedure: string, input: unknown = {}) => {
    const path = `/api/rpc/${procedure.replace('.', '/')}`;
    const body = JSON.stringify({ json: input });
    const answer = await api(GALLERY, path, { method: 'POST', headers, body });
    expect(answer.status, procedure).toBe(200);
    return (await answer.json()).json;
  };
}

test('timeline: two people comment, mention, answer, edit and delete', async ({ browser }) => {
  const memberContext = await browser.newContext({ reducedMotion: 'reduce', viewport: DESKTOP });
  const member = await memberContext.newPage();
  const [page] = await Promise.all([
    adminOfGallery(browser),
    signIn(member, 'member@gallery.test', GALLERY),
  ]);
  const [askAdmin, askMember] = await Promise.all([askerOf(page), askerOf(member)]);
  let typeId = '';
  const made: string[] = [];
  try {
    await page.setViewportSize(DESKTOP);

    const { config } = await askAdmin('config.resolved');
    const pageId = config.pages.find((p: { key: string }) => p.key === 'x_timeline').id as string;
    const type = config.recordTypes.find((t: { key: string }) => t.key === 'x_item');
    typeId = type.id;
    const field = (key: string) =>
      (type.fields as { id: string; key: string }[]).find((f) => f.key === key)?.id as string;
    const create = async (values: Record<string, unknown>) => {
      const row = await askAdmin('records.create', {
        typeId,
        values: { [field('x_status')]: 'open', ...values },
      });
      made.push(row.id);
      return row as { id: string; version: number; createdAt: string };
    };
    const title = unique('timeline');
    /** An item with a field change and a related item, and one with nothing. */
    const makeItems = async () => {
      const [item, blank] = await Promise.all([
        create({ [field('x_title')]: title }),
        create({ [field('x_title')]: `${title}-blank` }),
      ]);
      await Promise.all([
        create({
          [field('x_title')]: `${title}-child`,
          [field('x_parent')]: item.id,
          // Seen when the item was made: after its creation, before its change.
          [field('x_seen')]: new Date(Date.parse(item.createdAt) + 1).toISOString(),
        }),
        askAdmin('records.update', {
          typeId,
          id: item.id,
          expectedVersion: item.version,
          values: { [field('x_quantity')]: 7 },
        }),
      ]);
      return { item, blank };
    };
    // The page without an item loads the app meanwhile; it shows the item once all is made.
    const address = (id: string) => `/p/${pageId}?item=${id}`;
    const [{ item, blank }] = await Promise.all([
      makeItems(),
      page.goto(`http://${GALLERY}/p/${pageId}`),
      member.goto(`http://${GALLERY}/p/${pageId}`),
    ]);

    // The administrator writes a comment and chooses the member from the list, by keyboard.
    await goTo(page, address(item.id));
    await expect(entries(page)).toHaveCount(3);
    const list = page.locator('[data-compose] [role="listbox"]');
    const option = list.locator('[role="option"]').filter({ hasText: 'Nora Lind' });
    await composer(page).focus();
    await page.keyboard.insertText('See this, ');
    await page.keyboard.type('@nor');
    await expect(option).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(list).toBeHidden();
    await page.keyboard.insertText('please.');
    await page.keyboard.press('Control+Enter');
    await expect(slot(page, 'mention')).toHaveText('@Nora Lind');

    // The comment, the change, the related item, the creation: newest first.
    expect(await entries(page).evaluateAll((all) => all.map((e) => e.dataset.kind))).toEqual([
      'comment',
      'change',
      'related',
      'change',
    ]);
    const change = entries(page).nth(1);
    await expect(change.locator(`[data-field="${field('x_quantity')}"]`)).toHaveCount(1);
    await expect(change.locator('[data-slot="timeline-new"]')).toHaveText('7');
    await expect(slot(page, 'open')).toHaveText(`${title}-child`);

    /**
     * The item nothing has happened to: the empty state, with the list open once more above it (a
     * comment that is not sent), so that one scan has both.
     */
    const scanEmptyAndList = async () => {
      // A record always has its creation in its history, so the answer to that one question is that
      // of a record from before the history was kept: no entry. All else is the server's.
      await page.route('**/api/rpc/records/history', (route) =>
        route.request().postDataJSON()?.json?.id === blank.id
          ? route.fulfill({ json: { json: { entries: [], nextCursor: null } } })
          : route.continue(),
      );
      await goTo(page, address(blank.id));
      await expect(slot(page, 'empty')).toBeVisible();
      await composer(page).focus();
      await page.keyboard.type('@nor');
      await expect(option).toBeVisible();
      await scanNow(page, 'timeline, empty, mention list open (en, desktop)');
      await page.setViewportSize(PHONE);
      await useLanguage(page, LANG);
      await composer(page).focus();
      await expect(option).toBeVisible();
      await expect(slot(page, 'empty')).toBeVisible();
      await expectNoSidewaysScroll(page);
      await scanNow(page, `timeline, empty, mention list open (${LANG}, 390 px)`);
    };

    /** The member answers and edits the answer; the administrator's comment has no menu for them. */
    const answer = slot(member, 'replies').locator('[data-slot="timeline-entry"]');
    const menuItems = member.locator('[role="menuitem"]');
    const answerAndEdit = async () => {
      await goTo(member, address(item.id));
      await expect(entries(member)).toHaveCount(4);
      await expect(slot(member, 'reply')).toHaveCount(1);
      await expect(slot(member, 'menu')).toHaveCount(0);
      await slot(member, 'reply').click();
      const editor = slot(member, 'editor').locator('textarea');
      await expect(editor).toBeFocused();
      await member.keyboard.insertText('I will.');
      await member.keyboard.press('Control+Enter');
      const body = answer.locator('[data-slot="timeline-body"]');
      await expect(body).toHaveText('I will.');
      await answer.locator('[data-slot="timeline-menu"]').click();
      await menuItems.first().click();
      await expect(editor).toHaveValue('I will.');
      await member.keyboard.insertText(' Now.');
      await member.keyboard.press('Control+Enter');
      await expect(body).toHaveText('I will. Now.');
      await expect(answer.locator('[data-slot="timeline-edited"]')).toBeVisible();
      // The one menu is the answer's: still none at the administrator's comment.
      await expect(slot(member, 'menu')).toHaveCount(1);
    };
    /** The administrator comes back to the item: the edited answer is there, without a menu. */
    const seesAnswer = async () => {
      await goTo(page, address(item.id));
      const reply = slot(page, 'replies').locator('[data-slot="timeline-entry"]');
      await expect(reply.locator('[data-slot="timeline-edited"]')).toBeVisible();
      await expect(reply.locator('[data-slot="timeline-menu"]')).toHaveCount(0);
      await expect(slot(page, 'menu')).toHaveCount(1);
      await expect(entries(page)).toHaveCount(4);
    };
    const scanTimeline = async () => {
      await expectNoSidewaysScroll(page);
      await scanNow(page, `timeline (${LANG}, 390 px)`);
      await page.setViewportSize(DESKTOP);
      await scanNow(page, `timeline (${LANG}, desktop)`);
      await page.setViewportSize(PHONE);
      await useLanguage(page, 'en');
      await expectNoSidewaysScroll(page);
      const heights = await page
        .locator('[data-slot="timeline-block"] button')
        .evaluateAll((all) => all.map((b) => b.getBoundingClientRect().height));
      expect(Math.min(...heights), 'px of the lowest button').toBeGreaterThanOrEqual(36);
      await scanNow(page, 'timeline (en, 390 px)');
    };

    /** The member deletes the answer, once the administrator has `seen` it. */
    const deleteAnswer = async (seen: Promise<void>) => {
      await answer.locator('[data-slot="timeline-menu"]').click();
      await expect(menuItems).toHaveCount(2);
      await scanNow(member, 'timeline, menu of a comment (en, desktop)');
      const lowest = await menuItems.evaluateAll((all) =>
        Math.min(...all.map((i) => i.getBoundingClientRect().height)),
      );
      expect(lowest, 'px of the lowest menu item').toBeGreaterThanOrEqual(36);
      await menuItems.nth(1).click();
      const dialog = member.locator('[data-slot="timeline-delete-dialog"]');
      await expect(dialog).toContainText('I will. Now.');
      await scanNow(member, 'timeline, delete question (en, desktop)', true);
      await member.setViewportSize(PHONE);
      await useLanguage(member, LANG);
      await expectNoSidewaysScroll(member);
      await scanNow(member, `timeline, delete question (${LANG}, 390 px)`, true);
      await seen;
      await dialog.locator('button').last().click();
      await expect(dialog).toBeHidden();
      await expect(answer).toHaveCount(0);
      await expect(entries(member)).toHaveCount(4);
    };
    /** The button for a new item opens its form in the drawer. */
    const openNew = async () => {
      await slot(member, 'add').locator('button').click();
      await expect(member.locator('[data-slot="drawer-page"] form')).toBeVisible();
    };

    // Each goes on as soon as what they need of the other is there. The timeline with the answer is
    // scanned in all four settings: one on the member's page, which stands in it, the rest on the
    // administrator's.
    const answered = answerAndEdit();
    const seen = scanEmptyAndList()
      .then(() => answered)
      .then(seesAnswer);
    await sideBySide(
      seen.then(scanTimeline),
      answered
        .then(() => scanNow(member, 'timeline (en, desktop)'))
        .then(() => deleteAnswer(seen))
        .then(openNew),
    );

    // What is stored, and that the mention reached the member, once: asked until the job has run.
    const { id: memberId } = (await askMember('me.get')).user as { id: string };
    const { entries: stored } = await askMember('comments.list', { typeId, recordId: item.id });
    expect(stored).toHaveLength(1);
    expect(stored[0].body).toBe(`See this, @[${memberId}] please.`);
    expect(stored[0].mentions).toEqual([{ id: memberId, name: 'Nora Lind' }]);
    const told = async () =>
      (await askMember('notifications.list')).items
        .filter((n: { recordId: string | null }) => n.recordId === item.id)
        .map((n: { kind: string }) => n.kind);
    await expect.poll(told, { intervals: [100, 250] }).toEqual(['comment.mention']);
  } finally {
    await Promise.all(
      made.map(async (id) => {
        const { version } = await askAdmin('records.get', { typeId, id });
        await askAdmin('records.remove', { typeId, id, expectedVersion: version });
      }),
    );
    await memberContext.close();
    await page.context().close();
  }
});
