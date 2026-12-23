// Finding T05S14a F3 (step T05S14b): the answer of `POST /email-otp/request-password-reset` does
// not wait for the mail. The library sends the code that sets a password to a known address only;
// awaiting the mail provider there made the answer's time tell a known address from an unknown
// one (status and body were already equal). The delivery begins only after the answer has been
// sent (`afterAnswer`, whose own cases are in after-answer.test.ts); a failure is logged scrubbed.
// Here `sendCode` takes 300 ms, as a slow mail provider would.
import { createServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import { authRouter, createAuth, findOrCreateUser } from '../../src/auth/index.ts';
import { platformAppHost } from '../../src/domain.ts';
import { post, unique } from './support.ts';

const SLOW_MS = 300;
const appHost = () => platformAppHost('localhost');

beforeEach(() => {
  vi.stubEnv('SIGNIN_METHODS', 'password');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type Sent = { email: string; code: string; kind?: string };

/** A client instance where `password` is built and every code takes `SLOW_MS` to deliver. */
function slowInstance(fail = false) {
  const sent: Sent[] = [];
  const auth = createAuth({
    builtMethods: ['password'],
    sendCode: async (m) => {
      await new Promise((resolve) => setTimeout(resolve, SLOW_MS));
      if (fail) throw new Error(`provider refused ${m.email}`);
      sent.push(m);
    },
    sendNotice: async () => {},
  });
  return { router: authRouter(auth), auth, sent };
}

let n = 0;
/** The reset request for `email`, from its own client address (the per-address counts only). */
async function timedReset(router: ReturnType<typeof authRouter>, email: string) {
  const req = post(appHost(), '/email-otp/request-password-reset', { email });
  n += 1;
  req.headers.set('x-forwarded-for', `10.88.${Math.floor(n / 250) % 250}.${n % 250}`);
  const started = performance.now();
  const res = await router.fetch(req);
  const body = await res.text();
  return { ms: performance.now() - started, status: res.status, body };
}

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] as number;
};

describe('the reset answer does not wait for the mail (T05S14a F3)', () => {
  it('known and unknown addresses are answered alike and in about the same time; the known one still gets its code', async () => {
    const s = slowInstance();
    const known: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      const email = `${unique('rt-known')}@example.test`;
      await findOrCreateUser(email, s.auth);
      known.push(email);
    }
    const unknown = known.map(() => `${unique('rt-unknown')}@example.test`);
    // One request of each kind first, unmeasured, so neither pays for a cold path.
    const warm = `${unique('rt-warm')}@example.test`;
    await findOrCreateUser(warm, s.auth);
    await timedReset(s.router, warm);
    await timedReset(s.router, `${unique('rt-warm')}@example.test`);

    const knownMs: number[] = [];
    const unknownMs: number[] = [];
    for (let i = 0; i < known.length; i += 1) {
      const a = await timedReset(s.router, known[i] as string);
      const b = await timedReset(s.router, unknown[i] as string);
      expect([a.status, a.body]).toEqual([200, '{"success":true}']);
      expect([b.status, b.body]).toEqual([200, '{"success":true}']);
      knownMs.push(a.ms);
      unknownMs.push(b.ms);
    }
    expect(median(knownMs)).toBeLessThan(SLOW_MS);
    expect(Math.abs(median(knownMs) - median(unknownMs))).toBeLessThan(50);

    // Every known address receives its code once the slow delivery ends; no unknown one does.
    await vi.waitFor(
      () => {
        for (const email of known) {
          expect(s.sent.some((m) => m.email === email && m.kind === 'password')).toBe(true);
        }
      },
      { timeout: 5000, interval: 50 },
    );
    for (const email of known) {
      expect(s.sent.find((m) => m.email === email)?.code).toMatch(/^\d{6}$/);
    }
    expect(s.sent.filter((m) => unknown.includes(m.email))).toEqual([]);
  });

  it('through the app on a Node server the delivery begins only after the answer has been sent', async () => {
    const events: string[] = [];
    const auth = createAuth({
      builtMethods: ['password'],
      sendCode: async () => void events.push('delivery'),
      sendNotice: async () => {},
    });
    const app = createApp({ auth });
    const email = `${unique('rt-order')}@example.test`;
    await findOrCreateUser(email, auth);
    // The app behind a Node server as `serve` and the hosted function run it: the response is in
    // the app's `env`.
    const server = createServer(async (incoming, outgoing) => {
      outgoing.once('finish', () => events.push('sent'));
      const parts: Buffer[] = [];
      for await (const part of incoming) parts.push(part as Buffer);
      const req = post(appHost(), incoming.url?.replace('/api/auth', '') ?? '', {
        ...JSON.parse(Buffer.concat(parts).toString()),
      });
      req.headers.set('x-forwarded-for', '10.90.0.1');
      const res = await app.fetch(req, { incoming, outgoing });
      const body = await res.text();
      events.push('answered');
      // The delivery waits for the response, not for the handler: it has time to begin too early.
      await new Promise((resolve) => setTimeout(resolve, 50));
      outgoing.writeHead(res.status).end(body);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const status = await new Promise<number | undefined>((resolve, reject) => {
        const path = '/api/auth/email-otp/request-password-reset';
        const { port } = server.address() as AddressInfo;
        httpRequest({ host: '127.0.0.1', port, path, method: 'POST', agent: false }, (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode));
        })
          .on('error', reject)
          .end(JSON.stringify({ email }));
      });
      expect(status).toBe(200);
      await afterAnswerDone();
      expect(events).toEqual(['answered', 'sent', 'delivery']);
    } finally {
      server.close();
    }
  });

  it('a failed delivery changes no answer and is logged without the address', async () => {
    const s = slowInstance(true);
    const logged: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(' '));
    });
    const email = `${unique('rt-fail')}@example.test`;
    await findOrCreateUser(email, s.auth);
    const res = await timedReset(s.router, email);
    expect([res.status, res.body]).toEqual([200, '{"success":true}']);
    expect(res.ms).toBeLessThan(SLOW_MS);
    await vi.waitFor(() => expect(logged.join('\n')).toMatch(/\[auth\] password code not sent/), {
      timeout: 5000,
      interval: 50,
    });
    const line = logged.find((l) => l.includes('password code not sent')) ?? '';
    expect(line).not.toContain(email);
  });

  it('the sign-in code is still awaited: it goes to every address alike', async () => {
    const s = slowInstance();
    const email = `${unique('rt-signin')}@example.test`;
    const req = post(appHost(), '/email-otp/send-verification-otp', { email, type: 'sign-in' });
    req.headers.set('x-forwarded-for', '10.89.0.1');
    const started = performance.now();
    const res = await s.router.fetch(req);
    expect(res.status).toBe(200);
    expect(performance.now() - started).toBeGreaterThanOrEqual(SLOW_MS - 5);
    expect(s.sent.some((m) => m.email === email && m.kind === 'sign-in')).toBe(true);
  });
});
