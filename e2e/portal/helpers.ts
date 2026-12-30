// Helpers of the portal's browser tests (`pnpm test:portal`); the rules are in e2e/README.md.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  type Browser,
  type BrowserContext,
  expect,
  type Locator,
  type Page,
} from '@playwright/test';
import { literal, psql } from '../../tools/db/lib.mjs';
import { PORTAL_FIRST_CUSTOMER, PORTAL_PEOPLE, portalSeed } from '../../tools/seed/portal.mjs';
import { type ApiSession, api, browserFetch, call, unique } from '../helpers';
import { messagesTo } from '../ui';

export { PORTAL_PEOPLE, portalSeed };
export type Company = keyof typeof portalSeed;
export type Person = keyof typeof PORTAL_PEOPLE;

const root = join(import.meta.dirname, '../..');
/** What one run of the suite keeps: the codes asked for and the signed-in sessions. */
export const RUN_FOLDER = join(root, '.tmp/portal-run');
const db = { db: 'erp_e2e' };

/** The most codes of one run: under the server's limits per network and hour, which stay as they are. */
const PERSON_CODES = 2;
const COMPANY_CODES = 25;

/** The host of a company's portal: `<company>.portal.localhost:3002`. */
export function portalHost(company: string): string {
  return `${company}.${process.env.PORTAL_DOMAIN || 'portal.localhost:3002'}`;
}

/** Calls a procedure of the portal's API (`portal.me`) from the browser, with its cookies. */
export function portalCall(
  page: Page,
  company: string,
  procedure: string,
  input: unknown = {},
): ReturnType<typeof call> {
  return call(page, portalHost(company), procedure, input);
}

// ---------- signing in ----------

/** The codes this run asked for, of one company or of one of its people. */
export function codesAsked(company: Company, email?: string): number {
  const folder = join(RUN_FOLDER, 'codes', company, email ? join('people', email) : 'all');
  return existsSync(folder) ? readdirSync(folder).length : 0;
}

/** Takes one of the `most` places of `folder`; a file each, so two workers never take the same. */
function takePlace(folder: string, most: number, sentence: string): void {
  mkdirSync(folder, { recursive: true });
  for (let n = 1; n <= most; n++) {
    try {
      writeFileSync(join(folder, String(n)), '', { flag: 'wx' });
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  throw new Error(sentence);
}

/** The newest code of a portal's email among the messages to `email` after the first `before`. */
async function portalCode(email: string, before: number): Promise<string> {
  let code: string | undefined;
  await expect
    .poll(
      () => {
        code = messagesTo(email)
          .slice(before)
          .map((m) => /^(\d{6}) is your sign-in code for /.exec(m.subject)?.[1])
          .findLast((found) => found);
        return code;
      },
      { message: `no portal sign-in code arrived for ${email}` },
    )
    .toBeTruthy();
  return code as string;
}

/**
 * Counts the code a test is about to ask for, and stops before one too many, so a test that asks too
 * often says so instead of timing out. Call it before every press of "Send code"; what it answers
 * reads that code from the fake inbox. `most` is for the test whose subject is the server's limit
 * of a person (`company/manage.spec.ts`).
 */
export function askingForCode(
  company: Company,
  email: string,
  most = PERSON_CODES,
): () => Promise<string> {
  const address = email.trim().toLowerCase();
  takePlace(
    join(RUN_FOLDER, 'codes', company, 'people', address),
    most,
    `this would be the ${most === PERSON_CODES ? 'third' : `${most + 1}th`} code of ${address} in this run; use portalSession, or a customer of your own (newCustomer)`,
  );
  takePlace(
    join(RUN_FOLDER, 'codes', company, 'all'),
    COMPANY_CODES,
    `this would be the 26th code of ${company} in this run; sign in less often (portalSession)`,
  );
  const before = messagesTo(address).length;
  return () => portalCode(address, before);
}

/**
 * Signs `email` in on the portal the page is on, through its own origin, with the code from the
 * fake inbox; the session cookie stays in the page's context. Counts the codes of the run
 * (`askingForCode`).
 */
export async function portalSignIn(page: Page, email: string, most?: number): Promise<void> {
  const { host } = new URL(page.url());
  const company = host.split('.')[0] as Company;
  if (host !== portalHost(company)) {
    throw new Error(`portalSignIn: open a page of a portal first, not ${page.url()}`);
  }
  const address = email.trim().toLowerCase();
  const code = askingForCode(company, address, most);
  const start = await browserFetch(page, host, '/api/portal/signin/start', { email: address });
  expect(start.status, 'signin/start').toBe(200);
  const { challengeId } = start.body as { challengeId: string };
  const verify = await browserFetch(page, host, '/api/portal/signin/verify', {
    challengeId,
    code: await code(),
  });
  expect(verify.status, 'signin/verify').toBe(200);
}

/**
 * A context signed in as one of the three people of nordic, made once in each worker and kept in
 * `.tmp/` for the run. The caller closes it. No test signs it out or changes the person.
 */
export async function portalSession(browser: Browser, person: Person): Promise<BrowserContext> {
  const file = join(RUN_FOLDER, `session-${person}-${process.env.TEST_PARALLEL_INDEX ?? 0}.json`);
  if (existsSync(file)) return browser.newContext({ storageState: file });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`http://${portalHost('nordic')}/signin`);
  await portalSignIn(page, PORTAL_PEOPLE[person].email);
  await page.close();
  mkdirSync(RUN_FOLDER, { recursive: true });
  await context.storageState({ path: `${file}.part` });
  renameSync(`${file}.part`, file);
  return context;
}

// ---------- rows a test makes for itself ----------

/** A workspace of the seed by its name, as SQL of its tenant id. */
const tenantOf = (company: Company) =>
  `(select tenant_id from platform.tenant_domains where hostname like ${literal(`${company}.%`)} limit 1)`;

export interface Customer {
  id: string;
  email: string;
  company: Company;
}

export interface NewCustomer {
  email?: string;
  /** Keys of the portal roles; default `x_customer`. */
  roles?: ('x_customer' | 'x_quote_link')[];
  /** The ids of the roles in their place: roles a test made itself. */
  roleIds?: string[];
  /** The record they stand for; default the company's first customer company, `null`: none. */
  record?: { typeId?: string; id: string } | null;
}

/**
 * A person of a test's own in the portal of `company`, written into the database: for every test
 * that signs in on the page, signs out, or changes rights, state or address.
 */
export function newCustomer(company: Company, options: NewCustomer = {}): Customer {
  const ids = portalSeed[company];
  const id = randomUUID();
  const email = (options.email ?? `${unique('customer')}@e2e.test`).toLowerCase();
  const first = PORTAL_FIRST_CUSTOMER[company] as keyof typeof ids;
  const record = options.record === undefined ? { id: ids[first] } : options.record;
  const held = options.roleIds ?? (options.roles ?? ['x_customer']).map((key) => ids[key]);
  const roleIds = held.map((roleId) => literal(roleId));
  psql(
    `insert into tenant.portal_users
       (tenant_id, id, email, name, status, record_type_id, record_id, role_ids)
     values (${tenantOf(company)}, ${literal(id)}, ${literal(email)}, 'Test customer', 'invited',
             ${record ? literal(record.typeId ?? ids.company) : 'null'},
             ${record ? literal(record.id) : 'null'},
             array[${roleIds.join(', ')}]::uuid[])`,
    db,
  );
  return { id, email, company };
}

/** A public link to a quote whose end lies in the past, made by the company's admin. */
export function expiredLink(record: { company: Company; id: string }): {
  id: string;
  token: string;
} {
  const ids = portalSeed[record.company];
  const id = randomUUID();
  const token = randomBytes(32).toString('base64url');
  const hash = createHash('sha256').update(token).digest('hex');
  psql(
    `insert into tenant.portal_links
       (tenant_id, id, token_hash, record_type_id, record_id, role_id, page_id, param_name,
        expires_at, created_by, created_at)
     values (${tenantOf(record.company)}, ${literal(id)}, ${literal(hash)}, ${literal(ids.quote)},
             ${literal(record.id)}, ${literal(ids.x_quote_link)}, ${literal(ids.x_portal_quote)},
             'id', now() - interval '1 hour',
             (select id from auth."user" where email = ${literal(`admin@${record.company}.test`)}),
             now() - interval '2 hours')`,
    db,
  );
  return { id, token };
}

/** Marks an address of a company's own for its portal as in use and failing its check since then. */
export function failingPortalDomain(hostname: string, hoursAgo: number): void {
  const changed = psql(
    `update platform.portal_domains
        set status = 'active', verified_at = coalesce(verified_at, now()),
            failing_since = now() - make_interval(hours => ${hoursAgo})
      where hostname = ${literal(hostname)}
      returning hostname`,
    db,
  );
  expect(String(changed), `no address ${hostname}`).toContain(hostname);
}

/**
 * Lets `ms` pass on the page's clock, so that a poll of 30 s is passed and not waited for. The
 * test calls `page.clock.install()` before its first `goto`.
 */
export async function passTime(page: Page, ms: number): Promise<void> {
  await page.clock.runFor(ms);
}

// ---------- the switch of a portal ----------

/** Switches the portal of the workspace of `office` (`apiSignIn` of its admin), as a member does. */
export async function switchPortal(office: ApiSession, on: boolean): Promise<void> {
  const { data } = await office.call('portalSettings.get');
  if (data.settings.enabled === on) return;
  const set = await office.call('portalSettings.set', {
    ...data.settings,
    enabled: on,
    version: data.version,
  });
  expect(set.status, JSON.stringify(set.data)).toBe(200);
}

/**
 * Waits until the portal's API answers its bootstrap like this. It keeps what it read of a company
 * for 30 s, so a change is waited for only when the API was asked shortly before it.
 */
export async function serverSays(
  company: Company,
  answer: 'open' | 'locked' | 'none',
): Promise<void> {
  await expect
    .poll(
      async () => {
        const got = await api(portalHost(company), '/api/portal/bootstrap');
        if (got.status !== 200) return got.status === 404 ? 'none' : got.status;
        return ((await got.json()) as { locked: boolean }).locked ? 'locked' : 'open';
      },
      { timeout: 45_000, intervals: [250] },
    )
    .toBe(answer);
}

// ---------- ids ----------

const AN_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

/** No id is on the page, in a text, a label or a field. */
export async function noIds(page: Page): Promise<void> {
  const said = await page.evaluate(() => {
    const labels = ['aria-label', 'title', 'placeholder', 'alt'].flatMap((name) =>
      [...document.querySelectorAll(`[${name}]`)].map((e) => e.getAttribute(name)),
    );
    const typed = [...document.querySelectorAll('input, textarea')].map(
      (e) => (e as HTMLInputElement).value,
    );
    return [document.title, document.body.textContent, ...labels, ...typed].join('\n');
  });
  expect(said).not.toMatch(AN_ID);
}

// ---------- catalog keys ----------

type Texts = { [key: string]: string | Texts };

/**
 * What a page shows when a text of the catalog is missing, or was asked for before its namespace was
 * there: the key as the code names it, with the namespace or without, and without the ending of a
 * plural. A key that is also a text (`name`, `none`, `roles`) says nothing about the page and is
 * left out.
 */
function catalogKeys(): Set<string> {
  const file = join(import.meta.dirname, '../../packages/i18n/locales/en.json');
  const keys = new Set<string>();
  const texts = new Set<string>();
  const walk = (namespace: string, path: string, entries: Texts) => {
    for (const [name, value] of Object.entries(entries)) {
      const key = path ? `${path}.${name}` : name;
      if (typeof value !== 'string') {
        walk(namespace, key, value);
        continue;
      }
      texts.add(value);
      for (const k of [key, key.replace(/_(?:zero|one|two|few|many|other)$/, '')]) {
        keys.add(k).add(`${namespace}:${k}`).add(`${namespace}.${k}`);
      }
    }
  };
  const catalog = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Texts>;
  for (const [namespace, entries] of Object.entries(catalog)) walk(namespace, '', entries);
  for (const text of texts) keys.delete(text);
  return keys;
}

let known: Set<string> | undefined;

/**
 * Fails when a text of the page is a catalog key: its title, a piece of text, also one that only a
 * screen reader says, or a label, hint or placeholder. It reads the page as it is now, so a test
 * first waits for what the page should say.
 */
export async function noRawKeys(page: Page): Promise<void> {
  known ??= catalogKeys();
  const shown = await page.evaluate(() => {
    const out = [document.title];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (!walker.currentNode.parentElement?.closest('script, style')) {
        out.push(walker.currentNode.nodeValue ?? '');
      }
    }
    for (const name of ['aria-label', 'aria-description', 'alt', 'title', 'placeholder']) {
      for (const element of document.querySelectorAll(`[${name}]`)) {
        out.push(element.getAttribute(name) ?? '');
      }
    }
    return out.map((text) => text.trim()).filter(Boolean);
  });
  expect(shown, 'the page shows nothing').not.toEqual([]);
  const raw = shown.filter((text) => known?.has(text));
  expect(raw, 'catalog keys on the page in place of texts').toEqual([]);
}

// ---------- what a test sent and said ----------

/** Everything the browser asked for and wrote to its console, in the order it happened. */
export interface Watched {
  /** The address of every request, those of the page itself and of its files too. */
  addresses: string[];
  /** The `Referer` of every request that has one. */
  referers: string[];
  /** Every line of the console and every error nobody caught. */
  lines: string[];
}

/** Collects from now on, for every tab of the test: call it before the first `goto`. */
export function watch(page: Page): Watched {
  const seen: Watched = { addresses: [], referers: [], lines: [] };
  const context = page.context();
  context.on('request', (request) => {
    seen.addresses.push(request.url());
    const { referer } = request.headers();
    if (referer) seen.referers.push(referer);
  });
  context.on('console', (message) => seen.lines.push(message.text()));
  context.on('weberror', (error) => {
    const thrown = error.error();
    // What is thrown without being an Error (`Promise.reject('text')`) has an empty stack.
    seen.lines.push(thrown.stack || thrown.message);
  });
  return seen;
}

// ---------- texts and languages ----------

/** What `listenToTexts` leaves in the page: the app's own i18next. */
type TextsWindow = Window & { portalTexts?: { changeLanguage(lang: string): Promise<unknown> } };

/**
 * Collects every text the app asks its catalog for and does not find (`portal:no.such`), over every
 * load of the page, also one that is never drawn. The app itself has no such listener: this one takes
 * hold of its i18next in the moment the catalog file is read, before the first text is asked for. Call
 * it before the first `goto`; `speak` needs it too.
 */
export async function listenToTexts(page: Page): Promise<string[]> {
  const missing: string[] = [];
  await page.exposeFunction('portalTextMissing', (key: string) => {
    missing.push(key);
  });
  // The module the app has: the development server gives it one address.
  let file: string | undefined;
  page.on('request', (request) => {
    if (/\/react-i18next\.js/.test(request.url())) file = request.url();
  });
  await page.exposeFunction('portalTextsFile', () => file);
  // As text: Playwright would turn the `import` of a function into a `require`.
  await page.addInitScript({
    content: `{
      const ask = window.fetch;
      window.fetch = async (...asked) => {
        const url = String(asked[0]?.url ?? asked[0]);
        if (url.includes('/locales/') && !window.portalTexts) {
          const { getI18n } = await import(await window.portalTextsFile());
          const texts = getI18n();
          texts.options.saveMissing = true;
          texts.on('missingKey', (_, namespace, key) => window.portalTextMissing(namespace + ':' + key));
          window.portalTexts = texts;
        }
        return ask(...asked);
      };
    }`,
  });
  return missing;
}

/** Changes the language of the page, also of one without a language switch; `listenToTexts` first. */
export async function speak(page: Page, lang: 'en' | 'ar-XB'): Promise<void> {
  await page.evaluate(async (next) => {
    const { portalTexts } = window as TextsWindow;
    if (!portalTexts) throw new Error('speak: call listenToTexts before the first goto');
    await portalTexts.changeLanguage(next);
  }, lang);
  await expect(page.locator('html')).toHaveAttribute('dir', lang === 'en' ? 'ltr' : 'rtl');
}

/** Goes on with the Tab key until `target` has the focus, as somebody without a mouse does. */
export async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let presses = 0; presses < 40; presses++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error(`tabTo: 40 presses of Tab did not reach ${target}`);
}

// ---------- refusals ----------

/** The answer of the portal's API that refuses a call with `code`, for `route.fulfill`. */
export function refusal(status: number, code: string, data?: unknown) {
  return {
    status,
    contentType: 'application/json',
    body: JSON.stringify({ json: { defined: true, code, status, message: 'x', data }, meta: [] }),
  };
}
