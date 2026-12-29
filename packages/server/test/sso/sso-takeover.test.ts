// T12ES10: the takeover matrix of company sign-on (KPI KS5; docs/design/part-12.md 2.17, 5.4; Q12.58).
// Every refusal row attacks through the routes and counts `auth.session` before and after, for the
// person and for both workspaces: no refused answer opens a session.
//
// A and B have a verified domain of their own and an active OpenID Connect and SAML connection each,
// all at one provider with one key: nothing but the product's own checks tells an answer for A from
// one for B. The libraries, the identity rules, the session hook and the database are the real ones;
// the stand-in `idp.test` (tools/idp-mock) and the seam of the outgoing calls are the only
// stand-ins. The person of a row is `known` wherever the row allows it: signed in by the same
// connection just before, so the same answer without its fault would open a session.
import { getTenantDb } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WRAPPED_NAME_ID } from '../../../../tools/idp-mock/saml.mjs';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import { addOrganizationMember, findOrCreateUser, isMember } from '../../src/auth/index.ts';
import { platformAppHost } from '../../src/domain.ts';
import {
  type SaveSsoConnection,
  type SsoConnection,
  saveSsoConnection,
} from '../../src/sso/connections.ts';
import {
  encodeSsoState,
  readSsoState,
  SSO_SAML_COOKIE,
  SSO_STATE_COOKIE,
  type SsoState,
} from '../../src/sso/state.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import {
  authorizeOidc,
  authorizeSaml,
  getFrom,
  IDP,
  location,
  noCallbackYet,
  oidcCallbackOf,
  type Provider,
  postAcs,
  postConfirm,
  registerClient,
  rows,
  sessionCookie,
  setCookieOf,
  sql,
  startOidc,
  startProvider,
  startSaml,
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

const APP = platformAppHost();
const actor = { userId: null, staffId: null, requestId: 'sso-takeover-test' };

type Protocol = 'oidc' | 'saml';
const PROTOCOLS: Protocol[] = ['oidc', 'saml'];
interface Workspace extends Tenant {
  domain: string;
  /** The address of the owner, in `domain`. */
  admin: string;
  oidc: SsoConnection;
  saml: SsoConnection;
}
/** Who signs in at the provider; `sub` is the subject, the NameID with SAML. */
interface Person {
  sub: string;
  email: string;
  emailVerified: boolean;
  fault?: string;
}

const app = testApp();
let provider: Provider;
let a: Workspace;
let b: Workspace;
let warnings: string[] = [];

const person = (w: Workspace, over: Partial<Person> = {}): Person => ({
  sub: unique('sub'),
  email: `${unique('p')}@${w.domain}`,
  emailVerified: true,
  ...over,
});

// ---------- a sign-in, stopped where the provider sends the browser back ----------

async function oidcAnswer(w: Workspace, who: Person) {
  await provider.askJson('POST', `${IDP}/control/next`, { provider: 'oidc:acme', ...who });
  const { url, cookie } = await startOidc(app, w, w.oidc);
  const path = await authorizeOidc(provider, url);
  const state = readSsoState(cookie, w.host);
  if (!state) throw new Error('no state');
  return { path, cookie, state };
}
async function samlAnswer(w: Workspace, { sub, ...who }: Person) {
  const { url, cookie, state } = await startSaml(app, w, w.saml);
  const form = await authorizeSaml(provider, { nameId: sub, ...who }, url, w);
  return { form, cookie, state };
}
const callback = (host: string, path: string, cookie = '') =>
  getFrom(app, host, path, cookie ? { cookie } : {});

/** The whole way: start, provider, callback or ACS. */
async function signIn(w: Workspace, protocol: Protocol, who: Person): Promise<Response> {
  if (protocol === 'oidc') {
    const { path, cookie } = await oidcAnswer(w, who);
    return callback(w.host, path, cookie);
  }
  const { form, cookie } = await samlAnswer(w, who);
  return postAcs(app, w, form, cookie);
}
/** Asserts that the answer signed someone in. */
function signedIn(res: Response): Response {
  expect(location(res)).toBe('/');
  expect(sessionCookie(res)).not.toBe('');
  return res;
}
/** A person the connection knows, with one open session. */
async function known(w: Workspace, protocol: Protocol): Promise<Person> {
  const who = person(w);
  signedIn(await signIn(w, protocol, who));
  expect((await sessions(who.email)).person).toBe(1);
  return who;
}

/** A cookie this server signed, holding another state than the one it gave out. */
const sealed = (state: SsoState, protocol: Protocol = 'oidc') =>
  `${protocol === 'oidc' ? SSO_STATE_COOKIE : SSO_SAML_COOKIE}=${encodeSsoState(state, protocol)}`;

const xmlOf = (form: { SAMLResponse?: string }) =>
  Buffer.from(form.SAMLResponse ?? '', 'base64').toString('utf8');

// ---------- what a refusal leaves ----------

/** The sessions of the person of an address, and those on either workspace. */
async function sessions(email: string): Promise<{ person: number; workspaces: number }> {
  const [row] = await sql<{ person: number; workspaces: number }>(
    `select count(*) filter (where u.email = $1)::int as person,
            count(*) filter (where s.tenant_id = any($2::uuid[]))::int as workspaces
       from auth.session s join auth."user" u on u.id = s.user_id`,
    [email, [a.tenantId, b.tenantId]],
  );
  if (!row) throw new Error('no count');
  return row;
}
/** `run` opens no session: no new row and no session cookie. */
async function noSession(who: Pick<Person, 'email'>, run: () => Promise<Response>) {
  const before = await sessions(who.email);
  const res = await run();
  expect(setCookieOf(res, 'session_token')).toEqual([]);
  expect(await sessions(who.email)).toEqual(before);
  return res;
}
/** `run` ends at the sign-in page with `code`, for the logged `reason`, and opens no session. */
async function refused(
  who: Pick<Person, 'email'>,
  code: string,
  run: () => Promise<Response>,
  reason?: RegExp,
) {
  warnings = [];
  const res = await noSession(who, run);
  expect(res.status).toBe(302);
  expect(location(res)).toBe(`/login?error=${code}`);
  if (reason) {
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(reason);
  }
}
/** The stand-in's `fault` in the answer for a person the connection knows. */
async function refusedFault(protocol: Protocol, fault: string, code: string, reason: RegExp) {
  const who = await known(a, protocol);
  await refused(who, code, () => signIn(a, protocol, { ...who, fault }), reason);
}

const identities = (w: Workspace, by: 'subject' | 'user_id', value: string) =>
  rows<{ subject: string; user_id: string; email: string }>(
    w,
    `select subject, user_id::text, email from tenant.sso_identities
      where tenant_id = $1::uuid and ${by}::text = $2`,
    [value],
  );

beforeAll(async () => {
  provider = await startProvider();
  setEgressForTests(provider.egress);
  vi.spyOn(console, 'warn').mockImplementation((...args) => void warnings.push(args.join(' ')));
  const [plan, idp] = await Promise.all([
    seedPlan(['core', 'signin.sso']),
    provider.askJson('POST', `${IDP}/control/saml-idp`, { name: 'acme' }),
  ]);
  const workspace = async (): Promise<Workspace> => {
    const domain = `${unique('corp')}.test`;
    const admin = `${unique('admin')}@${domain}`;
    const t = await seedTenant({ subdomain: unique('takeover'), plan, users: [admin] });
    await verifyDomain(t, domain);
    const client = { clientId: unique('client'), clientSecret: unique('secret') };
    const { issuer = '' } = await provider.askJson('POST', `${IDP}/control/oidc-client`, {
      issuer: 'acme',
      ...client,
      redirectUris: [noCallbackYet(t.host)],
    });
    const save = (input: Pick<SaveSsoConnection, 'protocol' | 'oidc' | 'saml'>) =>
      saveSsoConnection(
        getTenantDb(t.tenantId),
        actor,
        { name: `Acme ${input.protocol}`, status: 'active', ...input },
        (ids) => [...ids],
      );
    const saml = {
      entityId: idp.entityId ?? '',
      ssoUrl: idp.ssoUrl ?? '',
      certificates: [idp.certificate ?? ''],
    };
    const oidc = await save({ protocol: 'oidc', oidc: { issuer, ...client } });
    // The connection's own redirect address, known once it is saved.
    await registerClient(provider, client, [oidcCallbackOf(t.host, oidc)]);
    return { ...t, domain, admin, oidc, saml: await save({ protocol: 'saml', saml }) };
  };
  [a, b] = await Promise.all([workspace(), workspace()]);
}, 180_000);

afterAll(async () => {
  vi.restoreAllMocks();
  setEgressForTests(null);
  await provider.close();
}, 30_000);

describe('another workspace, another domain', () => {
  it("KS5 1: an assertion made for A's connection posted to B's ACS, and to B's host with A's connection id", async () => {
    // B's own person: B's connection knows this subject.
    const who = await known(b, 'saml');
    const { form, cookie, state } = await samlAnswer(a, who);
    await refused(who, 'saml_unsolicited', () => postAcs(app, b, form, cookie));
    // Beside a sign-in at B that is under way in this browser.
    const own = await startSaml(app, b, b.saml);
    await refused(who, 'sso_state_invalid', () => postAcs(app, b, form, own.cookie));
    const mixed = { ...form, RelayState: own.state.state };
    await refused(who, 'saml_unsolicited', () => postAcs(app, b, mixed, own.cookie));
    // Even with a cookie that fits the answer, which nobody but this server could sign: for B's
    // connection the audience is wrong, and A's connection does not exist at B.
    const cookieFor = ({ id, version }: SsoConnection) =>
      sealed({ ...state, host: b.host, connectionId: id, version }, 'saml');
    await refused(
      who,
      'sso_response_invalid',
      () => postAcs(app, b, form, cookieFor(b.saml)),
      /audience/i,
    );
    await refused(who, 'sso_connection_changed', () => postAcs(app, b, form, cookieFor(a.saml)));
    for (const { id } of [a.saml, a.oidc]) {
      const start = await noSession(who, () => callback(b.host, `/api/sso/start?connection=${id}`));
      expect(start.status).toBe(404);
    }
  });

  it("KS5 2: A's identity provider asserts an address of a domain A has not verified", async () => {
    const pendingDomain = `${unique('pending')}.test`;
    await rows(
      a,
      `insert into tenant.sso_domains (tenant_id, domain, token) values ($1::uuid, $2, 'token')`,
      [pendingDomain],
    );
    const domains = [
      `${unique('never')}.test`,
      // Entered, not verified yet.
      pendingDomain,
      // Beside and below the verified one.
      `sub.${a.domain}`,
      `x${a.domain}`,
      `${a.domain}.example.test`,
    ];
    for (const protocol of PROTOCOLS) {
      for (const domain of domains) {
        const who = person(a, { email: `${unique('p')}@${domain}` });
        await refused(who, 'sso_domain_not_verified', () => signIn(a, protocol, who));
        expect(await userOf(who.email)).toBeUndefined();
      }
      // Also for a subject the connection knows.
      const who = await known(a, protocol);
      const moved = { ...who, email: `${unique('p')}@${domains[0]}` };
      await refused(who, 'sso_domain_not_verified', () => signIn(a, protocol, moved));
    }
  });

  it("KS5 3: A's identity provider asserts the address of B's admin, outside A's verified domains", async () => {
    const admin = await userOf(b.admin);
    if (!admin) throw new Error('B has no admin');
    for (const protocol of PROTOCOLS) {
      const colleague = await known(a, protocol);
      for (const sub of [unique('sub'), b.admin, colleague.sub]) {
        const who = { sub, email: b.admin, emailVerified: true };
        await refused(who, 'sso_domain_not_verified', () => signIn(a, protocol, who));
      }
    }
    // Nothing was begun either: no link, no code, no membership, the person as they were.
    expect(await identities(a, 'user_id', admin.id)).toEqual([]);
    await afterAnswerDone();
    expect(await readFakeInbox(b.admin)).toEqual([]);
    expect(await isMember(a.tenantId, admin.id)).toBe(false);
    expect(await userOf(b.admin)).toEqual(admin);
  });
});

describe('a SAML response', () => {
  it('KS5 4: an unsigned response', () =>
    refusedFault('saml', 'unsigned', 'sso_response_invalid', /signature/i));

  it('KS5 5: a wrapped response: a signed assertion of the attacker carries a forged one of the victim', async () => {
    const victim = await known(a, 'saml');
    const attacker = await known(a, 'saml');
    // The forged assertion stands where the reader looks; the signed one hides in its signature.
    const hidden = await samlAnswer(a, { ...attacker, fault: 'wrapped' });
    // The forged part is not signed: it names whom the attacker likes.
    const forgedXml = xmlOf(hidden.form).replace(WRAPPED_NAME_ID, victim.sub);
    // The same with both assertions side by side, and with the signed one put aside.
    const plain = await samlAnswer(a, attacker);
    const xml = xmlOf(plain.form);
    const signed = /<saml:Assertion\b[\s\S]*<\/saml:Assertion>/.exec(xml)?.[0] ?? '';
    const forged = signed
      .replace(/<ds:Signature\b[\s\S]*<\/ds:Signature>/, '')
      .replace(/ ID="[^"]+"/, ` ID="_${unique('forged')}"`)
      .replace(attacker.sub, victim.sub);
    expect(signed).toContain('<ds:Signature');
    expect(forged).not.toContain('<ds:Signature');
    const wrapped: [typeof plain, string][] = [
      [hidden, forgedXml],
      [plain, xml.replace(signed, () => forged + signed)],
      [plain, xml.replace(signed, () => signed + forged)],
      [plain, xml.replace(signed, () => `<samlp:Extensions>${signed}</samlp:Extensions>${forged}`)],
    ];
    for (const [{ form, cookie }, text] of wrapped) {
      expect(text).toContain(`>${victim.sub}</saml:NameID>`);
      expect(text).toContain(`>${attacker.sub}</saml:NameID>`);
      expect(text).toContain('<ds:Signature');
      const SAMLResponse = Buffer.from(text).toString('base64');
      const run = () => postAcs(app, a, { ...form, SAMLResponse }, cookie);
      await refused(victim, 'sso_response_invalid', run, /signature/i);
      expect((await sessions(attacker.email)).person).toBe(1);
    }
    // The signed assertion itself was a good one: it signs in the person it names.
    signedIn(await postAcs(app, a, plain.form, plain.cookie));
    expect((await sessions(attacker.email)).person).toBe(2);
    expect((await sessions(victim.email)).person).toBe(1);
  });

  it('KS5 6: an expired response', () =>
    refusedFault('saml', 'expired', 'sso_response_invalid', /subject confirmation/i));

  it('KS5 7: a response for the wrong audience', () =>
    refusedFault('saml', 'audience', 'sso_response_invalid', /audience/i));

  it('KS5 8: a response for the wrong recipient', () =>
    refusedFault('saml', 'recipient', 'sso_response_invalid', /Recipient/));

  it('KS5 9: a replayed response: the same bytes a second time', async () => {
    const who = person(a);
    const { form, cookie } = await samlAnswer(a, who);
    const bytes = new URLSearchParams(form).toString();
    signedIn(await postAcs(app, a, bytes, cookie));
    expect((await sessions(who.email)).person).toBe(1);
    await refused(who, 'saml_replayed', () => postAcs(app, a, bytes, cookie));
    // Stolen: in the attacker's browser, without a sign-in and beside one of their own.
    await refused(who, 'saml_unsolicited', () => postAcs(app, a, bytes));
    const own = await startSaml(app, a, a.saml);
    const mixed = { ...form, RelayState: own.state.state };
    await refused(who, 'saml_unsolicited', () => postAcs(app, a, mixed, own.cookie));
  });

  it('KS5 10: an unsolicited response: InResponseTo names a request nobody made', () =>
    refusedFault('saml', 'unsolicited', 'saml_unsolicited', /InResponseTo/));
});

describe('an OpenID Connect callback', () => {
  it('KS5 11: a wrong state', async () => {
    const who = await known(a, 'oidc');
    const { path, cookie } = await oidcAnswer(a, who);
    const withState = (state: string | null) => {
      const url = new URL(path, `https://${a.host}`);
      if (state === null) url.searchParams.delete('state');
      else url.searchParams.set('state', state);
      return `${url.pathname}${url.search}`;
    };
    for (const wrong of [withState(unique('state')), withState(''), withState(null)]) {
      await refused(who, 'sso_state_invalid', () => callback(a.host, wrong, cookie));
    }
    // The answer of one browser's sign-in carried to another browser: with none, or one of its own.
    await refused(who, 'sso_state_invalid', () => callback(a.host, path));
    const { cookie: another } = await startOidc(app, a, a.oidc);
    await refused(who, 'sso_state_invalid', () => callback(a.host, path, another));
    signedIn(await callback(a.host, path, cookie));
  });

  it('KS5 12: a wrong nonce', () =>
    refusedFault('oidc', 'nonce', 'sso_response_invalid', /"nonce"/));

  it('KS5 13: a wrong audience', () =>
    refusedFault('oidc', 'audience', 'sso_response_invalid', /"aud"/));

  it('KS5 14: a wrong issuer', async () => {
    await refusedFault('oidc', 'issuer', 'sso_response_invalid', /"iss"/);
    // The callback itself names another issuer than the connection's (RFC 9207).
    const who = await known(a, 'oidc');
    const { path, cookie } = await oidcAnswer(a, who);
    const mixed = `${path}&iss=${encodeURIComponent('https://issuer.invalid')}`;
    await refused(who, 'sso_response_invalid', () => callback(a.host, mixed, cookie), /iss/);
  });

  it('KS5 15: a state cookie without the PKCE verifier, or with another one', async () => {
    const who = await known(a, 'oidc');
    const first = await oidcAnswer(a, who);
    const { codeVerifier, ...without } = first.state;
    expect(codeVerifier).toBeTruthy();
    await refused(who, 'sso_state_invalid', () => callback(a.host, first.path, sealed(without)));
    // The provider itself refuses the code: no ID token was read, so no other check refused first.
    const atProvider = /server responded with an error/;
    const other = sealed({ ...first.state, codeVerifier: 'v'.repeat(43) });
    await refused(
      who,
      'sso_response_invalid',
      () => callback(a.host, first.path, other),
      atProvider,
    );
    // A stolen code, never used, in a sign-in the attacker began: their state, their verifier.
    const stolen = await oidcAnswer(a, who);
    const { url, cookie } = await startOidc(app, a, a.oidc);
    const query = new URLSearchParams({
      code: new URL(stolen.path, `https://${a.host}`).searchParams.get('code') ?? '',
      state: url.searchParams.get('state') ?? '',
    });
    await refused(
      who,
      'sso_response_invalid',
      () => callback(a.host, `/api/sso/oidc/callback/${a.oidc.id}?${query}`, cookie),
      atProvider,
    );
  });
});

describe('the mailed code', () => {
  /** A sign-in that waits for the code mailed to an existing person: the link and the code. */
  async function pending(protocol: Protocol, who: Person) {
    const res = await noSession(who, () => signIn(a, protocol, who));
    const page = new URL(location(res), `https://${a.host}`);
    expect(page.pathname).toBe('/sso-confirm');
    await afterAnswerDone();
    const mail = (await readFakeInbox(who.email)).at(-1);
    const code = /\b\d{6}\b/.exec(mail?.subject ?? '')?.[0];
    if (!code) throw new Error('no code was mailed');
    return { id: page.searchParams.get('id') ?? '', code };
  }
  async function refusedCode(who: Person, body: { id: string; code: string }, at: Tenant = a) {
    const res = await noSession(who, () => postConfirm(app, at, body));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ code: 'sso_code_invalid' });
  }
  /** An existing person of A's domain whom no connection knows yet. */
  async function existing(): Promise<Person> {
    const who = person(a);
    await findOrCreateUser(who.email);
    return who;
  }

  it('KS5 16: a code made for another subject, another connection or another workspace', async () => {
    const victim = await existing();
    const attacker = await existing();
    const target = await pending('oidc', victim);
    const alias = { ...victim, sub: unique('sub') };
    const foreign = [
      // The attacker's own code, from their own mailbox.
      await pending('oidc', attacker),
      // The victim's address under another subject of the same connection.
      await pending('oidc', alias),
      // The same subject and address at the other connection.
      await pending('saml', victim),
    ];
    for (const link of foreign) {
      expect(link.id).not.toBe(target.id);
      await refusedCode(victim, { id: target.id, code: link.code });
    }
    await refusedCode(victim, target, b);
    const links = async () => (await identities(a, 'subject', victim.sub)).length;
    expect(await links()).toBe(0);
    // They were real codes, unused: each opens its own link, and so does the right one.
    for (const { id, code } of [target, ...foreign]) {
      const res = await postConfirm(app, a, { id, code });
      expect(res.status).toBe(200);
      expect(sessionCookie(res)).not.toBe('');
    }
    expect(await links()).toBe(2);
  });

  it('KS5 17: a sixth attempt: after five wrong codes the right one is refused', async () => {
    const who = await existing();
    const { id, code } = await pending('oidc', who);
    for (let i = 1; i <= 5; i++) {
      const wrong = String((Number(code) + i) % 1_000_000).padStart(6, '0');
      await refusedCode(who, { id, code: wrong });
    }
    await refusedCode(who, { id, code });
    expect(await identities(a, 'subject', who.sub)).toEqual([]);
    expect((await sessions(who.email)).person).toBe(0);
  });
});

describe('where a session and the routes count', () => {
  it("KS5 18: a session of company sign-on on the platform address and on B's host is no session", async () => {
    for (const protocol of PROTOCOLS) {
      const who = person(a);
      const cookie = sessionCookie(signedIn(await signIn(a, protocol, who)));
      const user = await userOf(who.email);
      if (!user) throw new Error('no person was made');
      // The person may use both: a member of B too, with a session of their own on the platform.
      await addOrganizationMember(b.tenantId, user.id);
      const platform = await signInAs(who.email, APP);
      const before = await sessions(who.email);
      const statusAt = async (host: string, procedure: string, session = { cookie }) =>
        (await app.as(session, host).call(procedure)).status;
      expect(await statusAt(a.host, 'me.get')).toBe(200);
      expect(await statusAt(b.host, 'me.get')).toBe(401);
      // `me.get` is a workspace's procedure: the platform address has none (404), whoever asks. What
      // tells whether a session counts there (docs/contracts/tenancy.md §6.2) is a procedure of its own.
      expect(await statusAt(APP, 'me.get')).toBe(404);
      expect(await statusAt(APP, 'tenants.mine')).toBe(401);
      expect(await statusAt(APP, 'tenants.mine', platform)).toBe(200);
      expect(await sessions(who.email)).toEqual(before);
    }
  });

  it('KS5 19: company sign-on on the platform address: the start and the callbacks are 404', async () => {
    const who = await known(a, 'oidc');
    const other = await known(a, 'saml');
    const oidc = await oidcAnswer(a, who);
    const saml = await samlAnswer(a, other);
    // Also where the address stands in for a workspace, as a preview (outside production).
    const preview = { 'x-tenant': a.host.split('.')[0] ?? '' };
    const attempts: [Person, () => Promise<Response>][] = [
      ...[a.oidc, a.saml].flatMap(({ id }) =>
        [{}, preview].map((headers): [Person, () => Promise<Response>] => [
          who,
          () => getFrom(app, APP, `/api/sso/start?connection=${id}`, headers),
        ]),
      ),
      ...[{}, preview].map((headers): [Person, () => Promise<Response>] => [
        who,
        () => getFrom(app, APP, oidc.path, { cookie: oidc.cookie, ...headers }),
      ]),
      ...[{}, preview].map((headers): [Person, () => Promise<Response>] => [
        other,
        () => postAcs(app, { host: APP }, saml.form, saml.cookie, IDP, headers),
      ]),
    ];
    for (const [of, attempt] of attempts) {
      const res = await noSession(of, attempt);
      expect(res.status).toBe(404);
      expect(res.headers.getSetCookie()).toEqual([]);
    }
    // The answers were good ones: on the workspace's own host they sign in.
    signedIn(await callback(a.host, oidc.path, oidc.cookie));
    signedIn(await postAcs(app, a, saml.form, saml.cookie));
  });
});

describe('what is no takeover', () => {
  it('KS5 control 1: a known subject whose provider now sends another email is the same person', async () => {
    for (const protocol of PROTOCOLS) {
      const who = await known(a, protocol);
      const user = await userOf(who.email);
      if (!user) throw new Error('no person was made');
      const colleague = await known(a, protocol);
      const other = await userOf(colleague.email);
      const fresh = `${unique('moved')}@${a.domain}`;
      // An address nobody has, and one that is a colleague's.
      for (const email of [fresh, colleague.email]) {
        const res = signedIn(await signIn(a, protocol, { ...who, email }));
        const me = await app.as({ cookie: sessionCookie(res) }, a.host).call('me.get');
        expect(me).toMatchObject({ status: 200, data: { user: { id: user.id } } });
        // One identity still, with the address the provider sends.
        const identity = { subject: who.sub, user_id: user.id, email };
        expect(await identities(a, 'subject', who.sub)).toEqual([identity]);
        expect(await identities(a, 'user_id', user.id)).toEqual([identity]);
      }
      expect(await userOf(who.email)).toEqual(user);
      expect(await userOf(fresh)).toBeUndefined();
      expect(await userOf(colleague.email)).toEqual(other);
      expect((await sessions(who.email)).person).toBe(3);
      expect((await sessions(colleague.email)).person).toBe(1);
    }
  });
});
