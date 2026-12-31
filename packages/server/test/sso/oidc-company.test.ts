// Whose account an OpenID Connect sign-on proves (`src/sso/issuer.ts`, `src/sso/oidc.ts`,
// `src/sso/identity.ts`): the rule for Google's organisations, for an address the provider did not
// confirm, for the issuers that are a company's own and for Microsoft's address of personal accounts.
// Through the routes, with the real library and gate and the stand-in `idp.test`. An issuer the
// stand-in cannot be (Google, Microsoft, Okta, a host of the workspace) is one whose discovery document
// the test answers itself: its endpoints are the stand-in's, and so is the `iss` of its tokens.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import { findOrCreateUser } from '../../src/auth/index.ts';
import {
  type SaveSsoConnection,
  type SsoConnection,
  saveSsoConnection,
} from '../../src/sso/connections.ts';
import { testApp } from '../../src/testing.ts';
import { crmWorkspace } from '../procedures/support.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import {
  authorizeOidc,
  getFrom,
  IDP,
  location,
  noCallbackYet,
  oidcCallbackOf,
  type Provider,
  postConfirm,
  rows,
  sessionCookie,
  setCookieOf,
  sql,
  startOidc,
  startProvider,
  type Tenant,
  userOf,
  verifyDomain,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const GOOGLE = 'https://accounts.google.com';
const PERSONAL_MICROSOFT =
  'https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0';
const DOMAIN = `${unique('corp')}.test`;
const SECOND = `${unique('second')}.test`;
/** Entered in the workspace, not verified. */
const ENTERED = `${unique('entered')}.test`;
const SECRET = 'the-client-secret';
const actor = { userId: null, staffId: null, requestId: 'oidc-company-test' };

const app = testApp();
let provider: Provider;
let a: Tenant;
let warnings: string[] = [];
/** Discovery documents the test answers itself, by address. */
const documents = new Map<string, Record<string, unknown>>();

// ---------- the identity provider ----------

/** A connection with the issuer of the stand-in that answers for it, and its client there. */
interface Connected {
  c: SsoConnection;
  name: string;
  clientId: string;
}
interface Person {
  sub: string;
  email: string;
  /** Further claims of the ID token, as they are. */
  claims?: Record<string, unknown>;
}
const person = (claims?: Record<string, unknown>, email = `${unique('p')}@${DOMAIN}`): Person => ({
  sub: unique('sub'),
  email,
  ...(claims === undefined ? {} : { claims }),
});

/** Answers `issuer`'s discovery with the endpoints of the stand-in's issuer `name`. */
function answerFor(issuer: string, name: string, typed = issuer): void {
  const at = `${IDP}/oidc/${name}`;
  documents.set(`${typed}/.well-known/openid-configuration`, {
    issuer,
    authorization_endpoint: `${at}/authorize`,
    token_endpoint: `${at}/token`,
    jwks_uri: `${at}/jwks`,
    id_token_signing_alg_values_supported: ['RS256'],
  });
}
const register = (name: string, clientId: string, redirect: string, tokenIssuer?: string) =>
  provider.askJson('POST', `${IDP}/control/oidc-client`, {
    issuer: name,
    clientId,
    clientSecret: SECRET,
    redirectUris: [redirect],
    ...(tokenIssuer === undefined ? {} : { tokenIssuer }),
  });

/**
 * An active connection to `issuer`; left out: the stand-in's own, which says nothing of itself.
 * `named`: the issuer its discovery document names, where that is another one than was typed.
 */
async function connect(
  issuer?: string,
  over: Partial<SaveSsoConnection> = {},
  named = issuer,
): Promise<Connected> {
  const name = unique('idp');
  const clientId = unique('client');
  await register(name, clientId, noCallbackYet(a.host), named);
  if (issuer !== undefined) answerFor(named ?? issuer, name, issuer);
  const c = await saveSsoConnection(
    getTenantDb(a.tenantId),
    actor,
    {
      protocol: 'oidc',
      name,
      status: 'active',
      oidc: { issuer: issuer ?? `${IDP}/oidc/${name}`, clientId, clientSecret: SECRET },
      ...over,
    },
    (ids) => [...ids],
  );
  await register(name, clientId, oidcCallbackOf(a.host, c), named);
  return { c, name, clientId };
}
/** Stores the administrator's statement, past the check of the save. */
const state = ({ c }: Connected) =>
  rows(
    a,
    `update tenant.sso_connections set oidc_company_only = true
      where tenant_id = $1::uuid and id = $2::uuid`,
    [c.id],
  );

// ---------- a sign-in ----------

/** Start, provider, callback; `before` runs while the browser is at the provider. */
async function signIn(to: Connected, who: Person, before?: () => Promise<unknown>) {
  await provider.askJson('POST', `${IDP}/control/next`, { provider: `oidc:${to.name}`, ...who });
  const { url, cookie } = await startOidc(app, a, to.c);
  const back = await authorizeOidc(provider, url);
  await before?.();
  return getFrom(app, a.host, back, { cookie });
}
const sessionsOf = async (email: string) =>
  (
    await sql<{ n: number }>(
      `select count(*)::int as n from auth.session s join auth."user" u on u.id = s.user_id
        where u.email = $1`,
      [email],
    )
  )[0]?.n;

/** The answer signs a person in who was made just now, with a session. */
async function signedIn(res: Response, who: Person) {
  expect(location(res)).toBe('/');
  expect(sessionCookie(res)).not.toBe('');
  expect(await userOf(who.email)).toMatchObject({ email_verified: true });
  expect(await sessionsOf(who.email)).toBe(1);
}
/** The answer is the refusal `code`: no session, nobody made, no mail, no address in the log. */
async function refusedNew(res: Response, code: string, who: Person) {
  expect(location(res)).toBe(`/login?error=${code}`);
  expect(setCookieOf(res, 'session_token')).toEqual([]);
  expect(await userOf(who.email)).toBeUndefined();
  await afterAnswerDone();
  expect(await readFakeInbox(who.email)).toEqual([]);
  expect(warnings.join('\n')).not.toContain(who.email);
}
/** The answer asks for a code, mailed to `to`; the code gives a session. */
async function byCode(res: Response, to: string) {
  const page = new URL(location(res), `https://${a.host}`);
  expect(page.pathname).toBe('/sso-confirm');
  expect(sessionCookie(res)).toBe('');
  await afterAnswerDone();
  const mails = await readFakeInbox(to);
  expect(mails).toHaveLength(1);
  const code = /\b\d{6}\b/.exec(mails[0]?.subject ?? '')?.[0] ?? '';
  const done = await postConfirm(app, a, { id: page.searchParams.get('id'), code });
  expect(done.status).toBe(200);
  expect(sessionCookie(done)).not.toBe('');
  expect(await sessionsOf(to)).toBe(1);
}

beforeAll(async () => {
  provider = await startProvider();
  setEgressForTests({
    check: (url, policy) => provider.egress.check(url, policy),
    request: async (req, policy) => {
      const document = documents.get(req.url);
      if (!document) return provider.egress.request(req, policy);
      return {
        status: 200,
        headers: { 'content-type': 'application/json' },
        body: new TextEncoder().encode(JSON.stringify(document)),
        address: '93.184.216.34',
        ms: 1,
        call: { method: req.method, host: new URL(req.url).hostname, path: '/' },
      };
    },
  });
  a = await crmWorkspace(await seedPlan(['core', 'signin.sso']));
  await verifyDomain(a, DOMAIN);
  await verifyDomain(a, SECOND);
  await rows(
    a,
    `insert into tenant.sso_domains (tenant_id, domain, token) values ($1::uuid, $2, 'token')`,
    [ENTERED],
  );
  vi.spyOn(console, 'warn').mockImplementation((...args) => void warnings.push(args.join(' ')));
}, 180_000);

afterEach(() => {
  warnings = [];
});

afterAll(async () => {
  vi.restoreAllMocks();
  setEgressForTests(null);
  await provider?.close();
}, 30_000);

describe('Google', () => {
  const NOT_COMPANY = 'sso_account_not_company';

  it('an account without hd and with a verified address of the domain is refused, and nobody is made', async () => {
    const google = await connect(GOOGLE);
    const who = person({ email_verified: true });
    await refusedNew(await signIn(google, who), NOT_COMPANY, who);
    for (const hd of [null, '', true, [DOMAIN]]) {
      const odd = person({ email_verified: true, hd });
      await refusedNew(await signIn(google, odd), NOT_COMPANY, odd);
    }
  });

  it('hd of another organisation is refused, also as sub.<domain> and x<domain>', async () => {
    const google = await connect(GOOGLE);
    for (const hd of [`${unique('other')}.test`, `sub.${DOMAIN}`, `x${DOMAIN}`, `${DOMAIN}.`]) {
      const who = person({ email_verified: true, hd });
      await refusedNew(await signIn(google, who), NOT_COMPANY, who);
      expect(warnings.join('\n')).not.toContain(hd);
    }
  });

  it('hd that is only entered here, not verified, is refused', async () => {
    const who = person({ email_verified: true, hd: ENTERED });
    await refusedNew(await signIn(await connect(GOOGLE), who), NOT_COMPANY, who);
  });

  it('a known subject whose token has no hd is refused, no session', async () => {
    const google = await connect(GOOGLE);
    const who = person({ email_verified: true, hd: DOMAIN });
    await signedIn(await signIn(google, who), who);
    const res = await signIn(google, { ...who, claims: { email_verified: true } });
    expect(location(res)).toBe(`/login?error=${NOT_COMPANY}`);
    expect(setCookieOf(res, 'session_token')).toEqual([]);
    expect(await sessionsOf(who.email)).toBe(1);
  });

  it('hd of a verified domain signs a new person in, also in capitals and for a second verified domain', async () => {
    const google = await connect(GOOGLE);
    for (const hd of [DOMAIN, DOMAIN.toUpperCase(), SECOND]) {
      const who = person({ email_verified: true, hd });
      await signedIn(await signIn(google, who), who);
    }
  });

  it('a new person with hd but without email_verified is refused', async () => {
    const who = person({ hd: DOMAIN });
    await refusedNew(await signIn(await connect(GOOGLE), who), 'sso_email_unproven', who);
  });

  it('the statement companyOnly set in the database replaces neither hd nor email_verified', async () => {
    const google = await connect(GOOGLE);
    await state(google);
    const who = person({ email_verified: true });
    await refusedNew(await signIn(google, who), NOT_COMPANY, who);
    const other = person({ hd: DOMAIN });
    await refusedNew(await signIn(google, other), 'sso_email_unproven', other);
  });
});

describe('an issuer that does not say whose it is', () => {
  it('without email_verified a new person is refused sso_email_unproven, nobody is made, no mail', async () => {
    const who = person();
    await refusedNew(await signIn(await connect(), who), 'sso_email_unproven', who);
  });

  it('without email_verified a known subject still signs in', async () => {
    const idp = await connect();
    const who = person({ email_verified: true });
    await signedIn(await signIn(idp, who), who);
    const res = await signIn(idp, { sub: who.sub, email: who.email });
    expect(location(res)).toBe('/');
    expect(sessionCookie(res)).not.toBe('');
    expect(await sessionsOf(who.email)).toBe(2);
  });

  it('without email_verified an existing person gets the mailed code, and a session after it', async () => {
    const who = person();
    await findOrCreateUser(who.email);
    await byCode(await signIn(await connect(), who), who.email);
  });

  it('without email_verified somebody the directory names gets the mailed code', async () => {
    const account = `${unique('account')}@${DOMAIN}`;
    const userId = await findOrCreateUser(account);
    const who = person();
    await rows(
      a,
      `insert into tenant.directory_users (tenant_id, id, user_id, user_name)
       values ($1::uuid, $2::uuid, $3::uuid, $4)`,
      [newId(), userId, who.email],
    );
    await byCode(await signIn(await connect(), who), account);
    expect(await userOf(who.email)).toBeUndefined();
  });

  it('email_verified as true or the text "true" proves the address', async () => {
    const idp = await connect();
    for (const email_verified of [true, 'true', 'TRUE']) {
      const who = person({ email_verified });
      await signedIn(await signIn(idp, who), who);
    }
  });

  it.each([
    ['null', null],
    ['1', 1],
    ['"yes"', 'yes'],
    ['empty text', ''],
    ['an object', {}],
    ['a list', [true]],
  ])('email_verified as %s does not', async (_name, value) => {
    const who = person({ email_verified: value });
    await refusedNew(await signIn(await connect(), who), 'sso_email_unproven', who);
  });

  it('email_verified false is refused sso_email_unproven, also with the statement and for a known subject', async () => {
    const idp = await connect();
    const known = person({ email_verified: true });
    await signedIn(await signIn(idp, known), known);
    const stated = await connect();
    await state(stated);
    for (const email_verified of [false, 'false', 'False']) {
      for (const at of [idp, stated]) {
        const who = person({ email_verified });
        await refusedNew(await signIn(at, who), 'sso_email_unproven', who);
      }
      const res = await signIn(idp, { ...known, claims: { email_verified } });
      expect(location(res)).toBe('/login?error=sso_email_unproven');
      expect(setCookieOf(res, 'session_token')).toEqual([]);
    }
    expect(await sessionsOf(known.email)).toBe(1);
  });

  it('an address from a mapped claim is not proved by email_verified', async () => {
    const idp = await connect(undefined, { claimMap: { email: 'upn' } });
    const upn = `${unique('upn')}@${DOMAIN}`;
    const who = person({ email_verified: true, upn });
    await refusedNew(await signIn(idp, who), 'sso_email_unproven', { ...who, email: upn });
    expect(await userOf(who.email)).toBeUndefined();
  });

  it('the statement lets a new person in without the claim, also by a mapped one', async () => {
    const idp = await connect();
    await state(idp);
    const who = person();
    await signedIn(await signIn(idp, who), who);
    const mapped = await connect(undefined, { claimMap: { email: 'upn' } });
    await state(mapped);
    const upn = `${unique('upn')}@${DOMAIN}`;
    await signedIn(await signIn(mapped, person({ upn })), { ...who, email: upn });
  });
});

describe("the company's own issuer", () => {
  it.each([
    ['an Entra directory', `https://login.microsoftonline.com/${newId()}/v2.0`],
    ['an Okta organisation', `https://${unique('acme')}.okta.com`],
    ['an issuer below a verified domain', `https://id.${DOMAIN}/realms/staff`],
  ])('%s needs no claim', async (_name, issuer) => {
    const who = person();
    await signedIn(await signIn(await connect(issuer), who), who);
  });

  it.each([
    ['a longer name than Okta', 'https://acme.okta.com.evil.test'],
    ['a name that ends as Okta does', 'https://evil-okta.com'],
    ['a name that ends as a verified domain does', `https://x${DOMAIN}`],
    ['a host below a domain that is only entered', `https://id.${ENTERED}`],
  ])('%s only looks like one and needs the claim', async (_name, issuer) => {
    const who = person();
    await refusedNew(await signIn(await connect(issuer), who), 'sso_email_unproven', who);
  });
});

describe("Microsoft's address for personal accounts", () => {
  it.each([
    ['as consumers', 'https://login.microsoftonline.com/consumers/v2.0'],
    ['as its GUID', PERSONAL_MICROSOFT],
  ])('%s: not saved active, no start, no answer', async (_name, typed) => {
    const to = await connect();
    const move = (issuer: string) =>
      rows(
        a,
        `update tenant.sso_connections set oidc_issuer = $3
          where tenant_id = $1::uuid and id = $2::uuid`,
        [to.c.id, issuer],
      );
    // For Microsoft's host the library takes the issuer of the document, whatever was typed.
    answerFor(PERSONAL_MICROSOFT, to.name, typed);
    const callback = oidcCallbackOf(a.host, to.c);
    await register(to.name, to.clientId, callback, PERSONAL_MICROSOFT);
    // An answer already on its way when the connection is that one.
    const who = person({ email_verified: true });
    const res = await signIn(to, who, () => move(typed));
    await refusedNew(res, 'sso_provider_unavailable', who);
    const start = await getFrom(app, a.host, `/api/sso/start?connection=${to.c.id}`);
    expect(location(start)).toBe('/login?error=sso_provider_unavailable');
    await expect(connect(typed, {}, PERSONAL_MICROSOFT)).rejects.toMatchObject({
      issues: [{ path: 'oidc.issuer', code: 'oidc_discovery_failed' }],
    });
  });
});
