// The way of an administrator through the pages that set the inbox up (TUI18), in one journey over
// acme: the inbox is ready, a test channel answers in its console, a website chat gives its line,
// one AI setting is saved, and a fact is found by a customer's question. What the pages do with a
// refusal, a conflict, the mailbox or Meta is proven on the components.
//
// "Connect the inbox" is not here: the seed has bound acme's inbox, and nothing unbinds one.
import { snippetOf } from '../apps/client/src/views/settings/inbox-setup/website/snippet';
import {
  archiveFacts,
  askWith,
  boundInbox,
  removeAll,
  removeChannels,
  removeCustomers,
  WORKER_MS,
} from './channel-cleanup';
import { openSettings, unique } from './helpers';
import { ACME, expect, test } from './inbox-session';

const SITE = 'https://www.shop.example';

type Channel = { name: string; externalId: string; settings: Record<string, unknown> };

// `Writing …` comes after the seed's test channel in the list: `customerWrites` takes the first.
const [line, chat] = [unique('Writing test'), unique('Website chat')];
const [bot, fact] = [unique('Robin'), unique('Gutters')];
/** What the customer sent to the server, to be removed at the end. */
const written: string[] = [];
/** The AI's settings as they were. */
let before: { persona: { botName: string } } | undefined;

test.use({ actionTimeout: 15_000 });

test.afterEach(async ({ adminState }) => {
  test.setTimeout(120_000);
  const as = askWith(adminState);
  await removeAll([
    () => removeCustomers(as, written.splice(0)),
    () => removeChannels(as, [line, chat]),
    () => archiveFacts(as, [fact]),
    async () => {
      if (!before) return;
      const { version } = await as('inbox.ai.settings.get');
      await as('inbox.ai.settings.set', { expectedVersion: version, settings: before });
      expect((await as('inbox.ai.settings.get')).settings).toEqual(before);
    },
  ]);
});

test('an administrator sets up the channels, the AI and the knowledge', async ({
  page,
  adminState,
}) => {
  test.setTimeout(120_000);
  const as = askWith(adminState);
  const [customer, question] = [unique('Customer'), unique('Do you repair gutters?')];
  const content = `We repair ${fact} within two days.`;
  await boundInbox(as);
  const ai = (await as('inbox.ai.settings.get')).settings;
  before = ai;

  await openSettings(page, ACME, 'Channels');
  await expect(page).toHaveURL(`http://${ACME}/settings/channels`);
  await expect(page.getByRole('heading', { name: 'Channels', level: 1 })).toBeVisible();
  const ready = page.getByRole('region', { name: 'Is the inbox ready?' });
  await expect(ready.locator('[data-slot="readiness-state"]')).toHaveText('Ready');

  // A test channel; its console shows the message once the worker has brought it into the inbox.
  await page.getByRole('button', { name: 'Add a channel' }).click();
  const kinds = page.getByRole('dialog', { name: 'Add a channel' });
  await kinds.getByRole('button', { name: 'Test channel' }).click();
  const testForm = page.getByRole('dialog', { name: 'Add a test channel' });
  await testForm.getByLabel('Name').fill(line);
  await testForm.getByLabel('Label').fill(line);
  await testForm.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(testForm.locator('[data-slot="secret-value"]')).toHaveText(/^[\w-]{43}$/);
  await testForm.getByRole('button', { name: 'Done' }).click();
  const row = page.getByRole('row').filter({ hasText: line });
  await expect(row).toContainText('Active');

  await row.getByRole('button', { name: `Open the console: ${line}` }).click();
  const drawer = page.getByRole('dialog', { name: `Console: ${line}` });
  await drawer.getByLabel('From').fill(customer);
  await drawer.getByLabel('Message').fill(question);
  page.on('request', (request) => {
    if (request.url().endsWith('/api/rpc/inbox/test/receive')) written.push(question);
  });
  await drawer.getByRole('button', { name: 'Send' }).click();
  const said = drawer.getByRole('log', { name: 'Conversation' }).getByRole('listitem');
  await expect(said).toContainText(question, { timeout: WORKER_MS });
  await expect(said).toContainText('Customer');
  await drawer.getByRole('button', { name: 'Close' }).click();
  await expect(drawer).toHaveCount(0);

  // A website chat: its line names the script of the workspace, its key and the title.
  await page.getByRole('button', { name: 'Add a channel' }).click();
  await kinds.getByRole('button', { name: 'Website chat' }).click();
  const chatForm = page.getByRole('dialog', { name: 'Add a website chat' });
  await chatForm.getByLabel('Name').fill(chat);
  await chatForm.getByLabel('Allowed sites').fill(`${SITE}/contact`);
  await chatForm.getByRole('button', { name: 'Add site' }).click();
  await expect(chatForm.getByRole('listitem').filter({ hasText: SITE })).toBeVisible();
  await chatForm.getByRole('button', { name: 'Add', exact: true }).click();
  const made = page.getByRole('dialog', { name: 'Your website chat' });
  await made.getByLabel('Title of the chat window').fill('Ask & "win"');
  const snippet = made.locator('[data-slot="snippet"]');
  await expect(snippet).toContainText('Ask &amp; &quot;win&quot;');
  const stored = ((await as('inbox.channels.list')).items as Channel[]).find(
    ({ name }) => name === chat,
  );
  if (!stored) throw new Error('the website chat is not stored');
  const { origin } = await as('inbox.settings.get');
  const color = await made.getByLabel('Colour').inputValue();
  expect(stored.externalId).toMatch(/^wpk_\w{24}$/);
  // Only this site may have the chat, by its address without the path.
  expect(stored.settings).toEqual({ allowedOrigins: [SITE] });
  await expect(snippet).toHaveText(
    snippetOf({ origin, key: stored.externalId, title: 'Ask & "win"', color }),
  );
  await made.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('row').filter({ hasText: chat })).toContainText('Active');

  // One AI setting.
  const pages = page.getByRole('navigation', { name: 'Inbox settings' });
  await pages.getByRole('link', { name: 'AI replies' }).click();
  await page.getByRole('tab', { name: 'Manner' }).click();
  const manner = page.getByRole('tabpanel', { name: 'Manner' });
  const botName = manner.getByRole('textbox', { name: 'Name', exact: true });
  await expect(botName).toHaveValue(ai.persona.botName);
  await botName.fill(bot);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  const { settings } = await as('inbox.ai.settings.get');
  expect(settings).toEqual({
    ...ai,
    persona: { ...ai.persona, botName: bot },
  });

  // A fact, and the question it answers.
  await pages.getByRole('link', { name: 'Knowledge' }).click();
  await page.getByRole('button', { name: 'Add a fact' }).click();
  const factForm = page.getByRole('dialog', { name: 'Add a fact' });
  await factForm.getByLabel('Category').selectOption({ label: 'Services' });
  await factForm.getByLabel('Title').fill(fact);
  await factForm.getByRole('textbox', { name: 'Fact', exact: true }).fill(content);
  await factForm.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('The fact is added.')).toBeVisible();
  const tried = page.getByRole('region', { name: 'Try a question' });
  await tried.getByLabel('A customer’s question').fill(`Who does ${fact}?`);
  await tried.getByRole('button', { name: 'Ask' }).click();
  const found = tried.getByRole('listitem').filter({ hasText: fact });
  await expect(found).toContainText(content);
});
