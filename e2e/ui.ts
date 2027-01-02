// Helpers of the browser tests that drive the sign-in page itself (e2e/helpers.ts signs in
// through the API instead).
import { readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { newestSignInCode } from '../tools/e2e/sign-in-code.mjs';

const root = join(import.meta.dirname, '..');

function inboxDir(): string {
  const dir = process.env.FAKE_INBOX_DIR || '.tmp/inbox-e2e';
  return isAbsolute(dir) ? dir : join(root, dir);
}

export function messagesTo(email: string): { subject: string; text: string }[] {
  try {
    return readdirSync(inboxDir())
      .filter((n) => n.endsWith('.json'))
      .sort()
      .map((n) => JSON.parse(readFileSync(join(inboxDir(), n), 'utf8')))
      .filter((m) => m.to?.toLowerCase() === email.toLowerCase());
  } catch {
    return [];
  }
}

/** The newest sign-in code mailed to `email` after the first `before` messages. */
export async function emailedCode(email: string, before: number): Promise<string> {
  let code: string | undefined;
  await expect
    .poll(
      () => {
        code = newestSignInCode(messagesTo(email).slice(before));
        return code;
      },
      { message: `no sign-in code arrived for ${email}` },
    )
    .toBeTruthy();
  return code as string;
}

/** Fills in the sign-in page on `host`: email, then the emailed code. Ends on the page after it. */
export async function signInOnPage(page: Page, host: string, email: string): Promise<void> {
  await page.goto(`http://${host}/login`);
  const before = messagesTo(email).length;
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code', exact: true }).click();
  await page.getByLabel('Code').fill(await emailedCode(email, before));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}
