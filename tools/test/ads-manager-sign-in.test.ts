// tools/ads/manager-sign-in.mjs (autobuild/SPEC.md Q41.412): whole runs against the fake vendor of
// each platform and the staff API with a real staff sign-in (email code, authenticator code). No
// request leaves the machine. After every run its output is searched for every form of the code, the
// tokens, the client secret and the staff session (packages/server/test/connectors/needles.ts); the
// run in a process of its own also searches the process list and all files of its home.
import { fork, spawnSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { connect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { withConn } from '../../packages/db/src/testing.ts';
import { withManagerRows } from '../../packages/db/test/ads-managers-lock.ts';
import { startTestServer } from '../../packages/egress/src/testing.ts';
import {
  type AdsKey,
  adsConnector,
  startAdsVendor,
} from '../../packages/server/test/connectors/ads-fake.ts';
import { formsOf, foundIn } from '../../packages/server/test/connectors/needles.ts';
import type { FakeVendor } from '../../packages/server/test/connectors/oauth-fake.ts';
import { totpCode } from '../../packages/server-admin/src/auth/totp.ts';
import {
  ADMIN_TEST_HOST,
  createStaffUser,
  type StaffTestUser,
  staffApp,
  staffCode,
} from '../../packages/server-admin/src/testing.ts';
import {
  CALLBACK_WAIT_MS,
  LOOPBACK_PORT,
  main,
  openLoopback,
  stopSignal,
  terminalPrompt,
} from '../ads/manager-sign-in.mjs';

const root = resolve(__dirname, '../..');
const tool = join(root, 'tools/ads/manager-sign-in.mjs');
const jose = createRequire(join(root, 'packages/server-admin/package.json'))('jose');
const ADMIN = `https://${ADMIN_TEST_HOST}`;
const APP_CALLBACK = 'https://app.erp.test/api/connections/oauth/callback';
/** What a text of either side would show if the tool printed it. */
const MARK = 'zqTADHS10MarkedText';

/** Written from docs/research/advertising-sign-in.md, not from the tool. */
const PLATFORMS = {
  google: { redirect: `http://127.0.0.1:${LOOPBACK_PORT}/callback`, paste: false, endless: false },
  meta: { redirect: APP_CALLBACK, paste: true, endless: true },
  microsoft: {
    redirect: `http://localhost:${LOOPBACK_PORT}/callback`,
    paste: false,
    endless: false,
  },
  tiktok: { redirect: APP_CALLBACK, paste: true, endless: true },
  linkedin: { redirect: APP_CALLBACK, paste: true, endless: false },
} as const;
type Platform = keyof typeof PLATFORMS;
const names = Object.keys(PLATFORMS) as Platform[];

const encoded = (jwk: unknown) => Buffer.from(JSON.stringify(jwk)).toString('base64url');
const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });

const vendors = {} as Record<Platform, FakeVendor>;
let release: (() => Promise<void>) | undefined;
beforeAll(async () => {
  release = await withManagerRows();
  for (const name of names) {
    const def = adsConnector(`${name}_ads` as AdsKey);
    vendors[name] = await startAdsVendor(def, PLATFORMS[name].redirect);
  }
}, 120_000);
afterAll(async () => {
  try {
    await Promise.all(Object.values(vendors).map((v) => v.close()));
  } finally {
    await release?.();
  }
});
beforeEach(async () => {
  vi.stubEnv('ADS_MANAGER_PUBLIC_KEY', encoded(pair.publicKey.export({ format: 'jwk' })));
  await withConn('migrator', 'platform', (c) => c.query('delete from platform.ads_managers'));
  for (const name of names) {
    vendors[name].reset();
    if (PLATFORMS[name].endless) vendors[name].mode.expiresIn = null;
  }
  vendors.linkedin.mode.tokenType = null;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

/** The stored hand-over, opened as the client side does; undefined when nothing is stored. */
async function stored(platform: Platform) {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query<{ external_id: string; billing_id: string | null; inbox: string; set_by: string }>(
      'select external_id, billing_id, inbox, set_by::text from platform.ads_managers where platform = $1',
      [platform],
    ),
  );
  if (row === undefined) return undefined;
  const { plaintext } = await jose.compactDecrypt(row.inbox, pair.privateKey);
  return { ...row, credential: new TextDecoder().decode(plaintext) };
}

const envOf = (platform: Platform): Record<string, string> => {
  const { clientIdEnv, clientSecretEnv } = adsConnector(`${platform}_ads` as AdsKey)
    .oauth as NonNullable<ReturnType<typeof adsConnector>['oauth']>;
  return {
    [clientIdEnv]: vendors[platform].clientId,
    [clientSecretEnv]: vendors[platform].clientSecret,
    ADS_META_CONFIG_ID: '1234567890',
    APP_DOMAIN: 'erp.test',
  };
};
const argsOf = (platform: string, ...more: string[]) => [
  platform,
  '--external-id',
  'acc-1',
  '--admin',
  ADMIN,
  ...more,
];

/** The platform's page: takes the printed address and answers where the browser goes. */
function browser(platform: Platform, address: string, codes: string[] = []) {
  const params = new URL(address).searchParams;
  const redirect = params.get('redirect_uri') ?? '';
  const code = vendors[platform].issueCode(params.get('code_challenge') ?? '', redirect);
  codes.push(code);
  const back = new URL(redirect);
  // TikTok sends another value as `code` beside its `auth_code`.
  if (platform === 'tiktok') back.searchParams.set('auth_code', code);
  back.searchParams.set('code', platform === 'tiktok' ? 'not-this-one' : code);
  back.searchParams.set('state', params.get('state') ?? '');
  return back;
}

interface RunOptions {
  user?: StaffTestUser;
  args?: string[];
  env?: Record<string, string>;
  /** What the browser does with the address; default: the sign-in that works. */
  visit?: (back: URL, open: (url: URL) => Promise<number>) => unknown;
  /** What is pasted; default: the address the browser ended on. */
  paste?: (back: URL | undefined) => string;
  otp?: string;
  totp?: string;
  /** Changes an answer on its way to the tool. */
  answer?: (url: URL, res: Response) => Response | Promise<Response>;
  deps?: Record<string, unknown>;
}

const staff = staffApp();
/** The port the loopback server of the present run really has. */
let loopbackPort = 0;
/** Follows a run until its end. */
async function run(platform: Platform, options: RunOptions = {}) {
  const user = options.user ?? (await createStaffUser('owner'));
  const vendor = vendors[platform];
  const out: string[] = [];
  const err: string[] = [];
  const asked: string[] = [];
  const codes: string[] = [];
  const sent: { url: URL; init: RequestInit }[] = [];
  const visits: unknown[] = [];
  let listening = false;
  /** The site gave the tool a cookie: there is something to sign out of. */
  let signedIn = false;
  let back: URL | undefined;

  const open = async (url: URL) => {
    const local = `http://127.0.0.1:${loopbackPort}${url.pathname}${url.search}`;
    const res = await fetch(local);
    const text = await res.text();
    // The page shows no value.
    for (const value of url.searchParams.values()) expect(text).not.toContain(value);
    return res.status;
  };
  const status = await main(options.args ?? argsOf(platform), {
    env: options.env ?? envOf(platform),
    err: (line: string) => err.push(line),
    out: (line: string) => {
      out.push(line);
      const address = /\nhttps:\/\/\S+$/.exec(line)?.[0].trim();
      if (address === undefined) return;
      back = browser(platform, address, codes);
      if (listening) visits.push((options.visit ?? ((url, go) => go(url)))(back, open));
    },
    prompt: async (question: string, { hidden }: { hidden: boolean }) => {
      asked.push(question);
      expect(hidden, question).toBe(!question.includes('email address'));
      if (question.includes('email address')) return user.email;
      if (question.includes('from the email')) return options.otp ?? staffCode(user.email);
      if (question.includes('authenticator')) {
        return options.totp ?? totpCode(user.totpSecret as string);
      }
      return options.paste ? options.paste(back) : String(back);
    },
    // The tool asks for its fixed port; two test runs at a time must not fight for it.
    listen: async (wanted: number, handler: Parameters<typeof openLoopback>[1]) => {
      expect(wanted).toBe(LOOPBACK_PORT);
      const loopback = await openLoopback(0, handler);
      loopbackPort = loopback.port;
      listening = true;
      return loopback;
    },
    fetch: async (text: string, init: RequestInit) => {
      const url = new URL(text);
      sent.push({ url, init });
      let res: Response;
      if (url.origin === ADMIN) res = await staff.fetch(new Request(url, init));
      else {
        const { method, headers, body } = init as { method: 'POST'; [k: string]: unknown };
        const got = await vendor.gate.request(
          { method, url: text, headers: headers as Record<string, string>, body: body as string },
          { hosts: [url.hostname] },
        );
        res = new Response(got.body as BodyInit, { status: got.status, headers: got.headers });
      }
      if (url.origin === ADMIN && res.headers.getSetCookie().length > 0) signedIn = true;
      return options.answer ? options.answer(url, res) : res;
    },
    ...options.deps,
  });
  await Promise.allSettled(visits);

  // Everything that must stay unseen: of the platform, of the app, of the staff session.
  const cookies = sent.flatMap(({ init }) => {
    const { cookie = '' } = init.headers as Record<string, string>;
    return cookie.split('; ').map((c) => c.slice(c.indexOf('=') + 1));
  });
  const secrets = [
    ...codes,
    ...vendor.live.access,
    ...vendor.live.refresh,
    vendor.clientSecret,
    ...cookies,
    MARK,
  ].filter((v) => v !== '');
  const output = [...out, ...err].join('\n');
  const needles = secrets.flatMap((value, i) => formsOf(`secret ${i}`, value));
  expect(foundIn(output, needles)).toEqual([]);
  // The state is in the address, which has to hold it, and nowhere else.
  const state = back?.searchParams.get('state');
  if (state) expect(output.split(state)).toHaveLength(2);

  // Two hosts, no redirect.
  const token = new URL(adsConnector(`${platform}_ads` as AdsKey).oauth?.tokenUrl ?? '').origin;
  for (const { url, init } of sent) {
    expect([ADMIN, token]).toContain(url.origin);
    expect(init.redirect).toBe('error');
  }
  const paths = sent.map(({ url }) => (url.origin === ADMIN ? url.pathname : 'token'));
  /** Whether the last staff cookie the tool held still opens the staff API. */
  const sessionAlive = async () => {
    const last = sent.map(({ init }) => init.headers as Record<string, string>).at(-1)?.cookie;
    return (await staff.call('staff.me', undefined, last ?? '')).status === 200;
  };
  return { status, out, err, asked, paths, user, signedIn, sessionAlive };
}
const SIGN_OUT = '/api/auth/sign-out';

/** A run that ended with a code: nothing stored, nobody left signed in. */
async function expectRefused(result: Awaited<ReturnType<typeof run>>, code: string) {
  expect(result.err).toHaveLength(1);
  expect(result.err[0]).toMatch(new RegExp(`^manager-sign-in: ${code}(:|$)`));
  expect(result.status).toBe(1);
  expect(result.out).not.toContain('stored');
  for (const name of names) expect(await stored(name)).toBeUndefined();
  if (result.signedIn) expect(result.paths.at(-1)).toBe(SIGN_OUT);
  expect(await result.sessionAlive()).toBe(false);
}

describe('a whole run', () => {
  it.each(names)('%s: stores the credential, says "stored" and signs out', async (platform) => {
    const { redirect, paste, endless } = PLATFORMS[platform];
    const result = await run(platform, { args: argsOf(platform, '--billing-id', 'pay-1') });
    expect(result.err).toEqual([]);
    expect(result.status).toBe(0);
    expect(result.out).toHaveLength(2);
    expect(result.out[1]).toBe('stored');

    const { live } = vendors[platform];
    const [credential] = endless ? live.access : live.refresh;
    expect(credential).toBeTruthy();
    expect(await stored(platform)).toMatchObject({
      external_id: 'acc-1',
      billing_id: 'pay-1',
      set_by: result.user.staffId,
      credential,
    });

    const address = new URL(result.out[0]?.split('\n')[1] ?? '');
    expect(address.searchParams.get('redirect_uri')).toBe(redirect);
    expect(result.asked.filter((q) => q.includes('Paste'))).toHaveLength(paste ? 1 : 0);
    expect(result.paths).toEqual([
      '/api/auth/email-otp/send-verification-otp',
      '/api/auth/sign-in/email-otp',
      '/api/auth/two-factor/verify-totp',
      '/api/rpc/staff/me',
      'token',
      '/api/rpc/advertisingManagers/setCredential',
      SIGN_OUT,
    ]);
    expect(await result.sessionAlive()).toBe(false);
  });

  it('google with --paste opens no server and takes the loopback address from the prompt', async () => {
    const result = await run('google', {
      args: argsOf('google', '--paste'),
      deps: { listen: () => expect.unreachable('no server is opened') },
    });
    expect(result).toMatchObject({ status: 0, err: [] });
    expect((await stored('google'))?.credential).toBe([...vendors.google.live.refresh][0]);
  });

  it('meta takes the token of a system user, also without the variables of the app', async () => {
    const token = `EAA${randomBytes(30).toString('hex')}`;
    for (const env of [envOf('meta'), { APP_DOMAIN: 'erp.test' }]) {
      const result = await run('meta', { env, paste: () => token });
      expect(result).toMatchObject({ status: 0, err: [] });
      expect(foundIn(result.out.join('\n'), formsOf('token', token))).toEqual([]);
      expect(result.paths).not.toContain('token');
      expect((await stored('meta'))?.credential).toBe(token);
    }
  });
});

describe('the callback', () => {
  it('refuses a wrong state and other requests with 400 or 404 and goes on waiting', async () => {
    const seen: number[] = [];
    const result = await run('google', {
      visit: async (back, open) => {
        const change = (fn: (url: URL) => void) => {
          const url = new URL(back);
          fn(url);
          return url;
        };
        const other = randomBytes(32).toString('base64url');
        const bad = [
          change((u) => u.searchParams.set('state', other)),
          change((u) => u.searchParams.set('state', 'short')),
          change((u) => u.searchParams.delete('state')),
          change((u) => u.searchParams.append('state', other)),
          // An error with a wrong state ends nothing either.
          change((u) => {
            u.search = `?error=access_denied&state=${other}`;
          }),
          change((u) => {
            u.pathname = '/other';
          }),
        ];
        for (const url of bad) seen.push(await open(url));
        seen.push(await open(back));
      },
    });
    expect(seen).toEqual([400, 400, 400, 400, 400, 404, 200]);
    expect(result).toMatchObject({ status: 0, err: [] });
    expect(result.out.at(-1)).toBe('stored');
  });

  it('takes one callback only: a second one finds no server or is refused', async () => {
    const second: (number | 'closed')[] = [];
    const result = await run('google', {
      visit: async (back, open) => {
        expect(await open(back)).toBe(200);
        second.push(await open(back).catch(() => 'closed' as const));
      },
    });
    expect(second).toHaveLength(1);
    expect([400, 'closed']).toContain(second[0]);
    expect(result.status).toBe(0);
    expect(result.paths.filter((p) => p === 'token')).toHaveLength(1);
  });

  it('of two callbacks that arrive together it takes one', async () => {
    const lines: string[] = [];
    const result = await run('google', {
      visit: async (back) => {
        // Both connections stand before either request is sent: closing the server ends neither.
        const sockets = await Promise.all(
          [0, 1].map(
            () =>
              new Promise<Socket>((open) => {
                const socket = connect(loopbackPort, '127.0.0.1', () => open(socket));
              }),
          ),
        );
        await Promise.all(
          sockets.map(
            (socket) =>
              new Promise<void>((done) => {
                let text = '';
                socket.on('data', (chunk) => {
                  text += chunk;
                });
                socket.on('close', () => {
                  lines.push(text.slice(0, text.indexOf('\r')));
                  done();
                });
                socket.write(`GET ${back.pathname}${back.search} HTTP/1.1\r\nhost: x\r\n\r\n`);
              }),
          ),
        );
      },
    });
    expect(lines.sort()).toEqual(['HTTP/1.1 200 OK', 'HTTP/1.1 400 Bad Request']);
    expect(result.status).toBe(0);
    expect(result.paths.filter((p) => p === 'token')).toHaveLength(1);
  });

  it('ends with the code of an error the platform sends, never its text', async () => {
    const result = await run('google', {
      visit: (back, open) => {
        back.search = `?error=access_denied&error_description=${MARK}&state=${back.searchParams.get('state')}`;
        return open(back);
      },
    });
    await expectRefused(result, 'oauth_access_denied');
    expect(result.paths).not.toContain('token');
  });

  it('ends after 10 minutes without an answer', async () => {
    const waits: number[] = [];
    const clock = {
      now: () => Date.now(),
      timer: (ms: number, fn: () => void) => {
        waits.push(ms);
        const timer = setTimeout(fn, 20);
        return () => clearTimeout(timer);
      },
    };
    const result = await run('google', { visit: () => {}, deps: { clock } });
    expect(waits).toEqual([CALLBACK_WAIT_MS]);
    expect(CALLBACK_WAIT_MS).toBe(600_000);
    await expectRefused(result, 'callback_timeout');
  });

  it('a stop while it waits ends the run and still signs out', async () => {
    const stopped = new AbortController();
    const result = await run('google', {
      visit: () => stopped.abort(),
      deps: { signal: stopped.signal },
    });
    await expectRefused(result, 'cancelled');
  });

  it('listens on 127.0.0.1 only, answers GET alone and names a port that is taken', async () => {
    const targets: unknown[] = [];
    const first = await openLoopback(0, (method: string, target: string) => {
      targets.push([method, target]);
      return { status: 200, text: 'ok' };
    });
    try {
      await expect(openLoopback(first.port, () => ({}))).rejects.toMatchObject({
        code: 'port_in_use',
      });
      const res = await fetch(`http://127.0.0.1:${first.port}/x?y=1`, { method: 'POST' });
      expect(await res.text()).toBe('ok');
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(targets).toEqual([['POST', '/x?y=1']]);
      // Every address of 127.0.0.0/8 is this machine: a server on all addresses would answer.
      await expect(fetch(`http://127.0.0.2:${first.port}/`)).rejects.toThrow();
    } finally {
      await first.close();
    }
    await expect(fetch(`http://127.0.0.1:${first.port}/`)).rejects.toThrow();
  });
});

describe('--paste', () => {
  const other = randomBytes(32).toString('base64url');
  it.each([
    ['wrong_state', (back: URL) => back.href.replace(/state=[\w-]+/, `state=${other}`)],
    ['wrong_state', (back: URL) => back.href.replace(/&state=[\w-]+/, '')],
    ['wrong_address', (back: URL) => back.href.replace('app.erp.test', 'evil.test')],
    ['wrong_address', (back: URL) => back.href.replace('/callback', '/callback/')],
    ['not_an_address', () => MARK],
    ['cancelled', () => ''],
    ['oauth_bad_code', (back: URL) => back.href.replace(/([?&])code=[\w-]+/, '$1code=')],
    [
      'oauth_user_cancelled_login',
      (back: URL) => back.href.replace(/([?&])code=[\w-]+/, '$1error=user_cancelled_login'),
    ],
  ])('linkedin: %s', async (code, paste) => {
    const result = await run('linkedin', { paste: (back) => paste(back as URL) });
    await expectRefused(result, code);
    expect(result.paths).not.toContain('token');
  });

  it('tiktok: a `code` without `auth_code` is no code', async () => {
    const result = await run('tiktok', {
      paste: (back) => String(back).replace(/auth_code=[\w-]+&/, ''),
    });
    await expectRefused(result, 'oauth_bad_code');
  });

  it('meta: an address is never stored as a token', async () => {
    // Copied without its scheme, as some browsers show it.
    const bare = await run('meta', { paste: (back) => String(back).replace('https://', '') });
    await expectRefused(bare, 'bad_token');
    const spaced = await run('meta', { env: {}, paste: () => 'two words' });
    await expectRefused(spaced, 'bad_token');
    const address = await run('meta', { env: {}, paste: () => `${APP_CALLBACK}?code=1` });
    await expectRefused(address, 'bad_token');
  });
});

describe('the answer of the platform', () => {
  const change = (fn: (body: Record<string, unknown>) => unknown): RunOptions['answer'] => {
    return async (url, res) =>
      url.origin === ADMIN
        ? res
        : new Response(JSON.stringify(fn((await res.json()) as Record<string, unknown>)), {
            status: res.status,
          });
  };

  it.each(['google', 'microsoft', 'linkedin'] as const)(
    '%s without a refresh token: says so and stores nothing',
    async (platform) => {
      const result = await run(platform, {
        answer: change(({ refresh_token: _, ...rest }) => rest),
      });
      await expectRefused(result, 'no_refresh_token');
      expect(result.err[0]).toContain('no refresh token');
    },
  );

  it('google: a sign-in that grants one scope of two is not stored', async () => {
    const [adwords, datamanager] = adsConnector('google_ads').oauth?.scopes ?? [];
    for (const scope of [adwords, datamanager]) {
      const result = await run('google', { answer: change((body) => ({ ...body, scope })) });
      await expectRefused(result, 'scope_missing');
    }
    const both = await run('google', {
      answer: change((body) => ({ ...body, scope: `openid ${datamanager} ${adwords}` })),
    });
    expect(both).toMatchObject({ status: 0, err: [] });
  });

  it('meta: a token that ends is not stored', async () => {
    vendors.meta.mode.expiresIn = 5_183_944;
    await expectRefused(await run('meta'), 'token_has_end');
  });

  it('a refusal shows its code only', async () => {
    vendors.google.mode.error = { status: 400, error: 'invalid_grant', description: MARK };
    await expectRefused(await run('google'), 'oauth_invalid_grant');
    const tiktok = await run('tiktok', {
      answer: change(() => ({ code: 40110, message: MARK, request_id: MARK })),
    });
    await expectRefused(tiktok, 'oauth_vendor_error');
    expect(tiktok.err[0]).toContain('40110');
  });

  it('an answer that is too long, or none, ends the run', async () => {
    const long = await run('google', { answer: change(() => ({ x: MARK.repeat(10_000) })) });
    await expectRefused(long, 'vendor_response_too_large');
    const none = await run('google', {
      answer: (url, res) => {
        if (url.origin !== ADMIN) throw new Error(MARK);
        return res;
      },
    });
    await expectRefused(none, 'vendor_unreachable');
  });
});

describe('the staff side', () => {
  it('a staff member without advertising.money: the platform is not asked', async () => {
    const result = await run('google', { user: await createStaffUser('support') });
    await expectRefused(result, 'no_permission');
    expect(result.out).toEqual([]);
    expect(result.paths).not.toContain('token');
  });

  it('a server without a key for the hand-over', async () => {
    vi.stubEnv('ADS_MANAGER_PUBLIC_KEY', '');
    await expectRefused(await run('google'), 'admin_not_configured');
  });

  it('a right that is gone at the hand-over', async () => {
    const forbidden = await run('google', {
      answer: (url, res) =>
        url.pathname.endsWith('/setCredential')
          ? new Response(JSON.stringify({ json: { code: MARK, message: MARK } }), { status: 403 })
          : res,
    });
    expect(forbidden.err).toEqual(['manager-sign-in: admin_forbidden']);
    expect(forbidden.out).not.toContain('stored');
    expect(forbidden.paths.at(-1)).toBe(SIGN_OUT);
  });

  it('a wrong email code or authenticator code, or no authenticator yet', async () => {
    const mistyped = await run('google', { otp: 'no-code' });
    await expectRefused(mistyped, 'email_code_refused');
    expect(mistyped.signedIn).toBe(false);
    const wrong = await run('google', { totp: 'no-code' });
    await expectRefused(wrong, 'authenticator_code_refused');
    const user = await createStaffUser('owner', { enrolled: false });
    await expectRefused(await run('google', { user }), 'authenticator_missing');
  });

  it('an error of the site shows its status only; a failed sign-out is said', async () => {
    const broken = await run('google', {
      answer: (url, res) =>
        url.pathname.endsWith('/staff/me') ? new Response(MARK, { status: 500 }) : res,
    });
    await expectRefused(broken, 'admin_http_500');

    const open = await run('google', {
      answer: (url, res) => (url.pathname === SIGN_OUT ? new Response(MARK, { status: 500 }) : res),
    });
    expect(open.out.at(-1)).toBe('stored');
    expect(open.err).toEqual([expect.stringMatching(/^manager-sign-in: sign_out_failed: /)]);
    expect(open.status).toBe(1);
  });
});

/** Every part of the machine refuses: the run must not touch any. */
const untouched = () => ({
  env: {},
  fetch: () => expect.unreachable('no request'),
  prompt: () => expect.unreachable('no question'),
  listen: () => expect.unreachable('no server'),
});

describe('arguments', () => {
  it.each([
    ['none', []],
    ['an unknown platform', argsOf(MARK)],
    ['no account', ['google', '--admin', ADMIN]],
    ['a bad account', ['google', '--external-id', `a ${MARK}`, '--admin', ADMIN]],
    ['a bad billing account', argsOf('google', '--billing-id', `${MARK}/x`)],
    ['no admin site', ['google', '--external-id', 'acc-1']],
    ['http', ['google', '--external-id', 'acc-1', '--admin', `http://${MARK}.test`]],
    [
      'a name in the address',
      ['google', '--external-id', 'a', '--admin', `https://${MARK}@a.test`],
    ],
    ['a path', ['google', '--external-id', 'a', '--admin', `https://a.test/${MARK}`]],
    ['a credential', argsOf('google', '--token', MARK)],
    ['a credential with =', argsOf('google', `--refresh-token=${MARK}`)],
    ['a credential behind --paste', argsOf('meta', '--paste', MARK)],
  ])('%s: refused, not repeated, nothing sent', async (_, args) => {
    const lines: string[] = [];
    const take = (line: string) => lines.push(line);
    expect(await main(args, { ...untouched(), out: take, err: take })).toBe(1);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^manager-sign-in: arguments: /);
    expect(lines[0]?.toLowerCase()).not.toContain(MARK.toLowerCase());
  });

  it('names the variables that are missing before it asks anything', async () => {
    const err: string[] = [];
    const deps = { ...untouched(), err: (line: string) => err.push(line) };
    expect(await main(argsOf('google'), deps)).toBe(1);
    expect(await main(argsOf('tiktok'), { ...deps, env: { APP_DOMAIN: ' ' } })).toBe(1);
    expect(err).toEqual([
      'manager-sign-in: not_configured: not set here: OAUTH_GOOGLE_ADS_ID, OAUTH_GOOGLE_ADS_SECRET',
      'manager-sign-in: not_configured: not set here: OAUTH_TIKTOK_ADS_ID, OAUTH_TIKTOK_ADS_SECRET, APP_DOMAIN',
    ]);
  });

  it.each(names)(
    '--dry-run %s: steps, scopes and redirect address, and nothing else',
    async (p) => {
      const out: string[] = [];
      const deps = { ...untouched(), out: (line: string) => out.push(line) };
      expect(await main(argsOf(p, '--dry-run'), deps)).toBe(0);
      const text = out.join('\n');
      expect(text).toContain('setCredential');
      const redirect = PLATFORMS[p].redirect.replace('erp.test', '<APP_DOMAIN>');
      expect(text).toContain(`redirect address: ${redirect}`);
      for (const scope of adsConnector(`${p}_ads` as AdsKey).oauth?.scopes ?? []) {
        expect(text).toContain(scope);
      }
    },
  );
});

describe('the prompt', () => {
  const terminal = () => {
    const raw: boolean[] = [];
    const input = Object.assign(new PassThrough(), {
      isTTY: true,
      setRawMode: (on: boolean): unknown => raw.push(on),
    });
    const shown: string[] = [];
    const output = Object.assign(new EventEmitter(), {
      write: (text: string) => shown.push(text),
    });
    return { input, output, raw, shown, ask: terminalPrompt(input, output) };
  };

  it('shows nothing of a hidden answer, however long, and drops what follows the line', async () => {
    const { input, raw, shown, ask } = terminal();
    const long = MARK.repeat(400);
    const answer = ask('Paste: ');
    input.write(long.slice(0, 5000));
    input.write(`${long.slice(5000)}x\u007f\r${MARK}`);
    expect(await answer).toBe(long);
    expect(shown).toEqual(['Paste: ', '\n']);
    expect(raw).toEqual([true, false]);
  });

  it('shows an answer that may be seen', async () => {
    const { input, shown, ask } = terminal();
    const answer = ask('Email: ', { hidden: false });
    input.write('ab\u007fc@d\n');
    expect(await answer).toBe('ac@d');
    expect(shown.join('')).toBe('Email: ab\b \bc@d\n');
  });

  it('ends at Ctrl-C, at the end of the input and at a stop, with the terminal given back', async () => {
    for (const end of ['key', 'input', 'signal']) {
      const { input, raw, ask } = terminal();
      const stopped = new AbortController();
      const answer = ask('Paste: ', { signal: stopped.signal });
      if (end === 'key') input.write('abc\u0003');
      if (end === 'input') input.end();
      if (end === 'signal') stopped.abort();
      await expect(answer, end).rejects.toMatchObject({ code: 'cancelled' });
      expect(raw, end).toEqual([true, false]);
    }
  });

  it('a terminal that is gone ends the run through the sign-out', async () => {
    // As node's: a terminal that hung up refuses the raw mode with an `error` of the stream, which
    // throws when nobody listens.
    for (const gone of ['at the question', 'while it waits']) {
      const user = await createStaffUser('owner');
      const { input, output, ask } = terminal();
      const stdout = new PassThrough();
      const machine = Object.assign(new EventEmitter(), { stdin: input, stdout, stderr: output });
      const signal = stopSignal(machine);
      const result = await run('linkedin', {
        deps: {
          signal,
          prompt: async (question: string, options: { hidden: boolean }) => {
            if (question.includes('email address')) return user.email;
            if (question.includes('from the email')) return staffCode(user.email);
            if (question.includes('authenticator')) return totpCode(user.totpSecret as string);
            const hangUp = () => {
              input.setRawMode = () => input.emit('error', new Error('setRawMode EIO'));
            };
            if (gone === 'at the question') hangUp();
            const answer = ask(question, { ...options, signal });
            if (gone === 'while it waits') {
              hangUp();
              machine.emit('SIGHUP');
            }
            return answer;
          },
        },
        user,
      });
      await expectRefused(result, 'cancelled');
      expect(result.paths.at(-1), gone).toBe(SIGN_OUT);
    }
  });

  it('needs a terminal', async () => {
    const ask = terminalPrompt(new PassThrough(), { write: () => {} });
    await expect(ask('Paste: ')).rejects.toMatchObject({ code: 'no_terminal' });
  });
});

describe('in a process of its own', () => {
  let dir: string;
  let work: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ads-manager-sign-in-'));
    work = join(dir, 'work');
    mkdirSync(work);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  /** The environment of a machine with a home and temporary folder of its own. */
  const machine = () => ({ PATH: process.env.PATH, HOME: dir, TMPDIR: dir });
  const start = (...args: string[]) =>
    spawnSync(process.execPath, [tool, ...args], {
      cwd: work,
      env: machine(),
      encoding: 'utf8',
      input: '',
    });

  it('--dry-run ends with 0 and leaves no file', () => {
    const { status, stdout, stderr } = start(...argsOf('google', '--dry-run'));
    expect(status, stderr).toBe(0);
    expect(stdout).toContain('dry run');
    expect(readdirSync(dir, { recursive: true })).toEqual(['work']);
  });

  it('without a terminal it ends with an error', () => {
    // Meta runs without variables, so the first question is reached.
    const { status, stdout, stderr } = start(...argsOf('meta'));
    expect(status).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toMatch(/^manager-sign-in: no_terminal: /);
  });

  it('a whole run shows nothing in the process list, its output or any file', async () => {
    const vendor = vendors.google;
    const user = await createStaffUser('owner');
    /** The process list at every moment the tool holds something. */
    const lists: string[] = [];
    const look = () => {
      const { stdout } = spawnSync('ps', ['-axww', '-o', 'pid=,args='], { encoding: 'utf8' });
      lists.push(stdout);
    };
    const cookies = new Set<string>();
    const site = await startTestServer(async (req) => {
      look();
      for (const c of (req.headers.cookie ?? '').split('; '))
        cookies.add(c.slice(c.indexOf('=') + 1));
      const { host: _, connection: __, 'content-length': ___, ...headers } = req.headers;
      const init = { method: req.method, headers, body: req.body };
      const res = await staff.fetch(new Request(`${ADMIN}${req.url}`, init));
      return {
        status: res.status,
        // A list of cookies is a list of headers for node, which the type does not say.
        headers: {
          'content-type': res.headers.get('content-type') ?? '',
          'set-cookie': res.headers.getSetCookie() as unknown as string,
        },
        body: await res.text(),
      };
    });

    const platform = await startTestServer(async (req) => {
      look();
      const got = await vendor.gate.request(
        {
          method: 'POST',
          url: `https://oauth2.googleapis.com${req.url}`,
          headers: { 'content-type': req.headers['content-type'] ?? '' },
          body: req.body,
        },
        { hosts: ['oauth2.googleapis.com'] },
      );
      return { status: got.status, body: got.body };
    });

    // The tool with node's own fetch; each of its two hosts is a local server here.
    const child = join(dir, 'child.mjs');
    writeFileSync(
      child,
      `process.env.TSX_DISABLE_CACHE = '1';
const { main, openLoopback } = await import(${JSON.stringify(pathToFileURL(tool).href)});
const ports = JSON.parse(process.env.PORTS);
process.exitCode = await main(process.argv.slice(2), {
  prompt: (question) => new Promise((done) => {
    process.once('message', done);
    process.send({ question });
  }),
  listen: async (_, answer) => {
    const loopback = await openLoopback(0, answer);
    process.send({ port: loopback.port });
    return loopback;
  },
  fetch: (text, init) => {
    const url = new URL(text);
    return fetch(\`https://127.0.0.1:\${ports[url.host]}\${url.pathname}\`, init);
  },
});
process.disconnect();
`,
    );
    const codes: string[] = [];
    let output = '';
    let port = 0;
    try {
      const run = fork(child, argsOf('google'), {
        cwd: work,
        env: {
          ...machine(),
          ...envOf('google'),
          NODE_EXTRA_CA_CERTS: join(root, 'packages/egress/src/testing/cert.pem'),
          PORTS: JSON.stringify({
            [ADMIN_TEST_HOST]: site.port,
            'oauth2.googleapis.com': platform.port,
          }),
        },
        execArgv: [],
        silent: true,
      });
      run.stderr?.on('data', (chunk) => {
        output += chunk;
      });
      run.stdout?.on('data', (chunk) => {
        output += chunk;
        const address = /^(https:\S+)\n/m.exec(output)?.[1];
        if (address === undefined || codes.length > 0) return;
        const back = browser('google', address, codes);
        look();
        void fetch(`http://127.0.0.1:${port}${back.pathname}${back.search}`);
      });
      run.on('message', (message: { question?: string; port?: number }) => {
        if (message.port !== undefined) port = message.port;
        const { question } = message;
        if (question === undefined) return;
        look();
        if (question.includes('email address')) run.send(user.email);
        else if (question.includes('from the email')) run.send(staffCode(user.email) as string);
        else run.send(totpCode(user.totpSecret as string));
      });
      const status = await new Promise((done) => run.on('close', done));
      expect(status, output).toBe(0);
    } finally {
      await Promise.all([site.close(), platform.close()]);
    }
    expect(output).toMatch(/\nstored\n$/);
    const [refresh = ''] = vendor.live.refresh;
    expect((await stored('google'))?.credential).toBe(refresh);

    const secrets = [...codes, refresh, ...vendor.live.access, vendor.clientSecret, ...cookies];
    const needles = secrets
      .filter((v) => v !== '')
      .flatMap((value, i) => formsOf(`secret ${i}`, value));
    expect(needles.length).toBeGreaterThan(50);
    expect(foundIn(output, needles)).toEqual([]);
    // The list was read while the tool ran, and shows its arguments.
    expect(lists.filter((l) => l.includes(child)).length).toBeGreaterThan(8);
    expect(foundIn(lists.join('\n'), needles)).toEqual([]);
    const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) =>
      f.isFile(),
    );
    expect(files.map((f) => f.name)).toEqual(['child.mjs']);
    expect(foundIn(readFileSync(child, 'utf8'), needles)).toEqual([]);
  }, 60_000);
});
