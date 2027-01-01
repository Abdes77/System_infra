// SR-8 (docs/THREAT_MODEL.md): every cookie of ours goes by a name only the host itself can set
// (`__Host-`, src/middleware/host-cookie.ts), so no other name of the same domain can put a visitor into
// another session. A name that only looks like ours is none, and the names of before count no longer.
// The staff app: packages/server-admin/test/auth/host-cookie.test.ts;
// the portal: ../portal/signout.test.ts.
import { once } from 'node:events';
import { type AddressInfo, connect } from 'node:net';
import { serve } from '@hono/node-server';
import { beforeAll, describe, expect, it } from 'vitest';
import { authRouter, createAuth } from '../../src/auth/index.ts';
import { browserCookieName } from '../../src/auth/signin-browser.ts';
import { stepCookie } from '../../src/auth/signin-step.ts';
import { platformAppHost } from '../../src/domain.ts';
import { cookieValues, soundCookies } from '../../src/middleware/host-cookie.ts';
import { ssoCookie } from '../../src/sso/state.ts';
import { type SeededTenant, seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { codeBox, post, unique } from '../auth/support.ts';

const OLD = '__Secure-erp.session_token';
const NEW = '__Host-erp.session_token';
const appHost = platformAppHost('localhost');
const mine = `${unique('host')}@example.test`;
const theirs = `${unique('evil')}@example.test`;
const app = testApp();
let tenant: SeededTenant;
/** The values of the session cookies of two people at the platform address. */
let me = '';
let other = '';

const sessionIn = (cookie: string) =>
  cookie
    .split('; ')
    .find((c) => c.startsWith(`${NEW}=`))
    ?.slice(NEW.length + 1) ?? '';
beforeAll(async () => {
  tenant = await seedTenant({ subdomain: unique('host'), plan: 'standard', users: [mine, theirs] });
  me = sessionIn((await signInAs(mine, appHost)).cookie);
  other = sessionIn((await signInAs(theirs, appHost)).cookie);
  expect(me).not.toBe('');
});

const ask = (cookie: string, path = 'rpc/signin/account') =>
  app.fetch(
    new Request(`https://${appHost}/api/${path}`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: '{}',
    }),
  );
const whoIs = async (cookie: string) => {
  const res = await ask(cookie);
  return res.status === 200 ? JSON.stringify(await res.json()) : res.status;
};

describe('SR-8: the names of our cookies', () => {
  it('every cookie of a sign-in has the prefix, its path and no domain', async () => {
    const box = codeBox();
    const router = authRouter(createAuth({ sendCode: box.sendCode }));
    const email = `${unique('names')}@example.test`;
    await router.fetch(
      post(tenant.host, '/email-otp/send-verification-otp', { email, type: 'sign-in' }),
    );
    const body = { email, otp: box.codes.get(email) };
    const res = await router.fetch(post(tenant.host, '/sign-in/email-otp', body));
    const lines = res.headers.getSetCookie();
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(line).toMatch(/^__Host-erp\.\w+=/);
      const flags = line.split('; ').slice(1);
      expect(flags).toEqual(expect.arrayContaining(['Path=/', 'HttpOnly', 'Secure']));
      expect(line).not.toMatch(/domain/i);
    }
  });

  it("another name of the domain puts nobody into its session: the host's own cookie counts", async () => {
    for (const cookie of [
      `${OLD}=${other}; ${NEW}=${me}`,
      `${NEW}=${me}; ${OLD}=${other}`,
      `erp.session_token=${other}; ${NEW}=${me}`,
    ]) {
      expect(await whoIs(cookie)).toContain(mine);
    }
    expect(await whoIs(`erp.session_token=${other}`)).toBe(401);
  });
});

/** What `trim` takes away and a browser leaves: to it, a name with one of these is not ours. */
const LOOK_ALIKES = ['\u00a0', '\u000b', '\u000c', '\u0085', '\u001f', '"'].filter((c) => {
  try {
    return new Headers({ cookie: `${c}a=1` }).has('cookie');
  } catch {
    return false;
  }
});

describe('SR-8: a name that only looks like ours', () => {
  it('is no cookie of ours, before and after the name, first and last', async () => {
    expect(LOOK_ALIKES).toEqual(expect.arrayContaining(['\u00a0', '\u000b', '\u000c']));
    for (const c of LOOK_ALIKES) {
      for (const planted of [`${c}${NEW}=${other}`, `${NEW}${c}=${other}`]) {
        expect(await whoIs(`${planted}; ${NEW}=${me}`), escape(planted.slice(0, 40))).toContain(
          mine,
        );
        expect(await whoIs(`${NEW}=${me}; ${planted}`)).toContain(mine);
        expect(await whoIs(planted)).toBe(401);
      }
    }
  });

  it('is none through a real server either, as the bytes a browser sends', async () => {
    const server = serve({ fetch: app.fetch, port: 0 });
    try {
      await once(server, 'listening');
      const { port } = server.address() as AddressInfo;
      const answer = async (cookie: string) => {
        const socket = connect(port, '127.0.0.1');
        const head = [
          'POST /api/rpc/signin/account HTTP/1.1',
          `host: ${appHost}`,
          'content-type: application/json',
          'content-length: 2',
          'connection: close',
          `cookie: ${cookie}`,
        ];
        socket.write(Buffer.from(`${head.join('\r\n')}\r\n\r\n{}`, 'latin1'));
        let text = '';
        for await (const part of socket) text += String(part);
        return text;
      };
      expect(await answer(`${NEW}=${me}`)).toContain(mine);
      const both = await answer(`\u00a0${NEW}=${other}; ${NEW}=${me}`);
      expect(both).toContain(mine);
      expect(both).not.toContain(theirs);
      expect(await answer(`\u00a0${NEW}=${other}`)).toMatch(/^HTTP\/1\.1 401/);
    } finally {
      server.close();
    }
  });

  it('two of one name that only the host can set count for nobody', async () => {
    expect(await whoIs(`${NEW}=${other}; ${NEW}=${me}`)).toBe(401);
  });

  it('is none for the sign-in routes either, which are no procedures', async () => {
    const session = async (cookie: string) => {
      const url = `https://${appHost}/api/auth/get-session`;
      return (await app.fetch(new Request(url, { headers: { cookie } }))).text();
    };
    expect(await session(`\u00a0${NEW}=${other}; ${NEW}=${me}`)).toContain(mine);
    expect(await session(`\u00a0${NEW}=${other}`)).toBe('null');
  });

  it('is found without delay in a header longer than a server takes', () => {
    const run = ' \t'.repeat(30_000);
    for (const header of [`a=x${run}x`, `a${run}a=x`, `a=${run}`, `${run}a=x; ${NEW}=y`]) {
      const from = performance.now();
      soundCookies(header);
      cookieValues(header, 'a');
      // Taken again from every space, this took two seconds and more.
      expect(performance.now() - from).toBeLessThan(500);
    }
  });

  it('leaves every other cookie and the body as they are', () => {
    for (const sound of ['a=1; b=2', 'a=1;b=2', 'a="x y"; b=2=3', 'a=1; a=2', `${NEW}=x%2Fy`]) {
      expect(soundCookies(sound)).toBe(sound);
    }
    expect(soundCookies(`a=1; \u00a0b=2; c=3`)).toBe('a=1; c=3');
    expect(soundCookies(`\u00a0b=2`)).toBe('');
    expect(soundCookies(`a=1; ${OLD}=2`, [OLD])).toBe('a=1');
    expect(cookieValues('\ta = 1 ; \u00a0a=2', 'a')).toEqual(['1']);
  });
});

describe('SR-8: a session cookie of the name of before', () => {
  it('counts for nobody: whoever could set one could go on putting visitors into their session', async () => {
    const res = await ask(`${OLD}=${me}`);
    expect(res.status).toBe(401);
    expect(res.headers.getSetCookie()).toEqual([
      `${OLD}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
    ]);
    // Word for word the answer to a session that ended: the device then keeps what the person has not
    // sent yet, sealed, and sends it once the same person is back (`UNAUTHENTICATED` in
    // packages/runtime/test/offline-app/wipe.test.ts, T21C 10).
    const none = await ask('a=1');
    const plain = (text: string) => text.replaceAll(/"requestId":"[^"]*"/g, '');
    const told = plain(await res.text());
    expect([none.status, plain(await none.text())]).toEqual([401, told]);
    expect(told).toContain('"code":"UNAUTHENTICATED"');
    // Never on an answer a cache may keep.
    const url = `https://${tenant.host}/api/manifest.webmanifest`;
    const kept = await app.fetch(new Request(url, { headers: { cookie: `${OLD}=${me}` } }));
    expect([kept.status, kept.headers.getSetCookie()]).toEqual([200, []]);
  });
});

it('SR-8: the names as they are', () => {
  expect([
    stepCookie(),
    browserCookieName(),
    ssoCookie('oidc').name,
    ssoCookie('saml').name,
  ]).toEqual([
    '__Host-erp.signin_step',
    '__Host-erp.browser',
    '__Host-erp.sso_state',
    '__Host-erp.sso_saml',
  ]);
});
