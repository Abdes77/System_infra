// The request for a password code shows nothing of whether the address is known (THREAT_MODEL.md,
// SM-1): both run the same statements before the answer, whatever else is due begins only after
// the real listener has sent the answer, and the email is rendered once per process. Order and
// equality, never a duration. No database: the sign-in tables are a small fake of the keyed
// functions, so every statement is seen; signin-reset-timing.test.ts runs on the real ones.
import { createServer, request as httpRequest, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { closeConnections } from '@erp/db/testing';
import { getRequestListener, serve } from '@hono/node-server';
import { createElement } from 'react';
import { render, toPlainText } from 'react-email';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import { authRouter, createAuth } from '../../src/auth/index.ts';
import { platformAppHost } from '../../src/domain.ts';
import {
  CODE_PLACEHOLDER,
  PASSWORD_CODE_LOOKS,
  passwordCodeLook,
  passwordCodeMessage,
} from '../../src/emails/index.ts';
import { PasswordCodeEmail, passwordCodeSubject } from '../../src/emails/password-code.tsx';
import { post } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

type Row = Record<string, unknown>;

const fake = vi.hoisted(() => ({
  users: [] as Record<string, unknown>[],
  verifications: [] as Record<string, unknown>[],
  /** The statements sent, with their values. */
  sent: [] as { sql: string; values: unknown[] }[],
  tenant: (async () => null) as (host: string) => Promise<unknown>,
}));

vi.mock('@erp/db', async (original) => {
  const answer = (sql: string, values: readonly unknown[]): Row[] => {
    const name = /platform_api\.(\w+)/.exec(sql)?.[1];
    const rows = (list: Row[]) => list.map((r) => ({ r }));
    switch (name) {
      case 'auth_counter_hit':
        return [{ count: 1, expires_at: new Date(Date.now() + 60_000).toISOString() }];
      case 'auth_verification_delete_expired':
        return [{ v: 0 }];
      case 'auth_user_by_email':
        return rows(fake.users.filter((u) => u.email === values[0]));
      case 'auth_verification_insert': {
        const row = values[0] as Row;
        fake.verifications.push(row);
        return rows([row]);
      }
      case 'auth_verification_by_identifier':
        return rows(fake.verifications.filter((v) => v.identifier === values[0]));
      case 'auth_verification_get':
        return rows(fake.verifications.filter((v) => v.id === values[0]));
      case 'auth_verification_delete': {
        const ids = values[0] as unknown[];
        const gone = fake.verifications.filter((v) => ids.includes(v.id));
        fake.verifications = fake.verifications.filter((v) => !ids.includes(v.id));
        return rows(gone);
      }
      default:
        throw new Error(`the fake has no ${sql}`);
    }
  };
  const db = {
    async query(sql: string, values: readonly unknown[] = []) {
      fake.sent.push({ sql, values: [...values] });
      return answer(sql, values);
    },
    transaction: <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };
  return {
    ...(await original<typeof import('@erp/db')>()),
    authDb: () => db,
    resolveTenant: (host: string) => fake.tenant(host),
  };
});
vi.mock('react-email', async (original) => {
  const real = await original<typeof import('react-email')>();
  return { ...real, render: vi.fn(real.render) };
});

const PATH = '/email-otp/request-password-reset';
const KNOWN = 'known@example.test';
const UNKNOWN = 'nobody@example.test';
const host = platformAppHost('localhost');

beforeEach(() => {
  vi.stubEnv('SIGNIN_METHODS', 'password');
  const at = new Date().toISOString();
  const user = { id: '0190f200-0000-7000-8000-000000000001', email: KNOWN, name: 'Known' };
  fake.users = [{ ...user, email_verified: true, image: null, created_at: at, updated_at: at }];
  fake.verifications = [];
  fake.sent = [];
  fake.tenant = async () => null;
});
const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function instance(events: string[] = []) {
  const codes: { email: string; code: string; tenantId: string | null }[] = [];
  const auth = createAuth({
    sendCode: async (m) => {
      events.push('mail');
      codes.push(m);
    },
    sendNotice: async () => {},
  });
  return { auth, codes };
}

describe('a password code asked for a known and for an unknown address', () => {
  it('runs the same statements before the answer; the unused code is deleted after it', async () => {
    const { auth, codes } = instance();
    const router = authRouter(auth);
    /** The statements before the answer, the address and what is new in each request left out. */
    const before = async (email: string) => {
      fake.sent = [];
      const res = await router.fetch(post(host, PATH, { email }));
      const sent = fake.sent.map(({ sql, values }) => ({
        sql,
        values: JSON.stringify(values)
          .replaceAll(email, '<address>')
          .replace(/"(id|value|created_at|updated_at|expires_at)":"[^"]*"/g, '"$1":"<new>"'),
      }));
      return { status: res.status, body: await res.text(), sent };
    };
    // The first request of a process also sweeps the expired codes (once a minute).
    await before('first@example.test');
    await afterAnswerDone();

    const unknown = await before(UNKNOWN);
    expect(fake.verifications.map((v) => v.identifier)).toEqual([`forget-password-otp-${UNKNOWN}`]);
    await afterAnswerDone();
    expect(fake.verifications).toEqual([]);

    const known = await before(KNOWN);
    await afterAnswerDone();
    expect(fake.verifications.map((v) => v.identifier)).toEqual([`forget-password-otp-${KNOWN}`]);

    expect(known).toEqual(unknown);
    expect([known.status, known.body]).toEqual([200, '{"success":true}']);
    expect(known.sent.filter((s) => s.sql.includes('auth_verification_insert'))).toHaveLength(1);
    expect(known.sent.some((s) => s.sql.includes('delete'))).toBe(false);
    expect(codes.map((c) => c.email)).toEqual([KNOWN]);
  });

  it('a failed look-up of the tenant is logged once, scrubbed, and does not hold the mail back', async () => {
    const { auth, codes } = instance();
    fake.tenant = async () => {
      throw new Error(`no route for ${KNOWN}`);
    };
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await auth.handler(post('acme.ws.localhost', PATH, { email: KNOWN }));
    expect(res.status).toBe(200);
    expect(logged).not.toHaveBeenCalled();
    await afterAnswerDone();
    expect(codes).toMatchObject([{ email: KNOWN, tenantId: null }]);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0]?.[0]).toMatch(/^\[auth\] password code: tenant not looked up: /);
    expect(logged.mock.calls[0]?.[0]).not.toContain(KNOWN);
  });
});

describe('a wrong password code given for a known and for an unknown address', () => {
  const RESET = '/email-otp/reset-password';

  it('is refused in the same way over every try, and once the code has expired', async () => {
    const { auth, codes } = instance();
    const router = authRouter(auth);
    const answer = async (email: string) => {
      const res = await router.fetch(
        post(host, RESET, { email, otp: '000000', password: 'a long enough new password' }),
      );
      return JSON.stringify([res.status, await res.text(), [...res.headers].sort()]);
    };
    const stored = () => fake.verifications.filter((v) => String(v.identifier).endsWith(KNOWN));
    for (const email of [KNOWN, UNKNOWN]) await router.fetch(post(host, PATH, { email }));
    await afterAnswerDone();
    expect(stored()).toHaveLength(1);
    expect(codes[0]?.code).not.toBe('000000');

    // Three tries, the fourth that spends the code, and one after it.
    const known: string[] = [];
    const unknown: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      known.push(await answer(KNOWN));
      unknown.push(await answer(UNKNOWN));
    }
    expect(stored()).toEqual([]);
    expect(known).toEqual(unknown);
    expect(new Set(unknown).size).toBe(1);
    expect(unknown[0]).toMatch(/^\[400,.*INVALID_OTP/);

    await router.fetch(post(host, PATH, { email: KNOWN }));
    await afterAnswerDone();
    for (const row of stored()) row.expires_at = new Date(Date.now() - 1000).toISOString();
    expect(await answer(KNOWN)).toBe(unknown[0]);
  });
});

describe('through the listener of the product', () => {
  type Fetch = Parameters<typeof getRequestListener>[0];
  const kinds: [string, (fetch: Fetch) => Server][] = [
    ['hosted function', (fetch) => createServer(getRequestListener(fetch)).listen(0, '127.0.0.1')],
    ['server', (fetch) => serve({ fetch, port: 0, hostname: '127.0.0.1' }) as Server],
  ];
  // `getRequestListener(app.fetch)` and `serve({ fetch: app.fetch })`, as apps/client/server runs
  // them. A listener that no longer gives the app its response starts the work too early here.
  it.each(kinds)('%s: the work begins only after the answer has been sent', async (_, listen) => {
    for (const [email, work] of [
      [KNOWN, 'mail'],
      [UNKNOWN, 'deleted'],
    ] as const) {
      const events: string[] = [];
      const app = createApp({ auth: instance(events).auth });
      const server = listen(async (request, env) => {
        const response = await app.fetch(request, env);
        events.push('answered');
        // Time enough for work that waits for the handler only.
        await new Promise((resolve) => setTimeout(resolve, 30));
        if (fake.sent.some((s) => s.sql.includes('auth_verification_delete('))) {
          events.push('deleted too early');
        }
        return response;
      });
      servers.push(server);
      server.prependListener('request', (_req, res: ServerResponse) => {
        res.once('finish', () => events.push('sent'));
      });
      if (!server.listening) await new Promise((resolve) => server.once('listening', resolve));
      const { port } = server.address() as AddressInfo;
      const headers = { host, origin: `http://${host}`, 'content-type': 'application/json' };
      const status = await new Promise((resolve, reject) => {
        const path = `/api/auth${PATH}`;
        httpRequest({ host: '127.0.0.1', port, path, method: 'POST', headers }, (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode));
        })
          .on('error', reject)
          .end(JSON.stringify({ email }));
      });
      expect(status).toBe(200);
      await afterAnswerDone();
      if (fake.verifications.every((v) => v.identifier !== `forget-password-otp-${email}`)) {
        events.push('deleted');
      }
      expect(events).toEqual(['answered', 'sent', work]);
    }
  });
});

describe('the email of a password code', () => {
  const PRIVATE = /[\uE000-\uF8FF]/;

  it('is rendered once, when the instance is built, and equals a fresh rendering with the code', async () => {
    const rendered = vi.mocked(render);
    rendered.mockClear();
    createAuth({ sendNotice: async () => {} });
    expect(rendered).toHaveBeenCalledTimes(1);
    for (const code of ['305117', '000000']) {
      const mail = await passwordCodeMessage(KNOWN, { code, minutes: 10 });
      expect(rendered).toHaveBeenCalledTimes(1);
      const { render: fresh } = await vi.importActual<typeof import('react-email')>('react-email');
      const html = await fresh(createElement(PasswordCodeEmail, { code, minutes: 10 }));
      expect(mail).toEqual({
        to: KNOWN,
        subject: passwordCodeSubject(code),
        html,
        text: toPlainText(html),
      });
      expect(JSON.stringify(mail)).not.toMatch(PRIVATE);
    }
  });

  it('keeps no code, only the placeholder, and refuses anything that is no code', async () => {
    await passwordCodeMessage(KNOWN, { code: '918273', minutes: 10 });
    const kept = await passwordCodeLook({ minutes: 10 });
    for (const part of [kept.html, kept.text]) {
      expect(part).toContain(CODE_PLACEHOLDER);
      expect(part).not.toContain('918273');
      expect(part.replaceAll(CODE_PLACEHOLDER, '')).not.toMatch(PRIVATE);
    }
    for (const code of [CODE_PLACEHOLDER, '', '12345', '<b>1</b>']) {
      await expect(passwordCodeMessage(KNOWN, { code, minutes: 10 })).rejects.toThrow(/six-digit/);
    }
  });

  it('keeps each look apart and no more than the bound', async () => {
    const rendered = vi.mocked(render);
    const first = await passwordCodeLook({ minutes: 100 });
    expect(first.text).toContain('100 minutes');
    for (let i = 1; i <= PASSWORD_CODE_LOOKS; i += 1) {
      expect((await passwordCodeLook({ minutes: 100 + i })).text).toContain(`${100 + i} minutes`);
    }
    rendered.mockClear();
    await passwordCodeLook({ minutes: 100 + PASSWORD_CODE_LOOKS });
    expect(rendered).not.toHaveBeenCalled();
    await passwordCodeLook({ minutes: 100 });
    expect(rendered).toHaveBeenCalledTimes(1);
  });
});
