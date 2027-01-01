// `/inbox`, the address in the emails and push messages (TUI01S19), against the real server: a
// mention made through the API, followed from its link to its record.
import { expect, type Page, test } from '@playwright/test';
import { literal, psql } from '../../tools/db/lib.mjs';
import { apiSignIn } from '../helpers';
import { signInOnPage } from '../ui';
import { ACME, inside, makeAdmin, newMember, signInHere } from './people';

const db = { db: 'erp_e2e' };
const lines = (page: Page) => page.locator('li[data-notification]');
const line = (page: Page, id: string) => page.locator(`li[data-notification="${id}"]`);
const number = (page: Page) => page.locator('[data-slot="nav-badge"]');

/**
 * A new administrator of acme, who mentions `email` in comments on one contact. Each call answers
 * the id of the notification that arrives for it.
 */
async function mentioner(email: string) {
  const author = newMember('acme');
  makeAdmin(author);
  const api = await apiSignIn(author, ACME);
  const { recordTypes } = (await api.call('config.resolved')).data.config as {
    recordTypes: { id: string; key: string }[];
  };
  const typeId = recordTypes.find((type) => type.key === 'contact')?.id as string;
  const listed = await api.call('records.list', { typeId, limit: 1 });
  const contactId = (listed.data as { rows: { id: string }[] }).rows[0]?.id as string;
  const userId = psql(`select id from auth."user" where email = ${literal(email)}`, db).trim();
  const arrived = () =>
    psql(`select id from tenant.notifications where user_id = ${literal(userId)}`, db)
      .split('\n')
      .filter(Boolean);
  const mention = async (): Promise<string> => {
    const before = arrived();
    // The server keeps the list of members for half a minute: somebody made a moment ago may not
    // be on it yet, and the comment then mentions nobody.
    await expect
      .poll(
        async () => {
          const made = await api.call('comments.create', {
            typeId,
            recordId: contactId,
            body: `Have a look @[${userId}]`,
          });
          expect(made.status).toBe(200);
          return (made.data as { entry: { mentions: unknown[] } }).entry.mentions.length;
        },
        { intervals: [3_000], timeout: 40_000 },
      )
      .toBe(1);
    let id = '';
    await expect
      .poll(
        () => {
          id = arrived().find((known) => !before.includes(known)) ?? '';
          return id;
        },
        { message: `no notification arrived for ${email}`, timeout: 15_000 },
      )
      .not.toBe('');
    return id;
  };
  return { mention, contactId };
}

test('a mention: its link leads through the sign-in to the line and on to the record, and only for its member', async ({
  page,
  browser,
}) => {
  test.slow();
  const email = newMember('acme');
  const { mention, contactId } = await mentioner(email);
  const first = await mention();
  const second = await mention();

  await page.goto(`http://${ACME}/inbox?n=${first}`);
  await expect(page).toHaveURL(/\/login/);
  await signInHere(page, email);
  await expect(page).toHaveURL(`http://${ACME}/inbox`);
  await expect(page.getByRole('heading', { name: 'Notifications', level: 1 })).toBeVisible();
  await expect(line(page, first)).toHaveAttribute('data-marked', 'true');
  await expect(line(page, first)).not.toHaveAttribute('data-unread', 'true');
  await expect(line(page, second)).toHaveAttribute('data-unread', 'true');
  await expect(number(page)).toHaveText('1');

  // A reload marks nothing again: the address no longer names the line.
  await page.reload();
  await expect(lines(page)).toHaveCount(2);
  await expect(line(page, first)).not.toHaveAttribute('data-marked', 'true');

  await line(page, second).getByRole('link').click();
  await expect(page).toHaveURL(new RegExp(`/p/[^?]+\\?[^=]+=${contactId}$`));
  await expect(number(page)).toHaveCount(0);

  const other = await (await browser.newContext()).newPage();
  await signInOnPage(other, ACME, newMember('acme'));
  await inside(other, ACME);
  await other.goto(`http://${ACME}/inbox?n=${first}`);
  await expect(other.locator('[data-slot="notification-gone"]')).toBeVisible();
  await expect(other.locator('[data-slot="notifications-empty"]')).toBeVisible();
  await expect(lines(other)).toHaveCount(0);
  await expect(number(other)).toHaveCount(0);
  await other.context().close();
});
