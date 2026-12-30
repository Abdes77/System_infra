// The network allow-list attacked from outside through every way into a tenant (Q12.69; step
// T12FS06). The walks take their list from the contract, from `AUTH_ALLOWED` and from the source
// itself, so a later procedure, sign-in route, route module or session call is attacked, or must
// be named here, without anyone remembering to. The read of the policy (`@erp/db`) can be made to
// fail, hang or wait, and the clock of every cache can be moved.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { base32 } from '@better-auth/utils/base32';
import { contract, contractToJson } from '@erp/api-contract';
import { type Change, platformApi, type TenantDb, type TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { brandingColors, designDefault } from '../../../../apps/client/server/index.ts';
import { createApp } from '../../src/app.ts';
import { AUTH_ALLOWED, AUTH_PLATFORM_ONLY, AUTH_ROUTE_METHOD } from '../../src/auth/allow-list.ts';
import { authRouter, createAuth } from '../../src/auth/index.ts';
import { OAUTH_FINISH_PATH } from '../../src/connectors/oauth/redirect.ts';
import { newState, stateHash } from '../../src/connectors/oauth/state.ts';
import { OPEN_ROUTE_LIMITS } from '../../src/middleware/route-limiter.ts';
import { FEATURE_SIGNIN_NETWORK, NETWORK_POLICY_TTL_MS } from '../../src/network-policy.ts';
import { portalRoutes } from '../../src/portal/routes/index.ts';
import { impl } from '../../src/procedures/base.ts';
import { routes } from '../../src/routes/index.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { Jar, totpCodes } from '../auth/second-factor-support.ts';
import { codeBox, cookieOf, sql } from '../auth/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { APP_HOST } from '../request-path/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { handoffTicket, workspaceHostname } from '../workspace/support.ts';
import {
  askForCode,
  authFrom,
  callFrom,
  getFrom,
  randomNetwork,
  setNetworkPolicy,
  signInFrom,
  storedNetworkPolicy,
  type TestNetwork,
} from './support.ts';

type Rows = Record<string, unknown>[];
type Query = (text: string, params?: unknown[]) => Promise<Rows>;

const probe = vi.hoisted(() => ({
  /** Stands in for the check's read of the policy; `query` runs in its transaction. */
  policy: null as ((query: Query, text: string, params?: unknown[]) => Promise<Rows>) | null,
  /** Added to the clock of every cache that was given none. */
  skew: 0,
}));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const realOf = new WeakMap<object, TenantDb>();
  const watched = (tx: TenantReadTx): TenantReadTx =>
    ({
      tenantId: tx.tenantId,
      storage: tx.storage,
      query: (text: string, params?: unknown[]) =>
        probe.policy && text.startsWith('select cidrs from tenant.network_policy')
          ? probe.policy(tx.query as Query, text, params)
          : tx.query(text, params as never),
    }) as unknown as TenantReadTx;
  return {
    ...real,
    getTenantDb: (...args: Parameters<typeof real.getTenantDb>) => {
      const db = real.getTenantDb(...args);
      const wrapped: TenantDb = {
        tenantId: db.tenantId,
        read: (fn) => db.read((tx) => fn(watched(tx))),
      };
      realOf.set(wrapped, db);
      return wrapped;
    },
    commitChange: <T>(db: TenantDb, change: Change<T>) =>
      real.commitChange(realOf.get(db) ?? db, change),
  };
});

vi.mock('../../src/middleware/cache.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/middleware/cache.ts')>();
  return {
    ...real,
    ttlCache: <V>(ttlMs: number, now?: () => number) =>
      real.ttlCache<V>(ttlMs, now ?? (() => Date.now() + probe.skew)),
  };
});

const CODE = 'NETWORK_NOT_ALLOWED';
const REFUSED = { status: 403, code: CODE };
const quiet = { reportError: () => {} };

afterAll(removeSupportStaff);
afterEach(() => {
  probe.policy = null;
  probe.skew = 0;
  vi.unstubAllEnvs();
});

/** A workspace with the key, its members signed in and no list yet. */
async function workspace(): Promise<Workspace> {
  const w = await crmWorkspace();
  await grantTenantFeature(w.tenantId, FEATURE_SIGNIN_NETWORK);
  return w;
}

/** A random network that is not the given one. */
function anotherNetwork(than: TestNetwork): TestNetwork {
  const net = randomNetwork();
  return net.range === than.range ? anotherNetwork(than) : net;
}

/** A client instance with these methods built and switched on, its codes and an app on it. */
function instance(methods: string[] = [], tenantFeatures?: () => Promise<string[]>) {
  vi.stubEnv('SIGNIN_METHODS', methods.join(','));
  const box = codeBox();
  const auth = createAuth({
    builtMethods: methods,
    sendCode: box.sendCode,
    sendNotice: async () => {},
    ...(tenantFeatures ? { tenantFeatures } : {}),
  });
  return { auth, box, app: testApp({ auth }) };
}

describe('a walk over everything that is there', () => {
  it('T12F harden 1: every procedure refuses an admin from outside before its handler', async () => {
    const w = await workspace();
    const all = contractToJson(contract).procedures.map((p) => ({
      path: p.path,
      scope: (p.meta as { scope: string }).scope,
    }));
    const ofScope = (scope: string) => all.filter((p) => p.scope === scope).map((p) => p.path);
    expect(ofScope('tenant').length).toBeGreaterThan(200);
    // A second public procedure would be a way in without the check: decide on it here.
    expect(ofScope('public')).toEqual(['branding.get']);

    // Every procedure of the contract with a handler that only says it ran.
    const ran: string[] = [];
    const router: Record<string, unknown> = {};
    for (const { path } of all) {
      const keys = path.split('.');
      const last = keys.pop() as string;
      let from = impl as unknown as Record<string, unknown>;
      let to = router;
      for (const key of keys) {
        from = from[key] as Record<string, unknown>;
        to[key] ??= {};
        to = to[key] as Record<string, unknown>;
      }
      const leaf = from[last] as { handler(fn: () => unknown): unknown };
      to[last] = leaf.handler(() => {
        ran.push(path);
        return {};
      });
    }
    const app = testApp({ router: router as never, ...quiet });
    const net = randomNetwork();
    await setNetworkPolicy(w.tenantId, [net.range]);
    const { session } = w.members.admin;
    const walk = async (paths: string[], from: string) => {
      const codes: Record<string, unknown> = {};
      for (const path of paths) {
        const res = await callFrom(app, w.host, path, { from, session });
        codes[path] = `${res.status} ${res.code}`;
      }
      return codes;
    };
    const each = (paths: string[], answer: string) =>
      Object.fromEntries(paths.map((path) => [path, answer]));

    expect(await walk(ofScope('tenant'), net.outside)).toEqual(
      each(ofScope('tenant'), `403 ${CODE}`),
    );
    expect(ran).toEqual([]);
    // What belongs to the platform address is not there at all.
    expect(await walk(ofScope('app'), net.outside)).toEqual(each(ofScope('app'), '404 NOT_FOUND'));
    expect(ran).toEqual([]);
    const branding = await callFrom(testApp(), w.host, 'branding.get', {
      from: net.outside,
      session,
    });
    expect(branding.status).toBe(200);

    // Control: from inside no procedure is refused for the network, and handlers do run.
    const inside = Object.values(await walk(ofScope('tenant'), net.inside));
    expect(inside.filter((answer) => String(answer).includes(CODE))).toEqual([]);
    expect(ran).toContain('me.get');
    expect(ran.length).toBeGreaterThan(10);
  }, 60_000);

  /** The routes of a tenant's host: allowed, and not only on the platform address. */
  const HERE = AUTH_ALLOWED.filter((route) => !AUTH_PLATFORM_ONLY.includes(route));
  const ALWAYS_OPEN = ['POST /sign-out', 'POST /stripe/webhook'];
  const SIGN_IN = [
    'POST /sign-in/email-otp',
    'POST /sign-in/email',
    'POST /two-factor/verify-totp',
    'POST /two-factor/verify-backup-code',
  ];

  it('T12F harden 2: every sign-in route from outside, with a session and without one', async () => {
    const w = await workspace();
    await grantTenantFeature(w.tenantId, 'signin.methods');
    const net = randomNetwork();
    await setNetworkPolicy(w.tenantId, [net.range]);
    const { email, session } = w.members.admin;
    const body = { email, type: 'sign-in', otp: '000000', password: 'x'.repeat(12), code: '1' };
    /** The answer of each route: `refused`, `absent` (the router's own 404) or `on` (let through). */
    const walk = async (app: ReturnType<typeof testApp>, who: TestSession | null) => {
      const answers: Record<string, string> = {};
      // Signing out goes last: it ends the session.
      const last = 'POST /sign-out';
      for (const route of [...HERE.filter((r) => r !== last), last]) {
        const sent = { from: net.outside, session: who };
        const res = await authFrom(app, w.host, route, sent, body);
        const absent = JSON.stringify(res.data) === '{"error":"NOT_FOUND"}';
        answers[route] = res.code === CODE ? 'refused' : absent ? 'absent' : 'on';
        if (res.code === CODE) expect(res.status, route).toBe(403);
        expect(cookieOf(res.response), route).not.toMatch(/session_token=[^;]/);
      }
      return answers;
    };
    const expected = (of: (route: string) => string) =>
      Object.fromEntries(HERE.map((route) => [route, of(route)]));

    const on = instance(['password', 'totp']);
    // Nobody is signed in: only what signs in is refused, and a request for a code goes on.
    const without = await walk(on.app, null);
    expect(without).toEqual(expected((r) => (SIGN_IN.includes(r) ? 'refused' : 'on')));
    expect(on.box.codes.get(email)).toMatch(/^\d{6}$/);

    expect(await walk(on.app, session)).toEqual(
      expected((r) => (ALWAYS_OPEN.includes(r) ? 'on' : 'refused')),
    );

    // The routes of a method that is switched off are not there, from outside as from inside.
    const off = instance([]);
    const isOff = (route: string) => {
      const methods = AUTH_ROUTE_METHOD[route as keyof typeof AUTH_ROUTE_METHOD];
      return methods !== undefined && !methods.includes('email-code');
    };
    expect(HERE.filter(isOff).length).toBeGreaterThan(0);
    expect(await walk(off.app, w.members.sales.session)).toEqual(
      expected((r) => (isOff(r) ? 'absent' : ALWAYS_OPEN.includes(r) ? 'on' : 'refused')),
    );
    // Nor is anything of the platform address there, so no list needs to hold it: among these is
    // the only other route that replaces a session (`/two-factor/disable`).
    const all = instance(['password', 'totp', 'passkey']);
    for (const route of AUTH_PLATFORM_ONLY) {
      const sent = { from: net.outside, session: w.members.viewer.session };
      const res = await authFrom(all.app, w.host, route, sent, body);
      expect([res.status, res.data], route).toEqual([404, { error: 'NOT_FOUND' }]);
    }
  }, 30_000);
});

const ROOT = resolve(import.meta.dirname, '../../../..');
const SERVER = 'packages/server/src';
const CLIENT = 'apps/client/server';

/** The TypeScript files of the client API without their comments, by path from the root. */
function sources(): Map<string, string> {
  const found = new Map<string, string>();
  for (const dir of [SERVER, CLIENT]) {
    for (const name of readdirSync(join(ROOT, dir), { recursive: true }) as string[]) {
      if (!/\.tsx?$/.test(name) || /\.test\.tsx?$/.test(name)) continue;
      const text = readFileSync(join(ROOT, dir, name), 'utf8');
      const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      found.set(`${dir}/${name}`, code);
    }
  }
  return found;
}

describe('a later way in cannot be forgotten', () => {
  /**
   * Every route module of the client and the portal API. `a session`: it reads or makes a session
   * of a member; it must then go through `authenticate` or ask `networkRefuses`, and the reason
   * says which. A new module goes here (docs/HOWTO.md).
   */
  const MODULES: Record<string, ['a session' | 'none', string]> = {
    [`${CLIENT}/index.ts branding-colors`]: ['none', 'colours of the sign-in page'],
    [`${CLIENT}/index.ts design-default`]: ['none', 'a design pack key'],
    [`${SERVER}/routes/cron.ts cron`]: ['none', 'CRON_SECRET'],
    [`${SERVER}/routes/email-events.ts email-events`]: ['none', 'signed by the mail provider'],
    [`${SERVER}/routes/files-local.ts files-local`]: ['none', 'signed links'],
    [`${SERVER}/routes/files.ts files`]: ['none', 'public files: logos and icons'],
    [`${SERVER}/routes/handoff.ts handoff`]: ['a session', 'networkRefuses in redeemSelf'],
    [`${SERVER}/routes/health.ts health`]: ['none', 'the state of the process'],
    [`${SERVER}/routes/health.ts health-ready`]: ['none', 'the state of the deployment'],
    [`${SERVER}/routes/hooks.ts hooks`]: ['none', 'signed calls of workflows'],
    [`${SERVER}/routes/inbox-hooks.ts inbox-hooks`]: ['none', 'signed by the channel'],
    // A visitor of the workspace's own website holds a token of the chat and is no member either.
    [`${SERVER}/routes/inbox-widget.ts inbox-widget`]: ['none', 'the token of a website visitor'],
    [`${SERVER}/routes/manifest.ts manifest`]: ['none', 'the name and icons of the app'],
    [`${SERVER}/routes/oauth-callback.ts oauth-callback`]: [
      'a session',
      'authenticate in finishOAuthFlow',
    ],
    [`${SERVER}/routes/openapi.ts openapi`]: ['none', 'the description of the API'],
    [`${SERVER}/routes/payments-hook.ts payments-hook`]: ['none', 'signed by the payment provider'],
    // A customer of the workspace, sent on to the payment page: no member.
    [`${SERVER}/routes/payments-pay.ts payments-pay`]: ['none', 'the token of a pay address'],
    [`${SERVER}/routes/schedule-hooks.ts schedule-hooks`]: ['none', 'signed by the scheduler'],
    // The directory's vendor calls from its own cloud: the list is for the members' own requests.
    [`${SERVER}/routes/scim.ts scim`]: ['none', "the bearer token of the workspace's directory"],
    [`${SERVER}/routes/signin.ts signin-options`]: [
      'a session',
      'not checked: says only none, pending or full',
    ],
    // Both answers of an identity provider and the mailed code; the start and the metadata make no
    // session and are not checked, as a request for a code is not (../sso/entry.test.ts).
    [`${SERVER}/routes/sso.ts sso`]: ['a session', 'networkRefuses in signingIn'],
    // Portal users have sessions of their own and are no members: the list is not for them.
    [`${SERVER}/portal/routes/index.ts health`]: ['none', 'the state of the process'],
    [`${SERVER}/portal/routes/index.ts bootstrap`]: ['none', 'the portal page before sign-in'],
    [`${SERVER}/portal/routes/index.ts logo`]: ['none', 'the logo'],
    [`${SERVER}/portal/routes/signin.ts signin-start`]: ['none', 'a portal user'],
    [`${SERVER}/portal/routes/signin.ts signin-verify`]: ['none', 'a portal user'],
    [`${SERVER}/portal/routes/signin.ts signout`]: ['none', 'a portal user'],
  };

  it('T12F harden 3: every route module is known to take a session or none', () => {
    const found: string[] = [];
    const files = sources();
    for (const [file, code] of files) {
      for (const stage of code.matchAll(/\bstage\s*[:=]\s*['"`](?:host|open)['"`](?!\s*\|)/g)) {
        const names = [
          ...code.slice(0, stage.index).matchAll(/\bname\s*[:=]\s*['"`]([^'"`]+)['"`]/g),
        ];
        found.push(`${file} ${names.at(-1)?.[1] ?? '?'}`);
      }
    }
    expect(found.sort()).toEqual(Object.keys(MODULES).sort());

    // What the apps mount is what the scan found, however a module is written.
    const names = (portal: boolean) =>
      Object.keys(MODULES)
        .filter((key) => key.includes('/portal/') === portal)
        .map((key) => key.split(' ')[1])
        .sort();
    const mounted = [...routes, brandingColors, designDefault];
    expect(mounted.map((m) => m.name).sort()).toEqual(names(false));
    expect(portalRoutes.map((m) => m.name).sort()).toEqual(names(true));
    const entry = files.get(`${CLIENT}/index.ts`) ?? '';
    expect(entry.match(/createApp\([^;]*;/g)).toEqual([
      'createApp({ routes: [...routes, brandingColors, designDefault] });',
    ]);
    // And beside the modules an app answers under these paths only (the rest is its stages). The
    // audit export passes `authorizeProcedure`, as every call of `/api/rpc` does.
    const direct = new Set(createApp({ routes: [] }).routes.map((r) => r.path));
    for (const stage of ['/*', '*', '/api/*', ...OPEN_ROUTE_LIMITS.map((l) => l.route)]) {
      direct.delete(stage);
    }
    expect([...direct].sort()).toEqual(['/api/audit/export', '/api/auth/*', '/api/rpc/*']);

    // A module said to take none has nothing of a member's session in its file.
    const member =
      /getSession\b|authenticate\(|createHandoffSession|createSupportSession|createSsoSession/;
    for (const [key, [takes]] of Object.entries(MODULES)) {
      const [file = '', name] = key.split(' ');
      if (takes === 'none') expect(files.get(file), name).not.toMatch(member);
    }
  });

  it('T12F harden 3: the modules that take a session, from outside', async () => {
    const w = await workspace();
    await grantTenantFeature(w.tenantId, 'audit.log');
    const app = testApp();
    const net = randomNetwork();
    await setNetworkPolicy(w.tenantId, [net.range]);
    const { session, userId } = w.members.admin;
    const get = (path: string, who: TestSession | null, from = net.outside) =>
      getFrom(app, w.host, path, { from, session: who });

    const token = await handoffTicket('self', userId, w.tenantId);
    const redeemed = await get(`/api/handoff/redeem?token=${token}`, session);
    expect(redeemed.status).toBe(403);
    expect(redeemed.headers.getSetCookie()).toEqual([]);
    // Single sign-on: the two answers of an identity provider and the mailed code. From inside each is
    // read, and refused for what it holds.
    await grantTenantFeature(w.tenantId, 'signin.sso');
    const signOn = (from: string) =>
      Promise.all([
        get(`/api/sso/oidc/callback/${newId()}?code=c&state=s`, null, from),
        ...['/api/sso/saml/acs', '/api/sso/confirm'].map((path) =>
          app.fetch(
            new Request(`https://${w.host}${path}`, {
              method: 'POST',
              headers: { origin: `https://${w.host}`, 'x-forwarded-for': from },
              body: '{}',
              redirect: 'manual',
            }),
          ),
        ),
      ]);
    for (const res of await signOn(net.outside)) {
      expect([res.status, res.headers.getSetCookie()]).toEqual([403, []]);
      expect(await res.json()).toMatchObject({ json: { code: CODE } });
    }
    const read = await signOn(net.inside);
    expect(read.map((res) => res.headers.get('location'))).toEqual([
      '/login?error=sso_state_invalid',
      '/login?error=saml_unsolicited',
      null,
    ]);
    expect([read[2]?.status, await read[2]?.json()]).toEqual([400, { code: 'sso_code_invalid' }]);
    // A real state of this tenant: an unknown one is refused before anyone looks at the session.
    // Its box does not open, so from inside the flow ends at the step after the session.
    const state = newState();
    await platformApi().oauth_state_put(stateHash(state), w.tenantId, newId(), { v: 1 });
    const finish = `${OAUTH_FINISH_PATH}?state=${state}&code=c`;
    const refused = await get(finish, session);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ json: { code: CODE } });
    expect(await platformApi().oauth_state_peek(stateHash(state))).not.toBeNull();
    const passed = await get(finish, session, net.inside);
    expect(passed.headers.get('location')).toBe(
      '/settings/connections?oauth=failed&code=secrets_unavailable',
    );

    // The audit export, a route beside the modules: refused like a call of `audit.list`.
    const day = new Date().toISOString().slice(0, 10);
    const download = `/api/audit/export?from=${day}&to=${day}`;
    const kept = await get(download, session);
    expect(kept.status).toBe(403);
    expect(await kept.json()).toMatchObject({ json: { code: CODE } });
    const file = await get(download, session, net.inside);
    expect(file.status).toBe(200);
    expect(await file.text()).toMatch(/^id,at,/);

    // The sign-in page's data: the same as for a stranger, but for that one word.
    const options = async (who: TestSession | null) =>
      (await get('/api/signin/options', who)).json() as Promise<Record<string, unknown>>;
    const [stranger, own] = [await options(null), await options(session)];
    expect([stranger.session, own.session]).toEqual(['none', 'full']);
    expect({ ...own, session: 'none' }).toEqual(stranger);
  });

  it('T12F harden 9: nothing else reads or makes a session of a member', () => {
    /** What the code may hold, and where. A new line here needs the check of the network first. */
    const CALLS: [string, RegExp, string[]][] = [
      [
        'a session is read',
        // Called, or taken from the instance to be called under another name.
        /\bgetSession\s*\(|\.getSession\b|\[\s*['"`]getSession['"`]/,
        [
          'auth/index.ts', // the definition
          'auth/instance.ts', // who changes something, and where a session was issued
          'middleware/network.ts',
          'middleware/session.ts',
          'routes/signin.ts',
        ],
      ],
      [
        'a hand-off becomes a session',
        /\b(?:createHandoffSession|createSupportSession)\s*\(/,
        ['auth/handoff.ts', 'routes/handoff.ts'],
      ],
      [
        'a single sign-on becomes a session',
        /\bcreateSsoSession\s*\(/,
        ['auth/handoff.ts', 'routes/sso.ts'],
      ],
      ['a session is made', /\bcreateSession\s*\(|\.createSession\b/, ['auth/handoff.ts']],
    ];
    const files = sources();
    for (const [what, call, known] of CALLS) {
      const found = [...files].filter(([, code]) => call.test(code)).map(([file]) => file);
      expect(found.sort(), what).toEqual(known.map((file) => `${SERVER}/${file}`).sort());
    }
    // The scan sees each spelling, and no other name.
    const read = CALLS[0]?.[1] as RegExp;
    for (const text of ['await getSession(r)', 'auth.api.getSession;', "api['getSession']"]) {
      expect(text).toMatch(read);
    }
    expect('readPortalSession(db)').not.toMatch(read);
  });
});

describe('a request that lies about where it comes from', () => {
  it('T12F harden 4: only the trusted entry of the trusted header counts', async () => {
    const w = await workspace();
    const app = testApp();
    const net = randomNetwork();
    const { inside, outside } = net;
    await setNetworkPolicy(w.tenantId, [net.range, '2001:db8:1::/48']);
    const { session } = w.members.admin;
    type Sent = [name: string, value: string][];
    /** The answers of a procedure and of a sign-in route to these headers. */
    const ask = async (sent: Sent) => {
      const request = (path: string, init: RequestInit) => {
        const headers = new Headers({
          origin: `https://${w.host}`,
          cookie: session.cookie,
          'content-type': 'application/json',
        });
        for (const [name, value] of sent) headers.append(name, value);
        return app.fetch(new Request(`https://${w.host}${path}`, { ...init, headers }));
      };
      const me = await request('/api/rpc/me/get', { method: 'POST', body: '{}' });
      const seen = await request('/api/auth/get-session', {});
      return [me.status, seen.status];
    };
    const xff = (value: string): [string, string] => ['x-forwarded-for', value];

    const refused: Sent[] = [
      [],
      [xff(`${inside}, ${outside}`)],
      [xff(`${inside}, ${inside}, ${outside}`)],
      [xff(`${inside},`)],
      [xff(`${inside} ${outside}`)],
      // Two headers are one list, the client's first.
      [xff(inside), xff(outside)],
      ...['x-real-ip', 'forwarded', 'cf-connecting-ip', 'x-vercel-forwarded-for'].flatMap(
        (name): Sent[] => {
          const value = name === 'forwarded' ? `for=${inside}` : inside;
          return [[[name, value]], [xff(outside), [name, value]]];
        },
      ),
      [xff(`${outside}:443`)],
      [xff(`[${inside}]`)],
      [xff(`${inside}:port`)],
      [xff(`for=${inside}`)],
      [xff('2001:db8:2::7')],
      [xff('[2001:db8:2::7]:443')],
      [xff('2001:db8:1::7%eth0')],
      [xff('[2001:db8:1::7%25eth0]:443')],
      [xff(`${inside}%eth0`)],
      [xff(`::ffff:${outside}`)],
      [xff(`::${inside}`)],
      [xff('localhost')],
    ];
    for (const sent of refused) expect(await ask(sent), JSON.stringify(sent)).toEqual([403, 403]);

    const answered: Sent[] = [
      [xff(inside)],
      [xff(`${outside}, ${inside}`)],
      [xff(outside), xff(inside)],
      [xff(inside), ['x-real-ip', outside], ['cf-connecting-ip', outside]],
      [xff(`${inside}:443`)],
      [xff(`::ffff:${inside}`)],
      [xff('[2001:DB8:1::7]:443')],
      [xff('[2001:db8:1::7]')],
    ];
    for (const sent of answered) expect(await ask(sent), JSON.stringify(sent)).toEqual([200, 200]);

    // Behind two proxies: the second from the right, and a chain too short proves nothing.
    vi.stubEnv('TRUSTED_PROXY_HOPS', '2');
    expect(await ask([xff(`${inside}, ${outside}`)])).toEqual([200, 200]);
    expect(await ask([xff(`${inside}, ${outside}, ${inside}`)])).toEqual([403, 403]);
    expect(await ask([xff(inside)])).toEqual([403, 403]);
    vi.stubEnv('TRUSTED_PROXY_HOPS', '1');

    // With the edge's own header configured, that one alone, and never as a list.
    vi.stubEnv('CLIENT_IP_HEADER', 'cf-connecting-ip');
    const edge = (value: string): [string, string] => ['cf-connecting-ip', value];
    expect(await ask([edge(inside), xff(outside)])).toEqual([200, 200]);
    for (const sent of [
      [xff(inside)],
      [edge(outside), xff(inside)],
      [edge(inside), edge(outside)],
      [edge(outside), edge(inside)],
      [edge(''), xff(inside)],
    ]) {
      expect(await ask(sent), JSON.stringify(sent)).toEqual([403, 403]);
    }
  }, 30_000);

  it('T12F harden 10: another spelling of the path or the host is no way round', async () => {
    const w = await workspace();
    const app = testApp(quiet);
    const net = randomNetwork();
    await setNetworkPolicy(w.tenantId, [net.range]);
    const { session } = w.members.admin;
    const rpc = [
      '/api/rpc/me/get',
      '/api/rpc/me/get/',
      '/api/rpc//me/get',
      '/api/rpc/me//get',
      '/api//rpc/me/get',
      '/api/rpc/me%2Fget',
      '/api/rpc/%6De/get',
      '/api/rpc/ME/GET',
      '/api/rpc/x/../me/get',
      '/api/rpc/me/get?data=%7B%7D',
    ];
    const auth = [
      '/api/auth/get-session',
      '/api/auth/get-session/',
      '/api/auth//get-session',
      '/api/auth/get%2Dsession',
      '/api/auth/GET-SESSION',
      '/api/auth/x/../get-session',
      '/api/auth/get-session?disableCookieCache=true',
    ];
    const hosts = [w.host, w.host.toUpperCase(), `${w.host}.`, `${w.host}:8443`];
    for (const host of hosts) {
      for (const path of [...rpc, ...auth]) {
        for (const method of ['GET', 'HEAD', 'POST']) {
          const url = `https://${host}${path}`;
          const res = await app.fetch(
            new Request(url, {
              method,
              headers: {
                origin: new URL(url).origin,
                cookie: session.cookie,
                'content-type': 'application/json',
                'x-forwarded-for': net.outside,
              },
              ...(method === 'POST' ? { body: '{}' } : {}),
            }),
          );
          expect([403, 404], `${method} ${url} answered ${res.status}`).toContain(res.status);
          expect(await res.text()).not.toContain(w.members.admin.email);
        }
      }
    }
    // Control: from inside the plain spellings answer.
    const sent = { from: net.inside, session };
    expect((await callFrom(app, w.host, 'me.get', sent)).status).toBe(200);
    expect((await authFrom(app, w.host, 'GET /get-session', sent)).data).toMatchObject({
      user: { email: w.members.admin.email },
    });
  }, 30_000);

  it("T12F harden 11: a workspace's session taken to another host opens nothing of the workspace", async () => {
    const [w, other] = [await workspace(), await workspace()];
    const app = testApp();
    const net = randomNetwork();
    await setNetworkPolicy(w.tenantId, [net.range]);
    const { session, email } = w.members.admin;
    const sent = { from: net.outside, session };
    for (const host of [APP_HOST, other.host]) {
      const procedure = host === APP_HOST ? 'tenants.mine' : 'me.get';
      expect(await callFrom(app, host, procedure, sent)).toMatchObject({ status: 401 });
      const options = await getFrom(app, host, '/api/signin/options', sent);
      expect(await options.json()).toMatchObject({ session: 'none' });
      const accept = await authFrom(app, host, 'POST /organization/accept-invitation', sent, {
        invitationId: crypto.randomUUID(),
      });
      expect(accept.status).toBeGreaterThanOrEqual(400);
      expect((await authFrom(app, host, 'POST /two-factor/enable', sent)).status).not.toBe(200);
      // What is left (T12FS06, Residual): the person's own account and session, no more.
      const seen = await authFrom(app, host, 'GET /get-session', sent);
      expect(seen.data).toMatchObject({ user: { email } });
      expect(Object.keys(seen.data as object).sort()).toEqual(['session', 'user']);
    }
  });
});

describe('when the list cannot be read', () => {
  it('T12F harden 5: a read that fails or hangs lets no request pass, also not on an old entry', async () => {
    const w = await workspace();
    const net = randomNetwork();
    await setNetworkPolicy(w.tenantId, [net.range]);
    const errors: unknown[] = [];
    const app = testApp({ reportError: (error) => void errors.push(error) });
    const { session, email, userId } = w.members.admin;
    /** One request of every kind; the statuses. */
    const all = async (from: string) => {
      const token = await handoffTicket('self', userId, w.tenantId);
      const answers = [
        await callFrom(app, w.host, 'me.get', { from, session }),
        await authFrom(app, w.host, 'GET /get-session', { from, session }),
        await signInFrom(app, w.host, email, '000000', { from }),
        await getFrom(app, w.host, `/api/handoff/redeem?token=${token}`, { from }),
      ];
      return answers.map((a) => a.status);
    };
    // The entry is there, and holds until its 30 s are over.
    expect((await all(net.inside)).slice(0, 2)).toEqual([200, 200]);
    const ways = {
      rejects: async () => {
        throw new Error('the database is away');
      },
      // Ended by the database's own limit on a statement.
      hangs: (query: Query) => query('select pg_sleep(60)'),
    };
    const expected = { rejects: /the database is away/, hangs: /statement timeout/ };
    vi.stubEnv('TENANT_STATEMENT_TIMEOUT_MS', '400');
    let reads = 0;
    for (const way of ['rejects', 'hangs'] as const) {
      probe.policy = (query) => {
        reads += 1;
        return ways[way](query);
      };
      if (way === 'rejects') {
        expect((await callFrom(app, w.host, 'me.get', { from: net.inside, session })).status).toBe(
          200,
        );
        expect(reads).toBe(0);
        probe.skew += NETWORK_POLICY_TTL_MS;
      }
      for (const from of [net.inside, net.outside]) {
        reads = 0;
        errors.length = 0;
        expect(await all(from), `${way} ${from}`).toEqual([500, 500, 500, 500]);
        expect(reads).toBe(4);
        expect(errors.map(String)).toEqual(errors.map(() => expect.stringMatching(expected[way])));
        expect(errors).toHaveLength(4);
      }
    }
    probe.policy = null;
    expect((await all(net.inside)).slice(0, 2)).toEqual([200, 200]);
    expect(await all(net.outside)).toEqual([403, 403, 403, 403]);
  }, 30_000);

  it('T12F harden 6: a list saved while an older read is under way holds from the next request', async () => {
    const w = await workspace();
    const app = testApp();
    // The old list holds both networks, the new one only the first.
    const now = randomNetwork();
    const gone = anotherNetwork(now);
    await setNetworkPolicy(w.tenantId, [now.range, gone.range]);
    const { session } = w.members.admin;
    const call = (procedure: string, from: string, input?: unknown) =>
      callFrom(app, w.host, procedure, { from, session }, input);

    let release = () => {};
    const released = new Promise<void>((done) => {
      release = done;
    });
    let read = () => {};
    const hasRead = new Promise<void>((done) => {
      read = done;
    });
    let reads = 0;
    // The first read has the old list in hand and is slow to give it back.
    probe.policy = async (query, text, params) => {
      reads += 1;
      const first = reads === 1;
      const rows = await query(text, params);
      if (first) {
        read();
        await released;
      }
      return rows;
    };
    const slow = call('me.get', gone.inside);
    await hasRead;
    const { version } = (await call('signin.networkGet', now.inside)).data as { version: number };
    const saved = await call('signin.networkSet', now.inside, { cidrs: [now.range], version });
    expect(saved.status, JSON.stringify(saved.data)).toBe(200);
    release();
    // Asked before the save, so answered by the list of that moment.
    expect((await slow).status).toBe(200);
    expect(await call('me.get', gone.inside)).toMatchObject(REFUSED);
    expect((await call('me.get', now.inside)).status).toBe(200);
    // The old list was not kept: the requests after the save asked again.
    expect(reads).toBe(3);
  });
});

describe('the staff workspace', () => {
  it("T12F harden 7: its tenant's list holds there as on the tenant's own host", async () => {
    const w = await workspace();
    await overrideFeatures(w.tenantId, { staff: true });
    const alias = workspaceHostname();
    const own = testApp();
    const app = testApp({ workspace: { host: alias, tenantHost: w.host } });
    const { email, session } = w.members.admin;
    const onAlias = await signInAs(email, alias, app);
    const net = randomNetwork();
    const places = [
      { app: own, host: w.host, session },
      { app, host: alias, session: onAlias },
    ];
    // Saved on the workspace's address, it holds on both at once.
    const saved = await callFrom(
      app,
      alias,
      'signin.networkSet',
      { from: net.inside, session: onAlias },
      { cidrs: [net.range] },
    );
    expect(saved.status, JSON.stringify(saved.data)).toBe(200);
    for (const p of places) {
      const outside = { from: net.outside, session: p.session };
      const inside = { from: net.inside, session: p.session };
      expect(await callFrom(p.app, p.host, 'me.get', outside), p.host).toMatchObject(REFUSED);
      expect((await callFrom(p.app, p.host, 'me.get', inside)).status, p.host).toBe(200);
      expect(await authFrom(p.app, p.host, 'GET /get-session', outside)).toMatchObject(REFUSED);
      expect((await authFrom(p.app, p.host, 'GET /get-session', inside)).status).toBe(200);
      const signIn = await signInFrom(p.app, p.host, email, '000000', { from: net.outside });
      expect(signIn).toMatchObject(REFUSED);
    }
    // Neither address takes the session of the other, from inside or outside.
    for (const from of [net.inside, net.outside]) {
      expect((await callFrom(app, alias, 'me.get', { from, session })).status).toBe(401);
    }
    // Emptied on the tenant's own host, both are open again.
    const { version } = saved.data as { version: number };
    const emptied = await callFrom(
      own,
      w.host,
      'signin.networkSet',
      { from: net.inside, session },
      { cidrs: [], version },
    );
    expect(emptied.status, JSON.stringify(emptied.data)).toBe(200);
    for (const p of places) {
      const outside = { from: net.outside, session: p.session };
      expect((await callFrom(p.app, p.host, 'me.get', outside)).status, p.host).toBe(200);
    }
  });
});

describe('a lock-out', () => {
  it('T12F harden 8: an admin whose address changed gets back in with the help of staff', async () => {
    const w = await workspace();
    const { email, session, userId } = w.members.admin;
    const s = instance();
    const office = randomNetwork();
    const away = anotherNetwork(office);
    // The old address alone is in the list; the admin comes from a new one.
    const [oldList, newAddress] = [`${office.inside}/32`, away.inside];
    const newList = `${newAddress}/32`;
    await setNetworkPolicy(w.tenantId, [oldList]);
    const me = async (from: string, who: { cookie: string }) =>
      (await callFrom(s.app, w.host, 'me.get', { from, session: who })).code ?? 'ok';
    const signIn = async (from: string) => {
      await askForCode(s.app, w.host, email);
      const res = await signInFrom(s.app, w.host, email, s.box.codes.get(email) ?? '', { from });
      return { status: res.status, session: { cookie: cookieOf(res.response) } };
    };
    expect(await me(office.inside, session)).toBe('ok');

    // Refused everywhere, also the page the list is on, and out only.
    expect(await me(newAddress, session)).toBe(CODE);
    const locked = { from: newAddress, session };
    expect(await callFrom(s.app, w.host, 'signin.networkGet', locked)).toMatchObject(REFUSED);
    const change = { cidrs: [newList] };
    expect(await callFrom(s.app, w.host, 'signin.networkSet', locked, change)).toMatchObject(
      REFUSED,
    );
    expect((await authFrom(s.app, w.host, 'POST /sign-out', locked)).status).toBe(200);
    expect(await me(office.inside, session)).toBe('UNAUTHENTICATED');
    expect((await signIn(newAddress)).status).toBe(403);

    // Staff switching the key off opens nothing (J-3): the list holds, and the plan cannot end it.
    await overrideFeatures(w.tenantId, { [FEATURE_SIGNIN_NETWORK]: false });
    probe.skew += 30_000;
    expect((await signIn(newAddress)).status).toBe(403);
    await overrideFeatures(w.tenantId, { [FEATURE_SIGNIN_NETWORK]: true });
    probe.skew += 30_000;

    // A support session, which the list does not bind, empties it, with a reason.
    const token = await handoffTicket('support', userId, w.tenantId);
    const redeemed = await s.app.as(null, w.host).get(`/api/handoff/redeem?token=${token}`);
    expect(redeemed.status).toBe(302);
    const support = { from: away.outside, session: { cookie: cookieOf(redeemed) } };
    const kept = await callFrom(s.app, w.host, 'signin.networkGet', support);
    expect(kept.data).toMatchObject({ cidrs: [oldList], active: true });
    const emptying = { cidrs: [], version: (kept.data as { version: number }).version };
    const reason = 'The office moved';
    expect((await callFrom(s.app, w.host, 'signin.networkSet', support, emptying)).status).toBe(
      422,
    );
    const emptied = await callFrom(s.app, w.host, 'signin.networkSet', support, {
      ...emptying,
      reason,
    });
    expect(emptied.status, JSON.stringify(emptied.data)).toBe(200);

    // The admin is in again and saves the corrected list, which holds.
    const back = await signIn(newAddress);
    expect(back.status).toBe(200);
    const sent = { from: newAddress, session: back.session };
    const saved = await callFrom(s.app, w.host, 'signin.networkSet', sent, change);
    expect(saved.status, JSON.stringify(saved.data)).toBe(200);
    expect(await storedNetworkPolicy(w.tenantId)).toEqual([newList]);
    expect(await me(newAddress, back.session)).toBe('ok');
    expect(await me(office.inside, back.session)).toBe(CODE);
    expect((await signIn(office.inside)).status).toBe(403);
    expect((await signIn(newAddress)).status).toBe(200);
    const live = await sql(
      'select 1 from auth.session where user_id = $1::uuid and support_staff_id is null',
      [userId],
    );
    expect(live).toHaveLength(2);
  });
});

describe('what the reviews left open', () => {
  it('T12F harden 12: an enrolment refused from outside does not undo the one confirmed inside', async () => {
    const w = await workspace();
    const { email, userId } = w.members.viewer;
    // The features are read by the router (TS6DS10c) and then by the session hook, between the
    // library's mark on the person and the refusal: the moment another request may confirm the same
    // authenticator.
    let meanwhile = async () => {};
    let reads = 0;
    const s = instance(['password', 'totp'], async () => {
      reads += 1;
      if (reads === 2) await meanwhile();
      return [FEATURE_SIGNIN_NETWORK, 'signin.methods', 'signin.policy'];
    });
    const router = authRouter(s.auth);
    const jar = new Jar();
    const send = async (from: string | null, route: string, body: unknown = {}) => {
      const res = await authFrom(
        router,
        w.host,
        route,
        { from, session: { cookie: jar.header() } },
        body,
      );
      jar.take(res.response);
      return res;
    };
    await askForCode(router, w.host, email);
    const otp = s.box.codes.get(email);
    expect((await send(null, 'POST /sign-in/email-otp', { email, otp })).status).toBe(200);
    const enabled = await send(null, 'POST /two-factor/enable');
    const { totpURI } = enabled.data as { totpURI: string };
    const secret = base32.decode(new URL(totpURI).searchParams.get('secret') as string);
    const net = randomNetwork();
    await setNetworkPolicy(w.tenantId, [net.range]);
    const marked = async () =>
      (
        await sql('select two_factor_enabled as on from auth."user" where id = $1::uuid', [userId])
      ).at(0)?.on;
    const verify = async () => {
      reads = 0;
      const { right: code } = await totpCodes(secret as Uint8Array);
      return send(net.outside, 'POST /two-factor/verify-totp', { code });
    };

    // Control: confirmed by nobody, the mark is taken back.
    expect(await verify()).toMatchObject(REFUSED);
    expect(await marked()).toBe(false);

    meanwhile = async () => {
      await sql('update auth.two_factor set verified = true where user_id = $1::uuid', [userId]);
    };
    expect(await verify()).toMatchObject(REFUSED);
    expect(reads).toBe(2);
    expect(await marked()).toBe(true);
  });
});
