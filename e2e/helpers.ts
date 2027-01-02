// Helpers of the browser tests; the rules are in e2e/README.md.
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { request } from 'node:http';
import { isAbsolute, join } from 'node:path';
import { type BrowserContext, expect, type Page } from '@playwright/test';
import { newestSignInCode } from '../tools/e2e/sign-in-code.mjs';
import { watch } from './a11y/watch';

const root = join(import.meta.dirname, '..');
const inboxDir = (): string => {
  const dir = process.env.FAKE_INBOX_DIR || '.tmp/inbox-e2e';
  return isAbsolute(dir) ? dir : join(root, dir);
};

/** The domain (with port) the workspaces live under in browser runs: `TENANT_DOMAIN` of `.env.e2e`. */
const tenantDomain = (): string => process.env.TENANT_DOMAIN || 'ws.localhost:3000';

/** The host of the workspace `name`: `<name>.ws.localhost:3000`. */
export function tenantHost(name: string): string {
  return `${name}.${tenantDomain()}`;
}

/**
 * The address workspaces had before the tenant domain existed (`<name>.localhost:3000`), built
 * from parts. It must not resolve any more.
 */
export function legacyHost(name: string): string {
  const port = tenantDomain().split(':')[1] ?? '3000';
  return `${[name, 'local' + 'host'].join('.')}:${port}`;
}

/**
 * The host of a website whose free address is `address` (`sites.create` answers it without a port):
 * `<name>.sites.localhost:3103`, the port being that of `SITES_DOMAIN` of `.env.e2e`.
 */
export function siteHost(address: string): string {
  const port = (process.env.SITES_DOMAIN || 'sites.localhost:3103').split(':')[1] ?? '80';
  return `${address}:${port}`;
}

/**
 * A request made from Node. `acme.ws.localhost` does not resolve in Node (the browser resolves
 * `*.localhost` itself), so the request goes to 127.0.0.1 on the port of `host` with the header
 * `Host: <host>`. `host` is `<name>.ws.localhost:3000` (client) or a bare `localhost:3001` style host.
 * It uses `node:http`, because Node's `fetch` replaces a `Host` header with the address it dials.
 */
export async function api(host: string, path: string, init: RequestInit = {}): Promise<Response> {
  const port = host.includes(':') ? host.slice(host.lastIndexOf(':') + 1) : '80';
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  headers.set('host', host);
  if (!headers.has('origin') && method !== 'GET') headers.set('origin', `http://${host}`);
  const body = init.body ?? undefined;
  if (body !== undefined && typeof body !== 'string' && !(body instanceof Uint8Array)) {
    throw new Error('api: the body must be a string or bytes');
  }
  if (body !== undefined) headers.set('content-length', String(Buffer.byteLength(body)));
  return new Promise<Response>((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port: Number(port), path, method, headers: Object.fromEntries(headers) },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('error', reject);
        res.on('end', () => {
          const out = new Headers();
          for (const [name, value] of Object.entries(res.headers)) {
            for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
              out.append(name, v);
            }
          }
          const status = res.statusCode ?? 0;
          const empty = status === 204 || status === 304 || method === 'HEAD';
          resolve(new Response(empty ? null : Buffer.concat(chunks), { status, headers: out }));
        });
      },
    );
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

/** Messages in the fake inbox for an address, oldest first. */
function inboxFor(email: string): { subject: string; text: string }[] {
  let names: string[] = [];
  try {
    names = readdirSync(inboxDir())
      .filter((n) => n.endsWith('.json'))
      .sort();
  } catch {
    return [];
  }
  return names
    .map((n) => JSON.parse(readFileSync(join(inboxDir(), n), 'utf8')))
    .filter((m) => m.to?.toLowerCase() === email.toLowerCase());
}

/** The newest sign-in code mailed to `email` after the first `before` messages. */
async function codeFor(email: string, before: number): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const code = newestSignInCode(inboxFor(email).slice(before));
    if (code) return code;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`signIn: no sign-in code arrived for ${email}`);
}

/**
 * Runs the every-minute job route once, which drains the outbox (emails of background events go
 * out only then). The secret is `CRON_SECRET` of `.env.e2e`; the route is on the workspace `host`.
 */
export async function runCron(host = tenantHost('gallery')): Promise<void> {
  const res = await api(host, '/api/internal/cron', {
    method: 'POST',
    headers: { 'x-cron-secret': process.env.CRON_SECRET ?? '' },
  });
  if (res.status !== 200) throw new Error(`runCron: the cron route answered ${res.status}`);
}

/** The page to run requests from: the given one, or a new one in the context, on `host`. */
async function pageOn(pageOrContext: Page | BrowserContext, host: string) {
  const isPage = 'context' in pageOrContext && typeof pageOrContext.context === 'function';
  const page = isPage ? (pageOrContext as Page) : await (pageOrContext as BrowserContext).newPage();
  await watch(page);
  if (new URL(page.url()).host !== host) await page.goto(`http://${host}/api/health`);
  return { page, temporary: !isPage };
}

/**
 * A request made from the browser, so that it carries the cookies of the context and the browser
 * resolves `*.localhost` itself. Resolves to the status and the parsed JSON body (if any).
 */
export async function browserFetch(
  page: Page,
  host: string,
  path: string,
  body?: unknown,
  more: Record<string, string> = {},
): Promise<{ status: number; body: unknown }> {
  if (new URL(page.url()).host !== host) await page.goto(`http://${host}/api/health`);
  return page.evaluate(
    async ({ path, body, more }) => {
      const res = await fetch(path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: body === undefined ? more : { 'content-type': 'application/json', ...more },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null };
    },
    { path, body, more },
  );
}

// biome-ignore lint/suspicious/noExplicitAny: the shape of `data` depends on the procedure
type Any = any;

/** How long a call goes on waiting for the answer of its staff task, and the pause between two calls. */
const TASK_WAIT_MS = 120_000;
const TASK_PAUSE_MS = 1_000;

/** The staff task an answer says to wait for (`CONFLICT` `task_pending`). */
function pendingTask(body: unknown): string | undefined {
  const { json } = (body ?? {}) as {
    json?: { code?: unknown; data?: { reason?: unknown; fields?: unknown } } | null;
  };
  if (json?.code !== 'CONFLICT' || json.data?.reason !== 'task_pending') return undefined;
  const id = Array.isArray(json.data.fields) ? json.data.fields[0] : undefined;
  return typeof id === 'string' ? id : undefined;
}

/** The body of an answer: what its JSON says, or the text of one that is none (an error page), so that its status is still told. */
export async function bodyOf(res: Response): Promise<Any> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * Sends a call of the staff API again until it is answered, as the admin app does (`untilAnswered` of
 * apps/admin/src/api.ts): while the staff task behind it is not done, the same call with the header
 * that names the task. Every other answer comes back as it is, after one call.
 */
export async function untilAnswered<T extends { status: number; body: unknown }>(
  send: (headers: Record<string, string>) => Promise<T>,
): Promise<T> {
  const until = performance.now() + TASK_WAIT_MS;
  let answer = await send({});
  for (;;) {
    const task = pendingTask(answer.body);
    if (task === undefined || performance.now() + TASK_PAUSE_MS > until) return answer;
    await new Promise((done) => setTimeout(done, TASK_PAUSE_MS));
    answer = await send({ 'x-staff-task': task });
  }
}

/** Calls a procedure of the tenant API (`me.get` is `me/get`) or of the staff API from the browser. */
export async function call(
  page: Page,
  host: string,
  procedure: string,
  input: unknown = {},
): Promise<{ status: number; data: Any }> {
  const path = `/api/rpc/${procedure.split('.').join('/')}`;
  const r = await untilAnswered((headers) =>
    browserFetch(page, host, path, { json: input }, headers),
  );
  return { status: r.status, data: (r.body as { json?: unknown } | null)?.json };
}

/**
 * Signs `email` in on `host` (for example `acme.ws.localhost:3000`): asks the API for a code, reads
 * it from the fake inbox, verifies it, and leaves the session cookie in the browser context.
 */
export async function signIn(
  pageOrContext: Page | BrowserContext,
  email: string,
  host: string,
): Promise<void> {
  const { page, temporary } = await pageOn(pageOrContext, host);
  try {
    const before = inboxFor(email).length;
    const sent = await browserFetch(page, host, '/api/auth/email-otp/send-verification-otp', {
      email,
      type: 'sign-in',
    });
    if (sent.status !== 200) throw new Error(`signIn: sending a code answered ${sent.status}`);
    const otp = await codeFor(email, before);
    const verified = await browserFetch(page, host, '/api/auth/sign-in/email-otp', { email, otp });
    if (verified.status !== 200) {
      throw new Error(`signIn: verifying the code answered ${verified.status}`);
    }
  } finally {
    if (temporary) await page.close();
  }
}

/** A name that is unique per run, for records, pages, templates and subdomains a test creates. */
export function unique(prefix: string): string {
  return `${prefix}-${randomUUID().replaceAll('-', '').slice(0, 10)}`;
}

/** A signed-in user as seen from Node: calls the tenant API with that user's session cookie. */
export interface ApiSession {
  call(procedure: string, input?: unknown): Promise<{ status: number; data: Any }>;
}

/**
 * Signs `email` in on `host` from Node (no browser): asks for a code, reads it from the fake inbox,
 * verifies it and keeps the session cookie. Requests go through `api()`.
 */
export async function apiSignIn(email: string, host: string): Promise<ApiSession> {
  const post = (path: string, body: unknown, cookie?: string) =>
    api(host, path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });
  const before = inboxFor(email).length;
  const sent = await post('/api/auth/email-otp/send-verification-otp', { email, type: 'sign-in' });
  if (sent.status !== 200) throw new Error(`apiSignIn: sending a code answered ${sent.status}`);
  const otp = await codeFor(email, before);
  const verified = await post('/api/auth/sign-in/email-otp', { email, otp });
  if (verified.status !== 200) {
    throw new Error(`apiSignIn: verifying the code answered ${verified.status}`);
  }
  const cookie = verified.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  if (!cookie) throw new Error('apiSignIn: no session cookie was set');
  return {
    async call(procedure, input = {}) {
      const res = await post(`/api/rpc/${procedure.split('.').join('/')}`, { json: input }, cookie);
      const text = await res.text();
      const body = text ? (JSON.parse(text) as { json?: unknown }) : null;
      return { status: res.status, data: body?.json };
    },
  };
}

/** What the browser refused or did not get on a page of a website, and each file a page brought. */
export function watchSite(page: Page): { wrong: string[]; files: Set<string> } {
  const wrong: string[] = [];
  const files = new Set<string>();
  page.on('console', (line) => {
    if (line.type() !== 'error' && !/content security policy/i.test(line.text())) return;
    const at = line.location().url;
    // No page names an icon, so the browser asks for this one by itself, and no site has one.
    if (
      new URL(at, 'http://none.example.test').pathname === '/favicon.ico' &&
      / 404 /.test(line.text())
    ) {
      return;
    }
    wrong.push(`${at}: ${line.text()}`);
  });
  page.on('pageerror', (error) => wrong.push(String(error)));
  page.on('requestfailed', (r) => wrong.push(`${r.url()}: ${r.failure()?.errorText}`));
  page.on('response', (response) => {
    if (response.status() >= 400) wrong.push(`${response.url()}: ${response.status()}`);
    else files.add(response.request().resourceType());
  });
  return { wrong, files };
}

/** The address of a page of the workspace `host`: `/p/<page id>` and nothing after it. */
const pageAddress = (host: string) =>
  new RegExp(`^http://${host.replaceAll('.', '\\.')}/p/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`);

/** A page of the workspace `host` is open and drawn: where `/` leads (`landingPageOf`). */
export async function expectLanded(page: Page, host: string, timeout = 5_000): Promise<void> {
  await expect(page).toHaveURL(pageAddress(host), { timeout });
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible();
}

/**
 * The page "Today" of the workspace `host` is open, where `/` leads without a home page of a role,
 * with the company's name in the brand, so it proves which workspace opened.
 */
export async function expectToday(
  page: Page,
  host: string,
  company: string,
  timeout = 5_000,
): Promise<void> {
  await expectLanded(page, host, timeout);
  await expect(page.getByRole('heading', { level: 1, name: 'Today', exact: true })).toBeVisible();
  await expect(
    page
      .locator('[data-slot="sidebar"], [data-slot="top-brand"]')
      .getByText(company, { exact: true })
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
}

/** Opens `/settings` of the workspace `host` and follows the link `name`. */
export async function openSettings(page: Page, host: string, name: string): Promise<void> {
  await page.goto(`http://${host}/settings`);
  await page.getByRole('main').getByRole('link', { name, exact: true }).click();
}

/** The names of the links on `/settings`; `[]` when it answers "Page not found". */
export async function settingsNames(page: Page, host: string): Promise<string[]> {
  await page.goto(`http://${host}/settings`);
  const title = page.getByRole('main').getByRole('heading', { level: 1 });
  await expect(title).toHaveText(/^(Settings|Page not found)$/);
  if ((await title.textContent()) === 'Page not found') return [];
  return page.getByRole('main').locator('[data-slot="settings-label"]').allTextContents();
}
