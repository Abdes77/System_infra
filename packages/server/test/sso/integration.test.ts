// T12ES17: the pieces of company sign-on and directory provisioning in one run through the API
// (docs/design/part-12.md 2.17 to 2.22). One workspace on the CRM template with `signin.sso`,
// `signin.scim`, `signin.policy` and `org.units`; the directory is `tools/idp-mock/directory.mjs`
// and the identity provider the stand-in `idp.test`. The cases of the first group are the steps of
// one story and run in order: a directory replay with a mapped group, a sign-in that links a
// provisioned person by the mailed code, another map, a replay without that person, company sign-on
// required. The second group looks at the seams between the two ways a person is made.

import { closeConnections } from '@erp/db/testing';
import { ROLE_CACHE_TTL_MS } from '@erp/permissions';
import { createRoleCache } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { replayDirectory } from '../../../../tools/idp-mock/directory.mjs';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import { isMember } from '../../src/auth/index.ts';
import type { SsoConnection } from '../../src/sso/connections.ts';
import { findOrCreatePerson } from '../../src/sso/identity.ts';
import { addMembership } from '../../src/sso/membership.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import {
  type Entry,
  accessOf as heldBy,
  patchOf,
  roleEntry,
  unitEntry,
  type Directory as WithDirectory,
} from '../scim/support.ts';
import {
  authorizeOidc,
  getFrom,
  IDP,
  location,
  noCallbackYet,
  oidcCallbackOf,
  type Provider,
  postConfirm,
  registerClient,
  rows,
  sessionCookie,
  setCookieOf,
  sql,
  startOidc,
  startProvider,
  userOf,
  verifyDomain,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const KEYS = ['signin.sso', 'signin.scim', 'signin.policy', 'org.units'];
const { sales, viewer } = ROLE_IDS;
/** How far the clock of the role cache is ahead: roles are served for 30 s (permissions.md §7.5). */
let ahead = 0;
const app = testApp({ roles: createRoleCache({ now: () => Date.now() + ahead }) });
const domain = `${unique('corp')}.test`;
const STAFF = 'All staff';
const LEADS = 'Team leads';

interface Person {
  sub: string;
  email: string;
  emailVerified: boolean;
}
const person = (name: string): Person => ({
  sub: unique('sub'),
  email: `${name}.${unique('p')}@${domain}`,
  emailVerified: true,
});
const [anna, bo] = [person('anna'), person('bo')];

let provider: Provider;
let w: Workspace;
let connection: SsoConnection;
let token: { id: string; token: string };
let unit = '';
let team = '';
/** The directory's groups by name, as the workspace lists them. */
let groups: Record<string, string> = {};
/** Anna's session through single sign-on; Bo's by the emailed code and through single sign-on. */
let annas: TestSession;
let bos: { code: TestSession; sso: TestSession };

// ---------- the administrator ----------

/** Calls as the administrator and expects success. */
async function admin<T>(path: string, input?: unknown): Promise<T> {
  const r = await answer<T>(app.as(w.members.admin.session, w.host).call(path, input));
  expect(r.status, `${path}: ${JSON.stringify(r.data)}`).toBe(200);
  return r.data;
}
const setMap = (...entries: Entry[]) => admin('signin.directoryMapSet', { entries });
const policy = (ssoRequired: boolean) => ({
  methods: ['email-code', 'sso'],
  secondFactor: 'optional',
  idleMinutes: 60,
  rememberIdleDays: 1,
  absoluteHours: 48,
  ssoRequired,
});

// ---------- the directory ----------

type Replayed = Awaited<ReturnType<typeof replayDirectory>>;
/** Replays a directory against the app; `after` runs between an answer and the next request. */
async function replay(
  directory: { users: Person[]; groups: Record<string, Person[]> },
  after: (method: string) => Promise<void> = async () => {},
): Promise<Replayed> {
  const requests = await replayDirectory({
    baseUrl: `https://${w.host}/api/scim/v2`,
    token: token.token,
    remove: 'deactivate',
    directory: {
      users: directory.users.map(({ email }) => ({ userName: email, displayName: 'A Person' })),
      groups: Object.entries(directory.groups).map(([displayName, members]) => ({
        displayName,
        members: members.map((m) => m.email),
      })),
    },
    fetch: async (url: string, init: RequestInit) => {
      const res = await app.fetch(new Request(url, init));
      await after(init.method ?? 'GET');
      return res;
    },
  });
  expect(requests.filter((r) => r.status >= 400)).toEqual([]);
  return requests;
}
/** The requests that change something, as `<method> <kind>`. */
const writes = (requests: Replayed) =>
  requests.filter((r) => r.method !== 'GET').map((r) => `${r.method} ${r.path.split('/')[1]}`);

// ---------- a sign-in ----------

/** Start, identity provider, callback: the answer of the callback. */
async function signOn(who: Person): Promise<Response> {
  const { url, cookie } = await startOidc(app, w, connection);
  await provider.askJson('POST', `${IDP}/control/next`, { provider: 'oidc:acme', ...who });
  return getFrom(app, w.host, await authorizeOidc(provider, url), { cookie });
}
/** The session of an answer that signed someone in. */
function sessionOf(res: Response): TestSession {
  const cookie = sessionCookie(res);
  expect(cookie).not.toBe('');
  return { cookie } as TestSession;
}
/** Asserts that the callback gave no session but mailed a code to `to`; the link and the code. */
async function pending(res: Response, to: string): Promise<{ id: string; code: string }> {
  expect(setCookieOf(res, 'session_token')).toEqual([]);
  const page = new URL(location(res), `https://${w.host}`);
  expect(page.pathname, location(res)).toBe('/sso-confirm');
  await afterAnswerDone();
  const mail = (await readFakeInbox(to)).at(-1);
  const code = /\b\d{6}\b/.exec(mail?.subject ?? '')?.[0];
  if (!code) throw new Error('no code was mailed');
  return { id: page.searchParams.get('id') ?? '', code };
}
/** The first sign-on of someone who has an account: with the mailed code. */
async function firstSignOn(who: Person): Promise<TestSession> {
  const confirmed = await postConfirm(app, w, await pending(await signOn(who), who.email));
  expect(confirmed.status).toBe(200);
  return sessionOf(confirmed);
}
/** Asserts that the callback ended at the sign-in page with `code`, without a session. */
function refused(res: Response, code: string): void {
  expect(location(res)).toBe(`/login?error=${code}`);
  expect(setCookieOf(res, 'session_token')).toEqual([]);
}

// ---------- what is stored ----------

const idOf = async (who: Person) => (await userOf(who.email))?.id as string;
interface SessionRow extends Record<string, unknown> {
  tenant_id: string;
  host: string;
  methods: string[];
}
const sessionsOf = (userId: string) =>
  sql<SessionRow>(
    `select tenant_id::text, host, methods from auth.session
      where user_id = $1::uuid order by created_at, id`,
    [userId],
  );
/** Membership, roles, units and user groups in the workspace. */
const accessOf = async (userId: string) => ({
  member: await isMember(w.tenantId, userId),
  ...(await heldBy(w as WithDirectory, userId)),
});
const NOTHING = { member: false, roles: [], units: [], groups: [] };

interface Me {
  roles: { id: string }[];
  grants: Record<string, unknown>;
  signIn: { methods: string[] };
}
const me = (session: TestSession) => answer<Me>(app.as(session, w.host).call('me.get'));
/** The roles `me.get` shows once the 30 seconds of the role cache are over. */
const rolesSeen = async (session: TestSession) => {
  ahead += ROLE_CACHE_TTL_MS;
  const { status, data } = await me(session);
  expect(status).toBe(200);
  return data.roles.map((r) => r.id);
};

beforeAll(async () => {
  provider = await startProvider();
  setEgressForTests(provider.egress);
  w = await crmWorkspace();
  await sql(
    `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)`,
    [w.tenantId, JSON.stringify(Object.fromEntries(KEYS.map((k) => [k, true])))],
  );
  await verifyDomain(w, domain);
  const client = { clientId: unique('client'), clientSecret: unique('secret') };
  await provider.askJson('POST', `${IDP}/control/oidc-client`, {
    issuer: 'acme',
    ...client,
    redirectUris: [noCallbackYet(w.host)],
  });
  connection = await admin<SsoConnection>('signin.ssoSave', {
    protocol: 'oidc',
    name: 'Acme ID',
    status: 'active',
    oidc: { issuer: `${IDP}/oidc/acme`, ...client },
    // For people a sign-on adds; those of the directory never get it.
    defaultRoleIds: [viewer],
  });
  // As the administrator does at the vendor: the redirect address the saved connection shows.
  await registerClient(provider, client, [oidcCallbackOf(w.host, connection)]);
  token = await admin('signin.scimTokenCreate', { name: 'Entra ID' });
  const names = { name: { en: 'North' }, code: null };
  unit = (await admin<{ id: string }>('org.unitSave', { parentId: null, kind: 'branch', ...names }))
    .id;
  team = (await admin<{ id: string }>('org.groupSave', { key: 'crew', name: { en: 'Crew' } })).id;
}, 180_000);

afterAll(async () => {
  setEgressForTests(null);
  await provider.close();
}, 30_000);

describe('a company connects its directory and its sign-on', () => {
  it('1, 2: the replay makes two members, and the mapped group gives them the role', async () => {
    const requests = await replay({
      users: [anna, bo],
      groups: { [STAFF]: [anna, bo], [LEADS]: [] },
    });
    expect(writes(requests)).toEqual(['POST Users', 'POST Users', 'POST Groups', 'POST Groups']);
    for (const who of [anna, bo]) {
      expect(await accessOf(await idOf(who))).toEqual({ ...NOTHING, member: true });
    }
    const listed = await admin<{ groups: { id: string; displayName: string; members: number }[] }>(
      'signin.directoryGroups',
    );
    expect(listed.groups.map((g) => [g.displayName, g.members])).toEqual([
      [STAFF, 2],
      [LEADS, 0],
    ]);
    groups = Object.fromEntries(listed.groups.map((g) => [g.displayName, g.id]));

    await setMap(roleEntry(groups[STAFF] as string, sales));
    for (const who of [anna, bo]) {
      expect(await accessOf(await idOf(who))).toEqual({
        ...NOTHING,
        member: true,
        roles: [sales],
      });
    }
    // The same directory again asks and changes nothing.
    const again = { users: [anna, bo], groups: { [STAFF]: [anna, bo], [LEADS]: [] } };
    expect(writes(await replay(again))).toEqual([]);
  });

  it('3: a provisioned person signs in, linked by the mailed code only, and has the role', async () => {
    const userId = await idOf(anna);
    const link = await pending(await signOn(anna), anna.email);
    expect(await sessionsOf(userId)).toEqual([]);
    // Without the code nothing opens, however often the provider vouches for them.
    const wrong = link.code === '000000' ? '000001' : '000000';
    const guessed = await postConfirm(app, w, { id: link.id, code: wrong });
    expect([guessed.status, await guessed.json()]).toEqual([400, { code: 'sso_code_invalid' }]);
    expect(setCookieOf(guessed, 'session_token')).toEqual([]);
    const again = await pending(await signOn(anna), anna.email);
    expect(await sessionsOf(userId)).toEqual([]);

    const confirmed = await postConfirm(app, w, again);
    expect([confirmed.status, await confirmed.json()]).toEqual([200, { next: '/' }]);
    annas = sessionOf(confirmed);
    expect(await sessionsOf(userId)).toEqual([
      { tenant_id: w.tenantId, host: w.host, methods: ['sso'] },
    ]);
    const seen = await me(annas);
    expect(seen.status).toBe(200);
    expect(seen.data).toMatchObject({ user: { id: userId }, signIn: { methods: ['sso'] } });
    expect(seen.data.roles.map((r) => r.id)).toEqual([sales]);
    // Exactly what the role gives a member an administrator added.
    expect(seen.data.grants).toEqual((await me(w.members.sales.session)).data.grants);
  });

  it('4: another map is recomputed: the role goes, the unit comes', async () => {
    const [annaId, boId] = [await idOf(anna), await idOf(bo)];
    // A map that names no role any more leaves the roles as they are, for an administrator to change.
    await setMap(unitEntry(groups[STAFF] as string, unit));
    for (const userId of [annaId, boId]) {
      expect(await accessOf(userId)).toEqual({
        member: true,
        roles: [sales],
        units: [unit],
        groups: [],
      });
    }
    // Roles stay the directory's to decide while it names one, here for a group they are not in.
    await setMap(
      unitEntry(groups[STAFF] as string, unit),
      roleEntry(groups[LEADS] as string, sales),
    );
    for (const userId of [annaId, boId]) {
      expect(await accessOf(userId)).toEqual({ ...NOTHING, member: true, units: [unit] });
    }
    // The session that is open goes on, with the new access.
    expect(await rolesSeen(annas)).toEqual([]);
  });

  it('5: the directory drops her: signed out and out of everything when the answer comes', async () => {
    const [annaId, boId] = [await idOf(anna), await idOf(bo)];
    bos = { code: await signInAs(bo.email, w.host, app), sso: await firstSignOn(bo) };
    // User groups are not mapped, so an administrator gives them, also to people of the directory.
    await admin('org.groupMembersSet', { groupId: team, userIds: [annaId, boId] });
    const bosAccess = { member: true, roles: [], units: [unit], groups: [team] };
    expect(await accessOf(annaId)).toEqual(bosAccess);
    const bosSessions = await sessionsOf(boId);
    expect(bosSessions.map((s) => s.methods)).toEqual([['email-code'], ['sso']]);

    /** Anna's sessions after each request that changed something. */
    const left: number[] = [];
    const requests = await replay(
      { users: [bo], groups: { [STAFF]: [bo], [LEADS]: [] } },
      async (method) => {
        if (method !== 'GET') left.push((await sessionsOf(annaId)).length);
      },
    );
    // She leaves the group, still signed in; then she is deactivated.
    expect(writes(requests)).toEqual(['PATCH Groups', 'PATCH Users']);
    expect(left).toEqual([1, 0]);
    expect((await me(annas)).status).toBe(401);
    expect(await accessOf(annaId)).toEqual(NOTHING);
    // The provider still knows her, and so does the workspace: no way back in.
    refused(await signOn(anna), 'sso_not_member');
    expect(await sessionsOf(annaId)).toEqual([]);

    expect(await accessOf(boId)).toEqual(bosAccess);
    expect(await sessionsOf(boId)).toEqual(bosSessions);
    for (const session of Object.values(bos)) expect((await me(session)).status).toBe(200);
  });

  it('6: company sign-on required ends the session by the emailed code and keeps the other', async () => {
    const boId = await idOf(bo);
    const { version } = await admin<{ version: number }>('signin.policyGet');
    const set = (dryRun: boolean) =>
      admin('signin.policySet', { policy: policy(true), version, dryRun });
    expect(await set(true)).toEqual({ version, applied: false, sessionsEnded: 1 });
    expect((await me(bos.code)).status).toBe(200);
    expect(await set(false)).toEqual({ version: version + 1, applied: true, sessionsEnded: 1 });
    expect((await me(bos.code)).status).toBe(401);
    expect((await me(bos.sso)).status).toBe(200);
    expect((await sessionsOf(boId)).map((s) => s.methods)).toEqual([['sso']]);
    // The administrator's address is in no verified domain: their session stays.
    expect((await me(w.members.admin.session)).status).toBe(200);
  });
});

describe('the seams between sign-on and the directory', () => {
  const unitOnly = () => ({ member: true, roles: [], units: [unit], groups: [] });
  const everyone = [bo];
  /** Replays the directory with these people beside the ones it has. */
  const withMore = (...people: Person[]) => {
    everyone.push(...people);
    return replay({ users: everyone, groups: { [STAFF]: everyone, [LEADS]: [] } });
  };

  /** The directory changes one attribute of a person: what a replay does not do. */
  const change = async (userId: string, path: string, value: unknown) => {
    const [row] = await rows<{ id: string }>(
      w,
      `select id::text from tenant.directory_users
        where tenant_id = $1::uuid and user_id = $2::uuid`,
      [userId],
    );
    const res = await app.fetch(
      new Request(`https://${w.host}/api/scim/v2/Users/${row?.id}`, {
        method: 'PATCH',
        headers: {
          authorization: `Bearer ${token.token}`,
          'content-type': 'application/scim+json',
        },
        body: JSON.stringify(patchOf({ op: 'replace', path, value })),
      }),
    );
    expect(res.status, await res.text()).toBe(200);
  };

  it('a person the directory gives back has the mapped access and no code to enter', async () => {
    expect(writes(await withMore(anna))).toEqual(['PATCH Users', 'PATCH Groups']);
    const session = sessionOf(await signOn(anna));
    expect(await rolesSeen(session)).toEqual([]);
    // Not the group an administrator had given.
    expect(await accessOf(await idOf(anna))).toEqual(unitOnly());
  });

  it('a first sign-on adds nobody while the directory is on; made by it since, they are the same person', async () => {
    const early = person('early');
    refused(await signOn(early), 'sso_not_member');
    const userId = await idOf(early);
    expect(await accessOf(userId)).toEqual(NOTHING);
    await withMore(early);
    expect(await idOf(early)).toBe(userId);
    // Their account was made by this provider's sign-on, so the identity is known.
    expect(await rolesSeen(sessionOf(await signOn(early)))).toEqual([]);
    expect(await accessOf(userId)).toEqual(unitOnly());
  });

  it('someone deactivated between the mail and the code does not come in', async () => {
    const late = person('late');
    await withMore(late);
    const link = await pending(await signOn(late), late.email);
    everyone.pop();
    await withMore();
    const res = await postConfirm(app, w, link);
    expect([res.status, await res.json()]).toEqual([403, { code: 'sso_not_member' }]);
    expect(setCookieOf(res, 'session_token')).toEqual([]);
    expect(await accessOf(await idOf(late))).toEqual(NOTHING);
  });

  it('the directory and a first sign-on at once make one person', async () => {
    const twin = person('twin');
    everyone.push(twin);
    const [res] = await Promise.all([signOn(twin), withMore()]);
    const made = await sql('select id from auth."user" where email = $1', [twin.email]);
    expect(made).toHaveLength(1);
    // Whoever came first: refused as no member yet, asked for the code, or in.
    expect(location(res)).toMatch(/^\/(login\?error=sso_not_member|sso-confirm\?id=.*)?$/);
    expect(await accessOf(await idOf(twin))).toEqual(unitOnly());
  });

  it('a member a sign-on added is taken over by a directory connected later', async () => {
    await admin('signin.scimTokenRevoke', { id: token.id });
    const joined = person('joined');
    const session = sessionOf(await signOn(joined));
    const userId = await idOf(joined);
    expect(await rolesSeen(session)).toEqual([viewer]);

    token = await admin('signin.scimTokenCreate', { name: 'Okta' });
    await withMore(joined);
    expect(await idOf(joined)).toBe(userId);
    // The mapped kinds are the directory's from now on; the session goes on.
    expect(await accessOf(userId)).toEqual(unitOnly());
    expect(await rolesSeen(session)).toEqual([]);
    const byHand = await answer<{ data: unknown }>(
      app
        .as(w.members.admin.session, w.host)
        .call('members.setRoles', { userId, roleIds: [viewer] }),
    );
    expect([byHand.status, byHand.data.data]).toEqual([
      422,
      { issues: [{ path: 'userId', code: 'directory_managed' }] },
    ]);
  });

  it('a renamed person whose account is in a domain the company gave up is refused, no code mailed', async () => {
    const former = `${unique('former')}.test`;
    await verifyDomain(w, former);
    const before = { ...person('before'), email: `${unique('p')}@${former}` };
    await withMore(before);
    everyone.pop();
    const after = person('moved');
    await change(await idOf(before), 'userName', after.email);
    await admin('signin.domainRemove', { domain: former });
    refused(await signOn(after), 'sso_domain_not_verified');
    await afterAnswerDone();
    expect(await readFakeInbox(before.email)).toEqual([]);
    expect(await userOf(after.email)).toBeUndefined();
  });

  it('a person renamed in the directory before their first sign-on is still that person', async () => {
    const before = person('maiden');
    await withMore(before);
    const userId = await idOf(before);
    // The provider sends the new address too, under a subject the workspace has not seen.
    const after = person('married');
    await change(userId, 'userName', after.email);

    // The code goes to the address of their account.
    const link = await pending(await signOn(after), before.email);
    expect(await userOf(after.email)).toBeUndefined();
    const confirmed = await postConfirm(app, w, link);
    expect(confirmed.status).toBe(200);
    sessionOf(confirmed);
    expect((await sessionsOf(userId)).map((s) => s.methods)).toEqual([['sso']]);

    // Dropped by the directory under the new name, no sign-on brings them back: not with the subject
    // it knows nor with another, also when no directory is connected any more.
    await change(userId, 'active', false);
    await admin('signin.scimTokenRevoke', { id: token.id });
    refused(await signOn(after), 'sso_not_member');
    const other = await pending(await signOn({ ...after, sub: unique('sub') }), before.email);
    const late = await postConfirm(app, w, other);
    expect([late.status, await late.json()]).toEqual([403, { code: 'sso_not_member' }]);
    expect(await userOf(after.email)).toBeUndefined();
    expect(await accessOf(userId)).toEqual(NOTHING);
    expect(await sessionsOf(userId)).toEqual([]);

    // Someone else has the address by now and is a member under an account of their own (invited, say):
    // the row of the person who left is not in their way, and the code goes to their own mailbox.
    const { userId: heirId } = await findOrCreatePerson({ email: after.email });
    expect(heirId).not.toBe(userId);
    await addMembership(w.tenantId, heirId);
    await firstSignOn({ ...after, sub: unique('sub') });
    expect((await sessionsOf(heirId)).map((s) => s.methods)).toEqual([['sso']]);
    expect(await sessionsOf(userId)).toEqual([]);
  });
});
