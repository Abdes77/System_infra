// Accessibility of the AI chat (track TUI16): the empty chat beside its list, a conversation that
// holds every kind of answer, and one with the cards of proposed changes in each of their states,
// wide and on a phone, in both languages; then the way from the question to a record and back, and
// from the question to a confirmed change, by keyboard. See e2e/a11y/scan.ts.
import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  CLOSE_TASK,
  cardIn,
  chatOn,
  clearAnswers,
  conversationTitled,
  converse,
  FJORD,
  makeDeal,
  makeRecord,
  proposalsOf,
  proposesCreate,
  proposesUpdate,
  proposesWorkflow,
  type Row,
  readRecord,
  readsRecords,
  removeRecord,
  scriptAnswers,
  type TypeOf,
  tidy,
  typeOf,
  workflowNamed,
} from '../ai';
import { expireProposal } from '../db';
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
let task: TypeOf;
let tasks: Row[] = [];
const conversations: string[] = [];

const names = [unique('Harbour crane'), unique('Fish farm')] as const;
const question = unique('Which deals?');
const work = unique('Which tasks?');
const HIGH = { priority: 'high' };

test.beforeAll(async ({ browser }) => {
  // Of a context of its own: the scan refuses the page of `browser.newPage()`.
  const context = await browser.newContext({ viewport: WIDE });
  page = await context.newPage();
  await signIn(page, 'admin@fjord.test', FJORD);
  admin = { call: (procedure, input) => call(page, FJORD, procedure, input) };
  deal = await typeOf(admin, 'deal');
  task = await typeOf(admin, 'task');
  await makeConversation();
  await makeProposals();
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
  await tidy(admin, [], { typeId: task.id, rows: tasks });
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

/** The states of the cards, in the order of `makeProposals`. */
const STATES = ['confirmed', 'dismissed', 'failed', 'expired', 'proposed', 'proposed', 'proposed'];

/** One conversation with a card in each state, and one task more for the way by keyboard. */
async function makeProposals(): Promise<void> {
  const titles = ['Done', 'Dismissed', 'Overtaken', 'Late', 'Open', 'By keyboard'];
  tasks = await Promise.all(
    titles.map((title) => makeRecord(admin, task, { title: unique(title), priority: 'low' })),
  );
  const [done, dismissed, overtaken, late, open] = tasks as [Row, Row, Row, Row, Row];
  const workflowId = await workflowNamed(admin, CLOSE_TASK);
  const more = [unique('And then?'), unique('And at last?')] as const;
  const update = (row: Row) => proposesUpdate(task, row, HIGH);
  scriptAnswers(
    [
      { match: work, toolCalls: [update(done), update(dismissed), update(overtaken)] },
      {
        match: more[0],
        toolCalls: [
          update(late),
          update(open),
          proposesCreate(task, { title: 'A new task', ...HIGH }),
        ],
      },
      { match: more[1], toolCalls: [proposesWorkflow(workflowId, open.id)] },
    ].map(({ match, toolCalls }) => ({
      match,
      steps: [{ toolCalls }, { text: 'This is what I suggest.' }],
    })),
  );
  const { conversationId } = await converse(admin, work);
  conversations.push(conversationId);
  for (const next of more) await converse(admin, next, conversationId);
  const made = await proposalsOf(admin, conversationId);
  const idOf = (row: Row) => ({
    proposalId: made.find((p) => p.recordId === row.id)?.proposalId ?? '',
  });
  await admin.call('ai.actionConfirm', idOf(done));
  await admin.call('ai.actionDismiss', idOf(dismissed));
  await admin.call('records.update', {
    typeId: task.id,
    id: overtaken.id,
    expectedVersion: overtaken.version,
    values: { [task.field('priority')]: 'medium' },
  });
  await admin.call('ai.actionConfirm', idOf(overtaken));
  await expireProposal('fjord', idOf(late).proposalId);
  expect((await proposalsOf(admin, conversationId)).map((p) => p.state)).toEqual(STATES);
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
  await expect(first).toBeFocused();

  await scanWidths('conversation');
});

test('the cards of proposed changes in each state', async () => {
  const chat = chatOn(page);
  await chat.entry(work).click();
  const cards = chat.log.getByRole('article');
  await expect(cards).toHaveCount(STATES.length);
  for (const [i, state] of STATES.entries()) {
    await expect(cards.nth(i)).toHaveAttribute('data-state', state);
  }
  // Three can be confirmed, two asked again: every record and name was read.
  await expect(chat.log.getByRole('button', { name: 'Confirm', exact: true })).toHaveCount(3);
  await expect(chat.log.getByRole('button', { name: 'Ask again', exact: true })).toHaveCount(2);
  await scanWidths('proposals');
  // A change of width or language did not close the conversation: the scans had the cards.
  await expect(cards).toHaveCount(STATES.length);
});

test('from the question to a confirmed change by keyboard', async () => {
  const chat = chatOn(page);
  const row = tasks.at(-1) as Row;
  const name = String(row.values[task.field('title')]);
  const wanted = unique('Raise it');
  const toolCalls = [proposesUpdate(task, row, HIGH)];
  scriptAnswers([{ match: wanted, steps: [{ toolCalls }, { text: 'Press Confirm.' }] }]);
  await chat.input.focus();
  await page.keyboard.type(wanted);
  await page.keyboard.press('Enter');
  const { button, buttons, state, chip } = cardIn(chat.answers, 'Update Task', name);
  await expect(button('Confirm')).toBeEnabled();
  conversations.push(await conversationTitled(admin, wanted));
  await expect(chat.input).toBeFocused();
  for (let i = 0; i < 6 && !(await isFocused(button('Confirm'))); i++)
    await page.keyboard.press('Shift+Tab');
  await expect(button('Confirm')).toBeFocused();
  await page.keyboard.press('Enter');
  // The button is gone: the focus is on what came of it, and goes on from there. It is said too.
  await expect(state).toHaveText('Confirmed.');
  await expect(buttons).toHaveCount(0);
  await expect(state).toBeFocused();
  await expect(chat.block.getByRole('status')).toHaveText(`Updated Task: ${name}.`);
  expect((await readRecord(admin, task.id, row.id)).version).toBe(row.version + 1);
  await page.keyboard.press('Tab');
  await expect(chip).toBeFocused();
});
