// Persons and steps of the second-factor tests (`pnpm test:second-factor`). Every test makes a
// member of its own: an authenticator, once set up, cannot be taken off again by a test.
import { randomUUID } from 'node:crypto';
import { type CDPSession, expect, type Page } from '@playwright/test';
import { literal, psql } from '../../tools/db/lib.mjs';
import { PORTS } from '../../tools/dev/lib.mjs';
import { totpCode } from '../admin/helpers';
import { apiSignIn, browserFetch, tenantHost, unique } from '../helpers';
import { emailedCode, messagesTo, signInOnPage } from '../ui';

export const ACME = tenantHost('acme');
export const GLOBEX = tenantHost('globex');
/** Refuses every sign-in from here: its network rule names another network. */
export const GALLERY = tenantHost('gallery');
export const APP = 'app.localhost:3000';
export const PATH = '/login/second-factor';

const db = { db: 'erp_e2e' };

/** A new member of the workspaces, with the roles their viewer has; resolves to the email. */
export function newMember(...workspaces: ('acme' | 'globex')[]): string {
  const email = `${unique('two-factor')}@e2e.test`;
  const id = literal(randomUUID());
  psql(
    [
      `insert into auth."user" (id, name, email, email_verified) values (${id}, '', ${literal(email)}, true)`,
      ...workspaces.flatMap((name) => {
        const viewer = `(select id from auth."user" where email = ${literal(`viewer@${name}.test`)})`;
        return [
          `insert into auth.member (id, organization_id, user_id, role, created_at)
           select gen_random_uuid(), organization_id, ${id}, role, now()
             from auth.member where user_id = ${viewer}`,
          `insert into tenant.user_roles (tenant_id, user_id, role_id)
           select tenant_id, ${id}, role_id from tenant.user_roles where user_id = ${viewer}`,
        ];
      }),
    ],
    db,
  );
  return email;
}

/** Gives the person the roles the admin of acme has there. */
export function makeAdmin(email: string): void {
  psql(
    `insert into tenant.user_roles (tenant_id, user_id, role_id)
     select held.tenant_id, own.id, held.role_id
       from tenant.user_roles held
       join auth."user" admin on admin.id = held.user_id and admin.email = 'admin@acme.test'
      cross join auth."user" own
      where own.email = ${literal(email)}
     on conflict do nothing`,
    db,
  );
}

/**
 * Leaves the person as a first code refused with `policy_changed` does (the sign-in policy changed
 * while it was checked): marked as having an authenticator that was never confirmed.
 */
export function leaveHalfEnrolled(email: string): void {
  psql(
    `update auth.two_factor set verified = false
      where user_id = (select id from auth."user" where email = ${literal(email)})`,
    db,
  );
}

/** Makes every sign-in of the person `hours` older; the sessions themselves go on. */
export function ageSignIns(email: string, hours: number): void {
  psql(
    `update auth.session set authenticated_at = now() - interval '${hours} hours'
      where user_id = (select id from auth."user" where email = ${literal(email)})`,
    db,
  );
}

/** Signs in with the emailed code on the sign-in page that is open. */
export async function signInHere(page: Page, email: string): Promise<void> {
  const before = messagesTo(email).length;
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code').fill(await emailedCode(email, before));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

/** Invites a new address to acme as a viewer; resolves to the address and the link of the email. */
export async function invited(): Promise<{ email: string; link: string }> {
  const email = `${unique('invited')}@e2e.test`;
  const admin = await apiSignIn('admin@acme.test', ACME);
  const { roles } = (await admin.call('config.resolved')).data.config as {
    roles: { id: string; key: string }[];
  };
  const roleIds = roles.filter((role) => role.key === 'viewer').map((role) => role.id);
  expect((await admin.call('members.invite', { email, roleIds })).status).toBe(200);
  let link = '';
  await expect
    .poll(
      () => {
        const text = messagesTo(email)
          .map((m) => m.text)
          .join(' ');
        link = /https?:\/\/[^\s/]+\/accept-invitation\?id=[0-9a-zA-Z-]+/.exec(text)?.[0] ?? '';
        return link;
      },
      // A job sends the mail, a second or two after the request.
      { message: `no invitation arrived for ${email}`, timeout: 30_000 },
    )
    .not.toBe('');
  return { email, link };
}

/** The state of the page, as its form names it. */
export const view = (page: Page, name: string) => page.locator(`form[data-view="${name}"]`);
export const field = (page: Page) => page.locator('#second-factor-field');
export const problem = (page: Page) => page.locator('#second-factor-problem');
/** The key under the QR code. */
export const keyOf = async (page: Page) =>
  (await view(page, 'scan').locator('code').textContent()) ?? '';
export const codesOf = (page: Page) => view(page, 'codes').locator('ol li').allTextContents();

export async function enter(page: Page, value: string): Promise<void> {
  await field(page).fill(value);
  await field(page).press('Enter');
}

/** A code that is not the one of now, before or after. */
export function wrongCode(secret: string): string {
  const near = [-30_000, 0, 30_000].map((ms) => totpCode(secret, Date.now() + ms));
  return ['000000', '111111', '222222', '333333'].find((c) => !near.includes(c)) as string;
}

/** Signs in on globex, sets an authenticator up and stops at the backup codes. */
export async function enrolToCodes(page: Page, email: string): Promise<string> {
  await signInOnPage(page, GLOBEX, email);
  await page.getByRole('button', { name: 'Set up' }).click();
  const secret = await keyOf(page);
  await enter(page, totpCode(secret));
  await expect(view(page, 'codes')).toBeVisible();
  return secret;
}

export interface Enrolled {
  secret: string;
  codes: string[];
}

/** Sets an authenticator up through the API, signed in on `host`; signed out afterwards. */
export async function enrolThroughApi(page: Page, host: string, email: string): Promise<Enrolled> {
  await signInOnPage(page, host, email);
  await inside(page, host);
  const made = await browserFetch(page, host, '/api/auth/two-factor/enable', { issuer: 'E2E' });
  expect(made.status).toBe(200);
  const { totpURI, backupCodes } = made.body as { totpURI: string; backupCodes: string[] };
  const secret = new URL(totpURI).searchParams.get('secret') ?? '';
  const confirmed = await browserFetch(page, host, '/api/auth/two-factor/verify-totp', {
    code: totpCode(secret),
  });
  expect(confirmed.status).toBe(200);
  await page.context().clearCookies();
  return { secret, codes: backupCodes };
}

/** The code of the newest email to `email` after the first `before`, for a password. */
export async function emailedPasswordCode(email: string, before: number): Promise<string> {
  let code = '';
  await expect
    .poll(() => {
      const mail = messagesTo(email).slice(before).at(-1);
      code = /\b\d{6}\b/.exec(`${mail?.subject} ${mail?.text}`)?.[0] ?? '';
      return code;
    })
    .not.toBe('');
  return code;
}

/** Sets a password on the platform address with the emailed code. */
export async function setPassword(page: Page, email: string, password: string): Promise<void> {
  const before = messagesTo(email).length;
  const asked = await browserFetch(page, APP, '/api/auth/email-otp/request-password-reset', {
    email,
  });
  expect(asked.status).toBe(200);
  const otp = await emailedPasswordCode(email, before);
  const set = await browserFetch(page, APP, '/api/auth/email-otp/reset-password', {
    email,
    otp,
    password,
  });
  expect(set.status).toBe(200);
}

/** Today, the page of the CRM template that `/` opens (templates/crm, `today`). */
const TODAY = '0190f200-0000-7000-8000-000000003050';

/**
 * Signed in and inside the workspace: at `/`, or already on Today, to which `/` goes on by itself.
 * How soon it goes on is the machine's matter, so both are the same answer.
 */
export async function inside(page: Page, host: string): Promise<void> {
  await expect(page).toHaveURL(new RegExp(`^http://${host.replaceAll('.', '\\.')}/(p/${TODAY})?$`));
}

/** How many hours the session of acme lasts when nothing is done. */
export async function hoursLeft(page: Page): Promise<number> {
  const { body } = await browserFetch(page, ACME, '/api/auth/get-session');
  const { expiresAt } = (body as { session: { expiresAt: string } }).session;
  return (Date.parse(expiresAt) - Date.now()) / 3_600_000;
}

/** The stand-in for Google and Microsoft (tools/idp-mock), which this suite's stack starts. */
export const IDP = `http://127.0.0.1:${PORTS.idpMock}`;
export type Provider = 'google' | 'microsoft';

/** Who signs in at the provider the next time somebody is sent there. */
export async function atProvider(
  provider: Provider,
  email: string,
  more: { emailVerified?: boolean; sub?: string; fault?: string } = {},
): Promise<void> {
  const res = await fetch(`${IDP}/control/next`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider, sub: unique('sub'), email, emailVerified: true, ...more }),
  });
  expect(res.status).toBe(200);
}

/** The page's own authenticator for passkeys, which answers the browser's dialog by itself. */
export interface Authenticator {
  /** Whether it recognises the person; without that the dialog ends as when it is closed. */
  recognises(yes: boolean): Promise<void>;
  /** Gives its passkeys to that of another page: the tabs of a browser share one. */
  shareWith(other: Authenticator): Promise<void>;
  take(credential: WebAuthnCredential): Promise<void>;
}
interface WebAuthnCredential {
  credentialId: string;
  isResidentCredential: boolean;
  rpId?: string;
  privateKey: string;
  userHandle?: string;
  signCount: number;
}

export async function authenticator(page: Page): Promise<Authenticator> {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return {
    recognises: async (yes) => {
      await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: yes });
    },
    shareWith: async (other) => {
      const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId });
      for (const credential of credentials) await other.take(credential);
    },
    take: async (credential) => {
      await cdp.send('WebAuthn.addCredential', { authenticatorId, credential });
    },
  };
}

/** Adds a passkey to the person, signed in on the platform address; signed out afterwards. */
export async function addPasskey(page: Page, email: string): Promise<void> {
  await signInOnPage(page, APP, email);
  await expect(page).toHaveURL(`http://${APP}/`);
  const asked = await browserFetch(page, APP, '/api/auth/passkey/generate-register-options');
  expect(asked.status).toBe(200);
  const response = await page.evaluate(async (options) => {
    const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(
      options as PublicKeyCredentialCreationOptionsJSON,
    );
    const made = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential;
    return made.toJSON();
  }, asked.body);
  const added = await browserFetch(page, APP, '/api/auth/passkey/verify-registration', {
    response,
    name: 'laptop',
  });
  expect(added.status).toBe(200);
  await page.context().clearCookies();
}

/** Forgets the person's passkeys on the server; the browser keeps them. */
export function forgetPasskeys(email: string): void {
  psql(
    `delete from auth.passkey
      where user_id = (select id from auth."user" where email = ${literal(email)})`,
    db,
  );
}

/** Makes the person's address one that was never confirmed here. */
export function unconfirm(email: string): void {
  psql(`update auth."user" set email_verified = false where email = ${literal(email)}`, db);
}
