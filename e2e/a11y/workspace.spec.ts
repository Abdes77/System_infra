// The staff's own workspace at its own address (apps/workspace, autobuild/SPEC.md of track TUI19,
// QU19.12): the browser test and the accessibility scan of its two states at once, because every
// second counts in `pnpm test:e2e` and in `pnpm test:a11y`. The app and its API belong to no shared
// stack: the test starts them for a customer of its own and stops them. The file stands alone.
import { expect, test } from '@playwright/test';
import { listeners, PORTS } from '../../tools/dev/lib.mjs';
import { signInStaff } from '../admin/helpers';
import {
  closeCustomer,
  ownCustomer,
  picture,
  scanned,
  startWorkspaceApp,
  type WorkspaceApp,
} from '../care-pages';
import { setFeatureOverride } from '../db';
import { api, call, expectLanded, expectToday, signIn, tenantHost } from '../helpers';
import { emailedCode, messagesTo } from '../ui';

/** The address of the staff workspace, with the port of its app. */
const WORK = `work.localhost:${PORTS.workspaceApp}`;
/** What only an app with the staff workspace's blocks may hold. */
const MARKER = 'STAFF_WORKSPACE::';
const SENTENCE =
  "Sign in here with the code we email you. Passkeys and Google or Microsoft sign-in work at your workspace's own address.";

// A click that finds nothing says so, and leaves the time to take everything away again.
test.use({ viewport: { width: 1600, height: 1000 }, actionTimeout: 10_000 });

let app: WorkspaceApp | undefined;

test.afterAll(async () => {
  await app?.stop();
  expect([...listeners(PORTS.workspaceApp), ...listeners(PORTS.workspaceApi)]).toEqual([]);
});

test('staff use a block of their own in their own workspace', async ({ page }) => {
  test.setTimeout(120_000);
  const undo: (() => Promise<void>)[] = [];
  try {
    const own = await test.step('a customer of its own', async () => {
      await signInStaff(page, 'owner');
      const made = await ownCustomer(page);
      undo.push(() => closeCustomer(page, made.tenantId));
      undo.push(() => setFeatureOverride(made.subdomain, 'staff', false));
      // Before the app starts: without the feature its API answers 404.
      await setFeatureOverride(made.subdomain, 'staff', true);
      return made;
    });
    const client = tenantHost(own.subdomain);

    // The client app's sign-in page is read while the other app starts.
    await Promise.all([
      test.step('the app and its API start', async () => {
        app = startWorkspaceApp(WORK, client);
        await app.ready;
      }),
      test.step('the client app: its sign-in page says nothing more', async () => {
        await page.goto(`http://${client}/login`);
        await expect(page.getByText(own.customer, { exact: true })).toBeVisible();
        await expect(page.getByLabel('Email')).toBeVisible();
        await expect(page.getByText(SENTENCE)).toHaveCount(0);
        await signIn(page, own.owner, client);
      }),
    ]);

    await test.step('the sign-in page and its sentence', async () => {
      await page.goto(`http://${WORK}/login`);
      await expect(page.getByText(own.customer, { exact: true })).toBeVisible();
      await expect(page.getByText(SENTENCE, { exact: true })).toBeVisible();
      // The height of its controls is not measured: `scanned` measures them inside `main`, which
      // the client app's sign-in page does not have.
      await scanned(page, 'workspace-sign-in');
      await picture(page, 'workspace-sign-in', page.getByLabel('Email'));
    });

    await test.step('sign in by code', async () => {
      const before = messagesTo(own.owner).length;
      await page.getByLabel('Email').fill(own.owner);
      await page.getByRole('button', { name: 'Send code' }).click();
      await page.getByLabel('Code').fill(await emailedCode(own.owner, before));
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await expectToday(page, WORK, own.customer);
    });

    const text = 'We count the stock on Friday. Please close your open orders before noon.';
    const note = page.locator('[data-slot="staffws-note"]');
    const address = await test.step('the note: placed, written, published, seen', async () => {
      const { pages } = (await call(page, WORK, 'config.resolved')).data.config;
      const { id } = pages.find((one: { key: string }) => one.key === 'workspace');
      await page.goto(`http://${WORK}/builder`);
      await page.locator('[data-page-key="workspace"]').click();
      await page
        .locator('[data-slot="add-block"]')
        .getByRole('combobox')
        .selectOption({ label: 'Team note' });
      await page.getByRole('button', { name: 'Add block' }).click();
      const panel = page.locator('[data-slot="block-panel"]');
      await panel.getByLabel('Text').fill(text);
      await panel.getByLabel('Tone').selectOption('warning');
      const state = page.locator('[data-slot="draft-state"]');
      await page.getByRole('button', { name: 'Publish' }).click();
      await expect(state).toHaveText('No unpublished changes');

      // Loaded again: an open app keeps the configuration it has for up to 30 seconds.
      await page.goto(`http://${WORK}/p/${id}`);
      await expectLanded(page, WORK);
      await expect(note).toContainText('Warning');
      await expect(note).toContainText(text);
      expect(await page.content()).toContain(MARKER);
      await scanned(page, 'workspace-note');
      await picture(page, 'workspace-note', note);
      return `/p/${id}`;
    });

    await test.step('the client app: the same page without the block', async () => {
      await page.goto(`http://${client}${address}`);
      await expectLanded(page, client);
      await expect(
        page.getByText('This block cannot be shown: the block type "staffws.note" is unknown.', {
          exact: true,
        }),
      ).toBeVisible();
      await expect(note).toHaveCount(0);
      await expect(page.getByText(text)).toHaveCount(0);
      expect(await page.content()).not.toContain(MARKER);
    });

    await test.step("another customer's host answers 404 there", async () => {
      const asked = (host: string) => api(host, '/api/health');
      const acme = tenantHost('acme');
      const there = await asked(acme.replace(/\d+$/, String(PORTS.workspaceApp)));
      expect(there.status).toBe(404);
      expect((await there.json()).json.code).toBe('NOT_FOUND');
      // The same path answers at the workspace's address, and to acme at its own.
      expect((await asked(WORK)).status).toBe(200);
      expect((await asked(acme)).status).toBe(200);
    });
  } finally {
    await test.step('the app stops', async () => app?.stop());
    // Each by itself: one that fails is said, and hides no earlier error.
    for (const step of undo.reverse()) {
      await step().catch((error) => expect.soft(error, 'taken away again').toBeUndefined());
    }
  }
});
