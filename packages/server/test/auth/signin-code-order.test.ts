// Two statements of the client instance's code route (written by the independent reviewer of chain F
// repairs 3): a sign-in code is mailed although the tenant of the host cannot be looked up, and the
// expired codes are swept before the code is counted, so a failed sweep counts nothing against the
// address and mails nothing. The database is the fake of signin-reset-order.test.ts.
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_BASE_PATH, createAuth } from '../../src/auth/index.ts';
import { platformAppHost } from '../../src/domain.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

type Row = Record<string, unknown>;

const fake = vi.hoisted(() => ({
  verifications: [] as Record<string, unknown>[],
  sent: [] as { sql: string; values: unknown[] }[],
  tenant: (async () => null) as (host: string) => Promise<unknown>,
  sweepFails: false,
}));

vi.mock('@erp/db', async (original) => {
  const answer = (sql: string, values: readonly unknown[]): Row[] => {
    const name = /platform_api\.(\w+)/.exec(sql)?.[1];
    const rows = (list: Row[]) => list.map((r) => ({ r }));
    switch (name) {
      case 'auth_counter_hit':
        return [{ count: 1, expires_at: new Date(Date.now() + 60_000).toISOString() }];
      case 'auth_verification_delete_expired':
        if (fake.sweepFails) throw new Error('the sweep failed');
        return [{ v: 0 }];
      case 'auth_user_by_email':
        return [];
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
        fake.verifications = fake.verifications.filter((v) => !ids.includes(v.id));
        return [];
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

const SEND = '/email-otp/send-verification-otp';
const EMAIL = 'person@example.test';
const appHost = platformAppHost('localhost');

/** A code request as the edge forwards it: with a client address, so the address asked is counted. */
const ask = (host: string) =>
  new Request(`https://${host}${AUTH_BASE_PATH}${SEND}`, {
    method: 'POST',
    headers: {
      origin: `https://${host}`,
      'content-type': 'application/json',
      'x-forwarded-for': '198.18.77.77',
    },
    body: JSON.stringify({ email: EMAIL, type: 'sign-in' }),
  });

function instance() {
  const codes: { email: string; tenantId: string | null }[] = [];
  const auth = createAuth({
    sendCode: async (m) => void codes.push(m),
    sendNotice: async () => {},
  });
  return { auth, codes };
}

beforeEach(() => {
  fake.verifications = [];
  fake.sent = [];
  fake.tenant = async () => null;
  fake.sweepFails = false;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('the sign-in code of the client instance', () => {
  it('is mailed although the tenant of the host cannot be looked up', async () => {
    const { auth, codes } = instance();
    fake.tenant = async () => {
      throw new Error(`no route for ${EMAIL}`);
    };
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await auth.handler(ask('acme.ws.localhost'));
    expect(res.status).toBe(200);
    expect(codes).toMatchObject([{ email: EMAIL, tenantId: null }]);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0]?.[0]).toMatch(/^\[auth\] sign-in code: tenant not looked up: /);
    expect(logged.mock.calls[0]?.[0]).not.toContain(EMAIL);
  });

  it('sweeps before it counts: a failed sweep uses up none of the codes and mails nothing', async () => {
    // The sweep runs once a minute per process: each request here is its own minute.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 10 * 60_000 });
    const { auth, codes } = instance();
    const names = () =>
      fake.sent.map(({ sql, values }) =>
        sql.includes('auth_counter_hit')
          ? `count ${String(values[0]).split(':')[0]}`
          : (/platform_api\.(\w+)/.exec(sql)?.[1] ?? sql),
      );
    expect((await auth.handler(ask(appHost))).status).toBe(200);
    const order = names();
    expect(order).toContain('auth_verification_delete_expired');
    expect(order).toContain('count otp-email');
    expect(order.indexOf('auth_verification_delete_expired')).toBeLessThan(
      order.indexOf('count otp-email'),
    );
    expect(codes).toHaveLength(1);

    vi.setSystemTime(Date.now() + 2 * 60_000);
    fake.sweepFails = true;
    fake.sent = [];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const status = await auth.handler(ask(appHost)).then(
      (res) => res.status,
      () => 500,
    );
    expect(status).toBe(500);
    expect(names()).not.toContain('count otp-email');
    expect(names()).not.toContain('auth_verification_insert');
    expect(codes).toHaveLength(1);
  });
});
