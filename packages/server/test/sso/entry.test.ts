// The entry of company sign-on once a workspace has a network allow-list (T12F) and while its
// database cannot answer (TS7A, TS6A): the second merge of main into track T12E. From outside the
// list none of the three ways that end in a session gives one, and nothing is used up, mailed or made,
// so the same request works from inside. A lost connection and a tenant on the move are the answers
// `SERVICE_UNAVAILABLE` and `TENANT_MOVING` of the whole API, for the directory feed too: never a
// session, never a refused sign-in. One workspace on a real app, the stand-in identity provider, and
// the real network policy.
import { EventEmitter } from 'node:events';
import { createServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { getTenantDb } from '@erp/db';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { getRequestListener } from '@hono/node-server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import { findOrCreateUser, isMember } from '../../src/auth/index.ts';
import { FEATURE_SIGNIN_NETWORK } from '../../src/network-policy.ts';
import { createScimToken } from '../../src/scim/tokens.ts';
import { type SsoConnection, saveSsoConnection } from '../../src/sso/connections.ts';
import { testApp } from '../../src/testing.ts';
import { randomNetwork, setNetworkPolicy } from '../network/support.ts';
import { crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';
import { type FencingRelay, fencingRelay } from '../request-path/fencing-relay.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import {
  authorizeOidc,
  authorizeSaml,
  type Form,
  getFrom,
  IDP,
  location,
  noCallbackYet,
  oidcCallbackOf,
  type Provider,
  postAcs,
  registerClient,
  rows,
  sessionCookie,
  setCookieOf,
  sql,
  startOidc,
  startProvider,
  startSaml,
  userOf,
  verifyDomain,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/** Called when the work of a link-code mail begins: its first step is this look-up. */
const mailBegins = vi.hoisted(() => vi.fn<(tenantId: string) => void>());
vi.mock('@erp/db', async (original) => {
  const real = await original<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) => {
      const api = real.platformApi(...args);
      const look: typeof api.email_tenant_info = (tenantId) => {
        mailBegins(tenantId);
        return api.email_tenant_info(tenantId);
      };
      return { ...api, email_tenant_info: look };
    },
  };
});

const DOMAIN = `${unique('entry')}.test`;
const actor = { userId: null, staffId: null, requestId: 'sso-entry-test' };
const reported: { code?: string }[] = [];
const app = testApp({ reportError: (error) => void reported.push(error as never) });
const net = randomNetwork();
let provider: Provider;
let asked: string[] = [];
let a: Workspace;
/** The workspace whose directory feed is on: there a sign-on adds nobody. */
let fed: Workspace;
let oidc: SsoConnection;
let saml: SsoConnection;
let scim: { authorization: string };
const relays: FencingRelay[] = [];

const email = () => `${unique('p')}@${DOMAIN}`;
const from = (address: string | null, cookie = ''): Record<string, string> => ({
  ...(address === null ? {} : { 'x-forwarded-for': address }),
  ...(cookie ? { cookie } : {}),
});

/** One way in, begun: `finish` posts or follows the provider's answer from `address`. */
interface Begun {
  finish(address?: string | null, through?: typeof app): Promise<Response>;
}
async function byOidc(address: string, sub = unique('sub')): Promise<Begun> {
  const { url, cookie } = await startOidc(app, a, oidc);
  const res = await provider.ask('POST', `${IDP}/control/next`, {
    provider: 'oidc:acme',
    sub,
    email: address,
    emailVerified: true,
  });
  expect(res.status).toBe(200);
  const path = await authorizeOidc(provider, url);
  return {
    finish: async (at = net.inside, through = app) =>
      getFrom(through, a.host, path, from(at, cookie)),
  };
}
async function bySaml(address: string): Promise<Begun> {
  const { url, cookie } = await startSaml(app, a, saml);
  const form: Form = await authorizeSaml(provider, { nameId: address }, url, a);
  return {
    finish: async (at = net.inside, through = app) =>
      postAcs(through, a, form, cookie, IDP, from(at)),
  };
}
const WAYS = [
  ['OpenID Connect', byOidc],
  ['SAML', bySaml],
] as const;

const confirm = (body: unknown, address: string | null = net.inside, through = app) =>
  through.fetch(
    new Request(`https://${a.host}/api/sso/confirm`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: `https://${a.host}`,
        ...from(address),
      },
      body: JSON.stringify(body),
    }),
  );
/** A sign-in of somebody who has an account: the link and its mailed code. */
async function waiting(address: string): Promise<{ id: string; code: string }> {
  await findOrCreateUser(address);
  const res = await (await byOidc(address)).finish();
  const page = new URL(location(res), `https://${a.host}`);
  expect(page.pathname).toBe('/sso-confirm');
  await afterAnswerDone();
  const code = /\b\d{6}\b/.exec((await readFakeInbox(address)).at(-1)?.subject ?? '')?.[0];
  return { id: page.searchParams.get('id') ?? '', code: code ?? '' };
}
const directory = (method: string, path: string, body?: unknown, through = app) =>
  through.fetch(
    new Request(`https://${fed.host}/api/scim/v2${path}`, {
      method,
      headers: {
        ...scim,
        // A cloud directory's own address, in nobody's list.
        ...from(net.outside),
        ...(body === undefined ? {} : { 'content-type': 'application/scim+json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
const newUser = (userName: string) => ({
  schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
  userName,
  active: true,
});

/** What a sign-in may leave behind: sessions, links, spent answers, and rows of the audit log. */
async function traces() {
  const [sessions] = await sql<{ n: number }>(
    'select count(*)::int as n from auth.session where tenant_id = $1::uuid',
    [a.tenantId],
  );
  const [kept] = await rows(
    a,
    `select (select count(*)::int from tenant.sso_identities where tenant_id = $1::uuid) as identities,
            (select count(*)::int from tenant.sso_link_codes where tenant_id = $1::uuid) as codes,
            (select coalesce(sum(attempts), 0)::int from tenant.sso_link_codes
              where tenant_id = $1::uuid) as attempts,
            (select count(*)::int from tenant.sso_replay where tenant_id = $1::uuid) as spent,
            (select count(*)::int from tenant.audit_log where tenant_id = $1::uuid) as audit,
            (select count(*)::int from tenant.audit_log_v2 where tenant_id = $1::uuid) as audit_v2`,
  );
  return { sessions: sessions?.n, ...kept };
}
async function errorOf(res: Response) {
  const text = await res.text();
  expect(setCookieOf(res, 'session_token')).toEqual([]);
  expect(res.headers.get('location')).toBeNull();
  const { json } = JSON.parse(text) as { json: { code: string } };
  return { status: res.status, code: json.code, retryAfter: res.headers.get('retry-after') };
}
const REFUSED = { status: 403, code: 'NETWORK_NOT_ALLOWED', retryAfter: null };
const MOVING = { status: 503, code: 'TENANT_MOVING', retryAfter: '30' };
const UNAVAILABLE = { status: 503, code: 'SERVICE_UNAVAILABLE', retryAfter: '60' };

/** Sets the hosting row of the workspace (null removes it), as the move tools do. */
const setState = (state: string | null, w: Workspace = a) =>
  withConn('migrator', 'tenant', (c) =>
    c.query('select hosting.set_state($1::uuid, $2::text, null)', [w.tenantId, state]),
  );
/** `run` on an app whose platform database ends the connection of the statements `fenced` names. */
async function fenced<T>(names: string, run: (through: typeof app) => Promise<T>): Promise<T> {
  const relay = await fencingRelay('client', (text) => text.includes(names));
  relays.push(relay);
  const [[name, url]] = Object.entries(relay.env) as [[string, string]];
  const before = process.env[name];
  process.env[name] = url;
  try {
    const result = await run(app);
    expect(relay.ended()).toBeGreaterThan(0);
    return result;
  } finally {
    if (before === undefined) delete process.env[name];
    else process.env[name] = before;
  }
}

beforeAll(async () => {
  provider = await startProvider();
  setEgressForTests({
    check: (url, policy) => provider.egress.check(url, policy),
    request: (req, policy) => {
      asked.push(req.url);
      return provider.egress.request(req, policy);
    },
  });
  const [sso, feed] = await Promise.all([
    seedPlan(['core', 'signin.sso', FEATURE_SIGNIN_NETWORK]),
    seedPlan(['core', 'signin.scim', FEATURE_SIGNIN_NETWORK]),
  ]);
  [a, fed] = await Promise.all([crmWorkspace(sso), crmWorkspace(feed)]);
  await Promise.all([a, fed].map((w) => verifyDomain(w, DOMAIN)));
  scim = {
    authorization: `Bearer ${(await createScimToken(fed.db, actor, 'directory')).token}`,
  };
  const client = await provider.ask('POST', `${IDP}/control/oidc-client`, {
    issuer: 'acme',
    clientId: 'client-1',
    clientSecret: 'the-client-secret',
    redirectUris: [noCallbackYet(a.host)],
  });
  expect(client.status).toBe(200);
  const made = await provider.askJson('POST', `${IDP}/control/saml-idp`, { name: 'acme' });
  const db = getTenantDb(a.tenantId);
  const common = { status: 'active' as const, defaultRoleIds: [ROLE_IDS.viewer] };
  const settings = {
    oidc: {
      issuer: `${IDP}/oidc/acme`,
      clientId: 'client-1',
      clientSecret: 'the-client-secret',
    },
    saml: {
      entityId: made.entityId ?? '',
      ssoUrl: made.ssoUrl ?? '',
      certificates: [made.certificate ?? ''],
    },
  };
  const roles = (ids: readonly string[]) => [...ids];
  oidc = await saveSsoConnection(
    db,
    actor,
    { ...common, protocol: 'oidc', name: 'Acme OIDC', oidc: settings.oidc },
    roles,
  );
  // The connection's own redirect address, known once it is saved.
  await registerClient(provider, settings.oidc, [oidcCallbackOf(a.host, oidc)]);
  saml = await saveSsoConnection(
    db,
    actor,
    { ...common, protocol: 'saml', name: 'Acme SAML', saml: settings.saml },
    roles,
  );
  await Promise.all([a, fed].map((w) => setNetworkPolicy(w.tenantId, [net.range])));
  vi.spyOn(console, 'error').mockImplementation(() => {});
}, 180_000);

afterEach(async () => {
  asked = [];
  reported.length = 0;
  await setState(null);
  await setState(null, fed);
});

afterAll(async () => {
  vi.restoreAllMocks();
  setEgressForTests(null);
  for (const relay of relays) await relay.stop();
  await provider.close();
}, 30_000);

describe("from outside the workspace's networks", () => {
  it.each(WAYS)(
    '%s: 403, nobody is made and nothing used up; from inside it signs in',
    async (_name, way) => {
      const who = email();
      const begun = await way(who);
      asked = [];
      const before = await traces();
      // An address the list does not hold, and none at all.
      for (const address of [net.outside, null]) {
        const res = await begun.finish(address);
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(res.headers.get('referrer-policy')).toBe('no-referrer');
        // Not even the state cookie is touched.
        expect(res.headers.getSetCookie()).toEqual([]);
        expect(await errorOf(res)).toEqual(REFUSED);
      }
      expect(asked).toEqual([]);
      expect(await userOf(who)).toBeUndefined();
      expect(await traces()).toEqual(before);

      const inside = await begun.finish();
      expect(location(inside)).toBe('/');
      const session = { cookie: sessionCookie(inside) };
      // And the session it gave is no way round the list either.
      const me = (address: string) =>
        app.fetch(
          new Request(`https://${a.host}/api/rpc/me/get`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              origin: `https://${a.host}`,
              ...from(address, session.cookie),
            },
            body: '{}',
          }),
        );
      expect((await me(net.inside)).status).toBe(200);
      expect((await me(net.outside)).status).toBe(403);
    },
  );

  it.each(WAYS)('%s: no code is mailed to somebody who has an account', async (_name, way) => {
    const who = email();
    await findOrCreateUser(who);
    const begun = await way(who);
    const before = await traces();
    expect(await errorOf(await begun.finish(net.outside))).toEqual(REFUSED);
    await afterAnswerDone();
    expect(await readFakeInbox(who)).toEqual([]);
    expect(await traces()).toEqual(before);
    expect(location(await begun.finish())).toMatch(/^\/sso-confirm\?/);
    await afterAnswerDone();
    expect(await readFakeInbox(who)).toHaveLength(1);
  });

  /** Turns of the event loop: work that does not wait for the answer begins within two. */
  const turns = async () => {
    for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
  };

  it.each(WAYS)('%s: the code is mailed only once the answer has been sent', async (_name, way) => {
    const who = email();
    await findOrCreateUser(who);
    const begun = await way(who);
    // The response of the Node server the request came from, not written yet.
    const outgoing = Object.assign(new EventEmitter(), {
      writableFinished: false,
      destroyed: false,
    });
    mailBegins.mockClear();
    const answer = await begun.finish(net.inside, {
      ...app,
      fetch: (request) => app.fetch(request, { outgoing }),
    });
    expect(location(answer)).toMatch(/^\/sso-confirm\?/);
    await turns();
    // Not even begun: that the mail is not there yet would also be so of one on its way.
    expect(mailBegins).not.toHaveBeenCalled();
    expect(await readFakeInbox(who)).toEqual([]);
    outgoing.emit('finish');
    await afterAnswerDone();
    expect(mailBegins.mock.calls).toEqual([[a.tenantId]]);
    expect(await readFakeInbox(who)).toHaveLength(1);
  });

  it.each(WAYS)('%s: the same through the listener of the product', async (_name, way) => {
    const who = email();
    await findOrCreateUser(who);
    const begun = await way(who);
    const events: string[] = [];
    mailBegins.mockClear();
    mailBegins.mockImplementation(() => void events.push('mail begun'));
    vi.mocked(console.error).mockClear();
    const server = createServer(
      getRequestListener(async (request, env) => {
        const response = await app.fetch(request, env);
        events.push('answered');
        await turns();
        return response;
      }),
    );
    server.prependListener('request', (_req, res) => {
      res.once('finish', () => events.push('sent'));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const answer = await begun.finish(net.inside, {
        ...app,
        fetch: async (request) => {
          const { pathname, search, host } = new URL(request.url);
          const body = await request.text();
          return new Promise<Response>((resolve, reject) => {
            httpRequest(
              {
                host: '127.0.0.1',
                port,
                path: pathname + search,
                method: request.method,
                headers: { ...Object.fromEntries(request.headers), host },
              },
              (res) => {
                res.resume();
                const headers = { location: res.headers.location ?? '' };
                res.on('end', () =>
                  resolve(new Response(null, { status: res.statusCode, headers })),
                );
              },
            )
              .on('error', reject)
              .end(body);
          });
        },
      });
      expect(location(answer)).toMatch(/^\/sso-confirm\?/);
      await afterAnswerDone();
      expect(events).toEqual(['answered', 'sent', 'mail begun']);
      // By the tie to its answer, not by the wait for every open one.
      expect(console.error).not.toHaveBeenCalled();
      expect(await readFakeInbox(who)).toHaveLength(1);
    } finally {
      mailBegins.mockReset();
      server.closeAllConnections();
      server.close();
    }
  });

  it('the confirmation: 403 for the right code and a wrong one, no try is counted, and it works inside', async () => {
    const link = await waiting(email());
    const before = await traces();
    expect(await errorOf(await confirm(link, net.outside))).toEqual(REFUSED);
    expect(await errorOf(await confirm({ ...link, code: 'x' }, net.outside))).toEqual(REFUSED);
    expect(await errorOf(await confirm(link, null))).toEqual(REFUSED);
    expect(await traces()).toEqual(before);
    const res = await confirm(link);
    expect(res.status).toBe(200);
    expect(sessionCookie(res)).not.toBe('');
  });

  it('what makes no session is not asked: the start, the metadata, the sign-in options and the directory feed', async () => {
    const get = (path: string) => getFrom(app, a.host, path, from(net.outside));
    expect(location(await get(`/api/sso/start?connection=${oidc.id}`))).toContain(
      `${IDP}/oidc/acme/authorize`,
    );
    expect((await get(`/api/sso/saml/metadata/${saml.id}`)).status).toBe(200);
    expect((await get('/api/signin/options')).status).toBe(200);
    const made = await directory('POST', '/Users', newUser(email()));
    expect(made.status, await made.clone().text()).toBe(201);
    expect(made.headers.getSetCookie()).toEqual([]);
  });

  it('a workspace without the feature signin.network is asked for the list it kept (J-3)', async () => {
    const plan = await seedPlan(['core', 'signin.sso']);
    const b = await crmWorkspace(plan);
    await setNetworkPolicy(b.tenantId, [net.range]);
    const callback = (address: string) =>
      getFrom(app, b.host, `/api/sso/oidc/callback/${oidc.id}`, from(address));
    expect(await errorOf(await callback(net.outside))).toEqual(REFUSED);
    expect(location(await callback(net.inside))).toBe('/login?error=sso_state_invalid');
  });
});

describe('a workspace on the move (TENANT_MOVING)', () => {
  it.each(WAYS)(
    '%s: 503 and no session, whether its database refuses all or only writes',
    async (_name, way) => {
      for (const state of ['restored', 'read_only']) {
        const who = email();
        const begun = await way(who);
        const before = await traces();
        await setState(state);
        expect(await errorOf(await begun.finish()), state).toEqual(MOVING);
        await setState(null);
        expect(await traces()).toEqual(before);
      }
      expect(reported).toEqual([]);
    },
  );

  it('an answer that was not read yet signs in once the move is over', async () => {
    const begun = await bySaml(email());
    await setState('restored');
    expect(await errorOf(await begun.finish())).toEqual(MOVING);
    await setState(null);
    expect(location(await begun.finish())).toBe('/');
  });

  it('the start and the confirmation; the code still works afterwards', async () => {
    const link = await waiting(email());
    for (const state of ['restored', 'read_only']) {
      await setState(state);
      expect(await errorOf(await confirm(link)), state).toEqual(MOVING);
    }
    await setState('restored');
    expect(
      await errorOf(await getFrom(app, a.host, `/api/sso/start?connection=${oidc.id}`)),
    ).toEqual(MOVING);
    await setState(null);
    expect((await confirm(link)).status).toBe(200);
  });

  it('the directory feed: 503 with Retry-After for a read and a write, never a 401 or a 404', async () => {
    const userName = email();
    await setState('restored', fed);
    expect(await errorOf(await directory('GET', '/Users'))).toEqual(MOVING);
    await setState('read_only', fed);
    expect(await errorOf(await directory('POST', '/Users', newUser(userName)))).toEqual(MOVING);
    await setState(null, fed);
    expect((await directory('POST', '/Users', newUser(userName))).status).toBe(201);
    expect(reported).toEqual([]);
  });
});

describe('while the database refuses connections (SERVICE_UNAVAILABLE)', () => {
  it.each(WAYS)(
    '%s: 503, no session and no refused sign-in, wherever the connection is lost',
    async (_name, way) => {
      // Finding the person; the membership; the session.
      for (const names of ['auth_user_by_email', 'auth_member_insert', 'auth_session_insert']) {
        const begun = await way(email());
        const { sessions } = await traces();
        reported.length = 0;
        const res = await fenced(names, (through) => begun.finish(net.inside, through));
        expect(await errorOf(res), names).toEqual(UNAVAILABLE);
        expect(
          reported.map((e) => e.code),
          names,
        ).toEqual(['57P01']);
        expect((await traces()).sessions, names).toBe(sessions);
      }
    },
  );

  it('the confirmation: 503 while the code is unused; 500 once it is, for the same code cannot work again', async () => {
    const who = email();
    const link = await waiting(who);
    const early = await fenced('auth_user_get', (through) => confirm(link, net.inside, through));
    expect(await errorOf(early)).toEqual(UNAVAILABLE);

    const { sessions } = await traces();
    const late = await fenced('auth_session_insert', (through) =>
      confirm(link, net.inside, through),
    );
    expect(await errorOf(late)).toEqual({
      status: 500,
      code: 'INTERNAL_SERVER_ERROR',
      retryAfter: null,
    });
    expect((await traces()).sessions).toBe(sessions);
    const again = await confirm(link);
    expect([again.status, await again.json()]).toEqual([400, { code: 'sso_code_invalid' }]);
  });

  it('the directory feed: 503 with Retry-After; the same request succeeds afterwards', async () => {
    const userName = email();
    const post = (through = app) => directory('POST', '/Users', newUser(userName), through);
    for (const names of ['auth_user_by_email', 'auth_member_insert']) {
      reported.length = 0;
      expect(await errorOf(await fenced(names, post)), names).toEqual(UNAVAILABLE);
      expect(
        reported.map((e) => e.code),
        names,
      ).toEqual(['57P01']);
    }
    expect((await post()).status).toBe(201);
    const user = await userOf(userName);
    expect(await isMember(fed.tenantId, user?.id ?? '')).toBe(true);
  });
});
