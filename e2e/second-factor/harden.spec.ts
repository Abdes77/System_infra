// Signing in and one's own account as a stranger, an attacker, a second person in the same browser
// and somebody with a bad connection use them, against the real server: no page tells of an address,
// nobody leaves the app or lands in a workspace that was not named, nothing of one person is there
// for the next, no secret is where it does not belong, and an interruption locks nobody out.
import { expect, type Page, type Request, test } from '@playwright/test';
import { totpCode } from '../admin/helpers';
import { browserFetch, call, signIn, unique } from '../helpers';
import { neverPainted, SHELL, seenNow, watch } from '../two-users-witness';
import { emailedCode, messagesTo, signInOnPage } from '../ui';
import {
  ACME,
  APP,
  addPasskey,
  ageSignIns,
  atProvider,
  authenticator,
  codesOf,
  emailedPasswordCode,
  enrolThroughApi,
  enter,
  field,
  GLOBEX,
  IDP,
  inside,
  invited,
  keyOf,
  makeAdmin,
  newMember,
  ownWorkspaces,
  PATH,
  problem,
  setPassword,
  signInHere,
  signInThroughApi,
  untilBack,
  view,
} from './people';

// Every test has people and workspaces of its own, so they need no order: as one row they were still
// running when the other files had ended.
test.describe.configure({ mode: 'parallel' });

const PASSWORD = 'correct horse battery staple';
const ACCOUNT = `http://${APP}/account`;
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const signInWindow = (page: Page) => page.getByRole('dialog', { name: 'Sign in again' });
const passwordField = (page: Page) => page.getByLabel('Password', { exact: true });
const whoIs = async (page: Page, host: string) =>
  ((await browserFetch(page, host, '/api/auth/get-session')).body as Session | null)?.user.email;
type Session = { user: { email: string } };

/** Every page opens as on a device that kept no way of signing in. */
const freshDevice = (page: Page) =>
  page.addInitScript(() => {
    if (window.origin !== 'null') localStorage.removeItem('erp.signin');
  });

// ---------- 1. a stranger and an address ----------

/** An address with ten wrong passwords behind it: the server takes the right one no more either. */
async function lock(page: Page, email: string): Promise<void> {
  await page.goto(`http://${APP}/api/health`);
  const answers = await page.evaluate(async (email) => {
    const tries = Array.from({ length: 10 }, (_, i) =>
      fetch('/api/auth/sign-in/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password: `a wrong password ${i}` }),
      }).then((res) => res.status),
    );
    return Promise.all(tries);
  }, email);
  expect(answers).toEqual(Array(10).fill(401));
}

/** All of the page and of its traffic that somebody at the screen, or beside the line, can tell. */
interface Told {
  after: string;
  address: string;
  view: string;
  focus: string;
}

/**
 * The page is open. The sign-up reads its first refusal by the status alone, so for the browser that
 * answer never ends, and its form stands for it. It is no sign that everything was answered: React
 * runs the effects of a page twice on this stack, so the sign-up asks twice who is signed in and shows
 * its form once the first time is answered; and the browser may tell of an answer after the page has it.
 */
async function atRest(page: Page): Promise<void> {
  await expect(page.locator('form')).toBeVisible();
  if (!page.url().includes('/signup')) await page.waitForLoadState('networkidle');
}

/**
 * Notes after each step what the page shows, and what is asked and answered, without `email`. Begun
 * before the page is opened, and by the question, which is told before the page can have its answer:
 * one that began later, or went by the answers, had those of the opening in one round and not in the next.
 */
function listen(page: Page, email: string) {
  const plain = (text: string) =>
    text.replaceAll(email, '<address>').replaceAll(encodeURIComponent(email), '<address>');
  const told: Told[] = [];
  const traffic: Promise<unknown>[] = [];
  const note = (request: Request) => {
    const { pathname, search } = new URL(request.url());
    if (!/^\/api\/(auth|signin)\//.test(pathname)) return;
    const describe = async () => {
      const asked = `${request.method()} ${pathname}${plain(search)}`;
      const size = request.postData()?.length ?? 0;
      const response = await request.response();
      if (!response) return { asked, size, failed: request.failure()?.errorText };
      return {
        asked,
        size,
        status: response.status(),
        headers: Object.keys(await response.allHeaders()).sort(),
        body: plain(await response.text()),
      };
    };
    traffic.push(describe());
  };
  page.on('request', note);
  return {
    /** Does it, waits until the page can be used again, and notes. */
    async step(after: string, act: () => Promise<void>): Promise<void> {
      await act();
      await expect(page.locator('form button[type="submit"]:enabled').last()).toBeVisible();
      const seen = await page.evaluate(() => {
        const at = document.activeElement;
        const fields = [...document.querySelectorAll('input')].map(
          (i) => `${i.id}:${i.type}:${i.readOnly}:${i.disabled}:${i.getAttribute('aria-invalid')}`,
        );
        const buttons = [...document.querySelectorAll('button, a')].map((b) => b.textContent);
        return {
          text: document.body.innerText,
          parts: JSON.stringify([fields, buttons]),
          focus: `${at?.tagName}#${at?.id} ${at?.textContent?.slice(0, 40)}`,
        };
      });
      told.push({
        after,
        address: plain(page.url()),
        view: plain(`${seen.text}\n${seen.parts}`),
        focus: plain(seen.focus),
      });
    },
    async end() {
      await atRest(page);
      const answered = [];
      // One that is asked while the others are waited for counts too.
      for (const each of traffic) answered.push(await each);
      page.off('request', note);
      return { told, traffic: answered };
    },
  };
}
type Listening = ReturnType<typeof listen>;

/** Asks for a code and gives wrong ones, one more than the server takes. */
async function byCode(page: Page, { step }: Listening, email: string, submit = 'Sign in') {
  await step('a code is asked for', async () => {
    await page.getByLabel('Email').fill(email);
    await button(page, 'Send code').click();
    await expect(page.getByLabel('Code')).toBeVisible();
  });
  await wrongCodes(page, step, () => button(page, submit).click());
}
async function wrongCodes(page: Page, step: Listening['step'], submit: () => Promise<void>) {
  for (let i = 1; i <= 6; i += 1) {
    await step(`wrong code ${i}`, async () => {
      await page.getByLabel('Code').fill('000000');
      const answered = page.waitForResponse((r) => r.request().method() === 'POST');
      await submit();
      await answered;
      await expect(page.getByRole('alert')).toBeVisible();
    });
  }
}
/** `PASSWORD` is the right one of the locked address, and of nobody else here. */
async function byPassword(page: Page, { step }: Listening, email: string) {
  await step('a password is given', async () => {
    await page.getByLabel('Email').fill(email);
    await button(page, 'Use a password').click();
    await passwordField(page).fill(PASSWORD);
    await button(page, 'Sign in').click();
    await expect(page.getByRole('alert')).toHaveText(
      'That address and password were not accepted.',
    );
  });
}
async function byReset(page: Page, { step }: Listening, email: string) {
  await step('a code for a password is asked for', async () => {
    await page.getByLabel('Email').fill(email);
    await button(page, 'Send code').click();
    await expect(page.getByLabel('Code')).toBeVisible();
  });
  await page.getByLabel('New password', { exact: true }).fill('another long password');
  await wrongCodes(page, step, () => button(page, 'Set password').click());
}

type Act = (page: Page, listening: Listening, email: string) => Promise<void>;
const STRANGER: [string, () => Promise<string> | string, Act][] = [
  ['sign in with a code, workspace', () => `http://${ACME}/login`, byCode],
  ['sign in with a password, workspace', () => `http://${ACME}/login`, byPassword],
  [
    'sign in with a code, platform',
    () => `http://${APP}/login?workspace=acme.ws.localhost`,
    byCode,
  ],
  ['sign in with a password, platform', () => `http://${APP}/login`, byPassword],
  ['forgotten password, workspace', () => `http://${ACME}/login/password`, byReset],
  ['forgotten password, platform', () => `http://${APP}/login/password`, byReset],
  ['invitation, with a code', async () => (await invited()).link, byCode],
  ['invitation, with a password', async () => (await invited()).link, byPassword],
  ['sign-up', () => `http://${APP}/signup`, (page, l, email) => byCode(page, l, email, 'Continue')],
];
for (const [name, open, act] of STRANGER) {
  test(`a stranger learns nothing of an address: ${name}`, async ({ page }) => {
    const locked = newMember('acme');
    await setPassword(page, locked, PASSWORD);
    await lock(page, locked);
    const who = {
      unknown: `${unique('two-factor')}@e2e.test`,
      known: newMember('acme'),
      locked,
    };
    const address = await open();
    const told: Record<string, Awaited<ReturnType<Listening['end']>>> = {};
    await freshDevice(page);
    for (const [is, email] of Object.entries(who)) {
      const listening = listen(page, email);
      await page.goto(address);
      await atRest(page);
      await listening.step('the page is open', () =>
        expect(page.getByLabel('Email')).toBeVisible(),
      );
      await act(page, listening, email);
      told[is] = await listening.end();
    }
    expect(told.unknown?.told.length).toBeGreaterThan(1);
    expect(told.unknown?.traffic.length).toBeGreaterThan(0);
    expect(told.known).toEqual(told.unknown);
    expect(told.locked).toEqual(told.unknown);
  });
}

test('the window to sign in again says the same for a locked address', async ({ page }) => {
  const locked = newMember('acme');
  await setPassword(page, locked, PASSWORD);
  const told: unknown[] = [];
  await freshDevice(page);
  for (const email of [newMember('acme'), locked]) {
    await signInThroughApi(page, APP, email);
    ageSignIns(email, 1);
    if (email === locked) await lock(page, email);
    await page.goto(ACCOUNT);
    await button(page, 'Add a passkey').click();
    await page.getByLabel('Name of the passkey').fill('Laptop');
    await button(page, 'Create passkey').click();
    const dialog = signInWindow(page);
    await expect(dialog.getByLabel('Email')).toHaveValue(email);
    const answered: unknown[] = [];
    page.on('response', async (r) => {
      if (!r.url().includes('/api/auth/sign-in/')) return;
      answered.push([r.status(), await r.text(), r.request().postData()?.replace(email, '')]);
    });
    await dialog.getByRole('button', { name: 'Use a password' }).click();
    await dialog.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect.poll(() => answered.length).toBe(1);
    const view = (await dialog.innerText()).replaceAll(email, '');
    told.push({ view, answered });
    page.removeAllListeners('response');
  }
  expect(told[1]).toEqual(told[0]);
});

// ---------- 2. where one ends up ----------

const MARKUP = '"><img src=x data-hostile onerror=window.hostile=1>';
/** A number as a start for Google or Microsoft has one (`back`), of no start of this browser. */
const FOREIGN = '0190f200-0000-7000-8000-00000000beef';
/** Values that are not allowed, for every key of the sign-in pages, a set for each way in. */
const HOSTILE: Record<string, string>[] = [
  {
    ...{ next: '//evil.example/x', workspace: 'evil.example/x', shared: '../../evil' },
    ...{ method: 'evil', again: 'yes', remember: 'true', setup: 'yes', error: MARKUP },
    back: FOREIGN,
  },
  {
    ...{ next: 'https://evil.example/', workspace: 'acme.ws.localhost@evil.example' },
    ...{ shared: MARKUP, method: MARKUP, again: '2', remember: '[1]', setup: '{}', error: 'a b' },
    back: FOREIGN,
  },
  {
    ...{ next: '/\\evil.example', workspace: '//evil.example', shared: '//evil.example' },
    ...{ method: 'javascript:alert(1)', again: MARKUP, remember: MARKUP, setup: MARKUP },
    back: MARKUP,
  },
  {
    ...{ next: 'javascript:alert(document.domain)', workspace: MARKUP, shared: '1' },
    ...{ method: '__proto__', again: 'null', remember: '-1', setup: '0', error: '<b>x</b>' },
    back: FOREIGN,
  },
  {
    ...{ next: '/%6cogin?next=//evil.example', workspace: '.', shared: '%00' },
    ...{ error: 'x'.repeat(65), back: '//evil.example' },
  },
  { next: '/api/auth/sign-out', workspace: '-', method: 'email-code', error: '../x', back: '1' },
];
const queryOf = (set: Record<string, string>, more: Record<string, string> = {}) =>
  new URLSearchParams({ ...set, ...more }).toString();

/** Every address a document was asked of, but the app's own two and the providers' stand-in. */
function strangePlaces(page: Page): string[] {
  const known = [ACME, APP, new URL(IDP).host];
  const strange: string[] = [];
  page.on('request', (request) => {
    if (request.isNavigationRequest() && !known.includes(new URL(request.url()).host)) {
      strange.push(request.url());
    }
  });
  page.on('dialog', (dialog) => {
    strange.push(`dialog ${dialog.message()}`);
    void dialog.dismiss();
  });
  return strange;
}

/** Nothing of the address became markup, ran, or is where a link leads. */
async function drewNothing(page: Page): Promise<void> {
  const drawn = await page.evaluate(() => ({
    markup: document.querySelectorAll('[data-hostile], b').length,
    ran: 'hostile' in window,
    links: [...document.querySelectorAll('a')].map((a) => a.href).filter((h) => /evil/.test(h)),
    text: /evil|onerror/.test(document.body.innerText),
  }));
  expect(drawn).toEqual({ markup: 0, ran: false, links: [], text: false });
}

for (const host of [ACME, APP]) {
  // A page is a test of its own: all of them together took the 30 s of one.
  for (const path of ['/login', '/login/password', '/login/second-factor']) {
    test(`addresses that are not allowed, on ${host}${path}: the page neither draws nor follows them`, async ({
      page,
    }) => {
      const strange = strangePlaces(page);
      for (const set of HOSTILE) {
        await page.goto(`http://${host}${path}?${queryOf(set)}`);
        await expect(page.getByLabel('Email')).toBeVisible();
        await drewNothing(page);
      }
      expect(strange).toEqual([]);
    });
  }

  test(`addresses that are not allowed, on ${host}, for somebody signed in: led on inside the app`, async ({
    page,
  }) => {
    const strange = strangePlaces(page);
    await signInThroughApi(page, host, newMember('acme'));
    for (const set of HOSTILE) {
      // Signed in already: the page leads on by itself, or asks for a fresh sign-in.
      await page.goto(`http://${host}/login?${queryOf(set)}`);
      await expect(page).toHaveURL(new RegExp(`^http://${host.replaceAll('.', '\\.')}/(p/|$)`));
      await drewNothing(page);
    }
    expect(strange).toEqual([]);
  });
}

test('addresses that are not allowed, on the account page: the page neither draws nor follows them', async ({
  page,
}) => {
  const strange = strangePlaces(page);
  const email = newMember('acme');
  await signInThroughApi(page, APP, email);
  for (const set of HOSTILE) {
    await page.goto(`${ACCOUNT}?${queryOf(set)}`);
    await expect(page.getByText(`Signed in as ${email}.`)).toBeVisible();
    await drewNothing(page);
  }
  expect(strange).toEqual([]);
});

const NAMED = { workspace: 'acme.ws.localhost' };
/** What a workspace must not listen to: another one named in its own address. */
const OTHER = { workspace: 'globex.ws.localhost' };

test('typed ways in, with such addresses: into the workspace that was named, and no other', async ({
  page,
}) => {
  const strange = strangePlaces(page);
  await freshDevice(page);
  // A member of both, so that the other workspace would open.
  const email = newMember('acme', 'globex');
  await setPassword(page, email, PASSWORD);
  const start = async (host: string, set: number, more = {}) => {
    await page.goto(`http://${ACME}/api/health`);
    await page.context().clearCookies();
    const named = host === APP ? NAMED : OTHER;
    // The hostile error alone would keep the page from asking; it is tried above.
    const { error: _, ...hostile } = HOSTILE[set] as Record<string, string>;
    await page.goto(`http://${host}/login?${queryOf(hostile, { ...named, ...more })}`);
    await page.getByLabel('Email').fill(email);
  };
  const arrived = async () => {
    await inside(page, ACME);
    expect(await whoIs(page, ACME)).toBe(email);
  };
  for (const [set, host] of [ACME, APP].entries()) {
    await start(host, set);
    await signInHere(page, email);
    await arrived();
    await start(host, set + 2);
    await button(page, 'Use a password').click();
    await passwordField(page).fill(PASSWORD);
    await button(page, 'Sign in').click();
    await arrived();
  }
  // No workspace of that name: the picker says so, and nothing else opens.
  await start(APP, 4, { workspace: 'acme.ws.localhost.evil.example' });
  await signInHere(page, email);
  await expect(page).toHaveURL(`http://${APP}/`);
  await expect(page.getByRole('alert')).toContainText('There is no workspace at the address');
  expect(strange).toEqual([]);
});

/** In acme, as this person. */
async function arrived(page: Page, email: string): Promise<void> {
  await inside(page, ACME);
  expect(await whoIs(page, ACME)).toBe(email);
}
/** The sign-in page of `host` with a set of such values, and the workspace named as above. */
function at(host: string, set: number, more = {}): string {
  const { error: _, ...hostile } = HOSTILE[set] as Record<string, string>;
  const named = host === APP ? NAMED : OTHER;
  return `http://${host}/login?${queryOf(hostile, { ...named, ...more })}`;
}

test('through a second factor, with such addresses', async ({ page }) => {
  const strange = strangePlaces(page);
  const both = newMember('acme', 'globex');
  const { secret, codes } = await enrolThroughApi(page, ACME, both);
  for (const [set, host] of [ACME, APP].entries()) {
    await page.goto(`http://${host}/api/health`);
    await page.context().clearCookies();
    await page.goto(at(host, set));
    await signInHere(page, both);
    await expect(view(page, 'code')).toBeVisible();
    await drewNothing(page);
    if (host === ACME) await enter(page, totpCode(secret));
    else {
      await button(page, 'Use a backup code').click();
      await enter(page, codes[0] as string);
    }
    await arrived(page, both);
  }
  expect(strange).toEqual([]);
});

// A test of its own: with the one above it took 15.4 s in the suite and 32.1 s on a stack just
// started, where both had one limit of 60 s.
test('through a passkey, Google and Microsoft, with such addresses', async ({ page }) => {
  const strange = strangePlaces(page);
  const withKey = newMember('acme', 'globex');
  await authenticator(page);
  await addPasskey(page, withKey);
  // From the workspace's own page, whose address names another workspace.
  await page.goto(at(ACME, 2));
  await page.getByRole('link', { name: 'Sign in with a passkey' }).click();
  await button(page, 'Sign in with a passkey').click();
  await arrived(page, withKey);

  for (const [set, provider] of [
    [0, 'google'],
    [3, 'microsoft'],
  ] as const) {
    const email = newMember('acme', 'globex');
    await atProvider(page, provider, email);
    // The address has a number of no start: the start makes its own, and that one counts.
    await untilBack(page, () => page.goto(at(APP, set, { method: provider, again: '1' })));
    await arrived(page, email);
    if (provider === 'google') continue;
    // "Back" to the address the provider led back to: its number is used up. The person is asked
    // who they are, the number leaves the address, and one press leads in again.
    await page.goBack();
    const goOn = button(page, `Continue as ${email}`);
    await expect(goOn).toBeVisible();
    await expect(page).toHaveURL(/^http:\/\/app\.localhost:3000\/login\?(?!.*back=)/);
    await goOn.click();
    await arrived(page, email);
  }
  expect(strange).toEqual([]);
});

// ---------- 3. two people in one browser ----------

const members = (page: Page) => page.getByLabel('Email address');

/** The next save of an invitation is refused as the server refuses a sign-in that is too old. */
async function refuseNext(page: Page): Promise<void> {
  const answer = {
    ...{ defined: true, code: 'SIGNIN_REQUIRED', status: 403, message: '' },
    data: { reason: 'fresh' },
  };
  await page.route(
    '**/api/rpc/members/invite',
    (route) => route.fulfill({ status: 403, json: { json: answer } }),
    { times: 1 },
  );
}

/** An administrator of acme with an address typed into the form of the members page. */
async function first(page: Page): Promise<{ email: string; typed: string }> {
  const email = newMember('acme');
  makeAdmin(email);
  await signInThroughApi(page, ACME, email);
  const typed = `${unique('typed')}@e2e.test`;
  await page.goto(`http://${ACME}/settings/members`);
  await members(page).fill(typed);
  await page.getByRole('group', { name: 'Roles' }).getByRole('checkbox').first().click();
  return { email, typed };
}

/** Which of `words` the page shows or holds: text, fields, caches, storages, the history entry. */
const left = (page: Page, words: string[]): Promise<string[]> =>
  page.evaluate(async (words) => {
    // The app's own module, as the development server serves it.
    const app = '/src/api.ts';
    const { queryClient } = await import(app);
    if (queryClient.getQueryCache().getAll().length === 0) throw new Error('not the page’s cache');
    const all = JSON.stringify([
      document.body.innerText,
      [...document.querySelectorAll('input, textarea')].map((f) => (f as HTMLInputElement).value),
      queryClient
        .getQueryCache()
        .getAll()
        .map((q: { queryKey: unknown; state: { data: unknown } }) => [q.queryKey, q.state.data]),
      { ...localStorage },
      { ...sessionStorage },
      history.state,
      location.href,
    ]);
    return words.filter((word) => all.includes(word));
  }, words);

test('after the window to sign in again, somebody else signs in: nothing of the first, not for a frame', async ({
  page,
  context,
}) => {
  const { email, typed } = await first(page);
  await refuseNext(page);
  await button(page, 'Send invitation').click();
  const dialog = signInWindow(page);
  const before = messagesTo(email).length;
  await dialog.getByRole('button', { name: 'Send code', exact: true }).click();
  await dialog.getByLabel('Code').fill(await emailedCode(email, before));
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('You are signed in. Save again.')).toBeVisible();
  await expect(members(page)).toHaveValue(typed);
  await expect(dialog).toHaveCount(0);
  await watch(page, [email, typed], SHELL);

  const second = newMember('acme');
  const tab = await context.newPage();
  await tab.goto(`http://${ACME}/login?again=1`);
  await signInHere(tab, second);
  await inside(tab, ACME);
  await expect.poll(async () => (await seenNow(page)).shell).toBe(second);
  await expect.poll(() => left(page, [email, typed])).toEqual([]);
  await neverPainted(page, second, second);
  expect(await left(tab, [email, typed])).toEqual([]);
  for (const one of [page, tab]) expect(await whoIs(one, ACME)).toBe(second);
});

test('Google as somebody else, from the workspace: its open page, the account page and the picker follow', async ({
  page,
  context,
}) => {
  const { email, typed } = await first(page);
  await watch(page, [email, typed], SHELL);
  // Signed in by the calls and not by the page, whose sign-in is not what is looked at here.
  const account = await context.newPage();
  await account.goto(`http://${APP}/api/health`);
  await signIn(account, email, APP);
  const picker = await context.newPage();
  await Promise.all([picker.goto(`http://${APP}/`), account.goto(ACCOUNT)]);
  await expect(picker.locator('[data-slot="picker-owner"]')).toHaveText(email);
  await button(account, 'Add a passkey').click();
  await account.getByLabel('Name of the passkey').fill(typed);

  const second = newMember('acme');
  const tab = await context.newPage();
  await atProvider(tab, 'google', second);
  await tab.goto(`http://${ACME}/login?again=1`);
  await untilBack(tab, () => tab.getByRole('link', { name: 'Sign in with Google' }).click());
  await inside(tab, ACME);
  await expect(account.getByText(`Signed in as ${second}.`)).toBeVisible();
  await expect(picker.locator('[data-slot="picker-owner"]')).toHaveText(second);
  await expect.poll(async () => (await seenNow(page)).shell).toBe(second);
  for (const one of [page, account, picker, tab]) {
    await expect.poll(() => left(one, [email, typed])).toEqual([]);
  }
  await neverPainted(page, second, second);
  expect(await whoIs(page, ACME)).toBe(second);
  expect(await whoIs(account, APP)).toBe(second);
});

test('after “End all others” the open workspace is nobody’s, and the next person’s after that', async ({
  page,
  context,
}) => {
  const { email, typed } = await first(page);
  const account = await context.newPage();
  await signInOnPage(account, APP, email);
  await expect(account).toHaveURL(`http://${APP}/`);
  await account.goto(ACCOUNT);
  await button(account, 'End all others').click();
  await account.getByRole('dialog').getByRole('button', { name: 'End all others' }).click();
  await expect(account.locator('li[data-current]')).toHaveCount(1);
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page).toHaveURL(`http://${ACME}/login`);
  await expect(page.getByLabel('Email')).toHaveValue('');
  expect(await left(page, [email, typed])).toEqual([]);

  // The first person's session is still on the platform address: it lets nobody in here.
  const second = newMember('acme');
  await signInHere(page, second);
  await inside(page, ACME);
  expect(await left(page, [email, typed])).toEqual([]);
  expect((await call(page, ACME, 'me.get')).data.user.email).toBe(second);
});

for (const [how, signsIn] of [
  [
    'with a code',
    async (tab: Page, email: string) => {
      await tab.goto(`http://${APP}/login?again=1`);
      await signInHere(tab, email);
    },
  ],
  [
    'with Google too',
    async (tab: Page, email: string) => {
      await tab.unroute(`${IDP}/google/authorize**`);
      await atProvider(tab, 'google', email);
      await tab.goto(`http://${APP}/login?again=1`);
      await button(tab, 'Sign in with Google').click();
    },
  ],
] as const) {
  test(`Google given up while somebody else signs in on the platform ${how}: asked, not let in`, async ({
    page,
    context,
  }) => {
    // The provider's page stays open in this tab.
    await page.route(`${IDP}/google/authorize**`, (route) =>
      route.fulfill({ contentType: 'text/html', body: '<h1>Choose an account</h1>' }),
    );
    await page.goto(`http://${ACME}/login`);
    await page.getByRole('link', { name: 'Sign in with Google' }).click();
    await expect(page.getByRole('heading', { name: 'Choose an account' })).toBeVisible();

    const other = newMember('acme');
    const tab = await context.newPage();
    await signsIn(tab, other);
    await expect(tab.locator('[data-slot="picker-owner"]')).toHaveText(other);

    await page.bringToFront();
    await page.goBack();
    await expect(button(page, `Continue as ${other}`)).toBeVisible();
    expect(await whoIs(page, ACME)).toBeUndefined();
  });
}

// ---------- 4. secrets ----------

/** One thing a page told somebody: `where` names the way. */
interface Heard {
  where: string;
  text: string;
}

/**
 * Hears every way out of a page but its fields: addresses, the history, the storages, the caches,
 * IndexedDB, messages between tabs, the console, errors, beacons, and requests. A secret may be in
 * the body of a request to the sign-in routes and nowhere else.
 */
async function hearAll(page: Page): Promise<Heard[]> {
  const heard: Heard[] = [];
  const context = page.context();
  await context.exposeBinding('heardForTest', (_, where: string, text: string) => {
    heard.push({ where, text });
  });
  await context.addInitScript(() => {
    const tell = (where: string, args: unknown[]) => {
      const text = args.map((arg) => {
        try {
          return typeof arg === 'string' ? arg : JSON.stringify(arg);
        } catch {
          return String(arg);
        }
      });
      const { heardForTest } = window as unknown as {
        heardForTest(where: string, text: string): void;
      };
      heardForTest(where, text.join(' '));
    };
    const spy = (where: string, on: object, names: string[]) => {
      for (const name of names) {
        const methods = on as Record<string, (...args: unknown[]) => unknown>;
        const real = methods[name] as (...args: unknown[]) => unknown;
        methods[name] = function (this: unknown, ...args: unknown[]) {
          tell(`${where}.${name}`, args);
          return real.apply(this, args);
        };
      }
    };
    spy('history', History.prototype, ['pushState', 'replaceState']);
    spy('storage', Storage.prototype, ['setItem']);
    spy('channel', BroadcastChannel.prototype, ['postMessage']);
    spy('port', MessagePort.prototype, ['postMessage']);
    spy('database', IDBObjectStore.prototype, ['put', 'add']);
    spy('beacon', Navigator.prototype, ['sendBeacon']);
    if ('caches' in window) spy('cache', Cache.prototype, ['put', 'add', 'addAll']);
    for (const name of ['error', 'unhandledrejection']) {
      window.addEventListener(name, (event) =>
        tell(name, [
          (event as ErrorEvent).message,
          String((event as PromiseRejectionEvent).reason ?? ''),
        ]),
      );
    }
  });
  page.on('console', (message) => heard.push({ where: 'console', text: message.text() }));
  page.on('pageerror', (error) => heard.push({ where: 'error', text: String(error.stack) }));
  page.on('framenavigated', (frame) => heard.push({ where: 'address', text: frame.url() }));
  page.on('request', (request) => {
    const url = new URL(request.url());
    heard.push({ where: 'request', text: `${url} ${request.headers().referer ?? ''}` });
    const body = request.postData();
    if (body && !url.pathname.startsWith('/api/auth/')) {
      heard.push({ where: `body of ${url.pathname}`, text: body });
    }
  });
  return heard;
}

/** What the page keeps now: its address, history entry, storages, and both caches of the app. */
async function kept(page: Page): Promise<Heard> {
  const text = await page.evaluate(async () => {
    const app = '/src/api.ts';
    const { queryClient } = await import(app);
    if (queryClient.getQueryCache().getAll().length === 0) throw new Error('not the page’s cache');
    type Entry = { queryKey?: unknown; state: { data: unknown; variables?: unknown } };
    const entries = (cache: { getAll(): Entry[] }) =>
      cache.getAll().map((e) => [e.queryKey, e.state.data, e.state.variables]);
    return JSON.stringify([
      location.href,
      history.state,
      { ...localStorage },
      { ...sessionStorage },
      entries(queryClient.getQueryCache()),
      entries(queryClient.getMutationCache()),
      document.cookie,
      document.title,
    ]);
  });
  return { where: `kept at ${new URL(page.url()).pathname}`, text };
}

/** `secret` as it is, encoded, or without what groups it; digits only where they stand alone. */
function holds(text: string, secret: string): boolean {
  if (/^\d{6}$/.test(secret)) return new RegExp(`(?<![\\w-])${secret}(?![\\w-])`).test(text);
  return [secret, encodeURIComponent(secret), secret.replaceAll('-', ''), btoa(secret)].some((s) =>
    text.includes(s),
  );
}

test('no password, code, key or backup code is anywhere but in its field and its request', async ({
  page,
}) => {
  const secrets: string[] = [];
  const secret = (text: string): string => {
    secrets.push(text);
    return text;
  };
  const heard = await hearAll(page);
  const look = async () => void heard.push(await kept(page));
  const email = newMember('acme');
  await authenticator(page);

  // A password: refused, then set with the code from the email, then used, wrong first.
  await page.goto(`http://${ACME}/login`);
  await page.getByLabel('Email').fill(email);
  await button(page, 'Use a password').click();
  await button(page, 'Forgotten or no password yet?').click();
  const mails = messagesTo(email).length;
  await button(page, 'Send code').click();
  await page.getByLabel('Code').fill(secret(await emailedPasswordCode(email, mails)));
  const newPassword = page.getByLabel('New password', { exact: true });
  await newPassword.fill(secret('Sh0rt-one'));
  await button(page, 'Set password').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await look();
  await newPassword.fill(secret(`${PASSWORD} 1`));
  await button(page, 'Show password').click();
  await button(page, 'Set password').click();
  await expect(page.getByRole('status')).toContainText('Your password is set');
  await look();
  await passwordField(page).fill(secret('a wrong password, typed'));
  await button(page, 'Sign in').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await look();
  await passwordField(page).fill(`${PASSWORD} 1`);
  await button(page, 'Sign in').click();
  await inside(page, ACME);
  await look();

  // An authenticator of one's own free will, with the password asked for on the way.
  await page.goto(`http://${ACME}${PATH}?setup=1`);
  await button(page, 'Set up').click();
  await enter(page, `${PASSWORD} 1`);
  const key = secret(await keyOf(page));
  await look();
  await enter(page, secret(totpCode(key)));
  await expect(view(page, 'codes')).toBeVisible();
  for (const code of await codesOf(page)) secret(code);
  await look();
  await page.getByLabel('I have saved these codes').click();
  await button(page, 'Continue').click();
  await inside(page, ACME);

  // In again on the platform with the emailed code and a backup code.
  await page.goto(`http://${APP}/login`);
  await button(page, 'Send code instead').or(button(page, 'Send code')).first().waitFor();
  await page.getByLabel('Email').fill(email);
  const before = messagesTo(email).length;
  await button(page, 'Send code').click();
  await page.getByLabel('Code').fill(secret(await emailedCode(email, before)));
  await look();
  await button(page, 'Sign in').click();
  await expect(view(page, 'code')).toBeVisible();
  await button(page, 'Use a backup code').click();
  await enter(page, secrets.find((s) => /^\w{5}-\w{5}$/.test(s)) as string);
  await expect(page).toHaveURL(`http://${APP}/`);
  await look();

  // The account page: new codes, and a sign-in that is too old.
  await page.goto(ACCOUNT);
  await button(page, 'New backup codes').click();
  const question = page.getByRole('dialog');
  await question.getByLabel('Password').fill(`${PASSWORD} 1`);
  await question.getByRole('button', { name: 'New backup codes' }).click();
  const list = page.getByRole('list', { name: 'Backup codes' }).locator('li');
  await expect(list).toHaveCount(10);
  for (const code of await list.allTextContents()) secret(code);
  await look();
  await page.getByLabel('I have saved these codes').click();
  await question.getByRole('button', { name: 'Close' }).click();
  ageSignIns(email, 1);
  await button(page, 'Add a passkey').click();
  await page.getByLabel('Name of the passkey').fill('Laptop');
  await button(page, 'Create passkey').click();
  const dialog = signInWindow(page);
  await dialog.getByRole('button', { name: 'Use a password' }).click();
  await dialog.getByLabel('Password', { exact: true }).fill(`${PASSWORD} 1`);
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await dialog.getByRole('button', { name: 'Use a backup code' }).click();
  await dialog.getByLabel('Backup code').fill((await secrets.at(-1)) as string);
  await look();
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('You are signed in. Press again.')).toBeVisible();
  await button(page, 'Create passkey').click();
  await expect(page.getByText('on this device only')).toBeVisible();
  await look();
  await button(page, 'Remove').first().click();
  await question.getByLabel('Password').fill(`${PASSWORD} 1`);
  await question.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('No authenticator app is set up.')).toBeVisible();
  await look();

  expect(secrets.length).toBeGreaterThan(25);
  // The ear works: each way that the pages use was heard.
  for (const where of ['history.replaceState', 'storage.setItem', 'channel.postMessage']) {
    expect(heard.some((h) => h.where === where)).toBe(true);
  }
  const told = heard.flatMap((h) =>
    secrets.filter((s) => holds(h.text, s)).map((s) => `${h.where}: ${s}`),
  );
  expect([...new Set(told)]).toEqual([]);
});

// ---------- 5. interrupted ----------

/** Presses twice before the page can draw the button as busy. */
const pressTwice = (page: Page, name: string) =>
  page
    .getByRole('button', { name, exact: true })
    .last()
    .evaluate((b) => {
      (b as HTMLButtonElement).click();
      (b as HTMLButtonElement).click();
    });

/** The requests to `path` from now on. */
function countOf(page: Page, path: string): () => number {
  let count = 0;
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === path) count += 1;
  });
  return () => count;
}

type Interrupts = {
  interrupts: { lose?: string; hold?: string; release(): void; released: Promise<void> };
};
/** Lets the test lose or hold back an answer (below) on every page opened from now on. */
const interruptible = (page: Page) =>
  page.addInitScript(() => {
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const interrupts: Interrupts['interrupts'] = { release, released };
    Object.assign(window, { interrupts });
    // Before the app: its API client keeps the `fetch` it finds.
    const real = window.fetch;
    window.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      const is = (path?: string) => path !== undefined && url.endsWith(path);
      const response = await real(input, init);
      if (is(interrupts.hold)) await interrupts.released;
      if (!is(interrupts.lose)) return response;
      delete interrupts.lose;
      throw new TypeError('Failed to fetch');
    };
  });
/** The next answer of `path` reaches the browser and its cookies, but not the page. */
const loseAnswer = (page: Page, path: string) =>
  page.evaluate((path) => {
    (window as unknown as Interrupts).interrupts.lose = path;
  }, path);
/** The page does not hear an answer of `path` before `release`. */
const holdBack = (page: Page, path: string) =>
  page.evaluate((path) => {
    (window as unknown as Interrupts).interrupts.hold = path;
  }, path);
const release = (page: Page) =>
  page.evaluate(() => (window as unknown as Interrupts).interrupts.release());

const SEND = '/api/auth/email-otp/send-verification-otp';

test('signing in, interrupted at each step', async ({ page, context }) => {
  await interruptible(page);
  const email = newMember('acme');
  await page.goto(`http://${ACME}/login`);
  await page.getByLabel('Email').fill(email);
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await button(page, 'Send code').click();
  await expect(page.getByRole('alert')).toContainText('The code could not be sent.');
  await expect(page.getByLabel('Email')).toHaveValue(email);
  await context.setOffline(false);

  const sent = countOf(page, SEND);
  const mails = messagesTo(email).length;
  await pressTwice(page, 'Send code');
  const code = await emailedCode(email, mails);
  expect(sent()).toBe(1);
  await page.getByLabel('Code').fill(code);
  await context.setOffline(true);
  await button(page, 'Sign in').click();
  await expect(page.getByRole('alert')).toContainText('The server did not answer.');
  await expect(page.getByLabel('Code')).toHaveValue(code);
  await context.setOffline(false);

  // The answer is lost: the person is signed in, and the page finds it out when it is asked again.
  await loseAnswer(page, '/sign-in/email-otp');
  await button(page, 'Sign in').click();
  await expect(page.getByRole('alert')).toContainText('The server did not answer.');
  await page.reload();
  await inside(page, ACME);

  // Reload and "Back" at the code, and a second tab that asked for a newer code: that one counts.
  await context.clearCookies();
  await page.goto(`http://${ACME}/login`);
  await page.getByLabel('Email').fill(email);
  await button(page, 'Send code').click();
  await expect(page.getByLabel('Code')).toBeVisible();
  await page.reload();
  await page.getByLabel('Email').fill(email);
  await button(page, 'Send code').click();
  await expect(page.getByLabel('Code')).toBeVisible();
  const second = await context.newPage();
  await second.goto(`http://${ACME}/login`);
  const before = messagesTo(email).length;
  await second.getByLabel('Email').fill(email);
  await button(second, 'Send code').click();
  await page.getByLabel('Code').fill(await emailedCode(email, before));
  await button(page, 'Sign in').click();
  await inside(page, ACME);
});

test("the authenticator's code, interrupted", async ({ page, context }) => {
  await interruptible(page);
  const email = newMember('acme');
  const { secret } = await enrolThroughApi(page, ACME, email);
  await signInOnPage(page, ACME, email);
  await expect(view(page, 'code')).toBeVisible();
  await context.setOffline(true);
  await enter(page, totpCode(secret));
  await expect(problem(page)).toContainText('The server did not answer.');
  await expect(view(page, 'code')).toBeVisible();
  await context.setOffline(false);
  await page.reload();
  await expect(view(page, 'code')).toBeVisible();
  // "Back" leaves the page, and forward again leads to the code.
  await page.goBack();
  await expect(view(page, 'code')).toHaveCount(0);
  await page.goForward();
  await expect(view(page, 'code')).toBeVisible();
  const asked = countOf(page, '/api/auth/two-factor/verify-totp');
  await field(page).fill(totpCode(secret));
  await loseAnswer(page, '/verify-totp');
  await pressTwice(page, 'Sign in');
  // Signed in although the answer was lost: the page asks the server and goes on.
  await inside(page, ACME);
  expect(asked()).toBe(1);
});

test('setting an authenticator up, interrupted: the codes are shown once and none is lost', async ({
  page,
  context,
}) => {
  await interruptible(page);
  const email = newMember('globex');
  await signInOnPage(page, GLOBEX, email);
  await expect(view(page, 'intro')).toBeVisible();
  await context.setOffline(true);
  await button(page, 'Set up').click();
  await expect(problem(page)).toContainText('The server did not answer.');
  await context.setOffline(false);
  const asked = countOf(page, '/api/auth/two-factor/enable');
  await pressTwice(page, 'Set up');
  await expect(view(page, 'scan')).toBeVisible();
  expect(asked()).toBe(1);

  // A second tab starts again: this one's key is dead, and it says so.
  const second = await context.newPage();
  await second.goto(`http://${GLOBEX}${PATH}`);
  await button(second, 'Set up').click();
  await expect(view(second, 'scan')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('started again in another tab');
  await second.close();
  await button(page, 'Set up').click();
  const secret = await keyOf(page);

  // "Back" while the answer to the first code is on its way: it would take the codes along.
  await holdBack(page, '/verify-totp');
  await enter(page, totpCode(secret));
  await page.evaluate(() => history.back());
  await page.waitForTimeout(300);
  await expect(view(page, 'scan')).toBeVisible();
  await release(page);
  await expect(view(page, 'codes')).toBeVisible();
  const codes = await codesOf(page);
  expect(codes).toHaveLength(10);

  // A reload asks first; whoever goes on is signed in, and the codes are not shown again.
  const questions: string[] = [];
  page.on('dialog', (dialog) => {
    questions.push(dialog.type());
    void dialog.accept();
  });
  await page.reload();
  await inside(page, GLOBEX);
  expect(questions).toEqual(['beforeunload']);
  await context.clearCookies();
  await signInOnPage(page, GLOBEX, email);
  await button(page, 'Use a backup code').click();
  await enter(page, codes[9] as string);
  await inside(page, GLOBEX);
});

test('new backup codes, interrupted: a set that was not seen is said to be lost', async ({
  page,
  context,
}) => {
  await interruptible(page);
  const email = newMember('acme');
  const { codes } = await enrolThroughApi(page, ACME, email);
  await signInThroughApi(page, APP, email, { backupCode: codes[0] });
  await page.goto(`http://${APP}/`);
  await page.getByRole('link', { name: 'Account security' }).click();
  await button(page, 'New backup codes').click();
  const question = page.getByRole('dialog');
  const make = question.getByRole('button', { name: 'New backup codes' });
  await context.setOffline(true);
  await make.click();
  await expect(question.getByRole('alert')).toContainText('may no longer work');
  await context.setOffline(false);
  await loseAnswer(page, '/generate-backup-codes');
  await make.click();
  await expect(make).toBeEnabled();
  await expect(question.getByRole('alert')).toContainText('may no longer work');

  // A slow answer, two presses, the question closed and "Back" pressed: the codes are shown.
  const asked = countOf(page, '/api/auth/two-factor/generate-backup-codes');
  await holdBack(page, '/generate-backup-codes');
  await pressTwice(page, 'New backup codes');
  await expect(make).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.evaluate(() => history.back());
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(ACCOUNT);
  await release(page);
  const list = page.getByRole('list', { name: 'Backup codes' }).locator('li');
  await expect(list).toHaveCount(10);
  expect(asked()).toBe(1);
  const shown = await list.allTextContents();
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(10);

  // A reload asks first. After it they are not shown again, and they work.
  const questions: string[] = [];
  page.on('dialog', (dialog) => {
    questions.push(dialog.type());
    void dialog.accept();
  });
  await page.reload();
  await expect(page.getByText(`Signed in as ${email}.`)).toBeVisible();
  expect(questions).toEqual(['beforeunload']);
  await expect(list).toHaveCount(0);
  await signInThroughApi(page, APP, email, { backupCode: shown[4] });
  expect(await whoIs(page, APP)).toBe(email);
});

test('adding a passkey, interrupted: one passkey, and it works', async ({ page, context }) => {
  await interruptible(page);
  const email = newMember('acme');
  await authenticator(page);
  await signInThroughApi(page, APP, email);
  await page.goto(ACCOUNT);
  await button(page, 'Add a passkey').click();
  const name = page.getByLabel('Name of the passkey');
  await name.fill('Laptop');
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await button(page, 'Create passkey').click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(name).toHaveValue('Laptop');
  await context.setOffline(false);
  // The answer is lost: the list, read again, has the passkey, and the page says to look.
  const asked = countOf(page, '/api/auth/passkey/verify-registration');
  await loseAnswer(page, '/verify-registration');
  await pressTwice(page, 'Create passkey');
  await expect(page.getByRole('alert')).toContainText('It may have been done all the same');
  await expect(page.getByText('on this device only')).toHaveCount(1);
  expect(asked()).toBe(1);
  await button(page, 'Create passkey').click();
  await expect(page.getByRole('alert')).toContainText('This device already has a passkey');
  await page.reload();
  await expect(page.getByText('on this device only')).toHaveCount(1);

  await context.clearCookies();
  await page.goto(`http://${APP}/login`);
  await button(page, 'Sign in with a passkey').click();
  await expect(page).toHaveURL(`http://${APP}/`);
  expect(await whoIs(page, APP)).toBe(email);
});

test('saving the sign-in rules, interrupted: written once, and nobody is locked out', async ({
  page,
  context,
}) => {
  await interruptible(page);
  const name = unique('hard').replace(/[^a-z0-9]/g, '');
  const [made] = ownWorkspaces([{ name, features: ['signin.policy', 'signin.methods'] }]);
  const host = `${made?.host}:3000`;
  const admin = `admin@${name}.test`;
  await signInThroughApi(page, host, admin);
  await page.goto(`http://${host}/settings/sign-in`);
  const google = page.getByRole('switch', { name: 'Google' });
  await google.click();
  const save = button(page, 'Save');
  const question = page.getByRole('dialog', { name: 'Save these rules?' });
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await save.click();
  await expect(page.getByRole('alert')).toContainText('Nothing was saved');
  await expect(google).not.toBeChecked();
  await context.setOffline(false);
  await save.click();
  await expect(question).toBeVisible();

  // The write is answered, and the page does not hear it.
  const asked = countOf(page, '/api/rpc/signin/policySet');
  await loseAnswer(page, '/signin/policySet');
  await question.getByRole('button', { name: 'Save' }).evaluate((b) => {
    (b as HTMLButtonElement).click();
    (b as HTMLButtonElement).click();
  });
  await expect(page.getByRole('alert')).toContainText('It may have been saved all the same');
  expect(asked()).toBe(1);
  await save.click();
  await expect(page.getByRole('main').getByRole('status')).toContainText(
    'These rules hold already.',
  );

  // A second tab, "Back" and a reload: the rules are the stored ones, and one can sign in.
  const second = await context.newPage();
  await second.goto(`http://${host}/settings/sign-in`);
  await expect(second.getByRole('switch', { name: 'Google' })).not.toBeChecked();
  await page.reload();
  await expect(google).not.toBeChecked();
  await context.clearCookies();
  await signInOnPage(page, host, admin);
  await inside(page, host);
});

// ---------- 7. looked at ----------

test('on a phone every button and field of the pages of signing in is 44 px high', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const email = newMember('acme');
  const low = () =>
    page.locator('main').evaluate((main) =>
      [
        ...main.querySelectorAll(
          'button, input:not([type="checkbox"]), select, a[data-slot="button"]',
        ),
      ]
        .filter((one) => one.getAttribute('role') !== 'checkbox' && one.checkVisibility())
        .map((one) => [one.textContent || one.id, one.getBoundingClientRect().height] as const)
        .filter(([, height]) => height < 43.9),
    );
  const { link } = await invited();
  for (const at of [`http://${ACME}/login`, `http://${ACME}/login/password`, link]) {
    await page.goto(at);
    await expect(page.getByLabel('Email')).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(await low(), at).toEqual([]);
  }
  await signInThroughApi(page, ACME, email);
  await page.goto(`http://${ACME}${PATH}?setup=1`);
  await expect(view(page, 'intro')).toBeVisible();
  // It says which workspace asks.
  await expect(page.locator('[data-slot="auth-logo"]')).toHaveText('Acme');
  expect(await low()).toEqual([]);
  await signInThroughApi(page, APP, email);
  await page.goto(`http://${APP}/`);
  await expect(page.locator('[data-slot="picker-owner"]')).toHaveText(email);
  expect(await low()).toEqual([]);
});
