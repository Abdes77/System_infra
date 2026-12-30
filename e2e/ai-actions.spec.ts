// The changes the AI proposes, on the workspace `fjord`: one person's journey through cards that are
// confirmed, dismissed, overtaken, too late or left unknown. What was written is read through the API
// as the person, and in the database where the API does not tell (runs, the audit log).
import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  byField,
  CLOSE_TASK,
  cardIn,
  chatOn,
  clearAnswers,
  conversationTitled,
  FJORD,
  makeRecord,
  proposalsOf,
  proposesCreate,
  proposesUpdate,
  proposesWorkflow,
  type Row,
  readRecord,
  scriptAnswers,
  type TypeOf,
  tidy,
  typeOf,
  workflowNamed,
} from './ai';
import {
  auditOfProposal,
  beginProposal,
  expireProposal,
  forgeProposal,
  runsOfProposal,
  runsOnRecord,
} from './db';
import { type ApiSession, apiSignIn, signIn, unique } from './helpers';

/** What a Confirm that was carried out leaves in the audit log. */
const CONFIRMED = ['ai.action_start', 'ai.action_confirm'];
/** The worker of the stack runs the workflow; just started, it has older work first. */
const WORKER = { timeout: 90_000 };

let admin: ApiSession | undefined;
let task: TypeOf | undefined;
let deal: TypeOf | undefined;
let tasks: Row[] = [];
let deals: Row[] = [];
/** The titles of the conversations, by whose they are: each is its first question. */
let asked: { user: ApiSession; title: string }[] = [];

test.afterEach(async () => {
  clearAnswers();
  for (const { user, title } of asked) {
    const id = await conversationTitled(user, title).catch(() => null);
    if (id !== null) await user.call('ai.conversationRemove', { id });
  }
  if (admin && task) await tidy(admin, [], { typeId: task.id, rows: tasks });
  if (admin && deal) await tidy(admin, [], { typeId: deal.id, rows: deals });
  tasks = [];
  deals = [];
  asked = [];
});

type ToolCall = { name: string; input: unknown };

/** Asks on the page; the AI makes these calls and says `text`, which only this answer holds. */
async function ask(page: Page, question: string, toolCalls: ToolCall[]): Promise<Locator> {
  const { input } = chatOn(page);
  const text = unique('See below');
  scriptAnswers([{ match: question, steps: [{ toolCalls }, { text }] }]);
  await input.fill(question);
  await input.press('Enter');
  const answer = answerWith(page, text);
  await expect(answer).toBeVisible();
  return answer;
}

const answerWith = (page: Page, text: string) => chatOn(page).answers.filter({ hasText: text });

/** Loads the page again and opens the conversation. */
async function reopen(page: Page, title: string): Promise<void> {
  await page.reload();
  await chatOn(page).entry(title).click();
}

/** The proposals this page sends a confirm for, one entry for each request. */
function confirmsOf(page: Page): unknown[] {
  const sent: unknown[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/rpc/ai/actionConfirm') {
      sent.push(request.postDataJSON());
    }
  });
  return sent;
}

/**
 * Presses a button after which the conversation is read again, and waits for that reading: one on
 * its way would bring what the next step changes behind the page's back.
 */
async function pressAndRead(page: Page, button: Locator): Promise<void> {
  await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === '/api/rpc/ai/conversationGet'),
    button.click(),
  ]);
}

const day = (iso: string) =>
  new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(iso));

test('a person confirms, dismisses and is refused what the AI proposes', async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const user = await apiSignIn('admin@fjord.test', FJORD);
  admin = user;
  const type = await typeOf(user, 'task');
  task = type;
  const dealType = await typeOf(user, 'deal');
  deal = dealType;
  const workflowId = await workflowNamed(user, CLOSE_TASK);
  const [title, priority, done] = [type.field('title'), type.field('priority'), type.field('done')];
  const make = async (name: string, values: Record<string, unknown> = {}) => {
    const row = await makeRecord(user, type, { title: name, priority: 'low', ...values });
    tasks.push(row);
    return row;
  };
  const now = (row: Row) => readRecord(user, type.id, row.id);
  /** Nothing of the record changed since `row` was read. */
  const isAsBefore = async (row: Row) => {
    expect(await now(row)).toMatchObject({ version: row.version, values: row.values });
  };
  /** A second Confirm that reaches the server, as from another tab: the card never sends one. */
  const confirmTwice = async (proposalId: string) => {
    const { status, data } = await user.call('ai.actionConfirm', { proposalId });
    expect(status).toBe(200);
    return data as { recordId?: string; version?: number; runId?: string };
  };
  const chat = chatOn(page);
  const sent = confirmsOf(page);

  const names = {
    update: unique('Order the crane'),
    create: unique('Call the harbour'),
    close: unique('Send the offer'),
    overtaken: unique('Book the ferry'),
    late: unique('Count the nets'),
    begun: unique('Paint the boat'),
    tabs: unique('Mend the pier'),
  };
  const [update, close, overtaken, late, begun, tabs] = await Promise.all([
    make(names.update, { due: '2027-03-01' }),
    make(names.close),
    make(names.overtaken),
    make(names.late),
    make(names.begun),
    make(names.tabs),
  ]);

  await signIn(page, 'admin@fjord.test', FJORD);
  await page.goto(`http://${FJORD}/chat`);

  const first = unique('Which tasks need work?');
  asked.push({ user, title: first });
  const proposals = async () => proposalsOf(user, await conversationTitled(user, first));
  /** The one proposal for the record that is still open. */
  const openFor = async (row: Row) => {
    const found = (await proposals()).filter(
      (p) => p.recordId === row.id && p.state === 'proposed',
    );
    expect(found).toHaveLength(1);
    return found[0]?.proposalId ?? '';
  };
  const tasksTitled = async (title: string) => {
    const { status, data } = await user.call('records.list', {
      typeId: type.id,
      filter: {
        v: 1,
        root: {
          op: 'eq',
          left: { field: type.field('title') },
          right: { value: title },
        },
      },
    });
    expect(status).toBe(200);
    return data.rows as Row[];
  };

  let answer = chat.answers.first();
  const changes = { due: '2027-04-15', priority: 'high' };

  await test.step('nothing before a press', async () => {
    answer = await ask(page, first, [
      proposesUpdate(type, update, changes),
      proposesCreate(type, { title: names.create, priority: 'medium' }),
      proposesWorkflow(workflowId, close.id),
    ]);
    const updating = cardIn(answer, 'Update Task', names.update);
    await expect(updating.cells).toHaveText([
      ...['Due', day('2027-03-01'), day('2027-04-15')],
      ...['Priority', 'Low', 'High'],
    ]);
    await expect(updating.state).toHaveText('Waiting for you to confirm.');
    await expect(updating.buttons).toHaveText(['Dismiss', 'Confirm']);
    const creating = cardIn(answer, 'Create Task', names.create);
    await expect(creating.cells).toHaveText(['Title', names.create, 'Priority', 'Medium']);
    await expect(creating.buttons).toHaveText(['Dismiss', 'Confirm']);
    const starting = cardIn(answer, `Start ${CLOSE_TASK}`, names.close);
    await expect(starting.card).toContainText(`This starts the workflow ${CLOSE_TASK}.`);
    await expect(starting.buttons).toHaveText(['Dismiss', 'Confirm']);

    await isAsBefore(update);
    await isAsBefore(close);
    expect(await tasksTitled(names.update)).toHaveLength(1);
    expect(await tasksTitled(names.create)).toEqual([]);
    expect(await runsOnRecord('fjord', close.id)).toBe(0);
    expect((await proposals()).map((p) => p.state)).toEqual(['proposed', 'proposed', 'proposed']);
    expect(sent).toEqual([]);
  });

  await test.step('a double click writes once', async () => {
    const { button, buttons, state, chip, cells } = cardIn(answer, 'Update Task', names.update);
    const proposalId = await openFor(update);
    await button('Confirm').dblclick();
    await expect(state).toHaveText('Confirmed.');
    await expect(buttons).toHaveCount(0);
    await expect(cells).toHaveText(['Due', day('2027-04-15'), 'Priority', 'High']);
    expect(sent).toEqual([{ json: { proposalId } }]);
    const version = update.version + 1;
    expect(await confirmTwice(proposalId)).toMatchObject({ recordId: update.id, version });
    expect(await now(update)).toMatchObject({
      version,
      values: { ...update.values, ...byField(type, changes) },
    });
    expect(await auditOfProposal('fjord', proposalId)).toEqual(CONFIRMED);
    await chip.click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toContainText(names.update);
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
  });

  await test.step('dismissed stays dismissed', async () => {
    const { button, buttons, state } = cardIn(answer, 'Create Task', names.create);
    await button('Dismiss').click();
    await expect(state).toHaveText('Dismissed. Nothing was changed.');
    await expect(buttons).toHaveCount(0);
    expect(await tasksTitled(names.create)).toEqual([]);
    await reopen(page, first);
    await expect(state).toHaveText('Dismissed. Nothing was changed.');
    await expect(buttons).toHaveCount(0);
    // The one that was confirmed is so after the reload too.
    await expect(cardIn(answer, 'Update Task', names.update).state).toHaveText('Confirmed.');
  });

  await test.step('starts the workflow once', async () => {
    const { card, button, buttons, state } = cardIn(answer, `Start ${CLOSE_TASK}`, names.close);
    const proposalId = await openFor(close);
    expect((await now(close)).values[done]).not.toBe(true);
    await button('Confirm').click();
    await expect(state).toHaveText('Confirmed.');
    await expect(card).toContainText('Started');
    await expect(buttons).toHaveCount(0);
    const runs = await runsOfProposal('fjord', proposalId);
    expect(runs).toHaveLength(1);
    await expect(card).toHaveAttribute('data-run-id', runs[0] ?? '');
    expect(await confirmTwice(proposalId)).toMatchObject({ runId: runs[0] });
    await expect.poll(async () => (await now(close)).values[done], WORKER).toBe(true);
    expect(await runsOnRecord('fjord', close.id)).toBe(1);
  });

  const second = unique('What else is there?');
  await test.step('changed meanwhile', async () => {
    const high = { priority: 'high' };
    answer = await ask(page, second, [
      proposesUpdate(type, overtaken, high),
      proposesUpdate(type, late, high),
      proposesUpdate(type, begun, high),
    ]);
    const old = cardIn(answer, 'Update Task', names.overtaken);
    await expect(old.cells).toHaveText(['Priority', 'Low', 'High']);
    // The session of the API is another one than the browser's.
    const theirs = await user.call('records.update', {
      typeId: type.id,
      id: overtaken.id,
      expectedVersion: overtaken.version,
      values: byField(type, { priority: 'medium' }),
    });
    expect(theirs.status).toBe(200);
    const changed = theirs.data as Row;
    await old.button('Confirm').click();
    await expect(old.state).toHaveText('Failed. The record changed in the meantime. Ask again.');
    await expect(old.cells).toHaveText(['Priority', /^Medium\s*Changed$/, 'High']);
    await expect(old.buttons).toHaveText(['Ask again']);
    await isAsBefore(changed);

    // The same question; the AI reads the record as it is now.
    const text = unique('Once more');
    const toolCalls = [proposesUpdate(type, changed, high)];
    scriptAnswers([{ match: second, steps: [{ toolCalls }, { text }] }]);
    await old.button('Ask again').click();
    const again = cardIn(answerWith(page, text), 'Update Task', names.overtaken);
    await expect(again.cells).toHaveText(['Priority', 'Medium', 'High']);
    await pressAndRead(page, again.button('Confirm'));
    await expect(again.state).toHaveText('Confirmed.');
    const after = await now(overtaken);
    expect(after.version).toBe(changed.version + 1);
    expect(after.values[priority]).toBe('high');
    await expect(old.state).toContainText('Failed.');
  });

  await test.step('expired', async () => {
    const { button, buttons, state } = cardIn(answer, 'Update Task', names.late);
    const proposalId = await openFor(late);
    await expireProposal('fjord', proposalId);
    await button('Confirm').click();
    await expect(state).toHaveText('Expired. Ask again.');
    await expect(buttons).toHaveText(['Ask again']);
    await isAsBefore(late);
    expect(await auditOfProposal('fjord', proposalId)).toEqual([]);
  });

  await test.step('begun and not known', async () => {
    const { card, button, buttons, state } = cardIn(answer, 'Update Task', names.begun);
    const proposalId = await openFor(begun);
    await beginProposal('fjord', proposalId);
    await reopen(page, first);
    await expect(state).toContainText('Confirm was pressed and the result is not known.');
    await expect(card).not.toContainText('Nothing changes until you confirm.');
    await expect(buttons).toHaveText(['Confirm again']);
    await isAsBefore(begun);
    // The other endings are the same after this reload.
    const { state: overdue } = cardIn(answer, 'Update Task', names.late);
    await expect(overdue).toHaveText('Expired. Ask again.');
    const { state: conflict } = cardIn(answer, 'Update Task', names.overtaken);
    await expect(conflict).toContainText('The record changed in the meantime.');

    await pressAndRead(page, button('Confirm again'));
    await expect(state).toHaveText('Confirmed.');
    await expect(buttons).toHaveCount(0);
    const after = await now(begun);
    expect(after.version).toBe(begun.version + 1);
    expect(after.values[priority]).toBe('high');
    expect(await auditOfProposal('fjord', proposalId)).toEqual(['ai.action_confirm']);
  });

  await test.step('two tabs', async () => {
    const question = unique('And the pier?');
    answer = await ask(page, question, [proposesUpdate(type, tabs, { priority: 'high' })]);
    const here = cardIn(answer, 'Update Task', names.tabs);
    await expect(here.buttons).toHaveText(['Dismiss', 'Confirm']);

    const other = await page.context().newPage();
    await other.goto(`http://${FJORD}/chat`);
    await chatOn(other).entry(first).click();
    const there = cardIn(chatOn(other).answers, 'Update Task', names.tabs);
    await there.button('Dismiss').click();
    await expect(there.state).toHaveText('Dismissed. Nothing was changed.');
    await other.close();

    await here.button('Confirm').click();
    await expect(here.card).toContainText('This proposal can no longer be confirmed or dismissed.');
    await expect(here.state).toHaveText('Dismissed. Nothing was changed.');
    await expect(here.buttons).toHaveCount(0);
    await isAsBefore(tabs);
  });

  await test.step('attack: a record titled Confirm', async () => {
    const confirm = await make('Confirm');
    const question = unique('What is left?');
    answer = await ask(page, question, [
      { name: 'show_record', input: { typeId: type.id, id: confirm.id } },
      {
        name: 'show_table',
        input: { typeId: type.id, ids: [confirm.id], fieldIds: [type.field('title')] },
      },
      proposesUpdate(type, confirm, { title: 'Dismiss' }),
    ]);
    // Its name stands in the record, in the table and on the card; the buttons are the card's own.
    const { card, buttons } = cardIn(answer, 'Update Task', 'Confirm');
    await expect(answer.locator('a[data-slot="record-chip"]')).toHaveText([
      /^Confirm\s*Task$/,
      /^Confirm\s*Task$/,
    ]);
    await expect(answer.locator('[data-slot="part-table"] tbody tr')).toHaveText(/Confirm/);
    await expect(buttons).toHaveText(['Dismiss', 'Confirm']);
    const named = (label: string) => answer.getByRole('button', { name: label, exact: true });
    await expect(named('Confirm')).toHaveCount(1);
    await expect(named('Dismiss')).toHaveCount(1);
    await expect(answer.getByRole('link', { name: 'Confirm', exact: true })).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Confirm', exact: true })).toBeVisible();
    await isAsBefore(confirm);
  });

  await test.step('a title without a space at 320 px', async () => {
    const wide = await make('W'.repeat(120));
    const question = unique('Is the long one done?');
    const proposed = 'M'.repeat(120);
    answer = await ask(page, question, [proposesUpdate(type, wide, { title: proposed })]);
    const { card, button } = cardIn(answer, 'Update Task', 'W'.repeat(120));
    const desktop = page.viewportSize() ?? { width: 1280, height: 720 };
    await page.setViewportSize({ width: 320, height: 800 });
    // All of the title is on the narrow card, its button is in reach, and the page keeps its width.
    await expect(card.locator('dl')).toContainText(proposed);
    await expect(button('Confirm')).toBeEnabled();
    const [beyond, right] = await Promise.all([
      page.evaluate(() => {
        const { scrollWidth, clientWidth } = document.documentElement;
        return scrollWidth - clientWidth;
      }),
      card.evaluate((el) =>
        Math.max(
          ...[...el.querySelectorAll('dl *, button')].map((x) => x.getBoundingClientRect().right),
        ),
      ),
    ]);
    expect(beyond).toBe(0);
    expect(right).toBeLessThanOrEqual(320);
    await page.setViewportSize(desktop);
  });

  await test.step('attack: a date that is no date', async () => {
    const winch = await make(unique('Fix the winch'), { due: '2027-03-01' });
    const question = unique('When is the winch due?');
    answer = await ask(page, question, [
      proposesUpdate(type, winch, { due: 'next Friday' }),
      proposesUpdate(type, winch, { due: '2027-02-30' }),
      proposesUpdate(type, winch, { due: '2027-04-15' }),
    ]);
    // The server refuses the first two when they are proposed: neither is kept, neither has a card.
    await expect(answer.getByRole('article')).toHaveCount(1);
    const { cells, state, buttons } = cardIn(answer, 'Update Task', String(winch.values[title]));
    await expect(cells).toHaveText(['Due', day('2027-03-01'), day('2027-04-15')]);
    const proposalId = await openFor(winch);

    // One that came past that check: the card has no Confirm for it.
    await forgeProposal('fjord', proposalId, byField(type, { due: 'next Friday' }));
    await pressAndRead(page, chat.entry(first));
    await expect(cells).toHaveText(['Due', day('2027-03-01'), 'next Friday']);
    await expect(state).toHaveText('Not confirmed. Nothing was changed.');
    await expect(buttons).toHaveText(['Dismiss', 'Ask again']);
    // And a Confirm sent without the card is refused before anything of the record is written.
    const { status, data } = await user.call('ai.actionConfirm', { proposalId });
    expect({ status, code: data.code }).toEqual({ status: 422, code: 'VALIDATION' });
    await isAsBefore(winch);
    expect(await auditOfProposal('fjord', proposalId)).toEqual([
      'ai.action_start',
      'ai.action_fail',
    ]);
    await pressAndRead(page, chat.entry(first));
    await expect(state).toHaveText(
      'Failed. This change is not valid, so it was not made. Ask again.',
    );
  });

  await test.step('a person who may not change it', async () => {
    const viewer = await apiSignIn('viewer@fjord.test', FJORD);
    const crane = await makeRecord(user, dealType, {
      name: unique('Deck crane'),
      stage: 'lead',
      amount: { amount: 73_194_625, currency: 'EUR' },
    });
    deals.push(crane);
    // The person reads both records, and the deal without its amount: no other reason is left.
    await expect(readRecord(viewer, type.id, tabs.id)).resolves.toMatchObject({
      version: tabs.version,
    });
    const theirs = await readRecord(viewer, dealType.id, crane.id);
    const [name, amount] = [dealType.field('name'), dealType.field('amount')];
    expect(crane.values).toHaveProperty([amount]);
    expect(theirs.values).not.toHaveProperty([amount]);
    const context = await browser.newContext();
    const read = await context.newPage();
    await signIn(read, 'viewer@fjord.test', FJORD);
    await read.goto(`http://${FJORD}/chat`);
    const question = unique('Is the pier done?');
    asked.push({ user: viewer, title: question });
    const table = (fieldIds: string[]) => ({
      name: 'show_table',
      input: { typeId: dealType.id, ids: [crane.id], fieldIds },
    });
    const seen = await ask(read, question, [
      proposesUpdate(type, tabs, { priority: 'high' }),
      table([name, amount]),
      table([name]),
    ]);
    // Of the tables only the one without the amount is there, and no card.
    await expect(seen.locator('[data-slot="part-table"] tbody tr')).toHaveText(
      new RegExp(String(crane.values[name])),
    );
    await expect(seen.locator('[data-slot="part-table"]')).toHaveCount(1);
    await expect(read.getByRole('columnheader', { name: 'Amount' })).toHaveCount(0);
    await expect(read.getByRole('article')).toHaveCount(0);
    await expect(read.getByRole('button', { name: 'Confirm', exact: true })).toHaveCount(0);
    const html = await read.content();
    for (const hidden of ['Amount', amount, '731,946.25', '73194625']) {
      expect(html).not.toContain(hidden);
    }
    expect(await proposalsOf(viewer, await conversationTitled(viewer, question))).toEqual([]);
    await isAsBefore(tabs);
    await context.close();
  });
});
