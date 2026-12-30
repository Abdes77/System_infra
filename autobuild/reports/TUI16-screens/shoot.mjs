// The pictures of the AI chat (track TUI16, step S12): every state at 1440 x 900 and 390 x 844.
//   node tools/e2e/reset.mjs
//   pnpm dev:stack --target e2e --no-seed          (leave it running)
//   node --env-file=.env.e2e --import tsx autobuild/reports/TUI16-screens/shoot.mjs [name...]
// Not a test. It stops at the first state that does not come up, at a page that scrolls sideways and
// at a picture over 200 kB. It empties the administrator's conversations on `fjord` first and leaves
// its records. States marked ROUTED answer a request in the browser; all others are the server's.
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';
import {
  CLOSE_TASK,
  cardIn,
  chatOn,
  clearAnswers,
  conversationTitled,
  converse,
  FJORD,
  makeRecord,
  proposalsOf,
  proposesCreate,
  proposesUpdate,
  proposesWorkflow,
  readRecord,
  readsRecords,
  removeRecord,
  scriptAnswers,
  typeOf,
  workflowNamed,
} from '../../../e2e/ai.ts';
import { beginProposal, changeConversationAccess, expireProposal } from '../../../e2e/db.ts';
import { apiSignIn, signIn } from '../../../e2e/helpers.ts';
import { browserUse } from '../../../tools/e2e/browser.mjs';

const SIZES = [
  ['desktop', { width: 1440, height: 900 }],
  ['phone', { width: 390, height: 844 }],
];
const MAX_BYTES = 200_000;
const only = process.argv.slice(2);
const browser = await chromium.launch(browserUse().launchOptions);
const context = await browser.newContext({ viewport: SIZES[0][1], reducedMotion: 'reduce' });
const admin = await apiSignIn('admin@fjord.test', FJORD);
const [deal, task] = [await typeOf(admin, 'deal'), await typeOf(admin, 'task')];
const euros = (amount) => ({ amount: amount * 100, currency: 'EUR' });

/** Takes the page as it is now at both widths; `at` is brought into view, `phone` runs before the second. */
async function shoot(page, name, at, phone) {
  for (const [size, viewport] of SIZES) {
    await page.setViewportSize(viewport);
    if (size === 'phone') await phone?.();
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.activeElement?.blur?.());
    await at?.evaluate((el) => {
      const tall = el.getBoundingClientRect().height > window.innerHeight - 180;
      el.scrollIntoView({ block: tall ? 'end' : 'center' });
    });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(700);
    const over = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    if (over > 0) throw new Error(`${name}-${size}: the page scrolls sideways by ${over} px`);
    const path = join(import.meta.dirname, `${name}-${size}.jpg`);
    await page.screenshot({ path, type: 'jpeg', quality: 60, animations: 'disabled' });
    const bytes = statSync(path).size;
    if (bytes > MAX_BYTES) throw new Error(`${name}-${size}: ${bytes} bytes`);
  }
  console.log(name);
}

const rpc = (procedure) => `**/api/rpc/ai/${procedure}`;
const refuse = (page, procedure, status, code, data) =>
  page.route(rpc(procedure), (route) =>
    route.fulfill({ status, json: { json: { defined: true, code, status, message: code, data } } }),
  );
/** The turns of the model: its calls, when it makes any, then its text. */
const stepsOf = (toolCalls, text) => [...(toolCalls.length ? [{ toolCalls }] : []), { text }];

async function openChat(from = context) {
  const page = await from.newPage();
  await page.goto(`http://${FJORD}/chat`);
  await expect(chatOn(page).block).toBeVisible();
  return page;
}

/** Asks on the page and waits for the answer. */
async function ask(page, question, toolCalls, text) {
  const { input, answers } = chatOn(page);
  scriptAnswers([{ match: question, steps: stepsOf(toolCalls, text) }]);
  await input.fill(question);
  await input.press('Enter');
  const answer = answers.filter({ hasText: text });
  await expect(answer).toBeVisible();
  return answer;
}

/** Asks without the page. */
async function told(question, text, toolCalls = [], into = null) {
  scriptAnswers([{ match: question, steps: stepsOf(toolCalls, text) }]);
  return (await converse(admin, question, into)).conversationId;
}

async function openConversation(page, title) {
  await chatOn(page).entry(title).click();
}

const makeTask = (title, values = {}) =>
  makeRecord(admin, task, { title, priority: 'medium', ...values });

/** A new page with one question whose answer holds one card. */
async function withCard({ question, text, call, heading, name, from }) {
  const page = await openChat(from);
  const answer = await ask(page, question, [call], text);
  const parts = cardIn(answer, heading, name);
  await expect(parts.card).toBeVisible();
  const id = await conversationTitled(admin, question);
  const proposalId = (await proposalsOf(admin, id))[0].proposalId;
  return { page, ...parts, conversation: question, proposalId };
}

/** The usual one: the due date and the priority of a task change. */
async function updateCard(title, question, { due = '2027-01-08', to = '2027-01-15', from } = {}) {
  const row = await makeTask(title, { due });
  const made = await withCard({
    question,
    text: 'I can move it for you. Please check the change first.',
    call: proposesUpdate(task, row, { due: to, priority: 'high' }),
    heading: 'Update Task',
    name: title,
    from,
  });
  await expect(made.button('Confirm')).toBeVisible();
  return { ...made, row };
}

const changedElsewhere = async (row, values) => {
  const now = await readRecord(admin, task.id, row.id);
  const done = await admin.call('records.update', {
    typeId: task.id,
    id: row.id,
    expectedVersion: now.version,
    values: Object.fromEntries(Object.entries(values).map(([k, v]) => [task.field(k), v])),
  });
  if (done.status !== 200) throw new Error(`records.update answered ${done.status}`);
};

let pipeline;
/** The deals the answers are about, made once. */
async function deals() {
  pipeline ??= await Promise.all(
    [
      { name: 'Nordvik harbour crane', stage: 'proposal', amount: euros(48_500) },
      { name: 'Ferry terminal lighting', stage: 'negotiation', amount: euros(12_900) },
      { name: 'Fish farm sensors', stage: 'qualified', amount: euros(23_750) },
    ].map((values) => makeRecord(admin, deal, { ...values, expected_close: '2027-01-29' })),
  );
  return pipeline;
}
const dealTable = (rows) => ({
  name: 'show_table',
  input: {
    typeId: deal.id,
    ids: rows.map((r) => r.id),
    fieldIds: ['name', 'stage', 'amount'].map((key) => deal.field(key)),
  },
});

const STATES = {
  async empty() {
    const page = await openChat();
    await expect(chatOn(page).list).toContainText('No conversations yet.');
    await shoot(page, 'empty');
  },

  async conversations() {
    const said = [
      ['Which leads came in this week?', 'Four leads came in this week.'],
      ['What did we agree with Bergen Marine?', 'You agreed on a visit in the second week of January.'],
      ['Who looks after Oslo Fjord Tours?', 'Oslo Fjord Tours has no owner yet.'],
      ['Which quotes run out in January?', 'Two quotes run out in January.'],
      ['Which customers did we not call in December?', 'You called every customer in December.'],
    ];
    for (const [question, text] of said) await told(question, text);
    const page = await openChat();
    const [question, text] = said[3];
    await openConversation(page, question);
    await expect(chatOn(page).answers).toContainText(text);
    const { list, entry } = chatOn(page);
    await shoot(page, 'conversations', undefined, async () => {
      await list.locator('button[aria-expanded]').click();
      await expect(entry(question)).toBeVisible();
    });
  },

  // ROUTED
  async 'list-failed'() {
    const page = await context.newPage();
    await refuse(page, 'conversationList', 500, 'INTERNAL');
    await page.goto(`http://${FJORD}/chat`);
    const { list } = chatOn(page);
    const failed = list.getByText('The conversations could not be loaded.');
    await expect(failed).toBeVisible({ timeout: 30_000 });
    await shoot(page, 'list-failed', undefined, async () => {
      await list.locator('button[aria-expanded]').click();
      await expect(failed).toBeVisible();
    });
  },

  async 'answer-record-table'() {
    const rows = await deals();
    const page = await openChat();
    const answer = await ask(
      page,
      'Which deals can we close in January?',
      [
        { name: 'show_record', input: { typeId: deal.id, id: rows[0].id } },
        dealTable(rows),
      ],
      'Three deals can close in January. The largest is the harbour crane for Nordvik.',
    );
    await expect(answer.locator('[data-slot="part-table"] tbody tr')).toHaveCount(3);
    await expect(answer.locator('a[data-slot="record-chip"]')).toBeVisible();
    await shoot(page, 'answer-record-table', answer);
  },

  async 'answer-chart'() {
    await deals();
    const page = await openChat();
    const query = {
      typeId: deal.id,
      groupBy: { field: deal.field('stage') },
      measures: [{ fn: 'sum', field: deal.field('amount') }],
    };
    const answer = await ask(
      page,
      'How much are our deals worth in each stage?',
      [{ name: 'show_chart', input: { typeId: deal.id, query, chart: 'bar' } }],
      'Here are your deals by stage.',
    );
    await expect(answer.locator('[data-slot="chart-drawing"] svg').first()).toBeVisible();
    await shoot(page, 'answer-chart', answer);
  },

  async 'answer-withheld'() {
    const row = await makeRecord(admin, deal, {
      name: 'Old quay repair',
      stage: 'lead',
      amount: euros(8_000),
    });
    const question = 'What do we know about the old quay repair?';
    scriptAnswers([
      {
        match: question,
        steps: [
          readsRecords(deal.id, [row.id]),
          { toolCalls: [dealTable([row])] },
          { text: 'It is a new lead.' },
        ],
      },
    ]);
    await converse(admin, question);
    await removeRecord(admin, deal.id, row.id);
    const page = await openChat();
    await openConversation(page, question);
    await expect(chatOn(page).answers).toContainText('you may no longer read');
    await shoot(page, 'answer-withheld');
  },

  // ROUTED
  async 'answer-failed'() {
    const page = await openChat();
    await refuse(page, 'converse', 500, 'INTERNAL');
    const { block, input } = chatOn(page);
    await input.fill('Which invoices are still open?');
    await input.press('Enter');
    await expect(block.getByRole('alert')).toBeVisible();
    await shoot(page, 'answer-failed');
  },

  async 'conversation-closed'() {
    const question = 'Which deals does the Bergen team have?';
    const id = await told(question, 'The Bergen team has six open deals.');
    await changeConversationAccess('fjord', id);
    const page = await openChat();
    await openConversation(page, question);
    await expect(chatOn(page).block.getByRole('alert')).toContainText('your access changed');
    await shoot(page, 'conversation-closed');
  },

  // Twenty questions, asked of the server.
  async 'conversation-full'() {
    const first = 'Prepare my week with me';
    let id = await told(first, 'Gladly. Your week has nine tasks and two visits.');
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    const more = days.flatMap((day) => [
      [`What is planned for ${day}?`, `${day} has two tasks.`],
      [`Who do I meet on ${day}?`, `Nobody is planned for ${day}.`],
      [`Which deals close on ${day}?`, `No deal closes on ${day}.`],
      [`Is there a visit on ${day}?`, `There is no visit on ${day}.`],
    ]);
    for (const [question, text] of more.slice(0, 19)) id = await told(question, text, [], id);
    const page = await openChat();
    await openConversation(page, first);
    const notice = chatOn(page).block.getByText('This conversation is full. Start a new one.');
    await expect(notice).toBeVisible();
    await shoot(page, 'conversation-full', notice);
  },

  async 'conversation-gone'() {
    const question = 'What is left to do for the trade fair?';
    const id = await told(question, 'Three tasks are left.');
    const page = await openChat();
    await expect(chatOn(page).entry(question)).toBeVisible();
    await admin.call('ai.conversationRemove', { id });
    await openConversation(page, question);
    await expect(chatOn(page).block.getByRole('alert')).toContainText('no longer exists');
    await shoot(page, 'conversation-gone');
  },

  // ROUTED
  async 'conversation-failed'() {
    const question = 'Which customers are in Stavanger?';
    await told(question, 'Two customers are in Stavanger.');
    const page = await openChat();
    await refuse(page, 'conversationGet', 500, 'INTERNAL');
    await openConversation(page, question);
    await expect(chatOn(page).block.getByRole('alert')).toBeVisible({ timeout: 30_000 });
    await shoot(page, 'conversation-failed');
  },

  async 'conversation-delete'() {
    const question = 'How did last month go?';
    await told(question, 'You won two deals last month.');
    const page = await openChat();
    await openConversation(page, question);
    await expect(chatOn(page).answers).toHaveCount(1);
    await chatOn(page).entry(`Delete: ${question}`).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await shoot(page, 'conversation-delete');
  },

  // ROUTED: the refusal to keep; the answer that follows is the server's.
  async 'not-kept'() {
    const page = await openChat();
    const issues = [{ path: '', code: 'support_session' }];
    await refuse(page, 'converse', 422, 'VALIDATION', { issues });
    await ask(page, 'Which deals are new?', [], 'Two deals are new this week.');
    await expect(chatOn(page).block).toContainText('This conversation is not kept');
    await shoot(page, 'not-kept');
  },

  async 'card-create'() {
    const { page, card } = await withCard({
      question: 'Remind me to send the offer to Nordvik next Friday',
      text: 'I can make a task for it.',
      call: proposesCreate(task, {
        title: 'Send the offer to Nordvik',
        due: '2027-01-08',
        priority: 'high',
      }),
      heading: 'Create Task',
      name: 'Send the offer to Nordvik',
    });
    await shoot(page, 'card-create', card);
  },

  async 'card-update'() {
    const { page, card } = await updateCard(
      'Send the offer to Nordvik',
      'Move the offer to Nordvik to the 15th',
    );
    await shoot(page, 'card-update', card);
  },

  async 'card-workflow'() {
    const row = await makeTask('Book the crane driver', { due: '2027-01-05' });
    const { page, card } = await withCard({
      question: 'The crane driver is booked, close that task',
      text: 'I can start the workflow that closes it.',
      call: proposesWorkflow(await workflowNamed(admin, CLOSE_TASK), row.id),
      heading: `Start ${CLOSE_TASK}`,
      name: 'Book the crane driver',
    });
    await shoot(page, 'card-workflow', card);
  },

  // The members of `fjord` have no names, so the person cannot be said in words.
  async 'card-incomplete'() {
    const row = await makeTask('Prepare the visit to Bergen', { due: '2027-01-12' });
    const { data: me } = await admin.call('me.get');
    const { page, card, button } = await withCard({
      question: 'Give the visit to Bergen to me',
      text: 'I can hand the task over.',
      call: proposesUpdate(task, row, { assignee: me.user.id, due: '2027-01-11' }),
      heading: 'Update Task',
      name: 'Prepare the visit to Bergen',
    });
    await expect(card).toContainText('cannot be shown in full');
    await expect(button('Confirm')).toHaveCount(0);
    await shoot(page, 'card-incomplete', card);
  },

  // ROUTED: the answer to Confirm does not come.
  async 'card-doing'() {
    const { page, card, button } = await updateCard(
      'Order the spare parts',
      'We need the spare parts a week later',
    );
    await page.route(rpc('actionConfirm'), () => {});
    await button('Confirm').click();
    await expect(button('Confirming…')).toBeVisible();
    await shoot(page, 'card-doing', card);
  },

  async 'card-done'() {
    const { page, card, button, state } = await updateCard(
      'Send the contract to Oslo Fjord Tours',
      'Move the contract for Oslo Fjord Tours to the 15th',
    );
    await button('Confirm').click();
    await expect(state).toHaveText('Confirmed.');
    await expect(chatOn(page).block.getByRole('status')).toContainText('Updated Task');
    await shoot(page, 'card-done', card);
  },

  async 'card-dismissed'() {
    const { page, card, button, state } = await updateCard(
      'Call the harbour master',
      'Should we call the harbour master later?',
    );
    await button('Dismiss').click();
    await expect(state).toHaveText('Dismissed. Nothing was changed.');
    await shoot(page, 'card-dismissed', card);
  },

  async 'card-failed'() {
    const { page, card, button, buttons, state, row } = await updateCard(
      'Check the lights at the ferry terminal',
      'Move the check of the ferry terminal to the 15th',
    );
    await changedElsewhere(row, { due: '2027-01-11' });
    await button('Confirm').click();
    await expect(state).toContainText('Failed.');
    await expect(card).toContainText('Changed');
    await expect(buttons).toHaveText(['Ask again']);
    await shoot(page, 'card-failed', card);
  },

  // The record is read again after 30 s.
  async 'card-changed'() {
    const { page, card, row } = await updateCard(
      'Invite the guests to the opening',
      'Move the invitations for the opening to the 15th',
    );
    await changedElsewhere(row, { due: '2027-01-11' });
    await expect(card).toContainText('This record changed after the proposal was made.', {
      timeout: 60_000,
    });
    await shoot(page, 'card-changed', card);
  },

  async 'card-expired'() {
    const { page, card, button, state, proposalId } = await updateCard(
      'Print the price list',
      'The price list can wait until the 15th',
    );
    await expireProposal('fjord', proposalId);
    await button('Confirm').click();
    await expect(state).toHaveText('Expired. Ask again.');
    await shoot(page, 'card-expired', card);
  },

  async 'card-begun'() {
    const { page, card, state, conversation, proposalId } = await updateCard(
      'Pay the deposit for the hall',
      'Move the deposit for the hall to the 15th',
    );
    await beginProposal('fjord', proposalId);
    await page.reload();
    await openConversation(page, conversation);
    await expect(state).toContainText('the result is not known');
    await shoot(page, 'card-begun', card);
  },

  // ROUTED: the workspace's features without `ai.chat`.
  async 'no-plan'() {
    const page = await context.newPage();
    await page.route('**/api/rpc/me/get', async (route) => {
      const { data } = await admin.call('me.get');
      const features = data.features.filter((key) => key !== 'ai.chat');
      await route.fulfill({ json: { json: { ...data, features } } });
    });
    await page.goto(`http://${FJORD}/chat`);
    await expect(page.locator('[data-slot="chat-not-in-plan"]')).toBeVisible();
    await shoot(page, 'no-plan');
  },

  // Last: the language is kept.
  async 'right-to-left'() {
    const question = 'Move the call with Nordvik to the 15th';
    const { page } = await updateCard('Call Nordvik about the offer', question);
    const language = page.locator('select[aria-label]').filter({ hasText: 'ar-XB' });
    await language.selectOption('ar-XB');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const card = page.getByRole('article');
    await expect(card).toBeVisible();
    await shoot(page, 'right-to-left', card);
    await language.selectOption('en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  },
};

const wrong = only.filter((name) => !Object.hasOwn(STATES, name));
if (wrong.length) throw new Error(`no such picture: ${wrong.join(', ')}`);
try {
  await signIn(context, 'admin@fjord.test', FJORD);
  for (;;) {
    const { data } = await admin.call('ai.conversationList');
    if (data.items.length === 0) break;
    for (const { id } of data.items) await admin.call('ai.conversationRemove', { id });
  }
  for (const [name, take] of Object.entries(STATES)) {
    if (only.length && !only.includes(name)) continue;
    try {
      await take();
    } catch (error) {
      const page = context.pages().at(-1);
      await page?.screenshot({ path: join(import.meta.dirname, '../../../.tmp/shoot-failed.png') });
      throw new Error(`${name}: ${error.message}`);
    }
    for (const page of context.pages()) await page.close();
  }
} finally {
  clearAnswers();
  await browser.close();
}
