// T12ES08: a person signs in to a workspace through its SAML connection (docs/design/part-12.md 2.16
// to 2.18, 5.4): the start, the assertion consumer service (ACS) and the metadata, the cookie
// `erp.sso_saml`, the replay table and the one exemption from the origin check. The real library and
// one HTTPS stand-in named `idp.test`; one `testApp`. Workspaces: `a` and `b` hold `signin.sso`, `n`
// does not. What the stand-in cannot say it is made to: `answer` signs any assertion with its key.
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { EgressRequest } from '@erp/egress';
import { createTestEgress } from '@erp/egress/testing';
import { getUserRoleIds } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  buildSamlResponse,
  OTHER_SP,
  signAssertion,
  WRAPPED_NAME_ID,
} from '../../../../tools/idp-mock/saml.mjs';
import { startIdpMock } from '../../../../tools/idp-mock/server.mjs';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { findOrCreateUser, isMember } from '../../src/auth/index.ts';
import { platformAppHost } from '../../src/domain.ts';
import { ORIGIN_EXEMPT_ROUTES } from '../../src/middleware/common.ts';
import {
  type SaveSsoConnection,
  type SsoConnection,
  saveSsoConnection,
} from '../../src/sso/connections.ts';
import { SAML_ACS_BODY_BYTES, SAML_ACS_PATH, SAML_MAX_TAGS } from '../../src/sso/saml.ts';
import {
  encodeSsoState,
  readSsoState,
  SSO_SAML_COOKIE,
  SSO_STATE_COOKIE,
  type SsoState,
} from '../../src/sso/state.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import { crmWorkspace, ROLE_IDS } from '../procedures/support.ts';
import { seedPlan, unique } from '../request-path/support.ts';

const IDP = 'https://idp.test';
const DOMAIN = `${unique('corp')}.test`;
const APP = platformAppHost();
const MINUTE = 60_000;
const actor = { userId: null, staffId: null, requestId: 'saml-flow-test' };

const pem = (name: string) =>
  readFileSync(new URL(`../../../egress/src/testing/${name}.pem`, import.meta.url), 'utf8');

type Tenant = { tenantId: string; host: string };
const app = testApp();
let mock: Awaited<ReturnType<typeof startIdpMock>>;
let real: ReturnType<typeof createTestEgress>;
let settings: { entityId: string; ssoUrl: string; certificates: string[] };
let a: Tenant;
let b: Tenant;
let n: Tenant;
let acme: SsoConnection;
let warnings: string[] = [];

// ---------- the identity provider ----------

const idp = async (method: EgressRequest['method'], url: string, body?: unknown) => {
  const res = await real.request(
    {
      method,
      url,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    { hosts: ['idp.test'] },
  );
  const text = new TextDecoder().decode(res.body);
  expect(res.status, text).toBe(200);
  return JSON.parse(text) as Record<string, string>;
};
interface Person {
  nameId: string;
  email?: string;
  attributes?: Record<string, string | string[]>;
  fault?: string;
}
const person = (over: Partial<Person> = {}): Person => ({
  nameId: `${unique('p')}@${DOMAIN}`,
  ...over,
});

// ---------- the workspace ----------

const rows = <T extends Record<string, unknown>>(t: Tenant, text: string, params: unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const found = await c.query(text, [t.tenantId, ...params]);
    await c.query('commit');
    return found as unknown as T[];
  });
const sql = <T extends Record<string, unknown>>(text: string, params: unknown[]) =>
  withConn('migrator', 'platform', async (c) => (await c.query(text, params)) as unknown as T[]);

const save = (t: Tenant, input: SaveSsoConnection) =>
  saveSsoConnection(getTenantDb(t.tenantId), actor, input, (ids) => [...ids]);
const connect = (t: Tenant, over: Partial<SaveSsoConnection> = {}): Promise<SsoConnection> =>
  save(t, { protocol: 'saml', name: 'Acme ID', status: 'active', saml: settings, ...over });

const userOf = async (email: string) =>
  (
    await sql<{ id: string; name: string; email_verified: boolean }>(
      'select id::text, name, email_verified from auth."user" where email = $1',
      [email],
    )
  )[0];
/** Every session that is on one of the workspaces of this file or of a person of `DOMAIN`. */
const sessionCount = async () => {
  const [row] = await sql<{ n: number }>(
    `select count(*)::int as n from auth.session s join auth."user" u on u.id = s.user_id
      where s.tenant_id = any($1::uuid[]) or u.email like $2 or u.email = $3`,
    [[a, b, n].map((t) => t.tenantId), `%@${DOMAIN}`, WRAPPED_NAME_ID],
  );
  return row?.n;
};
/** The seconds each spent assertion of the workspace is still kept, by its id. */
const spent = async (t: Tenant = a) =>
  new Map(
    (
      await rows<{ id: string; seconds: number }>(
        t,
        `select assertion_id as id, extract(epoch from expires_at - now())::int as seconds
           from tenant.sso_replay where tenant_id = $1::uuid`,
      )
    ).map((r) => [r.id, r.seconds]),
  );

// ---------- the browser ----------

const pair = (setCookie: string) => setCookie.split(';')[0] ?? '';
const setCookieOf = (res: Response, name: string) =>
  res.headers.getSetCookie().filter((c) => pair(c).split('=')[0]?.endsWith(name));
const sessionCookie = (res: Response) => pair(setCookieOf(res, 'session_token')[0] ?? '');
const get = (host: string, path: string, headers: Record<string, string> = {}) =>
  app.fetch(new Request(`https://${host}${path}`, { headers, redirect: 'manual' }));
const location = (res: Response) => res.headers.get('location') ?? '';

type Form = Record<string, string>;
/** The provider's page posts its form: with the provider's origin. */
const post = (t: Tenant, form: Form | string, cookie = '', origin: string | null = IDP) =>
  app.fetch(
    new Request(`https://${t.host}${SAML_ACS_PATH}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        ...(cookie ? { cookie } : {}),
        ...(origin === null ? {} : { origin }),
      },
      body: typeof form === 'string' ? form : new URLSearchParams(form).toString(),
      redirect: 'manual',
    }),
  );

/** Starts at the workspace: the provider's address and what the cookie holds. */
async function start(t: Tenant = a, connection = acme, to?: string) {
  const query = new URLSearchParams({ connection: connection.id });
  if (to !== undefined) query.set('next', to);
  const res = await get(t.host, `/api/sso/start?${query}`);
  expect(res.status).toBe(302);
  const [setCookie = ''] = setCookieOf(res, SSO_SAML_COOKIE);
  const cookie = pair(setCookie);
  const state = readSsoState(cookie, t.host, 'saml');
  if (!state?.requestId) throw new Error('no state');
  return { res, url: new URL(location(res)), setCookie, cookie, state };
}
/** The person signs in at the provider: the form its page posts to the ACS. */
async function authorize(who: Person, url: URL, t: Tenant = a): Promise<Form> {
  await idp('POST', `${IDP}/control/next`, { provider: 'saml:acme', ...who });
  const { acsUrl, ...form } = await idp('GET', url.href);
  expect(acsUrl).toBe(`https://${t.host}${SAML_ACS_PATH}`);
  expect(Object.keys(form).sort()).toEqual(['RelayState', 'SAMLResponse']);
  return form;
}
/** The whole way: start, provider, ACS. */
async function signIn(who: Person, t: Tenant = a, connection = acme, to?: string) {
  const { url, cookie } = await start(t, connection, to);
  return post(t, await authorize(who, url, t), cookie);
}

/**
 * An answer to a started sign-in that the stand-in would not give: `over` its values, `edit` its
 * assertion before it is signed, `response` the whole answer afterwards.
 */
function answer(
  state: SsoState,
  over: Record<string, unknown> = {},
  edit: (assertion: string) => string = (xml) => xml,
  response: (xml: string) => string = (xml) => xml,
) {
  const built = buildSamlResponse(
    {
      idpEntityId: settings.entityId,
      audience: `https://${a.host}/api/sso/saml/metadata/${state.connectionId}`,
      destination: `https://${a.host}${SAML_ACS_PATH}`,
      inResponseTo: state.requestId,
      nameId: person().nameId,
      ...over,
    },
    { fault: 'unsigned' },
  );
  const xml = built.xml.replace(/<saml:Assertion\b[\s\S]*<\/saml:Assertion>/, (assertion) =>
    signAssertion(edit(assertion)),
  );
  return {
    assertionId: built.assertionId,
    form: {
      RelayState: state.state,
      SAMLResponse: Buffer.from(response(xml)).toString('base64'),
    },
  };
}

/** `run` ends at the sign-in page with `code`, without a session cookie or a session row. */
async function refused(code: string, run: () => Promise<Response>) {
  const before = await sessionCount();
  const res = await run();
  expect(res.status).toBe(302);
  expect(location(res)).toBe(`/login?error=${code}`);
  expect(setCookieOf(res, 'session_token')).toEqual([]);
  expect(await sessionCount()).toBe(before);
}

beforeAll(async () => {
  mock = await startIdpMock({
    port: 0,
    tls: { cert: pem('cert'), key: pem('key') },
    publicBase: IDP,
  });
  real = createTestEgress({
    resolve: { 'idp.test': ['93.184.216.34'] },
    connect: { 'idp.test': mock.connectTarget },
  });
  // The product asks a SAML provider nothing: every outgoing call of it would fail the test.
  setEgressForTests({
    check: () => Promise.reject(new Error('no outgoing call is expected')),
    request: () => Promise.reject(new Error('no outgoing call is expected')),
  });
  const made = await idp('POST', `${IDP}/control/saml-idp`, { name: 'acme' });
  settings = {
    entityId: made.entityId ?? '',
    ssoUrl: made.ssoUrl ?? '',
    certificates: [made.certificate ?? ''],
  };
  const [sso, none] = await Promise.all([seedPlan(['core', 'signin.sso']), seedPlan(['core'])]);
  const seeded = (plan: string) =>
    seedTenant({ subdomain: unique('saml'), plan, users: [`${unique('owner')}@example.test`] });
  [a, b, n] = await Promise.all([crmWorkspace(sso), seeded(sso), seeded(none)]);
  await Promise.all(
    [a, b].map((t) =>
      rows(
        t,
        `insert into tenant.sso_domains (tenant_id, domain, token, verified_at)
         values ($1::uuid, $2, 'token', now())`,
        [DOMAIN],
      ),
    ),
  );
  acme = await connect(a, { defaultRoleIds: [ROLE_IDS.viewer] });
  vi.spyOn(console, 'warn').mockImplementation((...args) => void warnings.push(args.join(' ')));
}, 180_000);

afterEach(() => {
  warnings = [];
  vi.unstubAllEnvs();
});

afterAll(async () => {
  vi.restoreAllMocks();
  setEgressForTests(null);
  await mock.close();
}, 30_000);

describe('signing in', () => {
  it('start: an unsigned request by redirect, a signed cookie a cross-site post carries', async () => {
    const { res, url, setCookie, cookie, state } = await start(a, acme, '/deals');
    expect(`${url.origin}${url.pathname}`).toBe(`${IDP}/saml/sso`);
    expect([...url.searchParams.keys()].sort()).toEqual(['RelayState', 'SAMLRequest', 'idp']);
    const request = inflateRawSync(
      Buffer.from(url.searchParams.get('SAMLRequest') ?? '', 'base64'),
    ).toString('utf8');
    expect(request).toContain(` ID="${state.requestId}"`);
    expect(request).toContain(`AssertionConsumerServiceURL="https://${a.host}${SAML_ACS_PATH}"`);
    expect(request).toContain(`>https://${a.host}/api/sso/saml/metadata/${acme.id}<`);
    expect(request).not.toContain('RequestedAuthnContext');
    expect(res.headers.get('cache-control')).toBe('no-store');

    expect(setCookie.split('; ').slice(1).sort()).toEqual(
      ['HttpOnly', 'Max-Age=600', 'Path=/api/sso/saml', 'SameSite=None', 'Secure'].sort(),
    );
    expect(setCookieOf(res, SSO_STATE_COOKIE)).toEqual([]);
    expect(state).toEqual({
      connectionId: acme.id,
      version: acme.version,
      host: a.host,
      state: url.searchParams.get('RelayState'),
      requestId: expect.stringMatching(/^_[0-9a-f]{40}$/),
      next: '/deals',
      exp: expect.any(Number),
    });
    expect(Math.abs(state.exp - Date.now() / 1000 - 600)).toBeLessThan(20);
    // Neither cookie reads as the other.
    expect(readSsoState(cookie.replace(SSO_SAML_COOKIE, SSO_STATE_COOKIE), a.host)).toBeNull();
    // Every start has values of its own.
    const again = await start();
    expect(again.state.requestId).not.toBe(state.requestId);
    expect(again.state.state).not.toBe(state.state);
  });

  it('on a plain-http local stack the cookie is neither Secure nor SameSite=None', async () => {
    vi.stubEnv('APP_DOMAIN', 'localhost');
    const res = await get(a.host, `/api/sso/start?connection=${acme.id}`);
    const [setCookie = ''] = setCookieOf(res, SSO_SAML_COOKIE);
    expect(setCookie.split('; ').slice(1).sort()).toEqual(
      ['HttpOnly', 'Max-Age=600', 'Path=/api/sso/saml'].sort(),
    );
  });

  it('a new person becomes a member with the default roles and gets a session {sso} of this host', async () => {
    const who = person({ attributes: { name: 'Ada Example', groups: ['staff', 'sales'] } });
    const res = await signIn(who, a, acme, '/deals?view=open');
    expect(res.status).toBe(302);
    expect(location(res)).toBe('/deals?view=open');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const [cleared = ''] = setCookieOf(res, SSO_SAML_COOKIE);
    expect(cleared).toMatch(/^erp\.sso_saml=;.*Max-Age=0/);
    expect(cleared).toContain('Path=/api/sso/saml');

    const user = await userOf(who.nameId);
    if (!user) throw new Error('no person was made');
    expect(user).toMatchObject({ name: 'Ada Example', email_verified: true });
    expect(await isMember(a.tenantId, user.id)).toBe(true);
    expect(await getUserRoleIds(getTenantDb(a.tenantId), user.id)).toEqual([ROLE_IDS.viewer]);
    expect(
      await sql(
        'select tenant_id::text, host, methods, pending from auth.session where user_id = $1::uuid',
        [user.id],
      ),
    ).toEqual([{ tenant_id: a.tenantId, host: a.host, methods: ['sso'], pending: null }]);

    // The session is for this host only.
    const cookie = sessionCookie(res);
    expect((await app.as({ cookie }, a.host).call('me.get')).status).toBe(200);
    expect((await app.as({ cookie }, b.host).call('me.get')).status).toBe(401);
    expect((await app.as({ cookie }, APP).call('tenants.mine')).status).toBe(401);
  });

  it('a known identity is the same person, whatever address the provider sends now', async () => {
    const who = person();
    expect(location(await signIn(who))).toBe('/');
    const user = await userOf(who.nameId);
    const email = `${unique('moved')}@${DOMAIN}`;
    const res = await signIn({ ...who, email });
    expect(location(res)).toBe('/');
    const me = await app.as({ cookie: sessionCookie(res) }, a.host).call('me.get');
    expect(me).toMatchObject({ status: 200, data: { user: { id: user?.id } } });
    expect(await userOf(email)).toBeUndefined();
  });

  it('the address: the attribute the connection names, else `email`, else the NameID', async () => {
    const nameId = unique('Subject');
    const email = `${unique('mail')}@${DOMAIN}`;
    expect(location(await signIn({ nameId, email }))).toBe('/');
    expect(await userOf(email)).toBeDefined();

    const claimMap = { email: 'urn:oid:0.9.2342.19200300.100.1.3', name: 'displayName' };
    const c = await connect(a, { name: 'Mapped', claimMap });
    const upn = `${unique('upn')}@${DOMAIN}`;
    const attributes = { [claimMap.email]: upn, displayName: 'Grace Example' };
    expect(location(await signIn(person({ attributes }), a, c))).toBe('/');
    expect((await userOf(upn))?.name).toBe('Grace Example');
    // A named attribute the provider does not send is not replaced by the NameID.
    await refused('sso_domain_not_verified', () => signIn(person(), a, c));
    // The subject is the NameID and nothing else, also when an attribute has the library's name of it.
    for (const attributes of [{ email }, { email, nameID: nameId }]) {
      const { state, cookie } = await start();
      const { form } = answer(state, { attributes }, (xml) =>
        xml.replace(/<saml:NameID\b.*<\/saml:NameID>/, ''),
      );
      await refused('sso_claims_invalid', () => post(a, form, cookie));
    }
  });

  it('an address of an existing person: a session only after the mailed code', async () => {
    const who = person();
    const userId = await findOrCreateUser(who.nameId);
    const before = await sessionCount();
    const { url, cookie } = await start(a, acme, '/deals');
    const form = await authorize(who, url);
    const res = await post(a, form, cookie);
    const page = new URL(location(res), `https://${a.host}`);
    expect([page.pathname, [...page.searchParams.keys()]]).toEqual([
      '/sso-confirm',
      ['id', 'next'],
    ]);
    expect(sessionCookie(res)).toBe('');
    // The assertion is used up by the code it asked for: it asks for no second one.
    await refused('saml_replayed', () => post(a, form, cookie));
    const mails = await readFakeInbox(who.nameId);
    expect(mails).toHaveLength(1);
    expect(await sessionCount()).toBe(before);
    const code = /\b\d{6}\b/.exec(mails[0]?.subject ?? '')?.[0];
    const confirmed = await app.fetch(
      new Request(`https://${a.host}/api/sso/confirm`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: `https://${a.host}` },
        body: JSON.stringify({ id: page.searchParams.get('id'), code }),
      }),
    );
    expect(confirmed.status).toBe(200);
    const me = await app.as({ cookie: sessionCookie(confirmed) }, a.host).call('me.get');
    expect(me).toMatchObject({ status: 200, data: { user: { id: userId } } });
  });
});

describe('an answer that fails a check', () => {
  it.each([
    ['unsigned', 'sso_response_invalid', /signature/i],
    ['wrapped', 'sso_response_invalid', /signature/i],
    ['expired', 'sso_response_invalid', /subject confirmation/i],
    ['audience', 'sso_response_invalid', /audience/i],
    ['recipient', 'sso_response_invalid', /Recipient/],
    ['unsolicited', 'saml_unsolicited', /InResponseTo/],
    ['encrypted', 'saml_encrypted', /turn assertion encryption off/],
  ])('%s: %s', async (fault, code, reason) => {
    const who = person({ fault });
    const kept = await spent();
    await refused(code, () => signIn(who));
    // For its own reason, and without the person in the log line.
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(reason);
    expect(warnings[0]).not.toContain(who.nameId);
    expect(await userOf(who.nameId)).toBeUndefined();
    expect(await userOf(WRAPPED_NAME_ID)).toBeUndefined();
    expect((await spent()).size).toBe(kept.size);
  });

  it('signed by a key the connection does not hold, or of another provider', async () => {
    const saml = { ...settings, certificates: [pem('cert')] };
    const c = await connect(a, { name: 'Other key', saml });
    await refused('sso_response_invalid', () => signIn(person(), a, c));
    expect(warnings.at(-1)).toMatch(/signature/i);
    // Two certificates, while the provider changes its key: either is good.
    const both = { ...settings, certificates: [pem('cert'), ...settings.certificates] };
    const changing = await connect(a, { name: 'Two keys', saml: both });
    expect(location(await signIn(person(), a, changing))).toBe('/');

    const { state, cookie } = await start();
    const { form } = answer(state, { idpEntityId: `${IDP}/saml/another` });
    await refused('sso_response_invalid', () => post(a, form, cookie));
    expect(warnings.at(-1)).toMatch(/issuer/i);
  });

  it('the times count with a skew of sixty seconds', async () => {
    const at = async (over: Record<string, number>) => {
      const { state, cookie } = await start();
      return post(a, answer(state, over).form, cookie);
    };
    expect(location(await at({ notOnOrAfter: Date.now() - MINUTE / 2 }))).toBe('/');
    expect(location(await at({ notBefore: Date.now() + MINUTE / 2 }))).toBe('/');
    for (const over of [
      { notOnOrAfter: Date.now() - 1.5 * MINUTE },
      { notBefore: Date.now() + 1.5 * MINUTE },
    ]) {
      await refused('sso_response_invalid', () => at(over));
    }
  });

  it('only a bearer confirmation of the signed assertion says where, for what and until when', async () => {
    const DATA = /<saml:SubjectConfirmationData\b[^>]*\/>/;
    const edits: [string, string, (xml: string) => string][] = [
      [
        'no end',
        'sso_response_invalid',
        (xml) => xml.replace(/( InResp\S+) NotOnOrAfter="\S+"/, '$1'),
      ],
      ['no recipient', 'sso_response_invalid', (xml) => xml.replace(/ Recipient="[^"]+"/, '')],
      [
        'not a bearer',
        'sso_response_invalid',
        (xml) => xml.replace('cm:bearer', 'cm:sender-vouches'),
      ],
      [
        'no confirmation',
        'saml_unsolicited',
        (xml) => xml.replace(/<saml:SubjectConf.*Confirmation>/, ''),
      ],
      [
        'not begun',
        'sso_response_invalid',
        (xml) => xml.replace(' Recipient=', ' NotBefore="2099-01-01T00:00:00Z" Recipient='),
      ],
      // The response names our request, the assertion does not.
      ['no request', 'saml_unsolicited', (xml) => xml.replace(/ InResponseTo="[^"]+"/, '')],
      [
        'another request',
        'saml_unsolicited',
        (xml) => xml.replace(/ InResponseTo="[^"]+"/, ' InResponseTo="_other"'),
      ],
      // Our request and our address, but never in one confirmation.
      [
        'two halves',
        'saml_unsolicited',
        (xml) => {
          const data = DATA.exec(xml)?.[0] ?? '';
          const first = data.replace(/Recipient="[^"]+"/, `Recipient="${OTHER_SP}/acs"`);
          const second = data.replace(/ InResponseTo="[^"]+"/, '');
          return xml.replace(
            data,
            `${first}</saml:SubjectConfirmation><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer">${second}`,
          );
        },
      ],
    ];
    for (const [name, code, edit] of edits) {
      const { state, cookie } = await start();
      let changed = false;
      const { form } = answer(state, {}, (xml) => {
        const edited = edit(xml);
        changed = edited !== xml;
        return edited;
      });
      expect(changed, name).toBe(true);
      await refused(code, () => post(a, form, cookie));
    }
    // An answer whose response names no request, although its assertion does.
    const { state, cookie } = await start();
    const unsaid = answer(state, {}, undefined, (xml) => xml.replace(/ InResponseTo="[^"]+"/, ''));
    await refused('saml_unsolicited', () => post(a, unsaid.form, cookie));
  });

  it("the provider's own refusal and no answer at all; its text is one short log line", async () => {
    const { state, cookie } = await start();
    const { form } = answer(state, {}, undefined, (xml) =>
      xml
        .replace(/<saml:Assertion\b[\s\S]*<\/saml:Assertion>/, '')
        .replace('status:Success"/>', 'status:Responder"/>')
        .replace(
          '</samlp:Status>',
          `<samlp:StatusMessage>no\nsso: ${'x '.repeat(900)}</samlp:StatusMessage></samlp:Status>`,
        ),
    );
    await refused('sso_response_invalid', () => post(a, form, cookie));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/Responder error: no sso: x/);
    expect(warnings[0]?.length).toBeLessThan(600);
    const empty = Buffer.from('<a/>').toString('base64');
    for (const [SAMLResponse, code] of [
      ['', 'sso_response_invalid'],
      ['not base64 !', 'sso_response_invalid'],
      [empty, 'saml_unsolicited'],
    ] as const) {
      await refused(code, () => post(a, { RelayState: state.state, SAMLResponse }, cookie));
    }
  });

  it('an answer of very many elements is refused before the library reads it', async () => {
    const { state, cookie } = await start();
    // Unsigned, and small enough for the body limit: the library alone needs minutes for it.
    const xml = `<Response>${'<a/>'.repeat(40_000)}</Response>`;
    const flood = { RelayState: state.state, SAMLResponse: Buffer.from(xml).toString('base64') };
    expect(new URLSearchParams(flood).toString().length).toBeLessThan(SAML_ACS_BODY_BYTES);
    await refused('sso_response_invalid', () => post(a, flood, cookie));
    expect(warnings.at(-1)).toMatch(/too many elements/);
    // A person of very many groups still signs in.
    const groups = Array.from({ length: SAML_MAX_TAGS / 2 - 100 }, (_, i) => `group-${i}`);
    const { form } = answer(state, { attributes: { groups } });
    expect(location(await post(a, form, cookie))).toBe('/');
  });

  it('an address outside the verified domains; nobody is made', async () => {
    const who = person({ nameId: `${unique('p')}@${unique('other')}.test` });
    await refused('sso_domain_not_verified', () => signIn(who));
    expect(await userOf(who.nameId)).toBeUndefined();
  });
});

describe('the cookie', () => {
  it('missing, altered, expired, of another host, connection or protocol', async () => {
    const { url, cookie, state } = await start();
    const who = person();
    const form = await authorize(who, url);
    const as = (over: Partial<SsoState>, protocol: 'oidc' | 'saml' = 'saml') =>
      `${SSO_SAML_COOKIE}=${encodeSsoState({ ...state, ...over }, protocol)}`;
    const [version, , signature] = cookie.split('=')[1]?.split('.') ?? [];
    const forged = Buffer.from(JSON.stringify({ ...state, next: '/x' })).toString('base64url');
    const other = await connect(a, { name: 'Other' });
    const [oidc] = await rows<{ id: string }>(
      a,
      `insert into tenant.sso_connections
         (tenant_id, id, name, status, protocol, oidc_issuer, oidc_client_id, claim_map)
       values ($1::uuid, $2::uuid, 'OIDC', 'active', 'oidc', 'https://idp.test/oidc/x', 'c', '{}')
       returning id::text`,
      [newId()],
    );
    const theirs = await connect(b);
    const cases: [string, string, string][] = [
      ['missing', 'saml_unsolicited', ''],
      ['altered', 'saml_unsolicited', `${SSO_SAML_COOKIE}=${version}.${forged}.${signature}`],
      ['expired', 'saml_unsolicited', as({ exp: Math.floor(Date.now() / 1000) - 1 })],
      ['another host', 'saml_unsolicited', as({ host: b.host })],
      ['signed as the OpenID Connect cookie', 'saml_unsolicited', as({}, 'oidc')],
      ['another sign-in of this host', 'sso_state_invalid', (await start()).cookie],
      ['another connection of this host', 'sso_state_invalid', (await start(a, other)).cookie],
      ['an OpenID Connect connection', 'sso_state_invalid', as({ connectionId: oidc?.id ?? '' })],
      // The right relay state and request, for a connection the assertion was not made for.
      [
        'our request, another connection',
        'sso_response_invalid',
        as({ connectionId: other.id, version: other.version }),
      ],
      [
        "another workspace's connection",
        'sso_connection_changed',
        as({ connectionId: theirs.id, version: theirs.version }),
      ],
    ];
    for (const [name, code, value] of cases) {
      await refused(code, () => post(a, form, value)).catch((error) => {
        throw new Error(name, { cause: error });
      });
    }
    // Begun at A and carried to B's host.
    await refused('saml_unsolicited', () => post(b, form, cookie));
    await refused('sso_state_invalid', () =>
      post(a, { SAMLResponse: form.SAMLResponse ?? '' }, cookie),
    );
    expect(await userOf(who.nameId)).toBeUndefined();
    // Nothing of this used the assertion up.
    expect(location(await post(a, form, cookie))).toBe('/');
  });

  it("an answer made for B's connection opens nothing at A", async () => {
    const theirs = await connect(b);
    const { url, cookie } = await start(b, theirs);
    const form = await authorize(person(), url, b);
    await refused('saml_unsolicited', () => post(a, form, cookie));
    // Also beside a sign-in of A that is under way.
    const own = await start();
    const mixed = { ...form, RelayState: own.state.state };
    await refused('saml_unsolicited', () => post(a, mixed, own.cookie));
    expect(location(await post(b, form, cookie))).toBe('/');
  });

  it.each([
    ['switched off', { status: 'disabled' as const }],
    ['changed', { name: 'Renamed' }],
  ])('a connection %s since the start', async (_name, over) => {
    const c = await connect(a, { name: 'Short-lived' });
    const { url, cookie } = await start(a, c);
    const form = await authorize(person(), url);
    const { id, version, protocol, name, status } = c;
    await save(a, { id, version, protocol, name, status, ...over });
    await refused('sso_connection_changed', () => post(a, form, cookie));
  });
});

describe('replay', () => {
  it('the same answer twice: the second is refused', async () => {
    const { url, cookie } = await start();
    const form = await authorize(person(), url);
    expect(location(await post(a, form, cookie))).toBe('/');
    await refused('saml_replayed', () => post(a, form, cookie));
    // The stand-in's own replay: the old answer to a new request.
    await refused('saml_unsolicited', () => signIn(person({ fault: 'replay' })));
  });

  it('two posts of one answer at the same moment: one session', async () => {
    const who = person();
    await signIn(who);
    const before = (await sessionCount()) ?? 0;
    const { url, cookie } = await start();
    const form = await authorize(who, url);
    const both = await Promise.all([1, 2, 3].map(() => post(a, form, cookie)));
    const refusal = '/login?error=saml_replayed';
    expect(both.map(location).sort()).toEqual(['/', refusal, refusal]);
    expect(await sessionCount()).toBe(before + 1);
  });

  it('an id is kept until its assertion ends, a day at most; older rows of the workspace go', async () => {
    const old = (id: string, t: Tenant, minutes: number) =>
      rows(
        t,
        `insert into tenant.sso_replay (tenant_id, assertion_id, expires_at)
         values ($1::uuid, $2, now() - make_interval(mins => $3::int))`,
        [id, minutes],
      );
    await Promise.all([old('_old', a, 60), old('_ending', a, 1), old('_theirs', b, 60)]);
    const use = async (over: Record<string, number>) => {
      const { state, cookie } = await start();
      const { form, assertionId } = answer(state, over);
      expect(location(await post(a, form, cookie))).toBe('/');
      return assertionId;
    };
    const short = await use({ notOnOrAfter: Date.now() + 10 * MINUTE });
    const long = await use({ notOnOrAfter: Date.now() + 72 * 60 * MINUTE });
    const kept = await spent();
    expect(kept.has('_old')).toBe(false);
    // The skew still lets this one in.
    expect(kept.has('_ending')).toBe(true);
    expect((await spent(b)).has('_theirs')).toBe(true);
    expect(Math.abs((kept.get(short) ?? 0) - 600)).toBeLessThan(30);
    expect(Math.abs((kept.get(long) ?? 0) - 86_400)).toBeLessThan(30);
  });
});

describe('the metadata', () => {
  const metadata = (host: string, id: string) => get(host, `/api/sso/saml/metadata/${id}`);

  it('names our addresses on this host, for a draft and an active connection', async () => {
    const draft = await connect(a, { name: 'Draft', status: 'draft' });
    for (const c of [draft, acme]) {
      const res = await metadata(a.host, c.id);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('application/samlmetadata+xml');
      const xml = await res.text();
      expect(xml).toContain(`entityID="https://${a.host}/api/sso/saml/metadata/${c.id}"`);
      expect(xml).toContain(`Location="https://${a.host}${SAML_ACS_PATH}"`);
      expect(xml).toContain('AuthnRequestsSigned="false"');
      expect(xml).toContain('WantAssertionsSigned="true"');
      expect(xml).toContain('>urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress<');
    }
  });

  it('404 for any other id, workspace or host; the ACS and the start alike', async () => {
    const disabled = await connect(a, { name: 'Off', status: 'disabled' });
    const theirs = await connect(b);
    for (const id of [theirs.id, disabled.id, newId(), 'text']) {
      expect((await metadata(a.host, id)).status, id).toBe(404);
      expect((await get(a.host, `/api/sso/start?connection=${id}`)).status, id).toBe(404);
    }
    // A workspace without the key, and the platform address.
    const unheld = await connect(n);
    expect((await metadata(n.host, unheld.id)).status).toBe(404);
    expect((await metadata(APP, acme.id)).status).toBe(404);
    for (const host of [n.host, APP]) {
      expect((await post({ tenantId: '', host }, {})).status).toBe(404);
    }
  });
});

describe('the post of another site', () => {
  it('is taken by the ACS, from the provider and from an origin the browser hides', async () => {
    for (const origin of [IDP, 'null', null]) {
      const { url, cookie } = await start();
      const res = await post(a, await authorize(person(), url), cookie, origin);
      expect(location(res)).toBe('/');
      expect(sessionCookie(res)).not.toBe('');
    }
  });

  it('is refused by every other route', async () => {
    expect([...ORIGIN_EXEMPT_ROUTES]).toEqual([`POST ${SAML_ACS_PATH}`]);
    for (const [method, path] of [
      ['POST', '/api/sso/confirm'],
      ['POST', `${SAML_ACS_PATH}/`],
      ['POST', `${SAML_ACS_PATH}/x`],
      ['POST', '/api/sso/saml/ACS'],
      ['PUT', SAML_ACS_PATH],
      ['DELETE', SAML_ACS_PATH],
      ['POST', `/api/sso/saml/metadata/${acme.id}`],
      ['POST', '/api/auth/sign-out'],
      ['POST', '/api/rpc/me/get'],
    ] as const) {
      for (const origin of [IDP, 'null']) {
        const res = await app.fetch(
          new Request(`https://${a.host}${path}`, { method, headers: { origin } }),
        );
        expect(res.status, `${method} ${path}`).toBe(403);
      }
    }
  });

  it('a form of more than 256 KB is not read', async () => {
    const { cookie, state } = await start();
    const form = `RelayState=${state.state}&SAMLResponse=`;
    const upTo = (bytes: number) => form + 'A'.repeat(bytes - form.length);
    expect((await post(a, upTo(SAML_ACS_BODY_BYTES + 1), cookie)).status).toBe(413);
    await refused('sso_response_invalid', () => post(a, upTo(SAML_ACS_BODY_BYTES), cookie));
  });
});
