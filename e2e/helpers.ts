// Helpers of the browser tests; the rules are in e2e/README.md.
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import type { BrowserContext, Page } from '@playwright/test';

const root = join(import.meta.dirname, '..');
const inboxDir = (): string => {
  const dir = process.env.FAKE_INBOX_DIR || '.tmp/inbox-e2e';
  return isAbsolute(dir) ? dir : join(root, dir);
};

/**
 * A request made from Node. `acme.localhost` does not resolve in Node (the browser resolves
 * `*.localhost` itself), so the request goes to 127.0.0.1 on the port of `host` with the header
 * `Host: <host>`. `host` is `<name>.localhost:3000` (client) or a bare `localhost:3001` style host.
 */
export async function api(host: string, path: string, init: RequestInit = {}): Promise<Response> {
  const port = host.includes(':') ? host.slice(host.lastIndexOf(':') + 1) : '80';
  const headers = new Headers(init.headers);
  headers.set('host', host);
  if (!headers.has('origin') && init.method && init.method !== 'GET') {
    headers.set('origin', `http://${host}`);
  }
  return fetch(`http://127.0.0.1:${port}${path}`, { ...init, headers });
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

async function codeFor(email: string, before: number): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const message = inboxFor(email).slice(before).at(-1);
    const code = `${message?.subject ?? ''} ${message?.text ?? ''}`.match(/\b(\d{6})\b/)?.[1];
    if (code) return code;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`signIn: no sign-in code arrived for ${email}`);
}

/** The page to run requests from: the given one, or a new one in the context, on `host`. */
async function pageOn(pageOrContext: Page | BrowserContext, host: string) {
  const isPage = 'context' in pageOrContext && typeof pageOrContext.context === 'function';
  const page = isPage ? (pageOrContext as Page) : await (pageOrContext as BrowserContext).newPage();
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
): Promise<{ status: number; body: unknown }> {
  if (new URL(page.url()).host !== host) await page.goto(`http://${host}/api/health`);
  return page.evaluate(
    async ({ path, body }) => {
      const res = await fetch(path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: body === undefined ? {} : { 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null };
    },
    { path, body },
  );
}

/** Calls a procedure of the tenant API (`me.get` is `me/get`) from the browser. */
// biome-ignore lint/suspicious/noExplicitAny: the shape of `data` depends on the procedure
type Any = any;

export async function call(
  page: Page,
  host: string,
  procedure: string,
  input: unknown = {},
): Promise<{ status: number; data: Any }> {
  const r = await browserFetch(page, host, `/api/rpc/${procedure.split('.').join('/')}`, {
    json: input,
  });
  return { status: r.status, data: (r.body as { json?: unknown } | null)?.json };
}

/**
 * Signs `email` in on `host` (for example `acme.localhost:3000`): asks the API for a code, reads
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
