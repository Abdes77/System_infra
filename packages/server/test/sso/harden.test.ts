// T12ES16: the security pass over company sign-on (docs/design/part-12.md 5.2, 5.4): what the flow
// tests, the takeover matrix (sso-takeover.test.ts) and the isolation cases do not already hold down.
// Through the routes, with the stand-in `idp.test`. Workspace `a` is on the CRM template and has an
// active connection of each protocol; a case that changes a connection makes one of its own. The
// identity provider `other` is a second one of the same stand-in: it knows the same people under the
// same subjects, as a new provider of the company would.
import { commitChange, getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SignedXml } from 'xml-crypto';
import { buildSamlResponse, samlTestCredentials } from '../../../../tools/idp-mock/saml.mjs';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import { findOrCreateUser, invitedHere, isMember } from '../../src/auth/index.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import {
  SSO_DOMAINS_RECHECK_JOB,
  ssoDomainsRecheckRun,
} from '../../src/jobs/sso-domains-recheck.ts';
import { createScimToken, revokeScimToken } from '../../src/scim/tokens.ts';
import {
  getConnection,
  removeSsoConnection,
  type SaveSsoConnection,
  type SsoConnection,
  saveSsoConnection,
} from '../../src/sso/connections.ts';
import { setSsoTxtResolverForTests } from '../../src/sso/domains.ts';
import { SAML_ACS_PATH } from '../../src/sso/saml.ts';
import type { SsoState } from '../../src/sso/state.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { APP_HOST, seedPlan, unique } from '../request-path/support.ts';
import {
  authorizeOidc,
  getFrom,
  IDP,
  location,
  noCallbackYet,
  oidcCallbackOf,
  type Provider,
  pem,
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

const actor = { userId: null, staffId: null, requestId: 'sso-harden-test' };
const app = testApp();
const domain = `${unique('corp')}.test`;
let provider: Provider;
let a: Workspace;
let oidc: SsoConnection;
let saml: SsoConnection;
let warnings: string[] = [];

type Protocol = 'oidc' | 'saml';
type Settings = Pick<SaveSsoConnection, 'oidc' | 'saml'>;
interface Person {
  sub: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}
const person = (email = `${unique('p')}@${domain}`): Person => ({
  sub: unique('sub'),
  email,
  emailVerified: true,
});

// ---------- the identity provider ----------

/** The clients made here, by id: the issuer that knows them and their secret. */
const clients = new Map<string, { name: string; clientSecret: string }>();
/** A new client of the issuer `name`; the address of its connection follows once that is saved. */
async function client(name = 'acme', given?: { clientId: string; clientSecret: string }) {
  const known = given ?? { clientId: unique('client'), clientSecret: unique('secret') };
  clients.set(known.clientId, { name, clientSecret: known.clientSecret });
  const { issuer = '' } = await provider.askJson('POST', `${IDP}/control/oidc-client`, {
    issuer: name,
    ...known,
    redirectUris: [noCallbackYet(a.host)],
  });
  return { issuer, ...known };
}
async function samlProvider(name = 'acme') {
  const made = await provider.askJson('POST', `${IDP}/control/saml-idp`, { name });
  return {
    entityId: made.entityId ?? '',
    ssoUrl: made.ssoUrl ?? '',
    certificates: [made.certificate ?? ''],
  };
}

// ---------- the connection ----------

async function save(input: SaveSsoConnection) {
  const saved = await saveSsoConnection(getTenantDb(a.tenantId), actor, input, (ids) => [...ids]);
  // Every connection has a redirect address of its own, known once it is saved.
  const clientId = saved.oidc?.clientId ?? '';
  const made = clients.get(clientId);
  if (made) {
    const { name, clientSecret } = made;
    await registerClient(
      provider,
      { clientId, clientSecret },
      [oidcCallbackOf(a.host, saved)],
      name,
    );
  }
  return saved;
}
async function connect(protocol: Protocol, over: Partial<SaveSsoConnection> = {}) {
  const settings = protocol === 'oidc' ? { oidc: await client() } : { saml: await samlProvider() };
  return save({ protocol, name: `Acme ${protocol}`, status: 'active', ...settings, ...over });
}
const change = (c: SsoConnection, over: Partial<SaveSsoConnection>) =>
  save({
    id: c.id,
    version: c.version,
    protocol: c.protocol,
    name: c.name,
    status: c.status,
    ...over,
  });
/** The handlers of the events written so far, as the worker runs them. */
const runHandlers = () => runJobsUntilIdle({ tenantIds: [a.tenantId] });

// ---------- a sign-in ----------

/** Begins at the workspace and signs in at the provider `name`; `finish` is the answer coming back. */
async function begin(c: SsoConnection, who: Person, name = 'acme') {
  const next = (identity: object) =>
    provider.askJson('POST', `${IDP}/control/next`, {
      provider: `${c.protocol}:${name}`,
      ...identity,
    });
  if (c.protocol === 'oidc') {
    const { url, cookie } = await startOidc(app, a, c);
    await next(who);
    const path = await authorizeOidc(provider, url);
    return { finish: () => getFrom(app, a.host, path, { cookie }) };
  }
  const { url, cookie } = await startSaml(app, a, c);
  const { sub, ...rest } = who;
  await next({
    nameId: sub,
    email: rest.email,
    attributes: { email: rest.email, name: rest.name ?? '' },
  });
  const { acsUrl: _acs, ...form } = await provider.askJson('GET', url.href);
  return { finish: () => postAcs(app, a, form, cookie) };
}
const signIn = async (c: SsoConnection, who: Person, name?: string) =>
  (await begin(c, who, name)).finish();
/** Asserts that the answer signed someone in; their session. */
function signedIn(res: Response): TestSession {
  expect(location(res)).toBe('/');
  const cookie = sessionCookie(res);
  expect(cookie).not.toBe('');
  return { cookie } as TestSession;
}
/** Asserts that the answer waits for the mailed code; the link and the code. */
async function pending(res: Response, who: Person): Promise<{ id: string; code: string }> {
  expect(setCookieOf(res, 'session_token')).toEqual([]);
  const page = new URL(location(res), `https://${a.host}`);
  expect(page.pathname).toBe('/sso-confirm');
  await afterAnswerDone();
  const mail = (await readFakeInbox(who.email)).at(-1);
  const code = /\b\d{6}\b/.exec(mail?.subject ?? '')?.[0];
  if (!code) throw new Error('no code was mailed');
  return { id: page.searchParams.get('id') ?? '', code };
}
/** Asserts that the answer ends at the sign-in page with `code` and without a session cookie. */
function refused(res: Response, code: string): void {
  expect(location(res)).toBe(`/login?error=${code}`);
  expect(setCookieOf(res, 'session_token')).toEqual([]);
}
async function refusedCode(link: { id: string; code: string }, status: number, code: string) {
  const res = await postConfirm(app, a, link);
  expect([res.status, await res.json()]).toEqual([status, { code }]);
  expect(setCookieOf(res, 'session_token')).toEqual([]);
}

const statusOf = async (session: TestSession) =>
  (await app.as(session, a.host).call('me.get')).status;
const ssoSessions = async () =>
  (
    await sql<{ n: number }>(
      `select count(*)::int as n from auth.session
        where tenant_id = $1::uuid and 'sso' = any(methods)`,
      [a.tenantId],
    )
  )[0]?.n;
/** The person's account and every credential of it, as they are stored. */
const accountOf = (userId: string) =>
  sql(
    `select to_jsonb(u) as account,
            (select jsonb_agg(to_jsonb(x) order by x.id) from auth.account x where x.user_id = u.id) as accounts,
            (select jsonb_agg(to_jsonb(x) order by x.id) from auth.passkey x where x.user_id = u.id) as passkeys,
            (select jsonb_agg(to_jsonb(x) order by x.id) from auth.two_factor x where x.user_id = u.id) as factors
       from auth."user" u where u.id = $1::uuid`,
    [userId],
  );
const call = <T = { code?: string }>(path: string, input?: unknown, session?: TestSession) =>
  answer<T>(app.as(session ?? a.members.admin.session, a.host).call(path, input));
const auditOf = (action: string, objectId: string) =>
  rows<{ staff: string | null }>(
    a,
    `select actor_staff_id::text as staff from tenant.audit_log
      where tenant_id = $1::uuid and action = $2 and object_id = $3`,
    [action, objectId],
  );

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  provider = await startProvider();
  setEgressForTests(provider.egress);
  vi.spyOn(console, 'warn').mockImplementation((...args) => void warnings.push(args.join(' ')));
  a = await crmWorkspace(await seedPlan(['core', 'signin.sso', 'signin.scim', 'signin.policy']));
  await verifyDomain(a, domain);
  [oidc, saml] = [await connect('oidc'), await connect('saml')];
}, 180_000);
afterEach(() => {
  warnings = [];
  setSsoTxtResolverForTests(null);
});
afterAll(async () => {
  vi.restoreAllMocks();
  setEgressForTests(null);
  await closeJobsHarness();
  resetJobs();
  await provider.close();
}, 30_000);

describe('the signature of a SAML answer', () => {
  const RSA = 'http://www.w3.org/2001/04/xmldsig-more#rsa-';
  const SHA1 = {
    signature: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1',
    digest: 'http://www.w3.org/2000/09/xmldsig#sha1',
  };
  const SHA256 = { signature: `${RSA}sha256`, digest: 'http://www.w3.org/2001/04/xmlenc#sha256' };
  const SHA512 = { signature: `${RSA}sha512`, digest: 'http://www.w3.org/2001/04/xmlenc#sha512' };
  const EXC_C14N = 'http://www.w3.org/2001/10/xml-exc-c14n#';

  /** Signs the element `name` of `xml` with the provider's key. */
  function signed(xml: string, name: 'Assertion' | 'Response', by = SHA256): string {
    const { privateKey, certificate } = samlTestCredentials();
    const sig = new SignedXml({
      privateKey,
      publicCert: certificate,
      signatureAlgorithm: by.signature,
      canonicalizationAlgorithm: EXC_C14N,
    });
    const at = `//*[local-name(.)='${name}']`;
    sig.addReference({
      xpath: at,
      transforms: ['http://www.w3.org/2000/09/xmldsig#enveloped-signature', EXC_C14N],
      digestAlgorithm: by.digest,
    });
    sig.computeSignature(xml, {
      prefix: 'ds',
      location: { reference: `${at}/*[local-name(.)='Issuer']`, action: 'after' },
    });
    return sig.getSignedXml();
  }
  /** Posts an answer to a started sign-in, unsigned but for what `finish` does to it. */
  async function post(finish: (xml: string) => string) {
    const { state, cookie } = await startSaml(app, a, saml);
    const { requestId = '', connectionId }: SsoState = state;
    const { xml } = buildSamlResponse(
      {
        idpEntityId: saml.saml?.entityId ?? '',
        audience: `https://${a.host}/api/sso/saml/metadata/${connectionId}`,
        destination: `https://${a.host}${SAML_ACS_PATH}`,
        inResponseTo: requestId,
        nameId: person().email,
      },
      { fault: 'unsigned' },
    );
    const SAMLResponse = Buffer.from(finish(xml)).toString('base64');
    return postAcs(app, a, { RelayState: state.state, SAMLResponse }, cookie);
  }

  it('T12E harden 1: SHA-1 is refused, as the signature, as the digest and written with character references', async () => {
    const letters = (xml: string) => xml.replace(/#(rsa-)?sha1"/g, '#$1&#x73;h&#97;1"');
    const cases: [string, (xml: string) => string][] = [
      ['signature', (xml) => signed(xml, 'Assertion', { ...SHA256, signature: SHA1.signature })],
      ['digest', (xml) => signed(xml, 'Assertion', { ...SHA256, digest: SHA1.digest })],
      ['both', (xml) => signed(xml, 'Assertion', SHA1)],
      ['references', (xml) => letters(signed(xml, 'Assertion', SHA1))],
    ];
    for (const [name, finish] of cases) {
      warnings = [];
      refused(await post(finish), 'saml_weak_signature');
      // The library took the signature: only our own check refuses it.
      expect(warnings, name).toHaveLength(1);
      expect(warnings[0]).toMatch(/choose SHA-256/);
    }
    for (const by of [SHA256, SHA512]) signedIn(await post((xml) => signed(xml, 'Assertion', by)));
  });

  it('T12E harden 2: a signature on the response alone does not cover the assertion we read', async () => {
    refused(await post((xml) => signed(xml, 'Response')), 'sso_response_invalid');
    expect(warnings[0]).toMatch(/signature/i);
    signedIn(await post((xml) => signed(signed(xml, 'Assertion'), 'Response')));
  });

  it('T12E harden 3: at most ten certificates are kept, for every answer is checked against each', async () => {
    const settings = await samlProvider();
    const input = (n: number): SaveSsoConnection => ({
      protocol: 'saml',
      name: 'Many keys',
      status: 'draft',
      saml: {
        ...settings,
        certificates: Array.from({ length: n }, () => settings.certificates[0] ?? ''),
      },
    });
    await expect(save(input(11))).rejects.toMatchObject({
      issues: [{ path: 'saml.certificates', code: 'too_many_certificates' }],
    });
    await save(input(10));
  });
});

describe('the verified domain and the link code', () => {
  it('T12E harden 4: a domain the daily recheck unverifies stops every sign-in at once, a waiting code too', async () => {
    const own = `${unique('lost')}.test`;
    await verifyDomain(a, own);
    const known = person(`${unique('p')}@${own}`);
    signedIn(await signIn(oidc, known));
    // The person exists by now: the other provider links them.
    const linked = await postConfirm(app, a, await pending(await signIn(saml, known), known));
    expect(linked.status).toBe(200);
    signedIn(await signIn(saml, known));
    const waiting = person(`${unique('p')}@${own}`);
    await findOrCreateUser(waiting.email);
    const link = await pending(await signIn(oidc, waiting), waiting);
    const underWay = await begin(oidc, known);

    await rows(
      a,
      `update tenant.sso_domains set verified_at = now() - interval '9 days',
              last_checked_at = now() - interval '8 days'
        where tenant_id = $1::uuid and domain = $2`,
      [own],
    );
    // Only the record of the other domain is still there.
    setSsoTxtResolverForTests(async (name) => (name.endsWith(`.${own}`) ? [] : [['token']]));
    const db = getTenantDb(a.tenantId);
    await ssoDomainsRecheckRun({
      job: SSO_DOMAINS_RECHECK_JOB,
      tenantId: a.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db,
      actor,
      idempotencyKey: `${SSO_DOMAINS_RECHECK_JOB}:${newId()}`,
      commit: (made) => commitChange(db, made),
    });

    // One that was already at the provider, new ones, and the code that was mailed before.
    refused(await underWay.finish(), 'sso_domain_not_verified');
    for (const c of [oidc, saml]) refused(await signIn(c, known), 'sso_domain_not_verified');
    await refusedCode(link, 403, 'sso_domain_not_verified');
    // The other domain of the workspace is still verified.
    signedIn(await signIn(oidc, person()));
  });

  it('T12E harden 5: a code is useless once the subject has an identity', async () => {
    const who = person();
    await findOrCreateUser(who.email);
    const first = await pending(await signIn(oidc, who), who);
    // As if another request had linked the subject while the code was on its way.
    const userId = (await userOf(who.email))?.id;
    await rows(
      a,
      `insert into tenant.sso_identities (tenant_id, connection_id, subject, user_id, email)
       values ($1::uuid, $2::uuid, $3, $4::uuid, $5)`,
      [oidc.id, who.sub, userId, who.email],
    );
    await refusedCode(first, 400, 'sso_code_invalid');
    // Gone with that try; the known subject needs none.
    await refusedCode(first, 400, 'sso_code_invalid');
    signedIn(await signIn(oidc, who));
  });

  it('T12E harden 6: no way in changes a person: not their name, address, or a credential', async () => {
    const who = person();
    const userId = await findOrCreateUser(who.email);
    await sql(`update auth."user" set name = 'Anna Ek' where id = $1::uuid`, [userId]);
    await sql(
      `insert into auth.account (id, account_id, provider_id, user_id, password, created_at, updated_at)
       values ($1::uuid, $2::text, 'credential', $2::uuid, 'a-hash', now(), now())`,
      [newId(), userId],
    );
    const before = await accountOf(userId);
    for (const c of [oidc, saml]) {
      const named = { ...who, name: 'Mallory' };
      const link = await pending(await signIn(c, named), who);
      expect((await postConfirm(app, a, link)).status).toBe(200);
      // Known now: the provider sends another name and another address.
      signedIn(await signIn(c, { ...named, email: `${unique('else')}@${domain}` }));
    }
    expect(await accountOf(userId)).toEqual(before);
  });
});

describe('a connection that changes', () => {
  // T12ES06a: what makes a subject who they are. Each row: the new settings, and the provider then.
  type Row = [string, Protocol, (c: SsoConnection) => Promise<Settings>, string];
  const ROWS: Row[] = [
    [
      'issuer',
      'oidc',
      async (c) => {
        // The same client at the new issuer, whose host is the same: the stored secret stays.
        const secret = secrets.get(c.id) ?? '';
        const { issuer, clientId } = await client('other', {
          clientId: c.oidc?.clientId ?? '',
          clientSecret: secret,
        });
        return { oidc: { issuer, clientId } };
      },
      'other',
    ],
    ['client id', 'oidc', async () => ({ oidc: await client() }), 'acme'],
    ['entity id', 'saml', async () => ({ saml: await samlProvider('other') }), 'other'],
    [
      'SSO URL',
      'saml',
      async () => {
        const settings = await samlProvider();
        return { saml: { ...settings, ssoUrl: `${settings.ssoUrl}&tenant=1` } };
      },
      'acme',
    ],
    [
      'certificates',
      'saml',
      async () => {
        const settings = await samlProvider();
        return { saml: { ...settings, certificates: [...settings.certificates, pem('cert')] } };
      },
      'acme',
    ],
  ];
  const secrets = new Map<string, string>();
  /** A connection of this case alone. */
  async function own(protocol: Protocol): Promise<SsoConnection> {
    if (protocol === 'saml') return connect('saml');
    const settings = await client();
    const c = await connect('oidc', { oidc: settings });
    secrets.set(c.id, settings.clientSecret);
    return c;
  }

  it.each(ROWS)(
    'T12E harden 7: after a change of the %s an old subject gets a session by a new link code only',
    async (_what, protocol, settings, name) => {
      const c = await own(protocol);
      const [who, late] = [person(), person()];
      const session = signedIn(await signIn(c, who));
      expect(await statusOf(session)).toBe(200);
      await findOrCreateUser(late.email);
      const link = await pending(await signIn(c, late), late);
      const underWay = await begin(c, who);

      const changed = await change(c, await settings(c));
      refused(await underWay.finish(), 'sso_connection_changed');
      await refusedCode(link, 400, 'sso_code_invalid');
      await runHandlers();
      expect(await statusOf(session)).toBe(401);
      expect(await ssoSessions()).toBe(0);

      const again = await pending(await signIn(changed, who, name), who);
      expect(await ssoSessions()).toBe(0);
      const confirmed = await postConfirm(app, a, again);
      expect(confirmed.status).toBe(200);
      expect(sessionCookie(confirmed)).not.toBe('');
    },
  );

  const OUT: [string, (c: SsoConnection) => Promise<unknown>][] = [
    ['a draft', (c) => change(c, { status: 'draft' })],
    ['disabled', (c) => change(c, { status: 'disabled' })],
    ['removed', (c) => removeSsoConnection(getTenantDb(a.tenantId), actor, c.id)],
  ];
  it.each(
    OUT.flatMap(([to, leave]) => (['oidc', 'saml'] as const).map((p) => [p, to, leave] as const)),
  )(
    'T12E harden 8: %s, once %s: no session made by single sign-on is left and none is made',
    async (protocol, _to, leave) => {
      const c = await own(protocol);
      const [who, late] = [person(), person()];
      const session = signedIn(await signIn(c, who));
      await findOrCreateUser(late.email);
      const link = await pending(await signIn(c, late), late);
      const underWay = await begin(c, who);
      expect(await statusOf(session)).toBe(200);

      await leave(c);
      // At once, before any handler ran: the one under way, the code and a new start.
      refused(await underWay.finish(), 'sso_connection_changed');
      const confirm = await postConfirm(app, a, link);
      expect([400, 403]).toContain(confirm.status);
      expect(setCookieOf(confirm, 'session_token')).toEqual([]);
      const start = await getFrom(app, a.host, `/api/sso/start?connection=${c.id}`);
      expect(start.status).toBe(404);
      await runHandlers();
      expect(await statusOf(session)).toBe(401);
      expect(await ssoSessions()).toBe(0);
      expect((await getConnection(getTenantDb(a.tenantId), c.id))?.status).not.toBe('active');
    },
  );
});

describe('who may come in, and who may open a way in', () => {
  /** An open invitation of the workspace for an address. */
  const invite = (email: string) =>
    sql(
      `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
       values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '1 day', $4::uuid)`,
      [newId(), a.tenantId, email, a.members.admin.userId],
    );
  const redeem = async (userId: string) => {
    const { token } = await platformApi().signin_handoff_create(userId, a.tenantId, {
      methods: ['email-code'],
      authenticatedAt: new Date(),
      remember: false,
    });
    return (await app.as(null, a.host).get(`/api/handoff/redeem?token=${token}`)).status;
  };

  it.each(['PATCH', 'DELETE'])(
    'T12E harden 9: whom the directory took out (%s) stays out when its last token is revoked',
    async (method) => {
      const db = getTenantDb(a.tenantId);
      const { id: tokenId, token } = await createScimToken(db, actor, 'directory');
      const send = (verb: string, path: string, body?: object) =>
        app.fetch(
          new Request(`https://${a.host}/api/scim/v2/Users${path}`, {
            method: verb,
            headers: { authorization: `Bearer ${token}`, 'content-type': 'application/scim+json' },
            ...(body ? { body: JSON.stringify(body) } : {}),
          }),
        );
      const who = person();
      const made = await send('POST', '', {
        schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
        userName: who.email,
        active: true,
      });
      expect(made.status).toBe(201);
      const { id } = (await made.json()) as { id: string };
      const userId = (await userOf(who.email))?.id as string;
      // Linked while they were a member.
      expect((await postConfirm(app, a, await pending(await signIn(oidc, who), who))).status).toBe(
        200,
      );
      const gone = await send(method, `/${id}`, {
        schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
        Operations: [{ op: 'replace', path: 'active', value: false }],
      });
      expect(gone.ok).toBe(true);
      refused(await signIn(oidc, who), 'sso_not_member');
      await revokeScimToken(db, actor, tokenId);

      refused(await signIn(oidc, who), 'sso_not_member');
      expect(await isMember(a.tenantId, userId)).toBe(false);
      // Others come in again as before, and so do they once an administrator invites them.
      signedIn(await signIn(oidc, person()));
      await invite(who.email);
      signedIn(await signIn(oidc, who));
    },
  );

  it('T12E harden 10: a member an administrator removes has no invitation left to come back by', async () => {
    const who = person();
    signedIn(await signIn(oidc, who));
    // Invited once they are in (joining closes the open ones), so it was never used up.
    await invite(who.email);
    const userId = (await userOf(who.email))?.id as string;
    expect(await invitedHere(a.tenantId, userId)).toBe(true);
    expect(await redeem(userId)).toBe(302);
    expect((await call('members.remove', { userId })).status).toBe(200);
    expect(await invitedHere(a.tenantId, userId)).toBe(false);
    expect(await redeem(userId)).toBe(403);
    const cancelled = await rows(
      a,
      `select 1 from tenant.audit_log
        where tenant_id = $1::uuid and action = 'invitation.cancel' and detail ->> 'email' = $2`,
      [who.email],
    );
    expect(cancelled).toHaveLength(1);
    // While the connection adds people itself, its identity provider still lets them in (the residual
    // risk of docs/THREAT_MODEL.md); with that off they stay out.
    signedIn(await signIn(oidc, who));
    expect((await call('members.remove', { userId })).status).toBe(200);
    const closed = await connect('oidc', { jit: false });
    const link = await pending(await signIn(closed, who), who);
    await refusedCode(link, 403, 'sso_not_member');
    expect(await isMember(a.tenantId, userId)).toBe(false);
  });

  it('T12E harden 11: a support session saves no connection; what else it may do names the staff member', async () => {
    const staffId = newId();
    const support = await signInAs(a.members.admin.email, a.host);
    const token = decodeURIComponent(/session_token=([^;]+)/.exec(support.cookie)?.[1] ?? '');
    await sql(
      `update auth.session set support_staff_id = $2::uuid, methods = '{support}' where token = $1`,
      [token.split('.')[0], staffId],
    );
    const c = await connect('saml', { status: 'draft' });
    const settings = c.saml;
    const before = await rows(
      a,
      'select * from tenant.sso_connections where tenant_id = $1::uuid order by id',
    );
    const input = { protocol: 'saml', name: 'Mallory', status: 'active', saml: settings };
    for (const over of [{}, { id: c.id, version: c.version }]) {
      const res = await call('signin.ssoSave', { ...input, ...over }, support);
      expect([res.status, res.data.code]).toEqual([403, 'FORBIDDEN']);
    }
    expect(
      await rows(a, 'select * from tenant.sso_connections where tenant_id = $1::uuid order by id'),
    ).toEqual(before);
    expect((await call('signin.scimTokenCreate', { name: 'x' }, support)).status).toBe(403);

    // A domain is a way in only with a connection or a token, and only its owner's DNS verifies it.
    const added = `${unique('added')}.example.com`;
    setSsoTxtResolverForTests(async () => []);
    expect((await call('signin.domainAdd', { domain: added }, support)).status).toBe(200);
    expect(await call('signin.domainCheck', { domain: added }, support)).toMatchObject({
      status: 200,
      data: { found: false, verifiedAt: null },
    });
    expect(await auditOf('sso.domain.add', added)).toEqual([{ staff: staffId }]);
    // The policy says how the workspace's own members sign in; the change names the staff member.
    const { data: now } = await call<{ policy: object; version: number }>('signin.policyGet');
    const set = await call('signin.policySet', { ...now, dryRun: false }, support);
    expect(set.status).toBe(200);
    const [policy] = await rows<{ staff: string | null }>(
      a,
      `select actor_staff_id::text as staff from tenant.audit_log
        where tenant_id = $1::uuid and action like 'signin.policy%' order by at desc, id desc limit 1`,
    );
    expect(policy).toEqual({ staff: staffId });
    // Taking a way in away is what support may do.
    expect((await call('signin.ssoRemove', { id: c.id }, support)).status).toBe(200);
    expect(await auditOf('sso.connection.remove', c.id)).toEqual([{ staff: staffId }]);
  });

  it('T12E harden 12: a session of single sign-on is bound to its host and is never handed over', async () => {
    const who = person();
    const res = await signIn(saml, who);
    const session = signedIn(res);
    // No Domain attribute: the browser sends it to this host only.
    expect(setCookieOf(res, 'session_token')[0]).not.toMatch(/domain=/i);
    const [row] = await sql<{ tenant_id: string; host: string; methods: string[] }>(
      `select s.tenant_id::text, s.host, s.methods from auth.session s
        join auth."user" u on u.id = s.user_id where u.email = $1`,
      [who.email],
    );
    expect(row).toEqual({ tenant_id: a.tenantId, host: a.host, methods: ['sso'] });
    expect(await statusOf(session)).toBe(200);
    const asked = await app.as(session, APP_HOST).call('tenants.handoff', { tenantId: a.tenantId });
    expect(asked.status).toBe(401);
  });
});
