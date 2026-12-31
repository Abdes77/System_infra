// Accessibility scans of the sign-in rules of the workspace with their questions, and of signing a
// member out (TUI01S17), as `a11y.spec.ts` has those of the pages of signing in: in the default
// language and in the right-to-left test language, light in a wide window and dark at phone width,
// with pictures. acme is only read: a question is asked and left, and what acme's own rules do not
// show is answered here.
import { expect, type Page, test } from '@playwright/test';
import { ACME, makeAdmin, newMember, signInThroughApi } from './people';
import { darken, scanOverPage, takePicture } from './scans';

for (const [mode, width] of [
  ['light', 1280],
  ['dark', 390],
] as const) {
  test.describe(`the sign-in rules, ${mode}`, () => {
    test.use({ viewport: { width, height: 844 } });

    /** Signed in at acme as an administrator of the test's own; answers the scan of a screen. */
    async function asAdmin(page: Page): Promise<(name: string) => Promise<void>> {
      if (mode === 'dark') await darken(page);
      const email = newMember('acme');
      makeAdmin(email);
      await signInThroughApi(page, ACME, email);
      return async (name) => {
        await takePicture(page, name);
        // The least time a page is given has just passed, for the picture; that it rests is asked again.
        await scanOverPage(page, `${name}, ${mode}`, { leastMs: 0 });
      };
    }
    const answer = (page: Page, procedure: string, status: number, json: unknown) =>
      page.route(`**/api/rpc/signin/${procedure}`, (route) =>
        route.fulfill({ status, json: { json } }),
      );
    const RULES = `http://${ACME}/settings/sign-in`;

    /** The page with acme's own rules on it. */
    async function withRules(page: Page): Promise<void> {
      await page.goto(RULES);
      await expect(page.getByRole('switch', { name: 'Password' })).toBeChecked();
    }
    /** Rules that would lock this administrator out. */
    async function changeRules(page: Page): Promise<void> {
      await page.getByRole('radio', { name: 'Required' }).click();
      for (const name of ['Google', 'Microsoft']) await page.getByRole('switch', { name }).click();
    }
    const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true }).click();

    test(`the sign-in rules, and rules that would lock one out (${mode})`, async ({ page }) => {
      const scan = await asAdmin(page);
      await withRules(page);
      await scan('sign-in-rules');
      await changeRules(page);
      // This administrator has no second step: the server says so at its field.
      await save(page);
      await expect(page.getByRole('alert')).toContainText('you would lock yourself out');
      await scan('sign-in-rules-refused');
    });

    // A test of its own: together with the one above it took 21.4 s of its 30 s, and on a slow
    // machine all of them.
    test(`the question before the sign-in rules are saved (${mode})`, async ({ page }) => {
      const scan = await asAdmin(page);
      await withRules(page);
      await changeRules(page);
      await save(page);
      await expect(page.getByRole('alert')).toContainText('you would lock yourself out');
      await answer(page, 'policySet', 200, { version: 1, applied: false, sessionsEnded: 12 });
      await save(page);
      const question = page.getByRole('dialog', { name: 'Save these rules?' });
      await expect(question).toContainText('This ends 12 sign-ins.');
      await scan('sign-in-rules-question');
    });

    test(`rules that somebody else changed meanwhile (${mode})`, async ({ page }) => {
      const scan = await asAdmin(page);
      await page.goto(RULES);
      await page.getByRole('switch', { name: 'Google' }).click();
      const conflict = { defined: true, code: 'CONFLICT', status: 409, message: '' };
      await answer(page, 'policySet', 409, { ...conflict, data: { reason: 'version' } });
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByRole('alert')).toContainText('Somebody else changed the rules');
      await scan('sign-in-rules-conflict');
    });

    // A test of its own: together with the one above it took 27.0 s of its 30 s on a slow machine.
    test(`rules kept from earlier, and "Loosen" (${mode})`, async ({ page }) => {
      const scan = await asAdmin(page);
      await answer(page, 'policyGet', 200, {
        ...{ isDefault: false, version: 4, editable: false },
        policy: {
          ...{ methods: ['password', 'passkey'], secondFactor: 'required', ssoRequired: true },
          ...{ idleMinutes: 90, rememberIdleDays: null, absoluteHours: 721 },
          breakGlassUserId: null,
        },
        available: { methods: ['email-code'], secondFactor: true, ssoRequired: true },
      });
      await page.goto(RULES);
      await expect(page.getByText('These rules were set earlier')).toBeVisible();
      await scan('sign-in-rules-kept');
      await page.getByRole('button', { name: 'Loosen: Sign-in through the company' }).click();
      await scan('sign-in-rules-loosen');
    });

    // A test of its own: together with the one above it took 22.0 s of its 30 s.
    test(`signing a member out of the workspace (${mode})`, async ({ page }) => {
      const scan = await asAdmin(page);
      const member = newMember('acme');
      await page.goto(`http://${ACME}/settings/members`);
      await page.getByRole('button', { name: `More for ${member}` }).click();
      await page.getByRole('menuitem', { name: 'Sign out of this workspace' }).click();
      await expect(page.getByRole('dialog')).toContainText(`Sign ${member} out`);
      await scan('members-sign-out');
    });
  });
}
