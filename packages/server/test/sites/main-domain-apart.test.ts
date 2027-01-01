// The owner's own website lies on the main domain, beside the app on `app.` and the staff console on
// `admin.` (TWS12S04, autobuild/SPEC.md Q45.1209): the one exception to D1 of docs/design/part-45.md.
// For a browser the three are one site, so `SameSite` cookies travel from a page there to the other two.
// Here is what still keeps them apart, read from real answers:
//   (a) no cookie of the client app, the portal, a sign-in of any kind, the hand-over or the staff
//       console names a `Domain`, and no source could make one that does; no passkey is for the main
//       domain;
//   (b) a request with the origin of the main domain that is to change something is refused by each
//       API, with a valid session too, and no procedure that changes something answers to `GET`;
//   (c) no answer lets a page of the main domain read it;
//   (d) the site app sets no cookie, and its `Strict-Transport-Security` speaks for no other name.
//
// The main domain is this file's own, so that no other file meets a website there.
import { readdirSync, readFileSync } from 'node:fs';
import { contract, contractToJson, portalContract } from '@erp/api-contract';
import { getTenantDb } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import type { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startIdpMock } from '../../../../tools/idp-mock/server.mjs';
import { adminContract } from '../../../api-contract-admin/src/index.ts';
import { createAdminApp } from '../../../server-admin/src/app.ts';
import { changesSomething } from '../../../server-admin/src/audit.ts';
import { staffPasskeyRpId } from '../../../server-admin/src/auth/index.ts';
import { totpCode } from '../../../server-admin/src/auth/totp.ts';
import {
  cookiesOf,
  createStaffUser,
  signInWithEmailCode,
  staffTestAuth,
  verifyAuthenticatorCode,
} from '../../../server-admin/src/testing.ts';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { passkeyRpId } from '../../src/auth/instance.ts';
import { PORTAL_DOMAINS, requestDomainOn, WORKSPACE_DOMAINS } from '../../src/custom-domains.ts';
import { ORIGIN_EXEMPT_ROUTES } from '../../src/middleware/common.ts';
import { portalDomain } from '../../src/portal/domain.ts';
import { PORTAL_COOKIE } from '../../src/portal/session.ts';
import {
  INBOX_WIDGET_MESSAGES_PATH,
  INBOX_WIDGET_SESSION_PATH,
} from '../../src/routes/inbox-widget.ts';
import { createSiteApp } from '../../src/sites/app.ts';
import { siteDomainsOn } from '../../src/sites/domains.ts';
import { PREVIEW_PATH } from '../../src/sites/preview.ts';
import { BASE_SITE_ROUTES } from '../../src/sites/routes.ts';
import { saveSsoConnection } from '../../src/sso/connections.ts';
import { SAML_ACS_PATH } from '../../src/sso/saml.ts';
import { portalApp, seedPortalUser, seedTenant, testApp } from '../../src/testing.ts';
import { Jar, socialSetup } from '../auth/social-support.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import {
  authorizeOidc,
  getFrom,
  IDP,
  noCallbackYet,
  oidcCallbackOf,
  type Provider,
  registerClient,
  startOidc,
  startProvider,
  startSaml,
  verifyDomain,
} from '../sso/support.ts';
import { ask, example, linkTo, type Online, onlineSite, SITES } from './serve-support.ts';
import { nameSite, removeSiteNames } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const MAIN = `${unique('main')}.example.test`;
const APP = `app.${MAIN}`;
const ADMIN = `admin.${MAIN}`;
/** What a browser sends from a page there; `null` from one in a frame without an origin. */
const ORIGINS = [`https://${MAIN}`, `https://www.${MAIN}`, 'null'];

type Fetch = (request: Request) => Response | Promise<Response>;
interface Side {
  /** Where the browser sends it, and who answers there. */
  host: string;
  fetch: Fetch;
  cookie: string;
}

/** The lines of every cookie an answer of this file set, by where it came from. */
const lines = new Map<string, string[]>();
function seen<T extends Response>(from: string, res: T): T {
  lines.set(from, [...(lines.get(from) ?? []), ...res.headers.getSetCookie()]);
  return res;
}

const request = (
  side: Pick<Side, 'host' | 'cookie'>,
  method: string,
  path: string,
  origin: string | null,
  body?: unknown,
): Request =>
  new Request(`https://${side.host}${path}`, {
    method,
    redirect: 'manual',
    headers: {
      ...(side.cookie ? { cookie: side.cookie } : {}),
      ...(origin === null ? {} : { origin }),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const rpc = (procedure: string): string => `/api/rpc/${procedure.replaceAll('.', '/')}`;

const client = testApp();
const portal = portalApp();
const email = `${unique('person')}@example.test`;
const portalEmail = `${unique('portal')}@example.test`;
let admin: Hono;
let site: Online;
let workspace: Awaited<ReturnType<typeof seedTenant>>;
let provider: Provider;
/** Sessions of a person on `app.` and on a workspace, of a portal user and of a staff member. */
const sides = {} as Record<'app' | 'workspace' | 'portal' | 'staff', Side>;

/** Signs the person in by code, as a browser on `host` does; the cookies they then have. */
async function codeSignIn(from: string, host: string): Promise<string> {
  const post = async (path: string, body: unknown) => {
    const side = { host, cookie: '' };
    const res = await client.fetch(
      request(side, 'POST', `/api/auth${path}`, `https://${host}`, body),
    );
    expect(res.status, path).toBe(200);
    return seen(from, res);
  };
  const since = Date.now();
  await post('/email-otp/send-verification-otp', { email, type: 'sign-in' });
  const mail = (await readFakeInboxSince(email, since)).at(-1);
  const otp = mail?.subject.match(/\b\d{6}\b/)?.[0];
  return cookiesOf(await post('/sign-in/email-otp', { email, otp }));
}

beforeAll(async () => {
  vi.stubEnv('APP_DOMAIN', MAIN);
  vi.stubEnv('TENANT_DOMAIN', 'erp.test');
  vi.stubEnv('SITES_DOMAIN', SITES);
  const plan = await seedPlan(['core', 'signin.sso']);
  workspace = await seedTenant({ subdomain: unique('apart'), plan, users: [email] });
  const staff = { host: workspace.host, fetch: client.fetch };
  sides.app = { host: APP, fetch: client.fetch, cookie: await codeSignIn('client', APP) };
  sides.workspace = { ...staff, cookie: await codeSignIn('client', workspace.host) };

  await seedPortalUser({ tenantId: workspace.tenantId, email: portalEmail, status: 'active' });
  const portalHost = `${workspace.subdomain}.${portalDomain()}`;
  const visitor = portal.as(null, portalHost);
  const since = Date.now();
  const start = seen(
    'portal',
    await visitor.post('/api/portal/signin/start', { email: portalEmail }),
  );
  const { challengeId } = (await start.json()) as { challengeId: string };
  const code = (await readFakeInboxSince(portalEmail, since))
    .at(-1)
    ?.subject.match(/\b\d{6}\b/)?.[0];
  const verified = seen(
    'portal',
    await visitor.post('/api/portal/signin/verify', { challengeId, code }),
  );
  expect(verified.status).toBe(200);
  sides.portal = { host: portalHost, fetch: portal.fetch, cookie: cookiesOf(verified) };

  admin = createAdminApp({ staffAuth: staffTestAuth() }) as unknown as Hono;
  const member = await createStaffUser('owner');
  const first = await signInWithEmailCode(member.email);
  const second = await verifyAuthenticatorCode(totpCode(String(member.totpSecret)), first.cookie);
  seen('staff', first.res);
  expect(seen('staff', second.res).status).toBe(200);
  sides.staff = { host: ADMIN, fetch: (r) => admin.fetch(r), cookie: second.cookie };

  site = await onlineSite(example('consultancy'));
  for (const host of [MAIN, `www.${MAIN}`])
    await nameSite(site.t.tenantId, site.siteId, host, 'custom');

  provider = await startProvider();
  setEgressForTests({
    check: (url, policy) => provider.egress.check(url, policy),
    request: (req, policy) => provider.egress.request(req, policy),
  });
}, 180_000);
afterAll(async () => {
  setEgressForTests(null);
  await provider?.close();
  await removeSiteNames();
}, 30_000);

/** Every source of the product, by its path. */
const sources = (() => {
  const root = new URL('../../../../', import.meta.url);
  const found: [path: string, text: string][] = [];
  for (const [group, folders] of [
    ['packages', ['src']],
    ['apps', ['src', 'server']],
  ] as const) {
    for (const name of readdirSync(new URL(`${group}/`, root))) {
      for (const folder of folders) {
        const at = `${group}/${name}/${folder}`;
        let files: string[];
        try {
          files = readdirSync(new URL(`${at}/`, root), { recursive: true, encoding: 'utf8' });
        } catch {
          continue;
        }
        for (const file of files) {
          if (!/\.(?:ts|tsx|mjs|js)$/.test(file)) continue;
          found.push([`${at}/${file}`, readFileSync(new URL(`${at}/${file}`, root), 'utf8')]);
        }
      }
    }
  }
  return found;
})();

describe('nobody can ask for the main domain', () => {
  it('each of the three surfaces refuses it and all below it, also while a website has it', async () => {
    const actor = { userId: null, staffId: null, requestId: 'main-domain-apart' };
    const surfaces = [WORKSPACE_DOMAINS, PORTAL_DOMAINS, siteDomainsOn(site.siteId)];
    for (const tenantId of [site.t.tenantId, workspace.tenantId]) {
      for (const name of [MAIN, `www.${MAIN}`, APP, ADMIN, `mail.${MAIN}`, `a.b.${MAIN}`]) {
        for (const surface of surfaces) {
          for (const hostname of [name, `${name.toUpperCase()}.`]) {
            await expect(
              requestDomainOn(surface, tenantId, actor, hostname),
              `${surface.label} ${hostname}`,
            ).rejects.toMatchObject({ code: 'RESERVED_HOSTNAME' });
          }
        }
      }
    }
  });
});

describe('(a) no cookie is shared with the main domain', () => {
  it('the hand-over from app. to a workspace, and signing out', async () => {
    // A sign-in of its own: the signing out below ends the session it was handed over from as well.
    const from = { ...sides.app, cookie: await codeSignIn('client', APP) };
    const asked = await client.fetch(
      request(from, 'POST', rpc('tenants.handoff'), `https://${APP}`, {
        json: { tenantId: workspace.tenantId },
      }),
    );
    expect(asked.status).toBe(200);
    const url = new URL(
      (JSON.stringify(await asked.json()).match(/https:[^"]*redeem[^"]*/) ?? [''])[0],
    );
    const redeemed = seen(
      'hand-over',
      await client.fetch(
        request({ host: url.host, cookie: '' }, 'GET', url.pathname + url.search, null),
      ),
    );
    expect(redeemed.status).toBe(302);
    const side = { host: workspace.host, cookie: cookiesOf(redeemed) };
    const out = await client.fetch(
      request(side, 'POST', '/api/auth/sign-out', `https://${workspace.host}`, {}),
    );
    expect(seen('client', out).status).toBe(200);
  });

  it('single sign-on by OpenID Connect and by SAML', async () => {
    await verifyDomain(workspace, 'example.test');
    const actor = { userId: null, staffId: null, requestId: 'main-domain-apart' };
    const one = { clientId: unique('client'), clientSecret: 'the-client-secret' };
    const issuer = `${IDP}/oidc/acme`;
    const db = getTenantDb(workspace.tenantId);
    await registerClient(provider, one, [noCallbackYet(workspace.host)]);
    const oidc = await saveSsoConnection(
      db,
      actor,
      { protocol: 'oidc', name: 'One', status: 'active', oidc: { issuer, ...one } },
      (ids) => [...ids],
    );
    await registerClient(provider, one, [oidcCallbackOf(workspace.host, oidc)]);
    const who = { sub: unique('sub'), email: `${unique('p')}@example.test`, emailVerified: true };
    await provider.ask('POST', `${IDP}/control/next`, { provider: 'oidc:acme', ...who });
    const begun = await startOidc(client, workspace, oidc);
    seen('single sign-on', begun.res);
    const back = await authorizeOidc(provider, begun.url);
    const signedIn = await getFrom(client, workspace.host, back, { cookie: begun.cookie });
    expect(seen('single sign-on', signedIn).headers.get('location')).toBe('/');

    const made = await provider.askJson('POST', `${IDP}/control/saml-idp`, { name: 'acme' });
    const saml = {
      entityId: made.entityId ?? '',
      ssoUrl: made.ssoUrl ?? '',
      certificates: [made.certificate ?? ''],
    };
    const two = await saveSsoConnection(
      db,
      actor,
      { protocol: 'saml', name: 'Two', status: 'active', saml },
      (ids) => [...ids],
    );
    seen('single sign-on', (await startSaml(client, workspace, two)).res);
  });

  it('a sign-in at Google', async () => {
    const mock = await startIdpMock({ port: 0 });
    try {
      const social = socialSetup(mock);
      const who = { sub: unique('sub'), email: `${unique('g')}@example.test`, emailVerified: true };
      const { started, callback } = await social.signIn(new Jar(), 'google', who, {
        remember: true,
      });
      seen('provider', started);
      expect(seen('provider', callback).status).toBe(302);
    } finally {
      await mock.close();
    }
  });

  it('signing out of the portal and of the staff console', async () => {
    const other = await signInWithEmailCode((await createStaffUser('support')).email);
    seen('staff', other.res);
    for (const [from, path] of [
      ['portal', '/api/portal/signout'],
      ['staff', '/api/auth/sign-out'],
    ] as const) {
      // Without a session, so that the cases below keep theirs: the cookie is cleared all the same.
      const side = { ...sides[from], cookie: '' };
      const res = await side.fetch(request(side, 'POST', path, `https://${side.host}`, {}));
      expect(seen(from, res).status, from).toBe(200);
    }
  });

  it('every cookie of these answers is for its own host alone', () => {
    const names = Object.fromEntries(
      [...lines].map(([from, all]) => [
        from,
        [
          ...new Set(all.map((line) => line.split('=')[0]?.replace(/^__(?:Secure|Host)-/, ''))),
        ].sort(),
      ]),
    );
    // Each way really set its own.
    expect(names.client).toContain('erp.session_token');
    expect(names['hand-over']).toEqual(['erp.browser', 'erp.session_token']);
    expect(names['single sign-on']).toEqual(
      expect.arrayContaining(['erp.session_token', 'erp.sso_saml', 'erp.sso_state']),
    );
    expect(names.provider).toEqual(
      expect.arrayContaining(['erp.session_token', 'erp.signin_step']),
    );
    expect(names.portal).toEqual([PORTAL_COOKIE]);
    expect(names.staff).toEqual(
      expect.arrayContaining(['erp_admin.session_token', 'erp_admin.two_factor']),
    );
    const shared = [...lines.values()]
      .flat()
      .filter((line) => /;\s*domain\s*(?:=|;|$)/i.test(line));
    expect(shared).toEqual([]);
  });

  it('no source can set a cookie for more than its own host', () => {
    const SETS = /set-cookie|setCookie|deleteCookie|document\.cookie|cookieStore|cookiePrefix/;
    const setting = sources.filter(([, text]) => SETS.test(text));
    // Both sign-in libraries and our own cookies are among what was searched.
    expect(setting.map(([path]) => path)).toEqual(
      expect.arrayContaining([
        'packages/server-admin/src/auth/instance.ts',
        'packages/server/src/auth/handoff.ts',
        'packages/server/src/auth/instance.ts',
        'packages/server/src/auth/signin-step.ts',
        'packages/server/src/portal/session.ts',
        'packages/server/src/sso/state.ts',
      ]),
    );
    const code = (text: string) =>
      text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const wrong = [
      // A line of `Set-Cookie` written by hand.
      ...sources.filter(([, text]) => /;\s*domain=/i.test(code(text))),
      // The library's switch for it, in any state but off.
      ...sources.filter(([, text]) =>
        /crossSubDomainCookies(?!\s*:\s*\{\s*enabled\s*:\s*false\s*\})/.test(code(text)),
      ),
      // The attribute, where cookies are set.
      ...setting.filter(([, text]) => /\bdomain\b['"]?\s*[:,}]/i.test(code(text))),
    ].map(([path]) => path);
    expect(wrong).toEqual([]);
    for (const path of ['packages/server', 'packages/server-admin']) {
      const text = sources.find(([at]) => at === `${path}/src/auth/instance.ts`)?.[1];
      expect(text, path).toMatch(/crossSubDomainCookies: \{ enabled: false \}/);
    }
  });
});

describe('(a) no passkey is for the main domain', () => {
  it('each is bound to its own host: a page may ask for those of its own name and of the ones above it', () => {
    expect([passkeyRpId(), staffPasskeyRpId()]).toEqual([APP, ADMIN]);
  });
});

describe('(b) a page of the main domain changes nothing', () => {
  const handoff = () => ({ json: { tenantId: workspace.tenantId } });
  const nobody = '0190f200-0000-7000-8000-00000000c0de';
  const stop = {
    json: { tenantId: nobody, siteId: nobody, code: 'other', reason: 'from the main domain' },
  };
  /** A change each side may make, and what it answers when its own page asks. */
  const CHANGES: [side: keyof typeof sides, path: string, body: () => unknown, own: number][] = [
    ['app', rpc('tenants.handoff'), handoff, 200],
    ['app', '/api/auth/sign-out', () => ({}), 200],
    ['workspace', '/api/auth/sign-out', () => ({}), 200],
    ['portal', '/api/portal/signout', () => ({}), 200],
    // No company of this id: the call was let in, and it changes nothing.
    ['staff', rpc('staff.sites.stop'), () => stop, 404],
    ['staff', '/api/auth/sign-out', () => ({}), 200],
  ];

  it.each(CHANGES)(
    '%s %s is refused with a valid session, and not from its own page',
    async (key, path, body, own) => {
      const side = sides[key];
      for (const origin of ORIGINS) {
        const res = await side.fetch(request(side, 'POST', path, origin, body()));
        expect(res.status, origin).toBe(403);
        expect(await res.json(), origin).toMatchObject({ json: { code: 'FORBIDDEN' } });
        expect(res.headers.getSetCookie(), origin).toEqual([]);
      }
      // The session was not ended by any of them: the last call is its own.
      const res = await side.fetch(request(side, 'POST', path, `https://${side.host}`, body()));
      expect(res.status).toBe(own);
    },
  );

  it('a form of a page there is refused as well', async () => {
    const side = { ...sides.app, cookie: await codeSignIn('client', APP) };
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data']) {
      const sent = new Request(`https://${APP}${rpc('tenants.handoff')}`, {
        method: 'POST',
        headers: { cookie: side.cookie, origin: `https://${MAIN}`, 'content-type': type },
        body: JSON.stringify(handoff()),
      });
      expect((await client.fetch(sent)).status, type).toBe(403);
    }
  });

  it('the one sign-in answer that may come from another page signs nobody in without its proof', async () => {
    // Beside the two routes of the website chat (below), the only one the origin check lets through.
    expect([...ORIGIN_EXEMPT_ROUTES]).toEqual([`POST ${SAML_ACS_PATH}`]);
    const side = { ...sides.workspace, cookie: await codeSignIn('client', workspace.host) };
    for (const origin of ORIGINS) {
      const res = await client.fetch(
        new Request(`https://${side.host}${SAML_ACS_PATH}`, {
          method: 'POST',
          redirect: 'manual',
          headers: {
            cookie: side.cookie,
            origin,
            'content-type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({ SAMLResponse: btoa('<Response/>'), RelayState: 'x' }),
        }),
      );
      expect(res.status, origin).toBe(302);
      expect(res.headers.get('location'), origin).toBe('/login?error=saml_unsolicited');
      const set = res.headers.getSetCookie().filter((line) => line.includes('session_token'));
      expect(set, origin).toEqual([]);
    }
    const still = await client.fetch(request(side, 'GET', '/api/auth/get-session', null));
    expect(await still.json()).toMatchObject({ user: { email } });
  });

  /** Every method the procedures of a contract name; undefined where one names none. */
  function methodsOf(node: unknown): (string | undefined)[] {
    const procedure = (node as { '~orpc'?: { route: { method?: string } } })['~orpc'];
    const found = procedure
      ? [procedure.route.method]
      : Object.values(node as object).flatMap((child) => methodsOf(child));
    return [...new Set(found)];
  }

  it('no procedure that changes something answers to GET, which carries no origin', async () => {
    const session = { host: APP, cookie: await codeSignIn('client', APP) };
    const on = { host: workspace.host, cookie: await codeSignIn('client', workspace.host) };
    const changes = contractToJson(contract)
      .procedures.filter((p) => (p.meta as unknown as { effect: string }).effect !== 'read')
      .map((p) => p.path);
    expect(changes.length).toBeGreaterThan(100);
    // What the router goes by: a procedure answers to GET only when its contract says so, and none does.
    for (const one of [contract, adminContract, portalContract]) {
      expect(methodsOf(one)).toEqual([undefined]);
    }
    const data = `?data=${encodeURIComponent(JSON.stringify(handoff()))}`;
    for (const path of changes) {
      for (const side of [session, on]) {
        const res = await client.fetch(request(side, 'GET', rpc(path) + data, null));
        // Not there, not allowed, or not by this method.
        expect([403, 404, 405], `${path} ${res.status}`).toContain(res.status);
      }
    }
    // The one that would succeed is refused for its method: no address, whoever asks.
    const res = await client.fetch(request(session, 'GET', rpc('tenants.handoff') + data, null));
    expect(res.status).toBe(404);
    const own = request(session, 'POST', rpc('tenants.handoff'), `https://${APP}`, handoff());
    expect((await client.fetch(own)).status).toBe(200);
    const member = await createStaffUser('owner');
    const first = await signInWithEmailCode(member.email);
    const { cookie } = await verifyAuthenticatorCode(
      totpCode(String(member.totpSecret)),
      first.cookie,
    );
    for (const { path } of contractToJson(adminContract).procedures) {
      if (!changesSomething(path)) continue;
      const answer = await admin.fetch(request({ host: ADMIN, cookie }, 'GET', rpc(path), null));
      expect(answer.status, path).toBe(404);
    }
    for (const [fetch, side] of [
      [client.fetch, session],
      [(r: Request) => admin.fetch(r), { host: ADMIN, cookie }],
    ] as const) {
      const out = await fetch(request(side, 'GET', '/api/auth/sign-out', null));
      expect(out.status).toBe(404);
    }
  }, 60_000);
});

describe('(c) a page of the main domain reads nothing', () => {
  const allows = (res: Response): string[] =>
    [...res.headers.keys()].filter((name) => name.startsWith('access-control-'));

  it('no answer of an API, with a session or without, has a header that lets it', async () => {
    const app = { ...sides.app, cookie: await codeSignIn('client', APP) };
    const on = { ...sides.workspace, cookie: await codeSignIn('client', workspace.host) };
    const ASKED: [Side, string[]][] = [
      [app, ['/api/health', '/api/signin/options', '/api/auth/get-session', rpc('tenants.mine')]],
      [on, ['/api/auth/get-session', '/api/manifest.webmanifest', rpc('me.get'), '/api/nowhere']],
      [sides.portal, ['/api/portal/bootstrap', '/api/health', '/api/nowhere']],
      [
        sides.staff,
        ['/api/health', '/api/design/default', '/api/auth/get-session', rpc('staff.me')],
      ],
    ];
    for (const [side, paths] of ASKED) {
      for (const path of paths) {
        for (const cookie of [side.cookie, '']) {
          for (const method of ['GET', 'POST', 'OPTIONS']) {
            for (const origin of ORIGINS) {
              const body = method === 'POST' ? {} : undefined;
              const sent = request({ host: side.host, cookie }, method, path, origin, body);
              if (method === 'OPTIONS') sent.headers.set('access-control-request-method', 'POST');
              const res = await side.fetch(sent);
              expect(allows(res), `${method} ${side.host}${path} ${origin}`).toEqual([]);
            }
          }
        }
      }
    }
  }, 60_000);

  it('only the website chat is made for pages of other hosts, and it never takes a cookie', async () => {
    const naming = sources
      .filter(([path]) => /^(?:packages\/server(?:-admin)?\/src|apps\/[^/]+\/server)\//.test(path))
      .filter(([, text]) => /hono\/cors|['"]access-control-allow-origin/i.test(text))
      .map(([path]) => path);
    expect(naming).toEqual(['packages/server/src/routes/inbox-widget.ts']);
    for (const path of [INBOX_WIDGET_SESSION_PATH, INBOX_WIDGET_MESSAGES_PATH]) {
      const sent = request(sides.app, 'OPTIONS', path, `https://${MAIN}`);
      sent.headers.set('access-control-request-method', 'POST');
      const asked = await client.fetch(sent);
      // Without this header a browser sends no cookie, and shows no answer to a request with one.
      expect(asked.headers.get('access-control-allow-credentials')).toBeNull();
      // Nor does a session help: what counts is the key or token of a chat.
      const res = await client.fetch(request(sides.app, 'POST', path, `https://${MAIN}`, {}));
      expect([res.status >= 400, allows(res)], path).toEqual([true, []]);
    }
  });
});

describe('(d) the website on the main domain', () => {
  it('sets no cookie and speaks for no name but its own in Strict-Transport-Security', async () => {
    const app = createSiteApp({ routes: BASE_SITE_ROUTES });
    const token = await linkTo(site.t, site.versionId);
    const statuses = new Set<number>();
    for (const host of [MAIN, `www.${MAIN}`]) {
      for (const path of [
        '/',
        '/robots.txt',
        '/sitemap.xml',
        '/no-such-page',
        '/_s/nothing',
        '/_s/ticket',
        `${PREVIEW_PATH}${token}`,
      ]) {
        for (const method of ['GET', 'HEAD', 'POST', 'OPTIONS']) {
          const res = await ask(app, `https://${host}${path}`, {
            method,
            // What a browser that is signed in on `app.` can have for the whole domain: nothing of it
            // is read, and nothing comes back.
            headers: { cookie: `${sides.app.cookie}; erp=1`, origin: `https://${APP}` },
          });
          const label = `${method} ${host}${path}`;
          statuses.add(res.status);
          expect(res.headers.getSetCookie(), label).toEqual([]);
          expect(res.headers.get('strict-transport-security'), label).toBe('max-age=31536000');
          expect(allowsCredentials(res), label).toBe(false);
        }
      }
    }
    // The page itself was among them, and so was what is not there.
    expect([...statuses]).toEqual(expect.arrayContaining([200, 404]));
  });

  const allowsCredentials = (res: Response): boolean =>
    res.headers.has('access-control-allow-credentials');

  it('runs no script but its own, and lies in no frame', async () => {
    const res = await ask(createSiteApp({ routes: BASE_SITE_ROUTES }), `https://${MAIN}/`);
    expect(res.status).toBe(200);
    const policy = res.headers.get('content-security-policy') ?? '';
    for (const part of ["script-src 'self'", "base-uri 'none'", "frame-ancestors 'none'"]) {
      expect(policy.split('; ')).toContain(part);
    }
  });
});
