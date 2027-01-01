// The inbox and the meetings of acme in a real browser, against the real server and worker
// (TUI17, QU17.28). Few and long journeys; what a component test proves as well (a closed window,
// templates, drafts of the AI, files, lost answers, refusals, filters) is not repeated here.
import type { Page } from '@playwright/test';
import { DEMO_LEADS } from '../tools/seed/inbox-demo-data.mjs';
import { unique } from './helpers';
import {
  ask,
  customerWrites,
  expect,
  expectNoSidewaysScroll,
  fieldId,
  pageUrl,
  test,
} from './inbox-session';

/** The worker brings a customer's message into the inbox; just started, it has older work first. */
const WORKER_MS = 60_000;

type Lead = { id: string; typeId: string; version: number };

/** The lead whose last message is `text`, once the worker has brought it into the inbox. */
async function arrived(page: Page, text: string): Promise<Lead> {
  let lead: Lead | undefined;
  await expect
    .poll(
      async () => {
        const { items } = await ask(page, 'inbox.leads.list');
        lead = (items as { row: Lead; lastMessagePreview: string }[]).find(
          (item) => item.lastMessagePreview === text,
        )?.row;
        return lead !== undefined;
      },
      { message: `"${text}" is not in the inbox`, timeout: WORKER_MS, intervals: [200] },
    )
    .toBe(true);
  return lead as Lead;
}

test('a customer is answered and a meeting is booked', async ({ page }) => {
  test.setTimeout(180_000);
  const customer = unique('Customer');
  const question = unique('Do you also repair windows?');
  const answer = unique('Yes, we do.');
  const title = unique('Look at the window');

  // The customer writes before the page opens: an open list asks only every 30 seconds. The test
  // channel names nobody, so the lead gets its name here.
  const inbox = await pageUrl(page, 'inbox');
  await customerWrites(page, customer, question);
  const { id: leadId, typeId, version } = await arrived(page, question);
  await ask(page, 'records.update', {
    typeId,
    id: leadId,
    expectedVersion: version,
    values: { [await fieldId(page, 'lead', 'name')]: customer },
  });

  // The member finds the lead, unread, and opens it.
  await page.goto(inbox);
  const row = page.locator('[data-slot="inbox-leads-block"] tbody tr').filter({
    has: page.getByRole('button', { name: customer, exact: true }),
  });
  await expect(row).toContainText(question);
  await expect(row).toContainText('1 unread');
  await row.click();
  const block = page.locator('[data-slot="inbox-conversation-block"]');
  await expect(block.getByRole('heading', { name: customer })).toBeVisible();
  const log = block.getByRole('log', { name: 'Messages' });
  await expect(log.locator('[data-side="in"]').filter({ hasText: question })).toBeVisible();

  // Answers. The page asks every three seconds whether it went out: that is looked at below, when
  // the rest of the work on this page is done.
  await block.getByRole('textbox', { name: 'Your answer' }).fill(answer);
  await block.getByRole('button', { name: 'Send', exact: true }).click();

  // Takes the lead, and sets the conversation to waiting. Each is shown before the server has
  // answered, so its answer is looked at, too, and what it holds then.
  const statusOf = async (procedure: string) => {
    const path = `/api/rpc/${procedure}`;
    return (await page.waitForResponse((r) => new URL(r.url()).pathname === path)).status();
  };
  const assigned = statusOf('records/update');
  await block.getByRole('button', { name: 'Lead assigned to Nobody' }).click();
  await block.getByRole('button', { name: 'Me', exact: true }).click();
  const { user } = await ask(page, 'me.get');
  // acme's administrator has no name (tools/seed/index.mjs).
  const member = user.name || 'A member';
  const name = `Lead assigned to ${member}`;
  await expect(block.getByRole('button', { name, exact: true })).toBeEnabled();
  expect(await assigned).toBe(200);
  const changed = statusOf('inbox/conversations/setStatus');
  await block.getByRole('combobox', { name: 'Status' }).click();
  await page.getByRole('option', { name: 'Waiting' }).click();
  expect(await changed).toBe(200);
  await expect(block.locator('[data-state-badge="pending"]')).toBeVisible();
  const ofLead = { field: await fieldId(page, 'inbox_conversation', 'lead') };
  const { items } = await ask(page, 'inbox.conversations.list', {
    filter: { v: 1, root: { op: 'eq', left: ofLead, right: { value: leadId } } },
  });
  const status = await fieldId(page, 'inbox_conversation', 'status');
  const states = (items as { row: { values: Record<string, unknown> } }[]).map((c) => c.row.values);
  expect(states.map((values) => values[status])).toEqual(['pending']);
  const now = await ask(page, 'records.get', { typeId, id: leadId });
  expect(now.values[await fieldId(page, 'lead', 'assignee')]).toBe(user.id);

  // Books a meeting in the next free time.
  await block.getByRole('button', { name: 'Book a meeting' }).click();
  const drawer = page.getByRole('dialog', { name: 'Book a meeting' });
  await expect(drawer.getByRole('textbox', { name: 'Customer name' })).toHaveValue(customer);
  await drawer.getByRole('textbox', { name: 'Title' }).fill(title);
  await drawer.getByRole('button', { name: 'Next free time' }).click();
  await expect(drawer.getByRole('radio', { checked: true })).toHaveCount(1);
  // Where the chosen day is today, the colour of today does not show behind its round corners.
  const chosenDay = drawer.locator('td[data-selected="true"]');
  await expect(chosenDay).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const book = drawer.getByRole('button', { name: 'Book', exact: true });
  await book.click();
  const booked = page.getByText(/^Booked for /);
  // The first free time goes when the clock passes it: pressed in that very second, it is refused
  // with a word, and whoever books takes the next one.
  const passed = drawer.getByText('This time is not free anymore. Choose another.');
  await expect(booked.or(passed)).toBeVisible();
  if (await passed.isVisible()) {
    await drawer.getByRole('button', { name: 'Next free time' }).click();
    await expect(passed).toHaveCount(0);
    await expect(drawer.getByRole('radio', { checked: true })).toHaveCount(1);
    await book.click();
  }
  await expect(booked).toBeVisible();
  await expect(drawer).toHaveCount(0);

  // The answer went out, under the member's name.
  const sent = log.locator('[data-message-id][data-side="out"]').filter({ hasText: answer });
  await expect(sent.locator('[data-delivery="sent"]')).toHaveText('Sent', { timeout: WORKER_MS });
  await expect(sent).toContainText(member);

  // Finds it among the coming meetings, and cancels it.
  await page.getByRole('link', { name: 'Meetings', exact: true }).click();
  const meeting = page.locator('[data-booking]').filter({ hasText: title });
  await expect(meeting).toContainText(customer);
  await meeting.getByRole('button', { name: 'Cancel meeting' }).click();
  const asked = page.getByRole('dialog', { name: 'Cancel this meeting?' });
  await expect(asked).toContainText(title);
  await asked.getByRole('button', { name: 'Cancel meeting' }).click();
  await expect(meeting).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Coming meetings' })).toBeVisible();
  const coming = await ask(page, 'schedule.bookings.upcoming');
  expect(JSON.stringify(coming)).not.toContain(title);

  // Sets the hours; they are put back after it.
  const before = await ask(page, 'schedule.settings.get');
  try {
    await page.getByRole('link', { name: 'Meeting hours' }).click();
    await expect(page.getByRole('heading', { name: 'Meeting hours', level: 1 })).toBeVisible();
    const monday = page.locator('[data-day="monday"] [data-span="0"]');
    await monday.getByLabel('From').fill('09:15');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
    const after = await ask(page, 'schedule.settings.get');
    expect(after.rules.weekly.monday[0].open).toBe('09:15');
  } finally {
    const { version } = await ask(page, 'schedule.settings.get');
    await ask(page, 'schedule.settings.set', { rules: before.rules, expectedVersion: version });
  }
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('a long conversation on a phone', async ({ page }) => {
    test.setTimeout(180_000);
    const demo = DEMO_LEADS.find((l) => l.lines.length > 50);
    if (!demo) throw new Error('the seed has no long conversation');

    await page.goto(await pageUrl(page, 'inbox'));
    const name = page.getByRole('button', { name: demo.name, exact: true });
    await expect(name).toBeVisible();
    await expectNoSidewaysScroll(page);
    await name.click();

    const log = page.getByRole('log', { name: 'Messages' });
    const messages = log.locator('[data-message-id]');
    /**
     * The page stands at its end: `text` is the newest message on the screen, and the reply, which
     * stays at the bottom of the screen, does not stand over it, also when the header has grown by
     * the state of the AI, which is read last.
     */
    const expectAtEnd = async (text: string) => {
      const newest = messages.last();
      await expect(newest).toContainText(text);
      await expect(page.locator('[data-slot="inbox-ai"]')).toHaveCount(1);
      await expect(newest).toBeInViewport({ ratio: 1 });
      const reply = page.locator('[data-slot="inbox-reply"]');
      await expect
        .poll(async () => {
          const [message, box] = [await newest.boundingBox(), await reply.boundingBox()];
          return message && box ? box.y - (message.y + message.height) : Number.NaN;
        })
        .toBeGreaterThanOrEqual(0);
    };

    // It opens at its end, with the newest page of messages.
    await expectAtEnd(demo.lines.at(-1)?.text as string);
    await expect(messages.filter({ hasText: demo.lines[0]?.text as string })).toHaveCount(0);
    await expectNoSidewaysScroll(page);

    // Up to the oldest one: older ones come in above it, and it stays where it is.
    const oldest = await messages.first().getAttribute('data-message-id');
    /** Where that message stands in the log; first, in the same moment, the log goes to its top. */
    const topOf = (toTop = false) =>
      log.evaluate(
        (el, { id, toTop }) => {
          if (toTop) el.scrollTop = 0;
          const message = el.querySelector(`[data-message-id="${id}"]`);
          if (!message) return Number.NaN;
          return message.getBoundingClientRect().top - el.getBoundingClientRect().top;
        },
        { id: oldest, toTop },
      );
    const top = await topOf(true);
    await expect(messages.first()).toContainText(demo.lines[0]?.text as string);
    expect(Math.abs((await topOf()) - top)).toBeLessThanOrEqual(2);

    // The customer writes again while the member looks at another tab. Back on the page, the
    // message is told and does not pull the view down.
    const more = unique('One more question.');
    await customerWrites(page, demo.key, more);
    await arrived(page, more);
    const news = page.getByRole('button', { name: 'New messages' });
    await expect(news).toHaveCount(0);
    await page.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
    );
    await expect(news).toBeVisible();
    expect(Math.abs((await topOf()) - top)).toBeLessThanOrEqual(2);
    await expect(messages.filter({ hasText: more })).not.toBeInViewport();
    await expectNoSidewaysScroll(page);

    await news.click();
    await expect(messages.filter({ hasText: more })).toBeInViewport({ ratio: 1 });
    await expect(news).toHaveCount(0);

    // Back to the list, and into the same lead again, from a list that is scrolled: it is drawn from
    // what was kept, before the router puts the page to its top.
    await page.goBack();
    await name.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await name.click();
    await expectAtEnd(more);
  });
});
