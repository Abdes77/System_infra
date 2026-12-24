// What the browser tests of the inbox and the meetings share (TUI17S17b): `test` signs acme's
// administrator in once per worker and starts each test with that session, so a test pays for no
// sign-in of its own; and the few lookups the journeys need. The member is the administrator
// throughout: the role Sales may not change a state, an assignee or a colleague's meeting.
import { test as base, expect, type Page } from '@playwright/test';
import { call, signIn, tenantHost } from './helpers';

export { expect };
export const ACME = tenantHost('acme');

type State = Awaited<ReturnType<ReturnType<Page['context']>['storageState']>>;

export const test = base.extend<object, { adminState: State }>({
  adminState: [
    async ({ browser }, use) => {
      const context = await browser.newContext();
      await signIn(context, 'admin@acme.test', ACME);
      const state = await context.storageState();
      await context.close();
      await use(state);
    },
    { scope: 'worker' },
  ],
  storageState: async ({ adminState }, use) => {
    await use(adminState);
  },
});

/** Calls a procedure as the signed-in administrator; anything but 200 fails the test. */
export async function ask(page: Page, procedure: string, input: unknown = {}) {
  const answer = await call(page, ACME, procedure, input);
  if (answer.status !== 200) throw new Error(`${procedure} answered ${answer.status}`);
  return answer.data;
}

/** The address of acme's page with this key. */
export async function pageUrl(page: Page, key: string): Promise<string> {
  const { config } = await ask(page, 'config.resolved');
  const found = (config.pages as { id: string; key: string }[]).find((p) => p.key === key);
  if (!found) throw new Error(`acme has no page "${key}"`);
  return `http://${ACME}/p/${found.id}`;
}

/** A customer (`from`, the sender's id) writes on acme's test channel. */
export async function customerWrites(page: Page, from: string, text: string): Promise<void> {
  const { items } = await ask(page, 'inbox.channels.list');
  const channel = (items as { id: string; kind: string }[]).find((c) => c.kind === 'test');
  if (!channel) throw new Error('acme has no test channel');
  await ask(page, 'inbox.test.receive', { channelId: channel.id, from, text });
}

/** The page is no wider than the screen: nothing in it scrolls it sideways. */
export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const [content, screen] = await page.evaluate(() => {
    const root = document.scrollingElement ?? document.documentElement;
    return [root.scrollWidth, root.clientWidth];
  });
  expect(content).toBeLessThanOrEqual(screen as number);
}
