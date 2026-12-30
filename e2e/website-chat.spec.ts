// The website chat on the page of another site (QU18.11): the built script of the workspace's host
// on an `https://` page of a customer's own site, answered by Playwright, against the real API and
// worker. The site has a strict content policy: scripts and calls to the workspace's host only, and
// no style in its markup.
//
// While any route is active on a page, Playwright answers every CORS preflight itself and allows
// everything. So the first and the last test take the site's route away before the chat calls the
// API, and only they prove what the API says to a preflight; the second and the third need theirs.
import { expect, type Locator, type Page, type Route, test } from '@playwright/test';
import { snippetOf } from '../apps/client/src/views/settings/inbox-setup/website/snippet';
import {
  type Ask,
  boundInbox,
  removeAll,
  removeChannels,
  removeCustomers,
  WORKER_MS,
} from './channel-cleanup';
import { type ApiSession, api, apiSignIn, tenantHost, unique } from './helpers';

const ACME = tenantHost('acme');
const BASE = `http://${ACME}`;
const SITE = 'https://www.shop.example';
const OTHER_SITE = 'https://www.other.example';
const SESSION_PATH = '/api/inbox/widget/session';
const MESSAGES_PATH = '/api/inbox/widget/messages';
const POLICY = `default-src 'none'; script-src ${BASE}; connect-src ${BASE}; style-src 'self'`;
/** The one text for a refusal, an ended session and no network: a page cannot tell them apart. */
const DOWN = 'We cannot connect right now. Please try again later.';

let admin: Ask;
let sales: Ask;
let channel: { externalId: string };
const channelName = unique('Website chat');
const title = unique('Shop chat');
const greeting = unique('Hello, how can we help?');
/** What the visitors sent to the server, to be removed at the end. */
const written: string[] = [];

/** The calls of a signed-in member; anything but 200 is an error. */
const askAs = (session: ApiSession): Ask => {
  return async (procedure, input) => {
    const { status, data } = await session.call(procedure, input);
    if (status !== 200) throw new Error(`${procedure} answered ${status}`);
    return data;
  };
};

test.beforeAll(async () => {
  admin = askAs(await apiSignIn('admin@acme.test', ACME));
  sales = askAs(await apiSignIn('sales@acme.test', ACME));
  await boundInbox(admin);
  channel = await admin('inbox.channels.create', {
    kind: 'widget',
    name: channelName,
    settings: { allowedOrigins: [SITE], greeting },
  });
});

test.afterAll(async () => {
  test.setTimeout(120_000);
  await removeAll([
    () => removeCustomers(admin, written.splice(0)),
    () => removeChannels(admin, [channelName]),
  ]);
});

// Chromium asks before a public page may call this machine; `*.localhost` is no mixed content.
test.beforeEach(({ context }) => context.grantPermissions(['local-network-access']));

/** Remembers every message the page sends, whatever becomes of the test after it. */
function noteWritten(page: Page): void {
  page.on('request', (request) => {
    if (request.method() !== 'POST' || !request.url().endsWith(MESSAGES_PATH)) return;
    const { text } = request.postDataJSON() as { text?: string };
    if (text) written.push(text);
  });
}

/** Opens the page of `site` with the line for the website in it, its address the local one. */
async function openSite(page: Page, site: string): Promise<{ refusals: string[] }> {
  // What the browser refused because of the site's policy.
  const refusals: string[] = [];
  page.on('console', (line) => {
    if (/content security policy/i.test(line.text())) refusals.push(line.text());
  });
  const line = snippetOf({ origin: BASE, key: channel.externalId, title, color: '#7a1f5c' });
  await page.route(`${site}/**`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      headers: { 'content-security-policy': POLICY },
      body: `<!doctype html><html lang="en"><title>Shop</title><h1>Shop</h1>${line}</html>`,
    }),
  );
  await page.goto(`${site}/`);
  expect(await page.evaluate(() => location.origin)).toBe(site);
  return { refusals };
}

/** The open panel, once the visitor pressed the bubble. */
async function openChat(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Open the chat', exact: true }).click();
  const chat = page.getByRole('dialog', { name: title });
  await expect(chat).toBeVisible();
  return chat;
}

/** The line at the top of the panel that says what is wrong with the connection. */
const notice = (chat: Locator): Locator => chat.locator('.notice .words');

/** The visitor gives a name and starts. */
async function start(chat: Locator, name: string): Promise<void> {
  await chat.getByLabel('Name', { exact: true }).fill(name);
  await chat.getByRole('button', { name: 'Start the chat' }).click();
}

/** The visitor writes, and the message stands in the list as theirs. */
async function write(chat: Locator, text: string): Promise<Locator> {
  await chat.getByRole('textbox', { name: 'Write a message' }).fill(text);
  await chat.getByRole('button', { name: 'Send', exact: true }).click();
  const row = chat.getByRole('listitem').filter({ hasText: text });
  await expect(row).toContainText('You');
  return row;
}

type Item = {
  row: { id: string; values: Record<string, unknown> };
  deliveryState: { state: string; errorCode: string | null };
};

/** The id of the lead of the visitor `name`, once the team has the message `text`. */
async function arrived(name: string, text: string): Promise<string> {
  let leadId = '';
  await expect
    .poll(
      async () => {
        const { items } = await sales('inbox.leads.list');
        const found = items.find(
          (item: { row: object; lastMessagePreview: string }) =>
            item.lastMessagePreview === text && JSON.stringify(item.row).includes(name),
        );
        leadId = found?.row.id ?? '';
        return leadId;
      },
      { message: `"${text}" is not in the inbox`, timeout: WORKER_MS, intervals: [100] },
    )
    .not.toBe('');
  return leadId;
}

test('a visitor on another site writes, and the answer of the team appears', async ({ page }) => {
  // As in the other two files: the waits for the worker (`WORKER_MS`) are longer than 30 s.
  test.setTimeout(120_000);
  const [name, question, answer] = [unique('Visitor'), unique('Are you open?'), unique('Yes.')];
  noteWritten(page);
  const { refusals } = await openSite(page, SITE);
  await page.unrouteAll();
  const chat = await openChat(page);
  await start(chat, name);
  await expect(chat.getByText(greeting)).toBeVisible();
  const own = await write(chat, question);
  await expect(own).not.toContainText('Sending');
  await expect(own).not.toContainText('Not sent');

  // The team sees who wrote, and answers.
  const leadId = await arrived(name, question);
  const sent = (await sales('inbox.messages.send', {
    leadId,
    text: answer,
    commandId: crypto.randomUUID(),
  })) as Item & { conversationId: string };
  await expect
    .poll(
      async () => {
        const { items } = await sales('inbox.messages.list', {
          conversationId: sent.conversationId,
        });
        const message = (items as Item[]).find(({ row }) => row.id === sent.row.id);
        return `${message?.deliveryState.state} ${message?.deliveryState.errorCode}`;
      },
      { message: 'the answer went out', timeout: WORKER_MS, intervals: [100] },
    )
    .toBe('sent null');
  const theirs = chat.getByRole('listitem').filter({ hasText: answer });
  await expect(theirs).toContainText('Team', { timeout: 15_000 });
  await expect(chat.getByRole('listitem')).toHaveCount(2);
  expect(refusals).toEqual([]);
});

/** The id of the field with a message's files. */
async function attachmentsField(): Promise<string> {
  const { config } = await sales('config.resolved');
  const type = config.recordTypes.find((t: { key: string }) => t.key === 'inbox_message');
  return type.fields.find((f: { key: string }) => f.key === 'attachments').id;
}

/** Of all that can be seen of the panel nothing stands out at its sides, and nothing scrolls it. */
async function expectInside(page: Page): Promise<void> {
  const { wide, outside, elements } = await page.evaluate(() => {
    const root = document.querySelector('vanyre-chat')?.shadowRoot;
    const panel = root?.querySelector('[role="dialog"]');
    if (!panel) throw new Error('the chat is not open');
    const { left, right } = panel.getBoundingClientRect();
    // What only a screen reader meets takes no part in the picture.
    const seen = [...panel.querySelectorAll('*')].filter(
      (el) => el.closest('.sr') === null && el.getClientRects().length > 0,
    );
    const name = (el: Element) => `${el.tagName} ${el.textContent?.slice(0, 40)}`;
    return {
      elements: seen.length,
      wide: [panel, ...seen]
        .filter((el) => el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0)
        .map(name),
      outside: [
        ...(left < 0 || right > innerWidth ? ['the panel'] : []),
        ...seen
          .filter((el) => {
            const box = el.getBoundingClientRect();
            return box.left < left - 0.5 || box.right > right + 0.5;
          })
          .map(name),
      ],
    };
  });
  expect(elements).toBeGreaterThan(10);
  expect(wide).toEqual([]);
  expect(outside).toEqual([]);
}

test('a visitor sends a file with a very long name', async ({ page }) => {
  // As in the other two files: the waits for the worker (`WORKER_MS`) are longer than 30 s.
  test.setTimeout(120_000);
  const [name, text] = [unique('Visitor'), unique('Here is the plan.')];
  const file = `${unique('Plan').padEnd(246, 'w')}.txt`;
  const content = Buffer.from(`${text}\n`);
  const puts: Route[] = [];
  // Playwright stands in for the bucket: the local store signs an address of the workspace's own
  // host, whose origin guard refuses a `PUT` from another site. The bytes go on without `Origin`,
  // and the answer has the headers a bucket sends.
  await page.route(`${BASE}/api/files/local/upload/**`, async (route) => {
    puts.push(route);
    const { origin: _, ...headers } = await route.request().allHeaders();
    const { host, pathname } = new URL(route.request().url());
    // Node resolves no `*.localhost` (`api` in helpers.ts).
    const url = `http://127.0.0.1:${host.split(':')[1]}${pathname}`;
    const response = await route.fetch({ url, headers: { ...headers, host } });
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'access-control-allow-origin': '*' },
    });
  });
  noteWritten(page);
  const { refusals } = await openSite(page, SITE);
  const chat = await openChat(page);
  await start(chat, name);
  await chat.getByRole('button', { name: 'Add a file' }).waitFor();
  const choose = () =>
    chat.locator('input[type="file"]').setInputFiles({
      name: file,
      mimeType: 'text/plain',
      buffer: content,
    });
  await choose();
  const composer = chat.locator('form').filter({ has: page.getByRole('textbox') });
  // Of a long name the two ends are seen, and a screen reader gets the whole.
  const cut = `${file.slice(0, 18)}…${file.slice(-12)}`;
  await expect(composer.getByText(cut, { exact: true })).toBeVisible();
  const row = await write(chat, text);
  await expect(row.getByText(cut, { exact: true })).toBeVisible();
  await expect(row).toContainText(file);
  await expect(row).not.toContainText('Sending');
  await expect(row).not.toContainText('Could not be sent');
  await expect(composer.getByText(cut, { exact: true })).toHaveCount(0);

  expect(puts).toHaveLength(1);
  const sent = puts[0]?.request();
  expect(sent?.method()).toBe('PUT');
  expect(sent?.postDataBuffer()?.equals(content)).toBe(true);
  expect(await sent?.headerValue('origin')).toBe(SITE);
  expect(await sent?.headerValue('cookie')).toBeNull();
  expect((await sent?.response())?.status()).toBe(200);

  // The team has the message with its file.
  const leadId = await arrived(name, text);
  const attached = await attachmentsField();
  await expect
    .poll(
      async () => {
        const { items } = await sales('inbox.leads.timeline', { leadId });
        const files = (items as Item[]).map(({ row }) => row.values[attached]);
        return files.map((ids) => (Array.isArray(ids) ? ids.length : 0));
      },
      { message: 'the file is with its message', timeout: WORKER_MS, intervals: [100] },
    )
    .toEqual([1]);

  // A narrow phone: the message with the file, and the next one with a file beside it.
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(chat).toHaveAttribute('aria-modal', 'true');
  await expectInside(page);
  await choose();
  await expect(composer.getByText(cut, { exact: true })).toBeVisible();
  await expectInside(page);
  await expect(chat.getByRole('button', { name: 'Send', exact: true })).toBeInViewport({
    ratio: 1,
  });
  expect(refusals).toEqual([]);
});

test('an ended session and too many messages: the visitor reads it and loses no word', async ({
  page,
}) => {
  const name = unique('Visitor');
  const [first, second] = [unique('Hello?'), unique('Still there?')];
  // The chat's own time moves only when the test says so.
  await page.clock.install();

  // The answers the test controls. A readable one names the site. The server's refusal, the same for
  // an ended session, names none, and the page cannot read it: this one names another site, because
  // Playwright adds the page's own to an answer without the header.
  const readable = { 'access-control-allow-origin': SITE };
  const refuse = (route: Route) =>
    route.fulfill({ status: 401, headers: { 'access-control-allow-origin': BASE }, json: {} });
  let state: 'good' | 'limited' | 'ended' = 'good';
  const posts: { text: string; state: string }[] = [];
  await page.route(`${BASE}${MESSAGES_PATH}**`, (route) => {
    const request = route.request();
    if (request.method() === 'POST') posts.push({ text: request.postDataJSON().text, state });
    else if (state !== 'ended') {
      return route.fulfill({ headers: readable, json: { items: [], cursor: '' } });
    }
    if (state === 'ended') return refuse(route);
    if (state === 'good') {
      return route.fulfill({ headers: readable, json: { messageId: crypto.randomUUID() } });
    }
    return route.fulfill({
      status: 429,
      headers: {
        ...readable,
        'retry-after': '1',
        'access-control-expose-headers': 'retry-after',
      },
      json: {},
    });
  });
  // A session is the server's own, but for two answers. With an ended one the server begins a new
  // one, which has no name; and one start is refused.
  let session: 'own' | 'nameless' | 'refused' = 'own';
  const starts: { name?: string; token?: string }[] = [];
  await page.route(`${BASE}${SESSION_PATH}`, (route) => {
    starts.push(route.request().postDataJSON());
    if (session === 'own') return route.continue();
    if (session === 'refused') return refuse(route);
    const expiresAt = new Date(Date.now() + 86_400_000).toISOString();
    const json = { token: 'new.nameless.token', greeting, expiresAt, resumed: false };
    return route.fulfill({ headers: readable, json });
  });

  await openSite(page, SITE);
  await page.clock.pauseAt(Date.now() + 10_000);
  const chat = await openChat(page);
  await start(chat, name);
  await expect(chat.getByText(greeting)).toBeVisible();

  // Too many: the wait is said, nothing goes out meanwhile, and the words stay.
  state = 'limited';
  const one = await write(chat, first);
  await expect(notice(chat)).toHaveText('Too many messages at once. Please try again in 0:01.');
  await expect(one).toContainText('Not sent.');
  await expect(one.getByRole('button', { name: 'Try again' })).toBeDisabled();
  await expect(chat.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
  state = 'good';
  await page.clock.runFor(1000);
  await expect(notice(chat)).toBeHidden();
  await one.getByRole('button', { name: 'Try again' }).click();
  await expect(one).not.toContainText('Not sent.');
  await expect(one).not.toContainText('Sending');
  expect(posts).toEqual([
    { text: first, state: 'limited' },
    { text: first, state: 'good' },
  ]);

  // Another page of the site: the conversation goes on, without a form.
  await page.goto(`${SITE}/contact`);
  await openChat(page);
  await expect(chat.getByRole('textbox', { name: 'Write a message' })).toBeVisible();
  const [begun, resumed] = starts;
  expect(begun).toEqual({ key: channel.externalId, name });
  expect(resumed).toEqual({ key: channel.externalId, token: expect.any(String) });

  // There the session ends: what is written is not sent, and the name is asked for again.
  state = 'ended';
  session = 'nameless';
  const two = await write(chat, second);
  await expect(two).toContainText('Not sent.');
  await expect
    .poll(async () => {
      await page.clock.runFor(1000);
      return notice(chat).textContent();
    })
    .toBe('Please tell us your name again.');
  // A start that is refused gets the one text, and the form keeps the name.
  session = 'refused';
  await start(chat, name);
  await expect(notice(chat)).toHaveText(DOWN);
  await expect(notice(chat)).toBeVisible();
  await expect(chat.getByLabel('Name', { exact: true })).toHaveValue(name);
  // The next one is good: the words are still there, and go out.
  session = 'own';
  state = 'good';
  await chat.getByRole('button', { name: 'Start the chat' }).click();
  await expect(two).toContainText('Not sent.');
  await two.getByRole('button', { name: 'Try again' }).click();
  await expect(two).not.toContainText('Not sent.');
  await expect(two).not.toContainText('Sending');
  expect(starts.at(-1)).toEqual({ key: channel.externalId, name });
  expect(posts.slice(2)).toEqual([
    { text: second, state: 'ended' },
    { text: second, state: 'good' },
  ]);
  await expect(notice(chat)).toBeHidden();
});

test('a site that is not on the list gets the one text', async ({ page }) => {
  const name = unique('Visitor');
  const { refusals } = await openSite(page, OTHER_SITE);
  await page.unrouteAll();
  const chat = await openChat(page);
  await start(chat, name);
  await expect(notice(chat)).toHaveText(DOWN);
  await expect(notice(chat)).toBeVisible();
  // The form stays with what was typed, and no conversation begins.
  await expect(chat.getByLabel('Name', { exact: true })).toHaveValue(name);
  await expect(chat.getByRole('button', { name: 'Start the chat' })).toBeEnabled();
  await expect(chat.getByRole('textbox', { name: 'Write a message' })).toHaveCount(0);
  await expect(chat.getByText(greeting)).toHaveCount(0);
  // It was the API that said no, without a word the page could read, and not the site's policy.
  expect(refusals).toEqual([]);
  const refused = await api(ACME, SESSION_PATH, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: OTHER_SITE },
    body: JSON.stringify({ key: channel.externalId, name }),
  });
  expect(refused.status).toBe(401);
  expect(refused.headers.get('access-control-allow-origin')).toBeNull();
});
