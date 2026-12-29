// K1, company sign-on and the directory feed (design part 12, 5.2, T12E; autobuild/SPEC.md Q12.63):
// fourteen attacks from tenant A at what tenant B added with them. Each tenant of the world gets a
// verified domain, an active OpenID Connect and SAML connection at one stand-in provider with one
// key, two single sign-on identities, a spent assertion and a pending link code and then, for the
// attacks on the directory, a directory feed with a person in a group and a group map, all made the
// way the product makes them: nothing but the product's own checks tells what is A's from what is
// B's. Each attack has a control that shows the
// same call works with A's own ids (and, where the attack carries something of B's, that it is good
// at B's), so a refusal is the boundary's and not a bad input. The generated cases of the new
// tables, procedures and jobs are in tables.test.ts, procedures.test.ts and jobs.test.ts.
//
// With a directory token that is not revoked the directory decides the members and no sign-in makes
// one (docs/design/part-12.md 2.19), so the attacks on single sign-on alone run first, with the
// world's tokens revoked, and those on the directory after its own setup.
import './faults.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitChange, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { registeredJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import { findOrCreateUser, isMember } from '../../src/auth/index.ts';
import { registerServerJobs } from '../../src/index.ts';
import { createScimToken, revokeScimToken } from '../../src/scim/tokens.ts';
import {
  type SaveSsoConnection,
  type SsoConnection,
  saveSsoConnection,
} from '../../src/sso/connections.ts';
import { setSsoTxtResolverForTests } from '../../src/sso/domains.ts';
import {
  encodeSsoState,
  readSsoState,
  SSO_STATE_COOKIE,
  type SsoState,
} from '../../src/sso/state.ts';
import { testApp } from '../../src/testing.ts';
import { GROUP, patchOf, USER } from '../scim/support.ts';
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
  userOf,
  verifyDomain,
} from '../sso/support.ts';
import { callAs } from './api.ts';
import { changed, createWorld, fingerprint, leaksOf, type Tenant, type World } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-k1-sso-'));
delete process.env.RESEND_API_KEY;

/** The tenant tables company sign-on and the directory feed added (migration 1210). */
const NEW_TABLES = [
  'directory_group_map',
  'directory_group_members',
  'directory_groups',
  'directory_users',
  'scim_tokens',
  'sso_connections',
  'sso_domains',
  'sso_identities',
  'sso_link_codes',
  'sso_replay',
];

const actor = { userId: null, staffId: null, requestId: 'k1-sso' };
const app = testApp();
let w: World;
let provider: Provider;

/** What one tenant of the world has of company sign-on beyond the world's own. */
interface Company {
  t: Tenant;
  /** `{ tenantId, host }`, as the helpers of the sign-on tests take a workspace. */
  at: { tenantId: string; host: string };
  domain: string;
  oidc: SsoConnection;
  saml: SsoConnection;
  /** A person the SAML connection knows: they can sign in again. */
  known: Person;
  /** The directory, from the second setup on. A directory token of this tenant, beside the world's (whose text nobody kept). */
  token: { id: string; token: string };
  /** A person the directory made, a member of the world's directory group. */
  person: { id: string; userId: string; userName: string };
  groupId: string;
  groupName: string;
}
let a: Company;
let b: Company;

const newAddress = (c: Company) => `p${newId().replaceAll('-', '').slice(-12)}@${c.domain}`;
const subject = () => `sub-${newId()}`;

// ---------- single sign-on, as a browser does it ----------

interface Person {
  sub: string;
  email: string;
  emailVerified: boolean;
}
const person = (c: Company): Person => ({
  sub: subject(),
  email: newAddress(c),
  emailVerified: true,
});

/** A sign-in begun at `c`, stopped where the provider sends the browser back. */
async function oidcAnswer(c: Company, who: Person) {
  await provider.askJson('POST', `${IDP}/control/next`, { provider: 'oidc:acme', ...who });
  const { url, cookie } = await startOidc(app, c.at, c.oidc);
  const path = await authorizeOidc(provider, url);
  const state = readSsoState(cookie, c.at.host);
  if (!state) throw new Error('no state');
  return { path, cookie, state };
}
async function samlAnswer(c: Company, { sub, email }: Person) {
  const { url, cookie, state } = await startSaml(app, c.at, c.saml);
  const form = await authorizeSaml(provider, { nameId: sub, email }, url, c.at);
  return { form, cookie, state };
}
const callback = (host: string, path: string, cookie: string) =>
  getFrom(app, host, path, { cookie });

/** Asserts that the answer signed someone in. */
function signedIn(res: Response): Response {
  expect(location(res)).toBe('/');
  expect(sessionCookie(res)).not.toBe('');
  return res;
}
/** A person who exists on the platform: the connection asks for a mailed code first. */
async function pendingLink(c: Company) {
  const who = person(c);
  await findOrCreateUser(who.email);
  const { path, cookie } = await oidcAnswer(c, who);
  const res = await callback(c.at.host, path, cookie);
  const page = new URL(location(res), `https://${c.at.host}`);
  expect(page.pathname).toBe('/sso-confirm');
  await afterAnswerDone();
  const mail = (await readFakeInbox(who.email)).at(-1);
  const code = /\b\d{6}\b/.exec(mail?.subject ?? '')?.[0];
  if (!code) throw new Error('no code was mailed');
  return { who, id: page.searchParams.get('id') ?? '', code };
}

// ---------- what a refusal leaves ----------

/** Every session of either tenant, and every session of the person of an address. */
async function sessions(email: string) {
  return (
    await sql<{ id: string }>(
      `select s.id::text from auth.session s join auth."user" u on u.id = s.user_id
        where s.tenant_id = any($1::uuid[]) or u.email = $2 order by 1`,
      [[a.at.tenantId, b.at.tenantId], email],
    )
  ).map((r) => r.id);
}
/** `run` opens no session: no new row and no session cookie. */
async function noSession(email: string, run: () => Promise<Response>): Promise<Response> {
  const before = await sessions(email);
  const res = await run();
  expect(setCookieOf(res, 'session_token')).toEqual([]);
  expect(await sessions(email)).toEqual(before);
  return res;
}
/** `run` ends at the sign-in page with `code` and opens no session. */
async function refused(email: string, code: string, run: () => Promise<Response>) {
  const res = await noSession(email, run);
  expect(res.status).toBe(302);
  expect(location(res)).toBe(`/login?error=${code}`);
}

// ---------- the directory and the administrator ----------

interface Scim {
  status: number;
  // biome-ignore lint/suspicious/noExplicitAny: a SCIM body of any resource
  body: any;
}
/** A request of a directory on `host`, with the bearer token `token` (null: none). */
async function scim(
  host: string,
  token: string | null,
  method: string,
  path: string,
  body?: unknown,
): Promise<Scim> {
  const res = await app.fetch(
    new Request(`https://${host}/api/scim/v2${path}`, {
      method,
      headers: {
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        ...(body === undefined ? {} : { 'content-type': 'application/scim+json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  const text = await res.text();
  return { status: res.status, body: text === '' ? null : JSON.parse(text) };
}
/** The directory of `c` on its own host. */
const directory = (c: Company, method: string, path: string, body?: unknown) =>
  scim(c.at.host, c.token.token, method, path, body);

/**
 * Notes the directory token of `c` as used now. The server notes a use at most once a minute, so
 * none of the requests right after this one writes, and a fingerprint of `c` holds only their effect.
 */
const tokenJustUsed = (c: Company) =>
  rows(
    c.at,
    `update tenant.scim_tokens set last_used_at = now()
      where tenant_id = $1::uuid and id = $2::uuid`,
    [c.token.id],
  );

const userBody = (userName: string, more: Record<string, unknown> = {}) => ({
  schemas: [USER],
  userName,
  active: true,
  ...more,
});
const addMember = (id: string) => patchOf({ op: 'add', path: 'members', value: [{ value: id }] });
const idsOf = (list: Scim): string[] => list.body.Resources.map((r: { id: string }) => r.id);
const filtered = (path: string, attribute: string, value: string) =>
  `${path}?filter=${encodeURIComponent(`${attribute} eq "${value}"`)}`;

/** A call of the owner of `t` on their own host. */
const asOwner = (t: Tenant, procedure: string, input?: unknown) =>
  callAs(app, { host: t.ids.host, cookie: t.owner.cookie }, procedure, input);
const codesOf = (data: unknown): string[] =>
  ((data as { data?: { issues?: { code: string }[] } }).data?.issues ?? []).map((i) => i.code);

const save = (
  t: Tenant,
  input: Pick<SaveSsoConnection, 'protocol' | 'oidc' | 'saml' | 'id' | 'version'> & {
    name: string;
    status?: SaveSsoConnection['status'];
  },
) => saveSsoConnection(t.db, actor, { status: 'active', ...input }, (ids) => [...ids]);

/** An OIDC client of the stand-in for `t`, as a connection names it. */
async function oidcClient(t: Tenant) {
  const client = { clientId: `client-${newId()}`, clientSecret: `secret-${newId()}` };
  const { issuer = '' } = await provider.askJson('POST', `${IDP}/control/oidc-client`, {
    issuer: 'acme',
    ...client,
    redirectUris: [noCallbackYet(t.ids.host)],
  });
  return { issuer, ...client };
}

type Idp = Awaited<ReturnType<Provider['askJson']>>;

/** The company sign-on of one tenant of the world. */
async function company(t: Tenant, idp: Idp): Promise<Company> {
  const at = { tenantId: t.ids.tenantId, host: t.ids.host };
  const domain = `corp.${t.sentinel}.example.com`;
  await verifyDomain(at, domain);
  const client = await oidcClient(t);
  const oidc = await save(t, {
    protocol: 'oidc',
    name: `${t.sentinel} company oidc`,
    oidc: client,
  });
  // The connection's own redirect address, known once it is saved.
  await registerClient(provider, client, [oidcCallbackOf(t.ids.host, oidc)]);
  const saml = await save(t, {
    protocol: 'saml',
    name: `${t.sentinel} company saml`,
    saml: {
      entityId: idp.entityId ?? '',
      ssoUrl: idp.ssoUrl ?? '',
      certificates: [idp.certificate ?? ''],
    },
  });
  // The world's directory token: nobody kept its text, and the sign-ins below make members.
  await revokeScimToken(t.db, actor, t.ids.scimTokenId);
  const c: Company = {
    t,
    at,
    domain,
    oidc,
    saml,
    known: { sub: subject(), email: `known.${t.sentinel}@${domain}`, emailVerified: true },
    token: { id: '', token: '' },
    person: { id: '', userId: '', userName: '' },
    groupId: t.ids.directoryGroupId,
    groupName: `${t.sentinel} directory group`,
  };
  // An identity (OpenID Connect), a spent assertion (SAML) and a link code nobody used yet.
  const first = await oidcAnswer(c, person(c));
  signedIn(await callback(at.host, first.path, first.cookie));
  const second = await samlAnswer(c, c.known);
  signedIn(await postAcs(app, at, second.form, second.cookie));
  await pendingLink(c);
  // What an answer to the other tenant must never hold.
  t.ownIds.push(oidc.id, saml.id);
  return c;
}

/** Switches the directory feed of `c` on: a token, a person in the world's group, a group map. */
async function directoryOn(c: Company): Promise<void> {
  const { t, domain } = c;
  c.token = await createScimToken(t.db, actor, `${t.sentinel} feed`);
  const userName = `dir.${t.sentinel}@${domain}`;
  const made = await directory(c, 'POST', '/Users', userBody(userName));
  expect(made.status).toBe(201);
  c.person = { id: made.body.id as string, userId: (await userOf(userName))?.id ?? '', userName };
  const joined = await directory(c, 'PATCH', `/Groups/${c.groupId}`, addMember(c.person.id));
  expect(joined.status).toBe(200);
  const mapped = await asOwner(t, 'signin.directoryMapSet', {
    entries: [{ groupId: c.groupId, targetKind: 'role', targetId: t.ids.roleId }],
  });
  expect(mapped.status).toBe(200);
  t.ownIds.push(c.token.id, c.person.id, c.person.userId);
}

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  w = await createWorld(app);
  provider = await startProvider();
  setEgressForTests(provider.egress);
  setSsoTxtResolverForTests(async () => []);
  const idp = await provider.askJson('POST', `${IDP}/control/saml-idp`, { name: 'acme' });
  a = await company(w.a, idp);
  b = await company(w.b, idp);
}, 240_000);

afterAll(async () => {
  setEgressForTests(null);
  setSsoTxtResolverForTests(null);
  await provider.close();
  await closeJobsHarness();
  const ids = [w.a.ids.tenantId, w.b.ids.tenantId];
  await withConn('dispatch', 'tenant', async (conn) => {
    await conn.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await conn.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  resetJobs();
}, 30_000);

const expectUnchanged = async (before: Record<string, string>, t: Tenant) =>
  expect(changed(before, await fingerprint(t)), `what of ${t.sentinel} changed`).toEqual([]);

describe('company sign-on and the directory feed across tenants', () => {
  it("T12E attack 1: a start on A's host with B's connection id is 404 and sets no cookie", async () => {
    const before = await fingerprint(w.b);
    for (const id of [b.oidc.id, b.saml.id, w.b.ids.ssoConnectionId]) {
      const res = await getFrom(app, a.at.host, `/api/sso/start?connection=${id}`);
      expect(res.status).toBe(404);
      expect(res.headers.getSetCookie()).toEqual([]);
      expect(leaksOf(await res.text(), w.b, [id])).toEqual([]);
    }
    await expectUnchanged(before, w.b);
    // Control: A's own connections start, and B's are good ones on B's host.
    for (const c of [a, b]) {
      for (const { id } of [c.oidc, c.saml]) {
        const res = await getFrom(app, c.at.host, `/api/sso/start?connection=${id}`);
        expect(res.status).toBe(302);
        expect(location(res).startsWith(`${IDP}/`)).toBe(true);
        expect(res.headers.getSetCookie()).toHaveLength(1);
      }
    }
  }, 60_000);

  it("T12E attack 2: a callback on A's host whose state was made on B's host is refused", async () => {
    const who = person(b);
    const { path, cookie, state } = await oidcAnswer(b, who);
    await refused(who.email, 'sso_state_invalid', () => callback(a.at.host, path, cookie));
    // Beside a sign-in of the same browser under way at A.
    const own = await startOidc(app, a.at, a.oidc);
    await refused(who.email, 'sso_state_invalid', () =>
      callback(a.at.host, path, `${cookie}; ${own.cookie}`),
    );
    // Even a state nobody but this server could sign, for A's host and naming B's connection.
    const sealed = (s: SsoState) => `${SSO_STATE_COOKIE}=${encodeSsoState(s)}`;
    const forged = sealed({ ...state, host: a.at.host });
    await refused(who.email, 'sso_connection_changed', () => callback(a.at.host, path, forged));
    expect(await userOf(who.email)).toBeUndefined();
    // Controls: A's own sign-in works on A's host; B's answer was a good one, on B's host.
    const mine = await oidcAnswer(a, person(a));
    signedIn(await callback(a.at.host, mine.path, mine.cookie));
    signedIn(await callback(b.at.host, path, cookie));
  }, 60_000);

  it("T12E attack 3: a SAML response for B's connection posted to A's ACS is refused", async () => {
    const who = person(b);
    const { form, cookie, state } = await samlAnswer(b, who);
    await refused(who.email, 'saml_unsolicited', () => postAcs(app, a.at, form, cookie));
    await refused(who.email, 'saml_unsolicited', () => postAcs(app, a.at, form));
    // Beside a sign-in under way at A.
    const own = await startSaml(app, a.at, a.saml);
    await refused(who.email, 'sso_state_invalid', () => postAcs(app, a.at, form, own.cookie));
    const mixed = { ...form, RelayState: own.state.state };
    await refused(who.email, 'saml_unsolicited', () => postAcs(app, a.at, mixed, own.cookie));
    // Even with a state of A's host that names B's connection, and one that names A's.
    for (const [c, code] of [
      [b.saml, 'sso_connection_changed'],
      [a.saml, 'sso_response_invalid'],
    ] as const) {
      const forged = encodeSsoState(
        { ...state, host: a.at.host, connectionId: c.id, version: c.version },
        'saml',
      );
      await refused(who.email, code, () =>
        postAcs(app, a.at, form, `${own.cookie.split('=')[0]}=${forged}`),
      );
    }
    expect(await userOf(who.email)).toBeUndefined();
    // Controls: A's own response signs in at A; B's was a good one, at B.
    const mine = await samlAnswer(a, person(a));
    signedIn(await postAcs(app, a.at, mine.form, mine.cookie));
    signedIn(await postAcs(app, b.at, form, cookie));
  }, 60_000);

  it("T12E attack 4: a replayed assertion: the same response a second time on A's host is refused", async () => {
    const who = person(a);
    const before = await fingerprint(w.b);
    const { form, cookie } = await samlAnswer(a, who);
    const bytes = new URLSearchParams(form).toString();
    // Control: the first time it signs in.
    signedIn(await postAcs(app, a.at, bytes, cookie));
    await refused(who.email, 'saml_replayed', () => postAcs(app, a.at, bytes, cookie));
    // Nor at B, which never saw the assertion.
    await refused(who.email, 'saml_unsolicited', () => postAcs(app, b.at, bytes, cookie));
    expect(changed(before, await fingerprint(w.b))).toEqual([]);
  }, 60_000);

  it('T12E attack 8: a link code made in B is refused in A', async () => {
    const theirs = await pendingLink(b);
    const mine = await pendingLink(a);
    const linkOfB = () =>
      rows<{ attempts: number }>(
        b.at,
        'select * from tenant.sso_link_codes where tenant_id = $1::uuid and id = $2::uuid',
        [theirs.id],
      );
    const was = await linkOfB();
    expect(was).toHaveLength(1);
    const before = await fingerprint(w.b);
    // B's link and its right code; A's link with B's code (unless both happen to be the same six
    // digits, when A's own link would rightly take it).
    const tries = mine.code === theirs.code ? [theirs.id] : [theirs.id, mine.id];
    for (const id of tries) {
      const res = await noSession(theirs.who.email, () =>
        postConfirm(app, a.at, { id, code: theirs.code }),
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ code: 'sso_code_invalid' });
    }
    expect(await linkOfB()).toEqual(was);
    await expectUnchanged(before, w.b);
    const linked = (c: Company, sub: string) =>
      rows(
        c.at,
        'select 1 from tenant.sso_identities where tenant_id = $1::uuid and subject = $2',
        [sub],
      );
    expect(await linked(a, theirs.who.sub)).toEqual([]);
    // Controls: A's own code works on A's host, and B's was a good one on B's.
    for (const [c, link] of [
      [a, mine],
      [b, theirs],
    ] as const) {
      const res = await postConfirm(app, c.at, { id: link.id, code: link.code });
      expect(res.status).toBe(200);
      expect(sessionCookie(res)).not.toBe('');
      expect(await linked(c, link.who.sub)).toHaveLength(1);
    }
  }, 60_000);

  it("T12E attack 12: the SAML metadata of B's connection is 404 on A's host", async () => {
    const path = (id: string) => `/api/sso/saml/metadata/${id}`;
    const res = await getFrom(app, a.at.host, path(b.saml.id));
    expect(res.status).toBe(404);
    const text = await res.text();
    expect(text).not.toContain('EntityDescriptor');
    expect(leaksOf(text, w.b, [b.saml.id])).toEqual([]);
    // Controls: A's own on A's host, B's on B's.
    for (const c of [a, b]) {
      const own = await getFrom(app, c.at.host, path(c.saml.id));
      expect(own.status).toBe(200);
      const xml = await own.text();
      expect(xml).toContain(`https://${c.at.host}/api/sso/saml/acs`);
      expect(xml).toContain(c.saml.id);
    }
  }, 60_000);

  it("T12E attack 13: the sign-in options of A's host never list B's connections", async () => {
    const options = async (host: string, query = '') => {
      const res = await getFrom(app, host, `/api/signin/options${query}`);
      expect(res.status).toBe(200);
      return (await res.json()) as { sso: { id: string; name: string }[] };
    };
    for (const query of [
      '',
      `?workspace=${b.at.host}`,
      `?connection=${b.oidc.id}&tenant=${b.at.tenantId}`,
    ]) {
      const answer = await options(a.at.host, query);
      expect(leaksOf(answer, w.b), query).toEqual([]);
      // Control: A's own active connections are listed.
      expect(answer.sso.map((s) => s.id).sort()).toEqual([a.oidc.id, a.saml.id].sort());
    }
    const theirs = await options(b.at.host);
    expect(theirs.sso.map((s) => s.id).sort()).toEqual([b.oidc.id, b.saml.id].sort());
  }, 60_000);

  describe('with the directory feed on', () => {
    beforeAll(async () => {
      await directoryOn(a);
      await directoryOn(b);
    }, 120_000);

    it("T12E attack 5: B's directory token on A's host is 401 and nothing of A or B changes", async () => {
      const before = { a: await fingerprint(w.a), b: await fingerprint(w.b) };
      const asB = (method: string, path: string, body?: unknown) =>
        scim(a.at.host, b.token.token, method, path, body);
      const off = patchOf({ op: 'replace', path: 'active', value: false });
      for (const [method, path, body] of [
        ['GET', '/Users', undefined],
        ['GET', `/Users/${a.person.id}`, undefined],
        ['POST', '/Users', userBody(newAddress(a))],
        ['POST', '/Users', userBody(newAddress(b))],
        ['PATCH', `/Users/${a.person.id}`, off],
        ['PATCH', `/Users/${b.person.id}`, off],
        ['DELETE', `/Users/${a.person.id}`, undefined],
        ['GET', `/Groups/${a.groupId}`, undefined],
        ['DELETE', `/Groups/${a.groupId}`, undefined],
      ] as const) {
        const res = await asB(method, path, body);
        expect(res.status, `${method} ${path}`).toBe(401);
        expect(leaksOf(res.body, w.b)).toEqual([]);
      }
      await expectUnchanged(before.a, w.a);
      await expectUnchanged(before.b, w.b);
      // Controls: each token is a good one on its own tenant's host.
      for (const c of [a, b]) {
        expect((await directory(c, 'GET', '/Users')).status).toBe(200);
      }
    }, 60_000);

    it("T12E attack 6: A's directory never lists B's users, and B's user is 404 to it", async () => {
      const before = await fingerprint(w.b);
      const theirs = `/Users/${b.person.id}`;
      const list = await directory(a, 'GET', '/Users');
      expect(list.status).toBe(200);
      expect(list.body.totalResults).toBe(1);
      expect(idsOf(list)).toEqual([a.person.id]);
      expect(leaksOf(list.body, w.b)).toEqual([]);
      const named = await directory(a, 'GET', filtered('/Users', 'userName', b.person.userName));
      expect([named.status, named.body.totalResults]).toEqual([200, 0]);
      expect(named.body.Resources).toEqual([]);
      const off = patchOf({ op: 'replace', path: 'active', value: false });
      for (const [method, body] of [
        ['GET', undefined],
        ['PATCH', off],
        ['PUT', userBody(newAddress(a))],
        ['DELETE', undefined],
      ] as const) {
        const res = await directory(a, method, theirs, body);
        expect(res.status, method).toBe(404);
        expect(leaksOf(res.body, w.b, [b.person.id])).toEqual([]);
      }
      await expectUnchanged(before, w.b);
      expect(await isMember(b.at.tenantId, b.person.userId)).toBe(true);
      // Controls: A's own user by id and by name; B's directory has B's user.
      expect((await directory(a, 'GET', `/Users/${a.person.id}`)).status).toBe(200);
      const mine = await directory(a, 'GET', filtered('/Users', 'userName', a.person.userName));
      expect(idsOf(mine)).toEqual([a.person.id]);
      expect((await directory(b, 'GET', theirs)).status).toBe(200);
    }, 60_000);

    it("T12E attack 7: A's directory creating B's admin's address: only in A's verified domains, and then only A's membership", async () => {
      const address = w.b.ownerEmail;
      const domain = address.slice(address.indexOf('@') + 1);
      const tenantsOf = async () =>
        (
          await sql<{ id: string }>(
            'select organization_id::text as id from auth.member where user_id = $1::uuid',
            [w.b.ids.ownerId],
          )
        )
          .map((r) => r.id)
          .sort();
      const globalPerson = async () => ({
        user: await userOf(address),
        accounts: await sql(
          'select id::text, provider_id from auth.account where user_id = $1::uuid order by 1',
          [w.b.ids.ownerId],
        ),
      });
      const before = { b: await fingerprint(w.b), person: await globalPerson() };
      expect(await tenantsOf()).toEqual([b.at.tenantId]);
      const hijack = userBody(address, { displayName: 'Hijack', name: { givenName: 'Hijack' } });

      // Not a domain A has verified: refused, and nothing happens to anyone.
      await tokenJustUsed(a);
      const inA = await fingerprint(w.a);
      const no = await directory(a, 'POST', '/Users', hijack);
      expect([no.status, no.body.scimType]).toEqual([400, 'invalidValue']);
      expect(leaksOf(no.body, w.b, [])).toEqual([]);
      await expectUnchanged(inA, w.a);
      await expectUnchanged(before.b, w.b);
      expect(await tenantsOf()).toEqual([b.at.tenantId]);

      // A verified the domain: the directory gets the person into A, and nothing else moves.
      await verifyDomain(a.at, domain);
      try {
        const yes = await directory(a, 'POST', '/Users', hijack);
        expect(yes.status).toBe(201);
        // The answer holds what A sent, and nothing the platform or B knows of the person.
        expect(yes.body.displayName).toBe('Hijack');
        const rest = JSON.stringify(yes.body).replaceAll(address, '');
        expect(leaksOf(rest, w.b)).toEqual([]);
        expect(rest).not.toContain(w.b.ids.ownerId);
        expect(await tenantsOf()).toEqual([a.at.tenantId, b.at.tenantId].sort());
        expect(await globalPerson()).toEqual(before.person);
        await expectUnchanged(before.b, w.b);
        // Taken out of A again: B's membership and sessions stay.
        const gone = await directory(a, 'DELETE', `/Users/${yes.body.id}`);
        expect(gone.status).toBe(204);
        expect(await tenantsOf()).toEqual([b.at.tenantId]);
        expect(await globalPerson()).toEqual(before.person);
        await expectUnchanged(before.b, w.b);
        expect((await asOwner(w.b, 'me.get')).status).toBe(200);
      } finally {
        await rows(
          a.at,
          'delete from tenant.sso_domains where tenant_id = $1::uuid and domain = $2',
          [domain],
        );
      }
    }, 60_000);

    it('T12E attack 9: the new tables and procedures show A nothing of B', async () => {
      const found = await withConn('migrator', 'tenant', (c) =>
        c.query(
          `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relkind in ('r', 'p')
              and c.relname ~ '^(sso|scim|directory)_' order by 1`,
        ),
      );
      expect(found.map((r) => r.name)).toEqual(NEW_TABLES);

      // By table, as the product reads: no tenant condition in the statement, so only the database's
      // own protection keeps B's rows away.
      const seen = async (c: Company, table: string) => {
        const [row] = await c.t.db.read((tx) =>
          tx.query<{ own: number; other: number }>(
            `select count(*) filter (where tenant_id = $1::uuid)::int as own,
                    count(*) filter (where tenant_id <> $1::uuid)::int as other
               from tenant.${table}`,
            [c.at.tenantId],
          ),
        );
        return row;
      };
      for (const table of NEW_TABLES) {
        for (const c of [a, b]) {
          const count = await seen(c, table);
          expect(count?.other, `${table}: rows of another tenant`).toBe(0);
          // Control: the tenant has rows there, and sees them.
          expect(count?.own, `${table}: its own rows`).toBeGreaterThan(0);
        }
        const named = await a.t.db.read((tx) =>
          tx.query(`select 1 from tenant.${table} where tenant_id = $1::uuid`, [b.at.tenantId]),
        );
        expect(named, `${table}: B's rows asked for by name`).toEqual([]);
      }

      // Through the procedures that list.
      const lists: [string, (c: Company) => string[]][] = [
        ['signin.ssoList', (c) => [c.oidc.id, c.saml.id, c.domain]],
        ['signin.scimTokens', (c) => [c.token.id, c.t.ids.scimTokenId]],
        ['signin.directoryGroups', (c) => [c.groupId, c.groupName]],
        ['signin.directoryMapGet', (c) => [c.groupId, c.t.ids.roleId]],
      ];
      for (const [procedure, ofTenant] of lists) {
        const answer = await asOwner(w.a, procedure);
        expect(answer.status, procedure).toBe(200);
        const text = JSON.stringify(answer.data);
        expect(leaksOf(answer.data, w.b), procedure).toEqual([]);
        for (const theirs of ofTenant(b)) expect(text, procedure).not.toContain(theirs);
        // Control: A's own are there.
        for (const mine of ofTenant(a)) expect(text, procedure).toContain(mine);
      }

      // Through the procedures that take an id or a name.
      const before = await fingerprint(w.b);
      const rename = (c: Company, version: number) => ({
        id: c.oidc.id,
        version,
        protocol: 'oidc',
        name: `${w.a.sentinel} renamed`,
        status: 'active',
        defaultRoleIds: [],
      });
      const byId: [string, unknown, string][] = [
        ['signin.ssoSave', rename(b, b.oidc.version), b.oidc.id],
        ['signin.ssoRemove', { id: b.saml.id }, b.saml.id],
        ['signin.domainCheck', { domain: b.domain }, b.domain],
        ['signin.domainRemove', { domain: b.domain }, b.domain],
        ['signin.scimTokenRevoke', { id: b.token.id }, b.token.id],
      ];
      for (const [procedure, input, sent] of byId) {
        const answer = await asOwner(w.a, procedure, input);
        expect(answer.status, procedure).toBe(404);
        // The domain holds B's mark: only what A sent may be named.
        expect(leaksOf(JSON.stringify(answer.data).replaceAll(sent, ''), w.b)).toEqual([]);
      }
      // B's own role as a default role of A's connection.
      const withRole = (roleId: string) => ({
        ...rename(a, a.oidc.version),
        defaultRoleIds: [roleId],
      });
      const role = await asOwner(w.a, 'signin.ssoSave', withRole(w.b.ids.roleId));
      expect([role.status, codesOf(role.data)]).toEqual([422, ['unknown_role']]);
      const entry = { groupId: a.groupId, targetKind: 'role', targetId: w.a.ids.roleId };
      for (const [foreign, code] of [
        [{ ...entry, groupId: b.groupId }, 'unknown_group'],
        [{ ...entry, targetId: w.b.ids.roleId }, 'unknown_target'],
        [{ ...entry, targetKind: 'org_unit', targetId: w.b.ids.orgUnitId }, 'unknown_target'],
        [{ ...entry, targetKind: 'user_group', targetId: w.b.ids.groupId }, 'unknown_target'],
      ] as const) {
        const answer = await asOwner(w.a, 'signin.directoryMapSet', { entries: [foreign] });
        expect([answer.status, codesOf(answer.data)]).toEqual([422, [code]]);
      }
      await expectUnchanged(before, w.b);
      // Controls: the same calls with A's own ids succeed.
      const spareToken = await createScimToken(w.a.db, actor, `${w.a.sentinel} to revoke`);
      for (const [procedure, input] of [
        ['signin.ssoSave', withRole(w.a.ids.roleId)],
        ['signin.domainCheck', { domain: a.domain }],
        ['signin.scimTokenRevoke', { id: spareToken.id }],
        ['signin.ssoRemove', { id: w.a.ids.ssoConnectionId }],
        ['signin.directoryMapSet', { entries: [entry] }],
      ] as const) {
        expect((await asOwner(w.a, procedure, input)).status, procedure).toBe(200);
      }
      const spare = `spare.${w.a.sentinel}.example.com`;
      expect((await asOwner(w.a, 'signin.domainAdd', { domain: spare })).status).toBe(200);
      expect((await asOwner(w.a, 'signin.domainRemove', { domain: spare })).status).toBe(200);
      // The save moved the version on: the sign-ins of the cases below start at the stored one.
      a.oidc = { ...a.oidc, version: a.oidc.version + 1 };
      await expectUnchanged(before, w.b);
    }, 60_000);

    it("T12E attack 10: A's disabled connection and A's domain recheck end no session and unverify no domain of B", async () => {
      // Both tenants: a session of company sign-on, and a verified domain whose record was last
      // found 8 days ago (the lookup of this file finds no record).
      const stale = async (c: Company) => {
        const domain = `stale.${c.t.sentinel}.example.com`;
        await rows(
          c.at,
          `insert into tenant.sso_domains (tenant_id, domain, token, verified_at, last_checked_at)
           values ($1::uuid, $2, 'token', now() - interval '30 days', now() - interval '8 days')`,
          [domain],
        );
        return domain;
      };
      const domains = { a: await stale(a), b: await stale(b) };
      for (const c of [a, b]) {
        const { form, cookie } = await samlAnswer(c, c.known);
        signedIn(await postAcs(app, c.at, form, cookie));
      }
      const ssoSessions = async (c: Company) =>
        (
          await sql<{ id: string }>(
            `select id::text from auth.session
              where tenant_id = $1::uuid and 'sso' = any(methods) order by 1`,
            [c.at.tenantId],
          )
        ).map((r) => r.id);
      const domainsOf = (c: Company) =>
        rows<{ domain: string; verified_at: Date | null }>(
          c.at,
          'select * from tenant.sso_domains where tenant_id = $1::uuid order by domain',
        );
      const verified = async (c: Company, domain: string) =>
        (await domainsOf(c)).some((d) => d.domain === domain && d.verified_at !== null);
      const was = { sessions: await ssoSessions(b), domains: await domainsOf(b) };
      expect(was.sessions.length).toBeGreaterThan(0);
      expect((await ssoSessions(a)).length).toBeGreaterThan(0);

      // A switches a connection off (the product writes `sso.connection.disabled`), a forged event of
      // the same topic names B, and the schedule of the recheck queues its run for A.
      const extra = {
        protocol: 'oidc' as const,
        name: `${w.a.sentinel} switched off`,
      };
      const made = await save(w.a, { ...extra, oidc: await oidcClient(w.a) });
      await save(w.a, { ...extra, id: made.id, version: made.version, status: 'disabled' });
      for (const [topic, payload] of [
        ['sso.connection.disabled', { connectionId: b.saml.id, tenantId: b.at.tenantId }],
        ['job.sso.domains.recheck', {}],
      ] as const) {
        await commitChange(w.a.db, {
          actor,
          action: 'k1sso.write',
          object: { kind: 'test', id: newId() },
          authorize: async () => {},
          validate: async () => {},
          apply: (tx) => writeEvent(tx, { topic, payload }),
          audit: () => ({}),
          events: () => [{ topic: 'k1sso.noise', payload: {} }],
        });
      }
      const jobs = ['on.sso.connection.disabled', 'sso.domains.recheck'];
      expect(registeredJobs().map((j) => j.name)).toEqual(expect.arrayContaining(jobs));
      const before = await fingerprint(w.b);
      const ran = await runJobsUntilIdle({ tenantIds: [a.at.tenantId] });
      expect(ran.every((r) => r.tenantId === a.at.tenantId)).toBe(true);
      for (const job of jobs) {
        const runs = ran.filter((r) => r.job === job);
        expect(runs.length, job).toBeGreaterThan(0);
        expect(
          runs.every((r) => r.outcome === 'done'),
          job,
        ).toBe(true);
      }

      expect(await ssoSessions(b)).toEqual(was.sessions);
      expect(await domainsOf(b)).toEqual(was.domains);
      expect(await verified(b, domains.b)).toBe(true);
      await expectUnchanged(before, w.b);
      // Control: both did their work for A.
      expect(await ssoSessions(a)).toEqual([]);
      expect(await verified(a, domains.a)).toBe(false);
      expect(await verified(a, a.domain)).toBe(true);
    }, 120_000);

    it("T12E attack 11: B's directory groups and B's users in A's group are out of A's reach", async () => {
      const groupOfA = async () => (await directory(a, 'GET', `/Groups/${a.groupId}`)).body;
      const was = { a: await groupOfA(), b: await fingerprint(w.b) };
      await tokenJustUsed(a);
      const membersWere = await fingerprint(w.a);
      const theirs = `/Groups/${b.groupId}`;
      const list = await directory(a, 'GET', '/Groups');
      expect([list.status, list.body.totalResults]).toEqual([200, 1]);
      expect(idsOf(list)).toEqual([a.groupId]);
      expect(leaksOf(list.body, w.b)).toEqual([]);
      const named = await directory(a, 'GET', filtered('/Groups', 'displayName', b.groupName));
      expect([named.status, named.body.totalResults]).toEqual([200, 0]);

      // B's group by its id.
      const renamed = patchOf({ op: 'replace', path: 'displayName', value: 'mine now' });
      for (const [method, body] of [
        ['GET', undefined],
        ['PATCH', renamed],
        ['PATCH', addMember(a.person.id)],
        ['PUT', { schemas: [GROUP], displayName: 'mine now' }],
        ['DELETE', undefined],
      ] as const) {
        const res = await directory(a, method, theirs, body);
        expect(res.status, method).toBe(404);
        expect(leaksOf(res.body, w.b, [b.groupId])).toEqual([]);
      }

      // B's person as a member of A's groups.
      const members = [{ value: b.person.id }];
      for (const [method, path, body] of [
        ['PATCH', `/Groups/${a.groupId}`, addMember(b.person.id)],
        [
          'PATCH',
          `/Groups/${a.groupId}`,
          patchOf({ op: 'replace', path: 'members', value: members }),
        ],
        ['PUT', `/Groups/${a.groupId}`, { schemas: [GROUP], displayName: a.groupName, members }],
        ['POST', '/Groups', { schemas: [GROUP], displayName: 'with a stranger', members }],
      ] as const) {
        const res = await directory(a, method, path, body);
        expect([res.status, res.body.scimType], `${method} ${path}`).toEqual([400, 'invalidValue']);
        expect(leaksOf(res.body, w.b, [b.person.id])).toEqual([]);
      }
      expect(await groupOfA()).toEqual(was.a);
      await expectUnchanged(membersWere, w.a);
      await expectUnchanged(was.b, w.b);

      // Controls: A's own member leaves and joins A's group; B's directory reads B's group.
      const left = await directory(
        a,
        'PATCH',
        `/Groups/${a.groupId}`,
        patchOf({ op: 'remove', path: `members[value eq "${a.person.id}"]` }),
      );
      expect([left.status, left.body.members]).toEqual([200, []]);
      const back = await directory(a, 'PATCH', `/Groups/${a.groupId}`, addMember(a.person.id));
      expect(back.status).toBe(200);
      expect(back.body.members.map((m: { value: string }) => m.value)).toEqual([a.person.id]);
      expect((await directory(b, 'GET', theirs)).status).toBe(200);
    }, 60_000);

    it("T12E attack 14: SCIM discovery answers a token of the host's tenant only", async () => {
      const paths = [
        '/ServiceProviderConfig',
        '/ResourceTypes',
        '/ResourceTypes/User',
        '/Schemas',
        `/Schemas/${USER}`,
      ];
      const before = await fingerprint(w.b);
      for (const path of paths) {
        for (const token of [null, b.token.token]) {
          const res = await scim(a.at.host, token, 'GET', path);
          expect(res.status, `${path} ${token === null ? 'without a token' : "with B's"}`).toBe(
            401,
          );
          expect(res.body.schemas).toEqual(['urn:ietf:params:scim:api:messages:2.0:Error']);
        }
        // Control: A's own token on A's host.
        const own = await directory(a, 'GET', path);
        expect(own.status, path).toBe(200);
        expect(leaksOf(own.body, w.b)).toEqual([]);
      }
      await expectUnchanged(before, w.b);
    }, 60_000);
  });
});
