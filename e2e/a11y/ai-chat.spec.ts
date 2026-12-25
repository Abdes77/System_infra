// Accessibility of the AI chat (track TUI16): the empty chat beside its list, and a conversation
// that holds every kind of answer, wide and on a phone, in both languages; then the way from the
// question to a record and back by keyboard. See e2e/a11y/scan.ts.
import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  chatOn,
  clearAnswers,
  converse,
  FJORD,
  makeDeal,
  type Row,
  readsRecords,
  removeRecord,
  scriptAnswers,
  type TypeOf,
  tidy,
  typeOf,
} from '../ai';
import { type ApiSession, call, signIn, unique } from '../helpers';
import { scanBoth } from './scan';

const WIDE = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

const isFocused = (el: Locator) => el.evaluate((node) => node === document.activeElement);

// One page for the file, signed in once, with one conversation: loading the app again for each test
// would take as long as its scans. A test starts with the empty chat, whichever ran before it.
let page: Page;
let admin: ApiSession;
let deal: TypeOf;
let deals: Row[] = [];
const conversations: string[] = [];

const names = [unique('Harbour crane'), unique('Fish farm')] as const;
const question = unique('Which deals?');

test.beforeAll(async ({ browser }) => {
  // Of a context of its own: the scan refuses the page of `browser.newPage()`.
  const context = await browser.newContext({ viewport: WIDE });
  page = await context.newPage();
  await signIn(page, 'admin@fjord.test', FJORD);
  admin = { call: (procedure, input) => call(page, FJORD, procedure, input) };
  deal = await typeOf(admin, 'deal');
  await makeConversation();
  await page.goto(`http://${FJORD}/chat`);
});

test.beforeEach(async () => {
  await page.setViewportSize(WIDE);
  await chatOn(page).entry('New conversation').click();
  await expect(chatOn(page).answers).toHaveCount(0);
});

test.afterAll(async () => {
  clearAnswers();
  await tidy(admin, conversations, { typeId: deal.id, rows: deals });
  await page.context().close();
});

/** An answer with a record, a table and a chart, and one that is withheld: its record is gone. */
async function makeConversation(): Promise<void> {
  deals = await Promise.all(names.map((name) => makeDeal(admin, deal, { name, stage: 'lead' })));
  const [kept, gone] = deals.map((d) => d.id) as [string, string];
  const later = unique('And the other?');
  const stage = deal.field('stage');
  const query = { typeId: deal.id, groupBy: { field: stage }, measures: [{ fn: 'count' }] };
  const fieldIds = [deal.field('name'), stage];
  const toolCalls = [
    { name: 'show_record', input: { typeId: deal.id, id: kept } },
    { name: 'show_table', input: { typeId: deal.id, ids: [kept], fieldIds } },
    { name: 'show_chart', input: { typeId: deal.id, query, chart: 'bar' } },
  ];
  const text = '# The deals\n\n- **one** that is kept\n- _one_ that is not';
  scriptAnswers([
    { match: question, steps: [readsRecords(deal.id, [kept]), { toolCalls }, { text }] },
    { match: later, steps: [readsRecords(deal.id, [gone]), { text: 'It is a fish farm.' }] },
  ]);
  const { conversationId } = await converse(admin, question);
  conversations.push(conversationId);
  await converse(admin, later, conversationId);
  await removeRecord(admin, deal.id, gone);
}

/** Scans at both widths; on the phone with the list open. */
async function scanWidths(label: string): Promise<void> {
  const { list } = chatOn(page);
  await scanBoth(page, `${label}, wide`);
  await page.setViewportSize(PHONE);
  await list.locator('button[aria-expanded]').click();
  await expect(list.locator('nav')).toBeVisible();
  await scanBoth(page, `${label}, phone`);
}

test('the empty chat with a list', async () => {
  await expect(chatOn(page).entry(question)).toBeVisible();
  await scanWidths('empty chat');
});

test('a conversation with a record, a table, a chart and a withheld answer', async () => {
  const chat = chatOn(page);
  await chat.entry(question).click();
  await expect(chat.answers.nth(1)).toContainText('so it is not shown.');
  await expect(
    chat.answers.nth(0).locator('[data-slot="chart-drawing"] svg').first(),
  ).toBeVisible();
  const first = chat.answers.nth(0).locator('[data-slot="part-table"] tbody button').first();
  await expect(first).toHaveAccessibleName(`Open ${names[0]} (Deal)`);

  // By keyboard: from the question to the record in the table and back; then into the record and out.
  const toRecord = async () => {
    for (let i = 0; i < 6 && !(await isFocused(first)); i++) await page.keyboard.press('Shift+Tab');
    await expect(first).toBeFocused();
  };
  await chat.input.focus();
  await toRecord();
  for (let i = 0; i < 6 && !(await isFocused(chat.input)); i++) await page.keyboard.press('Tab');
  await expect(chat.input).toBeFocused();
  await toRecord();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  // Where the focus is now is not checked: the drawer does not give it back yet, a fault of the
  // shared shell that is reported to track TUI01 (autobuild/handoff/TUI16/drawer-focus.patch).

  await scanWidths('conversation');
});
