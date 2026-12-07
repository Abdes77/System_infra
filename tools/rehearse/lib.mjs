// Shared by tools/rehearse: requests from Node to a `*.localhost` host, the fake inbox and the
// sign-in of a seeded user. `acme.localhost` does not resolve in Node, so a request dials
// 127.0.0.1 on the port and names the host in the `Host` header, through `node:http` (Node's
// `fetch` replaces that header with the address it dials).
import { readdirSync, readFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';

/**
 * One request to `127.0.0.1:<port>` as `host`. Resolves to `{ status, headers, text }`; rejects on
 * a connection error or when no full answer arrived within `timeoutMs`.
 */
export function hostRequest(port, host, path, options = {}) {
  const { method = 'GET', headers = {}, body, timeoutMs = 30_000, agent } = options;
  const all = { host, ...headers };
  if (method !== 'GET' && !('origin' in all)) all.origin = `http://${host}`;
  if (body !== undefined) all['content-length'] = String(Buffer.byteLength(body));
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers: all, agent }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () =>
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          text: Buffer.concat(chunks).toString('utf8'),
        }),
      );
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`no answer within ${timeoutMs} ms`)));
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

/** Messages of the fake inbox (`FAKE_INBOX_DIR`) for an address, oldest first. */
export function inboxFor(dir, email) {
  let names = [];
  try {
    names = readdirSync(dir)
      .filter((n) => n.endsWith('.json'))
      .sort();
  } catch {
    return [];
  }
  return names
    .map((n) => JSON.parse(readFileSync(join(dir, n), 'utf8')))
    .filter((m) => m.to?.toLowerCase() === email.toLowerCase());
}

/** The six-digit code of the newest message after the first `before` ones, waiting up to 10 s. */
export async function codeFor(dir, email, before) {
  for (let i = 0; i < 100; i++) {
    const message = inboxFor(dir, email).slice(before).at(-1);
    const code = `${message?.subject ?? ''} ${message?.text ?? ''}`.match(/\b(\d{6})\b/)?.[1];
    if (code) return code;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no sign-in code arrived for ${email}`);
}

/** The cookie header of a set of `set-cookie` values (name=value pairs only). */
export function cookieOf(setCookie) {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  return list.map((c) => c.split(';')[0]).join('; ');
}

/**
 * Signs `email` in on `host` through the API (a code from the fake inbox) and returns a session:
 * `call(procedure, input)` resolves to `{ status, data, text, build }` (`build`: the header
 * `x-rehearsal-build` of the switch proxy, when there is one).
 */
export async function apiSession(port, host, email, inboxDir, { agent, timeoutMs } = {}) {
  const post = (path, payload, cookie) =>
    hostRequest(port, host, path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(payload),
      agent,
      timeoutMs,
    });
  const before = inboxFor(inboxDir, email).length;
  const sent = await post('/api/auth/email-otp/send-verification-otp', { email, type: 'sign-in' });
  if (sent.status !== 200)
    throw new Error(`sign-in of ${email}: sending a code answered ${sent.status}`);
  const otp = await codeFor(inboxDir, email, before);
  const verified = await post('/api/auth/sign-in/email-otp', { email, otp });
  if (verified.status !== 200) {
    throw new Error(`sign-in of ${email}: verifying the code answered ${verified.status}`);
  }
  const cookie = cookieOf(verified.headers['set-cookie']);
  if (!cookie) throw new Error(`sign-in of ${email}: no session cookie`);
  return {
    email,
    host,
    async call(procedure, input = {}) {
      const res = await post(`/api/rpc/${procedure.split('.').join('/')}`, { json: input }, cookie);
      let data;
      try {
        data = res.text ? JSON.parse(res.text)?.json : undefined;
      } catch {
        data = undefined;
      }
      return { status: res.status, data, text: res.text, build: res.headers['x-rehearsal-build'] };
    },
  };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
