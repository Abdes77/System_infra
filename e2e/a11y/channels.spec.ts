// Accessibility scans of the pages that set the inbox up and of the website chat (TUI18, QU18.16),
// in one journey: the list of channels, the drawer of a website chat, a tab of the AI replies, the
// knowledge page, and the open chat on the page of another site. See e2e/a11y/scan.ts.
import { snippetOf } from '../../apps/client/src/views/settings/inbox-setup/website/snippet';
import { archiveFacts, askWith, boundInbox, removeAll, removeChannels } from '../channel-cleanup';
import { call, unique } from '../helpers';
import { ACME, expect, expectNoSidewaysScroll, test } from '../inbox-session';
import { findings, scan } from './scan';

const BASE = `http://${ACME}`;
const SITE = 'https://www.shop.example';
const PHONE = { width: 390, height: 844 };

const [name, fact] = [unique('Website chat'), unique('Gutters')];

test.use({ actionTimeout: 15_000 });

test.afterEach(async ({ adminState }) => {
  const as = askWith(adminState);
  await removeAll([() => removeChannels(as, [name]), () => archiveFacts(as, [fact])]);
});

test('channels, website chat drawer, AI replies, knowledge and the open chat', async ({
  page,
  context,
  adminState,
}) => {
  test.setTimeout(120_000);
  const as = askWith(adminState);
  const [title, greeting] = [unique('Shop chat'), unique('Hello, how can we help?')];
  await boundInbox(as);
  const channel = await as('inbox.channels.create', {
    kind: 'widget',
    name,
    settings: { allowedOrigins: [SITE], greeting },
  });
  const item = { category: 'services', title: fact, content: 'We repair gutters.' };
  await as('knowledge.items.create', item);

  await page.goto(`${BASE}/settings/channels`);
  const row = page.getByRole('row').filter({ hasText: name });
  await expect(row).toBeVisible();
  await scan(page, 'channels');

  await row.getByRole('button', { name: `Edit: ${name}` }).click();
  const drawer = page.getByRole('dialog', { name: 'Edit website chat' });
  await expect(drawer.locator('[data-slot="snippet"]')).toContainText(channel.externalId);
  await scan(page, 'website chat, drawer');
  await drawer.getByRole('button', { name: 'Cancel' }).click();
  await expect(drawer).toHaveCount(0);

  const pages = page.getByRole('navigation', { name: 'Inbox settings' });
  await pages.getByRole('link', { name: 'AI replies' }).click();
  await page.getByRole('tab', { name: 'Manner' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Manner' })).toBeVisible();
  await scan(page, 'AI replies, manner');

  // On a phone "Save" is on the screen, above whatever the app has at the lower edge.
  const wide = page.viewportSize();
  await page.setViewportSize(PHONE);
  const save = page.getByRole('button', { name: 'Save' });
  await expect(save).toBeInViewport({ ratio: 1 });
  // Nothing of the app lies over it (it is off while nothing is changed, so it takes no press).
  const onTop = () =>
    save.evaluate((button) => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    });
  expect(await onTop()).toBe(true);
  await expectNoSidewaysScroll(page);
  await scan(page, 'AI replies, phone');
  if (wide) await page.setViewportSize(wide);

  // The same with the app's bottom bar, which is drawn only once the window is a phone's.
  const me = (await call(page, ACME, 'me.get')).data as Record<string, unknown>;
  me.navigation = { desktop: 'side', mobile: 'bottom' };
  await page.route('**/api/rpc/me/get', (route) => route.fulfill({ json: { json: me } }));
  await page.reload();
  await expect(save).toBeVisible();
  await page.setViewportSize(PHONE);
  await expect(page.locator('[data-slot="bottom-nav-area"]')).toBeVisible();
  await expect.poll(onTop).toBe(true);
  await page.unroute('**/api/rpc/me/get');
  if (wide) await page.setViewportSize(wide);

  await pages.getByRole('link', { name: 'Knowledge' }).click();
  await expect(page.getByRole('heading', { name: fact })).toBeVisible();
  await scan(page, 'knowledge');

  // The chat, with its form, on the page of another site.
  await context.grantPermissions(['local-network-access']);
  const site = await context.newPage();
  const line = snippetOf({ origin: BASE, key: channel.externalId, title, color: '#7a1f5c' });
  await site.route(`${SITE}/**`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html lang="en"><title>Shop</title><main><h1>Shop</h1></main>${line}</html>`,
    }),
  );
  await site.goto(`${SITE}/`);
  await site.unrouteAll();
  await site.getByRole('button', { name: 'Open the chat' }).click();
  const chat = site.getByRole('dialog', { name: title });
  await chat.getByLabel('Name', { exact: true }).fill('Nia Example');
  await chat.getByRole('button', { name: 'Start the chat' }).click();
  await expect(chat.getByText(greeting)).toBeVisible();
  await scan(site, 'the open chat');

  // The scan looks into the chat's shadow root: a button there that loses its name is found.
  await chat.getByRole('button', { name: 'Close the chat' }).evaluate((button) => {
    button.removeAttribute('aria-label');
  });
  const [found, ...more] = await findings(site);
  expect(more).toEqual([]);
  expect(found).toMatch(/^\[critical\] button-name: [^\n]+\n +vanyre-chat,\.close\n/);
});
