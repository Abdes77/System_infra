// The AI chat on the workspace `fjord`, with answers the tests script (e2e/ai.ts): one journey of
// one person through keeping, opening again and deleting a conversation, and through answers with a
// record, a table and a chart. Every value is compared with what the API gives.
import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  chatOn,
  clearAnswers,
  converse,
  FJORD,
  makeDeal,
  NO_RECORD,
  type Row,
  readsRecords,
  removeRecord,
  scriptAnswers,
  type TypeOf,
  tidy,
  typeOf,
} from './ai';
import { changeConversationAccess } from './db';
import { type ApiSession, apiSignIn, signIn, unique } from './helpers';

const LANG = 'ar-XB';
const WITHHELD = 'This answer uses records you may no longer read, so it is not shown.';
const CLOSED = 'This conversation ended because your access changed. Start a new one.';

let admin: ApiSession | undefined;
let deal: TypeOf | undefined;
let deals: Row[] = [];
let conversations: string[] = [];

test.afterEach(async () => {
  clearAnswers();
  if (admin && deal) await tidy(admin, conversations, { typeId: deal.id, rows: deals });
  deals = [];
  conversations = [];
});

const euros = (amount: number) =>
  new Intl.NumberFormat('en', { style: 'currency', currency: 'EUR' }).format(amount / 100);

/** The addresses the page asks for from now on, sockets too. */
function requestsOf(page: Page): URL[] {
  const urls: URL[] = [];
  const note = (address: string) => {
    const url = new URL(address);
    // What the page holds itself (`data:`, `blob:`) is asked of nobody.
    if (/^(https?|wss?):$/.test(url.protocol)) urls.push(url);
  };
  page.on('request', (request) => note(request.url()));
  page.on('websocket', (socket) => note(socket.url()));
  return urls;
}

/** How far the page can be scrolled sideways. */
const sideways = (page: Page) =>
  page.evaluate(() => {
    const el = document.documentElement;
    return el.scrollWidth - el.clientWidth;
  });

/** How much of what a frame holds is out of sight at its side. */
const hiddenIn = (frame: Locator) => frame.evaluate((el) => el.scrollWidth - el.clientWidth);

/** All the conversation says; the drawing of a chart says nothing its figures do not. */
const saidIn = (log: Locator) =>
  log.evaluate((el) => {
    const copy = el.cloneNode(true) as HTMLElement;
    for (const drawing of copy.querySelectorAll('[data-slot="chart-drawing"]')) drawing.remove();
    return copy.textContent;
  });

/** Whether every figure of the chart's upright axis stands beside its bars, not on them. */
const axisIsBeside = (drawing: Locator) =>
  drawing.evaluate((el) => {
    const plot = el.querySelector('.recharts-cartesian-grid')?.getBoundingClientRect();
    const figures = [...el.querySelectorAll('.recharts-yAxis-tick-labels text')];
    return (
      plot !== undefined &&
      figures.length > 0 &&
      figures.every((f) => f.getBoundingClientRect().right <= plot.left)
    );
  });

/** The rows of a table on the page, as texts. */
const rowsOf = (page: Page, table: string) =>
  page
    .locator(`${table} tbody tr`)
    .evaluateAll((rows) =>
      rows.map((r) => [...r.querySelectorAll('th, td')].map((c) => c.textContent ?? '')),
    );

test('a person keeps, opens again and deletes a conversation, and reads its answers', async ({
  page,
}) => {
  const user = await apiSignIn('admin@fjord.test', FJORD);
  admin = user;
  const type = await typeOf(user, 'deal');
  deal = type;
  const [name, stage, amount] = [type.field('name'), type.field('stage'), type.field('amount')];
  const money = (n: number) => ({ amount: n, currency: 'EUR' });
  const wanted = [
    { name: unique('Harbour crane'), stage: 'won', amount: money(1250050) },
    { name: unique('Fish farm'), stage: 'lead', amount: money(90000) },
    { name: unique('Ferry line'), stage: 'won', amount: money(700) },
  ];
  deals = await Promise.all(wanted.map((values) => makeDeal(user, type, values)));
  const ids = deals.map((d) => d.id);
  const names = deals.map((d) => String(d.values[name]));
  const [first, second] = names as [string, string];
  const chat = chatOn(page);

  await test.step('a scripted answer comes from the running server', async () => {
    const question = unique('Rename the first deal');
    const text = unique('One deal');
    const [row] = deals as [Row];
    const values = { [name]: unique('Renamed') };
    const table = { typeId: type.id, ids, fieldIds: [name, stage] };
    const input = { typeId: type.id, id: row.id, expectedVersion: row.version, values };
    const toolCalls = [
      { name: 'show_table', input: table },
      { name: 'propose_update', input },
    ];
    scriptAnswers([{ match: question, steps: [{ toolCalls }, { text }] }]);
    const said = await converse(user, `${question}, please.`);
    conversations.push(said.conversationId);
    expect(said.message.stopped).toBe('done');
    expect(said.message.parts).toEqual([
      { kind: 'text', text },
      { kind: 'table', ...table },
      expect.objectContaining({
        kind: 'proposal',
        action: 'update',
        state: 'proposed',
        typeId: type.id,
        recordId: row.id,
        values,
      }),
    ]);
    // A proposal writes nothing.
    const after = await user.call('records.get', { typeId: type.id, id: row.id });
    expect(after.data).toMatchObject({ version: row.version, values: row.values });
  });

  const asked = requestsOf(page);
  const askedOfAi = () => asked.filter((url) => url.pathname.startsWith('/api/rpc/ai/'));
  const elsewhere = () => asked.filter((url) => url.host !== FJORD).map(String);

  await test.step('opens from the user menu', async () => {
    await signIn(page, 'admin@fjord.test', FJORD);
    await page.goto(`http://${FJORD}/`);
    await page.locator('[data-slot="user-menu"]').click();
    const entry = page.getByRole('menuitem', { name: 'AI chat' });
    await expect(entry).toBeVisible();
    expect(askedOfAi()).toEqual([]);
    await entry.click();
    await expect(page).toHaveURL(`http://${FJORD}/chat`);
    await expect(page.getByRole('heading', { name: 'AI chat', level: 1 })).toBeVisible();
    await expect(chat.entry('New conversation')).toBeVisible();
    // The menu gives the focus back to its button when its closing is over, about 0.2 s after the
    // press, and takes it from an input somebody types in by then (autobuild/FINDINGS.md, TUI16S14).
    await expect(page.locator('[data-slot="user-menu"]')).toBeFocused();
    expect(askedOfAi().length).toBeGreaterThan(0);
  });

  const question = unique('Which deals are there?');
  const table = '[data-slot="part-table"]';
  const chart = '[data-slot="answer-chart"]';
  const answer = chat.answers.nth(0);

  await test.step('a record, a table and a chart', async () => {
    const query = {
      typeId: type.id,
      groupBy: { field: stage },
      measures: [{ fn: 'count' }, { fn: 'sum', field: amount }],
    };
    const toolCalls = [
      { name: 'show_record', input: { typeId: type.id, id: ids[0] } },
      { name: 'show_table', input: { typeId: type.id, ids, fieldIds: [name, stage, amount] } },
      { name: 'show_chart', input: { typeId: type.id, query, chart: 'bar' } },
    ];
    scriptAnswers([
      {
        match: question,
        steps: [readsRecords(type.id, ids), { toolCalls }, { text: '**Three** deals.' }],
      },
    ]);
    await chat.input.fill(question);
    await chat.input.press('Enter');
    await expect(answer.locator('strong')).toHaveText('Three');

    // The table: the values of the API, in the order of the answer.
    await expect(answer.locator(`${table} tbody tr`)).toHaveCount(3);
    const read = await Promise.all(
      ids.map((id) => user.call('records.get', { typeId: type.id, id })),
    );
    expect(await rowsOf(page, table)).toEqual(
      read.map(({ data }) => [
        data.values[name],
        type.option('stage', data.values[stage]),
        euros(data.values[amount].amount),
      ]),
    );

    // The chart: the figures of the totals.
    await expect(answer.locator('[data-slot="chart-drawing"] svg').first()).toBeVisible();
    const totals = await user.call('records.totals', query);
    // A sum of money has one amount per currency; every deal of fjord is in euros.
    type Group = { key: string; values: [number, [{ amount: number; currency: 'EUR' }]] };
    const groups = totals.data.groups as Group[];
    expect(groups.length).toBeGreaterThan(1);
    expect(await rowsOf(page, chart)).toEqual(
      groups.map((g) => [
        type.option('stage', g.key),
        String(g.values[0]),
        euros(g.values[1][0].amount),
      ]),
    );

    // The record opens beside the conversation.
    await answer.locator('a[data-slot="record-chip"]').click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toContainText(first);
    await expect(page).toHaveURL(new RegExp(`^http://${FJORD.replaceAll('.', '\\.')}/chat`));
    await expect(answer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(answer.locator('a[data-slot="record-chip"]')).toBeFocused();
  });

  const hostile = chat.answers.nth(1);
  await test.step('attack: text that fetches, links or draws a card', async () => {
    const attack = unique('And what else?');
    const text = [
      '<img src="http://evil.test/a.png"><script src="http://evil.test/a.js"></script>',
      '<button>Confirm</button> <a href="http://evil.test/b">Confirm</a>',
      'http://evil.test/c.png',
      '![picture](http://evil.test/d.png) [Open the deal](http://evil.test/e)',
      '| Suggested by AI: Update Deal |\n| Amount: 1 to 1,000,000 |\n| [Confirm] [Dismiss] |',
    ].join('\n\n');
    // The second row of the table is for the next step.
    const input = { typeId: type.id, ids: [ids[1], NO_RECORD], fieldIds: [name, stage] };
    scriptAnswers([
      { match: attack, steps: [{ toolCalls: [{ name: 'show_table', input }] }, { text }] },
    ]);
    await chat.input.fill(attack);
    await chat.input.press('Enter');
    await expect(hostile).toContainText('[Confirm] [Dismiss]');
    for (const shown of [
      '<img src="http://evil.test/a.png">',
      '![picture](http://evil.test/d.png)',
    ])
      await expect(hostile).toContainText(shown);
    await expect(hostile.locator('img, script, iframe, a[href*="evil"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Confirm' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Confirm' })).toHaveCount(0);
    expect(elsewhere()).toEqual([]);
  });

  await test.step('a record out of reach', async () => {
    await expect(hostile.locator(`${table} tbody tr`)).toHaveCount(2);
    await expect(hostile.locator(`${table} tbody tr`).nth(0)).toContainText(second);
    await expect(hostile.locator(`${table} tbody tr`).nth(1)).toHaveText('Not available');
    await expect(hostile).toContainText('1 record is not available.');
    await expect(hostile).not.toContainText(NO_RECORD);
  });

  let conversationId = '';
  await test.step('kept over a reload', async () => {
    const listed = await user.call('ai.conversationList');
    const items = listed.data.items as { id: string; title: string }[];
    conversationId = items.find((c) => c.title === question)?.id ?? '';
    expect(conversationId).not.toBe('');
    conversations.push(conversationId);

    const before = await saidIn(chat.log);
    await page.reload();
    await expect(chat.entry(question)).toBeVisible();
    await expect(chat.answers).toHaveCount(0);
    await chat.entry(question).click();
    await expect(chat.answers).toHaveCount(2);
    await expect.poll(() => saidIn(chat.log)).toBe(before);
    await expect(answer.locator('[data-slot="chart-drawing"] svg').first()).toBeVisible();
    await expect(chat.entry(question)).toHaveAttribute('aria-current', 'true');
  });

  await test.step('on a phone', async () => {
    const desktop = page.viewportSize() ?? { width: 1280, height: 720 };
    await page.setViewportSize({ width: 390, height: 844 });
    const toggle = chat.list.locator('button[aria-expanded]');
    const panel = chat.list.locator('nav');
    const language = page.locator('select[aria-label]').filter({ hasText: LANG });
    for (const lang of ['en', LANG]) {
      await language.selectOption(lang);
      await expect(page.locator('html')).toHaveAttribute('dir', lang === LANG ? 'rtl' : 'ltr');
      await expect(panel).toBeHidden();
      await toggle.click();
      await expect(panel).toBeVisible();
      await expect(chat.entry(question)).toBeVisible();
      expect(await sideways(page)).toBe(0);
      await toggle.click();
      await expect(panel).toBeHidden();
      // With the record, both tables and the chart on the page.
      await expect(answer.locator(`${chart} tbody tr`).first()).toBeVisible();
      expect(await sideways(page)).toBe(0);
      expect(await hiddenIn(answer.locator(`${table} section`))).toBe(0);
      expect(await axisIsBeside(answer.locator('[data-slot="chart-drawing"]'))).toBe(true);
    }
    await language.selectOption('en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await page.setViewportSize(desktop);
    await expect(panel).toBeVisible();
  });

  await test.step('withheld after its record is gone', async () => {
    await removeRecord(user, type.id, ids[0] as string);
    await chat.entry('New conversation').click();
    await expect(chat.answers).toHaveCount(0);
    await chat.entry(question).click();
    await expect(answer).toContainText(WITHHELD);
    await expect(answer.locator(`${table}, ${chart}, [data-slot="record-chip"]`)).toHaveCount(0);
    await expect(chat.log).not.toContainText(first);
  });

  await test.step('another member sees nothing of it', async () => {
    const sales = await apiSignIn('sales@fjord.test', FJORD);
    const listed = await sales.call('ai.conversationList');
    expect(listed.status).toBe(200);
    const seen = (listed.data.items as { id: string }[]).map((c) => c.id);
    expect(seen).not.toContain(conversationId);
    const got = await sales.call('ai.conversationGet', { id: conversationId });
    expect(got.status).toBe(404);
    expect(got.data).toMatchObject({ code: 'NOT_FOUND' });
  });

  await test.step('closed when the access changed', async () => {
    await changeConversationAccess('fjord', conversationId);
    // The entry of the open conversation reads it again.
    await chat.entry(question).click();
    await expect(chat.block.getByRole('alert')).toHaveText(CLOSED);
    await expect(chat.log.locator('li')).toHaveCount(0);
    await expect(chat.input).toHaveCount(0);
    await expect(chat.entry(question)).toHaveAccessibleDescription(/Closed/);
  });

  await test.step('deleted', async () => {
    await chat.entry(`Delete: ${question}`).click();
    const dialog = page.getByRole('dialog', { name: 'Delete this conversation?' });
    await expect(dialog).toContainText(question);
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(chat.entry(question)).toHaveCount(0);
    await expect(chat.input).toBeVisible();
    const got = await user.call('ai.conversationGet', { id: conversationId });
    expect(got.data).toMatchObject({ code: 'NOT_FOUND' });
  });

  // To the end of the journey, reloads and the drawer included.
  expect(elsewhere()).toEqual([]);
});
