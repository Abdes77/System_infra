// Review C, findings C-1 and C-2 (autobuild/reviews/chain-f/C-sign-in.md): the limits per client
// address count the client behind proxies that append to `x-forwarded-for`, never an entry the
// client wrote, and a request without a usable address meets a limit too; a request that mails no
// code uses up none of a person's codes. Client addresses are fresh and of this file alone
// (`clientAddresses`), so counts left by another file do not interfere, nor in practice those of
// another run.

import { authDb } from '@erp/db';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keyUuid } from '../../src/auth/adapter.ts';
import { AUTH_BASE_PATH, authRouter, createAuth, findOrCreateUser } from '../../src/auth/index.ts';
import { instanceOf } from '../../src/auth/instance.ts';
import {
  CLIENT_ADDRESS_HEADER,
  rateLimitStorage,
  signInWithoutAddress,
} from '../../src/auth/rate-limit.ts';
import { addressKey } from '../../src/middleware/route-limiter.ts';
import { countedAddress } from '../../src/network.ts';
import { routes } from '../../src/routes/index.ts';
import { testApp } from '../../src/testing.ts';
import { sql, unique } from '../auth/support.ts';
import { clientAddresses } from '../support/client-address.ts';

const appHost = `app.${process.env.APP_DOMAIN ?? 'erp.test'}`;
const fresh = clientAddresses('C-1');
const octet = (): number => Math.floor(Math.random() * 254) + 1;
const newEmail = (prefix: string) => `${unique(prefix)}@example.test`;
const SEND = '/email-otp/send-verification-otp';

const mailed: string[] = [];
const router = () =>
  authRouter(
    createAuth({
      sendCode: async ({ email }) => {
        mailed.push(email);
      },
    }),
  );

function post(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`https://${appHost}${AUTH_BASE_PATH}${path}`, {
    method: 'POST',
    headers: { origin: `https://${appHost}`, 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

/** The statuses of `times` requests one after the other. */
async function statuses(times: number, request: (i: number) => Request): Promise<number[]> {
  const over = router();
  const out: number[] = [];
  for (let i = 0; i < times; i += 1) out.push((await over.fetch(request(i))).status);
  return out;
}

beforeEach(() => {
  mailed.length = 0;
  vi.stubEnv('TRUSTED_PROXY_HOPS', '');
  vi.stubEnv('CLIENT_IP_HEADER', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('C-1: the limits per client address behind proxies that append', () => {
  it('counts the entry the proxy wrote, whatever the client writes to its left', async () => {
    const client = fresh();
    const got = await statuses(7, () =>
      post(
        SEND,
        { email: newEmail('c1send'), type: 'sign-in' },
        { 'x-forwarded-for': `${fresh()}, ${client}` },
      ),
    );
    expect(got).toEqual([200, 200, 200, 200, 200, 429, 429]);
    expect(mailed).toHaveLength(5);
  });

  it('the hop count is the setting: two proxies that append, the client is second from the right', async () => {
    vi.stubEnv('TRUSTED_PROXY_HOPS', '2');
    const cdn = fresh();
    const chain = (client: string) => ({ 'x-forwarded-for': `${fresh()}, ${client}, ${cdn}` });
    const one = fresh();
    const send = (client: string) =>
      post(SEND, { email: newEmail('c1hops'), type: 'sign-in' }, chain(client));
    expect(await statuses(6, () => send(one))).toEqual([200, 200, 200, 200, 200, 429]);
    // Another client behind the same CDN has a count of its own.
    expect(await statuses(1, () => send(fresh()))).toEqual([200]);
  });

  it('the 11th try of a code from one client answers 429', async () => {
    const client = fresh();
    const got = await statuses(11, () =>
      post(
        '/sign-in/email-otp',
        { email: newEmail('c1try'), otp: '000000' },
        { 'x-forwarded-for': `${fresh()}, ${client}` },
      ),
    );
    expect(got.slice(0, 10)).not.toContain(429);
    expect(got[10]).toBe(429);
  });

  it('a header the client sends under the name of ours changes nothing', async () => {
    const client = fresh();
    const got = await statuses(6, () =>
      post(
        SEND,
        { email: newEmail('c1name'), type: 'sign-in' },
        {
          'x-forwarded-for': client,
          [CLIENT_ADDRESS_HEADER]: fresh(),
          'x-real-ip': fresh(),
          forwarded: `for=${fresh()}`,
        },
      ),
    );
    expect(got).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it('a request without a usable address is counted in one bucket, per client and per address asked', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    // The bucket is shared by the whole database: the count starts anew.
    await sql('delete from auth.verification where id = $1::uuid', [
      keyUuid(`rate-limit:no-trusted-ip|${SEND}`),
    ]);
    const without: Record<string, string>[] = [
      {},
      { 'x-forwarded-for': 'unknown' },
      { 'x-forwarded-for': ', ,' },
      { 'x-real-ip': fresh(), [CLIENT_ADDRESS_HEADER]: fresh() },
      { 'x-forwarded-for': 'not an address, at all' },
      {},
    ];
    const got = await statuses(6, (i) =>
      post(SEND, { email: newEmail('c1none'), type: 'sign-in' }, without[i]),
    );
    // The deployment says so: its readiness while the count runs, and the log.
    const said = await signInWithoutAddress(authDb());
    vi.stubEnv('CRON_SECRET', 'c1-readiness-token');
    const ready = await testApp({ routes }).fetch(
      new Request(`https://${appHost}/api/health/ready`, {
        headers: { authorization: 'Bearer c1-readiness-token' },
      }),
    );
    const { codes } = (await ready.json()) as { codes: string[] };
    await sql('delete from auth.verification where id = $1::uuid', [
      keyUuid(`rate-limit:no-trusted-ip|${SEND}`),
    ]);
    expect(got).toEqual([200, 200, 200, 200, 200, 429]);
    expect(said).toBe(true);
    expect([ready.status, codes]).toEqual([
      503,
      expect.arrayContaining(['client-address-missing']),
    ]);
  });

  it('readiness hears of a count of requests without an address, only while it runs and only when hosted', async () => {
    const minute = (n: number) => new Date(Date.now() + n * 60_000).toISOString();
    let row: { expires_at: string } | undefined;
    const ids: unknown[] = [];
    const db = {
      query: async (_text: string, params?: readonly unknown[]) => {
        ids.push(params?.[0]);
        return (row ? [row] : []) as never;
      },
    };
    row = { expires_at: minute(1) };
    expect(await signInWithoutAddress(db)).toBeNull();
    expect(ids).toEqual([]);
    vi.stubEnv('NODE_ENV', 'production');
    expect(await signInWithoutAddress(db)).toBe(true);
    row = { expires_at: minute(-1) };
    expect(await signInWithoutAddress(db)).toBe(false);
    row = undefined;
    ids.length = 0;
    expect(await signInWithoutAddress(db)).toBe(false);
    const paths = [
      SEND,
      '/email-otp/request-password-reset',
      '/sign-in/email-otp',
      '/sign-in/email',
    ];
    expect(ids).toEqual(paths.map((path) => keyUuid(`rate-limit:no-trusted-ip|${path}`)));
  });

  it('a hosted request counted without an address is said in the log, once a minute, without its key', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 3_600_000 });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const answer = async () => [{ count: 1, expires_at: new Date() }] as never;
    const storage = rateLimitStorage('staff', { query: answer });
    const ask = (key: string) => storage.consume(key, { window: 60, max: 1 });
    try {
      await ask('198.18.0.1|/sign-in/email-otp');
      expect(error).not.toHaveBeenCalled();
      for (let i = 0; i < 3; i++) await ask('no-trusted-ip|/sign-in/email-otp');
      expect(error).toHaveBeenCalledTimes(1);
      expect(error.mock.calls[0]?.[0]).toMatch(
        /^\[auth\] client_address_missing: staff \/sign-in\/email-otp: /,
      );
      vi.setSystemTime(Date.now() + 61_000);
      await ask('no-trusted-ip|/get-session');
      expect(error).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
      error.mockRestore();
    }
  });

  it('one address asked for codes without a client address is counted too', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('CLIENT_IP_HEADER', 'cf-connecting-ip');
    const email = newEmail('c1edge');
    const got = await statuses(6, () =>
      post(SEND, { email, type: 'sign-in' }, { 'cf-connecting-ip': fresh() }),
    );
    expect(got).toEqual([200, 200, 200, 200, 200, 429]);
    expect(mailed).toEqual(Array(5).fill(email));
  });

  it('one IPv6 client has one count, whichever address of its /64 it uses', async () => {
    const net = `2001:db8:${octet().toString(16)}:${octet().toString(16)}`;
    const got = await statuses(6, (i) =>
      post(
        SEND,
        { email: newEmail('c1six'), type: 'sign-in' },
        { 'x-forwarded-for': `${net}::${i + 1}` },
      ),
    );
    expect(got).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it('the storage exempts a missing address in a local run only, and nothing else', async () => {
    const asked: unknown[] = [];
    const storage = rateLimitStorage('auth', {
      query: async (_text: string, params?: readonly unknown[]) => {
        asked.push(params?.[0]);
        return [{ count: 1, expires_at: new Date() }] as never;
      },
    });
    const both = async () => {
      asked.length = 0;
      for (const key of ['127.0.0.1|/x', 'no-trusted-ip|/x']) {
        await storage.consume(key, { window: 60, max: 1 });
      }
      return [...asked];
    };
    expect(await both()).toEqual([]);
    const counted = ['no-trusted-ip|/x', 'no-trusted-ip|/x'];
    vi.stubEnv('NODE_ENV', 'production');
    expect(await both()).toEqual(counted);
    // A host that names no environment is no local run, unless it serves localhost.
    vi.stubEnv('NODE_ENV', '');
    vi.stubEnv('APP_DOMAIN', 'erp.example');
    expect(await both()).toEqual(counted);
    vi.stubEnv('APP_DOMAIN', 'localhost:3001');
    expect(await both()).toEqual([]);
    vi.stubEnv('APP_ENV', 'production');
    expect(await both()).toEqual(counted);
    // Nor is a reachable host one that calls itself a test, or that names no domain.
    vi.stubEnv('APP_ENV', 'staging');
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('APP_DOMAIN', 'erp.example');
    expect(await both()).toEqual(counted);
    vi.stubEnv('NODE_ENV', '');
    vi.stubEnv('APP_DOMAIN', '');
    expect(await both()).toEqual(counted);
  });

  // The 26 header cases the review of track TUI08 ran against its `clientAddressHash`
  // (autobuild/handoff/reviews/tui08-signin/addr-cases.mts.txt), with the answers of that function
  // (an IPv6 address by its /64) except where a comment says otherwise.
  const edge = { CLIENT_IP_HEADER: 'cf-connecting-ip' };
  const hops = (count: string) => ({ TRUSTED_PROXY_HOPS: count });
  const xff = (value: string) => ({ 'x-forwarded-for': value });
  const twoLines = new Headers(xff('1.2.3.4'));
  twoLines.append('x-forwarded-for', '203.0.113.7');
  it.each<[string, HeadersInit, Record<string, string>, string | null]>([
    ['no header at all', {}, {}, null],
    ['one entry', xff('203.0.113.7'), {}, '203.0.113.7'],
    ['the caller wrote 1.2.3.4', xff('1.2.3.4, 203.0.113.7'), {}, '203.0.113.7'],
    ['the caller wrote 9.9.9.9', xff('9.9.9.9, 203.0.113.7'), {}, '203.0.113.7'],
    ['three entries, hops 2', xff('1.2.3.4, 203.0.113.7, 10.0.0.1'), hops('2'), '203.0.113.7'],
    ['one entry, hops 2', xff('1.2.3.4'), hops('2'), '1.2.3.4'],
    ['hops out of range', xff('1.2.3.4, 203.0.113.7'), hops('9'), '203.0.113.7'],
    // TUI08 takes `x-real-ip` here; its review asks for none, because the caller chooses it.
    ['x-real-ip alone', { 'x-real-ip': '1.2.3.4' }, {}, null],
    ['another x-real-ip alone', { 'x-real-ip': '9.9.9.9' }, {}, null],
    ['blank entries and x-real-ip', { ...xff(', ,'), 'x-real-ip': '9.9.9.9' }, {}, null],
    ['a trailing blank', xff('203.0.113.7, '), {}, '203.0.113.7'],
    ['edge header named, not sent', xff('1.2.3.4, 203.0.113.7'), edge, '203.0.113.7'],
    [
      'edge header named and sent',
      { 'cf-connecting-ip': '198.51.100.2', ...xff('1.2.3.4') },
      edge,
      '198.51.100.2',
    ],
    ['IPv6', xff('2001:db8:1:2::5'), {}, '2001:db8:1:2::/64'],
    ['IPv6, same /64', xff('2001:DB8:1:2:ffff::9'), {}, '2001:db8:1:2::/64'],
    ['IPv6, other /64', xff('2001:db8:1:3::5'), {}, '2001:db8:1:3::/64'],
    ['IPv6 with a zone', xff('[2001:db8:1:2::5%eth0]'), {}, '2001:db8:1:2::/64'],
    ['IPv4-mapped', xff('::ffff:203.0.113.7'), {}, '203.0.113.7'],
    ['IPv4-mapped, hexadecimal', xff('::ffff:cb00:7107'), {}, '203.0.113.7'],
    // TUI08 counts by address and port, so every connection would have a count of its own.
    ['IPv4 with a port', xff('203.0.113.7:4711'), {}, '203.0.113.7'],
    // TUI08 counts these three by their text; here they share the count of no address.
    ['IPv4 with leading zeros', xff('203.0.113.007'), {}, null],
    ['the word unknown', xff('unknown'), {}, null],
    ['200 characters', xff('a'.repeat(200)), {}, null],
    ['spaces around', xff('  203.0.113.7  '), {}, '203.0.113.7'],
    ['one entry again', xff('1.2.3.4'), {}, '1.2.3.4'],
    ['two header lines', twoLines, {}, '203.0.113.7'],
  ])('countedAddress: %s', (_name, headers, env, expected) => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    const address = countedAddress({ headers: new Headers(headers) });
    expect(address === null ? null : addressKey(address)).toBe(expected);
  });

  it('countedAddress: a list in the edge header proves nothing; the forwarding chain counts', () => {
    vi.stubEnv('CLIENT_IP_HEADER', 'cf-connecting-ip');
    const headers = { 'cf-connecting-ip': '6.6.6.6, 192.0.2.44' };
    expect(countedAddress({ headers: new Headers(headers) })).toBeNull();
    expect(countedAddress({ headers: new Headers({ ...headers, ...xff('192.0.2.9') }) })).toBe(
      '192.0.2.9',
    );
  });

  it('the session row keeps the client address behind the proxies', async () => {
    const codes: string[] = [];
    const auth = createAuth({
      sendCode: async ({ code }) => {
        codes.push(code);
      },
    });
    const over = authRouter(auth);
    const client = fresh();
    const headers = { 'x-forwarded-for': `6.6.6.6, ${client}` };
    const email = newEmail('c1row');
    const userId = await findOrCreateUser(email, auth);
    await over.fetch(post(SEND, { email, type: 'sign-in' }, headers));
    const res = await over.fetch(post('/sign-in/email-otp', { email, otp: codes[0] }, headers));
    expect(res.status).toBe(200);
    expect(
      await sql('select ip_address from auth.session where user_id = $1::uuid', [userId]),
    ).toEqual([{ ip_address: client }]);
  });
});

describe('C-2: a request that mails nothing uses up none of a person’s codes', () => {
  const silent: [string, (email: string) => unknown][] = [
    ['type email-verification', (email) => ({ email, type: 'email-verification' })],
    ['type forget-password at the code route', (email) => ({ email, type: 'forget-password' })],
    ['type change-email', (email) => ({ email, type: 'change-email' })],
    ['an unknown type', (email) => ({ email, type: 'x' })],
    ['no type', (email) => ({ email })],
    ['an address the library refuses', (email) => ({ email: ` ${email} `, type: 'sign-in' })],
  ];

  it.each(silent)('%s', async (_name, body) => {
    const email = newEmail('c2');
    await findOrCreateUser(email);
    const got = await statuses(6, () => post(SEND, body(email), { 'x-forwarded-for': fresh() }));
    expect(got).not.toContain(429);
    expect(mailed).toEqual([]);
    // The person asks from their own address: every one of the five is still theirs.
    const own = await statuses(6, () =>
      post(SEND, { email, type: 'sign-in' }, { 'x-forwarded-for': fresh() }),
    );
    expect(own).toEqual([200, 200, 200, 200, 200, 429]);
    expect(mailed).toEqual(Array(5).fill(email));
  });

  it('refused by the library as a navigation from another site', async () => {
    const from = {
      origin: '',
      'sec-fetch-site': 'cross-site',
      'sec-fetch-mode': 'navigate',
    };
    const auth = createAuth({
      sendCode: async ({ email }) => {
        mailed.push(email);
      },
    });
    // The library leaves this check out in a software test; a deployment has it.
    const context = (await instanceOf(auth).$context) as unknown as { skipOriginCheck: boolean };
    context.skipOriginCheck = false;
    const over = authRouter(auth);
    const email = newEmail('c2from');
    const send = async (headers: Record<string, string>) => {
      const request = post(SEND, { email, type: 'sign-in' }, { 'x-forwarded-for': fresh() });
      for (const [name, value] of Object.entries(headers)) {
        if (value === '') request.headers.delete(name);
        else request.headers.set(name, value);
      }
      return (await over.fetch(request)).status;
    };
    for (let i = 0; i < 6; i += 1) expect(await send(from)).toBe(403);
    expect(mailed).toEqual([]);
    for (let i = 0; i < 5; i += 1) expect(await send({})).toBe(200);
    expect(await send({})).toBe(429);
    expect(mailed).toHaveLength(5);
  });

  it('stores no code either, so a password code on its way to the person stays good', async () => {
    const email = newEmail('c2store');
    await findOrCreateUser(email);
    for (const type of ['email-verification', 'forget-password']) {
      const [status] = await statuses(1, () =>
        post(SEND, { email, type }, { 'x-forwarded-for': fresh() }),
      );
      expect(status).toBe(200);
    }
    expect(
      await sql('select identifier from auth.verification where identifier like $1', [
        `%-otp-${email}`,
      ]),
    ).toEqual([]);
  });
});
